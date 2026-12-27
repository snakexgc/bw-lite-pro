import { hmac, protocolError } from './crypto.js';

function base32(s) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const ch of s.toUpperCase().replace(/[\s=-]/g, '')) {
    const v = A.indexOf(ch);
    if (v < 0) throw protocolError('invalidTotpSecret', 'Bad TOTP secret');
    bits += v.toString(2).padStart(5, '0');
  }
  return Uint8Array.from(bits.match(/.{8}/g) || [], (b) => parseInt(b, 2));
}

function parseTotp(secret, display) {
  if (typeof secret !== 'string' || !secret.trim()) throw protocolError('invalidTotpSecret', 'Bad TOTP secret');
  secret = secret.trim();
  let algo = 'SHA-1', digits = 6, period = 30;
  const steam = display && /^steam:\/\//i.test(secret);
  if (steam) secret = secret.slice(8);
  else if (/^otpauth:/i.test(secret)) {
    const url = new URL(secret);
    if (url.hostname.toLowerCase() !== 'totp') throw protocolError('invalidTotpSecret', 'Bad TOTP secret');
    const q = url.searchParams;
    secret = q.get('secret') || '';
    const algorithm = q.get('algorithm')?.toUpperCase() || 'SHA1';
    algo = { SHA1: 'SHA-1', 'SHA-1': 'SHA-1', SHA256: 'SHA-256', 'SHA-256': 'SHA-256', SHA512: 'SHA-512', 'SHA-512': 'SHA-512' }[algorithm];
    if (!algo) throw protocolError('unsupportedTotpAlgorithm', 'Unsupported TOTP algorithm');
    digits = q.has('digits') ? Number(q.get('digits')) : 6;
    period = q.has('period') ? Number(q.get('period')) : 30;
  }
  // Imported vaults can contain custom lengths and Steam Guard. Keep the
  // existing six/eight-digit contract for form filling and input validation.
  if (!(display ? Number.isInteger(digits) && digits >= 1 && digits <= 10 : [6, 8].includes(digits)))
    throw protocolError('unsupportedTotpDigits', 'Unsupported TOTP digits');
  if (!Number.isSafeInteger(period) || period <= 0 || period > 86400) throw protocolError('invalidTotpPeriod', 'Bad TOTP period');
  const key = base32(secret);
  if (!key.length) throw protocolError('invalidTotpSecret', 'Bad TOTP secret');
  return { key, algo, digits, period, steam };
}

async function codeAt({ key, algo, digits, steam }, step) {
  const counter = new Uint8Array(8);
  for (let t = step, i = 7; i >= 0; i--, t = Math.floor(t / 256)) counter[i] = t & 0xff;
  const h = await hmac(key, counter, algo);
  const o = h[h.length - 1] & 0xf;
  let n = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  if (steam) {
    const alphabet = '23456789BCDFGHJKMNPQRTVWXY';
    let code = '';
    for (let i = 0; i < 5; i++, n = Math.floor(n / alphabet.length)) code += alphabet[n % alphabet.length];
    return code;
  }
  return String(n % 10 ** digits).padStart(digits, '0');
}

async function totp(secret, now = Date.now()) {
  const options = parseTotp(secret, false), { period } = options;
  const code = await codeAt(options, Math.floor(now / 1000 / period));
  return { code, period, remaining: period - (Math.floor(now / 1000) % period) };
}

async function displayTotp(secret, now, includeNext) {
  const options = parseTotp(secret, true), { period } = options;
  const step = Math.floor(now / 1000 / period);
  const [code, next] = await Promise.all([codeAt(options, step), includeNext ? codeAt(options, step + 1) : undefined]);
  return { code, next, period, expires: (step + 1) * period };
}

export { displayTotp, totp };
