import * as bw from '../platform/bitwarden.js';
import { readAccountsWithoutLegacyTrust, withStateLock } from '../auth/account-state.js';
import { accountId, local, session } from './platform.js';
import { clearLegacyLists, readVaultIndex, readVaultItem, vaultItemIsCurrent, writeVaultSummary } from '../vault/cache.js';

const sessionKeyBytes = bw.vaultKeyBytes;

const autoFillSettings = ['autoFill', 'autoFillMatch'];

const sameAutoFillPolicy = (stored, v) => stored.autoFill !== false && bw.normalizeAutoFillMatch(stored.autoFillMatch) === v.autoFillMatch;

// Remove old plaintext lists even when the user never opens the toolbar after updating.
let cleaning;

function clearOldSession() {
  return cleaning ??= withStateLock(() => readAccountsWithoutLegacyTrust(local))
    .then(accounts => clearLegacyLists(session, (Array.isArray(accounts) ? accounts : []).map(a => a?.id).filter(accountId), local))
    .catch(error => { cleaning = undefined; throw error; });
}

let state, building, stateVersion = 0, usedWrite = Promise.resolve();

function invalidateVault() {
  state = null;
  stateVersion++;
}

function replaceUsed(used) {
  if (state) state.used = used && typeof used === 'object' ? used : {};
}

async function vault() {
  return state || (building ??= build().finally(() => (building = null)));
}

async function build() {
  await clearOldSession();
  // All writers share this lock. In particular, a cold restore must never publish an
  // old key/summary after a lock or account removal in another extension window.
  const snapshot = await withStateLock(async () => {
    const version = stateVersion;
    const stored = await local.get(['accounts', 'used', 'neverSave', 'enablePasskeys', ...autoFillSettings]);
    const seen = new Set();
    const records = Array.isArray(stored.accounts) ? stored.accounts.filter(a => accountId(a?.id) && !seen.has(a.id) && seen.add(a.id)) : [];
    const accounts = records.map(({ id, label, server, protectedKey }) => ({ id, label, server, protectedKey }));
    const [s, eq] = await Promise.all([
      session.get(accounts.flatMap(a => [`${a.id}:key`, `${a.id}:summary8`])),
      local.get(accounts.map(a => `${a.id}:eq`)),
    ]);
    const items = [];
    let open = 0, retry = false;
    for (const { id, persistKey } of records) {
      const keySlot = `${id}:key`, slot = `${id}:summary8`;
      const sessionKey = sessionKeyBytes(s[keySlot]);
      const key = sessionKey || sessionKeyBytes(persistKey);
      if (!key) {
        if (s[slot] != null || s[keySlot] != null) await session.remove([slot, keySlot]);
        continue;
      }
      try {
        let list;
        if (sessionKey && typeof s[slot] === 'string') {
          try { list = JSON.parse(s[slot]); } catch { /* Restore the encrypted index below. */ }
        }
        if (!bw.isVaultList(list) || !list.every(item => item.a === id)) {
          list = await readVaultIndex(local, id, key);
          if (!list) {
            if (s[slot] != null) await session.remove(slot);
            continue;
          }
          if (!sessionKey) await session.set({ [keySlot]: bw.b64(key) });
          await writeVaultSummary(session, id, JSON.stringify(list));
        }
        open++;
        for (const item of list) items.push(item);
      } catch {
        // One damaged vault must not hide the other accounts or log their data.
        retry = true;
        if (s[slot] != null) await session.remove(slot);
      } finally { key.fill(0); }
    }
    if (version !== stateVersion) return null;
    const order = new Map(accounts.map((a, i) => [a.id, i]));
    return { accounts, items, open, retry, enablePasskeys: stored.enablePasskeys !== false,
      used: stored.used && typeof stored.used === 'object' ? stored.used : {},
      neverSave: Array.isArray(stored.neverSave) ? stored.neverSave.filter(h => typeof h === 'string') : [],
      autoFill: stored.autoFill !== false, autoFillMatch: bw.normalizeAutoFillMatch(stored.autoFillMatch), rank: id => order.get(id),
      equiv: new Map(accounts.map(a => [a.id, bw.equivalents(eq[`${a.id}:eq`])])),
      version,
    };
  });
  if (!snapshot || snapshot.version !== stateVersion) return build();
  if (!snapshot.retry) state = snapshot;
  return snapshot;
}

// Hold the decryption key only while servicing this selection. Guard asynchronous
// decryption and the final delivery against a lock, sync or account removal.
async function readSelected(item, purpose, vault, automatic = false) {
  const version = vault.version;
  if (version !== stateVersion) return null;
  const account = vault.accounts.find(a => a.id === item.a);
  if (!account) return null;
  const slot = `${item.a}:key`;
  const encoded = (await session.get(slot))[slot];
  const key = sessionKeyBytes(encoded);
  if (!key || version !== stateVersion) return null;
  const settings = automatic ? ['accounts', ...autoFillSettings] : 'accounts';
  const current = async () => {
    if (version !== stateVersion) return false;
    const [stored, open, valid] = await Promise.all([local.get(settings), session.get(slot), vaultItemIsCurrent(local, item)]);
    return valid && (!automatic || sameAutoFillPolicy(stored, vault)) && version === stateVersion && open[slot] === encoded &&
      stored.accounts?.some(a => a.id === item.a && a.server === account.server && a.protectedKey === account.protectedKey);
  };
  try {
    const data = await readVaultItem(local, item, key, purpose);
    return await current() ? { data, current } : null;
  } finally { key.fill(0); }
}

const forSite = (v, url, mode = v.autoFillMatch) => bw.forSite(v.items, url, i => v.equiv.get(i.a), v.rank, v.used, mode);

const markUsed = (i, version = null) => {
  const job = usedWrite.catch(() => {}).then(async () => {
    if (version !== null && version !== stateVersion) return false;
    const { accounts = [], used = {} } = await local.get(['accounts', 'used']);
    if (!accounts.some((a) => a?.id === i.a) || (version !== null && version !== stateVersion)) return false;
    await local.set({ used: { ...(used && typeof used === 'object' ? used : {}), [`${i.a}:${i.id}`]: Date.now() } });
    return true;
  });
  usedWrite = job.catch(() => {});
  return job;
};

export { autoFillSettings, clearOldSession, forSite, invalidateVault, markUsed, readSelected, replaceUsed, sameAutoFillPolicy, sessionKeyBytes, stateVersion, vault };
