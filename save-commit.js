import * as bw from './bw.js';
import { mutateAccounts, vaultApiSession, withStateLock } from './coord.js';
import { cacheSavedCipher, cipherPlacement, readVaultItem, removeInaccessibleCipher, vaultItemIsCurrent } from './vault-cache.js';
import { loginDraft, removePendingSave } from './pending-saves.js';
import { applyLoginCollections, prepareLoginLocation } from './login-options.js';

const issue = messageId => Object.assign(new Error(messageId), { messageId, messageArgs: [] });
const sameAccount = (a, b) => a.id === b.id && a.server === b.server && a.protectedKey === b.protectedKey;

function matchesSavedLogin(saved, sent, id, item, review) {
  if (typeof id !== 'string' || !id || saved?.id !== id || saved.type !== 1 || saved.deletedDate ||
      saved.partialData != null || typeof saved.revisionDate !== 'string' || !saved.revisionDate) return false;
  const same = (actual, expected, properties) => properties.every(key => (actual?.[key] ?? null) === (expected[key] ?? null));
  const sameRows = (actual, expected, match) =>
    Array.isArray(actual) && actual.length === expected.length && expected.every((row, index) => match(actual[index], row));
  if (!same(saved, sent, ['folderId', 'organizationId', 'key']) ||
      !!saved.favorite !== !!sent.favorite || (saved.reprompt ?? 0) !== (sent.reprompt ?? 0)) return false;
  // The cache also needs the effective permissions from the server.
  if (saved.object === 'cipherMini' || ['edit', 'viewPassword', 'permissions', 'collectionIds']
    .some(key => Object.hasOwn(item?.raw ?? {}, key) && !Object.hasOwn(saved, key))) return false;
  if (sent.organizationId && sent.organizationId !== item?.organizationId) {
    const collections = saved.collectionIds, requested = review.collectionIds || [];
    if (!Array.isArray(collections) || collections.length !== requested.length ||
        !requested.every(id => collections.includes(id))) return false;
  }
  // With Blob v1, every sensitive edit is inside a single authenticated value.
  if (typeof sent.data === 'string' && !sent.login) return saved.data === sent.data;
  const login = saved.login, expected = sent.login, hidden = item?.viewPassword === false;
  if (!login || !same(saved, sent, ['name', 'notes']) ||
      !same(login, expected, hidden ? ['username'] : ['username', 'password', 'totp'])) return false;
  if (Object.hasOwn(review, 'autofillOnPageLoad') && !same(login, expected, ['autofillOnPageLoad'])) return false;
  if ((!item || review.uris) && !sameRows(login.uris ?? [], expected.uris ?? [],
    (actual, row) => same(actual, row, ['uri', 'match', 'uriChecksum']))) return false;
  if (review.fields && !sameRows(saved.fields ?? [], sent.fields ?? [],
    (actual, row) => same(actual, row, hidden && row.type === 1 ? ['name', 'type'] : ['name', 'type', 'value', 'linkedId']))) return false;
  return !review.removePasskey || !login.fido2Credentials?.length;
}

function reviewedUrls(item, captured, edited) {
  if (!item) return [edited];
  if (edited === captured) return item.uris;
  if (item.uris.includes(edited)) return item.uris.filter(uri => uri !== captured);
  if (item.uris.includes(captured)) return item.uris.map(uri => uri === captured ? edited : uri);
  return [...item.uris, edited];
}

async function verifyWrappedKey(proof, wrapper, encoded) {
  let wrapping, unlocked;
  try {
    wrapping = bw.unb64(proof);
    if (wrapping.length !== 64) throw issue('wrongMasterPassword');
    unlocked = await bw.decrypt(wrapper, wrapping);
    if (bw.b64(unlocked) !== encoded) throw issue('wrongMasterPassword');
  } catch { throw issue('wrongMasterPassword'); }
  finally {
    if (wrapping) bw.clearKey(wrapping);
    if (unlocked) bw.clearKey(unlocked);
  }
}

