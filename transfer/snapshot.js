import { applicablePolicies } from '../vault/policies.js';
import { vaultResponse } from '../vault/sync-response.js';

export function transferMetadata(sync) {
  const { id, accountKeys } = sync.profile;
  return {
    profile: { id, accountKeys },
    userDecryption: { userKeyId: sync.userDecryption?.userKeyId },
    folders: sync.folders ?? [],
    policies: applicablePolicies(sync).filter(p => [5, 10, 15].includes(p.type)),
    organizationIds: [...new Set([...(sync.profile.organizationsNew ?? sync.profile.organizations ?? []),
      ...(sync.profile.providerOrganizations ?? [])].map(org => org.id))],
  };
}

export async function transferSnapshot(storage, id, needCiphers) {
  const prefix = id + ':';
  const stored = await storage.get([prefix + 'transfer', prefix + 'ids']);
  const metadata = vaultResponse(stored[prefix + 'transfer']), ids = stored[prefix + 'ids'];
  if (!metadata || !Array.isArray(ids)) return null;
  if (!needCiphers) return metadata;
  const slots = ids.map(itemId => prefix + 'c:' + itemId);
  const raw = await storage.get(slots);
  const ciphers = slots.map(slot => vaultResponse(raw[slot]));
  if (ciphers.some((row, i) => row?.id !== ids[i])) return null;
  return { ...metadata, ciphers };
}
