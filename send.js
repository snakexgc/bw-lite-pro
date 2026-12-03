import { api, b64, clearKey, decrypt, encrypt, encryptFile, wrapVaultKey } from './bw.js';
import { sealCipherBlob } from './cipher-blob.js';
import { protocolError } from './platform/crypto.js';
import { boundedErrorJson } from './platform/http-errors.js';
import { responseValue } from './platform/transport.js';
import { toBlob, types } from './transfer/cipher-codec.js';
import { EMAIL, NONE, PASSWORD, authType, checkAccess, fail, pathFor, passwordProof, readCachedSend, readSend,
  sendBase, sendKey, validId } from './send-model.js';
import { uploadFile } from './send-upload.js';
export { listSends, readCachedSend, searchSends, sendLink, sendManagementUrl } from './send-model.js';

// A new link has an independent access counter and cannot inherit a password
// proof bound to a different seed. Recheck the source against synced state.
export async function copyTextSend(session, userKey, rows, source, draft, authorize, onSaved) {
  if (source.server !== session.server) fail('sendInvalidResponse');
  const current = await readCachedSend(rows, userKey, source, authorize);
  if (current.type !== 'text' || draft.type !== 'text' || current.readOnly || current.authType === EMAIL || !Number.isFinite(Date.parse(current.revisionDate)) ||
      current.revisionDate !== source.revisionDate || current.wrappedKey !== source.wrappedKey ||
      (current.hasPassword && !draft.password) || (current.disabled && !draft.disabled) ||
      (current.hideEmail && !draft.hideEmail) || (current.hidden && !draft.hidden) ||
      Date.parse(draft.deletionDate) > Date.parse(current.deletionDate) ||
      (current.expirationDate && !(Date.parse(draft.expirationDate) <= Date.parse(current.expirationDate))) ||
      (current.maxAccessCount != null && (draft.maxAccessCount == null ||
        draft.maxAccessCount > current.maxAccessCount - current.accessCount))) fail('sendCopyRestricted');
  return createSend(session, userKey, draft, authorize, onSaved);
}

export async function copyDisabledSend(session, userKey, rows, source, draft, authorize, onSaved) {
  if (source.server !== session.server) fail('sendInvalidResponse');
  const current = await readCachedSend(rows, userKey, source, authorize);
  if (current.type !== 'text' || draft.type !== 'text' || !current.disabled || current.readOnly ||
      current.revisionDate !== source.revisionDate || current.wrappedKey !== source.wrappedKey) fail('sendCopyRestricted');
  return createSend(session, userKey, draft, authorize, onSaved);
}

function validate(draft, original) {
  const { type, name, text, file, maxAccessCount, expirationDate, deletionDate } = draft;
  const end = Date.parse(deletionDate), expires = expirationDate == null ? null : Date.parse(expirationDate);
  const now = Date.now();
  if (!['text', 'file', 'item'].includes(type) ||
      typeof name !== 'string' || !name.trim() || (type === 'text' && (typeof text !== 'string' || !text.length)) ||
      (type === 'file' && !original && (!(file instanceof Blob) || !file.name)) ||
      !Number.isFinite(end) || end <= now || end > now + 31 * 86400000 ||
      (expires !== null && (!Number.isFinite(expires) || expires > end)) ||
      (maxAccessCount != null && (!Number.isInteger(maxAccessCount) || maxAccessCount <= 0 || maxAccessCount > 2147483647))) {
    fail('sendInvalidData');
  }
  if (file?.size > 500 * 1024 * 1024) fail('sendFileTooLarge');
}

function itemDate(value) {
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : undefined;
}

