import { allowedItemType, loginTypeAllowed } from './item-types.js';
import * as bw from '../platform/bitwarden.js';
import { activeLogin } from './login-details.js';
import { readLoginOptions } from './login-options.js';
import { summaryPlacement } from './login-summary.js';
import { vaultResponse } from './sync-response.js';

const decoder = new TextDecoder();
const issue = messageId => Object.assign(new Error(messageId), { messageId, messageArgs: [] });

// Old versions stored full login values in session storage. Remove those slots
// without reading their contents; encrypted ciphers remain available offline.
export async function clearLegacyLists(session, accountIds, local) {
  const keys = session.getKeys ? await session.getKeys()
    : accountIds ? accountIds.flatMap(id => [id + ':list', id + ':summary', id + ':summary6', id + ':summary7']) : Object.keys(await session.get(null));
  const legacy = keys.filter(key => /:(list|summary|summary6|summary7)$/.test(key));
  if (local && accountIds) {
    // An interrupted upgrade can leave both generations on disk even with a
    // usable session cache. Force one authenticated disk read to finish it.
    const live = new Set(keys);
    const ids = accountIds.filter(id => !session.getKeys || live.has(id + ':summary8'));
    if (ids.length) {
      const old = ids.flatMap(legacyIndexes);
      const present = local.getKeys ? new Set(await local.getKeys()) : new Set(Object.keys(await local.get(old)));
      for (const id of ids) if (legacyIndexes(id).some(slot => present.has(slot))) legacy.push(id + ':summary8');
    }
  }
  if (legacy.length) await session.remove(legacy);
}

export function legacyIndexes(id) {
  return [':index', ':index2', ':index3', ':index4', ':index5', ':index6', ':index7'].map(suffix => id + suffix);
}

// Upgrade old summaries offline, under the same account lock as the list read.
// Only inspect filing IDs on matching active ciphers, never decrypt their fields.
export async function hydrateLoginPlacement(local, id, key, items) {
  const missing = items.filter(item => item.a === id && item.folderId === undefined);
  if (!missing.length) return false;
  const options = await readLoginOptions(local, id, key);
  if (!options.folders?.length && !options.collections?.length) return false;
  let changed = false;
  for (let i = 0; i < missing.length; i += 64) {
    const slots = missing.slice(i, i + 64).map(item => id + ':c:' + item.id);
    const batch = await local.get(slots);
    for (const [offset, slot] of slots.entries()) {
      const item = missing[i + offset], raw = vaultResponse(batch[slot]);
      if (!activeLogin(raw) || raw.id !== item.id || raw.revisionDate !== item.rev) continue;
      Object.assign(item, summaryPlacement(raw));
      changed = true;
    }
  }
  return changed;
}

function cachedProfile(profile) {
  profile = vaultResponse(profile);
  // Older versions discarded accountKeys, so a missing state cannot prove a
  // keyless cipher belongs to Crypto V1. Sync records the actual decision.
  return profile && typeof profile.requireUriChecksums !== 'boolean' && !Object.hasOwn(profile, 'accountKeys')
    ? { ...profile, requireUriChecksums: true } : profile;
}

// The encrypted disk index remains authoritative if a large unlocked vault
// exceeds the browser's session-storage quota. Drop a stale smaller snapshot.
export async function writeVaultSummary(session, id, json) {
  const slot = id + ':summary8';
  try {
    await session.set({ [slot]: json });
    return true;
  } catch (error) {
    const exists = session.getKeys ? (await session.getKeys()).includes(slot) : (await session.get(slot))[slot] != null;
    if (exists) await session.remove(slot);
    if (!/quota/i.test(error?.name + ' ' + error?.message)) throw error;
    return false;
  }
}

// Called under the shared state lock. Retire the old session summary before
// replacing the complete disk generation, then publish its new session copy.
export async function writeVaultList(local, session, id, key, items, changes, obsolete = []) {
  if (!bw.isVaultList(items)) throw issue('invalidVaultCache');
  const list = JSON.stringify(items);
  const index = await bw.encrypt(list, key);
  await session.remove(id + ':summary8');
  await local.set({ ...changes, ...Object.fromEntries(obsolete.map(slot => [slot, null])),
    [id + ':index8']: index, [id + ':generation']: crypto.randomUUID() });
  await local.remove([...legacyIndexes(id), ...obsolete]);
  await writeVaultSummary(session, id, list);
}

const collator = new Intl.Collator();
export async function cacheSavedCipher(local, session, id, key, raw) {
  const p = id + ':', slot = p + 'summary8';
  const stored = await local.get([p + 'ids', p + 'profile']);
  const ids = Array.isArray(stored[p + 'ids']) ? stored[p + 'ids'] : [];
  const [summary] = await bw.listVault({ profile: cachedProfile(stored[p + 'profile']), ciphers: [raw] }, key);
  if (!summary) throw issue('decryptLoginFailed');
  let base;
  const cached = (await session.get(slot))[slot];
  if (typeof cached === 'string') {
    try { base = JSON.parse(cached); } catch { /* Read the disk generation. */ }
  }
  if (!bw.isVaultList(base) || !base.every(item => item.a === id)) base = await readVaultIndex(local, id, key) ?? [];
  const items = [...base.filter(item => item.id !== raw.id), { ...summary, a: id }].sort((a, b) =>
    collator.compare(a.name, b.name) || collator.compare(a.username, b.username));
  await writeVaultList(local, session, id, key, items, { [p + 'c:' + raw.id]: raw, [p + 'ids']: ids.includes(raw.id) ? ids : [...ids, raw.id] });
  return items;
}

