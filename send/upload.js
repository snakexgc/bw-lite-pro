import { sdkOperation } from '../auth/session.js';
import { sdkFetch } from '../platform/bitwarden.js';
import { checkAccess, fail } from './model.js';

async function putAzure(session, url, body, authorize) {
  let target;
  try { target = new URL(url); }
  catch { fail('sendInvalidResponse'); }
  if (target.protocol !== 'https:' || target.username || target.password) fail('sendInvalidResponse');
  if (session.currentTokens) await session.currentTokens();
  // Never return browser errors containing a signed upload URL to the UI.
  const deviceId = await session.getDeviceId?.();
  await checkAccess(authorize);
  const version = target.searchParams.get('sv');
  const headers = {
    'Content-Type': 'application/octet-stream', 'x-ms-blob-type': 'BlockBlob',
    ...(version !== null && { 'x-ms-version': version }),
  };
  let result;
  try { result = await sdkFetch(deviceId, target, { method: 'PUT', headers, body }); }
  catch { fail('sendUploadFailed'); }
  if (result.status >= 400 && result.status < 600) fail('sendUploadFailed');
}

async function azureUpload(session, url, data, renewUrl, authorize) {
  const put = target => putAzure(session, target, data, authorize);
  try { await put(url); }
  catch (error) {
    if (error.messageId === 'vaultClosedDuringSave') throw error;
    // Invalid storage targets stay blocked, but a fresh URL from our own
    // authenticated API may still point at an acceptable destination.
    await checkAccess(authorize);
    await put(await renewUrl());
  }
}

export async function uploadFile(session, reservation, data, authorize) {
  const row = reservation.sendResponse;
  const fileId = row.file?.id;
  if (typeof fileId !== 'string') fail('sendInvalidResponse');
  const storageApi = method => {
    if (!fileId || fileId === '.' || fileId === '..') fail('sendInvalidResponse');
    return sdkOperation(session, authorize, async client => {
      const sends = client.sends();
      try {
        if (method === 'GET') return await sends.renew_file_upload_url(row.id, fileId);
        const bytes = new Uint8Array(await data.arrayBuffer());
        return await sends.upload_send_file(row.id, fileId, row.file.fileName, 0, reservation.url, bytes);
      } finally { sends.free(); }
    }, method, '/sends/{id}/file/{fileId}');
  };
  if (reservation.fileUploadType === 0) {
    await storageApi('POST');
  } else if (reservation.fileUploadType === 1) {
    await azureUpload(session, reservation.url, data, () => storageApi('GET'), authorize);
  } else fail('sendInvalidResponse');
}

