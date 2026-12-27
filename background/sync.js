import { syncVaultAccount } from '../vault/sync.js';
import { accountId, local, session } from './platform.js';

const alarm = 'bwlite:vault-sync';
export async function syncActiveVault() {
  const { accounts, activeAccountId } = await local.get(['accounts', 'activeAccountId']);
  const signedIn = Array.isArray(accounts) ? accounts.filter(a => accountId(a?.id) && a.tokens?.access) : [];
  const active = signedIn.find(a => a.id === activeAccountId) ?? signedIn[0];
  if (active) await syncVaultAccount(local, session, active, { force: false, scheduled: true });
}

async function start() {
  const existing = await chrome.alarms.get(alarm);
  if (existing?.periodInMinutes !== 5) await chrome.alarms.create(alarm, { periodInMinutes: 5 });
  await syncActiveVault();
}

export function registerVaultSync() {
  if (!chrome.alarms) return;
  chrome.alarms.onAlarm.addListener(event => {
    if (event.name === alarm) void syncActiveVault().catch(() => {});
  });
  setTimeout(() => { void start().catch(() => {}); }, 500);
}