// A collection assignment can remove the account's last access to an item.
// Invalidate both summaries before another background fill can reuse it.
export async function removeInaccessibleCipher(local, session, id, cipherId) {
  const p = id + ':', slot = p + 'c:' + cipherId;
  const ids = (await local.get(p + 'ids'))[p + 'ids'];
  await session.remove(p + 'summary8');
  await local.set({ [p + 'index8']: null, [p + 'generation']: crypto.randomUUID(), [slot]: null,
    ...(Array.isArray(ids) && { [p + 'ids']: ids.filter(value => value !== cipherId) }) });
  await local.remove([slot, ...legacyIndexes(id)]);
}

// Called under the account's storage lock. Migrate or rebuild from local data
// so upgrading an offline vault does not require a sync or another sign-in.
export async function readVaultIndex(local, id, key) {
  const index = id + ':index8', obsolete = legacyIndexes(id);
  async function read(slot) {
    const value = (await local.get(slot))[slot];
    if (!value) return null;
    let bytes;
    try {
      bytes = await bw.decrypt(value, key);
      const items = JSON.parse(decoder.decode(bytes));
      if (!Array.isArray(items)) return null;
      if (slot !== index) return items;
      if (bw.isVaultList(items)) return items.map(item => ({ ...item, a: id }));
    } catch { /* Fall back to the encrypted source ciphers. */ }
    finally { bytes?.fill(0); }
    return null;
  }
  const current = await read(index);
  if (current) {
    await local.remove(obsolete);
    return current;
  }
  const stored = await local.get([id + ':ids', id + ':profile']);
  const profile = cachedProfile(stored[id + ':profile']);
  let ids = stored[id + ':ids'];
  if (!Array.isArray(ids)) {
    // Old rows never verified URI checksums. Only use them to locate encrypted
    // source records when the legacy ID directory itself is unavailable.
    const legacy = await read(id + ':index7') ?? await read(id + ':index6') ?? await read(id + ':index5') ?? await read(id + ':index4');
    if (!legacy?.every(i => typeof i?.id === 'string')) return null;
    ids = legacy.map(i => i.id);
  }
  if (!profile) return null;
  const slots = ids.map(itemId => id + ':c:' + itemId);
  const raw = await local.get(slots);
  const ciphers = slots.map(slot => vaultResponse(raw[slot]));
  if (ciphers.some((cipher, i) => cipher?.id !== ids[i])) return null;
  const items = (await bw.listVault({ ciphers, profile }, key)).map(item => ({ ...item, a: id }));
  if (!items.length && ciphers.some(c => activeLogin(c) && loginTypeAllowed(profile, c.organizationId))) return null;
  await local.set({ [index]: await bw.encrypt(JSON.stringify(items), key) });
  await local.remove(obsolete);
  return items;
}

// The caller checks that its account and session are still unlocked before
// using the result. Match the actual encrypted item's revision and policies
// so a stale button cannot authorize an updated or restricted credential.
export function cipherPlacement(raw) {
  return JSON.stringify([raw.organizationId ?? null, raw.folderId ?? null, !!raw.favorite, [...(bw.cipherCollectionIds(raw) || [])].sort()]);
}

async function selectedCipher(local, summary) {
  const id = summary.a, slot = id + ':c:' + summary.id, profileSlot = id + ':profile';
  const policySlot = id + ':transfer';
  const stored = await local.get([slot, profileSlot, policySlot]), raw = vaultResponse(stored[slot]);
  if (!raw || raw.id !== summary.id || raw.type !== 1 || raw.deletedDate != null || raw.archivedDate != null) throw issue('loginUnavailable');
  if (raw.partialData != null || (summary.requireShare && raw.permissions?.share === false)) throw issue('readOnlyLogin');
  if (summary.placement && summary.placement !== cipherPlacement(raw)) throw issue('loginChanged');
  if ((summary.raw && (raw.edit === false) !== (summary.raw.edit === false)) ||
      raw.revisionDate !== summary.rev || (raw.reprompt === 1) !== !!summary.reprompt ||
      (raw.viewPassword === false) !== (summary.viewPassword === false)) throw issue('loginChanged');
  const profile = cachedProfile(stored[profileSlot]);
  if (!loginTypeAllowed(profile, raw.organizationId) || (stored[policySlot] && !allowedItemType(vaultResponse(stored[policySlot]), 1, raw.organizationId)))
    throw issue('vaultTypeUnavailable');
  if (raw.organizationId && !profile) throw issue('profileMissing');
  if (summary.uriStamp && summary.uriStamp !== await bw.uriSourceStamp(raw, profile)) throw issue('loginChanged');
  return { raw, profile };
}

// The Codes page only needs a guard for the worker, not decrypted login fields.
export async function totpTarget(local, summary) {
  const { raw, profile } = await selectedCipher(local, summary);
  if (raw.edit === false || raw.viewPassword === false) throw issue('readOnlyLogin');
  return { ...summary, raw, uriStamp: summary.uriStamp || await bw.uriSourceStamp(raw, profile) };
}

export async function vaultItemIsCurrent(local, summary, expectedRaw) {
  try {
    const { raw } = await selectedCipher(local, summary);
    return !expectedRaw || JSON.stringify(raw) === JSON.stringify(expectedRaw);
  }
  catch { return false; }
}

export async function readVaultItem(local, summary, userKey, purpose = 'full') {
  if (!userKey) throw issue('loginUnavailable');
  const { raw, profile } = await selectedCipher(local, summary);
  const item = await bw.decryptLogin(raw, profile || {}, userKey, purpose);
  return { ...summary, ...item, a: summary.a };
}
