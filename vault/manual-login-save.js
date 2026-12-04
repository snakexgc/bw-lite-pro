import { mutateAccounts, vaultApiSession, withStateLock } from '../auth/account-state.js';
import { commitTypedItem } from './typed-commit.js';
import { issue, matchesSavedLogin, sameAccount } from './login-write-confirmation.js';
import * as bw from '../platform/bitwarden.js';
import { cacheSavedCipher, cipherPlacement, readVaultItem, removeInaccessibleCipher, vaultItemIsCurrent } from './cache.js';
import { applyLoginCollections, prepareLoginLocation, readLoginOptions, saveLoginFiling } from './login-options.js';
import { vaultResponse } from './sync-response.js';
import { isCipherRevisionConflict } from '../platform/http-errors.js';

// The worker owns a confirmed toolbar edit through the server response and
// cache write, including when the browser destroys the sending popup.
async function saveManualLogin(local, session, request) {
  const accountId = request?.accountId;
  if (typeof accountId !== 'string' || !/^[\w-]{1,64}$/.test(accountId)) {
    return { ok: false, error: { messageId: 'loginUnavailable', messageArgs: [] } };
  }
  return withStateLock(() => request.value?.type > 1
    ? commitTypedItem(local, session, request)
    : writeManualLogin(local, session, request), 'bwlite:manual:' + accountId);
}

async function writeManualLogin(local, session, request) {
  const { accountId: a, value, item: selected } = request;
  const keySlot = a + ':key';
  let key, item, account, dispatched = false, stage = 'prepare';
  try {
    const filingOnly = value?.partial === true;
    if (!filingOnly && (!value || typeof value.name !== 'string' || !value.name.trim() || !Array.isArray(value.uris) ||
        !value.uris.every(uri => typeof uri === 'string'))) throw issue('loginUnavailable');
    const guard = selected && { ...selected, a };
    if (guard && (typeof guard.id !== 'string' || !guard.id || !guard.raw || !guard.uriStamp || !guard.placement)) throw issue('loginChanged');
    const [open, settings] = await Promise.all([session.get(keySlot), local.get('accounts')]);
    account = settings.accounts?.find(row => row.id === a && row.server === request.server && row.protectedKey === request.protectedKey);
    const encoded = open[keySlot];
    if (!account || !encoded) throw issue('vaultClosedDuringSave');
    key = bw.vaultKeyBytes(encoded);
    if (!key) throw issue('vaultClosedDuringSave');
    const checkAccount = async () => {
      const [live, stored] = await Promise.all([session.get(keySlot), local.get('accounts')]);
      if (live[keySlot] !== encoded || !stored.accounts?.some(row => sameAccount(row, account))) throw issue('vaultClosedDuringSave');
    };
    item = guard && await readVaultItem(local, guard, key, 'review');
    if ((item?.raw.edit === false) !== filingOnly) throw issue('readOnlyLogin');
    // Existing secrets can use generators this client does not implement.
    if (value.totp && value.totp !== item?.totp) await bw.totp(value.totp);
    const review = value.review || {};
    const checkFiling = async () => {
      if (typeof review.favorite !== 'boolean' || (review.folderId !== null && typeof review.folderId !== 'string') ||
          Object.keys(review).some(field => !['folderId', 'favorite'].includes(field))) throw issue('readOnlyLogin');
      if (review.folderId && review.folderId !== item.folderId &&
        !(await readLoginOptions(local, a, key)).folders.some(folder => folder.id === review.folderId)) throw issue('invalidLoginLocation');
    };
    const { location, profile, validate, assignment } = filingOnly ? { validate: checkFiling }
      : await prepareLoginLocation(local, a, key, item, review);
    const server = vaultApiSession(account, local, mutate => mutateAccounts(local, mutate), undefined, session);
    const authorize = dispatch => withStateLock(async () => {
      await checkAccount();
      if (guard && !await vaultItemIsCurrent(local, guard)) throw issue('loginChanged');
      await validate();
      if (dispatch) dispatched = true;
      return true;
    });
    const confirm = (response, sent) => {
      const id = item?.id ?? response?.id;
      if (matchesSavedLogin(response, sent, id, item, review)) return response;
      throw issue('loginSaveUnconfirmed');
    };
    const raw = filingOnly ? await saveLoginFiling(server, item.raw, review.folderId, review.favorite, authorize)
      : await bw.saveCipher(server, key, item, { name: value.name.trim(), username: value.username,
      password: value.password, notes: value.notes, totp: value.totp, uris: value.uris, review: { ...review, ...location }, profile }, authorize, confirm);

    async function publish(cipher, expected, inaccessible = false) {
      return withStateLock(async () => {
        await checkAccount();
        const slot = a + ':c:' + cipher.id, cached = vaultResponse((await local.get(slot))[slot]);
        const next = { a, id: cipher.id, rev: cipher.revisionDate, raw: { edit: cipher.edit },
          reprompt: cipher.reprompt === 1, viewPassword: cipher.viewPassword, placement: cipherPlacement(cipher) };
        if (expected ? !await vaultItemIsCurrent(local, expected) : !!cached) {
          // A sync can publish the server's response while the request is in flight.
          // Keep newer local revisions or policy changes from another operation.
          if (inaccessible && !cached) return;
          if (!inaccessible && matchesSavedLogin(cached, cipher, cipher.id, item, review) &&
              await vaultItemIsCurrent(local, next)) return next;
          throw issue('loginChanged');
        }
        if (inaccessible) await removeInaccessibleCipher(local, session, a, cipher.id);
        else {
          const rows = await cacheSavedCipher(local, session, a, key, cipher);
          next.uriStamp = rows.find(row => row.id === cipher.id).uriStamp;
        }
        return next;
      });
    }

    stage = 'cache';
    const saved = await publish(raw, guard, raw.partialData != null);
    if (assignment) {
      stage = 'collections';
      const checkSaved = async () => {
        await checkAccount();
        return vaultItemIsCurrent(local, saved);
      };
      const result = await applyLoginCollections({ local, accountId: a, key, server, raw, assignment, authorize: checkSaved });
      stage = 'cache';
      await publish(result.raw, saved, result.inaccessible);
    }
    return { ok: true };
  } catch (error) {
    const savedLogin = stage !== 'prepare';
    const status = error.messageId === 'apiFailed' && error.messageArgs?.[2];
    let id = error.messageId, args = error.messageArgs || [];
    if (savedLogin) {
      id = stage === 'collections' ? 'loginCollectionsIncomplete' : 'loginSavedCacheError';
      args = [error.messageId && globalThis.chrome?.i18n?.getMessage(error.messageId, error.messageArgs?.map(String)) || error.message];
    } else if (isCipherRevisionConflict(error)) {
      id = 'loginChanged';
      args = [];
    }
    else if (dispatched && !(status >= 400 && status < 500)) { id = 'loginSaveUnconfirmed'; args = []; }
    if (savedLogin || id === 'loginSaveUnconfirmed') {
      // A later popup can reconcile even if this popup has already gone away.
      await mutateAccounts(local, rows => rows.map(row => sameAccount(row, account) ? { ...row, lastSync: 0 } : row)).catch(() => {});
    }
    return { ok: false, ...(savedLogin && { savedLogin }), error: { message: error.message, messageId: id, messageArgs: args } };
  } finally {
    if (item?.key && item.key !== key) bw.clearKey(item.key);
    bw.clearKey(key);
  }
}

export { saveManualLogin };
