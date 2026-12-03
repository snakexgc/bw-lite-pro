import { errorText, t } from '../i18n/messages.js';
import { app, local, mode, modeKey, popup, replacingSessionKeys, session, signingOut, visibleTotps } from './state.js';
import { clearLegacyLists } from '../vault-cache.js';
import { accountTask, acct, adoptAccounts, dropAccountKey, keyBytes, migrate, normalizedAccounts, unlocked } from './accounts.js';
import { CANCEL, TIMEOUT, answer } from './passkeys.js';
import { findFillSites } from '../autofill.js';
import { readAccountsWithoutLegacyTrust, withStateLock } from '../coord.js';
import * as bw from '../bw.js';
import { receiveLoginDraft } from '../login-verification.js';
import { loginView } from './login.js';
import { showAccountState, unlockView } from './account-views.js';
import { latestList, loadEquiv, loadVaults, merge, refreshStale } from './vault-sync.js';
import { clearListWork, openUnlockedView, showView } from './navigation.js';
import { h, status } from './dom.js';
import { settingEnabled, updateAutoFillMatchSetting } from './settings.js';
import { catalogStorageChanged, vaultView } from './vault-list.js';
import { activeLogin } from '../vault-login-details.js';
import { generatorView } from './generator.js';
import { openPendingSave, refreshPendingBar } from './pending-saves.js';

document.documentElement.lang = t('interfaceLanguage');

async function start() {
  if (window !== top || (mode && mode !== 'pk')) return window.close();
  if (!mode && !location.search && chrome.extension?.getViews?.({ type: 'popup' })?.includes(window)) {
    void chrome.runtime.sendMessage({ bwliteReviewOpened: true }).catch(() => {});
  }
  let s;
  [popup.settings, s, [popup.tab]] = await Promise.all([
    local.get(['accounts', 'used', 'deviceId', 'neverLock', 'autoFill', 'autoFillMatch', 'enablePasskeys', 'generatorPreferences',
      'server', 'email', 'kdf', 'protectedKey', 'tokens', 'persistKey']),
    mode === 'pk' ? session.get(`pk:${modeKey}`) : {}, chrome.tabs.query({ active: true, currentWindow: true })]);
  await clearLegacyLists(session, normalizedAccounts(popup.settings.accounts).map(a => a.id), local);
  if (mode === 'pk') {
    if (!(popup.passkeyRequest = s[`pk:${modeKey}`])) return window.close();
    if (!['create', 'get'].includes(popup.passkeyRequest.kind) || typeof popup.passkeyRequest.id !== 'string' || !Number.isInteger(popup.passkeyRequest.tabId)
      || typeof popup.passkeyRequest.origin !== 'string' || !popup.passkeyRequest.options || typeof popup.passkeyRequest.options !== 'object') {
      session.remove(`pk:${modeKey}`);
      return window.close();
    }
    popup.tab = { id: popup.passkeyRequest.tabId, url: popup.passkeyRequest.origin };
    addEventListener('pagehide', () => answer(CANCEL)); // closing the window cancels
    popup.passkeyTimeout = setTimeout(() => answer(TIMEOUT), Math.max(0, popup.passkeyRequest.expires - Date.now())); // a missing expires times out at once
  }
  popup.pageUrl = /^https?:\/\//i.test(popup.tab?.url) ? popup.tab.url : null;
  popup.host = popup.pageUrl && new URL(popup.pageUrl).hostname;
  if (!mode && popup.pageUrl) popup.tabSites = await findFillSites(popup.tab);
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
    history.replaceState(null, '', chrome.runtime.getURL('popup.html'));
    return loginView(draft);
  }
  if (popup.fileSendRequest) history.replaceState(null, '', chrome.runtime.getURL('popup.html'));
  if (!popup.accounts.length) return loginView();
  if (!unlocked().length) return unlockView();
  const problems = await loadVaults();
  await loadEquiv();
  await openUnlockedView();
  if (problems) status(problems);
  if (!mode) refreshStale();
}

setInterval(() => visibleTotps.forEach(button => button._tick()), 1000);

