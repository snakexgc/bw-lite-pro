import { decrypt, encrypt, loginOrganizationKey, clearKey } from './bw.js';

const decoder = new TextDecoder();
const empty = () => ({ organizations: [], folders: [], collections: [], allowPersonal: true });

// Folder names use the user's key. Collection names use their organization's
// key. Keep the resulting display catalog encrypted with this vault's key.
export async function encryptedLoginOptions(sync, key) {
  const result = empty();
  const organizations = (sync.profile?.organizations || []).filter(o => o?.id && o.key && o.enabled !== false &&
    o.isMember !== false && (o.status == null || o.status === 2));
  const policies = sync.policiesNew ?? sync.policies ?? [];
  result.allowPersonal = !policies.some(p => p.type === 5 && p.enabled === true &&
    organizations.some(o => o.id === p.organizationId && o.type !== 0 && o.type !== 1));
  async function nameOf(row, owner) {
    const bytes = await decrypt(row.name, owner);
    try { return decoder.decode(bytes); } finally { bytes.fill(0); }
  }
  for (const folder of sync.folders || []) {
    try { if (folder?.id) result.folders.push({ id: folder.id, name: await nameOf(folder, key) }); } catch { /* Inaccessible name. */ }
  }
  for (const org of organizations) {
    let orgKey;
    try {
      orgKey = await loginOrganizationKey(sync.profile, key, org.id);
      for (const collection of sync.collections || []) {
        if (!collection?.id || collection.organizationId !== org.id) continue;
        const assigned = collection.assigned === true || (collection.assigned == null && collection.object === 'collectionDetails');
        if (!assigned) continue;
        try {
          result.collections.push({ id: collection.id, organizationId: org.id, name: await nameOf(collection, orgKey),
            readOnly: collection.readOnly === true, type: collection.type ?? 0 });
        } catch { /* Other collections in the same org can still be used. */ }
      }
      result.organizations.push({ id: org.id, name: org.name || org.id });
    } catch { /* Unsupported org keys cannot be selected for new credentials. */ }
    finally { clearKey(orgKey); }
  }
  return encrypt(JSON.stringify(result), key);
}

export async function readLoginOptions(local, id, key) {
  const slot = id + ':loginOptions', catalog = (await local.get(slot))[slot];
  if (!catalog) return empty();
  const bytes = await decrypt(catalog, key);
  try { return { ...JSON.parse(decoder.decode(bytes)), synchronized: true }; } finally { bytes.fill(0); }
}

export function acceptsLoginLocation(options, values, original) {
  const organizationId = values.organizationId ?? null, oldOrg = original?.organizationId ?? null;
  if (values.folderId && values.folderId !== original?.folderId && !options.folders.some(f => f.id === values.folderId)) return false;
  if (!organizationId) return !oldOrg && options.allowPersonal && !values.collectionIds.length;
  if (oldOrg && organizationId !== oldOrg) return false;
  if ((organizationId !== oldOrg || options.synchronized) && !options.organizations.some(o => o.id === organizationId)) return false;
  if (organizationId !== oldOrg && original?.raw?.permissions?.share === false) return false;
  const previous = original?.collectionIds || [], selected = values.collectionIds;
  if (oldOrg === organizationId && selected.length === previous.length && selected.every(id => previous.includes(id))) return true;
  if (!selected.length) return false;
  const available = options.collections.filter(c => c.organizationId === organizationId);
  const editable = id => available.find(c => c.id === id && !c.readOnly);
  if (previous.some(id => !selected.includes(id) && !editable(id))) return false;
  const sharedOnly = previous.length && previous.every(id => available.some(c => c.id === id && c.type === 0));
  return selected.every(id => previous.includes(id) || (editable(id) && !(sharedOnly && editable(id).type === 1)));
}
