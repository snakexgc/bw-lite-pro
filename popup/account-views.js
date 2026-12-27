import { acct, adoptAccounts, dropAccountKey, locked, normalizedAccounts, setKey, unlocked, update } from './accounts.js';
import { brand, field, h, run, status, title } from './dom.js';
import { errorText, t } from '../i18n/messages.js';
import * as bw from '../platform/bitwarden.js';
import { activeVault, loadVaults, merge } from './vault-sync.js';
import { openUnlockedView, showView } from './navigation.js';
import { vaultView } from './vault-list.js';
import { local, mode, popup, session, signingOut } from './state.js';
import { settingsView, showSettingsPage, vaultSettingsView } from './settings.js';
import { loginView } from './login.js';
import { CANCEL, answer } from './passkeys.js';
import { removeVaultAccount, withStateLock } from '../auth/account-state.js';

// One password box for every locked vault: each vault it opens unlocks, the rest stay locked.
function unlockView() {
  const todo = locked();
  const pw = h('input', { type: 'password', required: true });
  const btn = h('button', { className: 'primary' }, t('unlock'));
  const err = h('p', { className: 'err' });
  const requiredChanges = h('div', { className: 'review-fields' });
  const skip = h('button', { type: 'button', hidden: !unlocked().length, onclick: openUnlockedView }, t('skip'));
  const form = h('form', { id: 'unlock-form',
    onsubmit: (e) => {
      e.preventDefault();
      run(btn, err, async () => {
        const password = pw.value;
        requiredChanges.replaceChildren();
        const candidates = locked();
        const opened = await Promise.all(candidates.map(a => {
          const wrapper = a.protectedKey;
          return bw.unlock(password, a.email, a.kdf, wrapper).then(k => setKey(a, k, undefined, wrapper, undefined, password)).then(() => true, e => e);
        }));
        const needsChange = opened.some(result => result?.messageId === 'passwordResetRequired');
        candidates.forEach((a, index) => {
          if (opened[index]?.messageId === 'passwordResetRequired') {
            const href = bw.vaultServerUrl(a.server).href;
            requiredChanges.append(h('a', { href, target: '_blank', rel: 'noreferrer' }, t('openWebVault') + ' · ' + a.label));
          }
        });
        if (needsChange) pw.value = '';
        if (!opened.includes(true)) throw new Error([...new Set(opened.map((e) => errorText(e)))].join('\n'));
        pw.value = '';
        const active = activeVault();
        if (active && active.id !== popup.settings.activeAccountId) {
          await local.set({ activeAccountId: active.id });
          popup.settings.activeAccountId = active.id;
        }
        const problems = await loadVaults();
        if (needsChange) {
          skip.hidden = false;
          throw new Error([t('passwordResetRequired'), problems].filter(Boolean).join('\n'));
        }
        await openUnlockedView();
        if (problems) status(problems);
      });
    },
  },
    field(todo.length > 1 ? t('masterPasswordAll') : t('masterPassword'), pw),
    h('p', { className: 'muted' }, t('lockedVaults', new Intl.ListFormat(document.documentElement.lang).format(todo.map(a => a.label)))),
    h('div', { className: 'inline' }, btn,
      h('button', { type: 'button', onclick: () => logoutView(locked(), unlockView) }, t('logOut')),
      skip), err, requiredChanges);
  showView(title(brand()), form, h('button', { className: 'link', onclick: mode ? accountsView : () => settingsView() }, t(mode ? 'vaults' : 'navSettings')));
  pw.focus();
}

function vaultAccountRow(a, showServer, err) {
  const alias = a.label !== a.email && a.label;
  const lockedLabel = !popup.keys[a.id] && t('locked');
  const details = [showServer ? a.server : alias, lockedLabel].filter(Boolean).join(' · ');
  const title = [a.email, a.server, alias, lockedLabel].filter(Boolean).join(' · ');
  const at = a.email.lastIndexOf('@') + 1;
  const remove = h('button', {
    type: 'button', className: 'quiet', title: t('removeVaultHint'),
    onclick: () => {
      if (remove.textContent === t('confirmAction')) return run(remove, err, () => removeAccount(a, () => {
        if (popup.accounts.length) accountsView();
        else showAccountState();
      }));
      remove.textContent = t('confirmAction');
    },
  }, t('remove'));
  const forget = a.rememberedTwoFactorToken && h('button', {
    type: 'button', className: 'quiet', title: t('forgetTwoFactor'),
    onclick: () => {
      const focused = document.activeElement === forget;
      return run(forget, err, async () => {
        await update(a, { rememberedTwoFactorToken: null });
        if (!forget.isConnected) return;
        forget.remove();
        if (focused && document.activeElement === document.body) remove.focus();
      });
    },
  }, t('forgetDeviceButton'));
  return h('div', { className: 'row vault-account' },
    h('div', { className: 'info', title },
      h('span', { className: 'login-username' }, a.email.slice(0, at), h('wbr'), a.email.slice(at)),
      details && h('span', { className: 'account-details' }, details)),
    h('div', { className: 'actions' }, forget, remove));
}

