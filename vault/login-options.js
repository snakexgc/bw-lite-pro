import { allowedItemType } from './item-types.js';
import { vaultResponse } from './sync-response.js';
import { api, cipherCollectionIds, decrypt, encrypt, loginOrganizationKey, clearKey } from '../platform/bitwarden.js';
import { applicablePolicies } from './policies.js';
import { organizationKeySource } from './profile.js';
import { mergeMiniCipher } from './cipher-request.js';
import { cipherWriteResponse, collectionEnvelope, isRestrictedReply, requestId } from './cipher-response.js';

const decoder = new TextDecoder();
const empty = () => ({ organizations: [], folders: [], collections: [], allowPersonal: true });
const issue = messageId => Object.assign(new Error(messageId), { messageId, messageArgs: [] });
const sameIds = (ids, other) => ids.length === other.length && ids.every(id => other.includes(id));

// Folder names use the user's key. Collection names use their organization's
// key. Keep the resulting display catalog encrypted with this vault's key.
export async function encryptedLoginOptions(sync, key) {
  const result = empty();
  const organizations = (sync.profile?.organizationsNew ?? sync.profile?.organizations ?? []).filter(o => o?.id && o.enabled !== false &&
    o.isMember !== false && (o.status == null || o.status === 2));
  const memberIds = new Set(organizations.map(org => org.id));
  for (const providerOrg of sync.profile?.providerOrganizations ?? []) {
    if (providerOrg?.id && !memberIds.has(providerOrg.id)) organizations.push({ ...providerOrg, isMember: false });
  }
  const ownershipPolicies = applicablePolicies(sync).filter(p => p.type === 5);
  result.allowPersonal = ownershipPolicies.length === 0;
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
          result.collections.push({ id: collection.id, organizationId: org.id, name: collection.defaultUserCollectionEmail ?? await nameOf(collection, orgKey),
            ...(collection.type === 1 && !collection.defaultUserCollectionEmail && { myItems: true }),
            readOnly: collection.readOnly === true, type: collection.type ?? 0 });
        } catch { /* Other collections in the same org can still be used. */ }
      }
      result.organizations.push({ id: org.id, name: org.name || org.id,
        ...(org.isMember === false && { member: false }),
        ...(ownershipPolicies.some(p => p.organizationId === org.id) && { requiresOwnership: true }) });
    } catch { /* Unsupported org keys cannot be selected for new credentials. */ }
    finally { clearKey(orgKey); }
  }
  return encrypt(JSON.stringify(result), key);
}

export async function saveLoginFiling(server, original, folderId, favorite, authorize) {
  const payload = { ...(folderId && { folderId: requestId(folderId) }), favorite };
  const raw = cipherWriteResponse(await api(server, '/ciphers/' + requestId(original.id) + '/partial', 'PUT', payload, authorize, { sdk: true }));
  if (!raw || raw.id !== requestId(original.id) || raw.type !== original.type || !raw.revisionDate ||
      (raw.organizationId ?? null) !== (original.organizationId ?? null) || raw.deletedDate || raw.archivedDate ||
      (original.edit != null && typeof raw.edit !== 'boolean') || (original.viewPassword != null && typeof raw.viewPassword !== 'boolean') ||
      (original.permissions && !raw.permissions)) throw issue('loginSaveUnconfirmed');
  raw.collectionIds = cipherCollectionIds(original) ?? [];
  return raw;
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
  if ((organizationId !== oldOrg || options.synchronized) && !options.organizations.some(o =>
    o.id === organizationId && (o.member !== false || organizationId === oldOrg))) return false;
  if (organizationId !== oldOrg && original?.raw?.permissions?.share === false) return false;
  const previous = original?.collectionIds || [], selected = values.collectionIds;
  if (oldOrg === organizationId && sameIds(selected, previous)) return true;
  if (oldOrg && (original?.raw?.viewPassword === false || original?.raw?.edit === false)) return false;
  if (!selected.length) return false;
  const available = options.collections.filter(c => c.organizationId === organizationId);
  const editable = id => available.find(c => c.id === id && !c.readOnly);
  if (previous.some(id => !selected.includes(id) && !editable(id))) return false;
  const sharedOnly = previous.length && previous.every(id => available.some(c => c.id === id && c.type === 0));
  return selected.every(id => previous.includes(id) || (editable(id) && !(sharedOnly && editable(id).type === 1)));
}

