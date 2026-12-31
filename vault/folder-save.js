import { mutateAccounts, vaultApiSession, withStateLock } from '../auth/account-state.js';
import { api, clearKey, encrypt, vaultKeyBytes } from '../platform/bitwarden.js';
import { requestId } from './cipher-response.js';
import { readLoginOptions } from './login-options.js';
import { issue } from './login-write-confirmation.js';
import { vaultResponse } from './sync-response.js';

// Personal folders use an encrypted full path. Keep the picker and the export
// snapshot in one generation so an older in-flight sync cannot drop the folder.
async function cacheFolder(local, accountId, key, folder, name) {
  const prefix = accountId + ':', slot = prefix + 'transfer';
  const { synchronized, ...options } = await readLoginOptions(local, accountId, key);
  const metadata = vaultResponse((await local.get(slot))[slot]);
  const known = options.folders.find(row => row.id === folder.id);
  const raw = metadata?.folders?.find(row => row.id === folder.id);
  // A concurrent sync may have already observed this write or a later rename.
  if ((known && known.name !== name) || (raw && raw.name !== folder.name)) throw issue('loginChanged');
  if (!known) options.folders.push({ id: folder.id, name });
  if (metadata && !raw) metadata.folders = [...(metadata.folders ?? []), folder];
  await local.set({ [prefix + 'loginOptions']: await encrypt(JSON.stringify(options), key),
    ...(metadata && { [slot]: metadata }), [prefix + 'generation']: crypto.randomUUID() });
}

export async function createFolder(local, session, request) {
  const id = request?.accountId;
  if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id))
    return { ok: false, error: { messageId: 'vaultClosedDuringSave', messageArgs: [] } };
  return withStateLock(() => writeFolder(local, session, request), 'bwlite:manual:' + id);
}

async function writeFolder(local, session, request) {
  const { accountId: id, server, protectedKey } = request, keySlot = id + ':key';
  const matches = row => row?.id === id && row.server === server && row.protectedKey === protectedKey;
  const read = () => Promise.all([local.get('accounts'), session.get(keySlot)]);
  let key, dispatched = false, saved = false;
  try {
    const name = typeof request.name === 'string' && request.name.trim();
    if (!name) throw issue('folderNameRequired');
    const [stored, open] = await read();
    const account = stored.accounts?.find(matches), encoded = open[keySlot];
    key = vaultKeyBytes(encoded);
    if (!account || !key) throw issue('vaultClosedDuringSave');
    const current = async () => {
      const [latest, live] = await read();
      if (live[keySlot] !== encoded || !latest.accounts?.some(matches)) throw issue('vaultClosedDuringSave');
    };
    const authorize = dispatch => withStateLock(async () => {
      await current();
      if (dispatch) dispatched = true;
      return true;
    });
    const client = vaultApiSession(account, local, mutate => mutateAccounts(local, mutate), undefined, session);
    const encrypted = await encrypt(name, key);
    const response = vaultResponse(await api(client, '/folders', 'POST', { name: encrypted }, authorize));
    const folderId = requestId(response?.id), revisionDate = response.revisionDate;
    if (response.name !== encrypted || typeof revisionDate !== 'string' || !Number.isFinite(Date.parse(revisionDate)))
      throw issue('folderSaveUnconfirmed');
    saved = true;
    await withStateLock(async () => {
      await current();
      await cacheFolder(local, id, key, { id: folderId, name: encrypted, revisionDate }, name);
    });
    return { ok: true, folderId };
  } catch (error) {
    const status = error.messageId === 'apiFailed' && error.messageArgs?.[2];
    const uncertain = dispatched && !(status >= 400 && status < 500);
    if (uncertain) {
      await mutateAccounts(local, rows => rows.map(row => matches(row) ? { ...row, lastSync: 0 } : row)).catch(() => {});
      return { ok: false, ...(saved && { savedFolder: true }),
        error: { messageId: saved ? 'folderSavedCacheError' : 'folderSaveUnconfirmed', messageArgs: [] } };
    }
    return { ok: false, error: { messageId: error.messageId ?? 'folderSaveUnconfirmed', messageArgs: error.messageArgs ?? [] } };
  } finally { clearKey(key); }
}
