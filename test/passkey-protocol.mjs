import * as bw from '../platform/bitwarden.js';
import { validPasskeyOptions } from '../background/passkey-options.js';
import assert from 'node:assert/strict';
import nodeCrypto from 'node:crypto';

// Passkeys: a credential made by passkeyCreate signs assertions its public key verifies
const fromB64u = (s) => Buffer.from(s, 'base64url');

const challenge = bw.b64u(crypto.getRandomValues(new Uint8Array(32)));

const created = await bw.passkeyCreate({ challenge, rp: { name: 'Ex' }, user: { id: 'dXNlcg', name: 'ben' } }, 'https://login.example.com', 'example.com');

const pkReg = created.result.response;

assert.deepEqual(JSON.parse(fromB64u(pkReg.clientDataJSON)), { type: 'webauthn.create', challenge, origin: 'https://login.example.com', crossOrigin: false });

const regAuth = fromB64u(pkReg.authenticatorData);

assert.deepEqual(new Uint8Array(regAuth.subarray(0, 32)), new Uint8Array(nodeCrypto.createHash('sha256').update("example.com").digest()));

assert.equal(regAuth[32], 0x59, 'creating a passkey without verification only reports user presence and backup flags');

assert.deepEqual(new Uint8Array(regAuth.subarray(55, 55 + 16)), bw.credIdBytes(created.passkey.credentialId));

assert.ok(fromB64u(pkReg.attestationObject).includes(regAuth), 'attestationObject embeds authData');

async function verifyGet(passkey, publicKeyB64u) {
  const as = (await bw.passkeyGet(passkey, { challenge }, 'https://example.com')).response;
  assert.equal(fromB64u(as.authenticatorData)[32], 0x19);
  const signed = Buffer.concat([fromB64u(as.authenticatorData), nodeCrypto.createHash('sha256').update(fromB64u(as.clientDataJSON)).digest()]);
  assert.ok(nodeCrypto.verify('sha256', signed, { key: fromB64u(publicKeyB64u), format: 'der', type: 'spki' }, fromB64u(as.signature)), 'assertion verifies');
  assert.equal(as.userHandle, 'dXNlcg');
}

for (let i = 0; i < 20; i++) await verifyGet(created.passkey, pkReg.publicKey);

// DER edge cases (leading zero / high bit) vary per signature
const verificationOptions = { challenge, rp: { name: 'Ex' }, user: { id: 'dXNlcg', name: 'ben' },
  authenticatorSelection: { userVerification: 'required' } };

await assert.rejects(bw.passkeyCreate(verificationOptions, 'https://example.com', 'example.com'), /verification required/);

const verifiedCreation = await bw.passkeyCreate(verificationOptions, 'https://example.com', 'example.com', true);

assert.equal(fromB64u(verifiedCreation.result.response.authenticatorData)[32], 0x5d);

await assert.rejects(bw.passkeyGet(created.passkey, { challenge, userVerification: 'required' }, 'https://example.com'), /verification required/);

const verifiedAssertion = await bw.passkeyGet(created.passkey, { challenge, userVerification: 'required' }, 'https://example.com', true);

assert.equal(fromB64u(verifiedAssertion.response.authenticatorData)[32], 0x1d);

// An RP can present a modern passkey and legacy security keys in the same request.
const origin = 'https://login.example.com', rpId = 'example.com';
const appid = 'https://legacy.example.net/u2f';
const options = { challenge, rpId, userVerification: 'required', allowCredentials: [
  { type: 'public-key', id: 'bGVnYWN5', transports: ['usb'] },
  { type: 'public-key', id: created.result.id, transports: ['internal', 'hybrid'] },
] };
const optional = [{ appid }, { prf: {} }, { prf: { evalByCredential: {} } }, { appid, prf: {} }];
assert.deepEqual(optional.map(extensions => validPasskeyOptions('get', { ...options, extensions })),
  [true, true, true, true], 'a legacy AppID or PRF request without evaluation can use the RP-scoped passkey');

const request = { ...options, extensions: { appid, prf: {} } };
assert.equal(bw.passkeyMatches(created.passkey, rpId, request), true);
assert.equal(bw.passkeyMatches(created.passkey, 'legacy.example.net', request), false);
assert.equal(bw.passkeyMatches(created.passkey, rpId, { ...request, allowCredentials: [options.allowCredentials[0]] }), false);
const assertion = await bw.passkeyGet(created.passkey, request, origin, true);
assert.deepEqual(assertion.clientExtensionResults, {}, 'the provider claims neither a legacy AppID nor a PRF result');
assert.deepEqual(fromB64u(assertion.response.authenticatorData).subarray(0, 32), nodeCrypto.createHash('sha256').update(rpId).digest());

