import { syncVaultAccount } from '../vault/sync.js';
import { accountTask, acct, adoptAccounts, byName, keyIsCurrent, sess, unlocked } from './accounts.js';
import { warmServerConfig } from '../platform/server-features.js';
import { local, popup, session } from './state.js';
import { hydrateLoginPlacement, readVaultIndex, writeVaultList, writeVaultSummary } from '../vault/cache.js';
import * as bw from '../platform/bitwarden.js';
import { errorText } from '../i18n/messages.js';
import { vaultView } from './vault-list.js';
import { status } from './dom.js';

async function setList(a, items, changes, obsolete = []) {
  if (acct(a.id) !== a || !popup.keys[a.id]) return;
  await writeVaultList(local, session, a.id, popup.keys[a.id], items, changes, obsolete);
  popup.lists[a.id] = items;
}

function merge() {
  const parts = unlocked().map((a) => Array.isArray(popup.lists[a.id]) ? popup.lists[a.id] : []);
  popup.vault = parts.length === 1 ? parts[0] : parts.flat().sort(byName);
}

// The unified list can read every local cache. Only the selected account
// participates in network synchronization.
export function activeVault() {
  const open = unlocked();
  return open.find(a => a.id === popup.settings?.activeAccountId) ?? open[0];
}

export async function selectVault(id) {
  const a = unlocked().find(a => a.id === id);
  if (!a || id === popup.settings?.activeAccountId) return;
  await local.set({ activeAccountId: id });
  popup.settings.activeAccountId = id;
  const result = await syncAccount(a, { force: false, useStaged: true });
  const current = acct(id), key = popup.keys[id];
  if (!result?.items && key && current?.tokens?.access) {
    await warmServerConfig(sess(current), key, () => keyIsCurrent(id, key));
  }
  merge();
}

async function loadVaults() {
  const active = activeVault();
  const todo = unlocked().filter(a => !popup.lists[a.id]);
  const res = await Promise.allSettled(todo.map(async a => {
    const missing = await accountTask(a, () => loadAccount(a));
    const slot = a.id + ':syncPending';
    if ((await session.get(slot))[slot]) return syncAccount(a, { useStaged: true, stagedOnly: true });
    if (a === active && missing === 'sync' && !a.lastSync) return syncAccount(a, { force: false });
  }));
  merge();
  return failures(todo, res);
}

async function loadAccount(a) {
  if (acct(a.id) !== a || !popup.keys[a.id]) return;
  const cached = await latestList(a, true);
  if (!cached) return 'sync'; // loadVaults syncs it after the lock is released
  popup.lists[a.id] = cached;
}

const loadEquiv = async () => {
  const stored = await local.get(popup.accounts.map((a) => `${a.id}:eq`));
  popup.equiv = new Map(popup.accounts.map((a) => [a.id, bw.equivalents(stored[`${a.id}:eq`])]));
  return popup.equiv;
};

const failures = (todo, res) =>
  res.map((r, i) => r.status === 'rejected' && `${todo[i].label}: ${errorText(r.reason)}`).filter(Boolean).join('\n');

async function syncAccount(a, options = {}) {
  const key = popup.keys[a.id];
  if (!key || acct(a.id) !== a) return;
  try {
    const result = await syncVaultAccount(local, session, a, { ...options, key, previous: popup.lists[a.id] });
    if (result?.items && popup.keys[a.id] === key && acct(a.id) === a) {
      popup.lists[a.id] = result.items;
      await loadEquiv();
    }
    return result;
  } finally {
    adoptAccounts((await local.get('accounts')).accounts ?? []);
  }
}

async function syncActive() {
  const todo = [activeVault()].filter(Boolean);
  const res = await Promise.allSettled(todo.map(a => syncAccount(a)));
  merge();
  const problems = failures(todo, res);
  if (document.getElementById('search')) {
    vaultView();
    if (problems) status(problems);
  } else if (problems) throw new Error(problems);
}

async function latestList(a, restoreSession = false) {
  const slot = `${a.id}:summary8`;
  const stored = (await session.get(slot))[slot];
  let cached;
  if (stored != null) {
    try {
      const list = JSON.parse(stored);
      if (bw.isVaultList(list) && list.every(i => i.a === a.id)) cached = list;
    } catch {}
    if (!cached) await session.remove(slot);
  }
  const items = cached ?? await readVaultIndex(local, a.id, popup.keys[a.id]);
  if (!items) return items;
  // An unreadable folder directory must not block access to cached logins.
  const updated = await hydrateLoginPlacement(local, a.id, popup.keys[a.id], items).catch(() => false);
  if (restoreSession && (!cached || updated)) await writeVaultSummary(session, a.id, JSON.stringify(items));
  return items;
}

export { latestList, loadAccount, loadEquiv, loadVaults, merge, setList, syncAccount, syncActive };
