import { api, b64, b64u, decrypt, encrypt, encryptFile } from './bw.js';

const te = new TextEncoder(), td = new TextDecoder();
const DAY = 86400000;
const MAX_FILE = 500 * 1024 * 1024;
const NONE = 2, PASSWORD = 1;
const validId = id => typeof id === 'string' && /^[\w-]+$/.test(id);
const fail = messageId => { throw Object.assign(new Error(messageId), { messageId, messageArgs: [] }); };
const pathFor = id => {
  if (!validId(id)) fail('sendInvalidResponse');
  return '/sends/' + id;
};

// The fragment contains a 128-bit Send seed. Only its vault-wrapped version
// goes to the server. Every field and file uses a key derived from that seed.
async function sendKey(seed) {
  if (seed.length !== 16) fail('sendInvalidResponse');
  const key = await crypto.subtle.importKey('raw', seed, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({
    name: 'HKDF', hash: 'SHA-256', salt: te.encode('bitwarden-send'), info: te.encode('send'),
  }, key, 512));
}

async function passwordProof(password, seed) {
  const key = await crypto.subtle.importKey('raw', te.encode(password), 'PBKDF2', false, ['deriveBits']);
  return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: seed, iterations: 100000 }, key, 256));
}

function authType(row) {
  return row.authType ?? (row.emails ? 0 : row.password ? PASSWORD : NONE);
}

async function readSend(row, userKey, server) {
  if (!row || !validId(row.id) || !validId(row.accessId) || ![0, 1].includes(row.type) ||
      !Number.isFinite(Date.parse(row.deletionDate))) fail('sendInvalidResponse');
  const seed = await decrypt(row.key, userKey);
  const key = await sendKey(seed);
  const field = async value => value == null ? '' : td.decode(await decrypt(value, key));
  const [name, notes, text, fileName] = await Promise.all([
    field(row.name), field(row.notes), field(row.text?.text), field(row.file?.fileName),
  ]);
  const auth = authType(row);
  return {
    id: row.id, accessId: row.accessId, server, urlKey: b64u(seed), type: row.type === 0 ? 'text' : 'file',
    name, notes, text, hidden: !!row.text?.hidden, fileName, fileSize: Number(row.file?.size ?? 0),
    maxAccessCount: row.maxAccessCount ?? null, accessCount: row.accessCount ?? 0,
    expirationDate: row.expirationDate ?? null, deletionDate: row.deletionDate, revisionDate: row.revisionDate,
    disabled: !!row.disabled, hideEmail: !!row.hideEmail, hasPassword: auth === PASSWORD, authType: auth,
    readOnly: ![NONE, PASSWORD].includes(auth) || !!row.emails,
  };
}

export async function listSends(session, userKey, authorize) {
  const result = await api(session, '/sends', 'GET', undefined, authorize);
  if (!Array.isArray(result?.data)) fail('sendInvalidResponse');
  return Promise.all(result.data.filter(row => row && [0, 1].includes(row.type)).map(async row => {
    try { return await readSend(row, userKey, session.server); }
    catch { return { id: row.id, type: row.type === 0 ? 'text' : 'file', unreadable: true, readOnly: true }; }
  }));
}

export function sendLink(server, item) {
  if (item.server !== server || !validId(item.accessId) || !/^[\w-]{22}$/.test(item.urlKey)) fail('sendInvalidResponse');
  const base = new URL(server);
  if (!['https:', 'http:'].includes(base.protocol) || base.username || base.password || base.search || base.hash) fail('sendInvalidResponse');
  const prefix = base.href === 'https://vault.bitwarden.com/' ? 'https://send.bitwarden.com/#' : base.href.replace(/\/?$/, '/') + '#/send/';
  return prefix + item.accessId + '/' + item.urlKey;
}

// Catch stale edits (including changes of access method made by other clients).
async function currentSend(session, item, userKey, authorize) {
  if (item.readOnly) fail('sendUnsupportedAuth');
  if (item.server !== session.server) fail('sendChanged');
  const row = await api(session, pathFor(item.id), 'GET', undefined, authorize);
  if (row?.id !== item.id || row.accessId !== item.accessId || row.revisionDate !== item.revisionDate ||
      authType(row) !== item.authType || row.type !== (item.type === 'text' ? 0 : 1)) fail('sendChanged');
  if (![NONE, PASSWORD].includes(authType(row)) || row.emails) fail('sendUnsupportedAuth');
  const seed = await decrypt(row.key, userKey);
  if (b64u(seed) !== item.urlKey) fail('sendChanged');
  return { row, seed };
}

function validate(draft, existing) {
  const { type, name, text, file, maxAccessCount, expirationDate, deletionDate } = draft;
  const end = Date.parse(deletionDate), expires = expirationDate == null ? null : Date.parse(expirationDate);
  const now = Date.now();
  if (!['text', 'file'].includes(type) || (existing && existing.type !== type) ||
      typeof name !== 'string' || !name.trim() || (type === 'text' && (typeof text !== 'string' || !text.length)) ||
      (type === 'file' && !existing && (!(file instanceof Blob) || !file.name)) ||
      (existing && file) || !Number.isFinite(end) || end <= now || end > now + 31 * DAY ||
      (expires !== null && (!Number.isFinite(expires) || expires > end)) ||
      (maxAccessCount != null && (!Number.isInteger(maxAccessCount) || maxAccessCount <= 0 || maxAccessCount > 2147483647))) {
    fail('sendInvalidData');
  }
  if (file?.size > MAX_FILE) fail('sendFileTooLarge');
}

