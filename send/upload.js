import { api, sdkFetch } from '../platform/bitwarden.js';
import { checkAccess, fail, pathFor, validId } from './model.js';

async function putAzure(session, url, body, headers, authorize) {
  const target = new URL(url);
  if (target.protocol !== 'https:' || target.username || target.password) fail('sendInvalidResponse');
  // Azure authorizes this request with the SAS URL.
  const deviceId = await session.getDeviceId?.();
  await checkAccess(authorize);
  return sdkFetch(deviceId, target, { method: 'PUT', headers, body });
}

async function azureUpload(session, url, data, renewUrl, authorize) {
  async function put(target) {
    const version = new URL(target).searchParams.get('sv');
    const result = await putAzure(session, target, data, {
      'Content-Type': 'application/octet-stream', 'x-ms-blob-type': 'BlockBlob',
      ...(version !== null && { 'x-ms-version': version }),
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

export async function uploadFile(session, reservation, data, authorize) {
  const row = reservation.sendResponse;
  if (!validId(row.file?.id)) fail('sendInvalidResponse');
  const path = pathFor(row.id) + '/file/' + row.file.id;
  if (reservation.fileUploadType === 0) {
    const form = new FormData();
    form.append('data', data, row.file.fileName);
    await api(session, path, 'POST', form, authorize, { expectJson: false, sdk: true });
  } else if (reservation.fileUploadType === 1) {
    const renewUrl = async () => (await api(session, path, 'GET', undefined, authorize, { sdk: true })).url;
    await azureUpload(session, reservation.url, data, renewUrl, authorize);
  } else fail('sendInvalidResponse');
}

