import { forSite } from '../autofill/matching.js';
import { errorText, t } from '../i18n/messages.js';
import { totpTarget } from '../vault/cache.js';
import { acct, rank } from './accounts.js';
import { h } from './dom.js';
import { vaultSearchField } from './search-field.js';
import { local, popup } from './state.js';

// Keep the account and item together. Two unlocked vaults can have identical
// cipher IDs, names and usernames. Never pick a vault by its display label.
export function totpLoginPicker(pageUrl, onChange, onCreate) {
  const items = popup.vault.filter(item => item.viewPassword !== false);
  const matches = pageUrl ? forSite(items, pageUrl, item => popup.equiv.get(item.a), rank,
    popup.settings.used, popup.settings.autoFillMatch) : [];
  const matched = new Set(matches);
  const ordered = [...matches, ...items.filter(item => !matched.has(item))];
  const unavailable = new WeakSet();
  const heading = h('strong');
  const change = h('button', { type: 'button', className: 'link', id: 'totp-change', onclick: reset }, t('codesChange'));
  const selected = h('div', { id: 'totp-selected', role: 'status' });
  const results = h('div', { id: 'totp-results', role: 'group', ariaLabel: t('searchResults') });
  const search = vaultSearchField({
    id: 'totp-search', label: t('codesSearch'), results,
    modes: { matchCase: false, wholeWord: false, regex: false, unorderedKeywords: true },
    change: () => {
      automatic = false;
      ++revision;
      error.textContent = '';
      draw();
    },
    keydown: e => {
      if (!['Enter', 'ArrowDown'].includes(e.key)) return;
      e.preventDefault();
      const first = results.querySelector('.totp-login:enabled');
      if (e.key === 'Enter') first?.click();
      else first?.focus();
    },
  });
  const create = h('button', { type: 'button', id: 'totp-new', onclick: () => {
    ++revision;
    automatic = false;
    onCreate();
  } }, t('codesNew'));
  const hint = h('small', { id: 'totp-new-hint' }, t('codesNewHint'));
  const error = h('p', { className: 'err', role: 'alert' });
  const choose = h('div', { className: 'totp-choose' }, search.element, search.feedback, results, error,
    h('div', { className: 'totp-create' }, hint, create));
  const element = h('section', { className: 'totp-picker' },
    h('div', { className: 'totp-heading' }, heading, change), selected, choose);
  let automatic = true, current, revision = 0;

  function identity(row, item) {
    row.dataset.id = item.id;
    row.dataset.account = item.a;
    const name = item.name || t('noName'), username = item.username || t('noUsername');
    let site;
    try { site = new URL(item.uris[0]).host; } catch { /* No absolute web address. */ }
    const label = [username, site].filter(Boolean).join(' · ');
    const vault = acct(item.a)?.label;
    row.replaceChildren(h('span', { className: 'info' }, h('b', { dir: 'auto', title: name }, name),
      h('small', { dir: 'auto', title: label }, label)),
      h('span', { className: 'totp-meta', title: vault }, vault,
        item.hasTotp ? h('small', {}, t('codesConfigured')) : unavailable.has(item) && h('small', {}, t('codesUnavailableLogin'))));
  }

  function draw() {
    const query = search.readQuery();
    const suggested = !query.term && matches.length;
    heading.textContent = t(suggested ? 'codesSiteMatches' : 'codesExisting');
    if (!query.term) return render(suggested ? matches : ordered);
    search.filter(ordered, query, render);
  }

  function render(rows) {
    results.replaceChildren();
    if (!rows.length) results.append(h('p', { role: 'status' }, t('noSearchMatches')));
    let offset = 0;
    const more = h('button', { type: 'button', className: 'link', onclick: () => {
      const first = offset;
      append();
      results.children[first]?.focus();
    } }, t('codesMore'));
    function append() {
      more.remove();
      for (const item of rows.slice(offset, offset + 30)) {
        const row = h('button', { type: 'button', className: 'totp-login',
          disabled: item.hasTotp || unavailable.has(item), onclick: () => select(item, false) });
        identity(row, item);
        results.append(row);
        offset++;
      }
      if (offset < rows.length) results.append(more);
    }
    append();
    results.scrollTop = 0;
  }

  function show(item) {
    ++revision;
    current = item;
    error.textContent = '';
    change.hidden = selected.hidden = !item;
    choose.hidden = !!item;
    if (item) {
      heading.textContent = t(automatic ? 'codesRecommended' : 'codesSelected');
      identity(selected, item);
    } else draw();
    onChange(current);
  }

  function reset() {
    automatic = false;
    show(null);
    search.input.focus();
    search.input.select();
  }

  async function select(item, recommended) {
    automatic = recommended;
    const request = ++revision;
    // The list summary omits edit permissions. Check the encrypted record
    // before offering to bind, then revalidate when the user saves.
    try { await totpTarget(local, item); }
    catch (e) {
      if (revision !== request || !element.isConnected) return;
      unavailable.add(item);
      show(null);
      error.textContent = errorText(e);
      return;
    }
    if (revision === request && element.isConnected) show(item);
  }

  // Opening the login editor cancels any pending search worker.
  function resume() {
    if (results.ariaBusy === 'true') draw();
  }
  function recommend(username) {
    if (!automatic) return;
    const candidates = matches.length > 1 && username ? matches.filter(item => item.username === username) : matches;
    const item = candidates.length === 1 && candidates[0];
    if (item && item === current) return;
    show(null);
    if (item && !item.hasTotp && !unavailable.has(item)) void select(item, true);
  }
  return { element, recommend, resume, get item() { return current; } };
}
