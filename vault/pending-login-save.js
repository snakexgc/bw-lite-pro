import { loginDraft, removePendingSave } from './pending-saves.js';
import { issue, sameAccount, verifyWrappedKey } from './login-write-confirmation.js';
import * as bw from '../platform/bitwarden.js';
import { mutateAccounts, vaultApiSession, withStateLock } from '../auth/account-state.js';
import { vaultResponse } from './sync-response.js';
import { cacheSavedCipher, cipherPlacement, readVaultItem, removeInaccessibleCipher, vaultItemIsCurrent } from './cache.js';
import { applyLoginCollections, prepareLoginLocation } from './login-options.js';
import { isCipherRevisionConflict } from '../platform/http-errors.js';

function reviewedUrls(item, captured, edited) {
  if (!item) return [edited];
  if (edited === captured) return item.uris;
  if (item.uris.includes(edited)) return item.uris.filter(uri => uri !== captured);
  if (item.uris.includes(captured)) return item.uris.map(uri => uri === captured ? edited : uri);
  return [...item.uris, edited];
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
    const server = vaultApiSession(account, local, mutate => mutateAccounts(local, mutate), undefined, session);
    let receipt = offer.commit;
    if (!receipt) {
      let guard;
      if (offer.kind === 'update') {
        const cipher = a + ':c:' + offer.id, raw = vaultResponse((await local.get(cipher))[cipher]);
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
        if (!active || (active.commit && !dispatched) || (item && !await vaultItemIsCurrent(local, item))) return false;
        await validate();
        if (dispatch && !dispatched) {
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
        if (isCipherRevisionConflict(error)) throw issue('loginChanged');
        throw error;
      }
      if (!raw?.id || (item && raw.id !== item.id)) throw issue('pendingSaveUnconfirmed');
      receipt = { accountId: a, raw, ...(guard && { guard }), ...assignment };
    }
    if (receipt.collections) {
      // Bitwarden changes an existing organization's collection assignments with
      // a separate, idempotent PUT. Record the first successful write before
      // starting the second, so the same assignment can be repeated after an error.
      await withStateLock(async () => {
        const active = await currentOffer();
        if (!active) throw issue('loginChanged');
        await session.set({ [slot]: { ...active, commit: receipt } });
      });
      const authorize = async () => {
        if (!await currentOffer()) return false;
        const cipherSlot = a + ':c:' + receipt.raw.id, cached = vaultResponse((await local.get(cipherSlot))[cipherSlot]);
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
      const cipher = a + ':c:' + receipt.raw.id, cached = vaultResponse((await local.get(cipher))[cipher]);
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

async function commitPendingSave(local, session, request) {
  try {
    if (typeof request?.id !== 'string' || !request.id || request.id.length >= 200) throw issue('loginChanged');
    await withStateLock(() => submit(local, session, request), 'bwlite:save:' + request.id);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: { message: error.message, messageId: error.messageId, messageArgs: error.messageArgs || [] } };
  }
}

export { commitPendingSave };
