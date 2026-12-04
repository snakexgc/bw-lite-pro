import { kdfSalt } from '../auth/prelogin.js';
import { decryptCoseValue, encryptCoseValue, isVaultKey } from './cose.js';

const subtle = crypto.subtle, te = new TextEncoder(), td = new TextDecoder();

function protocolError(messageId, message, ...messageArgs) {
  return Object.assign(new Error(message), { messageId, messageArgs });
}

const b64 = (buf) => {
  const a = new Uint8Array(buf);
  if (a.toBase64) return a.toBase64();
  let s = '';
  for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode(...a.subarray(i, i + 0x8000));
  return btoa(s);
};

const unb64 = (s) => {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(s);
  const bin = atob(s), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

const concat = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };

const sha256 = async (data) => new Uint8Array(await subtle.digest('SHA-256', typeof data === 'string' ? te.encode(data) : data));

const hmac = async (key, data, hash = 'SHA-256') =>
  new Uint8Array(await subtle.sign('HMAC', await subtle.importKey('raw', key, { name: 'HMAC', hash }, false, ['sign']), data));

async function makeMasterKey(password, email, kdf) {
  const salt = te.encode(kdfSalt(kdf, email));
  if (kdf.kdf === 0) {
    const k = await subtle.importKey('raw', te.encode(password), 'PBKDF2', false, ['deriveBits']);
    return new Uint8Array(await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: kdf.kdfIterations }, k, 256));
  }
  if (kdf.kdf === 1) {
    if (!globalThis.hashwasm) { // loaded on demand so PBKDF2 accounts never pay for it
      const src = new URL('../vendor/argon2.umd.min.js', import.meta.url).href;
      await new Promise((resolve, reject) =>
        document.head.append(Object.assign(document.createElement('script'), { src, onload: resolve, onerror: reject })));
    }
    return globalThis.hashwasm.argon2id({
      password, salt: await sha256(salt), iterations: kdf.kdfIterations, memorySize: kdf.kdfMemory * 1024,
      parallelism: kdf.kdfParallelism, hashLength: 32, outputType: 'binary',
    });
  }
  throw protocolError('unsupportedKdf', `Unsupported KDF ${kdf.kdf}`, kdf.kdf);
}

async function passwordHash(masterKey, password) {
  const k = await subtle.importKey('raw', masterKey, 'PBKDF2', false, ['deriveBits']);
  return b64(await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: te.encode(password), iterations: 1 }, k, 256));
}

// HKDF-Expand only (Bitwarden skips the extract step), one 32-byte block each for enc and mac.
const stretch = async (mk) => concat(await hmac(mk, concat(te.encode('enc'), [1])), await hmac(mk, concat(te.encode('mac'), [1])));

// Imported CryptoKeys per key object: a vault decrypt reuses the same few keys thousands of times.
const keyCache = new WeakMap();

function cryptoKeys(key) {
  if (!keyCache.has(key)) {
    const bytes = key instanceof Uint8Array ? key : new Uint8Array(key);
    keyCache.set(key, Promise.all([
      subtle.importKey('raw', bytes.subarray(0, 32), 'AES-CBC', false, ['encrypt', 'decrypt']),
      subtle.importKey('raw', bytes.subarray(32), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']),
    ]));
  }
  return keyCache.get(key);
}

// The caller owns this buffer and has finished using it (for example, a locked account).
function clearKey(key) {
  if (!key) return;
  keyCache.delete(key);
  key.fill(0);
}

async function decrypt(s, key) {
  const [type, rest] = [s.slice(0, s.indexOf('.')), s.slice(s.indexOf('.') + 1)];
  if (type === '7') {
    try { return await decryptCoseValue(unb64(rest), key); }
    catch { throw protocolError('macMismatch', 'Authentication failed for the encrypted value'); }
  }
  if (type !== '2') throw protocolError('unsupportedEncryption', `Unsupported EncString type ${type}`, type);
  const [iv, ct, mac] = rest.split('|').map(unb64);
  const [aes, hmacKey] = await cryptoKeys(key);
  if (!(await subtle.verify('HMAC', hmacKey, mac, concat(iv, ct)))) throw protocolError('macMismatch', 'MAC mismatch');
  return new Uint8Array(await subtle.decrypt({ name: 'AES-CBC', iv }, aes, ct));
}

async function decStr(s, key) {
  if (!s) return '';
  const bytes = await decrypt(s, key);
  try { return td.decode(bytes); }
  finally { bytes.fill(0); }
}

async function encryptParts(data, key) {
  if (typeof data === 'string') data = te.encode(data);
  const iv = crypto.getRandomValues(new Uint8Array(16));
  const [aes, hmacKey] = await cryptoKeys(key);
  const ct = new Uint8Array(await subtle.encrypt({ name: 'AES-CBC', iv }, aes, data));
  return { iv, ct, mac: await subtle.sign('HMAC', hmacKey, concat(iv, ct)) };
}

async function encrypt(data, key) {
  if (key.length !== 64) return '7.' + b64(await encryptCoseValue(data, key));
  const { iv, ct, mac } = await encryptParts(data, key);
  return `2.${b64(iv)}|${b64(ct)}|${b64(mac)}`;
}

const wrapVaultKey = async (value, key) => key.length === 64 ? encrypt(value, key) : '7.' + b64(await encryptCoseValue(value, key, true));

function vaultKeyBytes(encoded) {
  if (typeof encoded !== 'string') return null;
  try {
    const key = unb64(encoded);
    if (isVaultKey(key)) return key;
    key.fill(0);
  } catch { /* An invalid session key is locked. */ }
  return null;
}

// Bitwarden's binary EncArrayBuffer stores the MAC before the ciphertext.
async function encryptFile(data, key) {
  const { iv, ct, mac } = await encryptParts(data, key);
  return new Blob([Uint8Array.of(2), iv, mac, ct], { type: 'application/octet-stream' });
}

const b64u = (buf) => b64(buf).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export { b64, b64u, clearKey, concat, decStr, decrypt, encrypt, encryptFile, hmac, makeMasterKey, passwordHash, protocolError, sha256, stretch, subtle, te, unb64, vaultKeyBytes, wrapVaultKey };
