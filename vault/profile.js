import { responseValue } from '../platform/transport.js';
import { vaultKeyId } from '../platform/cose.js';
import { verifySecurityState } from './security-state.js';
import { decrypt, protocolError, subtle, unb64 } from '../platform/crypto.js';

const cipherCollectionIds = raw => responseValue(raw, 'SharedFolderIds') ?? responseValue(raw, 'CollectionIds');

async function checkSyncKey(sync, key) {
  const serverKeyId = responseValue(responseValue(sync, 'UserDecryption'), 'UserKeyId');
  if (typeof serverKeyId === 'string' && serverKeyId && serverKeyId.toLowerCase() !== await vaultKeyId(key)) {
    throw protocolError('vaultKeyChanged', 'The vault encryption key changed. Sign in again to sync it.');
  }
}

async function syncSecurityVersion(profile, key) {
  if (key.length === 64) return 1;
  const keys = responseValue(profile, 'AccountKeys');
  const signingKey = responseValue(responseValue(keys, 'SignatureKeyPair'), 'WrappedSigningKey');
  const signedState = responseValue(responseValue(keys, 'SecurityState'), 'SecurityState');
  const signedPublicKey = responseValue(responseValue(keys, 'PublicKeyEncryptionKeyPair'), 'SignedPublicKey');
  try {
    if (![signingKey, signedState, signedPublicKey].every(value => typeof value === 'string' && value)) throw new Error();
    return await verifySecurityState({ signingKey, signedState, signedPublicKey }, key, decrypt, unb64);
  } catch {
    throw protocolError('vaultKeyChanged', 'The signed account security state could not be verified');
  }
}

// These keys are shared only within the current operation. Most individual fills
// use a personal login, which needs neither the profile RSA key nor any organization key.
export function organizationKeySource(profile, id) {
  const providerOrg = profile?.providerOrganizations?.find(org => org.id === id);
  if (providerOrg) return [profile.providers?.find(p => p.id === providerOrg.providerId)?.key ?? null, providerOrg.key ?? null];
  const direct = profile?.organizations?.find(org => org.id === id)?.key ?? profile?.organizationsNew?.find(org => org.id === id)?.key;
  return [direct ?? null];
}

export function syncedOrganizationKeys(profile) {
  const direct = new Map();
  for (const org of [...(profile.organizationsNew ?? []), ...(profile.organizations ?? [])]) {
    if (org.id && org.key) direct.set(org.id, { id: org.id, key: org.key });
  }
  return { organizations: [...direct.values()],
    providers: (profile.providers ?? []).map(({ id, key }) => ({ id, key })),
    providerOrganizations: (profile.providerOrganizations ?? []).map(({ id, providerId, key }) => ({ id, providerId, key })) };
}

function cipherKeyResolver(profile, userKey) {
  const privateKeys = new Map();
  const orgKeys = new Map();
  async function decryptSharedKey(wrapped) {
    const parts = typeof wrapped === 'string' && /^([3-6])\.([^|]+)(?:\|([^|]+))?$/.exec(wrapped);
    if (!parts || (Number(parts[1]) >= 5) !== !!parts[3])
      throw protocolError('unsupportedOrgKey', 'Missing or unsupported org key', wrapped?.[0] ?? '');
    if (parts[3]) unb64(parts[3]);
    const hash = ['3', '5'].includes(parts[1]) ? 'SHA-256' : 'SHA-1';
    const encryptedPrivateKey = profile.privateKey ?? profile.accountKeys?.publicKeyEncryptionKeyPair?.wrappedPrivateKey;
    if (!privateKeys.has(hash)) privateKeys.set(hash, decrypt(encryptedPrivateKey, userKey).then(async bytes => {
      try { return await subtle.importKey('pkcs8', bytes, { name: 'RSA-OAEP', hash }, false, ['decrypt']); }
      finally { bytes.fill(0); }
    }));
    return new Uint8Array(await subtle.decrypt({ name: 'RSA-OAEP' }, await privateKeys.get(hash), unb64(parts[2])));
  }
  async function orgKey(id) {
    const [wrapped, viaProvider] = organizationKeySource(profile, id);
    const key = await decryptSharedKey(wrapped);
    if (viaProvider === undefined) return key;
    try { return await decrypt(viaProvider, key); }
    finally { key.fill(0); }
  }
  return async c => {
    let key = userKey;
    if (c.organizationId) {
      if (!orgKeys.has(c.organizationId)) orgKeys.set(c.organizationId, orgKey(c.organizationId));
      key = await orgKeys.get(c.organizationId);
    }
    return c.key ? decrypt(c.key, key) : key;
  };
}

const loginOrganizationKey = (profile, userKey, organizationId) => cipherKeyResolver(profile, userKey)({ organizationId });

// Crypto V2 profiles include a signed security state. Persist only the enforcement
// decision alongside the encrypted ciphers, including once the account has upgraded.
function requiresUriChecksums(profile) {
  const keys = profile?.accountKeys ?? profile?.AccountKeys;
  return profile?.requireUriChecksums === true || keys?.securityState != null || keys?.SecurityState != null
    || keys?.signatureKeyPair != null || keys?.SignatureKeyPair != null;
}

export { checkSyncKey, cipherCollectionIds, cipherKeyResolver, loginOrganizationKey, requiresUriChecksums, syncSecurityVersion };
