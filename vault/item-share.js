import { cipherCollectionIds, clearKey, loginOrganizationKey } from '../platform/bitwarden.js';
import { cachedServerFeature, serverFeature } from '../platform/server-features.js';
import { hasSendPremium } from '../send/policy.js';
import { readItem } from '../transfer/cipher-codec.js';

const sharingFlag = 'pm-34203-temporary-item-sharing';
export const cachedItemSharing = (cached, account) => cachedServerFeature(cached, account, sharingFlag);
export const itemSharingEnabled = (client, key, authorize, onVerified) =>
  serverFeature(client, key, sharingFlag, authorize, onVerified);

export function canShareItem(policy, raw) {
  if (!hasSendPremium(policy) || policy.disabled || !policy.itemSharing || !policy.types.includes('item') || policy.whoCanAccess === 1 ||
      !raw || raw.partialData != null || raw.viewPassword === false || raw.archivedDate || raw.deletedDate || raw.type === 5) return false;
  if (raw.organizationId && raw.edit === false) return false;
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
      collections: collections.length ? collections.flatMap(id => {
        const collection = locations.collections.find(col => col.id === id);
        return collection ? [collection.name] : [];
      }) : undefined };
  } finally { if (owner !== key) clearKey(owner); }
}
