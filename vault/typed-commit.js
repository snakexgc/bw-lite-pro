import { isCipherRevisionConflict } from '../platform/http-errors.js';
import { b64, clearKey, sha256, vaultKeyBytes } from '../platform/crypto.js';
import { mutateAccounts, vaultApiSession, withStateLock } from '../auth/account-state.js';
import { applyLoginCollections, prepareLoginLocation, readLoginOptions, saveLoginFiling } from './login-options.js';
import { cipherCollectionIds } from './profile.js';
import { vaultResponse } from './sync-response.js';
import { allowedItemType, types } from './item-types.js';
import { writeTypedCipher } from './typed-writer.js';
import { deleteCipher } from './login-writer.js';

const issue = id => Object.assign(new Error(id), { messageId: id, messageArgs: [] });
const guarded = (raw, type) => raw?.type === type && raw.deletedDate == null && raw.archivedDate == null && raw.partialData == null;
export const typedRevision = async raw => b64(await sha256(JSON.stringify(raw)));

function confirmWrite(response, sent, raw, type, location) {
  const id = raw?.id ?? response?.id;
  if (!id || !guarded(response, type) || response.id !== id || !response.revisionDate || response.key !== sent.key ||
    (response.organizationId ?? null) !== (sent.organizationId ?? null) ||
    (response.reprompt ?? 0) !== (sent.reprompt ?? 0) ||
    ['edit', 'viewPassword', 'permissions'].some(field => raw?.[field] != null && response[field] == null)) throw issue('loginSaveUnconfirmed');
  if (location.organizationId && raw?.organizationId !== location.organizationId) {
    const received = cipherCollectionIds(response);
    if (!received || received.length !== location.collectionIds.length || !location.collectionIds.every(id => received.includes(id)))
      throw issue('loginSaveUnconfirmed');
  }
  function contains(actual, expected, field) {
    if (expected == null) return actual == null;
    if (Array.isArray(expected)) return expected.length === (actual?.length ?? 0) && expected.every((value, i) => contains(actual[i], value));
    if (typeof expected === 'object') return Object.entries(expected).every(([field, value]) => contains(actual?.[field], value, field));
    if (field === 'lastUsedDate' && Date.parse(actual) === Date.parse(expected)) return true;
    return actual === expected;
  }
  if (sent.data) {
    if (!contains(JSON.parse(response.data), JSON.parse(sent.data))) throw issue('loginSaveUnconfirmed');
  } else {
    // Vaultwarden can return [] when a new item omitted its empty password history.
    if (!contains(response.passwordHistory, sent.passwordHistory ?? []) ||
        !['name', 'notes', types[type], 'fields'].every(field => contains(response[field], sent[field])))
      throw issue('loginSaveUnconfirmed');
  }
  return response;
}