// A lock/removal in another popup revokes this window's in-memory keys and any hand-off UI.
function accountAccessChanged(ids) {
  popup.saveOffer = null;
  ++popup.reviewRead;
  popup.generatorState = undefined;
  for (const id of ids) dropAccountKey(id);
  merge();
  if (popup.settings && !document.getElementById('login-form')) showAccountState();
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && popup.settings) catalogStorageChanged(changes);
  if (area === 'local' && changes.accounts && popup.settings) {
    const next = normalizedAccounts(changes.accounts.newValue);
    const retained = new Set(next.map(a => a.id));
    const removed = normalizedAccounts(changes.accounts.oldValue)
      .filter(a => !retained.has(a.id) && !signingOut.has(a.id) && (acct(a.id) || popup.keys[a.id]));
    if (removed.length) {
      adoptAccounts(next);
      return accountAccessChanged(removed.map(a => a.id));
    }
    const previous = normalizedAccounts(changes.accounts.oldValue);
    const sharingChanges = next.filter(a => JSON.stringify(a.sendPolicy) !== JSON.stringify(previous.find(p => p.id === a.id)?.sendPolicy));
    for (const changed of sharingChanges) {
      const open = acct(changed.id);
      if (open) open.sendPolicy = changed.sendPolicy;
    }
    if (sharingChanges.some(a => popup.editingItem?.a === a.id && popup.editingItem.group === 'share') ||
        (sharingChanges.length && document.getElementById('search') && !Object.keys(changes).some(k => k.endsWith(':index8')))) vaultView();
  }
  if (area === 'local' && popup.settings) {
    for (const key of ['autoFill', 'neverLock', 'enablePasskeys']) {
      if (!changes[key]) continue;
      popup.settings[key] = changes[key].newValue;
      const input = document.getElementById(`setting-${key}`);
      if (input && !input.disabled) input.checked = settingEnabled(key);
    }
    if (changes.autoFillMatch) {
      popup.settings.autoFillMatch = changes.autoFillMatch.newValue;
      const select = document.getElementById('setting-autoFillMatch');
      if (select && !select.disabled) updateAutoFillMatchSetting(select, document.getElementById(`${select.id}-hint`));
    }
  }
  if (area === 'local' && (popup.saveOffer || document.getElementById('search'))) {
    const changed = Object.keys(changes).filter(slot => slot.endsWith(':index8'))
      .map(slot => acct(slot.slice(0, -7))).filter(a => a && popup.keys[a.id]);
    if (changed.length) {
      // Hide current codes as soon as another window commits a new generation.
      clearListWork();
      void Promise.allSettled(changed.map(a => accountTask(a, async () => {
        popup.lists[a.id] = await latestList(a) ?? [];
      }))).then(() => {
        merge();
        if (document.getElementById('search')) vaultView();
      });
    }
  }
  if (area === 'local' && popup.editingItem) {
    const change = changes[`${popup.editingItem.a}:c:${popup.editingItem.id}`];
    if (change && JSON.stringify(change.newValue) !== JSON.stringify(popup.editingItem.raw)) {
      const pending = popup.editingItem.pendingManualSave, raw = change.newValue;
      if (pending) pending.changed = true;
      // The worker's own write also fires onChanged. Keep the form in place
      // until its reply, except when access to the displayed secrets changes.
      if (!pending || !activeLogin(raw) ||
          (raw.viewPassword === false) !== (popup.editingItem.raw.viewPassword === false) ||
          (raw.edit === false) !== (popup.editingItem.raw.edit === false) ||
          (raw.reprompt === 1) !== (popup.editingItem.raw.reprompt === 1)) {
        vaultView();
        if (!pending) status(t('loginChanged'));
      }
    }
  }
  if (area === 'local' && changes.accounts && popup.generatorState && app.dataset.mainTab === 'generator') {
    const { oldValue, newValue } = changes.accounts;
    const policies = rows => rows?.find(a => a.id === popup.generatorState.accountId)?.generatorPolicies;
    if (JSON.stringify(policies(oldValue)) !== JSON.stringify(policies(newValue))) {
      popup.generatorState = undefined;
      void generatorView();
    }
  }
  if (area !== 'session') return;
  const has = (key) => Object.prototype.hasOwnProperty.call(changes, key);
  if (mode === 'pk' && has(`pk:${modeKey}`) && changes[`pk:${modeKey}`].newValue === undefined) return answer(CANCEL);
  const removed = [];
  for (const [slot, { oldValue, newValue }] of Object.entries(changes)) {
    if (!slot.endsWith(':key') || oldValue === newValue) continue;
    if (newValue === undefined && replacingSessionKeys.has(slot) && replacingSessionKeys.get(slot) === oldValue) {
      replacingSessionKeys.delete(slot);
      continue;
    }
    const id = slot.slice(0, -4);
    if (popup.keys[id] && newValue !== bw.b64(popup.keys[id])) removed.push(id);
  }
  if (!removed.length) {
    const change = popup.saveOffer && changes[`save:${popup.saveOffer.key}`];
    if (popup.saveOffer && ((has('saveQueue') && !changes.saveQueue.newValue?.includes(popup.saveOffer.key)) || (change && !change.newValue))) {
      return vaultView();
    } else if (change && !popup.saveOffer.submitting && (!!change.oldValue?.commit !== !!change.newValue?.commit ||
      !!change.oldValue?.commit?.raw !== !!change.newValue?.commit?.raw)) {
      return openPendingSave(popup.saveOffer.key).catch(e => status(errorText(e)));
    }
    if (has('saveQueue') || Object.keys(changes).some(k => k.startsWith('save:'))) return refreshPendingBar();
    return;
  }
  accountAccessChanged(removed);
});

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
