import { PUBLIC_SUFFIX_LIST } from '../vendor/public_suffix_list.js';

// The list includes ICANN and private suffixes (for example github.io and pages.dev).
const psl = (() => {
  const exact = new Set(), wildcard = new Set(), exception = new Set();
  const idna = (rule) => {
    const prefix = rule.startsWith('!') ? '!' : rule.startsWith('*.') ? '*.' : '';
    const body = rule.slice(prefix === '!' ? 1 : prefix === '*.' ? 2 : 0);
    try { return `${prefix}${new URL(`https://${body}`).hostname.toLowerCase().replace(/\.$/, '')}`; } catch { return rule.toLowerCase(); }
  };
  for (const raw of PUBLIC_SUFFIX_LIST.split(/\s+/)) {
    if (!raw || raw.startsWith('//')) continue;
    const rule = idna(raw);
    if (rule[0] === '!') exception.add(rule.slice(1));
    else if (rule.startsWith('*.')) wildcard.add(rule.slice(2));
    else exact.add(rule);
  }
  return { exact, wildcard, exception };
})();

const normalizeHost = (host) => {
  let value = String(host || '').trim();
  try {
    // URL.hostname applies IDNA (for example bücher.de -> xn--bcher-kva.de)
    // consistently for both saved URIs and page origins.
    if (value && !value.includes('/') && !value.startsWith('[')) value = new URL(`https://${value}`).hostname;
  } catch {}
  return value.toLowerCase().replace(/\.$/, '');
};

const ipHost = (host) => /^[\d.]+$/.test(host) || host.includes(':');

const suffixLength = (host) => {
  const labels = normalizeHost(host).split('.');
  let best = 1;
  for (let i = 0; i < labels.length; i++) {
    const rule = labels.slice(i).join('.');
    if (psl.exception.has(rule)) return labels.length - i - 1;
    if (psl.exact.has(rule)) best = Math.max(best, labels.length - i);
    if (i > 0 && psl.wildcard.has(labels.slice(i).join('.'))) best = Math.max(best, labels.length - i + 1);
  }
  return best;
};

function isPublicSuffix(host) {
  host = normalizeHost(host);
  return !!host && !ipHost(host) && host.split('.').length === suffixLength(host);
}

// Unlike suffixLength's implicit wildcard, this excludes unknown and local suffixes.
export function hasKnownTld(host) {
  const tld = host.slice(host.lastIndexOf('.') + 1);
  return psl.exact.has(tld) || psl.wildcard.has(tld);
}

// WebAuthn related origins (L3 5.11.1): may `origin` use an rpId whose /.well-known/webauthn returned `json`?
// Like Chrome, only the first 5 distinct registrable-domain labels in the list count.
function relatedOrigin(json, origin) {
  if (!Array.isArray(json?.origins) || !json.origins.every(candidate => typeof candidate === 'string')) return false;
  const seen = new Set();
  for (const o of json.origins) {
    let u;
    try { u = new URL(o); } catch { continue; }
    const host = normalizeHost(u.hostname);
    if (!host || ipHost(host) || isPublicSuffix(host)) continue;
    const label = baseDomain(host).split('.')[0];
    if (seen.size >= 5 && !seen.has(label)) continue;
    if (o === origin) return true;
    seen.add(label);
  }
  return false;
}

function baseDomain(host) {
  host = normalizeHost(host);
  if (!host || ipHost(host)) return host;
  const p = host.split('.'), suffix = suffixLength(host);
  return p.length <= suffix ? host : p.slice(-(suffix + 1)).join('.');
}

export { baseDomain, isPublicSuffix, normalizeHost, relatedOrigin };
