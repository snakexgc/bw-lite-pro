import { copy, h, run, status, title } from './dom.js';
import { errorText, t } from '../i18n/messages.js';
import { acct, byName, keyIsCurrent, locked, rank, unlocked } from './accounts.js';
import { syncAll } from './vault-sync.js';
import { catalogFields, catalogRow } from '../vault/catalog-view.js';
import { editView, openEdit, repromptView } from './vault-editor.js';
import { local, popup } from './state.js';
import { catalogDetail, catalogItems, invalidateCatalog } from '../vault/item-catalog.js';
import { readLoginOptions } from '../login-options.js';
import { clearListWork, showMainTab, showView } from './navigation.js';
import { passkeyView } from './passkeys.js';
import { fillTab, loginsBySite } from '../autofill.js';
import { fill, reviewManualFill, totpButton } from './autofill.js';
import { loadItem } from './vault-actions.js';
import { unlockView } from './account-views.js';
import { refreshPendingBar } from './pending-saves.js';
import { itemShareButton, prepareItemShares } from './item-share.js';
import { matchVaultSearch, parseVaultQuery, vaultSearchValues } from '../vault/search.js';
import { runVaultRegex, vaultSearchField } from './search-field.js';

// One color per vault, by its place in the vault order.
const COLORS = ['#4f9dff', '#f0a03c', '#3fbf7f', '#c678dd', '#e5605a'];
let selectedVaultGroup = 'active';

const vaultTag = (id) => h('span', { className: 'vault', title: t('vault') }, h('i', { style: `background: ${COLORS[rank(id) % COLORS.length]}` }), h('span', {}, acct(id)?.label));

function vaultSyncTitle() {
  const last = Math.min(...unlocked().map(a => a.lastSync || 0));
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
      return run(button, err, syncAll).finally(() => {
        button.textContent = label;
        button.title = vaultSyncTitle();
      });
    },
  }, label);
  return button;
}