function accountsView() {
  const err = h('p', { className: 'err', role: 'alert' });
  const byServer = new Map();
  for (const a of popup.accounts) {
    const domain = new URL(a.server).hostname;
    if (!byServer.has(domain)) byServer.set(domain, []);
    byServer.get(domain).push(a);
  }
  const cards = [...byServer].map(([domain, group]) => h('section', { className: 'login-card vault-server-card', ariaLabel: domain },
    h('h2', { className: 'login-name' }, domain), group.map(a => vaultAccountRow(a,
      group.some(other => other !== a && other.email.toLowerCase() === a.email.toLowerCase()), err))));
  const content = [
    h('div', { className: 'list' }, cards),
    h('div', { className: 'inline' },
      h('button', { className: 'primary', onclick: loginView }, t('addVault')),
      mode && h('button', { onclick: () => (unlocked().length ? vaultView() : unlockView()) }, t('done'))), err,
  ];
  if (mode) showView(title(t('vaults')), ...content);
  else showSettingsPage('manageVaults', () => vaultSettingsView('manage-vaults'), ...content);
}

function logoutView(candidates, back) {
  if (!candidates.length) return showAccountState();
  const identity = a => [a.email, a.server].join(' · ');
  const select = candidates.length > 1 && h('select', { id: 'logout-account', required: true },
    h('option', { value: '', disabled: true }, t('transferSelectAccount')),
    candidates.map(a => h('option', { value: a.id }, identity(a))));
  const selection = h('span', { className: 'logout-selection', ariaHidden: 'true' });
  if (select) {
    select.value = '';
    select.addEventListener('input', () => { selection.textContent = select.selectedOptions[0].textContent; });
  }
  const submit = h('button', { className: 'primary', type: 'submit' }, t('logOut'));
  const err = h('p', { className: 'err', role: 'alert' });
  const form = h('form', { className: 'logout-form', onsubmit: e => {
    e.preventDefault();
    if (submit.disabled) return;
    return run(submit, err, async () => {
      const account = acct(select ? select.value : candidates[0].id);
      if (!account) return showAccountState();
      if (select) select.disabled = true;
      try { await removeAccount(account); }
      finally { if (select) select.disabled = false; }
    });
  } }, select ? h('div', { className: 'transfer-input' }, h('label', { htmlFor: select.id }, t('transferSelectAccount')),
    h('div', { className: 'logout-choice' }, select, selection))
    : h('p', { className: 'logout-account' }, identity(candidates[0])),
  h('p', { className: 'settings-description' }, t('logOutHint')),
  h('div', { className: 'inline' }, submit), err);
  showSettingsPage('logOut', back, form);
}

function showAccountState() {
  if (popup.passkeyRequest) return answer(CANCEL);
  if (!popup.accounts.length) return loginView();
  return unlocked().length ? vaultView() : unlockView();
}

async function removeAccount(a, done = showAccountState) {
  const before = popup.viewVersion;
  signingOut.add(a.id);
  try {
    adoptAccounts(await removeVaultAccount(local, session, a.id));
    dropAccountKey(a.id);
    popup.generatorState = undefined;
  } finally { signingOut.delete(a.id); }
  merge();
  if (popup.viewVersion === before) await done();
}

async function lockAll() {
  popup.generatorState = undefined;
  await withStateLock(async () => {
    const stored = await local.get('accounts');
    const latest = normalizedAccounts(stored.accounts);
    // A single global lock avoids deadlocks between two windows locking the
    // same accounts in different orders.
    adoptAccounts(latest);
    for (const id of Object.keys(popup.keys)) dropAccountKey(id);
    popup.vault = [];
    const next = latest.map((a) => { const copy = { ...a }; delete copy.persistKey; return copy; });
    await local.set({ accounts: next }); // first, so background cannot reopen a persisted key in between
    adoptAccounts(next);
    await session.clear();
  });
  showAccountState();
}

export { accountsView, lockAll, logoutView, showAccountState, unlockView };
