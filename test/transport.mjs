import { accessFixture, routedResponse } from './auth-fixtures.mjs';
import assert from 'node:assert/strict';
import * as bw from '../platform/bitwarden.js';
import { PASSWORD } from './environment.mjs';

// Offline checks
assert.equal((await bw.totp('otpauth://totp/x?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&digits=8', 59e3)).code, '94287082');

// RFC 6238
assert.equal((await bw.totp('GEZD GNBV GY3T QOJQ GEZD GNBV GY3T QOJQ', 1111111109e3)).code, '081804');

await assert.rejects(bw.totp('otpauth://totp/x?secret=JBSWY3DPEHPK3PXP&digits=7'), /digits/i);

await assert.rejects(bw.totp('otpauth://totp/x?secret=JBSWY3DPEHPK3PXP&digits=100000'), /digits/i);

await assert.rejects(bw.totp('otpauth://totp/x?secret=JBSWY3DPEHPK3PXP&period=-1'), /period/i);

await assert.rejects(bw.totp('otpauth://totp/x?secret=JBSWY3DPEHPK3PXP&period=999999999'), /period/i);

await assert.rejects(bw.totp('otpauth://totp/x?secret=JBSWY3DPEHPK3PXP&algorithm=MD5'), /algorithm/i);

await assert.rejects(bw.totp('otpauth://totp/x?secret=&digits=6'), /secret/i);

const k = crypto.getRandomValues(new Uint8Array(64));

assert.equal(new TextDecoder().decode(await bw.decrypt(await bw.encrypt('héllo', k), k)), 'héllo');

await assert.rejects(bw.decrypt(await bw.encrypt('x', k), crypto.getRandomValues(new Uint8Array(64))), /MAC mismatch/);

const jwt = accessFixture('user@example.test', 'user');

const oldFetch = globalThis.fetch;

{
  const session = { server: 'https://vault.example', tokens: { access: jwt } };
  const sdk = { sdk: true };
  const read = options => bw.api(session, '/sync', 'GET', undefined, undefined, options);
  try {
    globalThis.fetch = async () => new Response('{"valid":true}', { headers: { 'Content-Type': 'text/plain' } });
    assert.equal(await read(), undefined, 'TypeScript JSON endpoints ignore a text body');
    await assert.rejects(read(sdk), /expected a JSON response/);
    globalThis.fetch = async () => new Response('{"valid":true}', { headers: { 'Content-Type': 'application/vnd.bitwarden+json' } });
    assert.deepEqual(await read(sdk), { valid: true });
    assert.equal(await read(), undefined);
    globalThis.fetch = async () => new Response(null, { status: 204 });
    assert.equal(await read(), undefined);
    await assert.rejects(read(sdk), /expected a JSON response/);
    const trashSession = { ...session, tokens: { access: jwt } };
    globalThis.fetch = async input => routedResponse(input, new Response(null, { status: 204 }));
    assert.equal(await bw.deleteCipher(trashSession, crypto.randomUUID()), undefined);
    globalThis.fetch = async () => Response.json({ valid: true }, { status: 202 });
    await assert.rejects(read(), { messageId: 'apiFailed' });
    assert.deepEqual(await read(sdk), { valid: true });
  } finally { globalThis.fetch = oldFetch; }
}

