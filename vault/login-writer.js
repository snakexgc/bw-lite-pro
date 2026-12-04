import { loginTypeAllowed } from './item-types.js';
import { b64, clearKey, decrypt, encrypt, protocolError, unb64, wrapVaultKey } from '../platform/crypto.js';
import { activeLogin } from './login-details.js';
import { cipherBlob, openCipherBlob, sealCipherBlob } from './cipher-blob.js';
import { vaultKeyId } from '../platform/cose.js';
import { checkSyncKey, loginOrganizationKey, syncSecurityVersion } from './profile.js';
import { api } from '../auth/session.js';
import { submitCipher } from './cipher-request.js';
import { loginFieldsToBlob, updateLoginBlob, writeLegacyBlobFields, writeLoginFields } from './login-fields.js';

// A keyless personal item used its owner's vault key. Rotate each EncString
// into a fresh item key before sharing. Never wrap the personal vault key for
// the organization. This also rotates history, passkey and attachment metadata.
async function rotateCipher(value, from, to) {
  if (typeof value === 'string' && ((value.startsWith('2.') && value.includes('|')) || /^7\.[A-Za-z0-9+/]+=*$/.test(value))) {
    const bytes = await decrypt(value, from);
    try { return await encrypt(bytes, to); } finally { bytes.fill(0); }
  }
  if (value && typeof value === 'object') {
    for (const field of Object.keys(value)) value[field] = await rotateCipher(value[field], from, to);
  }
  return value;
}

// item: a decryptVault() entry to edit, or null to create. Starts from the synced (still encrypted) cipher so
// fields this client doesn't show (custom fields, passkeys, attachments, history) are sent back untouched.
async function saveCipher(s, userKey, item, v, authorize, confirm) {
  if (!loginTypeAllowed(v?.profile, item?.raw?.organizationId) || !loginTypeAllowed(v?.profile, v?.review?.organizationId ?? item?.raw?.organizationId))
    throw protocolError('vaultTypeUnavailable', 'Your vault policy restricts this item type');
  if (item?.raw?.edit === false) throw protocolError('readOnlyLogin', 'This login is read-only');
  if (item?.raw && !activeLogin(item.raw)) throw protocolError('loginIncomplete', 'Login is unavailable');
  if (item && (!item.raw || typeof item.raw !== 'object' || !item.id)) throw protocolError('loginIncomplete', 'Login data is incomplete; sync and try again');
  const sealed = cipherBlob(item?.raw);
  if (item?.raw.viewPassword === false && v?.review?.removePasskey) {
    throw protocolError('readOnlyLogin', 'This login is read-only');
  }
  if (!v || !Array.isArray(v.uris)) throw protocolError('invalidLoginUrls', 'Login URLs are invalid');
  const c = item ? structuredClone(item.raw) : { type: 1, organizationId: null, folderId: null, favorite: false, reprompt: 0, login: {} };
  const org = v.review?.organizationId, changeOwner = !!org && !c.organizationId;
  if (org && c.organizationId && c.organizationId !== org) throw protocolError('invalidLoginLocation', 'The selected owner is unavailable');
  let key = item?.key || userKey, generated, ownerKey;
  try {
    const blob = sealed && await openCipherBlob(sealed, key, decrypt, unb64, 'login');
    const organizationId = org || c.organizationId;
    if (changeOwner && c.attachments?.some(a => !a.key)) throw protocolError('legacyAttachmentShare', 'This attachment must be migrated before sharing');
    if (organizationId) ownerKey = await loginOrganizationKey(v.profile, userKey, organizationId);
    let securityVersion = v.profile?.securityVersion;
    if (!organizationId && userKey.length !== 64 && !Number.isSafeInteger(securityVersion)) {
      const sync = await api(s, '/sync', 'GET', undefined, authorize && (() => authorize(false)));
      await checkSyncKey(sync, userKey);
      securityVersion = await syncSecurityVersion(sync.profile, userKey);
    }
    const useBlob = !organizationId && userKey.length !== 64 && securityVersion >= 2;
    if (!c.key) {
      generated = crypto.getRandomValues(new Uint8Array(64));
      if (item) await rotateCipher(c, key, generated);
      key = generated;
    }
    if (generated || changeOwner) c.key = await wrapVaultKey(key, ownerKey ?? userKey);
    c.organizationId = organizationId;
    c.encryptedByKeyId = await vaultKeyId(ownerKey ?? userKey);

    if (blob) updateLoginBlob(blob, c, item, v);
    else await writeLoginFields(key, item, v, c, !!generated);
    delete c.data; // Cloud can echo a serialized legacy mirror in the response.
    if (useBlob) {
      const content = blob || await loginFieldsToBlob(c, key, item, v);
      c.data = await sealCipherBlob(content, key, wrapVaultKey, b64);
      for (const field of ['name', 'notes', 'login', 'fields', 'passwordHistory']) delete c[field];
    } else if (blob) await writeLegacyBlobFields(c, blob, key);
    return await submitCipher(s, item, v, c, authorize, changeOwner, confirm);
  } finally { clearKey(generated); clearKey(ownerKey); }
}

// Moves an item to the trash, as the official clients' Delete does (restorable there for 30 days).
const deleteCipher = (s, id, authorize) => api(s, `/ciphers/${encodeURIComponent(id)}/delete`, 'PUT', undefined, authorize, { expectJson: false, sdk: true });

export { deleteCipher, rotateCipher, saveCipher };
