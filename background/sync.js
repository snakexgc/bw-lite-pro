import { syncVaultAccount } from '../vault/sync.js';
import { accountId, local, session } from './platform.js';

const alarm = 'bwlite:vault-sync';
async function syncSignedInVaults() {
  const { accounts } = await local.get('accounts');
  const signedIn = Array.isArray(accounts) ? accounts.filter(a => accountId(a?.id) && a.tokens?.access) : [];
  await Promise.allSettled(signedIn.map(account => syncVaultAccount(local, session, account, { force: false, scheduled: true })));
}

async function start() {
  const existing = await chrome.alarms.get(alarm);
  if (existing?.periodInMinutes !== 5) await chrome.alarms.create(alarm, { periodInMinutes: 5 });
  await syncSignedInVaults();
}

export function registerVaultSync() {
  if (!chrome.alarms) return;
  chrome.alarms.onAlarm.addListener(event => {
    if (event.name === alarm) void syncSignedInVaults().catch(() => {});
  });
  chrome.runtime.onStartup?.addListener(() => { void start().catch(() => {}); });
  chrome.runtime.onInstalled?.addListener(() => { void start().catch(() => {}); });
  void start().catch(() => {});
}