async function submit(local, session, request) {
  const { id } = request, draft = loginDraft(request.draft), a = draft?.accountId;
  if (typeof a !== 'string' || !draft.name.trim()) throw issue('loginUnavailable');
  const site = draft.url.trim();
  let address;
  try { address = new URL(site); } catch {}
  if (!address || !/^https?:$/.test(address.protocol) || address.username || address.password) throw issue('invalidLoginUrls');
  const slot = 'save:' + id, keySlot = a + ':key';
  const [initial, stored] = await Promise.all([session.get([slot, keySlot, 'saveQueue']), local.get('accounts')]);
  const offer = initial[slot], encoded = initial[keySlot];
  const account = stored.accounts?.find(row => row.id === a && row.protectedKey === request.protectedKey && row.server === request.server);
  if (!encoded || !account || !initial.saveQueue?.includes(id) || !offer?.accountIds?.includes(a) ||
      !['add', 'update'].includes(offer.kind) || (offer.kind === 'update' && (offer.a !== a || !offer.uriStamp))) throw issue('loginChanged');
  if (offer.commit && (!offer.commit.raw || offer.commit.accountId !== a)) throw issue('pendingSaveUnconfirmed');
  const key = bw.unb64(encoded);
  let item;
  try {
    const currentOffer = async () => {
      const [open, settings] = await Promise.all([session.get([slot, keySlot]), local.get(['accounts', 'neverSave'])]);
      if (open[keySlot] !== encoded || !open[slot]?.accountIds.includes(a) || !settings.accounts?.some(row => sameAccount(row, account)) ||
        settings.neverSave?.includes(new URL(offer.origin).hostname)) return null;
      return open[slot];
    };
    const server = vaultApiSession(account, local, mutate => mutateAccounts(local, mutate));
    let receipt = offer.commit;
    if (!receipt) {
      let guard;
      if (offer.kind === 'update') {
        const cipher = a + ':c:' + offer.id, raw = (await local.get(cipher))[cipher];
        if (!raw || raw.viewPassword === false || raw.edit === false) throw issue(raw?.edit === false ? 'readOnlyLogin' : 'loginChanged');
        guard = { a, id: offer.id, rev: offer.rev, uriStamp: offer.uriStamp, reprompt: raw.reprompt === 1,
          placement: cipherPlacement(raw), raw: { edit: raw.edit } };
        if (draft.organizationId && !raw.organizationId) guard.requireShare = true;
        if (!await vaultItemIsCurrent(local, guard)) throw issue('loginChanged');
        if (guard.reprompt) await verifyWrappedKey(request.verificationKey, account.protectedKey, encoded);
        item = await readVaultItem(local, guard, key, 'review');
      }
      const { location, profile, validate, assignment } = await prepareLoginLocation(local, a, key, item, draft);
      let dispatched = false;
      // The marker is written immediately before the mutating fetch, after all
      // encryption, token refreshes and preflight checks. A lost response can
      // then never turn the next click into a second create.
      const authorize = dispatch => withStateLock(async () => {
        const active = await currentOffer();
        if (!active || active.commit || (item && !await vaultItemIsCurrent(local, item))) return false;
        await validate();
        if (dispatch) {
          await session.set({ [slot]: { ...active, draft, commit: { accountId: a } } });
          dispatched = true;
        }
        return true;
      });
      let raw;
      try {
        const uris = draft.uris?.filter(u => u.uri.trim()).map(u => ({ uri: u.uri.trim(), match: u.match }));
        raw = await bw.saveCipher(server, key, item, { ...item, name: draft.name.trim(), username: draft.username,
          password: draft.password, notes: draft.notes ?? item?.notes ?? '', totp: draft.totp ?? item?.totp ?? '',
          uris: uris ? uris.map(u => u.uri) : reviewedUrls(item, offer.url, site),
          review: { ...draft, ...location, uris }, profile }, authorize);
      } catch (error) {
        // An explicit client rejection (including a stale-revision conflict)
        // can be corrected and retried. An ambiguous transport failure cannot.
        if (dispatched && error.messageId === 'apiFailed' && error.messageArgs?.[2] >= 400 && error.messageArgs[2] < 500) {
          await withStateLock(async () => {
            const active = await currentOffer();
            if (active) { delete active.commit; await session.set({ [slot]: active }); }
          });
        } else if (dispatched) throw issue('pendingSaveUnconfirmed');
        if (error.messageId === 'apiFailed' && error.messageArgs?.[2] === 409) throw issue('loginChanged');
        throw error;
      }
      if (!raw?.id || (item && raw.id !== item.id)) throw issue('pendingSaveUnconfirmed');
      receipt = { accountId: a, raw, ...(guard && { guard }), ...assignment };
    }
    if (receipt.collections) {
      // Bitwarden changes an existing organization's collection assignments with
      // a separate, idempotent PUT. Record the first successful write before
      // starting the second; a retry checks what the server actually applied.
      await withStateLock(async () => {
        const active = await currentOffer();
        if (!active) throw issue('loginChanged');
        await session.set({ [slot]: { ...active, commit: receipt } });
      });
      const authorize = async () => {
        if (!await currentOffer()) return false;
        const cipherSlot = a + ':c:' + receipt.raw.id, cached = (await local.get(cipherSlot))[cipherSlot];
        if (!cached || cached.edit === false || cached.viewPassword === false || cached.partialData != null ||
            cached.organizationId !== receipt.raw.organizationId || (cached.revisionDate !== receipt.raw.revisionDate &&
            !await vaultItemIsCurrent(local, receipt.guard))) return false;
        return true;
      };
      Object.assign(receipt, await applyLoginCollections({ local, accountId: a, key, server, raw: receipt.raw, assignment: receipt, authorize }));
      delete receipt.collections;
      delete receipt.originalCollections;
    }
    // The returned cipher is already encrypted. Keep a receipt so a cache or
    // index failure can be retried without issuing another remote write.
    await withStateLock(async () => {
      const active = await currentOffer();
      if (!active) return;
      if (!active.commit?.raw || active.commit.collections) {
        try { await session.set({ [slot]: { ...active, commit: receipt } }); }
        catch { /* The dispatch marker still prevents a duplicate if the receipt exceeds quota. */ }
      }
      const cipher = a + ':c:' + receipt.raw.id, cached = (await local.get(cipher))[cipher];
      // A sync or edit in a second window can reach a newer generation while
      // this request is in flight. Keep that newer data.
      if (receipt.inaccessible) await removeInaccessibleCipher(local, session, a, receipt.raw.id);
      else if ((!receipt.guard && !cached) || (receipt.guard && await vaultItemIsCurrent(local, receipt.guard)) ||
        (receipt.previousAssignmentRev && cached?.revisionDate === receipt.previousAssignmentRev &&
         cached.edit === receipt.raw.edit && cached.viewPassword === receipt.raw.viewPassword && cached.partialData == null))
        await cacheSavedCipher(local, session, a, key, receipt.raw);
    });
    await removePendingSave(session, id);
  } finally {
    if (item?.key && item.key !== key) bw.clearKey(item.key);
    bw.clearKey(key);
  }
}

