import { clearKey, decStr, decrypt, loginOrganizationKey, unb64 } from '../platform/bitwarden.js';
import { cipherBlob, openCipherBlob } from './cipher-blob.js';
import { readItem, types } from '../transfer/cipher-codec.js';
import { attachmentDetails } from './login-details.js';
import { summaryPlacement } from './login-summary.js';
import { vaultResponse } from './sync-response.js';
import { blobLoginUris, verifiedLoginUris } from './login-reader.js';
import { allowedItemType } from './item-types.js';

const category = raw => raw.deletedDate ? 'trash' : raw.archivedDate ? 'archive' : 'active';
const snapshots = new WeakMap();
const revisions = new WeakMap();
export function invalidateCatalog(key) {
  snapshots.delete(key);
  revisions.set(key, (revisions.get(key) ?? 0) + 1);
}

function allowed(raw, metadata) {
  if (!raw || !types[raw.type] || (raw.partialData != null && !raw.organizationId)) return false;
  return allowedItemType(metadata, raw.type, raw.organizationId);
}

async function withOwner(raw, profile, key, action) {
  const owner = raw.organizationId ? await loginOrganizationKey(profile, key, raw.organizationId) : key;
  try { return await action(owner); }
  finally { if (owner !== key) clearKey(owner); }
}

async function itemDescription(raw, owner, profile) {
  const key = raw.key ? await decrypt(raw.key, owner) : owner;
  try {
    const type = types[raw.type], blob = cipherBlob(raw, type);
    const content = blob && await openCipherBlob(blob, key, decrypt, unb64, type);
    const name = content ? content.name : await decStr(raw.name, key);
    if (raw.type !== 1) return { name };
    const { uris } = content ? blobLoginUris(content.typeData) : await verifiedLoginUris(raw, key, profile);
    const username = content ? content.typeData.username ?? '' : await decStr(raw.login?.username, key).catch(() => undefined);
    return { name, uris, ...(typeof username === 'string' && { username }) };
  } finally { if (key !== owner) clearKey(key); }
}

async function restrictedDescription(raw, profile, owner) {
  const key = raw.key ? await decrypt(raw.key, owner) : owner;
  try {
    let description;
    try { description = typeof raw.partialData === 'string' ? JSON.parse(raw.partialData) : raw.partialData; } catch {}
    const name = description?.name ? await decStr(description.name, key).catch(() => '') : '';
    const { uris } = raw.type === 1 ? await verifiedLoginUris({ key: raw.key, login: { uris: description?.uris } }, key, profile) : { uris: [] };
    return { name, uris };
  } finally { if (key !== owner) clearKey(key); }
}

export async function catalogItems(storage, id, key) {
  const revision = revisions.get(key);
  const p = id + ':', stored = await storage.get([p + 'catalogIds', p + 'profile', p + 'transfer', p + 'generation']);
  const generation = stored[p + 'generation'], cached = snapshots.get(key);
  const ids = stored[p + 'catalogIds'], metadata = vaultResponse(stored[p + 'transfer']), profile = vaultResponse(stored[p + 'profile']);
  if (!ids?.length || !metadata) return [];
  const access = JSON.stringify([profile, metadata.policies, ids]);
  if (generation && cached?.generation === generation && cached.id === id && cached.access === access) return cached.items;
  const items = [];
  for (let i = 0; i < ids.length; i += 64) {
    const slots = ids.slice(i, i + 64).map(itemId => p + 'c:' + itemId);
    const batch = await storage.get(slots);
    for (const slot of slots) {
      const raw = vaultResponse(batch[slot]);
      if (!allowed(raw, metadata) || p + 'c:' + raw.id !== slot) continue;
      const group = category(raw);
      const restricted = raw.partialData != null;
      if (raw.type === 1 && group === 'active' && !restricted) continue;
      let description;
      try { description = await withOwner(raw, profile, key, async owner => restricted ? restrictedDescription(raw, profile, owner)
        : itemDescription(raw, owner, profile)); }
      catch { continue; }
      items.push({ id: raw.id, a: id, type: raw.type, ...description, ...(restricted && { restricted: true }), group, rev: raw.revisionDate,
        ...summaryPlacement(raw), favorite: !!raw.favorite, reprompt: raw.reprompt === 1, hidden: raw.viewPassword === false });
    }
  }
  const latest = await storage.get([p + 'generation', p + 'profile', p + 'transfer', p + 'catalogIds']);
  if (revision !== revisions.get(key) || generation !== latest[p + 'generation'] || access !== JSON.stringify([vaultResponse(latest[p + 'profile']),
    vaultResponse(latest[p + 'transfer'])?.policies, latest[p + 'catalogIds']])) return [];
  if (generation) snapshots.set(key, { id, generation, access, items });
  return items;
}

export async function catalogDetail(storage, item, key) {
  const p = item.a + ':', slot = p + 'c:' + item.id;
  const read = () => storage.get([slot, p + 'profile', p + 'transfer', p + 'catalogIds']);
  const stored = await read(), raw = vaultResponse(stored[slot]), meta = vaultResponse(stored[p + 'transfer']), profile = vaultResponse(stored[p + 'profile']);
  if (!stored[p + 'catalogIds']?.includes(item.id) || !meta || !allowed(raw, meta) || raw.id !== item.id || raw.type !== item.type || raw.revisionDate !== item.rev ||
    category(raw) !== item.group || (raw.partialData != null) !== !!item.restricted ||
    (raw.reprompt === 1) !== item.reprompt || (raw.viewPassword === false) !== item.hidden) return null;
  const { data, attachments } = await withOwner(raw, profile, key, async owner => {
    if (item.restricted) {
      const { name, uris } = await restrictedDescription(raw, profile, owner);
      return { data: { name, ...(raw.type === 1 && { login: { uris: uris.map(uri => ({ uri })) } }) }, attachments: [] };
    }
    const data = await readItem(raw, owner);
    if (!raw.attachments?.length) return { data, attachments: [] };
    const itemKey = raw.key ? await decrypt(raw.key, owner) : owner;
    try { return { data, attachments: await attachmentDetails(raw.attachments, value => decStr(value, itemKey)) }; }
    finally { if (itemKey !== owner) clearKey(itemKey); }
  });
  async function current() {
    const latest = await read();
    return latest[p + 'catalogIds']?.includes(item.id) === true && JSON.stringify(stored[slot]) === JSON.stringify(latest[slot]) &&
      JSON.stringify(profile) === JSON.stringify(vaultResponse(latest[p + 'profile'])) &&
      !!latest[p + 'transfer'] && allowed(raw, vaultResponse(latest[p + 'transfer']));
  }
  return await current() ? { raw, data, attachments, current } : null;
}
