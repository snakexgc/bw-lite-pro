import { acct, keyIsCurrent, sess } from './accounts.js';
import { field, h, run, title } from './dom.js';
import { showView } from './navigation.js';
import { local, popup, session } from './state.js';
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
import { b64 } from '../bw.js';

const changed = () => new Error(t('loginChanged'));
const featureRequests = new WeakMap();

function storedShareSource(item, stored, expected) {
  const p = item.a + ':', slot = p + 'c:' + item.id;
  const account = stored.accounts?.find(a => a.id === item.a);
  const raw = vaultResponse(stored[slot]), policy = account?.sendPolicy;
  const profile = stored[p + 'profile'];
  if (!account?.tokens?.access || !canShareItem(policy, raw) || raw.id !== item.id || raw.revisionDate !== item.rev ||
      (raw.organizationId && organizationKeySource(profile, raw.organizationId).some(key => !key)) ||
      (raw.reprompt === 1) !== !!item.reprompt || (expected && (JSON.stringify(raw) !== JSON.stringify(expected.raw) ||
      (raw.organizationId && JSON.stringify(profile) !== JSON.stringify(expected.profile)))) ||
      !allowedItemType(stored[p + 'transfer'], raw.type, raw.organizationId)) return null;
  return { account, raw, policy, profile };
}

async function shareSource(item, key, expected) {
  const p = item.a + ':';
  const stored = await local.get(['accounts', p + 'c:' + item.id, p + 'profile', p + 'transfer']);
  return await keyIsCurrent(item.a, key) ? storedShareSource(item, stored, expected) : null;
}

function shareFeature(account, key, cached) {
  const { id, server, email, protectedKey } = account;
  if (cached?.server === server && cached.email === email && cached.protectedKey === protectedKey &&
      cached.expires > Date.now()) return cached.enabled === true;
  let request = featureRequests.get(key);
  if (!request) {
    const current = () => keyIsCurrent(id, key);
    let verified = false;
    request = itemSharingEnabled(sess(account), key, current, async (enabled, expires) => {
      verified = true;
      if (await current()) {
        await session.set({ [id + ':itemShareFeature']: { server, email, protectedKey, enabled, expires } }).catch(() => {});
      }
    }).then(enabled => verified ? enabled : undefined, () => undefined).finally(() => featureRequests.delete(key));
    featureRequests.set(key, request);
  }
  return request;
}

// Resolve a batch from the current encrypted records before its rows enter the DOM.
// Only the authenticated server flag is reused across popup opens. Item access is read afresh.
export function prepareItemShares(items) {
  const candidates = [...new Set(items)].filter(item => {
    const a = acct(item.a);
    return popup.keys[item.a] && a?.tokens?.access && a.sendPolicy?.itemSharing && !a.sendPolicy.disabled &&
      item.type !== 5 && !item.restricted && !item.hidden && item.viewPassword !== false && (!item.group || item.group === 'active');
  });
  if (!candidates.length) return null;
  const ids = [...new Set(candidates.map(item => item.a))];
  const keys = new Map(ids.map(id => [id, popup.keys[id]]));
  return Promise.all([
    local.get(['accounts', ...ids.flatMap(id => [id + ':profile', id + ':transfer']), ...candidates.map(i => i.a + ':c:' + i.id)]),
    session.get(ids.flatMap(id => [id + ':key', id + ':itemShareFeature'])),
  ]).then(([stored, memory]) => {
    const features = new Map(), result = new Map();
    for (const item of candidates) {
      const id = item.a, key = keys.get(id), account = acct(id), source = storedShareSource(item, stored);
      if (!source || !account || account.server !== source.account.server || account.protectedKey !== source.account.protectedKey ||
          key !== popup.keys[id] || b64(key) !== memory[id + ':key']) continue;
      if (!features.has(id)) features.set(id, shareFeature(source.account, key, memory[id + ':itemShareFeature']));
      result.set(item, features.get(id));
    }
    return result;
  });
}

export function itemShareButton(item, available, verified = false) {
  const key = popup.keys[item.a];
  if (!available) return null;
  const warning = h('span', { className: 'err', role: 'alert' });
  const pending = available !== true;
  const button = h('button', { type: 'button', className: 'quiet', disabled: pending,
    title: t(pending ? 'shareChecking' : 'shareViaLink'), onclick: () => {
    const open = () => showShare(item, key).catch(error => {
      if (button.isConnected) warning.textContent = errorText(error);
    });
    return item.reprompt && !verified ? repromptView(item, open) : open();
  } }, t('shareButton'));
  const host = h('span', {}, button, warning);
  if (pending) void available.then(async enabled => {
    if (!button.isConnected) return;
    if (enabled === undefined) { button.title = t('shareCheckFailed'); return; }
    if (!enabled || !await shareSource(item, key)) {
      // Preserve the measured width until this view changes, including on server denial.
      button.style.visibility = 'hidden';
      return;
    }
    button.title = t('shareViaLink');
    button.disabled = false;
  }).catch(() => { button.title = t('shareCheckFailed'); });
  return host;
}

async function showShare(item, key) {
  const before = popup.viewVersion, source = await shareSource(item, key);
  if (before !== popup.viewVersion) return;
  if (!source) throw changed();
  const { raw, policy, account } = source, client = sess(account);
  if (!await shareFeature(account, key)) throw changed();
  if (before !== popup.viewVersion) return;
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
