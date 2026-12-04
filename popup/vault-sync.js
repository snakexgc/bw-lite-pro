import { syncVaultAccount } from '../vault/sync.js';
import { accountTask, acct, adoptAccounts, byName, unlocked } from './accounts.js';
import { local, popup, session } from './state.js';
import { readVaultIndex, writeVaultList, writeVaultSummary } from '../vault/cache.js';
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

// Loads every unlocked account that isn't loaded yet; one failing account doesn't block the others.
async function loadVaults() {
  const todo = unlocked().filter((a) => !popup.lists[a.id]);
  const res = await Promise.allSettled(todo.map((a) => accountTask(a, () => loadAccount(a)).then((r) => r === 'sync' && syncAccount(a, { useStaged: true }))));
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

async function refreshStale() {
  const accounts = unlocked();
  const res = await Promise.allSettled(accounts.map(a => syncAccount(a, { force: false, scheduled: true })));
  const problems = failures(accounts, res);
  if (!problems && !res.some(r => r.status === 'fulfilled' && r.value?.items)) return;
  merge();
  const q = document.getElementById('search');
  if (!q) return;
  const focused = document.activeElement === q, at = q.selectionStart;
  vaultView();
  const fresh = document.getElementById('search');
  if (focused) { fresh.focus(); fresh.setSelectionRange?.(at, at); }
  if (problems) status(problems);
}

async function syncAll() {
  const todo = unlocked();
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
  if (stored != null) {
    try {
      const cached = JSON.parse(stored);
      if (bw.isVaultList(cached) && cached.every(i => i.a === a.id)) return cached;
    } catch {}
    await session.remove(slot);
  }
  const fromDisk = await readVaultIndex(local, a.id, popup.keys[a.id]);
  if (restoreSession && fromDisk) await writeVaultSummary(session, a.id, JSON.stringify(fromDisk));
  return fromDisk;
}

export { latestList, loadAccount, loadEquiv, loadVaults, merge, refreshStale, setList, syncAccount, syncAll };
