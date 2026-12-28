import { isCipherRevisionConflict } from '../platform/http-errors.js';
import { vaultResponse } from '../vault/sync-response.js';
import { cacheSavedCipher, cipherPlacement, readVaultItem, vaultItemIsCurrent } from '../vault/cache.js';
import { local, popup, session } from './state.js';
import { accountTask, acct, keyIsCurrent, sess } from './accounts.js';
import { errorText, t } from '../i18n/messages.js';
import { latestList, merge, setList } from './vault-sync.js';
import { canDeleteLogin } from '../vault/login-details.js';
import { matchesSavedLogin } from '../vault/login-write-confirmation.js';
import * as bw from '../platform/bitwarden.js';
import { vaultView } from './vault-list.js';
import { status } from './dom.js';
import { currentViewId } from './view-session.js';

async function itemIsCurrent(item, key) {
  return await vaultItemIsCurrent(local, item) && await keyIsCurrent(item.a, key);
}

async function loadItem(i, purpose = 'full') {
  const key = popup.keys[i.a], before = popup.viewVersion;
  if (!await keyIsCurrent(i.a, key) || before !== popup.viewVersion) throw new Error(t('vaultLockedForFill'));
  const item = await readVaultItem(local, i, key, purpose);
  if (!await itemIsCurrent(i, key) || before !== popup.viewVersion) throw new Error(t('loginUnavailable'));
  return item;
}

// Applies a saved cipher from the server's reply locally, no full sync needed.
async function storeCipher(a, raw) {
  if (acct(a.id) !== a || !popup.keys[a.id]) return false;
  popup.lists[a.id] = await cacheSavedCipher(local, session, a.id, popup.keys[a.id], raw);
  merge();
  return true;
}

// The browser creates a login first, then edits that exact revision to add
// the passkey. Retain the confirmed login if the second operation fails.
export async function createPasskeyLogin(a, value, permitted) {
  const key = popup.keys[a.id], slot = a.id + ':profile';
  const profile = (await local.get(slot))[slot];
  const authorize = async dispatch => acct(a.id) === a && await keyIsCurrent(a.id, key) && await permitted(dispatch);
  const invalid = () => new Error(t('loginSaveUnconfirmed'));
  const raw = await bw.saveCipher(sess(a), key, null, { ...value, profile }, authorize, (response, sent) => {
    if (!matchesSavedLogin(response, sent, response?.id, null, {}) || response.edit === false ||
        response.viewPassword === false || response.archivedDate || response.login?.fido2Credentials?.length) throw invalid();
    return response;
  });
  return accountTask(a, async () => {
    if (!await authorize()) return;
    const cipherSlot = a.id + ':c:' + raw.id;
    if ((await local.get(cipherSlot))[cipherSlot]) throw invalid();
    if (!await storeCipher(a, raw)) return;
    return popup.lists[a.id].find(row => row.id === raw.id);
  });
}

async function deleteItem(item) {
  const a = acct(item.a);
  const key = popup.keys[item.a], slot = item.a + ':c:' + item.id;
  const authorize = async () => !!a && acct(a.id) === a && await itemIsCurrent(item, key)
    && canDeleteLogin(vaultResponse((await local.get(slot))[slot]));
  if (!await authorize()) throw new Error(t('loginChanged'));
  await bw.deleteCipher(sess(a), item.id, authorize);
  await accountTask(a, async () => {
    if (!await authorize()) return;
    const p = `${a.id}:`;
    const catalog = p + 'catalogIds', stored = await local.get([slot, catalog]);
    const changes = { [slot]: { ...vaultResponse(stored[slot]), deletedDate: new Date().toISOString() } };
    if (Array.isArray(stored[catalog])) changes[catalog] = [...new Set([...stored[catalog], item.id])];
    await setList(a, ((await latestList(a)) ?? []).filter((i) => i.id !== item.id),
      changes);
    merge();
    vaultView();
  });
}

