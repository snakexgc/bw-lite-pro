import { accessTokenClaims } from '../auth/session.js';
import { cipherCollectionIds, clearKey, loginOrganizationKey } from '../platform/bitwarden.js';
import { serverCheck, serverFeature } from '../platform/server-features.js';
import { responseValue } from '../platform/transport.js';
import { readItem } from '../transfer/cipher-codec.js';

export const itemSharingEnabled = (client, key, authorize, onVerified) =>
  serverFeature(client, key, 'pm-34203-temporary-item-sharing', authorize, onVerified);

// /accounts/profile is the server's second account view. Both of its Premium fields are read like the
// sync profile. Resolves undefined while the server has not answered.
export async function accountPremium(client, key, authorize) {
  const answer = await serverCheck(client, key, '/accounts/profile', authorize);
  if (!answer) return undefined;
  return { premium: responseValue(answer.row, 'Premium') === true,
    fromOrganization: responseValue(answer.row, 'PremiumFromOrganization') === true };
}

// Premium as the account view and the access token confirm it. The token's claim covers a personal
// subscription only, and Bitwarden Cloud issues false for members whose Premium comes from an
// organization, so the claim decides only when no view names an organization.
export function premiumConfirmed(accessToken, view) {
  if (!view) return undefined;
  if (!view.premium && !view.fromOrganization) return false;
  return accessTokenClaims(accessToken).premium !== false || view.fromOrganization;
}

export function canShareItem(policy, raw) {
  if (!policy?.premium || policy.disabled || !policy.itemSharing || !policy.types.includes('item') || policy.whoCanAccess === 1 ||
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
      collections: collections.flatMap(id => locations.collections.filter(col => col.id === id).map(col => col.name)) };
  } finally { if (owner !== key) clearKey(owner); }
}
