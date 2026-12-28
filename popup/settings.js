import { currentTheme, h, run, setTheme } from './dom.js';
import { t } from '../i18n/messages.js';
import { local, mode, popup, session } from './state.js';
import { accountTask, acct, adoptAccounts, keyIsCurrent, normalizedAccounts, sess, unlocked } from './accounts.js';
import { showMainTab, showView } from './navigation.js';
import * as bw from '../platform/bitwarden.js';
import { withStateLock } from '../auth/account-state.js';
import { accountsView, logoutView, unlockView } from './account-views.js';
import { defaultPasswordManagerSetting } from './browser-autofill-settings.js';
import { vaultSyncButton } from './vault-list.js';
import { merge, syncAccount } from './vault-sync.js';
import { transferSnapshot } from '../transfer/snapshot.js';

function showSettingsPage(page, back, ...nodes) {
  const heading = h('h1', { className: 'settings-title', tabIndex: -1 }, t(page));
  const header = h('header', { className: 'settings-heading' }, heading,
    back && h('button', { type: 'button', className: 'link', onclick: back }, t('genBack')));
  const panel = h('div', { className: 'main-scroll settings-panel' }, header, ...nodes);
  if (!mode && unlocked().length) {
    showMainTab(back ? 'settings-page' : 'settings', [], () => ({ screen: 'settings', page }), panel);
  } else {
    showView(panel);
  }
  heading.focus();
}

const settingEnabled = key => key === 'neverLock' ? !!popup.settings.neverLock : popup.settings[key] !== false;

function settingToggle(key, label, err, save, hint) {
  const id = `setting-${key}`;
  const input = h('input', { id, type: 'checkbox', checked: settingEnabled(key), onchange: () => {
    const enabled = input.checked;
    const focused = document.activeElement === input;
    return run(input, err, async () => {
      await save(enabled);
      popup.settings[key] = enabled;
    }).finally(() => {
      input.checked = settingEnabled(key);
      if (focused && input.isConnected && document.activeElement === document.body) input.focus();
    });
  } });
  if (hint) input.setAttribute('aria-describedby', `${id}-hint`);
  return [h('label', { className: 'check settings-check' }, input, label),
    hint && h('p', { className: 'settings-hint', id: `${id}-hint` }, hint)];
}

const autoFillMatchOptions = {
  domain: ['matchDomain', 'autoFillMatchDomainHint'],
  hostname: ['autoFillMatchHostname', 'autoFillMatchHostnameHint'],
  host: ['matchHost', 'autoFillMatchHostHint'],
  hostPath: ['autoFillMatchHostPath', 'autoFillMatchHostPathHint'],
};

function updateAutoFillMatchSetting(select, hint) {
  const mode = bw.normalizeAutoFillMatch(popup.settings.autoFillMatch);
  select.value = mode;
  hint.textContent = t(autoFillMatchOptions[mode][1]);
}

function autoFillMatchSetting(err) {
  const id = 'setting-autoFillMatch';
  const hint = h('p', { id: `${id}-hint`, className: 'settings-hint' });
  const select = h('select', { id, onchange: () => {
    const autoFillMatch = select.value;
    const focused = document.activeElement === select;
    return run(select, err, async () => {
      await local.set({ autoFillMatch });
      popup.settings.autoFillMatch = autoFillMatch;
    }).finally(() => {
      updateAutoFillMatchSetting(select, hint);
      if (focused && select.isConnected && document.activeElement === document.body) select.focus();
    });
  } }, Object.entries(autoFillMatchOptions).map(([mode, [label]]) => h('option', { value: mode }, t(label))));
  select.setAttribute('aria-describedby', hint.id);
  updateAutoFillMatchSetting(select, hint);
  return h('div', { className: 'settings-match' }, h('label', { htmlFor: id }, t('defaultUriMatchDetection')), select, hint);
}

function setNeverLock(enabled) {
  return withStateLock(async () => {
    const latest = normalizedAccounts((await local.get('accounts')).accounts);
    const open = enabled ? await session.get(latest.map(a => `${a.id}:key`)) : {};
    const next = latest.map(a => {
      const copy = { ...a }, key = open[`${a.id}:key`];
      if (key) copy.persistKey = key;
      else delete copy.persistKey;
      return copy;
    });
    await local.set({ neverLock: enabled, accounts: next });
    adoptAccounts(next);
  });
}

function settingsLink(id, label, open, { disabled } = {}) {
  return h('button', { id, className: 'settings-link', type: 'button', disabled, onclick: open }, label,
    h('span', { className: 'settings-next', ariaHidden: 'true' }));
}

function settingsMenu(label, ...links) {
  return h('nav', { className: 'settings-menu', ariaLabel: label }, links);
}

function settingsView(focusId) {
  const links = settingsMenu(t('navSettings'),
    settingsLink('account-security', t('settingsSecurity'), securitySettingsView),
    settingsLink('autofill-settings', t('settingsAutofill'), autofillSettingsView),
    settingsLink('vault-settings', t('settingsVaultOptions'), vaultSettingsView),
    settingsLink('appearance-settings', t('settingsAppearance'), appearanceSettingsView));
  showSettingsPage('navSettings', unlocked().length ? null : unlockView, links);
  if (typeof focusId === 'string') document.getElementById(focusId)?.focus();
}

