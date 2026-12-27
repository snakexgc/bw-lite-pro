import { api, decrypt } from '../platform/bitwarden.js';
import { sdkOperation } from '../auth/session.js';
import { protocolError } from '../platform/crypto.js';
import { boundedErrorJson } from '../platform/http-errors.js';
import { responseValue } from '../platform/transport.js';
import { EMAIL, PASSWORD, authType, checkAccess, fail, pathFor, readCachedSend, readSend, sendBase, validId } from './model.js';
import { uploadFile } from './upload.js';
import { writePayload } from './payload.js';
import { sdkSendResponse, sendReadbackResponse, uploadResponse } from './response.js';
export { listSends, readCachedSend, searchSends, sendLink } from './model.js';

export async function copyDisabledSend(session, userKey, rows, source, draft, authorize, onSaved) {
  if (source.server !== session.server) fail('sendInvalidResponse');
  const current = await readCachedSend(rows, userKey, source, authorize);
  if (current.type !== 'text' || draft.type !== 'text' || !current.disabled || current.readOnly ||
      current.revisionDate !== source.revisionDate || current.wrappedKey !== source.wrappedKey) fail('sendCopyRestricted');
  return createSend(session, userKey, draft, authorize, onSaved);
}

const saveLocal = (cache, row) => typeof cache === 'function' ? cache(row) : cache?.put(row);

