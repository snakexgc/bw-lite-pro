import { array, fail, inRange, nullableString, object, pick, te, validDate } from './validation.js';
import { b64, clearKey, decStr, decrypt, unb64 } from '../platform/bitwarden.js';
import { cipherBlob, openCipherBlob } from '../vault/cipher-blob.js';

import { secretFields, types } from '../vault/item-types.js';

const passkeyFields = ['credentialId', 'keyType', 'keyAlgorithm', 'keyCurve', 'keyValue', 'rpId', 'userHandle',
  'userName', 'counter', 'rpName', 'userDisplayName', 'discoverable'];

const exportMetadata = ['id', 'folderId', 'type', 'favorite', 'reprompt', 'revisionDate', 'creationDate', 'archivedDate'];

async function mapText(source, names, transform) {
  return Object.fromEntries(await Promise.all(names.map(async name => {
    const value = source[name];
    if (!nullableString(value)) throw fail('transferInvalidFile');
    return [name, value == null ? null : await transform(value)];
  })));
}

async function uriChecksum(uri) {
  return b64(await crypto.subtle.digest('SHA-256', te.encode(uri)));
}

// Convert only known export fields. Server permissions and attachment metadata never cross the file boundary.
async function mapContent(item, transform, direction = 'plain') {
  const type = Number.isInteger(item.type) && types[item.type], data = item[type];
  if (!type) throw fail('transferUnsupportedItem');
  if (!object(data) || typeof item.name !== 'string') throw fail('transferInvalidFile');
  const content = await mapText(item, ['name', 'notes'], transform);
  content.fields = await Promise.all(array(item.fields).map(async f => {
    if (!object(f) || !inRange(f.type, 0, 3) || (f.linkedId != null && !Number.isInteger(f.linkedId))) throw fail('transferInvalidFile');
    return { ...await mapText(f, ['name', 'value'], transform), type: f.type, linkedId: f.linkedId ?? null };
  }));
  content.passwordHistory = await Promise.all(array(item.passwordHistory).map(async row => {
    if (!object(row) || typeof row.password !== 'string' || !row.lastUsedDate || !validDate(row.lastUsedDate)) throw fail('transferInvalidFile');
    return { password: await transform(row.password), lastUsedDate: row.lastUsedDate };
  }));
  if (type === 'secureNote') {
    if (data.type != null && data.type !== 0) throw fail('transferUnsupportedItem');
    content.secureNote = { type: 0 };
    return content;
  }
  const detail = content[type] = await mapText(data, secretFields[type], transform);
  if (type === 'sshKey' && secretFields.sshKey.some(field => !detail[field])) throw fail('transferInvalidFile');
  if (type !== 'login') return content;
  if (!validDate(data.passwordRevisionDate) || (data.autofillOnPageLoad != null && typeof data.autofillOnPageLoad !== 'boolean') ||
      (data.httpAuthenticationEnabled != null && typeof data.httpAuthenticationEnabled !== 'boolean')) throw fail('transferInvalidFile');
  Object.assign(detail, { passwordRevisionDate: data.passwordRevisionDate ?? null,
    autofillOnPageLoad: data.autofillOnPageLoad ?? null,
    ...(data.httpAuthenticationEnabled != null && { httpAuthenticationEnabled: data.httpAuthenticationEnabled }) });
  const sourceUris = data.uris ?? (data.uri ? [{ uri: data.uri }] : []);
  detail.uris = await Promise.all(array(sourceUris).map(async row => {
    if (!object(row) || (row.match != null && !inRange(row.match, 0, 5)) || !nullableString(row.uriChecksum)) throw fail('transferInvalidFile');
    const mapped = { ...await mapText(row, ['uri'], transform), match: row.match ?? null };
    if (direction === 'encrypt' && row.uri != null) mapped.uriChecksum = await transform(await uriChecksum(row.uri));
    if (direction === 'decrypt' && row.uriChecksum && (mapped.uri == null || await transform(row.uriChecksum) !== await uriChecksum(mapped.uri)))
      throw fail('transferInvalidFile');
    if (direction === 'restricted' && row.uriChecksum != null) mapped.uriChecksum = row.uriChecksum;
    return mapped;
  }));
  detail.fido2Credentials = await Promise.all(array(data.fido2Credentials).map(async row => {
    if (!object(row) || !row.creationDate || !validDate(row.creationDate)) throw fail('transferInvalidFile');
    const mapped = { ...await mapText(row, passkeyFields, transform), creationDate: row.creationDate };
    const credential = direction === 'decrypt' ? mapped : row;
    if (direction !== 'restricted' && direction !== 'encrypt' &&
      (!/^\d+$/.test(credential.counter ?? '') || !Number.isSafeInteger(Number(credential.counter)) ||
       !['true', 'false'].includes(credential.discoverable) ||
       passkeyFields.slice(0, 6).some(field => !credential[field]))) throw fail('transferInvalidFile');
    return mapped;
  }));
  return content;
}

export function fromBlob(blob, type) {
  const { type: tag, ...detail } = blob.typeData;
  if (tag === 'secureNote') detail.type = detail.secureNoteType;
  if (tag === 'sshKey') detail.keyFingerprint = detail.fingerprint;
  if (tag === 'login') detail.fido2Credentials = array(detail.fido2Credentials).map(row => ({
    ...row, counter: String(row.counter), discoverable: String(row.discoverable),
  }));
  return { ...pick(blob, ['name', 'notes', 'fields', 'passwordHistory']), type, [tag]: detail };
}

function toBlob(item, type) {
  const detail = { ...item[type] };
  if (type === 'secureNote') {
    detail.secureNoteType = detail.type;
    delete detail.type;
  }
  if (type === 'sshKey') {
    detail.fingerprint = detail.keyFingerprint;
    delete detail.keyFingerprint;
  }
  if (type === 'login') detail.fido2Credentials = detail.fido2Credentials.map(row => ({
    ...row, counter: Number(row.counter), discoverable: row.discoverable === 'true',
  }));
  return { ...pick(item, ['name', 'notes', 'fields', 'passwordHistory']), typeData: { type, ...detail } };
}

async function readItem(raw, userKey) {
  const type = Number.isInteger(raw.type) && types[raw.type];
  if (!type) throw fail('transferUnsupportedItem');
  const sealed = cipherBlob(raw, type);
  const key = raw.key ? await decrypt(raw.key, userKey) : userKey;
  try {
    return sealed ? await mapContent(fromBlob(await openCipherBlob(sealed, key, decrypt, unb64, type), raw.type), value => value)
      : await mapContent(raw, value => decStr(value, key), 'decrypt');
  } finally {
    if (key !== userKey) clearKey(key);
  }
}

export { exportMetadata, mapContent, readItem, secretFields, toBlob, types };