// Called by the toolbar-only worker handler under its per-account manual write lock.
export async function commitTypedItem(local, session, request) {
  const { accountId: a, item: guard, value } = request, p = a + ':';
  const { type, review = {} } = value, slot = guard && p + 'c:' + guard.id;
  let key, account, dispatched = false, saved = false, collections = false;
  const sameAccount = row => row?.id === a && row.server === request.server && row.protectedKey === request.protectedKey;
  try {
    if (!Number.isInteger(type) || type < 2 || !types[type] || (guard && (typeof guard.id !== 'string' || !guard.id || !guard.stamp)))
      throw issue('loginUnavailable');
    const slots = ['accounts', p + 'transfer', p + 'profile', ...(slot ? [slot] : [])];
    const getState = () => Promise.all([local.get(slots), session.get(p + 'key')]);
    const [start, open] = await getState();
    account = start.accounts?.find(sameAccount);
    const encoded = open[p + 'key'];
    key = vaultKeyBytes(encoded);
    if (!account || !key) throw issue('vaultClosedDuringSave');
    const raw = slot && vaultResponse(start[slot]), filing = raw?.edit === false;
    const item = raw && { raw, id: raw.id, organizationId: raw.organizationId, collectionIds: cipherCollectionIds(raw) ?? [], folderId: raw.folderId };
    const org = review.organizationId ?? raw?.organizationId;
    async function current(expected = guard?.stamp) {
      const [stored, sessionState] = await getState();
      if (!stored.accounts?.some(sameAccount) || sessionState[p + 'key'] !== encoded) throw issue('vaultClosedDuringSave');
      const metadata = vaultResponse(stored[p + 'transfer']);
      if (!allowedItemType(metadata, type, raw?.organizationId) || !allowedItemType(metadata, type, org) ||
        JSON.stringify(start[p + 'profile']) !== JSON.stringify(stored[p + 'profile'])) throw issue('loginChanged');
      if (expected && (!stored[slot] || !guarded(vaultResponse(stored[slot]), type) || await typedRevision(vaultResponse(stored[slot])) !== expected))
        throw issue('loginChanged');
    }
    await current();
    if (value.trash === true) {
      if (!raw || !(raw.permissions?.delete ?? !raw.organizationId)) throw issue('readOnlyLogin');
      const server = vaultApiSession(account, local, update => mutateAccounts(local, update), undefined, session);
      await deleteCipher(server, raw.id, async dispatch => { await current(); if (dispatch) dispatched = true; return true; });
      saved = true;
      await withStateLock(async () => {
        await current();
        await local.set({ [slot]: { ...raw, deletedDate: new Date().toISOString() }, [p + 'generation']: crypto.randomUUID() });
      });
      return { ok: true };
    }
    if (filing !== (value.partial === true) || (!filing && (typeof value.name !== 'string' || !value.name.trim()))) throw issue('readOnlyLogin');
    const checkFiling = async () => {
      if (Object.keys(review).some(field => !['folderId', 'favorite'].includes(field)) || typeof review.favorite !== 'boolean' ||
          (review.folderId !== null && typeof review.folderId !== 'string')) throw issue('readOnlyLogin');
      if (review.folderId && review.folderId !== raw.folderId &&
        !(await readLoginOptions(local, a, key)).folders.some(folder => folder.id === review.folderId)) throw issue('invalidLoginLocation');
    };
    const { location, profile, validate, assignment } = filing ? { validate: checkFiling }
      : await prepareLoginLocation(local, a, key, item, review, type);
    const server = vaultApiSession(account, local, update => mutateAccounts(local, update), undefined, session);
    const authorize = dispatch => withStateLock(async () => {
      await current();
      await validate();
      if (dispatch) dispatched = true;
      return true;
    });
    const cipher = filing ? await saveLoginFiling(server, raw, review.folderId, review.favorite, authorize)
      : await writeTypedCipher(server, key, raw, { ...value, review: { ...review, ...location } }, profile, authorize,
        (response, sent) => confirmWrite(response, sent, raw, type, location));
    saved = true;
    const cipherSlot = p + 'c:' + cipher.id;
    async function publish(next, expected, unavailable) {
      return withStateLock(async () => {
        await current(null);
        const data = await local.get([cipherSlot, p + 'ids', p + 'catalogIds']);
        const cached = vaultResponse(data[cipherSlot]);
        if (!unavailable && JSON.stringify(cached) === JSON.stringify(next)) return;
        if (raw || expected) await current(expected);
        else {
          await current();
          if (cached) throw issue('loginChanged');
        }
        const ids = data[p + 'ids'], catalog = data[p + 'catalogIds'];
        if (!Array.isArray(ids) || !Array.isArray(catalog))
          throw issue('loginChanged');
        const directory = list => unavailable ? list.filter(id => id !== cipher.id) : [...new Set([...list, cipher.id])];
        await local.set({ [cipherSlot]: unavailable ? null : next, [p + 'ids']: directory(ids),
          [p + 'catalogIds']: directory(catalog), [p + 'generation']: crypto.randomUUID() });
      });
    }
    await publish(cipher, guard?.stamp, false);
    if (assignment) {
      collections = true;
      const stamp = await typedRevision(cipher);
      const result = await applyLoginCollections({ local, accountId: a, key, server, raw: cipher, assignment,
        authorize: async () => { await current(stamp); return true; } });
      collections = false;
      await publish(result.raw, stamp, result.inaccessible);
    }
    return { ok: true };
  } catch (error) {
    const status = error.messageId === 'apiFailed' && error.messageArgs?.[2];
    const id = saved ? (collections ? 'loginCollectionsIncomplete' : 'loginSavedCacheError')
      : isCipherRevisionConflict(error) ? 'loginChanged'
      : dispatched && !(status >= 400 && status < 500) ? 'loginSaveUnconfirmed' : error.messageId;
    if (saved || id === 'loginSaveUnconfirmed')
      await mutateAccounts(local, rows => rows.map(row => sameAccount(row) ? { ...row, lastSync: 0 } : row)).catch(() => {});
    return { ok: false, ...(saved && { savedLogin: true }), error: { message: error.message, messageId: id,
      messageArgs: saved ? [error.message] : error.messageArgs ?? [] } };
  } finally { clearKey(key); }
}
