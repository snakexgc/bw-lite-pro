import { createdWindows, sendRuntime, sessionStore } from './worker-fixture.mjs';
import assert from 'node:assert/strict';
import { oldFetch } from './transport.mjs';

const fallback = await sendRuntime({ bwliteReq: 'rp-1', kind: 'create', options: {
  challenge: 'c', rp: { id: 'github.io', name: 'x' }, user: { id: 'dQ', name: 'u', displayName: 'User' }, pubKeyCredParams: [{ alg: -7 }],
} }, { origin: 'https://login.github.io', tab: { id: 1 }, url: 'https://login.github.io/' });

assert.equal(fallback.fallback, true, 'a private public suffix cannot be an RP ID');

const pagesFallback = await sendRuntime({ bwliteReq: 'rp-pages', kind: 'create', options: {
  challenge: 'c', rp: { id: 'pages.dev', name: 'x' }, user: { id: 'dQ', name: 'u', displayName: 'User' }, pubKeyCredParams: [{ alg: -7 }],
} }, { origin: 'https://app.pages.dev', tab: { id: 1 }, url: 'https://app.pages.dev/' });

assert.equal(pagesFallback.fallback, true, 'a private pages.dev suffix cannot be an RP ID');

const malformedAllow = await sendRuntime({ bwliteReq: 'pk-malformed', kind: 'get', options: {
  challenge: 'c', allowCredentials: [{ id: 'ok' }, { noId: true }],
} }, { origin: 'https://app.example', tab: { id: 1 }, url: 'https://app.example/' });

assert.equal(malformedAllow.fallback, true, 'malformed allowCredentials never broaden a restricted request');

await sendRuntime({ bwliteReq: 'rp-2', kind: 'create', options: {
  challenge: 'c', rp: { id: 'login.github.io', name: 'x' }, user: { id: 'dQ', name: 'u', displayName: 'User' }, pubKeyCredParams: [{ alg: -7 }],
} }, { origin: 'https://login.github.io', tab: { id: 1 }, url: 'https://login.github.io/' });

assert.ok(createdWindows.length, 'a registrable private suffix may be an RP ID');

const windowsBefore = createdWindows.length;

await sendRuntime({ bwliteReq: 'rp-real', kind: 'create', options: {
  challenge: 'c'.repeat(1670), timeout: 60000, rp: { name: 'x' }, user: { id: 'dQ', name: 'u', displayName: 'User' }, pubKeyCredParams: [{ alg: -7 }],
  authenticatorSelection: { residentKey: 'required', userVerification: 'required' }, extensions: { appid: 'x' },
} }, { origin: 'https://login.github.io', tab: { id: 2 }, url: 'https://login.github.io/' });

// tab 1 has rp-2 pending
assert.equal(createdWindows.length, windowsBefore + 1, 'everyday options (timeout, UV, residentKey, extensions) open bw lite+');

const securityKey = await sendRuntime({ bwliteReq: 'rp-key', kind: 'create', options: {
  challenge: 'c', rp: { name: 'x' }, user: { id: 'dQ', name: 'u', displayName: 'User' }, pubKeyCredParams: [{ alg: -7 }],
  authenticatorSelection: { authenticatorAttachment: 'cross-platform' },
} }, { origin: 'https://login.github.io', tab: { id: 1 }, url: 'https://login.github.io/' });

assert.equal(securityKey.fallback, true, 'a request for a security key goes to the browser');

await sendRuntime({ bwliteReq: 'rp-3', kind: 'create', options: {
  challenge: 'c', rp: { name: 'x' }, user: { id: 'dQ', name: 'u', displayName: 'User' }, pubKeyCredParams: [{ alg: -7 }],
} }, { origin: 'https://localhost', tab: { id: 3 }, url: 'https://localhost/' });

// One pending request per tab (tab 1 still has rp-2); WebAuthn L3 tolerates unknown transports and empty pubKeyCredParams.
const create = (extra = {}) => ({ challenge: 'c', rp: { name: 'x' }, user: { id: 'dQ', name: 'u', displayName: 'User' }, pubKeyCredParams: [{ alg: -7 }], ...extra });

{
  const origin = 'https://signin.example.org', rpId = 'example.net';
  let request;
  globalThis.fetch = async (url, options) => {
    request = new Request(url, options);
    return Response.json({ origins: [origin] });
  };
  try {
    const result = await sendRuntime({ bwliteReq: 'rp-related', kind: 'create', options: create({ rp: { id: rpId, name: 'x' } }) },
      { origin, tab: { id: 6 }, url: origin + '/' });
    assert.equal(result, null, 'an authorized related origin may open the passkey popup');
    assert.equal(request.url, 'https://example.net/.well-known/webauthn');
    assert.equal(request.redirect, 'follow');
    assert.equal(request.credentials, 'omit');
    assert.equal(request.referrerPolicy, 'no-referrer');
  } finally { globalThis.fetch = oldFetch; }
}

const dup = await sendRuntime({ bwliteReq: 'rp-dup', kind: 'create', options: create() },
  { origin: 'https://login.github.io', tab: { id: 1 }, url: 'https://login.github.io/' });

assert.equal(dup.error?.name, 'NotAllowedError', 'a second passkey request from the same tab opens no window');

const windowsBeforeL3 = createdWindows.length;

await sendRuntime({ bwliteReq: 'rp-cable', kind: 'get', options: { challenge: 'c', allowCredentials: [{ id: 'x', transports: ['cable'] }] } },
  { origin: 'https://login.github.io', tab: { id: 4 }, url: 'https://login.github.io/' });

await sendRuntime({ bwliteReq: 'rp-noparams', kind: 'create', options: create({ pubKeyCredParams: [] }) },
  { origin: 'https://login.github.io', tab: { id: 5 }, url: 'https://login.github.io/' });

assert.equal(createdWindows.length, windowsBeforeL3 + 1, 'external-only transports use the browser and empty pubKeyCredParams allow ES256');

for (const k of sessionStore.data.keys()) if (k.startsWith('pk:')) sessionStore.data.delete(k);