async function writePayload(userKey, draft, original) {
  validate(draft, original);
  const auth = draft.authType ?? (draft.password ? PASSWORD : NONE);
  if (![NONE, PASSWORD, EMAIL].includes(auth) ||
      (auth === PASSWORD && !draft.password?.trim() && original?.authType !== PASSWORD)) fail('sendInvalidData');
  if (auth === EMAIL && (!Array.isArray(draft.emails) || !draft.emails.length ||
      draft.emails.join(',').length >= 2500 || draft.emails.some(email => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))))
    fail('sendInvalidEmails');
  const seed = original ? await decrypt(original.wrappedKey, userKey) : crypto.getRandomValues(new Uint8Array(16));
  let key, data;
  try {
    key = await sendKey(seed);
    const request = {
      type: { text: 0, file: 1, item: 2 }[draft.type], authType: auth,
      key: await encrypt(seed, userKey), name: await encrypt(draft.name, key),
      notes: draft.notes ? await encrypt(draft.notes, key) : undefined,
      disabled: !!draft.disabled, hideEmail: !!draft.hideEmail, deletionDate: draft.deletionDate,
      expirationDate: draft.expirationDate ?? undefined, maxAccessCount: draft.maxAccessCount ?? undefined,
    };
    if (auth === PASSWORD && draft.password) request.password = await passwordProof(draft.password, seed);
    if (auth === EMAIL) request.emails = draft.emails.join(',');
    if (draft.type === 'text') {
      request.text = { text: await encrypt(draft.text, key), hidden: !!draft.hidden };
    } else if (draft.type === 'item') {
      if (auth !== EMAIL) fail('sendInvalidData');
      if (original) request.data = original.encryptedItem;
      else {
        const item = draft.sharedItem, raw = item?.raw;
        if (!validId(raw?.id) || raw.archivedDate || raw.deletedDate || raw.partialData != null || raw.type === 5 ||
            !types[raw.type] || raw.viewPassword === false || !item.data) fail('sendInvalidData');
        const content = { ...item.data, passwordHistory: [] };
        if (raw.type === 1) content.login = { ...content.login, fido2Credentials: [] };
        request.data = { encryptionVersion: 1, data: await sealCipherBlob(toBlob(content, types[raw.type]), key, wrapVaultKey, b64),
          metadata: { itemId: raw.id, creationDate: itemDate(raw.creationDate), revisionDate: itemDate(raw.revisionDate),
            folderName: item.folder ? await encrypt(item.folder, key) : undefined, organizationName: item.organization || undefined,
            collectionNames: item.collections?.length ? await Promise.all(item.collections.map(name => encrypt(name, key))) : undefined } };
      }
    } else if (original) {
      request.file = { id: original.fileId, fileName: await encrypt(original.fileName, key),
        size: String(original.fileSize), sizeName: original.fileSizeName };
    } else {
      request.file = { fileName: await encrypt(draft.file.name, key) };
      const bytes = new Uint8Array(await draft.file.arrayBuffer());
      try { data = await encryptFile(bytes, key); } finally { bytes.fill(0); }
      request.fileLength = data.size;
    }
    return { request, data };
  } finally { seed.fill(0); clearKey(key); }
}

async function refreshSaved(session, userKey, row, authorize, onSaved, requireReadback = false) {
  try {
    await checkAccess(authorize);
    let result = await readSend(row, userKey, session.server);
    try {
      const refreshed = await api(session, pathFor(row.id), 'GET', undefined, authorize);
      const validated = await readCachedSend([refreshed], userKey, result, authorize);
      row = refreshed;
      result = validated;
    } catch (error) {
      if (requireReadback) throw error;
    }
    await checkAccess(authorize);
    return result;
  } finally {
    await onSaved?.(row);
  }
}

function verifyAuth(request, row) {
  if (authType(row) !== request.authType ||
      (request.authType === EMAIL && String(row.emails ?? '').split(',').map(e => e.trim().toLowerCase()).sort().join(',') !==
        request.emails.split(',').map(e => e.toLowerCase()).sort().join(','))) fail('sendAuthNotApplied');
}

