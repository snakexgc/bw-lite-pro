import { acct, keyIsCurrent, sess } from './accounts.js';
import { field, h, run, title } from './dom.js';
import { showView } from './navigation.js';
import { local, popup } from './state.js';
import { repromptView } from './vault-editor.js';
import { vaultView } from './vault-list.js';
import { updateCachedSend } from './send.js';
import { errorText, t } from '../i18n/messages.js';
import { readLoginOptions } from '../login-options.js';
import { createSend, deleteSend, sendLink } from '../send.js';
import { readSend } from '../send-model.js';
import { sendDraftError } from '../send-policy.js';
import { canShareItem, itemSharingEnabled, shareSnapshot } from '../vault/item-share.js';
import { allowedItemType } from '../vault/item-types.js';
import { vaultResponse } from '../vault/sync-response.js';
import { organizationKeySource } from '../vault/profile.js';

const changed = () => new Error(t('loginChanged'));
const visibleRows = new WeakMap();
let observer;
export function clearShareRows() { observer?.disconnect(); }

async function shareSource(item, key, expected) {
  const p = item.a + ':', slot = p + 'c:' + item.id;
  const stored = await local.get(['accounts', slot, p + 'profile', p + 'transfer']);
  const account = stored.accounts?.find(a => a.id === item.a);
  const raw = vaultResponse(stored[slot]), policy = account?.sendPolicy;
  const profile = stored[p + 'profile'];
  if (!account?.tokens?.access || !canShareItem(policy, raw) || raw.id !== item.id || raw.revisionDate !== item.rev ||
      (raw.organizationId && organizationKeySource(profile, raw.organizationId).some(key => !key)) ||
      (raw.reprompt === 1) !== !!item.reprompt || (expected && (JSON.stringify(raw) !== JSON.stringify(expected.raw) ||
      (raw.organizationId && JSON.stringify(profile) !== JSON.stringify(expected.profile)))) ||
      !allowedItemType(stored[p + 'transfer'], raw.type, raw.organizationId) || !await keyIsCurrent(item.a, key)) return null;
  return { account, raw, policy, profile };
}

export function itemShareButton(item, verified = false) {
  const account = acct(item.a), key = popup.keys[item.a];
  if (!key || !account?.sendPolicy?.itemSharing || account.sendPolicy.disabled || item.type === 5 ||
      item.restricted || item.hidden || item.viewPassword === false || (item.group && item.group !== 'active')) return null;
  const warning = h('span', { className: 'err', role: 'alert' });
  const button = h('button', { type: 'button', hidden: true, className: 'quiet', onclick: () => {
    const open = () => showShare(item, key).catch(error => {
      if (button.isConnected) warning.textContent = errorText(error);
    });
    return item.reprompt && !verified ? repromptView(item, open) : open();
  } }, t('shareViaLink'));
  const host = h('span', {}, button, warning);
  const check = () => itemSharingEnabled(sess(account), key, () => keyIsCurrent(item.a, key)).then(async enabled => {
    if (enabled && button.isConnected && await shareSource(item, key)) button.hidden = false;
  }).catch(() => {});
  queueMicrotask(() => {
    if (!host.isConnected) return;
    if (verified || !globalThis.IntersectionObserver) { void check(); return; }
    observer ??= new IntersectionObserver(entries => {
      for (const { target, isIntersecting } of entries) if (isIntersecting) {
        observer.unobserve(target);
        void visibleRows.get(target)?.();
      }
    });
    visibleRows.set(host, check);
    observer.observe(host);
  });
  return host;
}

