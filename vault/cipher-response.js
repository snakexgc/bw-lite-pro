import { PASSKEY_FIELDS } from '../platform/passkey.js';
import { secretFields } from './item-types.js';

function check(ok) {
  if (!ok) throw Object.assign(new Error('Invalid cipher write response'), { messageId: 'loginSaveUnconfirmed', messageArgs: [] });
}

// The SDK's generated models use explicit serde aliases, unlike BaseResponse.
// Both aliases for a field in the same message are an error even if equal.
function model(source, fields, preserveUnknown = false) {
  check(source && typeof source === 'object' && !Array.isArray(source));
  const out = preserveUnknown ? { ...source } : {};
  for (const name of fields) {
    const alias = name === 'type' || name === 'match' ? 'R#' + name : name[0].toUpperCase() + name.slice(1);
    if (Object.hasOwn(source, alias)) {
      check(!Object.hasOwn(source, name));
      out[name] = source[alias];
      delete out[alias];
    } else if (Object.hasOwn(source, name)) out[name] = source[name];
  }
  return out;
}

function strings(row, names) {
  for (const name of names) check(row[name] == null || typeof row[name] === 'string');
  return row;
}
const guid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

// Browser request builders validate the hyphenated GUID before entering WASM.
export function requestId(value) {
  if (typeof value !== 'string' || !guid.test(value))
    throw Object.assign(new Error('Invalid cipher identifier'), { messageId: 'loginIncomplete', messageArgs: [] });
  return value.toLowerCase();
}

// Response UUIDs are parsed directly by Rust, without the browser's GUID guard.
function uuid(value) {
  check(typeof value === 'string');
  if (/^[\da-f]{32}$/i.test(value)) value = value.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
  else if (value.length === 38 && value.startsWith('{') && value.endsWith('}')) value = value.slice(1, -1);
  else if (value.startsWith('urn:uuid:')) value = value.slice(9);
  check(guid.test(value));
  return value.toLowerCase();
}
function date(value) {
  check(typeof value === 'string' && /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:?\d\d)$/i.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value.slice(0, 10)).toISOString().slice(0, 10) === value.slice(0, 10));
}
function rows(record, name, read) {
  if (record[name] == null) return;
  check(Array.isArray(record[name]));
  record[name] = record[name].map(read);
}
function readLogin(source) {
  const text = ['uri', ...secretFields.login];
  const row = strings(model(source, [...text, 'uris', 'passwordRevisionDate', 'autofillOnPageLoad',
    'httpAuthenticationEnabled', 'fido2Credentials']), text);
  if (row.passwordRevisionDate != null) date(row.passwordRevisionDate);
  for (const name of ['autofillOnPageLoad', 'httpAuthenticationEnabled']) check(row[name] == null || typeof row[name] === 'boolean');
  rows(row, 'uris', entry => {
    const uri = model(entry, ['uri', 'uriChecksum', 'match']);
    check(uri.match == null || [0, 1, 2, 3, 4, 5].includes(uri.match));
    return strings(uri, ['uri', 'uriChecksum']);
  });
  rows(row, 'fido2Credentials', entry => {
    const p = strings(model(entry, [...PASSKEY_FIELDS, 'creationDate']), PASSKEY_FIELDS);
    for (const name of ['credentialId', 'keyType', 'keyAlgorithm', 'keyCurve', 'keyValue', 'rpId', 'counter', 'discoverable'])
      check(p[name] != null);
    date(p.creationDate);
    return p;
  });
  return row;
}

// CipherResponse and CipherMiniResponse do not carry collection membership.
// Only the two Details responses can replace the existing assignment.
export function cipherWriteResponse(source, { mini = false, details = false } = {}) {
  const text = ['object', 'key', 'name', 'notes', 'data', 'partialData'];
  const row = strings(model(source, [...text, 'id', 'type', 'organizationId', 'reprompt', 'organizationUseTotp',
    'creationDate', 'revisionDate', 'deletedDate', 'secureNote', ...Object.keys(secretFields), 'attachments', 'fields',
    'passwordHistory', 'folderId', 'favorite', 'archivedDate', 'edit', 'viewPassword', 'permissions',
    ...(details ? ['collectionIds', 'sharedFolderIds'] : [])]), text);
  row.id = uuid(row.id);
  for (const name of ['organizationId', 'folderId']) if (row[name] != null) row[name] = uuid(row[name]);
  for (const name of ['collectionIds', 'sharedFolderIds']) rows(row, name, uuid);
  date(row.creationDate);
  date(row.revisionDate);
  for (const name of ['deletedDate', 'archivedDate']) if (row[name] != null) date(row[name]);
  check(Number.isInteger(row.type) && row.type >= 1 && row.type <= 8);
  row.reprompt ??= 0;
  check([0, 1].includes(row.reprompt));
  for (const name of ['organizationUseTotp', 'edit', 'favorite', 'viewPassword']) check(row[name] == null || typeof row[name] === 'boolean');
  row.organizationUseTotp ??= mini || details;
  if (!mini) {
    row.favorite ??= false;
    row.edit ??= details;
    row.viewPassword ??= true;
  }
  if (row.permissions != null) {
    row.permissions = model(row.permissions, ['delete', 'restore', 'share']);
    check(typeof row.permissions.delete === 'boolean' && typeof row.permissions.restore === 'boolean');
  }
  if (row.login != null) row.login = readLogin(row.login);
  if (row.secureNote != null) {
    row.secureNote = model(row.secureNote, ['type']);
    check(row.secureNote.type === 0);
  }
  for (const [tag, names] of Object.entries(secretFields)) {
    if (tag !== 'login' && row[tag] != null) row[tag] = strings(model(row[tag], names, true), names);
  }
  if (row.sshKey != null) check(row.sshKey.privateKey != null);
  rows(row, 'fields', entry => {
    const field = model(entry, ['name', 'value', 'type', 'linkedId']);
    check([0, 1, 2, 3].includes(field.type));
    const n = field.linkedId;
    check(n == null || Number.isInteger(n) && (n === 100 || n === 101 || n >= 300 && n <= 305 || n >= 400 && n <= 418));
    return strings(field, ['name', 'value']);
  });
  rows(row, 'passwordHistory', entry => {
    const history = model(entry, ['password', 'lastUsedDate']);
    check(typeof history.password === 'string');
    date(history.lastUsedDate);
    return history;
  });
  rows(row, 'attachments', entry => {
    const names = ['object', 'id', 'url', 'fileName', 'key', 'size', 'sizeName'];
    return strings(model(entry, names), names);
  });
  return row;
}

export function collectionEnvelope(source) {
  const envelope = strings(model(source, ['object', 'cipher', 'unavailable']), ['object']);
  check(envelope.unavailable == null || typeof envelope.unavailable === 'boolean');
  return envelope;
}

// An explicitly restricted reply must never leave the old full record usable,
// even when the reduced envelope omits fields needed for a normal write.
export function isRestrictedReply({ cipher, unavailable }, id, admin) {
  if (!admin && (unavailable === true || cipher == null)) return true;
  return !!id && (cipher?.id ?? cipher?.Id) === id && (cipher.partialData ?? cipher.PartialData) != null;
}