{
  const configRequests = [];
  const saved = {};
  const storage = { get: async key => ({ [key]: saved[key] }), set: async values => Object.assign(saved, values) };
  globalThis.fetch = async (input, options) => {
    const request = new Request(input, options);
    configRequests.push([new URL(request.url).pathname, request.headers.get('Content-Type') ?? undefined]);
    return request.url.endsWith('/config') ? Response.json({ featureStates: { 'pm-27060-password-prelogin-from-sdk': true } }) :
      routedResponse(request, Response.json({ kdfSettings: { kdfType: 0, iterations: 5000 }, salt: 'Synthetic server salt' }));
  };
  try {
    const server = 'https://config-cache.example';
    await bw.prelogin(server, 'alice@example.test', 'device', storage);
    const reopened = await import('../auth/prelogin.js?reopened-config-cache');
    const kdf = await reopened.prelogin(server, 'alice@example.test', 'device', storage);
    assert.equal(kdf.unlockSalt, 'synthetic server salt');
    assert.deepEqual(configRequests, [['/api/config', undefined],
      ['/identity/accounts/prelogin/password', 'application/json'], ['/identity/accounts/prelogin/password', 'application/json']],
    'reopening the popup reads the current server flag without repeating the config request');
    const options = { status: 201, headers: { 'Content-Type': 'application/vnd.bitwarden+json' } };
    globalThis.fetch = async input => routedResponse(input, new Response(JSON.stringify({ kdfSettings: { kdfType: 0, iterations: 5000 }, salt: null }), options));
    const fallback = await bw.prelogin(server, ' ALICE@Example.Test ', 'device', storage);
    assert.deepEqual(await bw.makeMasterKey(PASSWORD, ' ALICE@Example.Test ', fallback),
      await bw.makeMasterKey(PASSWORD, 'alice@example.test', { kdf: 0, kdfIterations: 5000 }));
    globalThis.fetch = async input => routedResponse(input, Response.json({ kdfSettings: { kdfType: 0, iterations: 5000 }, salt: 12 }));
    await assert.rejects(bw.prelogin(server, 'alice@example.test', 'device', storage), { messageId: 'preloginFailed' });
  } finally { globalThis.fetch = oldFetch; }
}

