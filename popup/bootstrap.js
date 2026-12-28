import { errorText, t } from '../i18n/messages.js';
import { popupUrl } from '../platform/extension.js';
import * as bw from '../platform/bitwarden.js';
import { setTab, watchActiveTab } from './active-tab.js';
import { readAccountsWithoutLegacyTrust, withStateLock } from '../auth/account-state.js';
import { receiveLoginDraft } from '../auth/login-verification.js';
import { clearLegacyLists } from '../vault/cache.js';
import { detached, local, mode, modeKey, popup, session, toolbar } from './state.js';
import { adoptAccounts, keyBytes, migrate, normalizedAccounts, unlocked } from './accounts.js';
import { CANCEL, TIMEOUT, answer, watchPasskeyWindow } from './passkeys.js';
import { loginView } from './login.js';
import { unlockView } from './account-views.js';
import { loadEquiv, loadVaults } from './vault-sync.js';
import { openUnlockedView } from './navigation.js';
import { status } from './dom.js';
import { handleStorageChange } from './storage-events.js';
import { cachedView } from './view-session.js';
import { restoreView } from './restore-view.js';
import { vaultView } from './vault-list.js';

document.documentElement.lang = t('interfaceLanguage');

async function start() {
  if (window !== top || (mode && mode !== 'pk')) return window.close();
  const ticket = !mode && location.search && new URLSearchParams(location.search).get('totpScan');
  if (ticket) {
    const scan = await chrome.runtime.sendMessage({ bwliteTakeTotpScan: ticket }).catch(() => null);
    history.replaceState(null, '', popupUrl());
    popup.totpScan = scan || { error: 'codesQrFailed' };
    // A locked vault may need a moment to unlock. Expire an unused setup key.
    setTimeout(() => { if (popup.totpScan) popup.totpScan = { error: 'codesQrFailed' }; }, 120000);
  }
  if (toolbar) {
    void chrome.runtime.sendMessage({ bwliteReviewOpened: true }).catch(() => {});
  }
  let s;
  [popup.settings, s] = await Promise.all([
    local.get(['accounts', 'activeAccountId', 'used', 'deviceId', 'neverLock', 'autoFill', 'autoFillMatch', 'enablePasskeys', 'generatorPreferences',
      'showCodeIcons', 'server', 'email', 'kdf', 'protectedKey', 'tokens', 'persistKey']),
    mode === 'pk' ? session.get(`pk:${modeKey}`) : {}, !mode && !detached && watchActiveTab()]);
  await clearLegacyLists(session, normalizedAccounts(popup.settings.accounts).map(a => a.id), local);
  if (mode === 'pk') {
    if (!(popup.passkeyRequest = s[`pk:${modeKey}`])) return window.close();
    if (!['create', 'get'].includes(popup.passkeyRequest.kind) || typeof popup.passkeyRequest.id !== 'string' || !Number.isInteger(popup.passkeyRequest.tabId)
      || typeof popup.passkeyRequest.origin !== 'string' || !popup.passkeyRequest.options || typeof popup.passkeyRequest.options !== 'object') {
      session.remove(`pk:${modeKey}`);
      return window.close();
    }
    setTab({ id: popup.passkeyRequest.tabId, url: popup.passkeyRequest.origin });
    void watchPasskeyWindow();
    addEventListener('pagehide', () => answer(CANCEL)); // closing the window cancels
    popup.passkeyTimeout = setTimeout(() => answer(TIMEOUT), Math.max(0, popup.passkeyRequest.expires - Date.now())); // a missing expires times out at once
  }
  if (!popup.settings.accounts && popup.settings.protectedKey) await migrate();
  const rawAccounts = popup.settings.accounts;
  popup.accounts = normalizedAccounts(rawAccounts);
  // Persisted keys are restored under the same state lock as lock/removal.
  // Re-read each account before publishing a key so a suspended decrypt cannot
  // resurrect an account that another popup just removed.
  await withStateLock(async () => {
    const latest = normalizedAccounts(await readAccountsWithoutLegacyTrust(local));
    adoptAccounts(latest);
    const currentSession = await session.get(popup.accounts.map(a => `${a.id}:key`));
    for (const a of popup.accounts) {
      const sessionKey = keyBytes(currentSession[`${a.id}:key`]);
      const key = sessionKey || keyBytes(a.persistKey);
      if (!key) continue;
      popup.keys[a.id] = key;
      if (!sessionKey) await session.set({ [`${a.id}:key`]: bw.b64(key) });
    }
    if (!Array.isArray(rawAccounts) || popup.accounts.length !== rawAccounts.length) {
      const clean = normalizedAccounts(popup.accounts);
      await local.set({ accounts: clean });
      adoptAccounts(clean);
    }
  });
  const handoff = !mode && location.search && new URLSearchParams(location.search).get('login');
  if (handoff) {
    const draft = await receiveLoginDraft(handoff);
    history.replaceState(null, '', popupUrl());
    return loginView(draft);
  }
  if (popup.fileSendRequest) history.replaceState(null, '', popupUrl());
  if (!popup.accounts.length) return loginView();
  if (!unlocked().length) return unlockView();
  const problems = await loadVaults();
  await loadEquiv();
  if (toolbar || detached) {
    try { await restoreView(await cachedView()); }
    catch (error) { await vaultView(); status(errorText(error)); }
  } else await openUnlockedView();
  if (problems) status(problems);
}

chrome.storage.onChanged.addListener(handleStorageChange);

document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 's') {
    const editor = document.getElementById('edit-login'), sync = document.getElementById('sync');
    if (!editor && !sync) return;
    e.preventDefault();
    if (editor) editor.requestSubmit();
    else sync.click();
  }
});


export { start };
