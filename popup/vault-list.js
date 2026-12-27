import { h, run, status, title } from './dom.js';
import { errorText, t } from '../i18n/messages.js';
import { byName, keyIsCurrent, locked, rank, unlocked } from './accounts.js';
import { activeVault, selectVault, syncActive } from './vault-sync.js';
import { catalogFields } from '../vault/catalog-view.js';
import { editView, repromptView } from './vault-editor.js';
import { detached, local, popup } from './state.js';
import { catalogDetail, catalogItems, invalidateCatalog } from '../vault/item-catalog.js';
import { readLoginOptions } from '../vault/login-options.js';
import { clearListWork, showMainTab, showRememberedView } from './navigation.js';
import { cacheView } from './view-session.js';
import { passkeyView } from './passkeys.js';
import { fillTab, loginsBySite } from '../autofill/inject.js';
import { fill } from './autofill.js';
import { loginRows } from './vault-rows.js';
import { unlockView } from './account-views.js';
import { refreshPendingBar } from './pending-saves.js';
import { itemShareButton, prepareItemShares } from './item-share.js';
import { matchVaultSearch, parseVaultQuery, vaultSearchValues } from '../vault/search.js';
import { runVaultRegex, vaultSearchField } from './search-field.js';
import { refreshCodes } from './codes.js';

let selectedVaultGroup = 'active', filterTabId;

function vaultSyncTitle() {
  const last = activeVault()?.lastSync;
  if (!last) return t('syncNow');
  const ago = Math.round((Date.now() - last) / 60e3);
  const lastSynced = ago < 1 ? t('justNow') : ago < 120 ? t('minutesAgo', ago) : t('hoursAgo', Math.round(ago / 60));
  return t('syncNowWithTime', lastSynced);
}

function vaultSyncButton(err, compact = false) {
  const label = t(compact ? 'sync' : 'syncAction');
  const button = h('button', {
    id: 'sync', type: 'button', className: compact ? 'quiet' : '', title: vaultSyncTitle(),
    onclick: () => {
      button.textContent = t('syncing');
      return run(button, err, syncActive).finally(() => {
        button.textContent = label;
        button.title = vaultSyncTitle();
      });
    },
  }, label);
  if (compact || unlocked().length < 2) return button;
  const picker = h('select', { ariaLabel: t('vault'), onchange: () => run(picker, err, async () => {
    await selectVault(picker.value);
    button.title = vaultSyncTitle();
  }) }, unlocked().map(a => h('option', { value: a.id, selected: a.id === activeVault()?.id }, a.label)));
  return h('div', { className: 'inline' }, picker, button);
}

async function openCatalogItem(item, verified = false) {
  const route = { screen: 'catalog', accountId: item.a, itemId: item.id };
  if (item.reprompt && !verified) return repromptView(item, () => openCatalogItem(item, true), undefined, route);
  const before = popup.viewVersion, key = popup.keys[item.a];
  if (!await keyIsCurrent(item.a, key) || before !== popup.viewVersion) return;
  const [detail, locations, shares] = await Promise.all([catalogDetail(local, item, key), readLoginOptions(local, item.a, key),
    prepareItemShares([item])]);
  if (!detail || !await keyIsCurrent(item.a, key) || before !== popup.viewVersion) throw new Error(t('loginChanged'));
  const current = async () => await keyIsCurrent(item.a, key) && await detail.current();
  const edit = !item.restricted && item.group === 'active' && item.type > 1 && h('button', { type: 'button', onclick: async () => {
    try {
      const { editTypedItem } = await import('./typed-editor.js');
      if (!await current()) throw new Error(t('loginChanged'));
      await editTypedItem(item, detail);
    } catch (error) { status(errorText(error)); }
  } }, t('edit'));
  showRememberedView(route, title(item.name || t('noName')), catalogFields(h, item, detail, locations, current),
    h('div', { className: 'inline review-actions' }, edit, itemShareButton(item, shares?.get(item), true),
      h('button', { type: 'button', onclick: vaultView }, t('back'))));
  popup.editingItem = { ...item, raw: detail.raw };
}

