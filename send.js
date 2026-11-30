import { api, b64, b64u, clearKey, decrypt, encrypt, encryptFile, vaultServerUrl } from './bw.js';
import { withStateLock } from './coord.js';

const te = new TextEncoder(), td = new TextDecoder();
const DAY = 86400000;
const MAX_FILE = 500 * 1024 * 1024;
const NONE = 2, PASSWORD = 1;
const sdkSendFlag = 'pm-30110-sdk-sends-api';
const SEND_CONFIG_TTL = 60 * 60e3;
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

async function readSend(row, userKey, server, summaryOnly = false) {
  if (!row || !validId(row.id) || !validId(row.accessId) || ![0, 1].includes(row.type) ||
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
    id: row.id, accessId: row.accessId, server, wrappedKey: row.key, type: row.type === 0 ? 'text' : 'file',
    name, hidden: !!row.text?.hidden, fileName, fileSize: Number(row.file?.size ?? 0),
    maxAccessCount: row.maxAccessCount ?? null, accessCount: row.accessCount ?? 0,
    expirationDate: row.expirationDate ?? null, deletionDate: row.deletionDate, revisionDate: row.revisionDate,
    disabled: !!row.disabled, hideEmail: !!row.hideEmail, hasPassword: auth === PASSWORD, authType: auth,
    readOnly: ![NONE, PASSWORD].includes(auth) || !!row.emails,
  };
  if (summaryOnly) return summary;
  const [notes, text] = await Promise.all([field(row.notes), field(row.text?.text)]);
  return { ...summary, notes, text };
}

function sendBase(server) {
  try { return vaultServerUrl(server); }
  catch (error) { fail(error.messageId === 'vaultRequiresHttps' ? 'sendRequiresHttps' : 'sendInvalidResponse'); }
}

export function sendManagementUrl(server) {
  return sendBase(server).href.replace(/\/?$/, '/') + '#/sends';
}