async function checkAccess(authorize) {
  if (authorize && !await authorize()) fail('vaultClosedDuringSave');
}

async function azureUpload(url, data, renewUrl, authorize) {
  async function put(body, params, blob = false) {
    let target = new URL(url);
    if (Date.parse(target.searchParams.get('se')) < Date.now() + 1000) {
      url = (await renewUrl()).url;
      target = new URL(url);
    }
    if (target.protocol !== 'https:' || target.username || target.password) fail('sendInvalidResponse');
    for (const [name, value] of Object.entries(params)) target.searchParams.set(name, value);
    const headers = { 'x-ms-version': target.searchParams.get('sv') || '2020-10-02', 'x-ms-date': new Date().toUTCString() };
    if (blob) headers['x-ms-blob-type'] = 'BlockBlob';
    // SAS authorizes the storage request; never forward the vault bearer or cookies.
    await checkAccess(authorize);
    const result = await fetch(target, { method: 'PUT', headers, body, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' });
    if (result.status !== 201) fail('sendUploadFailed');
  }
  if (data.size <= 256 * 1024 * 1024) return put(data, {}, true);
  // Blob.slice shares the encrypted backing data. 4 MiB blocks also work on
  // storage accounts using older Azure service versions.
  const blockSize = 4 * 1024 * 1024, ids = [];
  for (let offset = 0; offset < data.size; offset += blockSize) {
    const id = btoa(String(ids.length).padStart(8, '0'));
    await put(data.slice(offset, offset + blockSize), { comp: 'block', blockid: id });
    ids.push(id);
  }
  await put('<BlockList>' + ids.map(id => '<Latest>' + id + '</Latest>').join('') + '</BlockList>', { comp: 'blocklist' });
}

async function createFile(session, request, file, key, authorize) {
  const data = await encryptFile(await file.arrayBuffer(), key);
  request.fileLength = data.size;
  const reservation = await api(session, '/sends/file/v2', 'POST', request, authorize);
  const row = reservation?.sendResponse;
  if (!validId(row?.id)) fail('sendInvalidResponse');
  // Even if the popup switches accounts or locks after reserving, undo only this
  // reservation with the token that created it. Never refresh a closed account.
  const rollback = { server: session.server, tokens: { access: session.tokens.access } };
  try {
    if (!validId(row.file?.id)) fail('sendInvalidResponse');
    const path = pathFor(row.id) + '/file/' + row.file.id;
    if (reservation.fileUploadType === 0) {
      const form = new FormData();
      form.append('data', data, request.file.fileName);
      await api(session, path, 'POST', form, authorize);
    } else if (reservation.fileUploadType === 1) {
      await azureUpload(reservation.url, data, () => api(session, path, 'GET', undefined, authorize), authorize);
    } else fail('sendInvalidResponse');
  } catch (e) {
    try { await deleteSend(rollback, row.id); } catch { fail('sendCleanupFailed'); }
    throw e;
  }
  return row;
}

export async function saveSend(session, userKey, draft, existing = null, authorize) {
  validate(draft, existing);
  const { row, seed } = existing ? await currentSend(session, existing, userKey, authorize) :
    { row: null, seed: crypto.getRandomValues(new Uint8Array(16)) };
  const key = await sendKey(seed);
  const request = {
    type: draft.type === 'text' ? 0 : 1,
    key: row?.key ?? await encrypt(seed, userKey), name: await encrypt(draft.name, key),
    notes: draft.notes ? await encrypt(draft.notes, key) : null, disabled: !!draft.disabled, hideEmail: !!draft.hideEmail,
    deletionDate: draft.deletionDate, expirationDate: draft.expirationDate ?? null, maxAccessCount: draft.maxAccessCount ?? null,
    authType: existing?.authType ?? NONE,
  };
  if (draft.password) {
    request.password = await passwordProof(draft.password, seed);
    // With an existing password the explicit Password enum tells Bitwarden to
    // keep its hash. Its legacy edit path accepts a new proof when the enum is omitted.
    if (existing?.hasPassword) delete request.authType;
    else request.authType = PASSWORD;
  }
  let result;
  if (draft.type === 'text') {
    request.text = { text: await encrypt(draft.text, key), hidden: !!draft.hidden };
  } else {
    request.file = { fileName: row?.file?.fileName ?? await encrypt(draft.file.name, key) };
  }
  if (existing) result = await api(session, pathFor(existing.id), 'PUT', request, authorize);
  else if (draft.type === 'text') result = await api(session, '/sends', 'POST', request, authorize);
  else result = await createFile(session, request, draft.file, key, authorize);
  return readSend(result, userKey, session.server);
}

export const deleteSend = (session, id, authorize) => api(session, pathFor(id), 'DELETE', undefined, authorize);

export async function removeSendPassword(session, userKey, existing, authorize) {
  await currentSend(session, existing, userKey, authorize);
  if (!existing.hasPassword) fail('sendUnsupportedAuth');
  const result = await api(session, pathFor(existing.id) + '/remove-password', 'PUT', undefined, authorize);
  return readSend(result, userKey, session.server);
}
