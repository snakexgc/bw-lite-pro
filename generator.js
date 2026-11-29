import { words } from './vendor/eff-wordlist.js';

export const generatorDefaults = Object.freeze({
  password: Object.freeze({ length: 15, uppercase: true, lowercase: true, digits: true, special: true,
    avoidAmbiguous: true, minDigits: 1, minSpecial: 1 }),
  passphrase: Object.freeze({ words: 6, separator: '-', capitalize: false, includeNumber: false }),
  username: Object.freeze({ type: 'word', capitalize: false, includeNumber: false,
    email: '', domain: '', aliasType: 'random', website: '' }),
});

function invalid(code = 'invalidOptions') {
  throw Object.assign(new RangeError(code), { code });
}

function integer(value, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) invalid();
  return value;
}

// Rejection sampling gives every integer below limit the same probability, even when
// counting possible 128-character passwords requires an integer larger than 2^53.
function randomBelow(limit) {
  if (limit === 1n) return 0n;
  const bits = (limit - 1n).toString(2).length;
  const bytes = new Uint8Array(Math.ceil(bits / 8));
  const mask = 255 >>> (bytes.length * 8 - bits);
  let value;
  do {
    crypto.getRandomValues(bytes);
    bytes[0] &= mask;
    value = 0n;
    for (const byte of bytes) value = (value << 8n) | BigInt(byte);
  } while (value >= limit);
  return value;
}

const index = length => Number(randomBelow(BigInt(length)));
const pick = values => values[index(values.length)];
const sum = values => values.reduce((total, value) => total + value, 0n);

// Weight each possible count of this character class by how many valid passwords it
// represents. For k characters there are C(length, k) choices of positions and size^k
// choices of characters, multiplied by the valid completions from the other classes.
function countWeights(length, group, completions) {
  const size = BigInt(group.chars.length);
  let arrangements = 1n;
  const weights = [];
  for (let k = 0; k <= length; k++) {
    weights.push(k < group.min ? 0n : arrangements * completions[length - k]);
    arrangements = arrangements * BigInt(length - k) * size / BigInt(k + 1);
  }
  return weights;
}

// Draw uniformly from the whole alphabet. Keeping only candidates that satisfy the
// minima leaves every valid string equally likely. Limit full-string retries so
// rare combinations still finish promptly using the exact counting sampler below.
function sampleCandidate(length, groups) {
  const alphabet = groups.map(group => group.chars).join('');
  const classAt = groups.flatMap((group, i) => Array(group.chars.length).fill(i));
  const cutoff = 256 - 256 % alphabet.length;
  const bytes = new Uint8Array(length + 16);
  let offset = bytes.length;
  for (let attempt = 0; attempt < 4; attempt++) {
    const counts = Array(groups.length).fill(0);
    let value = '';
    while (value.length < length) {
      if (offset === bytes.length) {
        crypto.getRandomValues(bytes);
        offset = 0;
      }
      const byte = bytes[offset++];
      if (byte >= cutoff) continue;
      const position = byte % alphabet.length;
      counts[classAt[position]]++;
      value += alphabet[position];
    }
    if (groups.every((group, i) => counts[i] >= group.min)) return value;
  }
  return null;
}