async function itemSendCreationError(response) {
  if (response.status !== 400)
    return protocolError('apiFailed', `POST /sends failed (${response.status})`, 'POST', '/sends', response.status);
  const json = await boundedErrorJson(response);
  const nested = responseValue(json, 'ErrorModel');
  for (const value of [responseValue(json, 'Message'), responseValue(nested, 'Message')]) {
    if (typeof value !== 'string') continue;
    const message = value.trim().toLowerCase();
    if (message === 'item not found.') return protocolError('shareItemUnavailable', 'The vault item is unavailable for sharing');
    if (message === 'item type sends are not yet enabled' || message === 'invalid send type' ||
        message === 'sends with email verification is not supported')
      return protocolError('shareServerUnsupported', 'The vault server does not support sharing items by link');
    if (message === 'item type sends require a premium membership' || message === 'email verified sends require a premium membership')
      return protocolError('sendEmailPremium', 'Email-verified sharing requires Premium');
    if (message.startsWith('due to an enterprise policy'))
      return protocolError('sendPolicyRestricted', 'The organization policy restricts this Send action');
  }
  return protocolError('shareServerRejected', 'The vault server rejected the share request (400)');
}

export async function createSend(session, userKey, draft, authorize, onSaved) {
  sendBase(session.server);
  await checkAccess(authorize);
  const { request, data } = await writePayload(userKey, draft);
  const reservation = data ? await api(session, '/sends/file/v2', 'POST', request, authorize, { sdk: true }) : null;
  let row = data ? reservation?.sendResponse : await api(session, '/sends', 'POST', request, authorize,
    { sdk: true, readError: draft.type === 'item' ? itemSendCreationError : undefined });
  if (!validId(row?.id)) fail('sendInvalidResponse');
  let shared;
  try {
    verifyAuth(request, row);
    if (data) {
      await uploadFile(session, reservation, data, authorize);
      await checkAccess(authorize);
    } else if (draft.type === 'item') {
      shared = await refreshSaved(session, userKey, row, authorize, confirmed => { row = confirmed; });
      verifyAuth(request, row);
      if (row.data?.data !== request.data.data || shared.itemId !== draft.sharedItem.raw.id ||
          row.expirationDate == null || Date.parse(row.expirationDate) !== Date.parse(request.expirationDate) ||
          (row.maxAccessCount ?? null) !== (draft.maxAccessCount ?? null)) fail('sendInvalidResponse');
    }
  } catch (error) {
    try { await deleteSend(session, row.id); } catch { fail('sendCleanupFailed'); }
    throw error;
  }
  if (shared) { await onSaved?.(row); return shared; }
  return refreshSaved(session, userKey, row, authorize, onSaved);
}

export async function editSend(session, userKey, rows, source, draft, authorize, onSaved) {
  sendBase(session.server);
  if (source.server !== session.server) fail('sendInvalidResponse');
  const original = await readCachedSend(rows, userKey, source, authorize);
  if (original.type === 'item') original.encryptedItem = rows.find(row => row.id === source.id).data;
  if (original.type !== draft.type || original.readOnly || original.disabled || source.revisionDate !== original.revisionDate ||
      source.wrappedKey !== original.wrappedKey) fail('sendEditChanged');
  const { request } = await writePayload(userKey, draft, original);
  const row = await api(session, pathFor(original.id), 'PUT', request, authorize, { sdk: true });
  if (row?.id !== original.id || row.accessId !== original.accessId) fail('sendInvalidResponse');
  const saved = await refreshSaved(session, userKey, row, authorize, onSaved);
  verifyAuth(request, { authType: saved.authType, emails: saved.emails.join(',') });
  return saved;
}

export async function removeSendAuth(session, userKey, item, authorize, onSaved) {
  sendBase(session.server);
  if (item.server !== session.server || item.disabled || item.type === 'item' || ![EMAIL, PASSWORD].includes(item.authType))
    fail('sendPolicyRestricted');
  const row = await api(session, pathFor(item.id) + '/remove-password', 'PUT', undefined, authorize, { sdk: true });
  if (row?.id !== item.id || row.accessId !== item.accessId) fail('sendInvalidResponse');
  const refreshed = await refreshSaved(session, userKey, row, authorize, onSaved, true);
  if (refreshed.authType !== NONE) fail('sendAuthNotApplied');
  return refreshed;
}

export async function deleteSend(session, id, authorize) {
  sendBase(session.server);
  return api(session, pathFor(id), 'DELETE', undefined, authorize, { expectJson: false, sdk: true });
}
