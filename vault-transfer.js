import { api, b64, unb64, checkSyncKey, clearKey, decrypt, decStr, encrypt, makeMasterKey, stretch, syncSecurityVersion, wrapVaultKey } from './bw.js';
import { cipherBlob, openCipherBlob, sealCipherBlob, vaultKeyId } from './cipher-blob.js';

const types = ['', 'login', 'secureNote', 'card', 'identity', 'sshKey', 'bankAccount', 'driversLicense', 'passport'];
const secretFields = {
  login: ['username', 'password', 'totp'],
  card: ['cardholderName', 'brand', 'number', 'expMonth', 'expYear', 'code'],
  identity: ['title', 'firstName', 'middleName', 'lastName', 'address1', 'address2', 'address3', 'city', 'state',
    'postalCode', 'country', 'company', 'email', 'phone', 'ssn', 'username', 'passportNumber', 'licenseNumber'],
  sshKey: ['privateKey', 'publicKey', 'keyFingerprint'],
  bankAccount: ['bankName', 'nameOnAccount', 'accountType', 'accountNumber', 'routingNumber', 'branchNumber',
    'pin', 'swiftCode', 'iban', 'bankContactPhone'],
  driversLicense: ['firstName', 'middleName', 'lastName', 'dateOfBirth', 'licenseNumber', 'issuingCountry',
    'issuingState', 'issueDate', 'expirationDate', 'issuingAuthority', 'licenseClass'],
  passport: ['surname', 'givenName', 'dateOfBirth', 'sex', 'birthPlace', 'nationality', 'issuingCountry',
    'passportNumber', 'passportType', 'nationalIdentificationNumber', 'issuingAuthority', 'issueDate', 'expirationDate'],
};
const passkeyFields = ['credentialId', 'keyType', 'keyAlgorithm', 'keyCurve', 'keyValue', 'rpId', 'userHandle',
  'userName', 'counter', 'rpName', 'userDisplayName', 'discoverable'];
const organizationOwnership = 5, disableExport = 10, restrictItemTypes = 15;
const te = new TextEncoder();
const fail = messageId => Object.assign(new Error(messageId), { messageId, messageArgs: [] });
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const nullableString = value => value == null || typeof value === 'string';
const inRange = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
const validDate = value => value == null || (typeof value === 'string' && Number.isFinite(Date.parse(value)));
const pick = (source, names) => Object.fromEntries(names.filter(name => Object.hasOwn(source, name)).map(name => [name, source[name]]));
const exportMetadata = ['id', 'folderId', 'type', 'favorite', 'reprompt', 'revisionDate', 'creationDate', 'archivedDate'];

async function mapText(source, names, transform) {
  return Object.fromEntries(await Promise.all(names.map(async name => {
    const value = source[name];
    if (!nullableString(value)) throw fail('transferInvalidFile');
    return [name, value == null ? null : await transform(value)];
  })));
}

function array(input) {
  if (input == null) return [];
  if (!Array.isArray(input)) throw fail('transferInvalidFile');
  return input;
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
    autofillOnPageLoad: data.autofillOnPageLoad ?? null, httpAuthenticationEnabled: data.httpAuthenticationEnabled === true });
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