function password(o) {
  const length = integer(o.length, 5, 128);
  const lower = 'abcdefghijklmnopqrstuvwxyz';
  const groups = [];
  if (o.uppercase) groups.push({ chars: o.avoidAmbiguous ? 'ABCDEFGHJKLMNPQRSTUVWXYZ' : lower.toUpperCase(), min: 1 });
  if (o.lowercase) groups.push({ chars: o.avoidAmbiguous ? lower.replace('l', '') : lower, min: 1 });
  if (o.digits) groups.push({ chars: o.avoidAmbiguous ? '23456789' : '0123456789', min: integer(o.minDigits, 0, 9) });
  if (o.special) groups.push({ chars: '!@#$%^&*', min: integer(o.minSpecial, 0, 9) });
  if (!groups.length) invalid('noCharacters');
  if (groups.reduce((n, group) => n + group.min, 0) > length) invalid('passwordTooShort');

  const candidate = sampleCandidate(length, groups);
  if (candidate !== null) return candidate;

  // completions[i][n] counts valid n-character strings using only groups i onward.
  const completions = [];
  completions[groups.length] = [1n, ...Array(length).fill(0n)];
  for (let i = groups.length - 1; i > 0; i--) {
    completions[i] = Array.from({ length: length + 1 },
      (_, n) => sum(countWeights(n, groups[i], completions[i + 1])));
  }
  const result = [];
  for (const [i, group] of groups.entries()) {
    const weights = countWeights(length - result.length, group, completions[i + 1]);
    let ticket = randomBelow(sum(weights));
    let count = 0;
    while (ticket >= weights[count]) {
      ticket -= weights[count];
      count++;
    }
    for (let n = 0; n < count; n++) result.push(pick(group.chars));
  }
  for (let i = result.length - 1; i > 0; i--) {
    const other = index(i + 1);
    [result[i], result[other]] = [result[other], result[i]];
  }
  return result.join('');
}

function randomWord(capitalize) {
  const word = pick(words);
  return capitalize ? word[0].toUpperCase() + word.slice(1) : word;
}

function passphrase(o) {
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

function username(o) {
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

function activePolicies(policies) {
  return policies.filter(p => p?.type === 2 && p.enabled === true).map(p => p.data || {});
}

export function requiredPasswordType(policies) {
  const types = activePolicies(policies).map(p => p.overridePasswordType);
  return types.includes('password') ? 'password' : types.includes('passphrase') ? 'passphrase' : null;
}

export function policyMinimums(mode, policies) {
  const rows = activePolicies(policies);
  if (mode === 'username' || !rows.length) return {};
  const minimum = key => Math.max(0, ...rows.map(p => p[key] ?? 0));
  const required = key => rows.some(p => p[key] === true);
  if (mode === 'passphrase') return { words: minimum('minNumberWords'),
    capitalize: required('capitalize'), includeNumber: required('includeNumber') };
  const minDigits = Math.max(minimum('minNumbers'), Number(required('useNumbers')));
  const minSpecial = Math.max(minimum('minSpecial'), Number(required('useSpecial')));
  const uppercase = required('useUpper'), lowercase = required('useLower');
  return { length: Math.max(minimum('minLength'), minDigits + minSpecial + Number(uppercase) + Number(lowercase)),
    uppercase, lowercase, digits: minDigits > 0, special: minSpecial > 0, minDigits, minSpecial };
}

export function applyMinimums(options, limits) {
  const result = { ...options };
  for (const [key, value] of Object.entries(limits)) {
    if (typeof value === 'number' && value > 0) result[key] = Math.max(result[key], value);
    if (value === true) result[key] = true;
  }
  if (limits.length > 0) {
    const requiredCharacters = Number(result.uppercase) + Number(result.lowercase)
      + (result.digits ? result.minDigits : 0) + (result.special ? result.minSpecial : 0);
    result.length = Math.max(result.length, requiredCharacters);
  }
  return result;
}

export function generate(mode, options = {}, policies = []) {
  if (!Object.hasOwn(generatorDefaults, mode) || !options || typeof options !== 'object') invalid();
  const defaults = generatorDefaults[mode];
  const forced = requiredPasswordType(policies);
  if (forced && mode !== 'username' && mode !== forced) invalid('generatorPolicy');
  const o = applyMinimums({ ...defaults, ...options }, policyMinimums(mode, policies));
  for (const [key, value] of Object.entries(defaults)) {
    if (typeof value === 'boolean' && typeof o[key] !== 'boolean') invalid();
  }
  if (mode === 'password') return password(o);
  if (mode === 'passphrase') return passphrase(o);
  return username(o);
}
