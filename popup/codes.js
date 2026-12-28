import { t } from '../i18n/messages.js';
import { h } from './dom.js';
import { popup } from './state.js';
import { locked } from './accounts.js';
import { unlockView } from './account-views.js';
import { clearListWork, showMainTab } from './navigation.js';
import { cacheView } from './view-session.js';
import { vaultSearchField } from './search-field.js';
import { vaultSyncButton } from './vault-list.js';
import { vaultTag } from './vault-rows.js';
import { repromptView } from './vault-editor.js';
import { readCodes, watchTotp } from './totp.js';
import { codeIcon } from './code-icon.js';

function grouped(code) {
  if (code.length < 6) return code;
  const middle = Math.ceil(code.length / 2);
  return code.slice(0, middle) + ' ' + code.slice(middle);
}

// The shared TOTP clock updates the number once a second. Let the browser
// interpolate the bar and ring together from the actual sub-second position.
function countdown(time, progress) {
  let animations = [], expires;
  return (value, remaining) => {
    if (expires !== value?.expires) {
      for (const animation of animations) animation.cancel();
      expires = value?.expires;
      animations = value ? [
        progress.animate({ transform: ['scaleX(1)', 'scaleX(0)'] }, value.period * 1000),
        time.animate({ '--code-sweep': ['360deg', '0deg'] }, value.period * 1000),
      ] : [];
    }
    if (value) {
      const elapsed = Date.now() - (expires - value.period) * 1000;
      // Re-align after sleep or a wall-clock adjustment without restarting every tick.
      for (const animation of animations) {
        if (animation.pending || Math.abs(animation.currentTime - elapsed) > 100) animation.currentTime = elapsed;
      }
    }
    const text = value ? String(remaining) : '';
    if (time.textContent !== text) {
      time.textContent = text;
      time.ariaLabel = value ? t('totpSecondsLeft', remaining) : '';
    }
    time.classList.toggle('long-period', value?.period > 999);
  };
}

// Move only the digits. Both copy targets and their keyboard focus stay put.
function codeTransition(current, next) {
  let slide, fade;
  return (value, state) => {
    if (!value || state === 'refresh') {
      slide?.cancel();
      fade?.cancel();
      slide = undefined;
      if (!value || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      slide = current.animate({
        transform: ['var(--code-from-next)', 'translateX(0)'],
        color: ['var(--code-muted)', 'var(--fg)'],
      }, { duration: 340, easing: 'cubic-bezier(.25,.7,.25,1)' });
    } else if (slide && value.next) {
      // A slow vault read should still get the full fade once the preview arrives.
      const delay = Math.max(0, 130 - slide.currentTime);
      fade = next.animate({ opacity: [0, 1] }, { delay, duration: 230, fill: 'backwards', easing: 'ease-out' });
    }
  };
}

function codeCard(item, mixed, verified, verify, notify) {
  const name = item.name.trim() || item.uris[0] || t('noName');
  const time = h('span', { className: 'code-time', role: 'timer' });
  const progress = h('div', { className: 'code-progress', ariaHidden: 'true' });
  const updateTime = countdown(time, progress);
  const head = h('div', { className: 'code-identity' }, codeIcon(item),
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
    const show = (code, state) => {
      // A clock tick must not take keyboard focus away from a copy button.
      control.disabled = !code && state !== 'refresh';
      const text = code ? grouped(code) : '';
      if (text !== digits.textContent) digits.textContent = text;
    };
    return { show, digits };
  };
  const current = button(false), next = button(true);
  const transition = codeTransition(current.digits, next.digits);
  const error = h('p', { className: 'code-error err', hidden: true });
  card.append(error);
  let shown;
  const generation = watchTotp(card, item, true, (value, remaining, state) => {
    if (shown !== value || !value) {
      shown = value;
      current.show(value?.code, state);
      next.show(value?.next, state);
      transition(value, state);
      body.hidden = state === 'error';
      error.hidden = !body.hidden;
      error.textContent = body.hidden ? t('codesUnavailable') : '';
      body.classList.toggle('code-long', value?.code.length > 8);
    }
    updateTime(value, remaining);
    card.classList.toggle('expiring', !!value && remaining <= value.period * 0.4);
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
  const modes = popup.codesSearchModes;
  if (restored?.searchModes) Object.assign(modes, restored.searchModes);
  const search = vaultSearchField({
    id: 'codes-search', label: t('codesSearch'), placeholder: t('codesFilterPlaceholder'),
    value: restored?.query || '', modes, results: list,
    change: () => { draw(); cacheView(read, viewId); },
  });
  const read = () => ({ screen: 'codes', query: search.input.value, searchModes: { ...modes } });
  const verify = item => {
    // Resume only the filter after a reopen. Verification belongs to this
    // exact summary and is never stored in the route or the vault.
    const route = { ...read(), scroll: list.scrollTop };
    repromptView(item, () => codesView(route, item), undefined, route, () => codesView(route));
  };
  const draw = (verified, scroll = 0) => {
    clearListWork();
    list.scrollTop = 0;
    const query = search.readQuery();
    if (!query.term) return render(items, verified, scroll);
    count.textContent = '';
    search.filter(items, query, rows => render(rows, verified, scroll));
  };
  const render = (rows, verified, scroll) => {
    list.replaceChildren();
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
  const addLabel = t('codesAdd');
  const add = h('button', {
    id: 'codes-add', type: 'button', className: 'primary', ariaLabel: addLabel, title: addLabel,
    onclick: async () => {
      const { addTotpView } = await import('./add-totp.js');
      if (add.isConnected) addTotpView({}, { ...read(), scroll: list.scrollTop });
    },
  }, h('span', {}, addLabel));
  const viewId = showMainTab('codes', [vaultSyncButton(result, true)], read,
    h('div', { className: 'codes-tools' }, h('header', { className: 'codes-filter' }, search.element, count), add),
    search.feedback, result, list, feedback,
    ...(stillLocked ? [h('footer', {}, h('button', { className: 'link', onclick: unlockView }, t('lockedCount', stillLocked)))] : []));
  draw(verifiedItem, restored?.scroll);
  if (message) notify(message);
  search.input.focus();
}