export async function commitPendingSave(local, session, request) {
  try {
    if (typeof request?.id !== 'string' || !request.id || request.id.length >= 200) throw issue('loginChanged');
    await withStateLock(() => submit(local, session, request), 'bwlite:save:' + request.id);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: { message: error.message, messageId: error.messageId, messageArgs: error.messageArgs || [] } };
  }
}

// The worker owns a confirmed toolbar edit through the server response and
// cache write, including when the browser destroys the sending popup.
export async function saveManualLogin(local, session, request) {
  const accountId = request?.accountId;
  if (typeof accountId !== 'string' || !/^[\w-]{1,64}$/.test(accountId)) {
    return { ok: false, error: { messageId: 'loginUnavailable', messageArgs: [] } };
  }
  return withStateLock(() => writeManualLogin(local, session, request), 'bwlite:manual:' + accountId);
}

async function writeManualLogin(local, session, request) {
  const { accountId: a, value, item: selected } = request;
  const keySlot = a + ':key';
  let key, item, account, dispatched = false, stage = 'prepare';
  try {
    if (!value || typeof value.name !== 'string' || !value.name.trim() || !Array.isArray(value.uris) ||
        !value.uris.every(uri => typeof uri === 'string')) throw issue('loginUnavailable');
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
    if (item?.raw.edit === false) throw issue('readOnlyLogin');
    // Existing secrets can use generators this client does not implement.
    if (value.totp && value.totp !== item?.totp) await bw.totp(value.totp);
    const review = value.review || {};
    const { location, profile, validate, assignment } = await prepareLoginLocation(local, a, key, item, review);
    const server = vaultApiSession(account, local, mutate => mutateAccounts(local, mutate));
    const authorize = dispatch => withStateLock(async () => {
      await checkAccount();
      if (guard && !await vaultItemIsCurrent(local, guard)) throw issue('loginChanged');
      await validate();
      if (dispatch) dispatched = true;
      return true;
    });
    const confirm = async (response, sent) => {
      const id = item?.id ?? response?.id;
      const matches = raw => matchesSavedLogin(raw, sent, id, item, review);
      if (matches(response) && response.revisionDate !== item?.rev) return response;
      if (typeof id === 'string' && id) {
        const readAllowed = async () => {
          await checkAccount();
          return true;
        };
        // The write may have succeeded even if the read-back itself fails.
        const current = await bw.api(server, '/ciphers/' + encodeURIComponent(id) + '/details', 'GET', undefined, readAllowed)
          .catch(() => null);
        if (matches(current)) return current;
      }
      throw issue('loginSaveUnconfirmed');
    };
    const raw = await bw.saveCipher(server, key, item, { name: value.name.trim(), username: value.username,
      password: value.password, notes: value.notes, totp: value.totp, uris: value.uris, review: { ...review, ...location }, profile }, authorize, confirm);

    async function publish(cipher, expected, inaccessible = false) {
      return withStateLock(async () => {
        await checkAccount();
        const slot = a + ':c:' + cipher.id, cached = (await local.get(slot))[slot];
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
    const saved = await publish(raw, guard);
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
    } else if (status === 409 || (status === 400 && /client copy of this cipher is out of date/i.test(args[3]))) {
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
