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

// A refreshed token replaces only the matching account and token generation.
export function vaultApiSession(account, local, updateAccounts, onConflict) {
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
  const refreshTokens = (previous, renew) => withStateLock(async () => {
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
  const getDeviceId = async () => deviceId ??= (await local.get('deviceId')).deviceId;
  return { server, tokens: expected, onTokens, refreshTokens, getDeviceId };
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
