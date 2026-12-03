import { h } from './dom.js';
import { t } from '../i18n/messages.js';

export function vaultSearchField(value, modes, change, accept) {
  const paint = h('span');
  const mirror = h('span', { className: 'vault-search-mirror', ariaHidden: 'true', hidden: true }, paint);
  let composing = false, highlighted = false;
  const syncScroll = () => { paint.style.transform = 'translateX(' + -(input.scrollLeft || 0) + 'px)'; };
  const refreshMirror = () => { mirror.hidden = composing || !highlighted; };
  const input = h('input', {
    id: 'search', type: 'search', value, placeholder: t('searchAllLogins'), ariaLabel: t('searchAllLogins'),
    title: t('searchPrefixHint'), autocomplete: 'off', spellcheck: false, autocapitalize: 'off',
    oninput: () => { clear.hidden = !input.value; change(input.value); },
    onkeydown: e => e.key === 'Enter' && !e.isComposing && !composing && accept(),
    onscroll: syncScroll,
    oncompositionstart: () => { composing = true; refreshMirror(); },
    oncompositionend: () => { composing = false; refreshMirror(); syncScroll(); },
  });
  const clear = h('button', { className: 'vault-search-button vault-search-clear', type: 'button', hidden: !value,
    ariaLabel: t('searchClear'), title: t('searchClear'), onclick: () => {
      input.value = '';
      clear.hidden = true;
      change('');
      input.focus();
    } }, '×');
  const controls = [
    ['matchCase', 'searchMatchCase'],
    ['wholeWord', 'searchWholeWord'],
    ['regex', 'searchUseRegex'],
  ].map(([mode, label]) => {
    const description = t(label);
    return h('button', { className: 'vault-search-button vault-search-' + mode, type: 'button',
      ariaLabel: description, title: description, ariaPressed: String(modes[mode]),
      onmousedown: e => { if (e.button === 0 && document.activeElement === input) e.preventDefault(); },
      onclick: e => {
        modes[mode] = !modes[mode];
        e.currentTarget.ariaPressed = String(modes[mode]);
        change(input.value);
      } });
  });
  const element = h('div', { className: 'vault-search' },
    h('div', { className: 'vault-search-entry' }, mirror, input), clear,
    h('div', { className: 'vault-search-options', role: 'group', ariaLabel: t('searchMatchOptions') }, controls));
  const prefix = value => h('span', { className: 'vault-search-prefix' }, value);
  const highlight = ({ operator, ignored, body }) => {
    highlighted = Boolean(operator || (modes.regex && body));
    if (highlighted) {
      const parts = [];
      if (ignored) parts.push(prefix(operator), h('s', { className: 'vault-search-ignored' }, ignored), prefix(':'));
      else if (operator) parts.push(prefix(operator + ':'));
      parts.push(modes.regex ? h('span', { className: 'vault-search-regex' }, body) : body);
      paint.replaceChildren(...parts);
      syncScroll();
    } else paint.replaceChildren();
    refreshMirror();
  };
  return { element, input, highlight };
}

// Arbitrary expressions run outside the popup so a slow match cannot stall editing.
export function runVaultRegex(values, query, modes, complete) {
  let worker, timer, stopped = false;
  const cancel = () => {
    stopped = true;
    clearTimeout(timer);
    worker?.terminate();
  };
  const finish = response => {
    if (stopped) return;
    cancel();
    complete(response);
  };
  timer = setTimeout(() => {
    try {
      worker = new Worker(new URL('../vault/search-worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }) => finish(data);
      worker.onerror = () => finish({ error: 'searchFailed' });
      timer = setTimeout(() => finish({ error: 'searchRegexTimeout' }), 2000);
      worker.postMessage({ values, query, modes });
    } catch { finish({ error: 'searchFailed' }); }
  }, 60);
  return cancel;
}
