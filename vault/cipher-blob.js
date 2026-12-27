import { coseKey, encodeCoseKey, encrypt0 } from '../platform/cose.js';
import { aesGcm, contentNamespace, decodeOptions, invalidBlob, keyIdMatches, objectNamespace, pad, paddedCbor, random, unpad } from '../platform/cose-format.js';
import { aead } from '../platform/cose-cipher.js';
import { decode, encode } from '../vendor/bitwarden-blob-deps.js';

function cipherBlob(raw, legacyType = 'login') {
  if (typeof raw?.data !== 'string' || !raw.data) return null;
  try {
    const value = JSON.parse(raw.data);
    if (value && Object.hasOwn(value, 'format_version')) return value;
    if (raw[legacyType]) return null; // Some older servers echo their serialized legacy data.
  } catch { /* Fall through so a damaged blob can't open as a blank login. */ }
  throw invalidBlob();
}

function content(blob, type) {
  if (blob?.version !== '1' || typeof blob.content?.name !== 'string' || typeof blob.content.typeData?.type !== 'string' ||
      (type !== null && blob.content.typeData.type !== type))
    throw invalidBlob();
  return blob.content;
}

async function openCipherBlob(sealed, key, decrypt, unb64, type) {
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

async function sealCipherBlob(content, key, encrypt, b64) {
  const id = random(16), nonce = random(12), cek = random(32);
  const headers = encode(new Map([[1, aesGcm], [3, paddedCbor], [4, id], [objectNamespace, 2], [contentNamespace, 1]]));
  const aad = encode(['Encrypt0', headers, new Uint8Array()]);
  // CipherBlobV1 and LoginDataV1 default these vectors to [] on read and
  // omit them when empty on write. Keep the caller's editable model intact.
  const wire = { ...content, typeData: { ...content.typeData } };
  for (const field of ['fields', 'passwordHistory']) {
    if (Array.isArray(wire[field]) && !wire[field].length) delete wire[field];
  }
  if (wire.typeData.type === 'login') {
    wire.typeData.httpAuthenticationEnabled ??= false;
    for (const field of ['uris', 'fido2Credentials']) {
      if (Array.isArray(wire.typeData[field]) && !wire.typeData[field].length) delete wire.typeData[field];
    }
  }
  const bytes = encode({ version: '1', content: wire });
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

export { cipherBlob, openCipherBlob, sealCipherBlob };
