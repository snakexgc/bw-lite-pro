import { b64, b64u, clearKey, decrypt, unb64, vaultServerUrl } from '../platform/bitwarden.js';
import { cipherBlob, openCipherBlob } from '../vault/cipher-blob.js';
import { fromBlob, types as cipherTypes } from '../transfer/cipher-codec.js';

const te = new TextEncoder(), td = new TextDecoder();
export const EMAIL = 0, PASSWORD = 1, NONE = 2;
const types = ['text', 'file', 'item'];
export const validId = id => typeof id === 'string' && /^[\w-]+$/.test(id);
export const fail = messageId => { throw Object.assign(new Error(messageId), { messageId, messageArgs: [] }); };
export const pathFor = id => {
  if (!validId(id)) fail('sendInvalidResponse');
  return '/sends/' + id;
};

// The fragment contains a 128-bit Send seed. Only its vault-wrapped version
// goes to the server. Every field and file uses a key derived from that seed.
export async function sendKey(seed) {
  if (seed.length !== 16) fail('sendInvalidResponse');
  const key = await crypto.subtle.importKey('raw', seed, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({
    name: 'HKDF', hash: 'SHA-256', salt: te.encode('bitwarden-send'), info: te.encode('send'),
  }, key, 512));
}

export async function passwordProof(password, seed) {
  const key = await crypto.subtle.importKey('raw', te.encode(password), 'PBKDF2', false, ['deriveBits']);
  return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: seed, iterations: 100000 }, key, 256));
}

export function authType(row) {
  return row.authType ?? (row.password != null ? PASSWORD : row.emails != null ? EMAIL : NONE);
}

export async function readSend(row, userKey, server, summaryOnly = false) {
  if (!row || !validId(row.id) || !validId(row.accessId) || ![0, 1, 2].includes(row.type) ||
      !Number.isFinite(Date.parse(row.deletionDate))) fail('sendInvalidResponse');
  const seed = await decrypt(row.key, userKey);
  let key;
  try {
    key = await sendKey(seed);
    return await readFields(row, key, server, summaryOnly);
  } finally { seed.fill(0); clearKey(key); }
}

async function readFields(row, key, server, summaryOnly) {
  const field = async value => {
    if (value == null) return '';
    const bytes = await decrypt(value, key);
    try { return td.decode(bytes); }
    finally { bytes.fill(0); }
  };
  const [name, fileName] = await Promise.all([field(row.name), field(row.file?.fileName)]);
  const auth = authType(row);
  const summary = {
    id: row.id, accessId: row.accessId, server, wrappedKey: row.key, type: types[row.type],
    name, hidden: !!row.text?.hidden, fileName, fileSize: Number(row.file?.size ?? 0),
    maxAccessCount: row.maxAccessCount ?? null, accessCount: row.accessCount ?? 0,
    expirationDate: row.expirationDate ?? null, deletionDate: row.deletionDate, revisionDate: row.revisionDate,
    disabled: !!row.disabled, hideEmail: !!row.hideEmail, hasPassword: auth === PASSWORD, authType: auth,
    readOnly: ![NONE, PASSWORD, EMAIL].includes(auth),
  };
  if (summaryOnly) return summary;
  const [notes, text] = await Promise.all([field(row.notes), field(row.text?.text)]);
  let sharedItem;
  if (row.type === 2) {
    if (row.data?.encryptionVersion !== 1 || !validId(row.data.metadata?.itemId)) fail('sendInvalidResponse');
    const meta = row.data.metadata;
    const blob = await openCipherBlob(cipherBlob(row.data), key, decrypt, unb64, null);
    const type = cipherTypes.indexOf(blob.typeData.type);
    if (type <= 0) fail('sendInvalidResponse');
    sharedItem = { data: { fields: [], passwordHistory: [], ...fromBlob(blob, type) },
      raw: { type, id: meta.itemId, creationDate: meta.creationDate, revisionDate: meta.revisionDate },
      folder: meta.folderName == null ? undefined : await field(meta.folderName), organization: meta.organizationName,
      collections: meta.collectionNames == null ? undefined : await Promise.all(meta.collectionNames.map(field)), attachments: [] };
  }
  return { ...summary, notes, hasNotes: row.notes != null, text, sharedItem, emails: typeof row.emails === 'string' ? row.emails.split(',').map(v => v.trim()).filter(Boolean) : [],
    fileId: row.file?.id, fileSizeWire: row.file?.size, fileSizeName: row.file?.sizeName, itemId: row.data?.metadata?.itemId };
}

export function sendBase(server) {
  try { return vaultServerUrl(server); }
  catch (error) { fail(error.messageId === 'vaultRequiresHttps' ? 'sendRequiresHttps' : 'sendInvalidResponse'); }
}

export async function listSends(rows, userKey, server) {
  sendBase(server);
  if (!Array.isArray(rows)) fail('sendInvalidResponse');
  return Promise.all(rows.filter(row => validId(row?.id) && [0, 1, 2].includes(row.type)).map(async row => {
    try { return await readSend(row, userKey, server, true); }
    catch { return { id: row.id, server, type: types[row.type], unreadable: true }; }
  }));
}

export async function sendLink(server, item, userKey) {
  const base = sendBase(server);
  if (item.server !== server || !validId(item.accessId)) fail('sendInvalidResponse');
  const seed = await decrypt(item.wrappedKey, userKey);
  try {
    if (seed.length !== 16) fail('sendInvalidResponse');
    const prefix = base.href === 'https://vault.bitwarden.com/' ? 'https://send.bitwarden.com/#' : base.href.replace(/\/?$/, '/') + '#/send/';
    return prefix + item.accessId + '/' + b64u(seed);
  } finally { seed.fill(0); }
}

export async function readCachedSend(rows, userKey, item, authorize) {
  const row = Array.isArray(rows) ? rows.find(entry => entry?.id === item.id) : undefined;
  if (!row || row.accessId !== item.accessId) fail('sendInvalidResponse');
  const result = await readSend(row, userKey, item.server);
  await checkAccess(authorize);
  return result;
}

export async function checkAccess(authorize) {
  if (authorize && !await authorize()) fail('vaultClosedDuringSave');
}

export async function searchSends(rows, items, userKey, query, authorize) {
  const latest = new Map(rows.map(row => [row?.id, row]));
  const includes = value => typeof value === 'string' && value.toLocaleLowerCase().includes(query);
  const matches = await Promise.all(items.map(async item => {
    if ([item.name, item.fileName, item.id].some(includes)) return true;
    if (item.unreadable) return false;
    try {
      const current = await readSend(latest.get(item.id), userKey, item.server);
      return includes(current.notes) || includes(current.text);
    } catch { return false; }
  }));
  await checkAccess(authorize);
  return items.filter((_, index) => matches[index]);
}