{
  const requests = [];
  globalThis.fetch = async (url, options) => {
    if (url instanceof Request && url.method === 'PUT') {
      requests.push({ url: url.url, options: { method: url.method, credentials: url.credentials, cache: url.cache, headers: Object.fromEntries(url.headers) } });
      return routedResponse(url, Response.json({}));
    }
    requests.push({ url, options });
    return Response.json(url.endsWith('/accounts/prelogin/password') ? { kdfSettings: { kdfType: 0, iterations: 5000 } }
      : url.endsWith('/connect/token') ? { access_token: jwt, token_type: 'Bearer', expires_in: 3600 } : {});
  };
  try {
    for (const server of ['http://vault.example.test', 'http://localhost.example.test', 'http://127.0.0.1.example.test',
      'http://192.168.1.2', 'http://[::2]', 'http://[::ffff:c000:201]']) {
      const error = { messageId: 'vaultRequiresHttps' };
      await assert.rejects(bw.prelogin(server, 'alice@example.test'), error);
      await assert.rejects(bw.login(server, 'alice@example.test', PASSWORD, 'device', { kind: 'email', value: 'fixture' }), error);
      await assert.rejects(bw.refresh(server, 'fixture-refresh'), error);
      for (const expires of [0, Infinity]) {
        await assert.rejects(bw.api({ server, tokens: { access: 'fixture-access', refresh: 'fixture-refresh', expires } }, '/sync'), error);
      }
    }
    for (const address of ['vault.example', 'https://user@vault.example', 'https://user:pw@vault.example',
      'https://vault.example?path=one', 'https://vault.example/#anchor', 'https://vault.example\\extra']) {
      assert.throws(() => bw.urls(address), { messageId: 'invalidVaultServer' });
    }
    const session = { server: 'https://vault.example/warden', tokens: { access: 'x.' + btoa(JSON.stringify({ sub: 'user', client_id: 'browser', exp: 0 })) + '.x', refresh: 'fixture-refresh', expires: 0 } };
    for (const path of ['//other.example/sync', '../sync', '/../../out', '/%2e%2e/out']) {
      await assert.rejects(bw.api(session, path), { messageId: 'invalidVaultApiPath' });
    }
    await assert.rejects(bw.api(session, '/sync', 'GET', undefined, async () => false), { messageId: 'vaultClosedDuringSave' });
    assert.equal(requests.length, 0, 'rejected endpoints and unauthorised operations send no login, refresh or bearer data');
    for (const host of ['localhost', 'localhost.', '127.0.0.9', '[::1]', '[::ffff:127.0.0.9]']) {
      const base = 'http://' + host + ':8099/warden';
      assert.equal(bw.urls(base + '/').api, new URL(base).href + '/api');
    }
    assert.equal(bw.urls('HTTPS://VAULT.BITWARDEN.EU:443/').identity, 'https://identity.bitwarden.eu');
    assert.deepEqual(bw.urls('https://vault.bitwarden-gov.com/'), { api: 'https://api.bitwarden-gov.com', identity: 'https://identity.bitwarden-gov.com' });
    assert.deepEqual(bw.urls(session.server + '///'), { api: session.server + '/api', identity: session.server + '/identity' });
    await bw.prelogin(session.server, 'alice@example.test');
    await bw.api(session, '/sync');
    assert.deepEqual(requests.map(r => r.url), [session.server + '/api/config', session.server + '/identity/accounts/prelogin/password',
      session.server + '/identity/connect/token', session.server + '/api/sync']);
    assert.equal(requests[0].options.headers['Bitwarden-Client-Version'], '2026.12.0');
    assert.equal(requests[0].options.headers['Bitwarden-Package-Type'], 'Chrome Extension');
    assert.equal(requests[0].options.headers.Accept, 'application/json');
    assert.equal(requests[3].options.headers.Pragma, 'no-cache');
    await bw.api(session, '/sync', 'GET', undefined, undefined, { refreshBefore: true });
    assert.deepEqual(requests.slice(-2).map(r => new URL(r.url).pathname), ['/warden/identity/connect/token', '/warden/api/sync']);
    session.tokens.access = 'a.' + Buffer.from(JSON.stringify({ sub: 'user', exp: Math.floor(Date.now() / 1000) + 240 })).toString('base64url') + '.b';
    await bw.api(session, '/sync');
    assert.deepEqual(requests.slice(-2).map(r => new URL(r.url).pathname), ['/warden/identity/connect/token', '/warden/api/sync'],
      'an ordinary API call renews a token with less than five minutes remaining');
    const soon = `x.${Buffer.from(JSON.stringify({ sub: 'user', exp: Math.floor(Date.now() / 1000) + 240, client_id: 'fixture-browser' })).toString('base64url')}.x`;
    await bw.api({ ...session, tokens: { access: soon, refresh: 'fixture-refresh', expires: Infinity } }, '/sync');
    assert.equal(new URLSearchParams(requests.at(-2).options.body).get('client_id'), 'fixture-browser');
    const cloudAccess = `x.${Buffer.from(JSON.stringify({ sub: 'user', exp: Math.floor(Date.now() / 1000) + 900 })).toString('base64url')}.x`;
    await bw.api({ server: 'https://vault.bitwarden.com', tokens: { access: cloudAccess } }, '/sync');
    await bw.api({ server: 'https://vault.bitwarden.eu', tokens: { access: cloudAccess } }, '/ciphers/item', 'PUT', { type: 1 });
    assert.deepEqual(requests.slice(-2).map(r => r.url), [
      'https://api.bitwarden.com/sync', 'https://api.bitwarden.eu/ciphers/item',
    ], 'cloud APIs use their single-slash root');
    await bw.deleteCipher({ ...session, tokens: { access: jwt } }, crypto.randomUUID());
    assert.equal(new Headers(requests.at(-1).options.headers).get('accept'), null, 'soft delete does not request a JSON response');
    await bw.api({ ...session, getDeviceId: async () => 'fixture-device' }, '/ciphers', 'POST', { type: 1 }, undefined, { sdk: true });
    const sdkWrites = requests.splice(-2);
    for (const { url, options } of sdkWrites) {
      assert.equal(new Request(url, options).credentials, 'same-origin');
      assert.equal(new Request(url, options).cache, 'default');
      const headers = new Headers(options.headers);
      assert.equal(headers.get('Bitwarden-Package-Type'), null);
      assert.equal(headers.get('Accept'), null);
    }
    assert.equal(sdkWrites[1].options.headers['Device-Identifier'], 'fixture-device');
    assert.equal(sdkWrites[1].options.headers['Content-Type'], 'application/json');
    for (const { options } of requests) {
      assert.equal(new Request('https://vault.example', options).redirect, 'follow');
      assert.equal(options.credentials, 'include');
      assert.equal(new Request('https://vault.example', options).referrerPolicy, '');
    }
  } finally { globalThis.fetch = oldFetch; }
}

export { jwt, k, oldFetch };
