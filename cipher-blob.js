import { cmac, decode, encode, xchacha20poly1305 } from './vendor/bitwarden-blob-deps.js';

// Bitwarden Cipher Blob v1 uses an authenticated COSE Encrypt0 envelope.
// https://github.com/bitwarden/sdk-internal/blob/28bd625961c9290641f554ebec8eaa02d11e566f/crates/bitwarden-vault/src/cipher/README.md
const aesGcm = 3, xchacha = -70000, xaesGcm = -70010, cbcHmac = -70011;
const objectNamespace = -80002, contentNamespace = -80001;
const paddedCbor = 'application/x.bitwarden.cbor-padded';
const paddedUtf8 = 'application/x.bitwarden.utf8-padded';
const legacyKey = 'application/x.bitwarden.legacy-key';
const cborKey = 101, octetStream = 42, pkcs8 = 284;
const utf8 = new TextEncoder();
const decodeOptions = { strict: true, allowIndefinite: false, allowUndefined: false, rejectDuplicateMapKeys: true };
const mapOptions = { ...decodeOptions, useMaps: true };
const bytesOfLength = (bytes, length) => bytes instanceof Uint8Array && bytes.length === length;
const random = length => crypto.getRandomValues(new Uint8Array(length));

function invalidBlob() {
  return Object.assign(new Error('The encrypted login could not be opened'), { messageId: 'invalidLoginBlob', messageArgs: [] });
}

export function cipherBlob(raw, legacyType = 'login') {
  if (typeof raw?.data !== 'string' || !raw.data) return null;
  try {
    const value = JSON.parse(raw.data);
    if (value && Object.hasOwn(value, 'format_version')) return value;
    if (raw[legacyType]) return null; // Some older servers echo their serialized legacy data.
  } catch { /* Fall through so a damaged blob can't open as a blank login. */ }
  throw invalidBlob();
}

function pad(data, minimum) {
  const result = new Uint8Array(Math.max(minimum, data.length + 1));
  result.set(data);
  result.fill(result.length - data.length, data.length);
  return result;
}

function unpad(data) {
  const length = data.at(-1), end = data.length - length;
  if (!length || end < 0 || data.subarray(end).some(byte => byte !== length)) throw invalidBlob();
  return data.subarray(0, end);
}

const encodeCoseKey = (id, bytes) => encode(new Map([[1, 4], [2, id], [3, aesGcm], [4, [3, 4]], [-1, bytes]]));

function coseKey(data) {
  const map = decode(data, mapOptions);
  if (!(map instanceof Map) || map.get(1) !== 4 || !bytesOfLength(map.get(2), 16) ||
      !bytesOfLength(map.get(-1), 32) || ![aesGcm, xchacha, xaesGcm].includes(map.get(3))) throw invalidBlob();
  return { id: map.get(2), algorithm: map.get(3), bytes: map.get(-1) };
}

export function isVaultKey(key) {
  if (!(key instanceof Uint8Array)) return false;
  if (key.length === 64) return true;
  if (key.length < 65 || key.length > 256) return false;
  try {
    const decoded = coseKey(unpad(key));
    decoded.bytes.fill(0);
    return decoded.algorithm !== aesGcm;
  } catch { return false; }
}