function websiteHref(uri) {
  // A bare hostname may include a port. Other URI schemes and relative paths are display-only.
  const web = /^https?:\/\//i.test(uri);
  if (!web && !/^(?:\[[\da-f:.]+\]|[^:/?#@\s\\]+)(?::\d+)?(?:[/?#]|$)/i.test(uri)) return null;
  try {
    const address = new URL(web ? uri : `https://${uri}`);
    return /^\.+$/.test(address.hostname) ? null : address.href;
  } catch { return null; }
}

function loginSites(item) {
  const sites = new Map();
  item.uris.forEach((raw, n) => {
    const uri = raw.trim();
    if (uri && !sites.get(uri)) sites.set(uri, item.m?.[n] === 4 ? null : websiteHref(uri));
  });
  return [...sites];
}

function loginCard(item, sites, mixed) {
  const name = typeof item.name === 'string' ? item.name.trim() : '';
  const lines = sites.map(([uri, href]) => {
    const label = href && t('openWebsite', href);
    return h('div', { className: 'login-site' },
      h('span', { className: 'login-uri', title: uri }, uri),
      href && h('a', { className: 'open-website', href, target: '_blank', rel: 'noopener noreferrer', title: label, ariaLabel: label }));
  });
  return h('section', { className: 'login-card', ariaLabel: name || sites[0]?.[0] || item.username || t('noName') },
    mixed && vaultTag(item.a),
    name && h('h2', { className: 'login-name' }, name),
    ...lines);
}

function* loginRows(list, items, row) {
  const mixed = items.some(i => i.a !== items[0].a);
  const cards = new Map();
  for (const item of items) {
    yield { item, append(share) {
      if (item.group) {
        list.append(catalogRow(h, item, i => openCatalogItem(i).catch(e => status(errorText(e))), mixed && vaultTag(item.a), share));
        return;
      }
      const sites = loginSites(item);
      const key = JSON.stringify([item.a, item.name, [...sites].sort()]);
      let card = cards.get(key);
      if (!card) {
        card = loginCard(item, sites, mixed);
        cards.set(key, card);
        list.append(card);
      } else card.className = 'login-card login-group';
      card.append(row(item, share));
    } };
  }
}

async function openCatalogItem(item, verified = false) {
  if (item.reprompt && !verified) return repromptView(item, () => openCatalogItem(item, true));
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
  showView(title(item.name || t('noName')), catalogFields(h, item, detail, locations, current),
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
}

function vaultView() {
  if (popup.passkeyRequest) return passkeyView();
  popup.saveOffer = null;
  ++popup.reviewRead;
  const multi = popup.accounts.length > 1;
  const siteFor = loginsBySite(popup.vault, popup.tabSites, i => popup.equiv.get(i.a), rank, popup.settings.used);
  const here = [...siteFor.keys()];
  const topSite = popup.pageUrl?.startsWith('https://') && popup.tabSites.find(site => site.frameId === 0 && site.href === popup.pageUrl);
  const fillHere = item => fill(item, (selected, code, guard) => fillTab(popup.tab.id, selected, popup.equiv.get(item.a), code, guard, siteFor.get(item)));
  let top;
  const search = vaultSearchField(popup.query, popup.searchModes, value => {
    popup.query = value;
    draw();
  }, () => top && fillHere(top));
  const q = search.input;
  const searchFeedback = h('p', { id: 'vault-search-feedback', className: 'search-feedback err', role: 'status' });
  q.setAttribute('aria-describedby', searchFeedback.id);
  const sections = h('div', { className: 'vault-sections main-scroll' });
  let catalog = [];
  // Vault, cipher and access changes replace this view; searches can reuse the local permission reads.
  const shareAvailability = new WeakMap();
  const group = h('select', { ariaLabel: t('vault'), onchange: () => { selectedVaultGroup = group.value; draw(); } },
    ['active', 'archive', 'trash'].map((value, i) => h('option', { value, selected: value === selectedVaultGroup }, t(['allItems', 'archivedItems', 'trash'][i]))));
  const quiet = (text, title, onclick) => h('button', { className: 'quiet', title, onclick }, text);
  const row = (i, enterTarget, share) => h('div', { className: 'row login-account' },
    h('div', { className: 'info login-identity' },
      h('span', { className: 'login-username', title: i.username }, i.username || t('noUsername')),
      i.favorite && h('span', { title: t('rvFavorite'), ariaLabel: t('rvFavorite') }, '★')),
    h('div', { className: 'actions' },
      (siteFor.has(i) || (topSite && i.viewPassword !== false)) && h('button', {
        className: 'login-fill', title: i === enterTarget ? t('fillEnter') : t('fill'),
        onclick: e => siteFor.has(i) ? fillHere(i) : reviewManualFill(i, topSite, e.currentTarget).catch(e => status(errorText(e))),
      }, t('fill')),
      i.username && quiet(t('userButton'), t('copyUsername'), (e) => copy(e.target, i.username)),
      i.hasPassword && i.viewPassword !== false && quiet(t('passwordButton'), t('copyPassword'), e => {
        const button = e.currentTarget;
        const copyPassword = async () => copy(button, (await loadItem(i, 'password')).password);
        return i.reprompt ? repromptView(i, () => copyPassword().then(() => status(t('passwordCopied'))))
          : copyPassword().catch(error => status(errorText(error)));
      }),
      quiet(t('editButton'), t('edit'), () => openEdit(i).catch((e) => status(errorText(e)))), share),
    siteFor.has(i) && new URL(siteFor.get(i).href).origin !== new URL(popup.pageUrl).origin
      && h('small', { className: 'login-frame-host' }, new URL(siteFor.get(i).href).host),
    (i.hasTotp || i.passkeys?.length || i.note) && h('small', { className: 'login-meta' },
      i.hasTotp && totpButton(i), i.passkeys?.length && h('span', {}, t('passkey')),
      i.note && h('button', { className: 'quiet tag', title: t('openNote'), onclick: () => openEdit(i).catch((e) => status(errorText(e))) }, t('note'))));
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
      pending.push(loginRows(list, items, (i, share) => row(i, enterTarget, share)));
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
  showMainTab('vault', [quiet(t('newButton'), t('addLogin'), () => editView(null).catch(e => status(errorText(e)))), vaultSyncButton(result, true)],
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

export { loginSites, openCatalogItem, vaultSyncButton, vaultTag, vaultView };
