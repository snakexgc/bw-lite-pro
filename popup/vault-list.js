import { h, run, status, title } from './dom.js';
import { errorText, t } from '../i18n/messages.js';
import { keyIsCurrent, locked, rank, unlocked } from './accounts.js';
import { activeVault, selectVault, syncActive } from './vault-sync.js';
import { catalogFields } from '../vault/catalog-view.js';
import { repromptView } from './vault-editor.js';
import { chooseNewItem } from './vault-create.js';
import { detached, local, popup } from './state.js';
import { catalogDetail, invalidateCatalog } from '../vault/item-catalog.js';
import { readVaultCategories } from './vault-categories.js';
import { categoryRows, vaultHome } from './vault-home.js';
import { newItemTypesFlag } from '../platform/config-cache.js';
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
import { vaultSearchField } from './search-field.js';
import { refreshCodes } from './codes.js';

let selectedCategory, filterTabId;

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
    const config = changes[prefix + 'serverConfig'];
    if (!changes[prefix + 'index8'] && (changes[prefix + 'loginOptions'] ||
        !!config?.oldValue?.features?.[newItemTypesFlag] !== !!config?.newValue?.features?.[newItemTypesFlag])) redraw = true;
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
    selectedCategory = undefined;
  }
  if (restored?.screen === 'vault' && restored.tabId === tabId) {
    if (typeof restored.query === 'string') popup.query = restored.query;
    if (restored.searchModes) Object.assign(popup.searchModes, restored.searchModes);
    selectedCategory = restored.category ?? (['archive', 'trash'].includes(restored.group) ? restored.group : undefined);
  }
  popup.saveOffer = null;
  ++popup.reviewRead;
  if (restored?.createdFolder) {
    selectedCategory = undefined;
    popup.query = '';
  }
  const home = vaultHome(activeVault()?.id, restored?.createdFolder);
  const siteFor = loginsBySite(popup.vault, popup.tabSites, i => popup.equiv.get(i.a), rank, popup.settings.used, popup.settings.autoFillMatch);
  const here = [...siteFor.keys()];
  const topSite = popup.pageUrl?.startsWith('https://') && popup.tabSites.find(site => site.frameId === 0 && site.href === popup.pageUrl);
  const fillHere = item => fill(item, (selected, code, guard) =>
    fillTab(tab, selected, popup.equiv.get(item.a), code, guard, siteFor.get(item), popup.settings.autoFillMatch));
  const readView = () => ({ screen: 'vault', tabId, query: popup.query, searchModes: { ...popup.searchModes }, category: selectedCategory });
  let top, viewId, overview;
  const remember = () => { viewId = cacheView(readView, viewId); };
  const sections = h('div', { className: 'vault-sections main-scroll' });
  const search = vaultSearchField({
    value: popup.query, modes: popup.searchModes, results: sections,
    change: value => {
      popup.query = value;
      draw();
      remember();
    },
    keydown: e => e.key === 'Enter' && top && fillHere(top),
  });
  const offsets = new Map();
  const navigate = (key, returning = false) => {
    if (!returning) offsets.set(selectedCategory, sections.scrollTop);
    selectedCategory = key;
    popup.query = '';
    search.reset();
    draw(returning ? offsets.get(key) : 0);
    remember();
    search.input.focus();
  };
  const back = h('button', { type: 'button', className: 'vault-back',
    onclick: () => navigate(overview?.categories.get(selectedCategory)?.parent, true) }, t('back'));
  const all = h('button', { type: 'button', className: 'vault-all', onclick: () => navigate('all') }, t('allItems'));
  // Vault, cipher and access changes replace this view; searches can reuse the local permission reads.
  const shareAvailability = new WeakMap();
  let drawNumber = 0;
  const draw = (scroll = 0) => {
    clearListWork();
    const currentDraw = ++drawNumber, view = popup.viewVersion;
    const current = () => currentDraw === drawNumber && view === popup.viewVersion;
    const category = overview?.categories.get(selectedCategory);
    if (selectedCategory && overview && !category) {
      selectedCategory = undefined;
      popup.query = '';
      search.reset();
      remember();
    }
    const query = search.readQuery();
    back.hidden = !selectedCategory;
    all.hidden = !!selectedCategory || !!query.term;
    search.input.placeholder = search.input.ariaLabel = category && category.key !== 'all'
      ? t('vaultSearchIn', category.name) : t('searchAllLogins');
    sections.className = 'vault-sections main-scroll' + (!selectedCategory && !query.term ? ' vault-home' : '');
    top = null;
    const pending = [];
    const itemList = (items, enterTarget) => {
      const list = h('div', { className: 'list' });
      pending.push(loginRows(list, items, { enterTarget, tab, siteFor, topSite, fillHere,
        openCatalogItem: item => openCatalogItem(item).catch(e => status(errorText(e))) }));
      return list;
    };
    const section = (label, items, enterTarget, empty, children) => {
      return h('section', { className: 'vault-section', ariaLabel: label },
        h('h2', { className: 'section-heading' }, label, h('span', { className: 'section-count' }, String(items.length))),
        children?.length && categoryRows(children, navigate),
        items.length ? itemList(items, enterTarget) : !children?.length && h('p', { className: 'section-empty' }, empty));
    };
    // Bound storage reads and rendering across sections. Typing or switching tabs cancels queued rows.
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
    sections.scrollTop = 0;
    if (!query.term && !selectedCategory) {
      top = !query.operator ? here[0] : null;
      const groups = [];
      if (popup.pageUrl) groups.push(section(t('autofillSuggestions'), here, top, t('noSuggestions')));
      if (overview?.sections.length) groups.push(...home(overview.sections, itemList, navigate, () => draw(sections.scrollTop)));
      else groups.push(h('p', { className: 'section-empty' }, t(overview ? 'noVaultItems' : 'transferLoading')));
      sections.replaceChildren(...groups);
      appendBatch();
      sections.scrollTop = scroll;
      return;
    }
    if (!overview && selectedCategory) {
      sections.replaceChildren(h('p', { className: 'section-empty' }, t('transferLoading')));
      return;
    }
    if (!query.term) {
      sections.replaceChildren(section(category.name, category.items, null, t('noVaultItems'), category.children));
      appendBatch();
      sections.scrollTop = scroll;
      return;
    }
    search.filter(category?.items ?? overview?.active ?? popup.vault, query, items => {
      top = siteFor.has(items[0]) ? items[0] : null;
      sections.replaceChildren(section(t('searchResults'), items, top, t('noSearchMatches')));
      appendBatch();
    });
  };
  const result = h('p', { id: 'status', className: 'err', role: 'status' });
  const stillLocked = locked().length;
  const addItem = h('button', { id: 'vault-new', className: 'quiet', title: t('vaultNewItem'), ariaHasPopup: 'dialog',
    onclick: () => chooseNewItem(overview?.categories.get(selectedCategory)).catch(e => status(errorText(e))) }, t('newButton'));
  viewId = showMainTab('vault', [addItem, vaultSyncButton(result, true)], restored?.submitting ? undefined : readView,
    h('section', { id: 'pending-logins', className: 'pending-logins', hidden: true }),
    h('header', { className: 'vault-filter' }, back, search.element, all), search.feedback, result, sections,
    ...(stillLocked ? [h('footer', {}, h('button', { className: 'link', onclick: unlockView }, t('lockedCount', stillLocked)))] : []));
  draw();
  const before = popup.viewVersion;
  const report = e => { if (before === popup.viewVersion) status(errorText(e)); };
  const ready = readVaultCategories(report).then(results => {
    if (before !== popup.viewVersion) return;
    overview = results;
    const created = overview.categories.get(restored?.createdFolder);
    if (created?.parent) {
      selectedCategory = created.parent;
      remember();
    }
    draw(sections.scrollTop);
    if (created) {
      const row = [...sections.querySelectorAll('.vault-category')].find(button => button.dataset.category === created.key);
      row?.focus();
    }
  }).catch(report);
  search.input.focus();
  return Promise.all([refreshPendingBar(), ready]);
}

export { openCatalogItem, vaultSyncButton, vaultView };
