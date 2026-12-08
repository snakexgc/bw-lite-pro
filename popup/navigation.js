import { app, popup, visibleTotps } from './state.js';
import { brand, h } from './dom.js';
import { t } from '../i18n/messages.js';
import { lockAll } from './account-views.js';
import { vaultView } from './vault-list.js';
import { generatorView } from './generator.js';
import { sendView } from './send.js';
import { settingsView } from './settings.js';
import * as bw from '../platform/bitwarden.js';
import { locked, unlocked } from './accounts.js';
import { merge, syncAccount } from './vault-sync.js';
import { answer, passkeyView } from './passkeys.js';
import { cacheEditor, cacheView, openInWindowButton } from './view-session.js';

function clearListWork() {
  clearTimeout(popup.renderTimer);
  popup.cancelSearch?.();
  popup.cancelSearch = undefined;
  popup.totpObserver?.disconnect();
  for (const button of visibleTotps) button._hide();
  visibleTotps.clear();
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
    button('vault', t('navVault'), vaultView), button('generator', t('navGenerator'), generatorView),
    button('send', t('navSend'), sendView), button('settings', t('navSettings'), settingsView));
  renderView([bar, ...nodes, nav], selected);
  if (route !== undefined) return cacheView(route);
}

async function openUnlockedView() {
  const id = popup.fileSendRequest;
  popup.fileSendRequest = null;
  if (id && popup.keys[id]) return sendView(id, 'file');
  if (popup.passkeyRequest?.checkVaults) {
    const request = popup.passkeyRequest;
    const matches = () => popup.vault.some(i => i.passkeys?.some(p => bw.passkeyMatches(p, request.rpId, request.options)));
    const missing = request.kind === 'get' && !matches();
    const stale = a => request.kind === 'create' && Date.now() - (a.lastSync || 0) > 30 * 60e3;
    const done = request.checkedAccounts ??= new Set();
    const candidates = unlocked().filter(a => !done.has(a.id) && (missing || stale(a)));
    if (candidates.length) {
      const results = await Promise.allSettled(candidates.map(a => syncAccount(a)));
      if (popup.passkeyRequest !== request) return;
      candidates.forEach(a => done.add(a.id));
      merge();
      if (request.kind === 'create' && results.some(r => r.status === 'rejected')) return answer({ fallback: true });
    }
    if (missing && !locked().length && !matches()) return answer({ fallback: true });
  }
  return popup.passkeyRequest ? passkeyView() : vaultView();
}

export { clearListWork, openUnlockedView, showEditorView, showMainTab, showRememberedView, showView };
