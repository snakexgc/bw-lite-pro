import { hasKnownTld } from './domains.js';
import { cloudVaultDomain, vaultServerUrl } from './environment.js';

function websiteHost(value) {
  const web = /^https?:\/\//i.test(value);
  if (!web && !/^[^:/?#@\s\\]+(?::\d+)?(?:[/?#]|$)/.test(value)) return;
  try {
    const url = new URL(web ? value : 'https://' + value);
    const host = url.hostname.replace(/\.$/, '');
    if (url.username || url.password || !host.includes('.') || host.length > 253 || !hasKnownTld(host)
        || /\.(onion|i2p|arpa)$/.test(host)) return;
    if (host.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return host;
  } catch { /* Invalid addresses use the local globe. */ }
}

function loginHost({ uris, m, name }) {
  for (const [index, uri] of uris.entries()) {
    if (m?.[index] === 4) continue; // A regular expression isn't a website.
    const host = websiteHost(uri.trim());
    if (host) return host;
  }
  // Some authenticator-only logins have a domain as their entire name and no URI.
  if (!uris.length && /^[\p{L}\p{M}\p{N}.-]+$/u.test(name.trim())) return websiteHost(name.trim());
}

export function websiteIconUrl(server, item) {
  const host = loginHost(item);
  if (!host) return;
  try {
    const base = vaultServerUrl(server).href.replace(/\/$/, '');
    const domain = cloudVaultDomain(base);
    const icons = domain ? 'https://icons.' + (domain === 'bitwarden.com' ? 'bitwarden.net' : domain) : base + '/icons';
    return `${icons}/${host}/icon.png`;
  } catch { /* Offline vault with an unsupported server URL. */ }
}
