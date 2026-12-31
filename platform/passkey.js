import { b64u, concat, sha256, subtle, te, unb64 } from './crypto.js';

// Stored as the official clients store them (login.fido2Credentials, every field an EncString), so a passkey made here
// works there and back. Requests and results use the WebAuthn JSON shapes: binary values are base64url strings.

const PASSKEY_FIELDS = ['credentialId', 'keyType', 'keyAlgorithm', 'keyCurve', 'keyValue', 'rpId', 'rpName', 'userHandle',
  'userName', 'userDisplayName', 'counter', 'discoverable'];

const unb64u = (s) => unb64(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '='));

// Official clients give passkeys they create a GUID id and imported ones 'b64.' + base64url.
function credIdBytes(id) {
  if (id.startsWith('b64.') && /^[\w-]+$/.test(id.slice(4))) return unb64u(id.slice(4));
  if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)) throw new Error('Invalid credential ID');
  return Uint8Array.from(id.replace(/-/g, '').match(/../g), x => parseInt(x, 16));
}

// Hybrid and unknown transport hints can accompany synced passkeys.
const externalTransports = new Set(['usb', 'ble', 'nfc', 'smart-card']);
export function supportsPasskeyDescriptor(d) {
  return (d.type ?? 'public-key') === 'public-key' &&
    !(d.transports?.length && d.transports.every(t => externalTransports.has(t)));
}

export function requestsPrf(options, id) {
  const prf = options.extensions?.prf;
  return prf?.eval !== undefined || !!prf?.evalByCredential && Object.hasOwn(prf.evalByCredential, id);
}

function passkeyMatches(p, rpId, options, { conditional = false } = {}) {
  if (p?.rpId?.toLowerCase() !== rpId) return false;
  let id;
  try { id = b64u(credIdBytes(p.credentialId)); } catch { return false; }
  // Only the explicit picker can explain the lack of PRF output before the user signs.
  if (conditional && (p.discoverable !== 'true' || requestsPrf(options, id))) return false;
  if (!options.allowCredentials?.length) return p.discoverable === undefined || p.discoverable === 'true';
  return options.allowCredentials.some(d => d.id === id && supportsPasskeyDescriptor(d));
}

const cborBytes = (b) => concat(b.length < 24 ? [0x40 + b.length] : b.length < 256 ? [0x58, b.length] : [0x59, b.length >> 8, b.length & 255], b);

const cborText = (s) => concat([0x60 + s.length], te.encode(s));

// short ASCII keys only
const toJSON = (r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v instanceof ArrayBuffer || ArrayBuffer.isView(v) ? b64u(v) : v]));

const clientData = (type, o, origin, frame) => te.encode(JSON.stringify({ type, challenge: o.challenge, origin,
  crossOrigin: frame?.crossOrigin === true, ...(frame?.crossOrigin && { topOrigin: frame.topOrigin }) }));

const authData = async (rpId, flags, extra = [], counter = 0) =>
  concat(await sha256(rpId), [flags, counter >>> 24, counter >>> 16 & 255, counter >>> 8 & 255, counter & 255], extra);

const UP_BE_BS = 0x19, UV = 0x04, AT = 0x40;

// user present, synced backup, user verification, attested data
function passkeyFlags(preference, verified) {
  if (preference === 'required' && verified !== true) throw new Error('User verification required');
  return UP_BE_BS | (verified === true ? UV : 0);
}

// WebCrypto signs ECDSA as r|s; WebAuthn wants DER.
function der(sig) {
  const int = (b) => {
    let i = 0;
    while (i < b.length - 1 && !b[i]) i++;
    b = b.slice(i);
    return concat([2, b.length + (b[0] >> 7)], b[0] >> 7 ? [0] : [], b);
  };
  const body = concat(int(sig.slice(0, 32)), int(sig.slice(32)));
  return concat([0x30, body.length], body);
}

// o: PublicKeyCredentialCreationOptions as JSON. Returns the passkey to store and the result for the page.
async function passkeyCreate(o, origin, rpId, verified = false) {
  const flags = passkeyFlags(o.authenticatorSelection?.userVerification, verified);
  const kp = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
  const id = crypto.randomUUID(), rawId = credIdBytes(id);
  const pub = new Uint8Array(await subtle.exportKey('raw', kp.publicKey)); // 04 | x | y
  const cose = concat([0xa5, 1, 2, 3, 0x26, 0x20, 1, 0x21, 0x58, 32], pub.slice(1, 33), [0x22, 0x58, 32], pub.slice(33)); // EC2, ES256, P-256
  const auth = await authData(rpId, flags | AT, concat(new Uint8Array(16), [0, rawId.length], rawId, cose)); // zero AAGUID
  const att = concat([0xa3], cborText('fmt'), cborText('none'), cborText('attStmt'), [0xa0], cborText('authData'), cborBytes(auth));
  const selection = o.authenticatorSelection;
  const resident = ['required', 'preferred'].includes(selection?.residentKey) ||
    (selection?.residentKey === undefined && [true, 'true'].includes(selection?.requireResidentKey));
  const passkey = {
    credentialId: id, keyType: 'public-key', keyAlgorithm: 'ECDSA', keyCurve: 'P-256', keyValue: b64u(await subtle.exportKey('pkcs8', kp.privateKey)),
    rpId, rpName: o.rp.name, userHandle: o.user.id, userName: o.user.name, userDisplayName: o.user.displayName,
    counter: '0', discoverable: String(resident), creationDate: new Date().toISOString(),
  };
  const response = toJSON({
    clientDataJSON: clientData('webauthn.create', o, origin), attestationObject: att, authenticatorData: auth,
    publicKey: await subtle.exportKey('spki', kp.publicKey), publicKeyAlgorithm: -7, transports: ['internal', 'hybrid'],
  });
  const ext = o.extensions?.credProps ? { credProps: { rk: resident } } : {};
  return { passkey, result: { id: b64u(rawId), rawId: b64u(rawId), type: 'public-key', authenticatorAttachment: 'platform', clientExtensionResults: ext, response } };
}

// p: a decrypted passkey; o: PublicKeyCredentialRequestOptions as JSON.
async function passkeyGet(p, o, origin, verified = false, frame) {
  const counter = Number(p.counter || 0);
  if (!Number.isSafeInteger(counter) || counter < 0 || counter > 0xffffffff) throw new Error('Invalid signature counter');
  const auth = await authData(p.rpId, passkeyFlags(o.userVerification, verified), [], counter);
  const cd = clientData('webauthn.get', o, origin, frame);
  const key = await subtle.importKey('pkcs8', unb64u(p.keyValue), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = new Uint8Array(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, concat(auth, await sha256(cd))));
  const id = b64u(credIdBytes(p.credentialId));
  const response = toJSON({ clientDataJSON: cd, authenticatorData: auth, signature: der(sig), userHandle: p.userHandle ? unb64u(p.userHandle) : null });
  // A non-PRF authenticator can sign but cannot return secret material.
  const clientExtensionResults = requestsPrf(o, id) ? { prf: {} } : {};
  return { id, rawId: id, type: 'public-key', authenticatorAttachment: 'platform', clientExtensionResults, response };
}

export { PASSKEY_FIELDS, credIdBytes, passkeyCreate, passkeyGet, passkeyMatches };
