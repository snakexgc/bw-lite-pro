import { protocolError } from './crypto.js';

function invalid() {
  // The caller can display or log this error. Never attach the URI or setup key.
  throw protocolError('invalidTotpSecret', 'Bad TOTP secret');
}

function base32(value) {
  const grouped = value.replace(/\s/g, '');
  if (!/^[a-z2-7]+(?:-[a-z2-7]+)*={0,6}$/i.test(grouped)) invalid();
  const padded = grouped.replaceAll('-', '').toUpperCase();
  const key = padded.replace(/=+$/, '');
  // RFC 4648 permits omitted padding here. A partial byte must contain
  // fewer than five unused bits, all zero, or decoding would discard data.
  const unused = key.length * 5 % 8;
  const last = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(key.at(-1));
  if ((padded !== key && padded.length % 8) || unused >= 5 || (last & ((1 << unused) - 1))) invalid();
  return key;
}

function decode(value) {
  let text;
  try { text = decodeURIComponent(value); } catch { invalid(); }
  if (/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(text)) invalid();
  return text;
}

function parameters(query) {
  const params = new Map();
  for (const part of query.split('&')) {
    const separator = part.indexOf('=');
    if (separator < 1) invalid();
    const key = decode(part.slice(0, separator)).toLowerCase();
    if (!/^[a-z0-9_.-]+$/.test(key) || params.has(key)) invalid();
    const raw = part.slice(separator + 1);
    params.set(key, decode(key === 'issuer' ? raw.replaceAll('+', ' ') : raw));
  }
  if (params.has('counter') || params.has('encoder') || params.has('t0') ||
      (params.get('type') ?? 'totp').toLowerCase() !== 'totp') invalid();
  return params;
}

function number(value, max) {
  if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > max) invalid();
  return Number(value);
}

export function parseTotpInput(value, { qr = false } = {}) {
  if (typeof value !== 'string' || value.length > 8192) invalid();
  const input = value.trim();
  const uri = /^otpauth:\/\/totp\/([^/?#]*)\?([^#]+)$/i.exec(input);
  if (!uri) {
    if (qr) invalid();
    if (/^steam:\/\//i.test(input)) return { totp: 'steam://' + base32(input.slice(8)), name: 'Steam', username: '' };
    return { totp: base32(input), name: '', username: '' };
  }

  const params = parameters(uri[2]);
  const secret = base32(params.get('secret') ?? '');
  const algorithm = params.get('algorithm') ?? 'SHA1';
  if (!/^sha-?(1|256|512)$/i.test(algorithm)) invalid();
  const algo = algorithm.toUpperCase().replace('-', '');
  const digits = number(params.get('digits') ?? '6', 10);
  const period = number(params.get('period') ?? '30', 86400);

  const label = decode(uri[1]).trim();
  const colon = label.indexOf(':');
  const issuer = params.get('issuer')?.trim() || (colon < 0 ? '' : label.slice(0, colon).trim());
  const account = label.slice(colon + 1).trim();

  // Only persist settings needed to reproduce the code. The SDK expects SHA256
  // and SHA512 without hyphens. Keep labels, image URLs and other metadata out.
  let options = '';
  if (algo !== 'SHA1') options += '&algorithm=' + algo;
  if (digits !== 6) options += '&digits=' + digits;
  if (period !== 30) options += '&period=' + period;
  const totp = options ? 'otpauth://totp/TOTP?secret=' + secret + options : secret;
  return { totp, name: issuer || account, username: issuer ? account : '' };
}
