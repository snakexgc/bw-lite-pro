import { protocolError } from './crypto.js';

const protocolVersion = '2026.12.0';

function browserDevice() {
  const ua = globalThis.navigator?.userAgent ?? '';
  const brands = globalThis.navigator?.userAgentData?.brands ?? [];
  if (/ (?:Firefox|Gecko)\//.test(ua)) return { type: '3', name: 'Firefox' };
  if (brands.some(({ brand }) => brand === 'DuckDuckGo')) return { type: '27', name: 'DuckDuckGo' };
  if (globalThis.opr?.addons || globalThis.opera || / OPR\//.test(ua)) return { type: '4', name: 'Opera' };
  if (/ Edg\//.test(ua)) return { type: '5', name: 'Edge' };
  if (/ Vivaldi\//.test(ua)) return { type: '19', name: 'Vivaldi' };
  if (/ Chrome\//.test(ua) || !/ Safari\//.test(ua)) return { type: '2', name: 'Chrome' };
  return { type: '20', name: 'Safari' };
}

function vaultServerUrl(server) {
  const invalid = () => protocolError('invalidVaultServer', 'Enter a server URL without credentials, a query or a fragment');
  if (typeof server !== 'string' || !/^https?:\/\/[^/?#\\\s]/i.test(server.trim())
    || /[?#\\\u0000-\u001f\u007f]/u.test(server.trim())) throw invalid();
  let url;
  try { url = new URL(server.trim()); } catch { throw invalid(); }
  if (url.username || url.password) throw invalid();
  // URL canonicalizes IPv4 and IPv6 before the loopback test. DNS suffixes do not qualify.
  const host = url.hostname;
  const loopback = host === 'localhost' || host === 'localhost.' || host === '[::1]' || /^127(?:\.\d{1,3}){3}$/.test(host)
    || /^\[::ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4}\]$/.test(host);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback))
    throw protocolError('vaultRequiresHttps', 'Use HTTPS for a remote vault server');
  url.pathname = url.pathname.replace(/\/+$/, '');
  return url;
}

const cloudVaultDomain = base => /^https:\/\/vault\.(bitwarden\.(?:com|eu)|bitwarden-gov\.com)\/?$/.exec(base)?.[1];

function urls(server) {
  const base = vaultServerUrl(server).href.replace(/\/$/, '');
  const domain = cloudVaultDomain(base);
  if (domain) return { api: `https://api.${domain}`, identity: `https://identity.${domain}` };
  return { api: `${base}/api`, identity: `${base}/identity` };
}

export { browserDevice, cloudVaultDomain, protocolVersion, urls, vaultServerUrl };