// Manual edits are committed by the background worker so closing the popup
// after dispatch cannot interrupt cache publication or a collection assignment.
async function saveEditedLogin(a, item, value, key) {
  const { name, username, password, notes, totp, uris, review } = value;
  const { server, protectedKey } = a;
  const guard = item && { id: item.id, rev: item.rev, uriStamp: item.uriStamp, reprompt: !!item.reprompt,
    viewPassword: item.viewPassword, placement: cipherPlacement(item.raw), raw: { edit: item.raw.edit } };
  const pending = { changed: false };
  if (item) item.pendingManualSave = pending;
  try {
    const reply = await chrome.runtime.sendMessage({ bwliteSaveLogin: { accountId: a.id, server, protectedKey, viewId: currentViewId(),
      item: guard, value: value.addTotp ? { addTotp: true, totp }
        : value.partial ? { partial: true, review } : { name, username, password, notes, totp, uris, review } } }).catch(() => null);
    let current = false;
    if (reply?.ok || reply?.savedLogin || pending.changed) {
      try {
        current = await accountTask(a, async () => {
          if (a.server !== server || a.protectedKey !== protectedKey || !await keyIsCurrent(a.id, key)) return false;
          popup.lists[a.id] = await latestList(a) ?? [];
          merge();
          return true;
        });
      } catch (error) {
        if (reply?.ok) throw Object.assign(new Error(t('loginSavedCacheError', errorText(error))), { savedLogin: true });
      }
    }
    if (!reply?.ok) {
      const message = reply?.error ? errorText(reply.error) : t('loginSaveUnconfirmed');
      const error = Object.assign(new Error(message), { savedLogin: !!(reply?.savedLogin || reply?.error?.savedLogin),
        unconfirmed: !reply?.error || reply.error.messageId === 'loginSaveUnconfirmed' });
      if (pending.changed && (popup.editingItem === item || document.getElementById('search'))) vaultView();
      if (document.getElementById('search')) status(message);
      throw error;
    }
    if (current && document.getElementById('search')) vaultView();
    return !!current;
  } finally {
    if (item?.pendingManualSave === pending) delete item.pendingManualSave;
  }
}

async function saveItem(a, item, value, permitted = async () => true) {
  if (acct(a.id) !== a || !popup.keys[a.id]) return false;
  if (item && (!item.raw || item.raw.edit === false)) throw new Error(item?.raw?.edit === false ? t('readOnlyLogin') : t('loginUnavailable'));
  const key = popup.keys[a.id];
  if (value.review) return saveEditedLogin(a, item, value, key);
  const authorize = async () => acct(a.id) === a && await permitted()
    && (!item || await vaultItemIsCurrent(local, item)) && await keyIsCurrent(a.id, key);
  if (!await authorize()) return false;
  let raw;
  try {
    const profileSlot = a.id + ':profile';
    const profile = (await local.get(profileSlot))[profileSlot] ?? value.profile;
    const confirmPasskey = (response, sent) => {
      const expected = sent.login?.fido2Credentials, saved = response?.login?.fido2Credentials;
      const matches = sent.data ? response?.data === sent.data : expected?.length && saved?.length === expected.length &&
        expected.every((row, index) => Object.entries(row).every(([field, v]) =>
          field === 'creationDate' ? Date.parse(saved[index]?.[field]) === Date.parse(v) : saved[index]?.[field] === v));
      if (!matches || !response?.revisionDate || response.partialData != null || response.key !== sent.key) throw new Error(t('loginSaveUnconfirmed'));
      return response;
    };
    raw = await bw.saveCipher(sess(a), key, item, { ...value, profile }, authorize,
      value.passkey || value.passkeyCounter ? confirmPasskey : undefined);
  } catch (e) {
    if (isCipherRevisionConflict(e)) throw new Error(t('loginChanged'));
    throw e;
  }
  if (typeof raw?.id !== 'string' || !raw.id || (item && raw.id !== item.id) || raw.type !== 1 || raw.deletedDate)
    throw new Error(t('loginSaveUnconfirmed'));
  return !!await accountTask(a, async () => await authorize() && await storeCipher(a, raw));
}

export { deleteItem, itemIsCurrent, loadItem, saveEditedLogin, saveItem, storeCipher };
