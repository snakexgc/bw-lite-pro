import { createdWindows, localStore, sendRuntime, sessionStore } from './worker-fixture.mjs';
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
} }, { origin: 'https://login.github.io', tab: { id: 1 }, url: 'https://login.github.io/sign-up?param=fixture#step' });

assert.ok(createdWindows.length, 'a registrable private suffix may be an RP ID');
assert.equal([...sessionStore.data.values()].find(row => row?.id === 'rp-2')?.loginUrl, 'https://login.github.io/sign-up');
assert.equal([...sessionStore.data.values()].find(row => row?.id === 'rp-2')?.checkVaults, true,
  'registration checks stale vaults even without excludeCredentials');

const windowsBefore = createdWindows.length;

await sendRuntime({ bwliteReq: 'rp-real', kind: 'create', options: {
  challenge: 'c'.repeat(1670), timeout: 60000, rp: { name: 'x' }, user: { id: 'dQ', name: 'u', displayName: 'User' }, pubKeyCredParams: [{ alg: -7 }],
  authenticatorSelection: { residentKey: 'required', userVerification: 'required' }, extensions: { appid: 'x' },
} }, { origin: 'https://login.github.io', tab: { id: 2 }, url: 'https://login.github.io/' });
assert.equal([...sessionStore.data.values()].find(row => row?.id === 'rp-real')?.loginUrl, 'https://login.github.io/');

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
  let request, count = 0;
  globalThis.fetch = async (url, options) => {
    count++;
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
    assert.equal(request.method, 'GET');
    assert.equal(request.headers.has('authorization'), false);
    assert.equal(request.headers.has('cookie'), false);
    const sender = { origin, tab: { id: 8 }, url: origin + '/', documentId: 'document' };
    const conditional = { bwliteReq: 'conditional', kind: 'get', options: { rpId, challenge: 'c' },
      contextId: crypto.randomUUID(), ceremonyId: crypto.randomUUID() };
    const discover = (values = {}) => sendRuntime({ ...conditional, bwliteDiscover: true, ...values }, sender);
    await Promise.all([discover(), discover()]);
    await sendRuntime({ ...conditional, selection: { account: 'absent' } }, sender);
    assert.equal(count, 2, 'one RP lookup across menu refreshes and selection');
    await discover();
    await discover({ options: { rpId, challenge: 'changed' } });
    await discover({ ceremonyId: crypto.randomUUID() });
    await discover({ ceremonyId: crypto.randomUUID() });
    assert.equal(count, 6, 'selection, a new challenge or a new ceremony cannot reuse the previous authorization');
    await discover();
    await sendRuntime({ bwliteAbort: conditional.bwliteReq }, sender);
    await discover();
    assert.equal(count, 8, 'abort discards authorizations');
    const nativeTimeout = AbortSignal.timeout;
    try {
      AbortSignal.timeout = undefined;
      request = undefined;
      await sendRuntime({ bwliteReq: 'rp-no-timeout-api', kind: 'get', options: { rpId, challenge: 'c' } },
        { origin, tab: { id: 6 }, url: origin + '/' });
      assert.equal(request.signal.aborted, false);
    } finally { AbortSignal.timeout = nativeTimeout; }
    const rejected = [
      () => Response.json({ origins: [origin] }, { headers: { 'Content-Type': 'Application/JSON' } }),
      () => Response.json({ origins: [origin] }, { headers: { 'Content-Type': 'application/problem+json' } }),
      () => Response.json({ origins: [origin] }, { status: 401 }),
      () => Response.json({ origins: [origin] }, { status: 429 }),
      () => Response.json({ origins: [origin, 1] }),
      () => new Response(null, { status: 204 }),
      () => new Response('{', { headers: { 'Content-Type': 'application/json' } }),
      () => { throw new TypeError('network failure'); },
    ];
    for (const [index, reply] of rejected.entries()) {
      let calls = 0;
      globalThis.fetch = async () => { calls++; return reply(); };
      const response = await sendRuntime({ bwliteReq: 'rp-fail-' + index, kind: 'get', options: { rpId, challenge: 'c' } },
        { origin, tab: { id: 7 }, url: origin + '/' });
      assert.equal(calls, 1);
      assert.equal(response.fallback, true);
    }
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

assert.equal(createdWindows.length, windowsBeforeL3 + 2, 'unknown transports are ignored and empty pubKeyCredParams allow ES256');

{
  const origin = 'https://accounts.google.com', rpId = 'google.com';
  const sender = { origin, tab: { id: 10 }, url: origin + '/signin' };
  const get = { bwliteReq: 'sign-in', kind: 'get', options: { challenge: 'c', rpId } };
  const previous = await sessionStore.get('b:summary8');
  try {
    const frame = { ...sender, url: 'about:srcdoc', frameId: 1, tab: { id: 10, url: sender.url } };
    for (const override of [{ frameId: 0 }, { url: 'about:other' }, { url: 'data:text/html,' },
      { origin: 'null' }, { tab: { id: 10, url: 'https://different.example/' } }]) {
      assert.equal((await sendRuntime(get, { ...frame, ...override })).fallback, true);
    }
    assert.equal((await sendRuntime({ bwliteReq: 'frame-create', kind: 'create', options: create() }, frame)).fallback, true);
    assert.equal(await sendRuntime(get, frame), null);
    await sendRuntime({ bwliteAbort: get.bwliteReq }, frame);

    await localStore.set({ neverSave: ['accounts.google.com'] });
    assert.equal(await sendRuntime({ bwlitePasskeysEnabled: true }, sender), true);
    assert.equal((await sendRuntime({ bwliteReq: 'save', kind: 'create', options: create() }, sender)).fallback, true,
      'never save suppresses registration');
    assert.equal(await sendRuntime(get, sender), null, 'never save still allows signing in');
    await sendRuntime({ bwliteAbort: get.bwliteReq }, sender);

    const passkeys = ['AQID', 'BAUG'].map(id => ({ credentialId: 'b64.' + id, rpId, userName: 'user', discoverable: 'true' }));
    await sessionStore.set({ 'b:summary8': JSON.stringify([{ a: 'b', id: 'login', name: 'Test', username: 'user', uris: [], passkeys }]) });
    const discover = { ...get, bwliteDiscover: true, options: { ...get.options,
      allowCredentials: [{ id: 'AQID' }, { id: 'BAUG' }],
      extensions: { prf: { evalByCredential: { AQID: { first: 'c2FsdA' } } } } } };
    assert.deepEqual((await sendRuntime(discover, sender)).map(row => row.credential), ['b64.BAUG'],
      'conditional suggestions exclude the credential requiring PRF');
    for (const prf of [discover.options.extensions.prf, { eval: { first: 'c2FsdA' } }]) {
      assert.equal(await sendRuntime({ ...get, options: { ...discover.options, extensions: { prf } } }, sender), null);
      const handoff = [...sessionStore.data.values()].find(row => row?.id === get.bwliteReq);
      assert.ok(handoff?.options.extensions.prf);
      assert.ok(!JSON.stringify(handoff).includes('c2FsdA'), 'PRF inputs stay out of session storage');
      await sendRuntime({ bwliteAbort: get.bwliteReq }, sender);
    }
    await localStore.set({ enablePasskeys: false });
    assert.equal((await sendRuntime(get, sender)).fallback, true);
    assert.deepEqual(await sendRuntime(discover, sender), []);
  } finally {
    await localStore.remove(['neverSave', 'enablePasskeys']);
    await sessionStore.set(previous);
  }
}

for (const k of sessionStore.data.keys()) if (k.startsWith('pk:')) sessionStore.data.delete(k);
