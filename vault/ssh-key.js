import { b64, concat, sha256, subtle, te } from '../platform/crypto.js';

export function sshUint32(value) {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value);
  return bytes;
}

export const sshString = bytes => concat(sshUint32(bytes.length), bytes);

export function sshMpint(bytes) {
  let first = 0;
  while (first < bytes.length && bytes[first] === 0) first++;
  const integer = bytes.subarray(first);
  return sshString(integer[0] & 128 ? concat(Uint8Array.of(0), integer) : integer);
}

export async function encodeOpenSsh(publicBlob, privateRecord, comment = '') {
  const algorithmLength = new DataView(publicBlob.buffer, publicBlob.byteOffset).getUint32(0);
  const algorithm = new TextDecoder().decode(publicBlob.subarray(4, 4 + algorithmLength));
  const check = crypto.getRandomValues(new Uint8Array(4)), none = sshString(te.encode('none'));
  let privateBlob, padded, encoded;
  try {
    privateBlob = concat(check, check, privateRecord, sshString(te.encode(comment)));
    padded = concat(privateBlob, Uint8Array.from({ length: (8 - privateBlob.length % 8) % 8 }, (_, i) => i + 1));
    encoded = concat(te.encode('openssh-key-v1\0'), none, none, sshString(new Uint8Array()), sshUint32(1), sshString(publicBlob), sshString(padded));
    return { privateKey: '-----BEGIN OPENSSH PRIVATE KEY-----\n' + b64(encoded).match(/.{1,70}/g).join('\n') + '\n-----END OPENSSH PRIVATE KEY-----\n',
      publicKey: algorithm + ' ' + b64(publicBlob) + (comment ? ' ' + comment : ''), keyFingerprint: 'SHA256:' + b64(await sha256(publicBlob)).replace(/=+$/, '') };
  } finally { for (const bytes of [privateBlob, padded, encoded]) bytes?.fill(0); }
}

export async function generateVaultSshKey() {
  const keys = await subtle.generateKey('Ed25519', true, ['sign', 'verify']);
  const publicBytes = new Uint8Array(await subtle.exportKey('raw', keys.publicKey));
  const privateBytes = new Uint8Array(await subtle.exportKey('pkcs8', keys.privateKey));
  let combined, privateRecord;
  try {
    if (privateBytes.length !== 48 || privateBytes[14] !== 4 || privateBytes[15] !== 32) throw new Error('Unsupported Ed25519 key encoding');
    const publicBlob = concat(sshString(te.encode('ssh-ed25519')), sshString(publicBytes));
    combined = concat(privateBytes.subarray(16), publicBytes);
    privateRecord = concat(publicBlob, sshString(combined));
    return await encodeOpenSsh(publicBlob, privateRecord);
  } finally { for (const bytes of [privateBytes, combined, privateRecord]) bytes?.fill(0); }
}