function fromBlob(blob, type) {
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

async function encryptedItem(item, userKey, version, encryptedFor, encryptedByKeyId) {
  const key = crypto.getRandomValues(new Uint8Array(64));
  try {
    const metadata = { ...pick(item, ['type', 'favorite', 'reprompt', 'archivedDate']), organizationId: null, folderId: null,
      encryptedFor, encryptedByKeyId, key: await wrapVaultKey(key, userKey) };
    if (version >= 2) return { ...metadata, data: await sealCipherBlob(toBlob(item, types[item.type]), key, wrapVaultKey, b64) };
    return { ...metadata, ...await mapContent(item, value => encrypt(value, key), 'encrypt') };
  } finally { clearKey(key); }
}

// Match Bitwarden's import bounds before doing any password derivation on file-supplied parameters.
async function fileKey(password, { salt, kdfType, kdfIterations, kdfMemory, kdfParallelism }) {
  if (typeof salt !== 'string' || !/^[A-Za-z0-9+/]{22}==$/.test(salt) ||
      !(kdfType === 0 && inRange(kdfIterations, 5000, 2_000_000)) &&
      !(kdfType === 1 && inRange(kdfIterations, 2, 10) && inRange(kdfMemory, 16, 1024) && inRange(kdfParallelism, 1, 16)))
    throw fail('transferInvalidFile');
  const master = await makeMasterKey(password, '', { unlockSalt: salt, kdf: kdfType, kdfIterations, kdfMemory, kdfParallelism });
  try { return await stretch(master); }
  finally { clearKey(master); }
}

function parseJson(text) {
  try { return JSON.parse(text.replace(/^\uFEFF/, '')); }
  catch { throw fail('transferInvalidFile'); }
}

function csvRows(text) {
  const rows = [];
  let row = [], value = '', quoted = false, closed = false;
  const endCell = () => { row.push(value); value = ''; closed = false; };
  const endRow = () => { endCell(); if (row.some(Boolean)) rows.push(row); row = []; };
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') value += char;
      else if (text[i + 1] === '"') { value += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (char === ',') endCell();
    else if (char === '\r' || char === '\n') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      endRow();
    } else if (closed) throw fail('transferInvalidFile');
    else if (char === '"' && !value) quoted = true;
    else if (char === '"') throw fail('transferInvalidFile');
    else value += char;
  }
  if (quoted) throw fail('transferInvalidFile');
  endRow();
  return rows;
}

const csvColumns = ['folder', 'favorite', 'type', 'name', 'notes', 'fields', 'reprompt', 'archivedDate',
  'login_uri', 'login_username', 'login_password', 'login_totp'];