async function refreshSaved(session, userKey, row, authorize, cache, { removal, reserved, share } = {}) {
  // removeAuth uses the requested id, even if the response is inconsistent.
  const id = removal?.id ?? row.id;
  const type = removal ? (removal.type === 'file' ? 1 : 0) : row.type;
  const sameRecord = value => value.id === id && value.type === type && (removal
    ? value.accessId == null || value.accessId === removal.accessId
    : value.key === row.key || (value.accessId != null && value.accessId === row.accessId));

  // The SDK writes the encrypted mutation to the user's repository before
  // the TS refresh. Never index another record by an untrusted echoed id.
  if (!reserved && sameRecord(row)) await saveLocal(cache, row);
  await checkAccess(authorize);
  const seed = await decrypt(row.key, userKey);
  try { if (seed.length !== 16) fail('sendInvalidResponse'); }
  finally { seed.fill(0); }

  let detail;
  try {
    detail = sendReadbackResponse(await api(session, pathFor(id), 'GET', undefined, authorize));
    if (sameRecord(detail)) await saveLocal(cache, detail);
  } catch (error) {
    if (removal) throw error;
    detail = cache?.get ? await cache.get(id) : row;
    if (!detail) throw error;
  }
  await checkAccess(authorize);
  // The browser removes auth without decrypting a TS detail. For item
  // creation it constructs the link from the SDK view, not the refreshed one.
  if (removal) return;
  if (share) {
    for (const candidate of [row, detail]) {
      if (!sameRecord(candidate)) continue;
      verifyAuth(share, candidate);
      if (candidate.data?.data !== share.data.data || candidate.data?.metadata?.itemId !== share.data.metadata.itemId ||
          Date.parse(candidate.expirationDate) !== Date.parse(share.expirationDate) ||
          (candidate.maxAccessCount ?? null) !== (share.maxAccessCount ?? null)) fail('sendInvalidResponse');
    }
    if (row.accessId != null) detail = row;
  }
  // A successful response with an unusable model is a decryption failure,
  // not a transport error. Don't silently retry or substitute another link.
  if (!sameRecord(detail)) fail('sendInvalidResponse');
  return readSend(detail, userKey, session.server);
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

export async function createSend(session, userKey, draft, authorize, cache, signal) {
  sendBase(session.server);
  const checkCancellation = () => {
    if (signal?.aborted) throw new DOMException('Send creation was cancelled', 'AbortError');
  };
  if (draft.type === 'file') checkCancellation();
  await checkAccess(authorize);
  const { request, data } = await writePayload(userKey, draft);
  const reservation = data ? uploadResponse(await api(session, '/sends/file/v2', 'POST', request, authorize, { sdk: true, readError: fileReservationError })) : null;
  const row = data ? reservation.sendResponse : sdkSendResponse(await api(session, '/sends', 'POST', request, authorize,
    { sdk: true, readError: draft.type === 'item' ? itemSendCreationError : undefined }));
  if (row.type !== request.type || row.key !== request.key || (row.accessId != null && !validId(row.accessId))) fail('sendInvalidResponse');
  if (data) {
    await saveLocal(cache, row);
    try {
      // Once reserved, the SDK finishes the encrypted upload and checks
      // cancellation afterwards. Each authenticated request rebinds the account.
      await uploadFile(session, reservation, data);
      checkCancellation();
      await checkAccess(authorize);
    } catch (error) {
      try {
        await deleteSend(session, row.id);
        await cache?.remove?.(row.id);
      } catch {
        if (!(error instanceof Error) || !Object.isExtensible(error)) fail('sendCleanupFailed');
        error.sendCleanupFailed = true;
      }
      throw error;
    }
  }
  const share = draft.type === 'item' ? request : undefined;
  const result = await refreshSaved(session, userKey, row, authorize, cache, { reserved: !!data, share });
  // Keep a local warning before exposing a link. A mismatch must not cause
  // an unsolicited DELETE or suppress the official readback.
  verifyAuth(request, { authType: result.authType, emails: result.emails.join(',') });
  if (share && result.itemId !== draft.sharedItem.raw.id) fail('sendInvalidResponse');
  return result;
}

export async function editSend(session, userKey, rows, source, draft, authorize, onSaved) {
  sendBase(session.server);
  if (source.server !== session.server) fail('sendInvalidResponse');
  const original = await readCachedSend(rows, userKey, source, authorize);
  if (original.type !== draft.type || original.readOnly || original.disabled || source.revisionDate !== original.revisionDate ||
      source.wrappedKey !== original.wrappedKey) fail('sendEditChanged');
  const { request } = await writePayload(userKey, draft, original);
  const row = sdkSendResponse(await api(session, pathFor(original.id), 'PUT', request, authorize, { sdk: true }));
  if (row.id !== original.id || (row.accessId != null && row.accessId !== original.accessId)) fail('sendInvalidResponse');
  const saved = await refreshSaved(session, userKey, row, authorize, onSaved);
  verifyAuth(request, { authType: saved.authType, emails: saved.emails.join(',') });
  return saved;
}

export async function removeSendAuth(session, userKey, item, authorize, onSaved) {
  sendBase(session.server);
  if (item.server !== session.server || item.disabled || item.type === 'item' || ![EMAIL, PASSWORD].includes(item.authType))
    fail('sendPolicyRestricted');
  const row = sdkSendResponse(await api(session, pathFor(item.id) + '/remove-password', 'PUT', undefined, authorize, { sdk: true }));
  // removeAuth always re-reads the requested id. Never let an unexpected PUT
  // response select another URL or overwrite another cached Send.
  await refreshSaved(session, userKey, row, authorize, onSaved, { removal: item });
}

export async function deleteSend(session, id, authorize) {
  sendBase(session.server);
  return sdkOperation(session, authorize, async client => {
    const sends = client.sends();
    try { return await sends.delete(id); }
    finally { sends.free(); }
  }, 'DELETE', '/sends/{id}');
}

async function fileReservationError(response) {
  if (response.status === 400) {
    const json = await boundedErrorJson(response);
    // The browser's ValidationService prefers ValidationErrors to Message.
    // Recognize the entitlement hint without displaying untrusted response text.
    const errors = responseValue(json, 'ValidationErrors');
    const messages = errors == null ? [responseValue(json, 'Message')]
      : typeof errors === 'object' ? Object.values(errors).filter(Array.isArray).flat() : [];
    if (messages.some(m => typeof m === 'string' && /\bfiles?\b/i.test(m) && /\bpremium\b/i.test(m)))
      return protocolError('sendFilePremiumRejected', 'File Send rejected by server (400)');
  }
  return protocolError('apiFailed', `POST /sends/file/v2 failed (${response.status})`, 'POST', '/sends/file/v2', response.status);
}
