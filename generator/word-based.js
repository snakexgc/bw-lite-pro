import { words } from '../vendor/eff-wordlist.js';
import { integer, invalid } from './options.js';
import { index, pick } from './random.js';

function randomWord(capitalize) {
  const word = pick(words);
  return capitalize ? word[0].toUpperCase() + word.slice(1) : word;
}

export function passphrase(o) {
  const count = integer(o.words, 3, 20);
  if (typeof o.separator !== 'string' || o.separator.length > 1) invalid();
  const parts = Array.from({ length: count }, () => randomWord(o.capitalize));
  if (o.includeNumber) parts[index(count)] += index(10);
  return parts.join(o.separator);
}

function domainName(value, error) {
  if (!value || /[\s/\\@?#:%]/u.test(value)) invalid(error);
  let host;
  try { host = new URL('https://' + value).hostname; } catch { invalid(error); }
  const label = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
  if (host.length > 253 || !host.split('.').every(part => label.test(part))) invalid(error);
  return host;
}

function websiteAlias(website) {
  const text = typeof website === 'string' ? website.trim() : '';
  if (!text || /^[/.?#]/.test(text) || /[\s\\]/u.test(text)) invalid('invalidWebsite');
  let url;
  try { url = new URL(text.includes('://') ? text : 'https://' + text); } catch { invalid('invalidWebsite'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) invalid('invalidWebsite');
  return domainName(url.hostname, 'invalidWebsite');
}

export function username(o) {
  if (o.type === 'word') {
    const word = randomWord(o.capitalize);
    return o.includeNumber ? word + String(index(10000)).padStart(4, '0') : word;
  }
  if (!['plus', 'catchall'].includes(o.type) || !['random', 'website'].includes(o.aliasType)) invalid();
  const tag = o.aliasType === 'website' ? websiteAlias(o.website)
    : Array.from({ length: 8 }, () => pick('abcdefghijklmnopqrstuvwxyz0123456789')).join('');
  if (tag.length > 64) invalid('invalidWebsite');
  if (o.type === 'catchall') {
    const domain = domainName(typeof o.domain === 'string' ? o.domain.trim().replace(/^@/, '') : '', 'invalidDomain');
    if (tag.length + 1 + domain.length > 254) invalid('invalidDomain');
    return tag + '@' + domain;
  }
  const email = typeof o.email === 'string' ? o.email.trim() : '';
  const parts = email.split('@');
  if (parts.length !== 2 || !/^[\w!#$%&'*+\-/=?^_`{|}~]+(?:\.[\w!#$%&'*+\-/=?^_`{|}~]+)*$/.test(parts[0])) invalid('invalidEmail');
  const domain = domainName(parts[1], 'invalidEmail');
  const local = parts[0] + (parts[0].includes('+') ? '' : '+') + tag;
  if (local.length > 64 || local.length + 1 + domain.length > 254) invalid('invalidEmail');
  return local + '@' + domain;
}
