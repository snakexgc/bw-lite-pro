import { concat, subtle, te, unb64 } from '../platform/crypto.js';
import { encodeOpenSsh, sshMpint, sshString } from './ssh-key.js';

const issue = messageId => Object.assign(new Error(messageId), { messageId });
const invalid = () => issue('vaultSshInvalidKey');
const unsupported = () => issue('vaultSshUnsupportedKey');

// Read the DER algorithm identifiers and encryption parameters. Web Crypto parses the private key itself.
class Der {
  constructor(bytes) { this.bytes = bytes; this.pos = 0; }
  get next() { return this.bytes[this.pos]; }
  end() { if (this.pos !== this.bytes.length) throw invalid(); }
  read(tag) {
    if (this.bytes[this.pos++] !== tag || this.pos >= this.bytes.length) throw invalid();
    let length = this.bytes[this.pos++];
    if (length >= 128) {
      const count = length - 128;
      if (!count || count > 3 || !this.bytes[this.pos] || this.pos + count > this.bytes.length) throw invalid();
      length = 0;
      for (let i = 0; i < count; i++) length = length * 256 + this.bytes[this.pos++];
      if (length < 128) throw invalid();
    }
    const start = this.pos;
    this.pos += length;
    if (this.pos > this.bytes.length) throw invalid();
    return this.bytes.subarray(start, this.pos);
  }
  sequence() { return new Der(this.read(0x30)); }
  integer() {
    const value = this.read(0x02);
    if (!value.length || value.length > 5 || (value[0] & 128) || (value.length > 1 && !value[0] && !(value[1] & 128))) throw invalid();
    return value.reduce((n, byte) => n * 256 + byte, 0);
  }
  oid() {
    const bytes = this.read(0x06);
    if (!bytes.length) throw invalid();
    return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  }
}

const oid = {
  ed25519: '2b6570', rsa: '2a864886f70d010101', ec: '2a8648ce3d0201',
  pbes2: '2a864886f70d01050d', pbkdf2: '2a864886f70d01050c', scrypt: '2b06010401da47040b',
};
const curves = new Map([['2a8648ce3d030107', 'P-256'], ['2b81040022', 'P-384'], ['2b81040023', 'P-521']]);
const prfs = new Map([['2a864886f70d0208', 'SHA-224'], ['2a864886f70d0209', 'SHA-256'],
  ['2a864886f70d020a', 'SHA-384'], ['2a864886f70d020b', 'SHA-512']]);
const ciphers = new Map([['608648016503040102', ['AES-CBC', 16]], ['608648016503040116', ['AES-CBC', 24]],
  ['60864801650304012a', ['AES-CBC', 32]], ['608648016503040106', ['AES-GCM', 16]], ['60864801650304012e', ['AES-GCM', 32]]]);

function outerSequence(bytes) {
  const reader = new Der(bytes), sequence = reader.sequence();
  reader.end();
  return sequence;
}

async function deriveKey(kdf, password, keySize) {
  const algorithm = kdf.oid(), parameters = kdf.sequence();
  kdf.end();
  const salt = parameters.read(4);
  const count = parameters.integer();
  if (algorithm === oid.scrypt) {
    const r = parameters.integer(), p = parameters.integer();
    if (parameters.next === 2 && parameters.integer() !== keySize) throw invalid();
    parameters.end();
    if (count < 2 || (count & (count - 1)) !== 0 || !r || !p || 128 * r * (count + p) > 256 * 1024 ** 2 ||
        count * r * p > 8 * 1024 ** 2) throw invalid();
    const { scryptAsync } = await import('../vendor/ssh-pkcs8-kdf.js');
    return scryptAsync(password, salt, { N: count, r, p, dkLen: keySize, maxmem: 256 * 1024 ** 2 });
  }
  if (algorithm !== oid.pbkdf2 || !count || count > 10_000_000) throw invalid();
  if (parameters.next === 2 && parameters.integer() !== keySize) throw invalid();
  const prf = parameters.sequence(), hash = prfs.get(prf.oid());
  if (!hash || (prf.next === 5 && prf.read(5).length)) throw invalid();
  prf.end();
  parameters.end();
  if (hash === 'SHA-224') {
    const { pbkdf2Sha224 } = await import('../vendor/ssh-pkcs8-kdf.js');
    return pbkdf2Sha224(password, salt, count, keySize);
  }
  const base = await subtle.importKey('raw', password, 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await subtle.deriveBits({ name: 'PBKDF2', hash, iterations: count, salt }, base, keySize * 8));
}