async function showShare(item, key) {
  const before = popup.viewVersion, source = await shareSource(item, key);
  if (before !== popup.viewVersion) return;
  if (!source) throw changed();
  const { raw, policy, account } = source, client = sess(account);
  const emails = h('textarea', { name: 'emails', rows: 3, maxLength: 2499, required: true });
  emails.setAttribute('aria-describedby', 'share-email-hint');
  const expiry = h('select', { name: 'expiryHours', disabled: !!policy.deletionHours },
    [...new Set([1, 24, 48, 72, 168, 336, 720, ...(policy.deletionHours ? [policy.deletionHours] : [])])].map(hours => {
      const days = hours % 24 === 0;
      const localized = new Intl.NumberFormat(document.documentElement.lang || undefined,
        { style: 'unit', unit: days ? 'day' : 'hour', unitDisplay: 'long' }).format(days ? hours / 24 : hours);
      return h('option', { value: String(hours), selected: hours === (policy.deletionHours ?? 168) }, localized);
    }));
  const one = h('input', { type: 'checkbox', name: 'oneTime' });
  const alert = h('p', { className: 'err', role: 'alert' }), notice = h('p', { role: 'status', className: 'send-status' });
  const links = h('div', { className: 'send-list' });
  const submit = h('button', { className: 'primary' }, t('shareCreateCopy'));
  const current = async () => form.isConnected && await shareSource(item, key, source);
  const authorize = async () => !!await current();
  const form = h('form', { className: 'send-form item-share-form main-scroll', onsubmit: event => {
    event.preventDefault();
    return run(submit, alert, async () => {
      notice.textContent = '';
      const latest = await current();
      if (!latest || !await itemSharingEnabled(client, key, authorize)) throw changed();
      const when = new Date(Date.now() + Number(latest.policy.deletionHours ?? expiry.value) * 3600000).toISOString();
      const draft = { type: 'item', name: t('shareItemTitle', item.name), authType: 0, emails: emails.value.split(',').map(v => v.trim()).filter(Boolean),
        deletionDate: when, expirationDate: when, maxAccessCount: one.checked ? 1 : null };
      const reason = sendDraftError(latest.policy, draft);
      if (reason) throw new Error(t(reason));
      draft.sharedItem = await shareSnapshot(raw, key, latest.profile, await readLoginOptions(local, item.a, key));
      const send = await createSend(client, key, draft, async () => {
        const state = await current();
        return !!state && !sendDraftError(state.policy, draft) && state.policy.deletionHours === latest.policy.deletionHours;
      }, row => updateCachedSend(account, row.id, row));
      if (!await authorize()) return;
      emails.value = '';
      await drawLinks();
      const link = await sendLink(account.server, send, key);
      if (!await authorize()) return;
      await navigator.clipboard.writeText(link);
      notice.textContent = t('sendLinkCopied');
    });
  } }, h('h2', {}, item.name),
    h('div', { className: 'item-share-recipient' }, field(t('sendRecipients'), emails),
      h('p', { className: 'muted', id: 'share-email-hint' }, t('shareEmailHint'))),
    field(t('sendExpiration'), expiry), h('label', { className: 'check' }, one, t('shareOneTime')), alert, notice,
    h('div', { className: 'send-actions' }, submit, h('button', { type: 'button', onclick: vaultView }, t('back'))), links);

  async function drawLinks() {
    const slot = item.a + ':sends', stored = (await local.get(slot))[slot];
    const rows = (stored ?? []).filter(row => row?.type === 2 && row.data?.metadata?.itemId === raw.id);
    const cards = await Promise.all(rows.map(async row => {
      const send = await readSend(row, key, account.server, true);
      const copy = h('button', { type: 'button', className: 'quiet', onclick: () => run(copy, alert, async () => {
        const url = await sendLink(account.server, send, key);
        if (!await authorize()) throw changed();
        await navigator.clipboard.writeText(url);
        notice.textContent = t('sendLinkCopied');
      }) }, t('sendCopyLink'));
      const remove = h('button', { type: 'button', className: 'quiet send-delete', onclick: () => run(remove, alert, async () => {
        await deleteSend(client, send.id, authorize);
        await updateCachedSend(account, send.id);
        if (form.isConnected) await drawLinks();
      }) }, t('deleteButton'));
      return h('section', { className: 'send-card' }, h('b', {}, String(row.emails ?? '')),
        h('p', {}, t('sendDeletesOn', new Date(send.deletionDate).toLocaleString(document.documentElement.lang))),
        h('div', { className: 'send-actions' }, copy, remove));
    }));
    if (await authorize()) links.replaceChildren(...(cards.length ? [h('h3', {}, t('shareExistingLinks')), ...cards] : []));
  }
  showView(title(t('shareViaLink')), form);
  popup.editingItem = { ...item, raw, group: 'share' };
  try { await drawLinks(); } catch (error) { if (form.isConnected) alert.textContent = errorText(error); }
  if (form.isConnected) emails.focus();
}
