import { h } from './dom.js';
import { t } from '../i18n/messages.js';
import { matchVaultSearch, parseVaultQuery, vaultSearchValues } from '../vault/search.js';
import { popup } from './state.js';

export function vaultSearchField({
  id = 'search', label = t('searchAllLogins'), value = '', modes, results, change, keydown,
}) {
  const paint = h('span');
  const mirror = h('span', { className: 'vault-search-mirror', ariaHidden: 'true', hidden: true }, paint);
  let composing = false, highlighted = false;
  const syncScroll = () => { paint.style.transform = 'translateX(' + -(input.scrollLeft || 0) + 'px)'; };
  const refreshMirror = () => { mirror.hidden = composing || !highlighted; };
  const input = h('input', {
    id, type: 'search', value, placeholder: label, ariaLabel: label,
    title: t('searchPrefixHint'), autocomplete: 'off', spellcheck: false, autocapitalize: 'off',
    oninput: () => { clear.hidden = !input.value; change(input.value); },
    onkeydown: e => !e.isComposing && !composing && keydown?.(e),
    onscroll: syncScroll,
    oncompositionstart: () => { composing = true; refreshMirror(); },
    oncompositionend: () => { composing = false; refreshMirror(); syncScroll(); },
  });
  function reset() {
    input.value = '';
    clear.hidden = true;
  }
  const clear = h('button', { className: 'vault-search-button vault-search-clear', type: 'button', hidden: !value,
    ariaLabel: t('searchClear'), title: t('searchClear'), onclick: () => {
      reset();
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
  const feedback = h('p', { id: (id === 'search' ? 'vault-search' : id) + '-feedback',
    className: 'search-feedback err', role: 'status' });
  input.setAttribute('aria-describedby', feedback.id);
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
  function readQuery() {
    popup.cancelSearch?.();
    popup.cancelSearch = undefined;
    results.ariaBusy = 'false';
    feedback.textContent = '';
    input.ariaInvalid = 'false';
    const query = parseVaultQuery(input.value);
    highlight(query);
    return query;
  }
  function filter(items, query, render) {
    const options = { ...modes };
    const values = items.map(item => vaultSearchValues(item, query, options));
    const show = indices => render(indices.map(index => items[index]));
    if (!options.regex) return show(matchVaultSearch(values, query, options));
    // Remove stale keyboard targets while the worker is running.
    results.ariaBusy = 'true';
    results.replaceChildren(h('p', { className: 'section-empty', role: 'status' }, t('searchInProgress')));
    popup.cancelSearch = runVaultRegex(values, query, options, ({ indices, error }) => {
      popup.cancelSearch = undefined;
      results.ariaBusy = 'false';
      if (!error) return show(indices);
      input.ariaInvalid = String(error === 'searchRegexInvalid');
      feedback.textContent = t(error);
      results.replaceChildren();
    });
  }
  return { element, input, reset, feedback, readQuery, filter };
}

// Arbitrary expressions run outside the popup so a slow match cannot stall editing.
function runVaultRegex(values, query, modes, complete) {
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
