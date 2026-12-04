import * as bw from '../platform/bitwarden.js';
import { syncedOrganizationKeys } from './profile.js';
import { writeVaultList } from './cache.js';
import { applicablePolicies } from './policies.js';
import { allowedItemType } from './item-types.js';
import { encryptedLoginOptions } from './login-options.js';
import { sendPolicyFromSync } from '../send/policy.js';
import { transferMetadata } from '../transfer/snapshot.js';
import { passwordPolicyFromSync } from '../auth/master-password-policy.js';

export async function applyVaultSnapshot(local, session, accounts, a, key, previous, sync, started, stampHash) {
  const p = `${a.id}:`;
  const prev = new Map((previous ?? []).map((i) => [i.id, i]));
  const stored = await local.get([`${p}ids`, `${p}profile`]);
  const securityVersion = key.length === 64 ? 1 : await bw.syncSecurityVersion(sync.profile, key);
  if (securityVersion < (stored[`${p}profile`]?.securityVersion ?? 1)) throw Object.assign(new Error('Vault security version changed'), { messageId: 'vaultKeyChanged', messageArgs: [] });
  const policies = applicablePolicies(sync);
  const metadata = { policies };
  const organizations = [...(sync.profile.organizationsNew ?? sync.profile.organizations ?? []), ...(sync.profile.providerOrganizations ?? [])];
  const profile = { privateKey: sync.profile.privateKey ?? sync.profile.accountKeys?.publicKeyEncryptionKeyPair?.wrappedPrivateKey,
    ...syncedOrganizationKeys(sync.profile), securityVersion,
    ...(!allowedItemType(metadata, 1) && { loginAllowedOrganizations: organizations.filter(org => allowedItemType(metadata, 1, org.id)).map(org => org.id) }),
    requireUriChecksums: !!a.requireUriChecksums || bw.requiresUriChecksums(sync.profile) || bw.requiresUriChecksums(stored[`${p}profile`]) };
  const items = (await bw.listVault({ ...sync, profile }, key, prev)).map((i) => ({ ...i, a: a.id }));
  const ids = sync.ciphers.map((c) => c.id), keep = new Set(ids);
  const old = Array.isArray(stored[`${p}ids`]) ? stored[`${p}ids`] : [];
  // raw ciphers stored one key per item so editing reads just the one it needs
  const obsolete = old.filter(id => !keep.has(id)).map(id => `${p}c:${id}`);
  const d = sync.domains || {};
  const eq = [...(d.equivalentDomains || []), ...(d.globalEquivalentDomains || []).filter((g) => !g.excluded).map((g) => g.domains)];
  // only what decrypting needs; the rest of the profile (hint, names, security stamp) stays off disk
  const loginOptions = await encryptedLoginOptions(sync, key);
  const generatorPolicies = Array.isArray(policies) ? policies.filter(p => p?.type === 2 && p.enabled === true) : null;
  const next = accounts
    .map(row => row.id === a.id ? { ...row, lastSync: started, syncSchema: 1, securityStampHash: stampHash,
      sendPolicy: sendPolicyFromSync(sync), generatorPolicies, masterPasswordPolicy: passwordPolicyFromSync(sync),
      requireUriChecksums: profile.requireUriChecksums } : row);
  await writeVaultList(local, session, a.id, key, items, { accounts: next, [`${p}profile`]: profile, [`${p}loginOptions`]: loginOptions, [`${p}ids`]: ids, [`${p}eq`]: eq,
    [`${p}sends`]: sync.sends ?? [], [`${p}transfer`]: transferMetadata(sync),
    [`${p}catalogIds`]: sync.ciphers.filter(c => c.type !== 1 || c.partialData != null || c.deletedDate || c.archivedDate).map(c => c.id),
    ...Object.fromEntries(sync.ciphers.map(c => [`${p}c:${c.id}`, c])) }, obsolete);
  return items;
}