export function catalogStorageChanged(changes) {
  let redraw = false;
  for (const account of unlocked()) {
    const prefix = account.id + ':';
    const transfer = changes[prefix + 'transfer'];
    const policiesChanged = transfer && JSON.stringify(transfer.oldValue?.policies) !== JSON.stringify(transfer.newValue?.policies);
    const accessChanged = policiesChanged || [prefix + 'profile', prefix + 'catalogIds'].some(slot =>
      changes[slot] && JSON.stringify(changes[slot].oldValue) !== JSON.stringify(changes[slot].newValue));
    const cipherChanged = Object.keys(changes).some(slot => slot.startsWith(prefix + 'c:'));
    if (!accessChanged && !cipherChanged) continue;
    invalidateCatalog(popup.keys[account.id]);
    const open = popup.editingItem;
    if (open?.a === account.id && open.group && (accessChanged || changes[prefix + 'c:' + open.id])) {
      vaultView();
      return;
    }
    if (!changes[prefix + 'index8']) redraw = true;
  }
  if (redraw && document.getElementById('search')) vaultView();
  if (redraw && document.getElementById('codes-search')) refreshCodes();
}

function vaultView(restored) {
  if (popup.passkeyRequest) return passkeyView();
  const tab = popup.tab;
  // Keep a search when reopening the same tab, without hiding another tab's suggestions.
  // A detached window inherits the filter, but never a fill target.
  const tabId = detached ? restored?.tabId ?? filterTabId : tab?.id;
  if (filterTabId !== tabId) {
    filterTabId = tabId;
    popup.query = '';
    selectedVaultGroup = 'active';
  }
  if (restored?.screen === 'vault' && restored.tabId === tabId) {
    if (typeof restored.query === 'string') popup.query = restored.query;
    if (restored.searchModes) Object.assign(popup.searchModes, restored.searchModes);
    if (['active', 'archive', 'trash'].includes(restored.group)) selectedVaultGroup = restored.group;
  }
  popup.saveOffer = null;
  ++popup.reviewRead;
  const multi = popup.accounts.length > 1;
  const siteFor = loginsBySite(popup.vault, popup.tabSites, i => popup.equiv.get(i.a), rank, popup.settings.used, popup.settings.autoFillMatch);
  const here = [...siteFor.keys()];
  const topSite = popup.pageUrl?.startsWith('https://') && popup.tabSites.find(site => site.frameId === 0 && site.href === popup.pageUrl);
  const fillHere = item => fill(item, (selected, code, guard) =>
    fillTab(tab, selected, popup.equiv.get(item.a), code, guard, siteFor.get(item), popup.settings.autoFillMatch));
  const readView = () => ({ screen: 'vault', tabId, query: popup.query, searchModes: { ...popup.searchModes }, group: selectedVaultGroup });
  let top, viewId;
  const remember = () => { viewId = cacheView(readView, viewId); };
  const search = vaultSearchField(popup.query, popup.searchModes, value => {
    popup.query = value;
    draw();
    remember();
  }, () => top && fillHere(top));
  const q = search.input;
  const searchFeedback = h('p', { id: 'vault-search-feedback', className: 'search-feedback err', role: 'status' });
  q.setAttribute('aria-describedby', searchFeedback.id);
  const sections = h('div', { className: 'vault-sections main-scroll' });
  let catalog = [];
  // Vault, cipher and access changes replace this view; searches can reuse the local permission reads.
  const shareAvailability = new WeakMap();
  const group = h('select', { ariaLabel: t('vault'), onchange: () => { selectedVaultGroup = group.value; draw(); remember(); } },
    ['active', 'archive', 'trash'].map((value, i) => h('option', { value, selected: value === selectedVaultGroup }, t(['allItems', 'archivedItems', 'trash'][i]))));
  let drawNumber = 0;
  const draw = () => {
    clearListWork();
    const currentDraw = ++drawNumber, view = popup.viewVersion;
    const current = () => currentDraw === drawNumber && view === popup.viewVersion;
    sections.scrollTop = 0;
    searchFeedback.textContent = '';
    q.ariaInvalid = 'false';
    const pending = [];
    const section = (label, items, enterTarget, empty) => {
      const list = h('div', { className: 'list' });
      pending.push(loginRows(list, items, { enterTarget, tab, siteFor, topSite, fillHere,
        openCatalogItem: item => openCatalogItem(item).catch(e => status(errorText(e))) }));
      return h('section', { className: 'vault-section', ariaLabel: label },
        h('h2', { className: 'section-heading' }, label, h('span', { className: 'section-count' }, String(items.length))),
        items.length ? list : h('p', { className: 'section-empty' }, empty));
    };
    const query = parseVaultQuery(q.value), modes = { ...popup.searchModes };
    search.highlight(query);
    const selectedGroup = group.value || 'active';
    const extra = catalog.filter(i => i.group === selectedGroup);
    const itemsInGroup = selectedGroup === 'active' ? (extra.length ? popup.vault.concat(extra).sort(byName) : popup.vault) : extra;
    // Bound storage reads and rendering across both sections. Typing or switching tabs cancels queued rows.
    const appendBatch = () => {
      const batch = [];
      while (pending.length && batch.length < 32) {
        const next = pending[0].next();
        if (next.done) pending.shift();
        else batch.push(next.value);
      }
      const append = shares => {
        if (!current()) return;
        for (const { item, append } of batch) {
          if (!shareAvailability.has(item)) {
            const state = shares?.get(item) ?? false;
            shareAvailability.set(item, state);
            if (typeof state?.then === 'function') void state.then(enabled => {
              if (enabled === undefined) shareAvailability.delete(item);
              else shareAvailability.set(item, enabled);
            });
          }
          append(itemShareButton(item, shareAvailability.get(item)));
        }
        if (pending.length) popup.renderTimer = setTimeout(appendBatch, 0);
      };
      const prepared = prepareItemShares(batch.map(entry => entry.item).filter(item => !shareAvailability.has(item)));
      if (prepared) void prepared.then(append, () => append(null));
      else append(null);
    };
    if (!query.term) {
      top = !query.operator && selectedGroup === 'active' ? here[0] : null;
      const groups = [];
      if (popup.pageUrl && selectedGroup === 'active') groups.push(section(t('autofillSuggestions'), here, top, t('noSuggestions')));
      groups.push(section(t(selectedGroup === 'active' ? 'allItems' : selectedGroup === 'archive' ? 'archivedItems' : 'trash'), itemsInGroup, null, t('noVaultItems')));
      sections.replaceChildren(...groups);
      appendBatch();
      return;
    }
    const values = itemsInGroup.map(item => vaultSearchValues(item, query, modes));
    const showMatches = indices => {
      const items = indices.map(index => itemsInGroup[index]);
      top = siteFor.has(items[0]) ? items[0] : null;
      sections.replaceChildren(section(t('searchResults'), items, top, t('noSearchMatches')));
      appendBatch();
    };
    if (!modes.regex) {
      showMatches(matchVaultSearch(values, query, modes));
      return;
    }
    top = null;
    sections.replaceChildren(h('p', { className: 'section-empty', role: 'status' }, t('searchInProgress')));
    popup.cancelSearch = runVaultRegex(values, query, modes, ({ indices, error }) => {
      if (!current()) return;
      popup.cancelSearch = undefined;
      if (!error) return showMatches(indices);
      q.ariaInvalid = String(error === 'searchRegexInvalid');
      searchFeedback.textContent = t(error);
      sections.replaceChildren();
    });
  };
  const result = h('p', { id: 'status', className: 'err', role: 'status' });
  const stillLocked = locked().length;
  const addLogin = h('button', { className: 'quiet', title: t('addLogin'),
    onclick: () => editView(null).catch(e => status(errorText(e))) }, t('newButton'));
  viewId = showMainTab('vault', [addLogin, vaultSyncButton(result, true)], restored?.submitting ? undefined : readView,
    h('section', { id: 'pending-logins', className: 'pending-logins', hidden: true }),
    h('header', { className: 'vault-filter' }, search.element, group), searchFeedback, result, sections,
    ...(stillLocked ? [h('footer', {}, h('button', { className: 'link', onclick: unlockView }, t('lockedCount', stillLocked)))] : []));
  draw();
  const before = popup.viewVersion;
  void Promise.all(unlocked().map(a => catalogItems(local, a.id, popup.keys[a.id]))).then(results => {
    if (before !== popup.viewVersion) return;
    catalog = results.flat().sort(byName);
    if (catalog.length) draw();
  }).catch(e => { if (before === popup.viewVersion) status(errorText(e)); });
  q.focus();
  return refreshPendingBar();
}

export { openCatalogItem, vaultSyncButton, vaultView };