export async function listSends(session, userKey, authorize) {
  sendBase(session.server);
  const result = await api(session, '/sends', 'GET', undefined, authorize);
  if (!Array.isArray(result?.data)) fail('sendInvalidResponse');
  return Promise.all(result.data.filter(row => validId(row?.id) && [0, 1].includes(row.type)).map(async row => {
    try { return await readSend(row, userKey, session.server, true); }
    catch { return { id: row.id, server: session.server, type: row.type === 0 ? 'text' : 'file', unreadable: true }; }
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

export async function getSend(session, userKey, item, authorize) {
  sendBase(session.server);
  if (item.server !== session.server) fail('sendInvalidResponse');
  const row = await api(session, pathFor(item.id), 'GET', undefined, authorize);
  if (row?.id !== item.id || row.accessId !== item.accessId) fail('sendInvalidResponse');
  const result = await readSend(row, userKey, session.server);
  await checkAccess(authorize);
  return result;
}

// A new link has an independent access counter and cannot inherit a password
// proof bound to a different seed. Recheck the source before making its copy.
export async function copyTextSend(session, userKey, source, draft, authorize) {
  const current = await getSend(session, userKey, source, authorize);
  if (current.type !== 'text' || draft.type !== 'text' || current.readOnly || !Number.isFinite(Date.parse(current.revisionDate)) ||
      current.revisionDate !== source.revisionDate || current.wrappedKey !== source.wrappedKey ||
      (current.hasPassword && !draft.password) || (current.disabled && !draft.disabled) ||
      (current.hideEmail && !draft.hideEmail) || (current.hidden && !draft.hidden) ||
      Date.parse(draft.deletionDate) > Date.parse(current.deletionDate) ||
      (current.expirationDate && !(Date.parse(draft.expirationDate) <= Date.parse(current.expirationDate))) ||
      (current.maxAccessCount != null && (draft.maxAccessCount == null ||
        draft.maxAccessCount > current.maxAccessCount - current.accessCount))) fail('sendCopyRestricted');
  return createSend(session, userKey, draft, authorize);
}

function validate(draft) {
  const { type, name, text, file, maxAccessCount, expirationDate, deletionDate } = draft;
  const end = Date.parse(deletionDate), expires = expirationDate == null ? null : Date.parse(expirationDate);
  const now = Date.now();
  if (!['text', 'file'].includes(type) ||
      typeof name !== 'string' || !name.trim() || (type === 'text' && (typeof text !== 'string' || !text.length)) ||
      (type === 'file' && (!(file instanceof Blob) || !file.name)) ||
      !Number.isFinite(end) || end <= now || end > now + 31 * DAY ||
      (expires !== null && (!Number.isFinite(expires) || expires > end)) ||
      (maxAccessCount != null && (!Number.isInteger(maxAccessCount) || maxAccessCount <= 0 || maxAccessCount > 2147483647))) {
    fail('sendInvalidData');
  }
  if (file?.size > MAX_FILE) fail('sendFileTooLarge');
}

async function checkAccess(authorize) {
  if (authorize && !await authorize()) fail('vaultClosedDuringSave');
}

async function fetchSdkSendFlag(session, authorize) {
  let config;
  try { config = await api(session, '/config', 'GET', undefined, authorize); }
  catch (error) {
    const status = error.messageId === 'apiFailed' ? error.messageArgs?.[2] : undefined;
    if (error.messageId === 'vaultClosedDuringSave' || error.messageId === 'loginChanged' ||
        error.messageId === 'sessionExpired' || [401, 403].includes(status)) throw error;
    return [404, 405].includes(status) ? false : null;
  }
  if (!config || typeof config !== 'object') return null;
  return (config.featureStates ?? config.FeatureStates)?.[sdkSendFlag] === true;
}

async function useSdkSendApi(session, authorize) {
  if (!session.sendConfig) return (await fetchSdkSendFlag(session, authorize)) ?? false;
  const { storage, key } = session.sendConfig;
  return withStateLock(async () => {
    await checkAccess(authorize);
    const entry = (await storage.get(key).catch(() => ({})))[key];
    const cached = entry?.server === session.server ? entry : null;
    const age = Date.now() - cached?.checkedAt;
    if (age >= 0 && age < SEND_CONFIG_TTL) return cached.sdk;

    const sdk = await fetchSdkSendFlag(session, authorize);
    if (sdk == null) return cached?.sdk ?? false;
    await withStateLock(async () => {
      await checkAccess(authorize);
      await storage.set({ [key]: { server: session.server, checkedAt: Date.now(), sdk } }).catch(() => {});
    });
    return sdk;
  }, `bwlite:send-config:${key}`);
}

async function putAzure(url, body, headers, authorize) {
  const target = new URL(url);
  if (target.protocol !== 'https:' || target.username || target.password) fail('sendInvalidResponse');
  // Azure authorizes this request with the SAS URL.
  await checkAccess(authorize);
  return fetch(target, { method: 'PUT', headers, body, credentials: 'omit', redirect: 'error',
    referrerPolicy: 'no-referrer', cache: 'no-store' });
}

async function azureSdkUpload(url, data, renewUrl, authorize) {
  async function put(target) {
    const version = new URL(target).searchParams.get('sv');
    const result = await putAzure(target, data, {
      'Content-Type': 'application/octet-stream', 'x-ms-blob-type': 'BlockBlob',
      ...(version && { 'x-ms-version': version }),
    }, authorize);
    if (!result.ok) fail('sendUploadFailed');
  }
  try { await put(url); }
  catch (error) {
    if (error.messageId === 'vaultClosedDuringSave' || error.messageId === 'sendInvalidResponse') throw error;
    await checkAccess(authorize);
    await put(await renewUrl());
  }
}

async function azureUpload(url, data, renewUrl, authorize) {
  async function put(body, params, blob = false) {
    let target = new URL(url);
    if (Date.parse(target.searchParams.get('se')) < Date.now() + 1000) {
      url = await renewUrl();
      target = new URL(url);
    }
    for (const [name, value] of Object.entries(params)) target.searchParams.set(name, value);
    const headers = { 'x-ms-version': target.searchParams.get('sv') || '2020-10-02', 'x-ms-date': new Date().toUTCString() };
    if (blob) headers['x-ms-blob-type'] = 'BlockBlob';
    const result = await putAzure(target, body, headers, authorize);
    if (result.status !== 201) fail('sendUploadFailed');
  }
  if (data.size <= 256 * 1024 * 1024) return put(data, {}, true);
  // One Azure block can hold the largest supported Send. Commit it with the
  // same block ID and XML format used by the Bitwarden browser extension.
  const id = btoa('0'.repeat(48));
  await put(data, { comp: 'block', blockid: id });
  await put(`<?xml version="1.0" encoding="utf-8"?><BlockList><Latest>${id}</Latest></BlockList>`, { comp: 'blocklist' });
}

async function uploadFile(session, reservation, data, fileName, sdk, authorize) {
  const row = reservation.sendResponse;
  if (!validId(row.file?.id)) fail('sendInvalidResponse');
  const path = pathFor(row.id) + '/file/' + row.file.id;
  if (reservation.fileUploadType === 0) {
    const form = new FormData();
    form.append('data', data, sdk ? row.file.fileName : fileName);
    await api(session, path, 'POST', form, authorize, { expectJson: false });
  } else if (reservation.fileUploadType === 1) {
    const renewUrl = async () => (await api(session, path, 'GET', undefined, authorize)).url;
    await (sdk ? azureSdkUpload : azureUpload)(reservation.url, data, renewUrl, authorize);
  } else fail('sendInvalidResponse');
}

// Bitwarden and Vaultwarden accept unconditional updates only. A fresh Send
// never overwrites another client's access restrictions for an existing link.
export async function createSend(session, userKey, draft, authorize) {
  sendBase(session.server);
  validate(draft);
  const sdk = await useSdkSendApi(session, authorize);
  const seed = crypto.getRandomValues(new Uint8Array(16));
  let request, data, key;
  try {
    key = await sendKey(seed);
    request = {
      type: draft.type === 'text' ? 0 : 1,
      key: await encrypt(seed, userKey), name: await encrypt(draft.name, key),
      notes: draft.notes ? await encrypt(draft.notes, key) : sdk ? undefined : null,
      disabled: !!draft.disabled, hideEmail: !!draft.hideEmail, deletionDate: draft.deletionDate,
      expirationDate: draft.expirationDate ?? (sdk ? undefined : null),
      maxAccessCount: draft.maxAccessCount ?? (sdk ? undefined : null),
      authType: draft.password ? PASSWORD : NONE,
    };
    if (draft.password) request.password = await passwordProof(draft.password, seed);
    if (draft.type === 'text') {
      request.text = { text: await encrypt(draft.text, key), hidden: !!draft.hidden };
    } else {
      request.file = { fileName: await encrypt(draft.file.name, key) };
      const bytes = new Uint8Array(await draft.file.arrayBuffer());
      try { data = await encryptFile(bytes, key); }
      finally { bytes.fill(0); }
      request.fileLength = data.size;
    }
  } finally { seed.fill(0); clearKey(key); }
  let row, reservation;
  if (data) {
    reservation = await api(session, '/sends/file/v2', 'POST', request, authorize);
    row = reservation?.sendResponse;
  } else row = await api(session, '/sends', 'POST', request, authorize);
  if (!validId(row?.id)) fail('sendInvalidResponse');
  const rollback = { server: session.server, tokens: { access: session.tokens.access } };
  try {
    if (reservation) await uploadFile(session, reservation, data, request.file.fileName, sdk, authorize);
    await checkAccess(authorize);
    const result = await readSend(row, userKey, session.server);
    if (sdk) {
      // The SDK path reads the encrypted Send back after a successful mutation.
      // If that read fails, the authenticated create response already confirms the new Send.
      const refreshed = await getSend(session, userKey, result, authorize).catch(() => null);
      await checkAccess(authorize);
      return refreshed ?? result;
    }
    await checkAccess(authorize);
    return result;
  } catch (error) {
    // Use only the original account's token, even after lock or navigation.
    try { await deleteSend(rollback, row.id); } catch { fail('sendCleanupFailed'); }
    throw error;
  }
}

export async function deleteSend(session, id, authorize) {
  sendBase(session.server);
  return api(session, pathFor(id), 'DELETE', undefined, authorize, { expectJson: false });
}
