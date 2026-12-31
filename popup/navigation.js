import { app, popup } from './state.js';
import { brand, h } from './dom.js';
import { t } from '../i18n/messages.js';
import { lockAll } from './account-views.js';
import { vaultView } from './vault-list.js';
import { codesView } from './codes.js';
import { clearCodeIcons } from './code-icon.js';
import { clearTotps } from './totp.js';
import { generatorView } from './generator.js';
import { sendView } from './send.js';
import { settingsView } from './settings.js';
import * as bw from '../platform/bitwarden.js';
import { locked, unlocked } from './accounts.js';
import { activeVault, merge, syncAccount } from './vault-sync.js';
import { answer, passkeyView } from './passkeys.js';
import { loadItem } from './vault-actions.js';
import { cacheEditor, cacheView, openInWindowButton } from './view-session.js';

function clearListWork() {
  clearTimeout(popup.renderTimer);
  popup.cancelSearch?.();
  popup.cancelSearch = undefined;
  clearCodeIcons();
  clearTotps();
}

function renderView(nodes, mainTab) {
  popup.editingItem = undefined;
  popup.viewVersion++;
  clearListWork();
  if (mainTab) app.dataset.mainTab = mainTab;
  else delete app.dataset.mainTab;
  app.replaceChildren(...nodes);
}

function showView(...nodes) {
  showRememberedView(null, ...nodes);
}

function showRememberedView(route, ...nodes) {
  renderView(nodes);
  cacheView(route && (() => route), route?.id);
}

function showEditorView(form, read, restored) {
  renderView([form]);
  if (restored?.scroll) form.querySelector('.main-scroll').scrollTop = restored.scroll;
  cacheEditor(form, read, restored?.id);
}

function showMainTab(active, actions, route, ...nodes) {
  const selected = active === 'settings-page' ? 'settings' : active;
  const bar = h('div', { className: 'bar' }, brand(), h('nav', {}, ...actions, openInWindowButton(h),
    h('button', { type: 'button', className: 'quiet', title: t('lockAllVaults'), onclick: lockAll }, t('lockButton'))));
  const button = (id, label, open) => h('button', {
    type: 'button', className: 'nav-' + id, ariaCurrent: selected === id ? 'page' : null,
    onclick: () => {
      if (active !== id) open();
    },
  }, label);
  const nav = h('nav', { className: 'main-nav', ariaLabel: t('navMain') },
    button('vault', t('navVault'), vaultView), button('codes', t('navCodes'), codesView),
    button('generator', t('navGenerator'), generatorView),
    button('send', t('navSend'), sendView), button('settings', t('navSettings'), settingsView));
  renderView([bar, ...nodes, nav], selected);
  if (route !== undefined) return cacheView(route);
}

async function openUnlockedView() {
  if (popup.totpScan) {
    const draft = popup.totpScan;
    popup.totpScan = undefined;
    const before = popup.viewVersion;
    const { addTotpView } = await import('./add-totp.js');
    if (before === popup.viewVersion && unlocked().length) addTotpView(draft);
    return;
  }
  const id = popup.fileSendRequest;
  popup.fileSendRequest = null;
  if (id && popup.keys[id]) return sendView(id, 'file');
  if (popup.passkeyRequest?.checkVaults) {
    const request = popup.passkeyRequest;
    const active = request.selection?.account ?? activeVault()?.id;
    const matches = i => i.a === active && i.passkeys?.some(p =>
      (!request.selection || (i.id === request.selection.cipher && p.credentialId === request.selection.credential)) &&
      bw.passkeyMatches(p, request.rpId, request.options));
    const matching = request.kind === 'get' ? popup.vault.filter(matches) : [];
    const missing = request.kind === 'get' && !matching.length;
    const stale = a => request.kind === 'create' && Date.now() - (a.lastSync || 0) > 30 * 60e3;
    const done = request.checkedAccounts ??= new Set();
    // The picker may offer both zero and non-zero counters. Inspect only the
    // counter flag of matching ciphers before selection, without caching keys.
    const counted = new Set();
    for (const item of matching) {
      if (done.has(item.a) || counted.has(item.a)) continue;
      const check = await loadItem(item, 'passkey-counter').catch(() => null);
      if (popup.passkeyRequest !== request) return;
      if (check?.hasCounter) counted.add(item.a);
    }
    const candidates = unlocked().filter(a => a.id === active && !done.has(a.id) && (missing || stale(a) || counted.has(a.id)));
    if (candidates.length) {
      const reportRevisionError = missing && !request.selection;
      const results = await Promise.allSettled(candidates.map(a => syncAccount(a, { force: false, reportRevisionError })));
      if (popup.passkeyRequest !== request) return;
      if (reportRevisionError) request.syncFailed = results.some(r => r.status === 'rejected');
      candidates.forEach(a => done.add(a.id));
      merge();
    }
    // Conditional autofill already has a browser request in progress. A regular
    // sign-in waits for the user to choose a device even when no passkey matches.
    if (request.selection && missing && !locked().length &&
      !popup.vault.some(i => i.passkeys?.some(p => bw.passkeyMatches(p, request.rpId, request.options)))) return answer({ fallback: true });
  }
  return popup.passkeyRequest ? passkeyView() : vaultView();
}

export { clearListWork, openUnlockedView, showEditorView, showMainTab, showRememberedView, showView };
