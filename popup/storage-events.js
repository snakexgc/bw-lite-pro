import { errorText, t } from '../i18n/messages.js';
import * as bw from '../platform/bitwarden.js';
import { activeLogin } from '../vault/login-details.js';
import { app, mode, modeKey, popup, replacingSessionKeys, signingOut } from './state.js';
import { accountTask, acct, adoptAccounts, dropAccountKey, normalizedAccounts } from './accounts.js';
import { answer, CANCEL } from './passkeys.js';
import { showAccountState } from './account-views.js';
import { latestList, merge } from './vault-sync.js';
import { clearListWork } from './navigation.js';
import { status } from './dom.js';
import { settingEnabled, updateAutoFillMatchSetting } from './settings.js';
import { catalogStorageChanged, vaultView } from './vault-list.js';
import { generatorView } from './generator.js';
import { refreshCodes } from './codes.js';
import { openPendingSave, refreshPendingBar } from './pending-saves.js';

// A lock/removal in another popup revokes this window's in-memory keys and any hand-off UI.
function accountAccessChanged(ids) {
  popup.saveOffer = null;
  ++popup.reviewRead;
  popup.generatorState = undefined;
  for (const id of ids) dropAccountKey(id);
  merge();
  // The logout form updates its own view after account cleanup completes.
  if (popup.settings && ids.some(id => !signingOut.has(id)) && !document.getElementById('login-form')) showAccountState();
}

export function handleStorageChange(changes, area) {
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
    for (const key of ['autoFill', 'neverLock', 'enablePasskeys', 'showCodeIcons']) {
      if (!changes[key]) continue;
      popup.settings[key] = changes[key].newValue;
      const input = document.getElementById(`setting-${key}`);
      if (input && !input.disabled) input.checked = settingEnabled(key);
    }
    if (changes.showCodeIcons && app.dataset.mainTab === 'codes') refreshCodes();
    if (changes.autoFillMatch) {
      popup.settings.autoFillMatch = changes.autoFillMatch.newValue;
      const select = document.getElementById('setting-autoFillMatch');
      if (select && !select.disabled) updateAutoFillMatchSetting(select, document.getElementById(`${select.id}-hint`));
      if (app.dataset.mainTab === 'vault') vaultView();
    }
  }
  // Keep summaries current even when another tab (e.g. Generator) is open.
  if (area === 'local' && (popup.saveOffer || app.dataset.mainTab)) {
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
        else if (app.dataset.mainTab === 'codes') refreshCodes();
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
}
