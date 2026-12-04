import { api } from '../platform/bitwarden.js';
import { protocolError } from '../platform/crypto.js';
import { boundedErrorJson } from '../platform/http-errors.js';
import { responseValue } from '../platform/transport.js';
import { EMAIL, NONE, PASSWORD, authType, checkAccess, fail, pathFor, readCachedSend, readSend, sendBase, validId } from './model.js';
import { uploadFile } from './upload.js';
import { writePayload } from './payload.js';
export { listSends, readCachedSend, searchSends, sendLink, sendManagementUrl } from './model.js';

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
