import { cbcHmac, invalidBlob, utf8, xaesGcm, xchacha } from './cose-format.js';
import { cmac, xchacha20poly1305 } from '../vendor/bitwarden-blob-deps.js';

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

export { aead };