const input = { first: 'c2FsdA' };
for (const prf of [{ eval: input }, { evalByCredential: { [created.result.id]: input } }]) {
  const get = { ...options, extensions: { appid, prf } };
  assert.equal(validPasskeyOptions('get', get), true, 'an optional PRF input can accompany a regular assertion');
  assert.equal(bw.passkeyMatches(created.passkey, rpId, get), true);
  assert.equal(bw.passkeyMatches({ ...created.passkey, discoverable: 'true' }, rpId, get, { conditional: true }), false);
  assert.deepEqual((await bw.passkeyGet(created.passkey, get, origin, true)).clientExtensionResults, { prf: {} },
    'a non-PRF passkey must never return PRF results');
}
for (const invalid of [null, [], {}, { first: '!' }, { first: 'AQ', second: 3 }]) {
  assert.equal(validPasskeyOptions('get', { ...options, extensions: { prf: { eval: invalid } } }), false);
}
const otherId = 'AAEC';
const mixed = { ...options, allowCredentials: [...options.allowCredentials, { id: otherId, type: 'public-key' }] };
const withPrf = evalByCredential => ({ ...mixed, extensions: { appid, prf: { evalByCredential } } });
const selective = withPrf({ [otherId]: { ...input, second: 'AQ' } });
assert.equal(validPasskeyOptions('get', selective), true, 'a PRF input for a different credential leaves the vault passkey available');
assert.equal(bw.passkeyMatches(created.passkey, rpId, selective), true);
assert.equal(bw.passkeyMatches({ ...created.passkey, credentialId: 'b64.' + otherId, discoverable: 'true' }, rpId,
  selective, { conditional: true }), false);
assert.equal(bw.passkeyMatches(verifiedCreation.passkey, rpId, selective), false, 'the allow list remains restrictive');
assert.deepEqual((await bw.passkeyGet(created.passkey, selective, origin, true)).clientExtensionResults, {});
assert.equal(validPasskeyOptions('get', withPrf({ [created.result.id]: input, [otherId]: input, bGVnYWN5: input })), true);
assert.equal(validPasskeyOptions('get', { ...selective, allowCredentials: [] }), false);
assert.equal(validPasskeyOptions('get', { ...selective, allowCredentials: undefined }), false);
assert.equal(validPasskeyOptions('get', { ...options, allowCredentials: null }), false, 'a malformed list is not unrestricted');
for (const map of [null, [], { '': input }, { AQ: input }, { [otherId]: null }, { [otherId]: {} },
  { [otherId]: { first: '!' } }, { [otherId]: { ...input, second: 1 } }]) {
  assert.equal(validPasskeyOptions('get', withPrf(map)), false, 'malformed PRF credential maps use native validation');
}
for (const id of ['A', 'AA==', 'AB']) {
  assert.equal(validPasskeyOptions('get', { ...withPrf({ [id]: input }), allowCredentials: [...options.allowCredentials, { id }] }),
    false, 'PRF keys must be canonical base64url even if the same malformed ID is present in the list');
}
assert.equal(validPasskeyOptions('create', { ...verificationOptions, pubKeyCredParams: [{ alg: -7 }],
  user: { ...verificationOptions.user, displayName: 'Ben' }, extensions: { prf: {} } }), false, 'PRF registration needs a capable authenticator');
assert.equal(validPasskeyOptions('get', { ...request, allowCredentials: [options.allowCredentials[0]] }), false,
  'a hardware-only allow list still uses the browser');

for (const transports of [['hybrid'], ['cable'], ['future'], ['usb', 'hybrid'], ['nfc', 'unknown'], [], undefined]) {
  const get = { ...options, allowCredentials: [{ ...options.allowCredentials[1], transports }] };
  assert.equal(validPasskeyOptions('get', get), true, 'hybrid or unknown transports can still use a vault passkey');
  assert.equal(bw.passkeyMatches(created.passkey, rpId, get), true);
}
for (const transports of [['usb'], ['nfc'], ['ble'], ['smart-card'], ['usb', 'ble', 'nfc']]) {
  assert.equal(validPasskeyOptions('get', { ...options, allowCredentials: [options.allowCredentials[0], { id: otherId, transports }] }),
    false, 'explicitly hardware-only requests use native WebAuthn');
}
const longest = bw.b64u(new Uint8Array(1023));
const longList = id => ({ ...options, allowCredentials: [{ id }, ...options.allowCredentials] });
assert.equal(validPasskeyOptions('get', longList(longest)), true, 'a 1023-byte ID must not mask another allowed passkey');
assert.equal(bw.passkeyMatches(created.passkey, rpId, longList(longest)), true);
assert.equal(bw.passkeyMatches({ ...created.passkey, credentialId: 'b64.' + longest }, rpId, longList(longest)), true);
assert.equal(validPasskeyOptions('get', longList(bw.b64u(new Uint8Array(1024)))), false);
assert.equal(bw.passkeyMatches({ ...created.passkey, discoverable: 'true', credentialId: 'invalid' }, rpId, { challenge }),
  false, 'discoverable credentials also need a usable ID');

assert.deepEqual(bw.credIdBytes('b64.AAEC'), new Uint8Array([0, 1, 2]));

console.log('passkey create + sign ok');

export { created, pkReg, verifyGet };