export async function prepareLoginLocation(local, accountId, key, item, changes, type = 1) {
  const location = {
    organizationId: changes.organizationId === undefined ? item?.organizationId ?? null : changes.organizationId,
    collectionIds: changes.collectionIds ?? item?.collectionIds ?? [],
    folderId: changes.folderId === undefined ? item?.folderId ?? null : changes.folderId,
  };
  const transferring = location.organizationId && location.organizationId !== item?.organizationId;
  const profileSlot = accountId + ':profile';
  const profile = vaultResponse((await local.get(profileSlot))[profileSlot]);
  const organizationKey = p => organizationKeySource(p, location.organizationId);
  async function validate() {
    const slot = accountId + ':transfer', metadata = vaultResponse((await local.get(slot))[slot]);
    if (metadata && (!allowedItemType(metadata, type, item?.organizationId) || !allowedItemType(metadata, type, location.organizationId)))
      throw issue('vaultTypeUnavailable');
    if (!acceptsLoginLocation(await readLoginOptions(local, accountId, key), location, item)) throw issue('invalidLoginLocation');
    if (!location.organizationId) return;
    // The organization key and sharing permission can change during encryption.
    const cipherSlot = transferring && item && accountId + ':c:' + item.id;
    const latest = await local.get(cipherSlot ? [profileSlot, cipherSlot] : profileSlot);
    const source = organizationKey(profile);
    if (source.some(value => !value) || JSON.stringify(organizationKey(vaultResponse(latest[profileSlot]))) !== JSON.stringify(source) ||
        (cipherSlot && (!latest[cipherSlot] || vaultResponse(latest[cipherSlot]).permissions?.share === false))) throw issue('invalidLoginLocation');
  }
  await validate();
  const assignment = item?.organizationId && !sameIds(location.collectionIds, item.collectionIds || [])
    ? { collections: location.collectionIds, originalCollections: item.collectionIds || [] } : null;
  return { location, profile, validate, assignment };
}

// The SDK updates collections separately and returns the new cipher details.
export async function applyLoginCollections({ local, accountId, key, server, raw, assignment, authorize }) {
  const { collections, originalCollections } = assignment;
  const organizationId = raw.organizationId;
  const allowed = async () => {
    if (raw.partialData != null || raw.edit === false || raw.viewPassword === false || !await authorize()) return false;
    const options = await readLoginOptions(local, accountId, key);
    return acceptsLoginLocation(options, { organizationId, collectionIds: collections },
      { organizationId, collectionIds: originalCollections });
  };
  const unassigned = originalCollections.length === 0;
  const path = '/ciphers/' + requestId(raw.id) + (unassigned ? '/shared-folders-admin' : '/shared-folders_v2');
  const reply = await api(server, path, 'PUT', { sharedFolderIds: collections.map(requestId) }, allowed, { sdk: true });
  const envelope = unassigned ? { cipher: reply } : collectionEnvelope(reply);
  if (isRestrictedReply(envelope, raw.id, unassigned)) return { raw: { id: raw.id, type: raw.type, organizationId }, inaccessible: true };
  const result = cipherWriteResponse(envelope.cipher, { mini: unassigned, details: true });
  const cipher = unassigned ? mergeMiniCipher(result, raw, raw) : result;
  if (cipher?.id !== requestId(raw.id) || (raw.type != null && cipher.type !== raw.type) ||
      cipher.organizationId !== requestId(organizationId)) throw issue('loginChanged');
  // A privilege-gated response only carries partial data. The previous full login is no longer usable.
  if (cipher.partialData != null) return { raw: cipher, inaccessible: true };
  // Collections are a server projection of the caller's effective access. Never infer them from the request.
  return { raw: cipher, previousAssignmentRev: raw.revisionDate };
}