const csvCell = value => /[",\r\n]/.test(String(value ?? '')) ? `"${String(value).replaceAll('"', '""')}"` : String(value ?? '');

function readCsv(text) {
  const [header, ...rows] = csvRows(text.replace(/^\uFEFF/, ''));
  if (!header || !header.includes('name') || !header.includes('type') || new Set(header).size !== header.length) throw fail('transferInvalidFile');
  const requiredColumns = Math.max(header.indexOf('name'), header.indexOf('type')) + 1;
  const folders = new Map();
  const items = rows.map(row => {
    if (row.length < requiredColumns || row.length > header.length) throw fail('transferInvalidFile');
    const c = Object.fromEntries(header.map((column, i) => [column, row[i] ?? '']));
    if (c.collections) throw fail('transferPersonalOnly');
    const type = String(c.type).toLowerCase();
    if (!['login', 'note'].includes(type)) throw fail('transferUnsupportedItem');
    if (c.folder && !folders.has(c.folder)) folders.set(c.folder, { id: crypto.randomUUID(), name: c.folder });
    const fields = (c.fields ?? '').split(/\r?\n/).flatMap(field => {
      if (!field) return [];
      const index = field.lastIndexOf(': ');
      if (index < 0) throw fail('transferInvalidFile');
      return [{ name: field.slice(0, index), value: field.slice(index + 2), type: 0 }];
    });
    return { type: type === 'note' ? 2 : 1, folderId: folders.get(c.folder)?.id, name: c.name || '--',
      notes: c.notes || null, fields, favorite: !!c.favorite && c.favorite !== '0', reprompt: Number(c.reprompt || 0),
      archivedDate: c.archivedDate || null, ...(type === 'note' ? { secureNote: { type: 0 } } : { login: {
        username: c.login_username ?? c.username, password: c.login_password ?? c.password, totp: c.login_totp ?? c.totp,
        uris: csvRows(c.login_uri || c.uri || '').flat().filter(Boolean).map(uri => ({ uri })),
      } }) };
  });
  return { folders: [...folders.values()], items };
}

function writeCsv({ folders, items }) {
  const names = new Map(folders.map(folder => [folder.id, folder.name]));
  const rows = items.map(item => [names.get(item.folderId), item.favorite ? 1 : '', item.type === 1 ? 'login' : 'note',
    item.name, item.notes, item.fields.map(f => `${f.name ?? ''}: ${f.value ?? ''}`).join('\n'), item.reprompt, item.archivedDate,
    item.login?.uris.map(row => csvCell(row.uri)).join(','), item.login?.username, item.login?.password, item.login?.totp]);
  return [csvColumns, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n');
}

export async function readVaultFile(text, format, { password, userKey } = {}) {
  let source = format === 'csv' ? readCsv(text) : parseJson(text);
  if (!object(source)) throw fail('transferInvalidFile');
  if (format !== 'csv' && source.encrypted === true) {
    if (source.passwordProtected === true) {
      if (!password) throw fail('transferPasswordRequired');
      if (typeof source.encKeyValidation_DO_NOT_EDIT !== 'string' || !source.encKeyValidation_DO_NOT_EDIT ||
          typeof source.data !== 'string' || !source.data) throw fail('transferInvalidFile');
      const key = await fileKey(password, source);
      try {
        try { await decStr(source.encKeyValidation_DO_NOT_EDIT, key); }
        catch { throw fail('transferWrongFilePassword'); }
        try { source = parseJson(await decStr(source.data, key)); }
        catch { throw fail('transferInvalidFile'); }
      } finally { clearKey(key); }
      if (!object(source) || source.encrypted !== false) throw fail('transferInvalidFile');
    } else {
      if (!userKey || typeof source.encKeyValidation_DO_NOT_EDIT !== 'string' || !source.encKeyValidation_DO_NOT_EDIT)
        throw fail('transferInvalidFile');
      try { await decStr(source.encKeyValidation_DO_NOT_EDIT, userKey); }
      catch { throw fail('transferWrongAccount'); }
    }
  } else if (source.encrypted != null && source.encrypted !== false) throw fail('transferInvalidFile');
  if (!Array.isArray(source.items) || !source.items.every(object)) throw fail('transferInvalidFile');
  if (source.collections != null || source.items.some(item => item.organizationId != null || item.collectionIds?.length))
    throw fail('transferPersonalOnly');
  const restricted = source.encrypted === true;
  const folders = [], folderIds = new Set();
  for (const folder of array(source.folders)) {
    if (object(folder) && [null, undefined, ''].includes(folder.id) && [null, undefined, ''].includes(folder.name)) continue;
    if (!object(folder) || typeof folder.id !== 'string' || !folder.id || folderIds.has(folder.id) ||
        typeof folder.name !== 'string' || !folder.name) throw fail('transferInvalidFile');
    folderIds.add(folder.id);
    folders.push({ id: folder.id, name: restricted ? await decStr(folder.name, userKey) : folder.name });
  }
  const items = [];
  for (const row of source.items) {
    if (row.deletedDate != null) continue;
    if (!nullableString(row.folderId) || !validDate(row.archivedDate) || (row.reprompt != null && !inRange(row.reprompt, 0, 1)) ||
        (row.favorite != null && typeof row.favorite !== 'boolean')) throw fail('transferInvalidFile');
    const item = restricted ? await readItem(row, userKey) : await mapContent(row, value => value);
    items.push({ ...item, name: item.name || '--', type: row.type, folderId: row.folderId ?? null, favorite: row.favorite === true,
      reprompt: row.reprompt ?? 0, archivedDate: row.archivedDate ?? null, passwordHistory: item.passwordHistory.slice(0, 5) });
  }
  if (!items.length && !folders.length) throw fail('transferEmptyFile');
  return { items, folders };
}

const policies = sync => (sync.policiesNew ?? sync.policies ?? []).filter(policy => policy.enabled === true);
const restrictedItemTypes = active => new Set(active.filter(policy => policy.type === restrictItemTypes)
  .flatMap(policy => Array.isArray(policy.data) ? policy.data : [3]));

export async function makeVaultFile(sync, userKey, format, password) {
  await checkSyncKey(sync, userKey);
  const active = policies(sync);
  if (active.some(policy => [organizationOwnership, disableExport].includes(policy.type))) throw fail('transferExportBlocked');
  const restrictedTypes = restrictedItemTypes(active);
  if (!Array.isArray(sync.ciphers) || !Array.isArray(sync.folders)) throw fail('transferInvalidVault');
  const raw = sync.ciphers.filter(row => row.organizationId == null && !row.deletedDate && row.partialData == null && row.viewPassword !== false &&
    !restrictedTypes.has(row.type) && (format !== 'csv' || row.type === 1 || row.type === 2));
  const accountRestricted = format === 'account';
  const folders = await Promise.all(sync.folders.filter(folder => folder.id).map(async ({ id, name }) => ({
    id, name: accountRestricted ? name : await decStr(name, userKey),
  })));
  const items = [];
  for (const row of raw) {
    let content;
    if (accountRestricted) {
      const type = Number.isInteger(row.type) && types[row.type];
      if (!type) throw fail('transferUnsupportedItem');
      content = cipherBlob(row, type) ? { data: row.data } : await mapContent(row, value => value, 'restricted');
      if (row.key) content.key = row.key;
    } else content = await readItem(row, userKey);
    items.push({ ...pick(row, exportMetadata), organizationId: null, collectionIds: null, ...content });
  }
  if (format === 'csv') return writeCsv({ folders, items });
  if (accountRestricted) return JSON.stringify({ encrypted: true,
    encKeyValidation_DO_NOT_EDIT: await encrypt(crypto.randomUUID(), userKey), folders, items }, null, 2);
  const clear = JSON.stringify({ encrypted: false, folders, items }, null, 2);
  if (format !== 'password') return clear;
  if (!password) throw fail('transferPasswordRequired');
  const config = { salt: b64(crypto.getRandomValues(new Uint8Array(16))), kdfType: 0, kdfIterations: 600_000 };
  const key = await fileKey(password, config);
  try {
    return JSON.stringify({ encrypted: true, passwordProtected: true, ...config,
      encKeyValidation_DO_NOT_EDIT: await encrypt(crypto.randomUUID(), key), data: await encrypt(clear, key) }, null, 2);
  } finally { clearKey(key); }
}

export async function importVault(s, sync, userKey, { folders, items }, authorize) {
  await checkSyncKey(sync, userKey);
  const active = policies(sync), restrictedTypes = restrictedItemTypes(active);
  if (active.some(policy => policy.type === organizationOwnership) || items.some(item => restrictedTypes.has(item.type)))
    throw fail('transferImportBlocked');
  const version = await syncSecurityVersion(sync.profile, userKey);
  const encryptedByKeyId = await vaultKeyId(userKey);
  const encryptedFor = sync.profile?.id;
  if (typeof encryptedFor !== 'string' || !encryptedFor) throw fail('transferInvalidVault');
  const encryptedFolders = [];
  const folderIndex = new Map();
  for (const folder of folders) {
    folderIndex.set(folder.id, encryptedFolders.length);
    encryptedFolders.push({ name: await encrypt(folder.name, userKey) });
  }
  const ciphers = [], folderRelationships = [];
  for (const item of items) {
    if (folderIndex.has(item.folderId)) folderRelationships.push({ key: ciphers.length, value: folderIndex.get(item.folderId) });
    ciphers.push(await encryptedItem(item, userKey, version, encryptedFor, encryptedByKeyId));
  }
  let dispatched = false;
  try {
    await api(s, '/ciphers/import', 'POST', { ciphers, folders: encryptedFolders, folderRelationships }, async writing => {
      if (!await authorize()) return false;
      if (writing) dispatched = true;
      return true;
    }, { expectJson: false });
  } catch (error) {
    if (!dispatched) throw error;
    const status = error.messageId === 'apiFailed' && error.messageArgs[2];
    // A lost or server-error response may follow a successful write. Never retry a bulk import automatically.
    if (!status || status >= 500) throw fail('transferImportUnconfirmed');
    throw fail(status === 413 ? 'transferFileTooLarge' : 'transferImportRejected');
  }
}
