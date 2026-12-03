import { baseDomain, normalizeHost } from '../platform/domains.js';

const toURL = (u) => new URL(/^[a-z][\w+.-]*:\/\//i.test(u) ? u : `https://${u}`);

function domainOf(u) {
  try {
    return baseDomain(toURL(u).hostname);
  } catch {
    return null;
  }
}

// groups: lists of domains the server treats as one site (sync.domains). Returns domain -> every domain it equals.
function equivalents(groups) {
  const parent = new Map();
  const find = (x) => {
    if (!parent.has(x)) parent.set(x, x);
    while (parent.get(x) !== x) {
      parent.set(x, parent.get(parent.get(x)));
      x = parent.get(x);
    }
    return x;
  };
  const union = (a, b) => {
    a = find(a); b = find(b);
    if (a !== b) parent.set(b, a);
  };
  for (const group of groups || []) {
    if (!Array.isArray(group)) continue;
    const domains = group.map(domainOf).filter(Boolean);
    for (const d of domains) find(d);
    for (const d of domains.slice(1)) union(domains[0], d);
  }
  const components = new Map();
  for (const d of parent.keys()) {
    const root = find(d), set = components.get(root) || new Set();
    set.add(d); components.set(root, set);
  }
  const out = new Map();
  for (const set of components.values()) for (const d of set) out.set(d, set);
  return out;
}

// Per saved URI, its match type as in Bitwarden: null/0 base domain (or an equivalent one), 1 host (with port),
// 2 starts with, 3 exact, 4 regular expression, 5 never.
function matches(item, url, equiv) {
  if (!item || !Array.isArray(item.uris)) return false;
  let page;
  try { page = new URL(url); } catch { return false; }
  const site = baseDomain(page.hostname);
  return item.uris.some((u, n) => {
    try {
      switch (item.m?.[n] ?? 0) {
        case 0: {
          // The official browser client excludes Google Apps Script from domain matches.
          if (normalizeHost(page.hostname) === 'script.google.com') return false;
          const d = domainOf(u);
          return !!d && (d === site || !!equiv?.get(site)?.has(d));
        }
        case 1: return toURL(u).host === page.host;
        case 2: return url.startsWith(u);
        case 3: return url === u;
        case 4: return new RegExp(u, 'i').test(url);
        default: return false;
      }
    } catch {
      return false;
    }
  });
}

// Return the saved address that best explains why the field menu matched.
function bestMatchingUri(item, page, equiv) {
  const domain = baseDomain(page.hostname);
  let best;
  for (const [index, uri] of item.uris.entries()) {
    const strategy = item.m?.[index];
    if (!matches({ uris: [uri], m: [strategy] }, page.href, equiv)) continue;
    best ??= { uri, strength: 0 };
    if (strategy === 4) continue;
    let saved;
    try { saved = toURL(uri); } catch { continue; }
    if (!/^https?:$/.test(saved.protocol)) continue;
    if (saved.href === page.href) return { uri, strength: 6 };
    let strength = 0;
    if (saved.origin === page.origin) {
      const path = saved.pathname;
      const prefix = path !== '/' && page.pathname.startsWith(path.endsWith('/') ? path : `${path}/`);
      strength = path === page.pathname ? 5 : prefix ? 4 : 3;
    } else if (saved.hostname === page.hostname) {
      strength = 2;
    } else if (baseDomain(saved.hostname) === domain) {
      strength = 1;
    }
    if (strength > best.strength) best = { uri, strength };
  }
  return best;
}

const autoFillMatchModes = ['domain', 'hostname', 'host', 'hostPath'];

const normalizeAutoFillMatch = value => autoFillMatchModes.includes(value) ? value : 'host';

// Page-load autofill requires a concrete saved HTTPS address. The global
// setting defines its scope, and an explicit per-URI rule can narrow it further.
function matchesAutoFill(item, page, mode) {
  if (page.protocol !== 'https:' || !Array.isArray(item?.uris)) return false;
  const domain = mode === 'domain' && baseDomain(page.hostname);
  return item.uris.some((uri, index) => {
    const strategy = item.m?.[index];
    if (strategy === 5) return false;
    let saved;
    try { saved = toURL(uri); } catch { return false; }
    if (saved.protocol !== 'https:') return false;
    if (domain ? baseDomain(saved.hostname) !== domain : saved.hostname !== page.hostname) return false;
    if (!domain && mode !== 'hostname' && saved.port !== page.port) return false;
    if (mode === 'hostPath' && saved.pathname !== page.pathname) return false;
    if (strategy == null && mode !== 'domain') return true;
    return matches({ uris: [uri], m: [strategy] }, page.href);
  });
}

// A domain or host match may cover HTTP even when the entry was saved for HTTPS.
function allowsFillTransport(item, href, equiv) {
  let page;
  try { page = new URL(href); } catch { return false; }
  if (page.protocol !== 'http:') return page.protocol === 'https:';
  page.protocol = 'https:';
  return !item.uris.some((uri, index) => {
    const strategy = item.m?.[index];
    if (strategy === 5) return false;
    try {
      const saved = toURL(uri);
      return saved.protocol === 'https:' && (saved.hostname === page.hostname || matches({ uris: [uri], m: [strategy] }, page.href, equiv));
    } catch { return false; }
  });
}

// The logins for a page, best first: last used (used: {'account:cipher': time}), then vault order (rank).
const forSite = (items, url, equiv, rank, used = {}) => (Array.isArray(items) ? items : []).filter((i) => matches(i, url, typeof equiv === 'function' ? equiv(i) : equiv))
  .sort((x, y) => (used[`${y.a}:${y.id}`] || 0) - (used[`${x.a}:${x.id}`] || 0) || rank(x.a) - rank(y.a));

export { allowsFillTransport, bestMatchingUri, domainOf, equivalents, forSite, matches, matchesAutoFill, normalizeAutoFillMatch };
