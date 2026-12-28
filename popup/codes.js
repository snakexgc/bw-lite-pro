import { t } from '../i18n/messages.js';
import { h } from './dom.js';
import { popup } from './state.js';
import { locked } from './accounts.js';
import { unlockView } from './account-views.js';
import { clearListWork, showMainTab } from './navigation.js';
import { cacheView } from './view-session.js';
import { vaultSyncButton } from './vault-list.js';
import { vaultTag } from './vault-rows.js';
import { repromptView } from './vault-editor.js';
import { readCodes, watchTotp } from './totp.js';

function grouped(code) {
  if (code.length < 6) return code;
  const middle = Math.ceil(code.length / 2);
  return code.slice(0, middle) + ' ' + code.slice(middle);
}

function codeCard(item, mixed, verified, verify, notify) {
  const name = item.name.trim() || item.uris[0] || t('noName');
  // A local monogram keeps the list usable offline without sending sites to an icon service.
  const initial = String.fromCodePoint(name.codePointAt(0)).toUpperCase();
  const icon = h('span', { className: 'code-icon', ariaHidden: 'true' }, initial);
  let hue = 0;
  for (const ch of name.slice(0, 32)) hue = (hue * 31 + ch.codePointAt(0)) % 360;
  icon.style.setProperty('--hue', String(hue));
  const time = h('span', { className: 'code-time', role: 'timer' });
  const progress = h('div', { className: 'code-progress', ariaHidden: 'true' });
  const head = h('div', { className: 'code-identity' }, icon,
    h('div', { className: 'info' },
      h('b', { title: name, dir: 'auto' }, name),
      h('small', { title: item.username, dir: 'auto' }, item.username || t('noUsername'))),
    mixed && vaultTag(item.a), time);
  const body = h('div', { className: 'code-pair' });
  const card = h('article', { className: 'code-card', ariaLabel: name + ' ' + item.username },
    h('div', { className: 'code-track' }, progress), head, body);
  const conceal = () => body.replaceChildren(h('button', {
    className: 'code-reveal', type: 'button', onclick: () => verify(item),
  }, t('codesReveal')));
  if (item.reprompt && !verified) {
    conceal();
    return card;
  }

  const button = next => {
    const digits = h('span', { className: 'code-value', dir: 'ltr' });
    const control = h('button', {
      type: 'button', className: next ? 'code-next' : 'code-current', disabled: true,
      title: t(next ? 'codesCopyNext' : 'codesCopyCurrent'),
      onclick: async () => {
        try {
          // A click can land just after the boundary, before the timer has painted.
          const before = generation();
          const fresh = await readCodes(item, next);
          if (!control.isConnected || generation() !== before || document.hidden) return;
          await navigator.clipboard.writeText(next ? fresh.next : fresh.code);
          if (control.isConnected) notify(t(next ? 'codesCopiedNext' : 'codesCopiedCurrent'));
        } catch {
          if (control.isConnected) notify(t('genCopyError'));
        }
      },
    }, h('span', { className: 'code-label' }, t(next ? 'codesNext' : 'codesCurrent')), digits);
    body.append(control);
    return (code, state) => {
      // A clock tick must not take keyboard focus away from a copy button.
      control.disabled = !code && state !== 'refresh';
      digits.textContent = code ? grouped(code) : '';
    };
  };
  const current = button(false), next = button(true);
  const error = h('p', { className: 'code-error err', hidden: true });
  card.append(error);
  let shown;
  const generation = watchTotp(card, item, true, (value, remaining, state) => {
    if (shown !== value || !value) {
      shown = value;
      current(value?.code, state);
      next(value?.next, state);
      body.hidden = state === 'error';
      error.hidden = !body.hidden;
      error.textContent = body.hidden ? t('codesUnavailable') : '';
      body.classList.toggle('code-long', value?.code.length > 8);
    }
    time.textContent = value ? remaining + 's' : '';
    time.ariaLabel = value ? t('totpSecondsLeft', remaining) : '';
    card.classList.toggle('expiring', !!value && remaining <= value.period * 0.4);
    progress.style.transform = 'scaleX(' + (value ? remaining / value.period : 0) + ')';
  }, item.reprompt ? conceal : undefined);
  return card;
}

export function refreshCodes() {
  const search = document.getElementById('codes-search');
  if (search) codesView({ query: search.value, scroll: document.getElementById('codes-list').scrollTop });
}

export function codesView(restored, verifiedItem, message) {
  const items = popup.vault.filter(item => item.hasTotp);
  const mixed = items.some(item => item.a !== items[0].a);
  const list = h('section', { id: 'codes-list', className: 'main-scroll', ariaLabel: t('navCodes') });
  const count = h('span', { className: 'section-count' });
  const result = h('p', { id: 'status', className: 'err', role: 'status' });
  const feedback = h('div', { className: 'code-feedback', role: 'status' });
  let feedbackTimer;
  const notify = message => {
    clearTimeout(feedbackTimer);
    feedback.textContent = message;
    feedbackTimer = setTimeout(() => { feedback.textContent = ''; }, 1600);
  };
  const search = h('input', {
    id: 'codes-search', type: 'search', autocomplete: 'off', spellcheck: false,
    placeholder: t('codesSearch'), ariaLabel: t('codesSearch'), value: restored?.query || '',
    oninput: () => { draw(); cacheView(read, viewId); },
  });
  const read = () => ({ screen: 'codes', query: search.value });
  const verify = item => {
    // Resume only the filter after a reopen. Verification belongs to this
    // exact summary and is never stored in the route or the vault.
    const route = { ...read(), scroll: list.scrollTop };
    repromptView(item, () => codesView(route, item), undefined, route, () => codesView(route));
  };
  const draw = (verified, scroll = 0) => {
    clearListWork();
    list.replaceChildren();
    list.scrollTop = 0;
    const query = search.value.trim().toLowerCase();
    const rows = query ? items.filter(item => [item.name, item.username, ...item.uris].some(
      text => text.toLowerCase().includes(query))) : items;
    count.textContent = String(rows.length);
    if (!rows.length) {
      list.append(h('p', { className: 'codes-empty', role: 'status' }, t(items.length ? 'noSearchMatches' : 'codesEmpty')));
      return;
    }
    let offset = 0;
    const append = () => {
      for (const item of rows.slice(offset, offset + 32)) {
        const card = codeCard(item, mixed, item === verified, verify, notify);
        list.append(card);
        offset++;
      }
      if (offset < rows.length) popup.renderTimer = setTimeout(append, 0);
      else if (scroll) list.scrollTop = scroll;
    };
    append();
  };
  const stillLocked = locked().length;
  const add = h('button', { id: 'codes-add', type: 'button', className: 'primary', onclick: async () => {
    const { addTotpView } = await import('./add-totp.js');
    if (add.isConnected) addTotpView({}, { ...read(), scroll: list.scrollTop });
  } }, t('codesAdd'));
  const viewId = showMainTab('codes', [vaultSyncButton(result, true)], read,
    h('div', { className: 'codes-tools' }, h('header', { className: 'codes-filter' }, search, count), add), result, list, feedback,
    ...(stillLocked ? [h('footer', {}, h('button', { className: 'link', onclick: unlockView }, t('lockedCount', stillLocked)))] : []));
  draw(verifiedItem, restored?.scroll);
  if (message) notify(message);
  search.focus();
}