export async function vaultKeyId(key) {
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

const keyIdMatches = (left, right) => bytesOfLength(left, right.length) && right.every((byte, index) => byte === left[index]);

// The security version comes from a signed COSE message. The signing key is
// authenticated by the vault key, so the API's separate version field cannot choose the format.
export async function verifySecurityState(state, key, decrypt, unb64) {
  const signingBytes = await decrypt(state.signingKey, key);
  let seed, expanded;
  try {
    const signing = decode(unpad(signingBytes), mapOptions);
    const keyId = signing.get(2), algorithm = signing.get(3);
    seed = signing.get(algorithm === -8 ? -4 : -2);
    if (!bytesOfLength(keyId, 16) || !bytesOfLength(seed, 32)) throw invalidBlob();
    const { ed25519, ml_dsa44 } = await import('./vendor/bitwarden-signature-deps.js');
    let signer, publicKey;
    if (algorithm === -8 && signing.get(1) === 1 && signing.get(-1) === 6) {
      signer = ed25519;
      publicKey = signer.getPublicKey(seed);
    } else if (algorithm === -48 && signing.get(1) === 7) {
      signer = ml_dsa44;
      const pair = signer.keygen(seed);
      expanded = pair.secretKey;
      publicKey = pair.publicKey;
    } else throw invalidBlob();

    function verify(message, namespace) {
      const [protectedBytes, unprotected, payload, signature] = decode(unb64(message), mapOptions);
      const headers = decode(protectedBytes, mapOptions);
      if (!(unprotected instanceof Map) || !(payload instanceof Uint8Array) || !(signature instanceof Uint8Array) ||
          headers.get(1) !== algorithm || headers.get(3) !== 60 || headers.get(-80000) !== namespace ||
          !keyIdMatches(headers.get(4), keyId) ||
          !signer.verify(signature, encode(['Signature1', protectedBytes, new Uint8Array(), payload]), publicKey)) throw invalidBlob();
      return payload;
    }

    verify(state.signedPublicKey, 1);
    const { version } = decode(verify(state.signedState, 2), decodeOptions);
    if (!Number.isSafeInteger(version) || version < 1) throw invalidBlob();
    return version;
  } finally {
    signingBytes.fill(0);
    seed?.fill(0);
    expanded?.fill(0);
  }
}

function joinBytes(...parts) {
  const result = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

function size64(size) {
  const field = new DataView(new ArrayBuffer(8));
  field.setBigUint64(0, BigInt(size));
  return new Uint8Array(field.buffer);
}

async function decryptCbcHmac(bytes, nonce, aad, data) {
  if (nonce.length !== 16 || data.length < 48) throw invalidBlob();
  const ciphertext = data.subarray(0, -32), tag = data.subarray(-32);
  const input = joinBytes(utf8.encode('bitwarden.aes256-cbc-hmac-sha256-aead.v1'), nonce,
    size64(ciphertext.length), ciphertext, size64(aad.length), aad);
  const mac = await crypto.subtle.importKey('raw', bytes.subarray(32), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  if (!await crypto.subtle.verify('HMAC', mac, tag, input)) throw invalidBlob();
  const key = await crypto.subtle.importKey('raw', bytes.subarray(0, 32), 'AES-CBC', false, ['decrypt']);
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CBC', iv: nonce }, key, ciphertext));
}

async function aead(operation, algorithm, bytes, nonce, aad, data) {
  if (algorithm === cbcHmac && operation === 'decrypt') return decryptCbcHmac(bytes, nonce, aad, data);
  if (algorithm === xchacha) {
    if (nonce.length !== 24) throw invalidBlob();
    return xchacha20poly1305(bytes, nonce, aad)[operation](data);
  }
  let derived;
  try {
    if (algorithm === xaesGcm) {
      if (nonce.length !== 24) throw invalidBlob();
      // C2SP XAES-256-GCM derives a subkey using AES-CMAC on two blocks.
      const input = new Uint8Array(16);
      input.set([0, 1, 0x58, 0]);
      input.set(nonce.subarray(0, 12), 4);
      derived = new Uint8Array(32);
      const first = cmac(input, bytes);
      derived.set(first);
      first.fill(0);
      input[1] = 2;
      const second = cmac(input, bytes);
      derived.set(second, 16);
      second.fill(0);
      nonce = nonce.subarray(12);
    }
    if (nonce.length !== 12) throw invalidBlob();
    const key = await crypto.subtle.importKey('raw', derived ?? bytes, 'AES-GCM', false, [operation]);
    return new Uint8Array(await crypto.subtle[operation]({ name: 'AES-GCM', iv: nonce, additionalData: aad }, key, data));
  } finally { derived?.fill(0); }
}

export async function decryptCoseValue(data, key) {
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

export async function encryptCoseValue(value, key, wrap = false) {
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

function content(blob, type) {
  if (blob?.version !== '1' || typeof blob.content?.name !== 'string' || blob.content.typeData?.type !== type)
    throw invalidBlob();
  return blob.content;
}

export async function openCipherBlob(sealed, key, decrypt, unb64, type) {
  if (sealed.format_version !== 1) {
    throw Object.assign(new Error('Unsupported encrypted login format'), { messageId: 'unsupportedLoginFormat', messageArgs: [] });
  }
  let encodedKey, cek, plaintext;
  try {
    const { headers, nonce, ciphertext, aad } = encrypt0(unb64(sealed.envelope));
    encodedKey = await decrypt(sealed.wrapped_cek, key);
    cek = coseKey(unpad(encodedKey));
    if (headers.get(1) !== cek.algorithm || headers.get(3) !== paddedCbor || !keyIdMatches(headers.get(4), cek.id) ||
        headers.get(objectNamespace) !== 2 || headers.get(contentNamespace) !== 1) throw invalidBlob();
    plaintext = await aead('decrypt', cek.algorithm, cek.bytes, nonce, aad, ciphertext);
    return content(decode(unpad(plaintext), decodeOptions), type);
  } catch { throw invalidBlob(); }
  finally {
    encodedKey?.fill(0);
    cek?.bytes.fill(0);
    plaintext?.fill(0);
  }
}

export async function sealCipherBlob(content, key, encrypt, b64) {
  const id = random(16), nonce = random(12), cek = random(32);
  const headers = encode(new Map([[1, aesGcm], [3, paddedCbor], [4, id], [objectNamespace, 2], [contentNamespace, 1]]));
  const aad = encode(['Encrypt0', headers, new Uint8Array()]);
  const bytes = encode({ version: '1', content });
  const plaintext = pad(bytes, 64);
  const encodedKey = encodeCoseKey(id, cek), paddedKey = pad(encodedKey, 65);
  try {
    const ciphertext = await aead('encrypt', aesGcm, cek, nonce, aad, plaintext);
    return JSON.stringify({ format_version: 1, wrapped_cek: await encrypt(paddedKey, key),
      envelope: b64(encode([headers, new Map([[5, nonce]]), ciphertext])) });
  } finally {
    for (const buffer of [cek, bytes, plaintext, encodedKey, paddedKey]) buffer.fill(0);
  }
}
