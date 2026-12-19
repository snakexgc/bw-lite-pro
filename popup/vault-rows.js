import { errorText, t } from '../i18n/messages.js';
import { catalogRow } from '../vault/catalog-view.js';
import { acct, rank } from './accounts.js';
import { reviewManualFill, totpButton } from './autofill.js';
import { copy, h, status } from './dom.js';
import { openEdit, repromptView } from './vault-editor.js';
import { loadItem } from './vault-actions.js';

// One color per vault, by its place in the vault order.
const COLORS = ['#4f9dff', '#f0a03c', '#3fbf7f', '#c678dd', '#e5605a'];
const vaultTag = (id) => h('span', { className: 'vault', title: t('vault') }, h('i', { style: `background: ${COLORS[rank(id) % COLORS.length]}` }), h('span', {}, acct(id)?.label));

const quiet = (text, title, onclick) => h('button', { className: 'quiet', title, onclick }, text);

function loginRow(i, share, { enterTarget, tab, siteFor, topSite, fillHere }) {
  const destination = siteFor.has(i) && new URL(siteFor.get(i).href);
  return h('div', { className: 'row login-account' },
    h('div', { className: 'info login-identity' },
      h('span', { className: 'login-username', title: i.username }, i.username || t('noUsername')),
      i.favorite && h('span', { title: t('rvFavorite'), ariaLabel: t('rvFavorite') }, '★')),
    h('div', { className: 'actions' },
      (siteFor.has(i) || (topSite && i.viewPassword !== false)) && h('button', {
        className: 'login-fill', title: i === enterTarget ? t('fillEnter') : t('fill'),
        onclick: e => siteFor.has(i) ? fillHere(i) : reviewManualFill(i, tab, topSite, e.currentTarget).catch(e => status(errorText(e))),
      }, t('fill')),
      i.username && quiet(t('userButton'), t('copyUsername'), (e) => copy(e.target, i.username)),
      i.hasPassword && i.viewPassword !== false && quiet(t('passwordButton'), t('copyPassword'), e => {
        const button = e.currentTarget;
        const copyPassword = async () => copy(button, (await loadItem(i, 'password')).password);
        return i.reprompt ? repromptView(i, () => copyPassword().then(() => status(t('passwordCopied'))))
          : copyPassword().catch(error => status(errorText(error)));
      }),
      quiet(t('editButton'), t('edit'), () => openEdit(i).catch((e) => status(errorText(e)))), share),
    destination && (destination.protocol === 'http:' || destination.origin !== new URL(tab.url).origin)
      && h('small', { className: 'login-frame-host' }, destination.protocol === 'http:' ? destination.origin : destination.host),
    (i.hasTotp || i.passkeys?.length || i.note) && h('small', { className: 'login-meta' },
      i.hasTotp && totpButton(i), i.passkeys?.length && h('span', {}, t('passkey')),
      i.note && h('button', { className: 'quiet tag', title: t('openNote'), onclick: () => openEdit(i).catch((e) => status(errorText(e))) }, t('note'))));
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

function* loginRows(list, items, { openCatalogItem, ...fill }) {
  const mixed = items.some(i => i.a !== items[0].a);
  const cards = new Map();
  for (const item of items) {
    yield { item, append(share) {
      if (item.group) {
        list.append(catalogRow(h, item, openCatalogItem, mixed && vaultTag(item.a), share));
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
      card.append(loginRow(item, share, fill));
    } };
  }
}

export { loginRows, loginSites, vaultTag };
