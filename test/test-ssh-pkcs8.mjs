import assert from 'node:assert/strict';
import { createCipheriv, createHash, createPrivateKey, generateKeyPairSync, pbkdf2Sync, randomBytes, scryptSync, sign, verify } from 'node:crypto';
import { sdkImportSshKey as importPkcs8SshKey } from '../platform/sdk.js';

function strings(buffer) {
  let offset = 0;
  const integer = () => { const value = buffer.readUInt32BE(offset); offset += 4; return value; };
  const take = length => {
    const out = buffer.subarray(offset, offset + length);
    assert.equal(out.length, length);
    offset += length;
    return out;
  };
  return { take, integer, field: () => take(integer()), remaining: () => buffer.length - offset };
}
function checkTriplet(result, original, publicKey) {
  const pem = result.privateKey.trim().split(/\r?\n/).slice(1, -1).join('');
  const file = strings(Buffer.from(pem, 'base64'));
  assert.equal(file.take(15).toString(), 'openssh-key-v1\0');
  assert.equal(file.field().toString(), 'none');
  assert.equal(file.field().toString(), 'none');
  assert.equal(file.field().length, 0);
  assert.equal(file.integer(), 1);
  const pub = file.field(), priv = strings(file.field());
  assert.equal(file.remaining(), 0);
  assert.equal(priv.integer(), priv.integer(), 'OpenSSH check integers agree');
  const tag = priv.field().toString(), fields = strings(pub);
  assert.equal(fields.field().toString(), tag);
  assert.equal(result.publicKey, tag + ' ' + pub.toString('base64'));
  assert.equal(result.keyFingerprint, 'SHA256:' + createHash('sha256').update(pub).digest('base64').replace(/=+$/, ''));
  function component(reader, field) {
    let bytes = reader.field();
    if (bytes[0] === 0 && (bytes[1] & 128)) bytes = bytes.subarray(1);
    assert.deepEqual(bytes, Buffer.from(original[field], 'base64url'), field);
    return bytes.toString('base64url');
  }
  const jwk = { ...original };
  if (tag === 'ssh-rsa') {
    component(fields, 'e'); component(fields, 'n');
    for (const field of ['n', 'e', 'd', 'qi', 'p', 'q']) jwk[field] = component(priv, field);
  } else if (tag === 'ssh-ed25519') {
    const x = fields.field(), privatePublic = priv.field(), pair = priv.field();
    assert.deepEqual(x, Buffer.from(original.x, 'base64url'));
    assert.deepEqual(x, privatePublic); assert.deepEqual(x, pair.subarray(32));
    jwk.d = pair.subarray(0, 32).toString('base64url');
  } else {
    const curve = fields.field().toString(), point = fields.field();
    assert.equal(curve, 'nistp' + original.crv.slice(2));
    assert.equal(tag, 'ecdsa-sha2-' + curve);
    assert.equal(priv.field().toString(), curve);
    assert.deepEqual(priv.field(), point);
    assert.deepEqual(point, Buffer.concat([Buffer.from([4]), Buffer.from(original.x, 'base64url'), Buffer.from(original.y, 'base64url')]));
    const scalar = priv.field(), size = Buffer.from(original.d, 'base64url').length;
    const padded = Buffer.alloc(size);
    scalar.subarray(-size).copy(padded, Math.max(0, size - scalar.length));
    jwk.d = padded.toString('base64url');
  }
  assert.equal(fields.remaining(), 0);
  assert.equal(priv.field().length, 0);
  const remaining = priv.remaining();
  assert.ok(remaining < 8);
  assert.deepEqual([...priv.take(remaining)], Array.from({ length: remaining }, (_, i) => i + 1));
  const message = Buffer.from('synthetic SSH import signing fixture'), hash = tag === 'ssh-ed25519' ? null : 'sha256';
  assert.ok(verify(hash, message, publicKey, sign(hash, message, createPrivateKey({ key: jwk, format: 'jwk' }))));
}

