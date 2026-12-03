import { local, popup, session } from './state.js';
import { errorText, t } from '../i18n/messages.js';
import { h, status } from './dom.js';
import { vaultView } from './vault-list.js';
import { saveView } from './login-review.js';

async function refreshPendingBar() {
  const bar = document.getElementById('pending-logins');
  if (!bar) return;
  const read = ++popup.pendingBarRead;
  const { saveQueue = [] } = await session.get('saveQueue');
  const offers = saveQueue.length ? await session.get(saveQueue.map(key => 'save:' + key)) : {};
  if (read !== popup.pendingBarRead || document.getElementById('pending-logins') !== bar) return;
  const buttons = [];
  for (const key of saveQueue) {
    const offer = offers['save:' + key];
    if (!offer?.accountIds?.some(id => popup.keys[id])) continue;
    const host = new URL(offer.origin).host;
    const name = offer.draft?.name?.trim() || offer.name || host;
    const site = offer.url || offer.origin;
    const user = (offer.draft?.username ?? offer.username) || t('noUsername');
    const button = h('button', {
      type: 'button', className: 'login-card pending-login-bubble', ariaLabel: `${name} · ${site} · ${user}`,
      onclick: () => openPendingSave(key).catch(e => status(errorText(e))),
    }, h('span', { className: 'login-name' }, name),
    h('span', { className: 'login-site' }, h('span', { className: 'login-uri', title: site }, site)),
    h('span', { className: 'row' }, h('span', { className: 'login-username', title: user }, user)));
    button.dataset.key = key;
    buttons.push(button);
  }
  const heading = t('pendingLogins', buttons.length);
  const focusKey = document.activeElement?.dataset?.key;
  const scroll = document.getElementById('pending-choices')?.scrollTop || 0;
  bar.hidden = !buttons.length;
  bar.ariaLabel = heading;
  const choices = h('div', { id: 'pending-choices', className: 'pending-bubbles' }, buttons);
  bar.replaceChildren(h('h2', {}, heading), choices);
  choices.scrollTop = scroll;
  if (focusKey) (buttons.find(b => b.dataset.key === focusKey) || buttons[0] || document.getElementById('search'))?.focus({ preventScroll: true });
}

async function openPendingSave(key) {
  const read = ++popup.reviewRead, before = popup.viewVersion;
  const slot = `save:${key}`;
  const { [slot]: offer, saveQueue = [] } = await session.get([slot, 'saveQueue']);
  if (read !== popup.reviewRead || before !== popup.viewVersion) return;
  if (!saveQueue.includes(key) || !offer?.accountIds?.some(id => popup.keys[id])) return vaultView();
  const cipherSlot = offer.kind === 'update' && `${offer.a}:c:${offer.id}`;
  const raw = cipherSlot && (await local.get(cipherSlot))[cipherSlot];
  const current = cipherSlot ? (await session.get(slot))[slot] : offer;
  if (read !== popup.reviewRead || before !== popup.viewVersion) return;
  if (!current?.accountIds?.some(id => popup.keys[id])) return vaultView();
  popup.saveOffer = { ...current, key, readOnly: raw?.edit === false };
  return saveView();
}

export { openPendingSave, refreshPendingBar };
