import { aesGcm, xchacha, xaesGcm, cbcHmac, objectNamespace, contentNamespace, paddedUtf8, legacyKey, cborKey, octetStream, pkcs8, utf8, mapOptions, bytesOfLength, random, invalidBlob, pad, unpad, keyIdMatches } from './cose-format.js';
import { decode, encode } from '../vendor/bitwarden-blob-deps.js';
import { aead } from './cose-cipher.js';

const encodeCoseKey = (id, bytes) => encode(new Map([[1, 4], [2, id], [3, aesGcm], [4, [3, 4]], [-1, bytes]]));

function coseKey(data) {
  const map = decode(data, mapOptions);
  if (!(map instanceof Map) || map.get(1) !== 4 || !bytesOfLength(map.get(2), 16) ||
      !bytesOfLength(map.get(-1), 32) || ![aesGcm, xchacha, xaesGcm].includes(map.get(3))) throw invalidBlob();
  return { id: map.get(2), algorithm: map.get(3), bytes: map.get(-1) };
}

function isVaultKey(key) {
  if (!(key instanceof Uint8Array)) return false;
  if (key.length === 64) return true;
  if (key.length < 65 || key.length > 256) return false;
  try {
    const decoded = coseKey(unpad(key));
    decoded.bytes.fill(0);
    return decoded.algorithm !== aesGcm;
  } catch { return false; }
}

async function vaultKeyId(key) {
  const decoded = await wrappingKey(key);
  try { return Array.from(decoded.id, byte => byte.toString(16).padStart(2, '0')).join(''); }
  finally { if (decoded.bytes !== key) decoded.bytes.fill(0); }
}

async function wrappingKey(key) {
  if (key.length !== 64) return coseKey(unpad(key));
  // The ID of a bare legacy key is the first 16 bytes of its COSE thumbprint.
  const encoded = encode(new Map([[1, 4], [-1, key]]));
  try {
    const hash = await crypto.subtle.digest('SHA-256', encoded);
    return { id: new Uint8Array(hash, 0, 16), algorithm: cbcHmac, bytes: key };
  } finally { encoded.fill(0); }
}

function encrypt0(data) {
  const message = decode(data, mapOptions);
  if (!Array.isArray(message) || message.length !== 3) throw invalidBlob();
  const [protectedBytes, unprotected, ciphertext] = message;
  if (!(protectedBytes instanceof Uint8Array) || !(unprotected instanceof Map) || !(ciphertext instanceof Uint8Array)) throw invalidBlob();
  const headers = decode(protectedBytes, mapOptions), nonce = unprotected.get(5);
  if (!(headers instanceof Map) || headers.has(2) || headers.has(5) ||
      unprotected.size !== 1 || !(nonce instanceof Uint8Array)) throw invalidBlob();
  return { headers, nonce, ciphertext, aad: encode(['Encrypt0', protectedBytes, new Uint8Array()]) };
}

async function decryptCoseValue(data, key) {
  const { headers, nonce, ciphertext, aad } = encrypt0(data);
  const wrapping = await wrappingKey(key), format = headers.get(3);
  let plaintext;
  try {
    if (headers.get(1) !== wrapping.algorithm || !keyIdMatches(headers.get(4), wrapping.id) ||
        headers.has(objectNamespace) || headers.has(contentNamespace) ||
        ![paddedUtf8, legacyKey, cborKey, octetStream, pkcs8].includes(format)) throw invalidBlob();
    plaintext = await aead('decrypt', wrapping.algorithm, wrapping.bytes, nonce, aad, ciphertext);
    if (format === cborKey) return pad(plaintext, 65);
    if (format === paddedUtf8) return unpad(plaintext).slice();
    const result = plaintext;
    plaintext = undefined;
    return result;
  } finally {
    if (wrapping.bytes !== key) wrapping.bytes.fill(0);
    plaintext?.fill(0);
  }
}

async function encryptCoseValue(value, key, wrap = false) {
  const wrapping = coseKey(unpad(key)), nonce = random(wrapping.algorithm === aesGcm ? 12 : 24);
  const text = typeof value === 'string';
  const format = text ? paddedUtf8 : wrap ? value.length === 64 ? legacyKey : cborKey : octetStream;
  const bytes = text ? utf8.encode(value) : value;
  const data = text ? pad(bytes, 32 * (1 + Math.floor(bytes.length / 32))) : format === cborKey ? unpad(bytes) : bytes;
  try {
    const headers = encode(new Map([[1, wrapping.algorithm], [3, format], [4, wrapping.id]]));
    const aad = encode(['Encrypt0', headers, new Uint8Array()]);
    const ciphertext = await aead('encrypt', wrapping.algorithm, wrapping.bytes, nonce, aad, data);
    return encode([headers, new Map([[5, nonce]]), ciphertext]);
  } finally {
    if (text) { bytes.fill(0); data.fill(0); }
    wrapping.bytes.fill(0);
  }
}

export { coseKey, decryptCoseValue, encodeCoseKey, encrypt0, encryptCoseValue, isVaultKey, vaultKeyId };
