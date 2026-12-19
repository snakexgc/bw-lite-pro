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

const autoFillMatchModes = ['domain', 'hostname', 'host', 'hostPath'];
const normalizeAutoFillMatch = value => autoFillMatchModes.includes(value) ? value : 'host';

// Keep the rest of a literal URI intact, including schemes inside query parameters.
const fillAddress = uri => uri.replace(/^https?:\/\//i, 'https://');

function matchesHost(saved, page, mode) {
  return saved.hostname === page.hostname && (mode === 'hostname' || saved.port === page.port)
    && (mode !== 'hostPath' || saved.pathname === page.pathname);
}

// Only an unset URI rule inherits the preference. In particular, 0 explicitly
// requests base-domain matching, including the account's equivalent domains.
function matches(item, url, equiv, mode, address = fillAddress) {
  if (!item || !Array.isArray(item.uris)) return false;
  let page;
  try { page = new URL(url); } catch { return false; }
  return item.uris.some((u, n) => {
    try {
      const rule = item.m?.[n] ?? normalizeAutoFillMatch(mode);
      switch (rule) {
        case 'domain':
        case 0: {
          // The official browser client excludes Google Apps Script from domain matches.
          if (normalizeHost(page.hostname) === 'script.google.com') return false;
          const site = baseDomain(page.hostname), d = domainOf(u);
          return !!d && (d === site || !!equiv?.get(site)?.has(d));
        }
        case 'hostname':
        case 'hostPath':
        case 'host':
        case 1: return matchesHost(toURL(u), page, rule);
        case 2: return address(url).startsWith(address(u));
        case 3: return address(url) === address(u);
        case 4: return new RegExp(u, 'i').test(url);
        default: return false;
      }
    } catch {
      return false;
    }
  });
}

// Login updates and passkey creation still use the vault's literal URI rules.
const matchesForSave = (item, url, equiv) => matches(item, url, equiv, 'domain', uri => uri);

// Return the saved address that best explains why the field menu matched.
function bestMatchingUri(item, page, equiv, mode) {
  const domain = baseDomain(page.hostname);
  let best;
  for (const [index, uri] of item.uris.entries()) {
    const strategy = item.m?.[index];
    if (!matches({ uris: [uri], m: [strategy] }, page.href, equiv, mode)) continue;
    best ??= { uri, strength: 0 };
    if (strategy === 4) continue;
    let saved;
    try { saved = toURL(uri); } catch { continue; }
    if (!/^https?:$/.test(saved.protocol)) continue;
    if (fillAddress(saved.href) === fillAddress(page.href)) return { uri, strength: 6 };
    let strength = 0;
    if (saved.host === page.host) {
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

// Only the receiving page must use HTTPS for unattended fill. A saved URI
// rule can narrow the global setting's scope further.
function matchesAutoFill(item, page, mode) {
  if (page.protocol !== 'https:' || !Array.isArray(item?.uris)) return false;
  const domain = mode === 'domain' && baseDomain(page.hostname);
  return item.uris.some((uri, index) => {
    const strategy = item.m?.[index];
    if (strategy === 5) return false;
    let saved;
    try { saved = toURL(uri); } catch { return false; }
    if (!/^https?:$/.test(saved.protocol)) return false;
    if (domain ? baseDomain(saved.hostname) !== domain : !matchesHost(saved, page, mode)) return false;
    if (strategy == null && mode !== 'domain') return true;
    return matches({ uris: [uri], m: [strategy] }, page.href, null, mode);
  });
}

// Shortcuts and OTP previews must wait for a user selection before sending HTTPS credentials to HTTP.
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
      // A narrower suggestion preference must never relax the HTTPS downgrade check.
      return saved.protocol === 'https:' && (saved.hostname === page.hostname || matches({ uris: [uri], m: [strategy] }, page.href, equiv, 'domain'));
    } catch { return false; }
  });
}

// The logins for a page, best first: last used (used: {'account:cipher': time}), then vault order (rank).
const forSite = (items, url, equiv, rank, used = {}, mode) => (Array.isArray(items) ? items : [])
  .filter(i => matches(i, url, typeof equiv === 'function' ? equiv(i) : equiv, mode))
  .sort((x, y) => (used[`${y.a}:${y.id}`] || 0) - (used[`${x.a}:${x.id}`] || 0) || rank(x.a) - rank(y.a));

export { allowsFillTransport, bestMatchingUri, domainOf, equivalents, forSite, matches, matchesAutoFill, matchesForSave, normalizeAutoFillMatch };