function securitySettingsView() {
  const err = h('p', { className: 'err', role: 'alert' });
  showSettingsPage('settingsSecurity', () => settingsView('account-security'),
    ...settingToggle('neverLock', t('neverLock'), err, setNeverLock, t('neverLockHint')), err,
    settingsMenu(t('settingsSecurity'), settingsLink('logout-settings', t('logOut'), logoutSettingsView)));
}

function logoutSettingsView() {
  return logoutView(popup.accounts, () => {
    securitySettingsView();
    document.getElementById('logout-settings')?.focus();
  });
}

function autofillSettingsView() {
  const err = h('p', { className: 'err', role: 'alert' });
  showSettingsPage('settingsAutofill', () => settingsView('autofill-settings'),
    defaultPasswordManagerSetting(),
    ...settingToggle('autoFill', t('autoFillHttps'), err, autoFill => local.set({ autoFill })), autoFillMatchSetting(err),
    ...settingToggle('enablePasskeys', t('enableWebsitePasskeys'), err, enablePasskeys => local.set({ enablePasskeys })), err);
}

function appearanceSettingsView() {
  const err = h('p', { className: 'err', role: 'alert' });
  const theme = h('select', { id: 'setting-theme', onchange: () => setTheme(theme.value) },
    h('option', { value: 'dark' }, t('themeDark')), h('option', { value: 'light' }, t('themeLight')));
  theme.value = currentTheme();
  showSettingsPage('settingsAppearance', () => settingsView('appearance-settings'),
    h('div', { className: 'settings-theme' }, h('label', { htmlFor: theme.id }, t('settingsTheme')), theme),
    ...settingToggle('showCodeIcons', t('showCodeIcons'), err, showCodeIcons => local.set({ showCodeIcons }), t('showCodeIconsHint')), err);
}

function vaultSettingsView(focusId) {
  const available = unlocked().length > 0;
  const err = h('p', { className: 'err', role: 'alert' });
  const menu = settingsMenu(t('settingsVaultOptions'),
    settingsLink('manage-vaults', t('manageVaults'), accountsView),
    settingsLink('import-vault', t('transferImport'), () => vaultTransferView('import'), { disabled: !available }),
    settingsLink('export-vault', t('transferExport'), () => vaultTransferView('export'), { disabled: !available }));
  const sync = available && vaultSyncButton(err);
  showSettingsPage('settingsVaultOptions', () => settingsView('vault-settings'), menu, sync,
    !available && h('p', { className: 'settings-description' }, t('transferUnlockFirst')), err);
  if (typeof focusId === 'string') document.getElementById(focusId)?.focus();
}

async function vaultTransferView(action) {
  if (!unlocked().length) return;
  const body = h('div', {}, h('p', { className: 'settings-description', role: 'status' }, t('transferLoading')));
  showSettingsPage(action === 'import' ? 'transferImport' : 'transferExport', () => vaultSettingsView(`${action}-vault`), body);
  const before = popup.viewVersion;
  try {
    const { vaultTransferForm } = await import('../transfer/view.js');
    if (popup.viewVersion !== before || !unlocked().length) return;
    body.replaceChildren(vaultTransferForm(action, {
      h, available: unlocked(),
      accountContext: (id, current) => {
        const account = acct(id), key = popup.keys[id];
        if (!account || !key) throw new Error(t('transferUnlockFirst'));
        const { server, protectedKey } = account;
        const authorize = async () => current() && account.server === server && account.protectedKey === protectedKey &&
          await keyIsCurrent(id, key) && current();
        const sync = async () => { await syncAccount(account); merge(); };
        const snapshot = async needCiphers => {
          const result = await accountTask(account, () => transferSnapshot(local, id, needCiphers));
          if (!await authorize()) throw new Error(t('transferUnlockFirst'));
          if (!result) throw new Error(t('syncSnapshotRequired'));
          return result;
        };
        return { account, key, authorize, session: sess(account), sync, snapshot };
      },
    }));
  } catch {
    if (popup.viewVersion === before) body.replaceChildren(h('p', { className: 'err', role: 'alert' }, t('transferLoadFailed')));
  }
}

export { settingEnabled, settingsView, showSettingsPage, updateAutoFillMatchSetting, vaultSettingsView };

export function restoreSettings(page) {
  switch (page) {
    case 'settingsSecurity': return securitySettingsView();
    case 'settingsAutofill': return autofillSettingsView();
    case 'settingsAppearance': return appearanceSettingsView();
    case 'settingsVaultOptions': return vaultSettingsView();
    case 'logOut': return logoutSettingsView();
    case 'manageVaults': return accountsView();
    case 'transferImport': return vaultTransferView('import');
    case 'transferExport': return vaultTransferView('export');
    default: return settingsView();
  }
}