function der(tag, value) {
  const length = value.length < 128 ? [value.length] : value.length < 256 ? [129, value.length] : [130, value.length >> 8, value.length & 255];
  return Buffer.concat([Buffer.from([tag, ...length]), value]);
}
const seq = (...values) => der(48, Buffer.concat(values));
const oid = hex => der(6, Buffer.from(hex, 'hex'));
const octets = value => der(4, value);
const number = value => der(2, Buffer.from([value]));

function encryptedPem(pkcs8, password, mode) {
  const salt = randomBytes(16), iv = randomBytes(mode === 'scrypt' ? 12 : 16);
  const aes = mode === 'scrypt' ? 'aes-256-gcm' : 'aes-128-cbc';
  const key = mode === 'scrypt' ? scryptSync(password, salt, 32, { N: 16, r: 8, p: 1 }) : pbkdf2Sync(password, salt, 10, 16, 'sha224');
  const cipher = createCipheriv(aes, key, iv);
  let ciphertext = Buffer.concat([cipher.update(pkcs8), cipher.final()]);
  if (mode === 'scrypt') ciphertext = Buffer.concat([ciphertext, cipher.getAuthTag()]);
  const kdf = mode === 'scrypt' ? seq(oid('2b06010401da47040b'), seq(octets(salt), number(16), number(8), number(1)))
    : seq(oid('2a864886f70d01050c'), seq(octets(salt), number(10), seq(oid('2a864886f70d0208'), der(5, Buffer.alloc(0)))));
  const algorithm = seq(oid('2a864886f70d01050d'), seq(kdf, seq(oid(mode === 'scrypt' ? '60864801650304012e' : '608648016503040102'), octets(iv))));
  return '-----BEGIN ENCRYPTED PRIVATE KEY-----\n' + seq(algorithm, octets(ciphertext)).toString('base64') + '\n-----END ENCRYPTED PRIVATE KEY-----';
}

const passphrase = 'synthetic import password';
for (const [kind, options] of [['ed25519', {}], ['rsa', { modulusLength: 2048 }], ...['P-256', 'P-384', 'P-521'].map(namedCurve => ['ec', { namedCurve }])]) {
  const { privateKey, publicKey } = generateKeyPairSync(kind, options);
  const jwk = privateKey.export({ format: 'jwk' });
  const base = { format: 'pem', type: 'pkcs8' };
  const plain = privateKey.export(base);
  const encrypted = privateKey.export({ ...base, cipher: 'aes-256-cbc', passphrase });
  checkTriplet(await importPkcs8SshKey(plain), jwk, publicKey);
  checkTriplet(await importPkcs8SshKey(encrypted, passphrase), jwk, publicKey);
  await assert.rejects(importPkcs8SshKey(encrypted), { messageId: 'vaultSshPassphraseRequired' });
  await assert.rejects(importPkcs8SshKey(encrypted, 'incorrect'), error => ['vaultSshWrongPassphrase', 'vaultSshInvalidKey'].includes(error.messageId));
  if (kind === 'ed25519') {
    for (const mode of ['scrypt', 'sha224']) {
      const custom = encryptedPem(privateKey.export({ type: 'pkcs8', format: 'der' }), passphrase, mode);
      checkTriplet(await importPkcs8SshKey(custom, passphrase), jwk, publicKey);
    }
  }
}
const unsupported = generateKeyPairSync('x25519').privateKey.export({ type: 'pkcs8', format: 'pem' });
await assert.rejects(importPkcs8SshKey(unsupported), { messageId: 'vaultSshUnsupportedKey' });
await assert.rejects(importPkcs8SshKey('-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----'), { messageId: 'vaultSshInvalidKey' });
console.log('PKCS#8 SSH imports preserve the original RSA, Ed25519 and three ECDSA signing keys with plain and encrypted inputs.');
