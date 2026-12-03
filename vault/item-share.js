import { cipherCollectionIds, clearKey, loginOrganizationKey } from '../bw.js';
import { serverFeature } from '../platform/server-features.js';
import { readItem } from '../transfer/cipher-codec.js';

export const itemSharingEnabled = (client, key, authorize, onVerified) =>
  serverFeature(client, key, 'pm-34203-temporary-item-sharing', authorize, onVerified);

export function canShareItem(policy, raw) {
  if (!policy?.premium || policy.disabled || !policy.itemSharing || !policy.types.includes('item') || policy.whoCanAccess === 1 ||
      !raw || raw.partialData != null || raw.viewPassword === false || raw.archivedDate || raw.deletedDate || raw.type === 5) return false;
  const collections = cipherCollectionIds(raw) ?? [];
  return !collections.length || policy.itemSharing.organizations.includes(raw.organizationId) ||
    collections.some(id => policy.itemSharing.collections.includes(id));
}

export async function shareSnapshot(raw, key, profile, locations) {
  const owner = raw.organizationId ? await loginOrganizationKey(profile, key, raw.organizationId) : key;
  try {
    const data = await readItem(raw, owner);
    if (data.login) data.login.fido2Credentials = [];
    data.passwordHistory = [];
    const collections = cipherCollectionIds(raw) ?? [];
    return { raw: { id: raw.id, type: raw.type, creationDate: raw.creationDate, revisionDate: raw.revisionDate }, data,
      folder: locations.folders.find(folder => folder.id === raw.folderId)?.name,
      organization: locations.organizations.find(org => org.id === raw.organizationId)?.name,
      collections: collections.flatMap(id => locations.collections.filter(col => col.id === id).map(col => col.name)) };
  } finally { if (owner !== key) clearKey(owner); }
}
