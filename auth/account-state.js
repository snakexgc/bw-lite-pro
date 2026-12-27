// One shared transaction boundary for every popup/background context.
// Web Locks are shared by extension contexts (Chrome 111 is the minimum
// supported version). The queue is only a fallback for one-context test runs.
const LOCK = 'bwlite:state';
const queues = new Map();

export function withStateLock(fn, name = LOCK) {
  if (globalThis.navigator?.locks?.request) {
    return navigator.locks.request(name, { mode: 'exclusive' }, fn);
  }
  const job = (queues.get(name) || Promise.resolve()).then(fn);
  const tail = job.catch(() => {});
  queues.set(name, tail);
  tail.then(() => { if (queues.get(name) === tail) queues.delete(name); });
  return job;
}

// Storage has no compare-and-swap operation. Keeping the read, mutation and
// write in the same Web Lock makes patches from two popup windows commute
// instead of letting a stale full account snapshot overwrite the other one.
export function mutateAccounts(local, mutate) {
  return withStateLock(async () => {
    const stored = await local.get('accounts');
    const current = Array.isArray(stored.accounts) ? structuredClone(stored.accounts) : [];
    const next = await mutate(current);
    if (!Array.isArray(next)) throw new Error('Account update must return an array');
    await local.set({ accounts: next });
    return next;
  });
}

// Removing the account first prevents a late write from repopulating its key or cache.
export function removeVaultAccount(local, session, id, matches = () => true) {
  const prefix = id + ':';
  const slots = async store => (store.getKeys ? await store.getKeys() : Object.keys(await store.get(null)))
    .filter(key => key.startsWith(prefix));
  return withStateLock(async () => {
    const { accounts = [], used = {} } = await local.get(['accounts', 'used']);
    const row = accounts.find(a => a?.id === id);
    if (!row || !matches(row)) return accounts;
    const [localSlots, sessionSlots] = await Promise.all([slots(local), slots(session)]);
    const next = accounts.filter(a => a !== row);
    await local.set({ accounts: next, used: Object.fromEntries(Object.entries(used).filter(([key]) => !key.startsWith(prefix))) });
    await Promise.all([session.remove(sessionSlots), local.remove(localSlots)]);
    return next;
  });
}

// Share both success and failure within this context. The lock below also
// protects refresh-token rotation across the popup and background worker.
const pendingRefreshes = new WeakMap();

// A refreshed token replaces only the matching account and token generation.
export function vaultApiSession(account, local, updateAccounts, onConflict, session) {
  const { id, server, protectedKey } = account;
  let expected = account.tokens;
  const sameTokens = (a, b) => a?.access === b?.access && a?.refresh === b?.refresh;
  const changed = list => {
    onConflict?.(list);
    return Object.assign(new Error('Login changed'), { messageId: 'loginChanged', messageArgs: [] });
  };
  const findAccount = list => {
    const current = list.find(row => row?.id === id);
    if (!current || current.server !== server || current.protectedKey !== protectedKey) throw changed(list);
    return current;
  };
  const onTokens = async tokens => {
    await updateAccounts(list => {
      const current = findAccount(list);
      if (!sameTokens(current.tokens, expected)) throw changed(list);
      return list.map(row => row === current ? { ...row, tokens } : row);
    });
    expected = tokens;
  };
  const rotate = (previous, renew) => withStateLock(async () => {
    const { accounts } = await local.get('accounts');
    const list = Array.isArray(accounts) ? accounts : [];
    const current = findAccount(list);
    if (!current.tokens?.access || !current.tokens.refresh) throw changed(list);
    if (!sameTokens(current.tokens, previous)) {
      expected = current.tokens;
      onConflict?.(list);
      return current.tokens;
    }
    expected = current.tokens;
    const next = await renew(current.tokens.refresh);
    await onTokens(next);
    return next;
  }, `bwlite:refresh:${id}`);
  let deviceId;
  const getDeviceId = async () => deviceId ??= (await local.get('deviceId')).deviceId || await ensureDeviceId(local);
  // Another context may have rotated this user's token while the first read was in flight.
  const currentTokens = async () => {
    const { accounts = [] } = await local.get('accounts');
    const current = findAccount(accounts);
    if (!current.tokens?.access) throw changed(accounts);
    expected = current.tokens;
    return expected;
  };
  const refreshTokens = async (previous, renew) => {
    let pending = pendingRefreshes.get(local);
    if (!pending) pendingRefreshes.set(local, pending = new Map());
    const other = pending.get(id);
    if (other && other.server === server && other.protectedKey === protectedKey && sameTokens(other.previous, previous)) {
      await other.promise;
      return currentTokens();
    }
    const flight = { server, protectedKey, previous, promise: rotate(previous, renew) };
    pending.set(id, flight);
    try { return await flight.promise; }
    finally { if (pending.get(id) === flight) pending.delete(id); }
  };
  const invalidate = session && (async tokens => {
    const next = await removeVaultAccount(local, session, id, row =>
      row.server === server && row.protectedKey === protectedKey && sameTokens(row.tokens, tokens));
    onConflict?.(next);
  });
  return { server, tokens: expected, onTokens, refreshTokens, currentTokens, getDeviceId, invalidate,
    configStore: { id, local, protectedKey } };
}

// The caller holds the state lock across this read and any migration write.
export async function readAccountsWithoutLegacyTrust(local) {
  const { accounts } = await local.get('accounts');
  if (!Array.isArray(accounts) || !accounts.some(a => a && Object.hasOwn(a, 'twoFactorToken'))) return accounts;
  const clean = accounts.map(a => {
    if (!a || !Object.hasOwn(a, 'twoFactorToken')) return a;
    const { twoFactorToken, ...rest } = a;
    return rest;
  });
  await local.set({ accounts: clean });
  return clean;
}

// Also covers signed-in sessions migrated without an installation identifier.
// Recheck under the same lock as login, so concurrent windows reuse the winner.
export function ensureDeviceId(local) {
  return withStateLock(async () => {
    const { deviceId } = await local.get('deviceId');
    if (deviceId) return deviceId;
    const id = crypto.randomUUID();
    await local.set({ deviceId: id });
    return id;
  });
}
