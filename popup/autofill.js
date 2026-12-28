import { popup } from './state.js';
import { readCodes, watchTotp } from './totp.js';
import { h, status, title } from './dom.js';
import { errorText, t } from '../i18n/messages.js';
import { repromptView } from './vault-editor.js';
import { itemIsCurrent, loadItem } from './vault-actions.js';
import * as bw from '../platform/bitwarden.js';
import { accountTask, acct, markUsed } from './accounts.js';
import { fillManualSelection, prepareManualFill } from '../autofill/inject.js';
import { loginSites } from './vault-rows.js';
import { vaultView } from './vault-list.js';
import { latestList } from './vault-sync.js';
import { showView } from './navigation.js';

async function fill(item, write, failureMessage = 'noLoginForm', verified = false) {
  const key = popup.keys[item.a];
  if (!key) return status(t('vaultLockedForFill'));
  if (item.reprompt && !verified) return repromptView(item, () => fill(item, write, failureMessage, true));
  const before = popup.viewVersion;
  const guard = async () => before === popup.viewVersion && await itemIsCurrent(item, key) && before === popup.viewVersion;
  try {
    const selected = await loadItem(item, 'fill');
    const code = selected.totp ? (await bw.totp(selected.totp).catch(() => null))?.code : null;
    const kind = await write(selected, code, guard);
    if (!kind) return status(t(failureMessage));
    if (!await guard()) return status(t('vaultLockedDuringFill'));
    await markUsed(item);
    if (code && kind !== 'register' && kind !== 'marked' && await guard()) await navigator.clipboard.writeText(code);
    window.close();
  } catch (error) { status(errorText(error)); }
}

function totpButton(item) {
  let copied;
  const copyCode = async () => {
    await navigator.clipboard.writeText((await readCodes(item)).code);
    if (!button.isConnected) return status(t('copied'));
    button.textContent = t('copied');
    clearTimeout(copied);
    copied = setTimeout(() => {
      copied = undefined;
      button._tick();
    }, 1000);
  };
  const button = h('button', { className: 'quiet totp', title: t('copyTotp'), onclick: () =>
    item.reprompt ? repromptView(item, copyCode) : copyCode().catch(e => status(errorText(e))) }, t('totpLabel'));
  if (!item.reprompt) watchTotp(button, item, false, (value, remaining, state) => {
    if (!value) {
      if (copied && state === 'refresh') return;
      clearTimeout(copied);
      copied = undefined;
      button.textContent = t(state === 'error' ? 'badTotp' : 'totpLabel');
    } else if (!copied) button.textContent = t('totpRemaining', value.code, remaining);
  });
  return button;
}

async function reviewManualFill(item, tab, site, button) {
  button.disabled = true;
  let selection;
  try {
    selection = await prepareManualFill(tab, site, item);
  } finally {
    button.disabled = false;
  }
  if (!button.isConnected) return;
  if (!selection) {
    status(t('noLoginForm'));
    document.getElementById('status')?.scrollIntoView({ block: 'nearest' });
    return;
  }
  const cancel = h('button', { type: 'button', onclick: vaultView }, t('cancel'));
  const write = async (selected, code, guard) => {
    const account = acct(item.a);
    const list = account && await accountTask(account, latestList);
    const current = list?.find(i => i.id === item.id);
    if (!current) throw new Error(t('loginUnavailable'));
    if (current.rev !== item.rev || current.viewPassword === false || !!current.reprompt !== !!item.reprompt
      || (!current.rev && JSON.stringify(current) !== JSON.stringify(item))) throw new Error(t('loginChanged'));
    return fillManualSelection(selection, selected, code, guard);
  };
  const once = h('button', { type: 'button', className: 'primary', onclick: () => {
    vaultView();
    return fill(item, write, 'manualFillChanged');
  } }, t('fillOnce'));
  const sites = loginSites(item);
  showView(title(t('reviewManualFill')),
    h('dl', { className: 'fill-destination' },
      h('dt', {}, t('loginItem')), h('dd', {}, item.name || t('noName')),
      item.username && h('dd', {}, item.username),
      h('dt', {}, t('savedWebsites')), sites.length ? sites.map(([uri]) => h('dd', {}, uri)) : h('dd', {}, t('noSavedWebsite')),
      h('dt', {}, t('fillDestination')), h('dd', {}, h('strong', {}, new URL(selection.href).origin))),
    h('div', { className: 'inline' }, once, cancel));
  cancel.focus();
}

export { fill, reviewManualFill, totpButton };
