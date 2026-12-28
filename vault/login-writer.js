import { loginTypeAllowed } from './item-types.js';
import { b64, clearKey, decrypt, encrypt, protocolError, sha256, unb64, wrapVaultKey } from '../platform/crypto.js';
import { activeLogin } from './login-details.js';
import { cipherBlob, openCipherBlob, sealCipherBlob } from './cipher-blob.js';
import { vaultKeyId } from '../platform/cose.js';
import { loginOrganizationKey } from './profile.js';
import { api } from '../auth/session.js';
import { requestId } from './cipher-response.js';
import { submitCipher, usesCipherBlob } from './cipher-request.js';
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

// Refresh the attachment metadata, never the immutable attachment payload.
async function rewrapAttachments(attachments, key) {
  for (const row of attachments ?? []) {
    if (row.fileName) row.fileName = await rotateCipher(row.fileName, key, key);
    if (row.key) {
      const bytes = await decrypt(row.key, key);
      try { row.key = await wrapVaultKey(bytes, key); } finally { bytes.fill(0); }
    }
  }
}

// Start from the encrypted record so hidden fields and unknown metadata survive the edit.
async function saveCipher(s, userKey, item, v, authorize, confirm) {
  if (!loginTypeAllowed(v?.profile, item?.raw?.organizationId) || !loginTypeAllowed(v?.profile, v?.review?.organizationId ?? item?.raw?.organizationId))
    throw protocolError('vaultTypeUnavailable', 'Your vault policy restricts this item type');
  if (item?.raw?.edit === false) throw protocolError('readOnlyLogin', 'This login is read-only');
  if (item?.raw && !activeLogin(item.raw)) throw protocolError('loginIncomplete', 'Login is unavailable');
  if (item && (!item.raw || typeof item.raw !== 'object' || !item.id)) throw protocolError('loginIncomplete', 'Login data is incomplete; sync and try again');
  if (item?.raw.key && !item.key) throw protocolError('loginIncomplete', 'Missing item key');
  const sealed = cipherBlob(item?.raw);
  if (item?.raw.viewPassword === false && v?.review?.removePasskey) {
    throw protocolError('readOnlyLogin', 'This login is read-only');
  }
  if (!v || !Array.isArray(v.uris)) throw protocolError('invalidLoginUrls', 'Login URLs are invalid');
  const c = item ? structuredClone(item.raw) : { type: 1, organizationId: null, folderId: null, favorite: false, reprompt: 0, login: {} };
  const org = v.review?.organizationId, changeOwner = !!org && !c.organizationId;
  const addTotp = !!item && v.addTotp === true;
  if (addTotp && (c.viewPassword === false || changeOwner)) throw protocolError('readOnlyLogin', 'This login is read-only');
  if (org && c.organizationId && c.organizationId !== org) throw protocolError('invalidLoginLocation', 'The selected owner is unavailable');
  let key = item?.key || userKey, generated, ownerKey;
  try {
    const blob = sealed && await openCipherBlob(sealed, key, decrypt, unb64, 'login');
    if (addTotp && (blob ? blob.typeData.totp : c.login?.totp))
      throw protocolError('codesAlreadySet', 'This login already has an authenticator key');
    const organizationId = org || c.organizationId;
    if (changeOwner && c.attachments?.some(a => !a.key)) throw protocolError('legacyAttachmentShare', 'This attachment must be migrated before sharing');
    if (organizationId) ownerKey = await loginOrganizationKey(v.profile, userKey, organizationId);
    const useBlob = await usesCipherBlob(v.profile, userKey, organizationId);
    if (!c.key) {
      generated = crypto.getRandomValues(new Uint8Array(64));
      if (item) await rotateCipher(c, key, generated);
      key = generated;
    } else if (!addTotp && c.viewPassword !== false) {
      await rewrapAttachments(c.attachments, key);
      if (!sealed) {
        if (!v.review?.fields) await rotateCipher(c.fields, key, key);
        await rotateCipher(c.passwordHistory, key, key);
        if (!v.passkey && !v.review?.removePasskey) await rotateCipher(c.login?.fido2Credentials, key, key);
      }
    }
    if (!addTotp || generated) c.key = await wrapVaultKey(key, ownerKey ?? userKey);
    c.organizationId = organizationId;
    c.encryptedByKeyId = await vaultKeyId(ownerKey ?? userKey);

    if (addTotp) {
      if (blob) blob.typeData.totp = v.totp;
      else {
        // Preserve ciphertext on keyed logins. A keyless login is rotated above
        // and now needs checksums for every URI. Never sign an unverified URI.
        if (!c.login || (c.login.uri && !c.login.uris?.length) ||
            ((generated || useBlob) && (c.login.uris?.length ?? 0) !== item.uris.length))
          throw protocolError('vaultUnsupportedEdit', 'Login URLs cannot be preserved');
        c.login.totp = await encrypt(v.totp, key);
        if (generated && !useBlob) await Promise.all(item.uris.map(async (uri, index) => {
          c.login.uris[index].uriChecksum = await encrypt(b64(await sha256(uri)), key);
        }));
      }
    } else if (blob) updateLoginBlob(blob, c, item, v);
    else await writeLoginFields(key, item, v, c, !!generated);
    delete c.data; // Cloud can echo a serialized legacy mirror in the response.
    if (useBlob) {
      // Preserve positional match rules even when two identical URLs have different rules.
      const content = blob || await loginFieldsToBlob(c, key, item, addTotp ? { uris: item.uris, review: { uris: c.login.uris } } : v);
      c.data = await sealCipherBlob(content, key, wrapVaultKey, b64);
      for (const field of ['name', 'notes', 'login', 'fields', 'passwordHistory']) delete c[field];
    } else if (blob) await writeLegacyBlobFields(c, blob, key);
    return await submitCipher(s, item, v, c, authorize, changeOwner, confirm);
  } finally { clearKey(generated); clearKey(ownerKey); }
}

// Moves an item to the trash, as the official clients' Delete does (restorable there for 30 days).
const deleteCipher = async (s, id, authorize) => api(s, `/ciphers/${requestId(id)}/delete`, 'PUT', undefined, authorize, { expectJson: false, sdk: true });

export { deleteCipher, rewrapAttachments, rotateCipher, saveCipher };
