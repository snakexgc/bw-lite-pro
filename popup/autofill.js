import { popup, visibleTotps } from './state.js';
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
    if (code && kind !== 'register' && await guard()) await navigator.clipboard.writeText(code);
    window.close();
  } catch (error) { status(errorText(error)); }
}

function totpButton(item) {
  // Retain a displayed code until its interval ends; the seed only lives during derivation.
  let displayCode, pending, retryAt = 0;
  const currentCode = async () => {
    const key = popup.keys[item.a];
    const { totp } = await loadItem(item, 'totp');
    const now = Date.now();
    const { code, remaining } = await bw.totp(totp, now);
    if (!await itemIsCurrent(item, key)) throw new Error(t('vaultLockedForFill'));
    return { code, expires: Math.floor(now / 1000) + remaining };
  };
  const copyCode = async () => {
    await navigator.clipboard.writeText((await currentCode()).code);
    if (!b.isConnected) return status(t('copied'));
    b.textContent = t('copied');
    setTimeout(() => {
      if (b.textContent !== t('copied')) return;
      b.textContent = t('totpLabel');
      if (visibleTotps.has(b)) b._tick();
    }, 1000);
  };
  const b = h('button', { className: 'quiet totp', title: t('copyTotp'), onclick: () =>
    item.reprompt ? repromptView(item, copyCode) : copyCode().catch(e => status(errorText(e))) }, t('totpLabel'));
  if (item.reprompt) return b;
  const copied = t('copied');
  b._tick = async () => {
    if (pending || b.textContent === copied || Date.now() < retryAt) return;
    if (!displayCode || displayCode.expires <= Math.floor(Date.now() / 1000)) {
      pending = true;
      try {
        const fresh = await currentCode();
        if (!visibleTotps.has(b) || !b.isConnected) return;
        displayCode = fresh;
      } catch {
        if (visibleTotps.has(b)) {
          b.textContent = t('badTotp');
          retryAt = Date.now() + 30_000;
        }
        return;
      } finally { pending = false; }
    }
    if (b.textContent !== copied) b.textContent = t('totpRemaining', displayCode.code, displayCode.expires - Math.floor(Date.now() / 1000));
  };
  b._hide = () => { displayCode = undefined; retryAt = 0; b.textContent = t('totpLabel'); };
  popup.totpObserver ??= new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (isIntersecting && target.isConnected) {
        visibleTotps.add(target);
        target._tick();
      } else { visibleTotps.delete(target); target._hide(); }
    }
  });
  popup.totpObserver.observe(b);
  return b;
}

async function reviewManualFill(item, site, button) {
  button.disabled = true;
  let selection;
  try {
    selection = await prepareManualFill(popup.tab, site, item);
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
