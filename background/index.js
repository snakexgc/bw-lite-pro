import { setBrowserAutofillOverride } from '../autofill/browser-settings.js';
import { restorePendingSaves } from '../vault/pending-saves.js';
import { handleAutofillCommand } from './autofill.js';
import { registerFieldMenus } from './field-menus.js';
import { inTab } from './login-capture.js';
import { handleMessage } from './messages.js';
import { clearPasskeys } from './passkeys.js';
import { https, local, session } from './platform.js';
import { handleStorageChange } from './storage-events.js';
import { registerVaultSync } from './sync.js';
import { badge, reconcileSaveReminder, refreshSaveReminder } from './toolbar.js';
import { clearOldSession } from './vault.js';

registerVaultSync();
registerFieldMenus();

// Only extension pages and the worker need access to the account and vault stores.
for (const store of [local, session, chrome.storage.sync]) {
  store?.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' })?.catch(() => {});
}

// A vault read retries any transient storage failure.
void clearOldSession().catch(() => {});

chrome.runtime.onInstalled?.addListener(() => { void clearOldSession().catch(() => {}); });

chrome.permissions?.onAdded.addListener(({ permissions }) => {
  if (permissions?.includes('privacy')) void setBrowserAutofillOverride(true, true).catch(() => {});
});

chrome.windows?.onFocusChanged?.addListener(reconcileSaveReminder);

chrome.tabs.onActivated?.addListener(reconcileSaveReminder);

chrome.storage.onChanged.addListener(handleStorageChange);

chrome.action.setBadgeBackgroundColor({ color: '#555' });

void restorePendingSaves(session, local).then(refreshSaveReminder).catch(() => {});

chrome.commands.onCommand.addListener(handleAutofillCommand);

chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.url || info.status === 'complete') badge(tabId, tab.url);
  if (https(info.url)) chrome.tabs.sendMessage(tabId, { bwliteRecheck: true }, { frameId: 0 }).catch(() => {});
});

chrome.tabs.onRemoved.addListener(tabId => inTab(tabId, () => Promise.all([
  session.remove(`pending:${tabId}`), clearPasskeys(r => r.tabId === tabId),
])));

chrome.runtime.onMessage.addListener(handleMessage);
