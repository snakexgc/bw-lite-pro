import * as bw from './bw.js';
import { mutateAccounts, vaultApiSession, withStateLock } from './coord.js';
import { cacheSavedCipher, cipherPlacement, readVaultItem, removeInaccessibleCipher, vaultItemIsCurrent } from './vault-cache.js';
import { loginDraft, removePendingSave } from './pending-saves.js';
import { acceptsLoginLocation, readLoginOptions } from './login-options.js';

const issue = messageId => Object.assign(new Error(messageId), { messageId, messageArgs: [] });
const sameAccount = (a, b) => a.id === b.id && a.server === b.server && a.protectedKey === b.protectedKey;
const sameIds = (ids, other) => ids.length === other.length && ids.every(id => other.includes(id));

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
    const server = vaultApiSession(account, mutate => mutateAccounts(local, mutate));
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
      const location = { organizationId: draft.organizationId === undefined ? item?.organizationId ?? null : draft.organizationId,
        collectionIds: draft.collectionIds ?? item?.collectionIds ?? [], folderId: draft.folderId === undefined ? item?.folderId ?? null : draft.folderId };
      const validLocation = async () => acceptsLoginLocation(await readLoginOptions(local, a, key), location, item);
      if (!await validLocation()) throw issue('invalidLoginLocation');
      const profileSlot = a + ':profile', profile = (await local.get(profileSlot))[profileSlot];
      const transferring = location.organizationId && location.organizationId !== item?.organizationId;
      const targetKey = p => p?.organizations?.find(org => org.id === location.organizationId)?.key;
      let dispatched = false;
      // The marker is written immediately before the mutating fetch, after all
      // encryption, token refreshes and preflight checks. A lost response can
      // then never turn the next click into a second create.
      const authorize = dispatch => withStateLock(async () => {
        const active = await currentOffer();
        if (!active || active.commit || (item && !await vaultItemIsCurrent(local, item))) return false;
        if (!await validLocation() || (transferring && targetKey((await local.get(profileSlot))[profileSlot]) !== targetKey(profile)))
          throw issue('invalidLoginLocation');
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
      receipt = { accountId: a, raw, ...(guard && { guard }) };
      if (!transferring && item?.organizationId && !sameIds(location.collectionIds, item.collectionIds)) {
        receipt.collections = location.collectionIds;
        receipt.originalCollections = item.collectionIds;
      }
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
      const path = '/ciphers/' + receipt.raw.id;
      const allowed = async () => {
        if (!await currentOffer()) return false;
        const cipherSlot = a + ':c:' + receipt.raw.id, cached = (await local.get(cipherSlot))[cipherSlot];
        if (!cached || cached.edit === false || cached.viewPassword === false || cached.partialData != null ||
            cached.organizationId !== receipt.raw.organizationId || (cached.revisionDate !== receipt.raw.revisionDate &&
            !await vaultItemIsCurrent(local, receipt.guard))) return false;
        const options = await readLoginOptions(local, a, key), org = receipt.raw.organizationId;
        return acceptsLoginLocation(options, { organizationId: org, collectionIds: receipt.collections },
          { organizationId: org, collectionIds: receipt.originalCollections });
      };
      const latest = await bw.api(server, path, 'GET', undefined, allowed);
      if (latest?.id !== receipt.raw.id || latest.organizationId !== receipt.raw.organizationId || latest.edit === false)
        throw issue('loginChanged');
      if (sameIds(latest.collectionIds || [], receipt.collections)) receipt.raw = latest;
      else {
        if (latest.revisionDate !== receipt.raw.revisionDate || !sameIds(latest.collectionIds || [], receipt.originalCollections))
          throw issue('loginChanged');
        const reply = await bw.api(server, path + '/collections_v2', 'PUT', { collectionIds: receipt.collections }, allowed);
        if (reply?.unavailable === true) receipt.inaccessible = true;
        else {
          if (reply?.cipher?.id !== latest.id) throw issue('loginChanged');
          receipt.raw = reply.cipher;
          receipt.previousAssignmentRev = latest.revisionDate;
        }
      }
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