async function decryptPkcs8(bytes, passphrase) {
  const outer = outerSequence(bytes), encryption = outer.sequence();
  if (encryption.oid() !== oid.pbes2) throw invalid();
  const parameters = encryption.sequence(), kdf = parameters.sequence(), cipher = parameters.sequence();
  const scheme = ciphers.get(cipher.oid()), iv = cipher.read(4);
  const encrypted = outer.read(4);
  outer.end(); encryption.end(); parameters.end(); cipher.end();
  if (!scheme) throw invalid();
  const [name, size] = scheme;
  if (iv.length !== (name === 'AES-CBC' ? 16 : 12)) throw invalid();
  const password = te.encode(passphrase);
  let derived;
  try {
    derived = await deriveKey(kdf, password, size);
    const key = await subtle.importKey('raw', derived, name, false, ['decrypt']);
    try { return new Uint8Array(await subtle.decrypt({ name, iv }, key, encrypted)); }
    catch { throw issue('vaultSshWrongPassphrase'); }
  } finally { derived?.fill(0); password.fill(0); }
}

async function convert(bytes) {
  const outer = outerSequence(bytes);
  if (outer.integer() > 1) throw invalid();
  const identifier = outer.sequence(), algorithm = identifier.oid();
  let params, name, curve;
  if (algorithm === oid.ed25519) {
    params = { name: 'Ed25519' };
    name = 'ssh-ed25519';
  } else if (algorithm === oid.rsa) {
    params = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
    name = 'ssh-rsa';
  } else if (algorithm === oid.ec) {
    const namedCurve = curves.get(identifier.oid());
    if (!namedCurve) throw unsupported();
    params = { name: 'ECDSA', namedCurve };
    curve = 'nistp' + namedCurve.slice(2);
    name = 'ecdsa-sha2-' + curve;
  } else throw unsupported();

  const key = await subtle.importKey('pkcs8', bytes, params, true, ['sign']);
  const jwk = await subtle.exportKey('jwk', key), sensitive = [];
  const part = field => {
    const value = unb64(jwk[field].replace(/-/g, '+').replace(/_/g, '/'));
    sensitive.push(value);
    return value;
  };
  const tag = sshString(te.encode(name));
  let pub, priv;
  try {
    if (algorithm === oid.ed25519) {
      const x = part('x'), seed = part('d'), pair = concat(seed, x);
      sensitive.push(pair);
      pub = concat(tag, sshString(x));
      priv = concat(pub, sshString(pair));
    } else if (algorithm === oid.rsa) {
      const e = sshMpint(part('e')), n = sshMpint(part('n'));
      pub = concat(tag, e, n);
      const components = ['d', 'qi', 'p', 'q'].map(field => sshMpint(part(field)));
      sensitive.push(...components);
      priv = concat(tag, n, e, ...components);
    } else {
      const point = concat(Uint8Array.of(4), part('x'), part('y'));
      pub = concat(tag, sshString(te.encode(curve)), sshString(point));
      const scalar = sshMpint(part('d'));
      sensitive.push(scalar);
      priv = concat(pub, scalar);
    }
    return await encodeOpenSsh(pub, priv);
  } finally { priv?.fill(0); sensitive.forEach(value => value.fill(0)); }
}

export async function importPkcs8SshKey(pem, passphrase) {
  let bytes, decoded;
  try {
    if (typeof pem !== 'string' || pem.length > 256 * 1024) throw invalid();
    const match = /^-----BEGIN (PRIVATE KEY|ENCRYPTED PRIVATE KEY)-----\r?\n([A-Za-z0-9+/=\s]+?)\r?\n-----END \1-----$/.exec(pem.trim());
    if (!match) throw invalid();
    if (match[1] === 'ENCRYPTED PRIVATE KEY' && passphrase == null) throw issue('vaultSshPassphraseRequired');
    bytes = unb64(match[2].replace(/\s+/g, ''));
    decoded = match[1] === 'PRIVATE KEY' ? bytes : await decryptPkcs8(bytes, passphrase);
    return await convert(decoded);
  } catch (error) { throw error.messageId ? error : invalid(); }
  finally { bytes?.fill(0); decoded?.fill(0); }
}
