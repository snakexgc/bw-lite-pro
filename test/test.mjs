// Offline checks for bw.js; add --integration to run the optional throwaway Vaultwarden checks:
//   docker run -d --name bwlite-vw -p 127.0.0.1:8099:80 -e I_REALLY_WANT_VOLATILE_STORAGE=true vaultwarden/server
//   node test/test.mjs --integration
import assert from 'node:assert/strict';
import nodeCrypto from 'node:crypto';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import * as bw from '../bw.js';
import { cacheSavedCipher, cipherPlacement, clearLegacyLists, legacyIndexes, readVaultIndex, readVaultItem, vaultItemIsCurrent, writeVaultList, writeVaultSummary } from '../vault-cache.js';
import { mutateAccounts, readAccountsWithoutLegacyTrust, vaultApiSession, withStateLock } from '../coord.js';
import { fillTab, findFillSites, loginsBySite } from '../autofill.js';
import { removePendingSave } from '../pending-saves.js';
import { encryptedLoginOptions, readLoginOptions } from '../login-options.js';
import { loginReviewFields, normalizeLoginReviewDraft } from '../login-review-fields.js';

const readSource = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
globalThis.hashwasm = createRequire(import.meta.url)('../vendor/argon2.umd.min.js');
const SERVER = process.env.SERVER || 'http://localhost:8099';
const PASSWORD = 'correct horse battery staple';

// Offline checks
assert.equal((await bw.totp('otpauth://totp/x?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&digits=8', 59e3)).code, '94287082'); // RFC 6238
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
const jwt = `x.${Buffer.from(JSON.stringify({ sub: 'user' })).toString('base64url')}.x`;
const oldFetch = globalThis.fetch;
{
  const session = { server: 'https://vault.example', tokens: { access: 'fixture-token' } };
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
    assert.equal(await bw.api(session, '/ciphers/item/delete', 'PUT', undefined, undefined, { sdk: true, expectJson: false }), undefined);
    globalThis.fetch = async () => Response.json({ valid: true }, { status: 202 });
    await assert.rejects(read(), { messageId: 'apiFailed' });
    assert.deepEqual(await read(sdk), { valid: true });
  } finally { globalThis.fetch = oldFetch; }
}
{
  const configRequests = [];
  const saved = {};
  const storage = { get: async key => ({ [key]: saved[key] }), set: async values => Object.assign(saved, values) };
  globalThis.fetch = async (url, options) => {
    configRequests.push([new URL(url).pathname, options.headers['Content-Type']]);
    return url.endsWith('/config') ? Response.json({ featureStates: { 'pm-27060-password-prelogin-from-sdk': true } }) :
      Response.json({ kdf: 0, kdfIterations: 5000, salt: 'Synthetic server salt' });
  };
  try {
    const server = 'https://config-cache.example';
    await bw.prelogin(server, 'alice@example.test', 'device', storage);
    const reopened = await import('../bw.js?reopened-config-cache');
    const kdf = await reopened.prelogin(server, 'alice@example.test', 'device', storage);
    assert.equal(kdf.unlockSalt, 'Synthetic server salt');
    assert.deepEqual(configRequests, [['/api/config', undefined],
      ['/identity/accounts/prelogin/password', 'application/json'], ['/identity/accounts/prelogin/password', 'application/json']],
    'reopening the popup reads the current server flag without repeating the config request');
  } finally { globalThis.fetch = oldFetch; }
}
{
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    return Response.json(url.endsWith('/accounts/prelogin/password') ? { kdf: 0, kdfIterations: 5000 }
      : url.endsWith('/connect/token') ? { access_token: 'fresh', expires_in: 3600 } : {});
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
    const session = { server: 'https://vault.example/warden', tokens: { access: 'fixture-access', refresh: 'fixture-refresh', expires: 0 } };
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
    assert.equal(requests[0].options.headers['Bitwarden-Client-Version'], '2026.11.0');
    assert.equal(requests[0].options.headers['Bitwarden-Package-Type'], 'Chrome Extension');
    assert.equal(requests[0].options.headers.Accept, 'application/json');
    assert.equal(requests[3].options.headers.Pragma, 'no-cache');
    await bw.api(session, '/sync', 'GET', undefined, undefined, { refreshBefore: true });
    assert.deepEqual(requests.slice(-2).map(r => new URL(r.url).pathname), ['/warden/identity/connect/token', '/warden/api/sync']);
    session.tokens.expires = Date.now() + 4 * 60e3;
    await bw.api(session, '/sync');
    assert.deepEqual(requests.slice(-2).map(r => new URL(r.url).pathname), ['/warden/identity/connect/token', '/warden/api/sync'],
      'an ordinary API call renews a token with less than five minutes remaining');
    const soon = `x.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 240, client_id: 'fixture-browser' })).toString('base64url')}.x`;
    await bw.api({ ...session, tokens: { access: soon, refresh: 'fixture-refresh', expires: Infinity } }, '/sync');
    assert.equal(new URLSearchParams(requests.at(-2).options.body).get('client_id'), 'fixture-browser');
    await bw.api({ server: 'https://vault.bitwarden.com', tokens: { access: 'fixture-access' } }, '/sync');
    await bw.api({ server: 'https://vault.bitwarden.eu', tokens: { access: 'fixture-access' } }, '/ciphers/item', 'PUT', { type: 1 });
    assert.deepEqual(requests.slice(-2).map(r => r.url), [
      'https://api.bitwarden.com/sync', 'https://api.bitwarden.eu/ciphers/item',
    ], 'cloud APIs use their single-slash root');
    await bw.deleteCipher(session, 'item');
    assert.equal(requests.at(-1).options.headers.Accept, undefined, 'soft delete does not request a JSON response');
    await bw.api({ ...session, getDeviceId: async () => 'fixture-device' }, '/ciphers', 'POST', { type: 1 }, undefined, { sdk: true });
    const sdkWrites = requests.splice(-2);
    for (const { url, options } of sdkWrites) {
      assert.equal(new Request(url, options).credentials, 'same-origin');
      assert.equal(new Request(url, options).cache, 'default');
      assert.equal(options.headers['Bitwarden-Package-Type'], undefined);
      assert.equal(options.headers.Accept, undefined);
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
{
  const paths = [];
  let preloginStatus = 404, iterations = 5000;
  globalThis.fetch = async url => {
    const { pathname } = new URL(url);
    paths.push(pathname);
    if (pathname.endsWith('/config')) return Response.json({});
    return Response.json({ kdf: 0, kdfIterations: iterations }, { status: preloginStatus });
  };
  try {
    await assert.rejects(bw.prelogin('https://vault.example', 'login@example.test'), { messageId: 'preloginFailed' });
    assert.deepEqual(paths.splice(0), ['/api/config', '/identity/accounts/prelogin/password']);
    await assert.rejects(bw.prelogin('https://vault.bitwarden.com', 'login@example.test'), { messageId: 'preloginFailed' });
    assert.deepEqual(paths.splice(0), ['/config', '/accounts/prelogin/password']);
    preloginStatus = 429;
    await assert.rejects(bw.prelogin('https://vault.example', 'login@example.test'), { messageId: 'preloginFailed' });
    assert.deepEqual(paths.splice(0), ['/identity/accounts/prelogin/password']);
    preloginStatus = 200;
    iterations = 4999;
    await assert.rejects(bw.login('https://vault.example', 'login@example.test', PASSWORD, 'device'), { messageId: 'invalidPreloginKdf' });
    assert.deepEqual(paths, ['/api/config', '/identity/accounts/prelogin/password'], 'a KDF downgrade sends no password grant');
  } finally { globalThis.fetch = oldFetch; }
}
{
  const account = { id: 'concurrent-refresh', server: 'https://vault.example', protectedKey: 'current',
    tokens: { access: 'old', refresh: 'refresh-old', expires: 0 } };
  let accounts = [account], grants = 0, rejectReads = false;
  const calls = [];
  const local = {
    get: async () => ({ accounts: structuredClone(accounts) }),
    set: async changed => { accounts = structuredClone(changed.accounts); },
  };
  const session = () => vaultApiSession(account, local, update => mutateAccounts(local, update));
  globalThis.fetch = async (url, options) => {
    if (url.endsWith('/connect/token')) {
      grants++;
      assert.equal(new URLSearchParams(options.body).get('refresh_token'), grants === 1 ? 'refresh-old' : 'refresh-new');
      return Response.json({ access_token: grants === 1 ? 'fresh' : 'renewed', refresh_token: 'refresh-new', expires_in: 3600 });
    }
    calls.push([options.method, options.headers.Authorization]);
    const accepted = options.headers.Authorization === 'Bearer renewed' ||
      (!rejectReads && options.headers.Authorization === 'Bearer fresh');
    return Response.json({}, { status: accepted ? 200 : 401 });
  };
  try {
    await Promise.all([bw.api(session(), '/sync'), bw.api(session(), '/sync')]);
    assert.equal(grants, 1, 'concurrent reads share one near-expiry token refresh');
    assert.equal(accounts[0].tokens.refresh, 'refresh-new');
    assert.equal(calls.filter(([, auth]) => auth === 'Bearer fresh').length, 2);
    rejectReads = true;
    await assert.rejects(bw.api(session(), '/sync'), { messageId: 'apiFailed' });
    assert.deepEqual(calls.slice(-2), [['GET', 'Bearer fresh'], ['GET', 'Bearer fresh']],
      'an unauthorized read is retried with the normal expiration check');
    assert.equal(grants, 1);
    await assert.rejects(bw.api(session(), '/sends/file', 'POST', new FormData(), undefined, { sdk: true, expectJson: false }), { messageId: 'apiFailed' });
    assert.deepEqual(calls.slice(-1), [['POST', 'Bearer fresh']]);
    await assert.rejects(bw.api(session(), '/ciphers', 'POST', { type: 1 }, undefined, { sdk: true }), { messageId: 'apiFailed' });
    assert.deepEqual(calls.slice(-2), [['POST', 'Bearer fresh'], ['POST', 'Bearer fresh']]);
    assert.equal(grants, 1, 'the browser SDK returns 401 for client-managed tokens without replaying the write');
  } finally { globalThis.fetch = oldFetch; }
}
{
  const server = 'https://vault.example';
  const email = 'login@example.test';
  const deviceId = 'test-device';
  const kdf = { kdf: 0, kdfIterations: 5000 };
  const requests = [];
  let challenge = { TwoFactorProviders2: { '0': null, '1': { Email: 'l***@example.test' }, '7': {} } };
  globalThis.fetch = async (url, options) => {
    requests.push({ url, ...options });
    if (url.endsWith('/config')) return Response.json({ featureStates: { 'pm-27060-password-prelogin-from-sdk': false } });
    if (url.endsWith('/accounts/prelogin/password')) return Response.json({ ...kdf, salt: 'ignored with the SDK flag off' });
    if (url.endsWith('/two-factor/send-email-login') || url.endsWith('/accounts/resend-new-device-otp'))
      return { ok: true, status: 204, json() { assert.fail('sending verification email does not use the response body'); } };
    return Response.json(challenge, { status: 400 });
  };
  const login = (code, remember) => bw.login(server, email, PASSWORD, deviceId, code, remember);
  const grant = () => new URLSearchParams(requests.at(-1).body);
  try {
    const required = await login(undefined, 'old-token').catch(e => e);
    assert.deepEqual(required.methods, ['2fa', 'email'], 'only supported two-step login methods are offered');
    assert.equal(grant().get('twoFactorProvider'), '5', 'try the remembered token first');
    assert.equal(grant().get('twoFactorToken'), 'old-token');
    assert.equal(requests.length, 3, 'opening the authenticator prompt sends no email');
    assert.equal(requests[0].url, `${server}/api/config`);
    assert.equal(requests[0].headers['Device-Identifier'], deviceId);
    assert.equal(requests[1].headers['Device-Identifier'], deviceId);
    assert.equal(requests[2].headers['Auth-Email'], undefined);
    assert.equal(grant().get('deviceName'), 'chrome');
    assert.match(requests[2].body, /(?:^|&)scope=api%20offline_access(?:&|$)/);
    const hash = grant().get('password');
    assert.equal(hash, await bw.passwordHash(await bw.makeMasterKey(PASSWORD, email, kdf), PASSWORD));
    await required.sendEmail();
    const sent = requests.at(-1);
    assert.equal(sent.url, `${server}/api/two-factor/send-email-login`);
    assert.equal(sent.headers['Device-Identifier'], deviceId);
    assert.equal(new Request(sent.url, sent).redirect, 'follow');
    assert.deepEqual(JSON.parse(sent.body), { email, masterPasswordHash: hash, deviceIdentifier: deviceId,
      ssoEmail2FaSessionToken: '', authRequestAccessCode: '', authRequestId: '' });

    const beforeCode = requests.length;
    await assert.rejects(required.continueLogin(PASSWORD, { kind: 'email', value: '012345' }));
    assert.equal(requests.length, beforeCode + 1, 'submitting an OTP reuses that challenge’s prelogin settings');
    assert.equal(requests.at(-1).url, `${server}/identity/connect/token`);

    for (const [kind, provider] of [['2fa', '0'], ['email', '1']]) {
      await assert.rejects(login({ kind, value: '012345' }, 'old-token'));
      assert.equal(grant().get('twoFactorProvider'), provider);
      assert.equal(grant().get('twoFactorToken'), '012345');
      assert.equal(grant().get('twoFactorRemember'), '0');
      await assert.rejects(login({ kind, value: '012345', remember: true }));
      assert.equal(grant().get('twoFactorRemember'), '1');
    }
    challenge = { twoFactorProviders2: { '1': {} } };
    await assert.rejects(login(), e => e.methods?.join() === 'email', 'offer email for accounts that only have email verification');
    challenge = { TwoFactorProviders: [0, '1', 7] };
    await assert.rejects(login(), e => e.methods?.join() === '2fa,email', 'accept a provider list from older servers');
    challenge = { TwoFactorProviders2: { '7': {} } };
    await assert.rejects(login(), e => e.messageId === 'unsupportedTwoFactor', 'passkey-only accounts have no supported method');
    challenge = { ErrorModel: { Message: 'new device verification required' } };
    const device = await login().catch(e => e);
    assert.deepEqual(device.methods, ['device']);
    await device.resendDevice();
    assert.equal(requests.at(-1).url, `${server}/api/accounts/resend-new-device-otp`);
    assert.deepEqual(JSON.parse(requests.at(-1).body), { email, masterPasswordHash: hash });
    await assert.rejects(login({ kind: 'device', value: '012345' }));
    assert.equal(grant().get('newDeviceOtp'), '012345');
    assert.equal(grant().has('twoFactorProvider'), false);
  } finally {
    globalThis.fetch = oldFetch;
  }
}
let savedBody;
globalThis.fetch = async (_url, options) => {
  savedBody = JSON.parse(options.body);
  return Response.json({ id: 'saved' });
};
const rawUnknown = { id: 'raw', revisionDate: '1', type: 1, data: { opaque: 'old response data' }, futureField: { opaque: 'keep' }, login: {} };
await bw.saveCipher({ server: 'https://vault.example', tokens: { access: jwt, expires: Date.now() + 60e3 } }, k,
  { id: 'raw', raw: rawUnknown, key: k, password: 'old', uris: [] },
  { name: 'Name', username: 'u', password: 'new', totp: '', notes: '', uris: [] });
const submittedBody = savedBody;
{
  const otherSecret = await bw.encrypt('unused secret', k);
  const raw = { ...rawUnknown, key: await bw.encrypt(k, k), viewPassword: false, login: { password: otherSecret, totp: otherSecret,
    fido2Credentials: [{ keyValue: 'unreadable private key' }] },
    fields: [{ type: 1, value: 'unreadable custom field' }] };
  const editable = await bw.decryptLogin(raw, {}, k, 'edit');
  for (const field of ['password', 'totp', 'passkeys', 'fields']) assert.equal(editable[field], undefined, field);
  await bw.saveCipher({ server: 'https://vault.example', tokens: { access: jwt, expires: Infinity } }, k,
    editable, { ...editable, name: 'New name', password: '', totp: '' });
  assert.equal(savedBody.login.totp, otherSecret);
  assert.equal(savedBody.login.password, otherSecret);
  assert.deepEqual(savedBody.login.fido2Credentials, raw.login.fido2Credentials);
  assert.deepEqual(savedBody.fields, raw.fields);
  const unlockedEdit = await bw.decryptLogin({ ...raw, viewPassword: true }, {}, k, 'edit');
  assert.equal(unlockedEdit.totp, 'unused secret');
  assert.equal(unlockedEdit.password, 'unused secret');
  assert.equal(unlockedEdit.fields, undefined);
  savedBody = submittedBody;
}
await assert.rejects(bw.saveCipher({ server: 'https://vault.example', tokens: { access: jwt, expires: Date.now() + 60e3 } }, k,
  { id: 'raw', raw: rawUnknown, key: k, password: 'old', uris: [] },
  { name: 'Name', username: 'u', password: 'new', totp: '', notes: '', uris: [] }, async () => false),
  e => e.messageId === 'vaultClosedDuringSave', 'a save revoked during preparation must stop before submitting the cipher');
assert.equal(savedBody, submittedBody, 'revoking the confirmation leaves the network untouched');
globalThis.fetch = oldFetch;
assert.ok(!Object.hasOwn(savedBody, 'futureField') && !Object.hasOwn(savedBody, 'id') && !Object.hasOwn(savedBody, 'revisionDate'),
  'cipher writes use the request model rather than echoing response fields');
assert.ok(!Object.hasOwn(savedBody, 'data'), 'a legacy response mirror is not emitted on edit');
assert.equal(savedBody.lastKnownRevisionDate, '1', 'edits keep the revision captured by the form for optimistic concurrency');
await assert.rejects(bw.saveCipher({ server: 'https://vault.example', tokens: { access: jwt, expires: Date.now() + 60e3 } }, k,
  { id: 'ro', raw: { edit: false }, key: k }, { name: 'x', username: '', password: '', totp: '', notes: '', uris: [] }), /read-only/i);
await assert.rejects(bw.saveCipher({ server: 'https://vault.example', tokens: { access: jwt, expires: Date.now() + 60e3 } }, k,
  { id: 'missing' }, { name: 'x', username: '', password: '', totp: '', notes: '', uris: [] }), /incomplete/i);
const item = (uris, m) => ({ uris, m });
assert.ok(bw.matches(item(['https://accounts.google.com/login']), 'https://mail.google.com/'));
assert.ok(bw.matches(item(['github.com']), 'https://github.com/login'));
assert.ok(!bw.matches(item(['https://a.co.uk']), 'https://b.co.uk/'));
assert.ok(!bw.matches(item(['http://192.168.1.10']), 'http://10.0.1.10/'));
assert.ok(!bw.matches(item(['androidapp://com.foo']), 'https://evil.com/'));
assert.equal(bw.baseDomain('login.github.io'), 'login.github.io');
assert.equal(bw.baseDomain('foo.pages.dev'), 'foo.pages.dev');
assert.equal(bw.baseDomain('a.co.uk'), 'a.co.uk');
assert.ok(bw.isPublicSuffix('github.io'));
assert.ok(!bw.isPublicSuffix('login.github.io'));
assert.ok(!bw.matches(item(['https://alice.github.io']), 'https://bob.github.io/'));
assert.ok(!bw.matches(item(['https://alice.pages.dev']), 'https://bob.pages.dev/'));
assert.equal(bw.baseDomain('city.kawasaki.jp'), 'city.kawasaki.jp'); // PSL exception
assert.equal(bw.baseDomain('a.b.ck'), 'a.b.ck'); // PSL wildcard
assert.equal(bw.baseDomain('BÜCHER.DE'), 'xn--bcher-kva.de'); // IDNA normalization
assert.ok(bw.matches(item(['https://BÜCHER.DE']), 'https://xn--bcher-kva.de/'));
assert.ok(bw.isPublicSuffix('公司.cn'), 'Unicode PSL rules are normalized to IDNA');
assert.equal(bw.baseDomain('alice.公司.cn'), 'alice.xn--55qx5d.cn');
assert.ok(!bw.matches(item(['https://alice.公司.cn']), 'https://bob.公司.cn/'));
const ror = { origins: ['https://facebook.com', 'https://www.facebook.com', 'not a url', 'https://github.io', 'https://a.messenger.com', 'https://instagram.com', 'https://meta.com', 'https://muse.ai', 'https://sixth.example', 'https://www.instagram.com'] };
assert.ok(bw.relatedOrigin(ror, 'https://www.facebook.com'));
assert.ok(bw.relatedOrigin(ror, 'https://www.instagram.com'), 'a label already seen still counts after the limit');
assert.ok(!bw.relatedOrigin(ror, 'https://sixth.example'), 'only 5 distinct labels count');
assert.ok(!bw.relatedOrigin(ror, 'https://m.facebook.com'));
assert.ok(!bw.relatedOrigin({}, 'https://www.facebook.com'));
assert.ok(!bw.relatedOrigin({ origins: ['https://www.facebook.com/profile'] }, 'https://www.facebook.com'));
assert.ok(!bw.relatedOrigin({ origins: ['https://www.facebook.com', 2] }, 'https://www.facebook.com'));
assert.ok(!bw.matches({ uris: ['https://old.invalid'], d: ['example.com'] }, 'https://example.com/', null));
// per-URI match types: 1 host, 2 starts with, 3 exact, 4 regex, 5 never
assert.ok(bw.matches(item(['https://a.example.com'], [1]), 'https://a.example.com/x'));
assert.ok(!bw.matches(item(['https://a.example.com'], [1]), 'https://b.example.com/'));
assert.ok(!bw.matches(item(['https://a.example.com:8443'], [1]), 'https://a.example.com/'));
assert.ok(bw.matches(item(['https://example.com/app'], [2]), 'https://example.com/app/login'));
assert.ok(!bw.matches(item(['https://example.com/app'], [2]), 'https://example.com/other'));
assert.ok(bw.matches(item(['https://example.com/login'], [3]), 'https://example.com/login'));
assert.ok(!bw.matches(item(['https://example.com/login'], [3]), 'https://example.com/login?x'));
assert.ok(bw.matches(item(['^https://(www\\.)?example\\.com/'], [4]), 'https://www.example.com/a'));
assert.ok(!bw.matches(item(['(unclosed'], [4]), 'https://example.com/'));
assert.ok(!bw.matches(item(['https://example.com'], [5]), 'https://example.com/'));
assert.ok(bw.matches(item(['https://example.com', 'https://x.org'], [5, null]), 'https://x.org/'));
// equivalent domains
const eq = bw.equivalents([['youtube.com', 'google.com', 'google.co.uk']]);
assert.ok(bw.matches(item(['https://accounts.google.com']), 'https://www.youtube.com/', eq));
assert.ok(bw.matches(item(['https://google.co.uk']), 'https://accounts.google.com/', eq));
assert.ok(!bw.matches(item(['https://accounts.google.com']), 'https://www.youtube.com/'));
const transitive = bw.equivalents([['one.example', 'two.example'], ['two.example', 'three.example']]);
assert.ok(bw.matches(item(['https://one.example']), 'https://three.example/', transitive));
assert.ok(!bw.matches({ bad: true }, 'https://example.com/'));
// best first: last used, then vault order
const logins = [{ a: 'v2', id: '1', uris: ['x.com'] }, { a: 'v1', id: '2', uris: ['x.com'] }, { a: 'v1', id: '3', uris: ['y.com'] }];
const rank = (a) => ['v1', 'v2'].indexOf(a);
assert.deepEqual(bw.forSite(logins, 'https://x.com/', null, rank).map((i) => i.id), ['2', '1']);
assert.deepEqual(bw.forSite(logins, 'https://x.com/', null, rank, { 'v2:1': 5 }).map((i) => i.id), ['1', '2']);
const perVaultEq = new Map([
  ['v1', bw.equivalents([['one.example', 'shared.example']])],
  ['v2', bw.equivalents([['two.example', 'other.example']])],
]);
const grouped = [{ a: 'v1', id: 'one', uris: ['https://one.example'] }, { a: 'v2', id: 'two', uris: ['https://two.example'] }];
assert.deepEqual(bw.forSite(grouped, 'https://shared.example/', (i) => perVaultEq.get(i.a), rank).map((i) => i.id), ['one']);
{ // an edited URL keeps the match type of the URL in its place
  const k = crypto.getRandomValues(new Uint8Array(64)), realFetch = globalThis.fetch;
  let body;
  globalThis.fetch = async (_, options) => {
    body = JSON.parse(options.body);
    return Response.json({});
  };
  const s = { server: 'https://vault.example', tokens: { access: `x.${btoa('{"sub":"u"}')}.y`, expires: Infinity } };
  const old = { id: 'c', key: k, uris: ['https://old.example'], raw: { id: 'c', login: { uris: [{ uri: '2.x', match: 3 }] } } };
  await bw.saveCipher(s, k, old, { name: 'n', uris: ['https://new.example'] }).finally(() => (globalThis.fetch = realFetch));
  assert.equal(body.login.uris[0].match, 3);
}

// Two popup-like contexts must merge account patches while one is suspended;
// the second writer must never replace the first writer's latest list.
let accountRows = [{ id: 'a', label: 'A' }];
const accountStorage = {
  async get() { return { accounts: structuredClone(accountRows) }; },
  async set({ accounts }) { await new Promise((resolve) => setTimeout(resolve, 0)); accountRows = structuredClone(accounts); },
};
const oldLocks = globalThis.navigator?.locks;
Object.defineProperty(globalThis.navigator, 'locks', { configurable: true, value: {
  queue: Promise.resolve(),
  request(_name, _options, fn) { const job = this.queue.catch(() => {}).then(fn); this.queue = job.catch(() => {}); return job; },
} });
await Promise.all([
  mutateAccounts(accountStorage, async (rows) => { await new Promise((resolve) => setTimeout(resolve, 2)); return rows.map((a) => ({ ...a, label: 'renamed' })); }),
  mutateAccounts(accountStorage, (rows) => [...rows, { id: 'b', label: 'B' }]),
]);
assert.deepEqual(accountRows, [{ id: 'a', label: 'renamed' }, { id: 'b', label: 'B' }]);
await mutateAccounts(accountStorage, (rows) => rows.filter((a) => a.id !== 'a'));
await mutateAccounts(accountStorage, (rows) => rows.map((a) => a.id === 'a' ? { ...a, persistKey: 'stale' } : a));
assert.ok(!accountRows.some((a) => a.id === 'a'), 'a removed account cannot be resurrected by a stale patch');
if (oldLocks) Object.defineProperty(globalThis.navigator, 'locks', { configurable: true, value: oldLocks });
else delete globalThis.navigator.locks;
const oldChrome = globalThis.chrome;
let fillCalls = 0;
const fillTargets = [];
const requestedFiles = [];
globalThis.chrome = { scripting: { executeScript: async ({ target, files, func }) => {
  fillCalls++;
  fillTargets.push(target);
  if (files) { requestedFiles.push(...files); return []; }
  if (target.allFrames) return [
    { frameId: 2, result: { href: 'https://other.example/', score: 200, focused: true, token: 'foreign' } },
    { frameId: 0, result: { href: 'https://example.com/login', score: 20, focused: false, token: 'top' } },
    { frameId: 1, documentId: 'winner', result: { href: 'https://example.com/login', score: 30, focused: true, token: 'frame' } },
  ];
  return [{ result: 'login' }];
} } };
let authorized = false;
assert.equal(await fillTab(1, { uris: ['https://example.com'] }, null, null, async () => authorized), false);
assert.equal(fillCalls, 0, 'fill does not inject before the authorization guard');
authorized = true;
assert.equal(await fillTab(1, { uris: ['https://example.com'] }, null, null, async () => authorized), 'login');
assert.deepEqual(fillTargets, [{ tabId: 1, allFrames: true }, { tabId: 1, allFrames: true }, { tabId: 1, documentIds: ['winner'] }],
  'fill checks every frame and gives the selected matching document the credentials');
const manifest = JSON.parse(await readSource('manifest.json'));
assert.deepEqual(requestedFiles, manifest.content_scripts.find(s => s.all_frames).js);
assert.equal(await fillTab(1, { uris: ['https://example.com'] }, null, null, async () => true,
  { frameId: 0, href: 'https://example.com/login' }), 'login');
assert.deepEqual(fillTargets.at(-1), { tabId: 1, frameIds: [0] },
  'manual fill stays in the chosen document even if another matching frame now has focus');
globalThis.chrome.scripting.executeScript = async ({ files, target }) => {
  if (files) return [];
  assert.equal(target.allFrames, true, 'a downgraded document must never receive the write');
  return [{ frameId: 0, result: { href: 'http://example.com/login', score: 10, focused: true, token: 'form' } }];
};
assert.equal(await fillTab(1, { uris: ['https://example.com'] }, null), false);
globalThis.chrome.scripting.executeScript = async ({ files }) => files ? [] : [{ frameId: 0, documentId: 'top-document', result: null }];
const [topFallback] = await findFillSites({ id: 1, url: 'https://example.com/login' });
assert.equal(topFallback.frameId, 0, 'a top-site entry listed before any form appears stays bound to the top frame');
assert.equal(topFallback.documentId, 'top-document');
const passwordEntry = { uris: ['https://example.com'], username: 'user', password: 'pass' };
const sameUrl = 'https://example.com/login';
const eligibleFrames = [
  { frameId: 0, href: sameUrl, fields: { otp: true } },
  { frameId: 1, href: sameUrl, fields: { password: true } },
];
assert.equal(loginsBySite([passwordEntry], eligibleFrames, null, () => 0).get(passwordEntry)?.frameId, 1,
  'a top-page OTP form must not mask a matching password form in another frame at the same URL');
if (oldChrome) globalThis.chrome = oldChrome;
else delete globalThis.chrome;
console.log('offline checks ok');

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
for (let i = 0; i < 20; i++) await verifyGet(created.passkey, pkReg.publicKey); // DER edge cases (leading zero / high bit) vary per signature
const verificationOptions = { challenge, rp: { name: 'Ex' }, user: { id: 'dXNlcg', name: 'ben' },
  authenticatorSelection: { userVerification: 'required' } };
await assert.rejects(bw.passkeyCreate(verificationOptions, 'https://example.com', 'example.com'), /verification required/);
const verifiedCreation = await bw.passkeyCreate(verificationOptions, 'https://example.com', 'example.com', true);
assert.equal(fromB64u(verifiedCreation.result.response.authenticatorData)[32], 0x5d);
await assert.rejects(bw.passkeyGet(created.passkey, { challenge, userVerification: 'required' }, 'https://example.com'), /verification required/);
const verifiedAssertion = await bw.passkeyGet(created.passkey, { challenge, userVerification: 'required' }, 'https://example.com', true);
assert.equal(fromB64u(verifiedAssertion.response.authenticatorData)[32], 0x1d);
assert.deepEqual(bw.credIdBytes('b64.AAEC'), new Uint8Array([0, 1, 2]));
console.log('passkey create + sign ok');

// The page bridge forwards an allowlist, never the page's arbitrary message object.
const bridgeListeners = {}, bridgePosts = [], bridgeRuntime = [];
const bridgeWindow = {};
const bridgeContext = {
  window: bridgeWindow, location: { origin: 'https://example.com' },
  addEventListener: (name, fn) => (bridgeListeners[name] = fn),
  postMessage: (m, origin) => bridgePosts.push({ m, origin }),
  chrome: {
    runtime: {
      sendMessage: async (m) => (bridgeRuntime.push(m), { bwliteRes: m.bwliteReq, fallback: true, secret: 'discard' }),
      onMessage: { addListener: (fn) => (bridgeListeners.runtime = fn) },
    },
  },
};
vm.runInNewContext(await readSource('bridge.js'), bridgeContext);
await bridgeListeners.message({ source: bridgeWindow, data: {
  bwliteReq: 'bridge-1', kind: 'get', options: { challenge: 'c', rpId: 'example.com', evil: 'discard' }, evil: 'discard',
} });
assert.equal(JSON.stringify(bridgeRuntime), JSON.stringify([{ bwliteReq: 'bridge-1', kind: 'get', options: { challenge: 'c', rpId: 'example.com' } }]));
assert.equal(JSON.stringify(bridgePosts[0]), JSON.stringify({ m: { bwliteRes: 'bridge-1', fallback: true }, origin: 'https://example.com' }));
bridgeListeners.runtime({ bwliteRes: 'bridge-1', fallback: true, secret: 'discard' });
assert.equal(bridgePosts.at(-1).m.secret, undefined);
bridgeListeners.runtime({ bwliteRes: 'bridge-1', result: {
  id: 'id', rawId: 'raw', type: 'public-key', clientExtensionResults: { credProps: { rk: true }, secret: 'discard' },
  response: { signature: 's', secret: 'discard' },
} });
assert.equal(bridgePosts.at(-1).m.result.response.secret, undefined);
assert.equal(JSON.stringify(bridgePosts.at(-1).m.result.clientExtensionResults), JSON.stringify({ credProps: { rk: true } }));
await bridgeListeners.message({ source: bridgeWindow, data: {
  bwliteReq: 'bridge-2', kind: 'get', options: { challenge: 'c', allowCredentials: [{ id: 'ok' }, { noId: true }] },
} });
assert.deepEqual(bridgeRuntime.at(-1).options.allowCredentials, [{ id: 'ok' }, { noId: true }], 'bridge does not broaden malformed credential lists');
await bridgeListeners.message({ source: bridgeWindow, data: { bwliteReq: 'bridge-3', kind: 'get', options: null } });
assert.equal(JSON.stringify(bridgePosts.at(-1)), JSON.stringify({ m: { bwliteRes: 'bridge-3', fallback: true }, origin: 'https://example.com' }), 'malformed requests fall back immediately');
await bridgeListeners.message({ source: bridgeWindow, data: {
  bwliteReq: 'bridge-4', kind: 'create', options: { challenge: 'c', authenticatorSelection: { authenticatorAttachment: 'cross-platform' }, evil: 'discard' },
} });
assert.deepEqual(bridgeRuntime.at(-1).options.authenticatorSelection, { authenticatorAttachment: 'cross-platform' }, 'unsupported requirements reach the authoritative validator');
bridgeContext.chrome.runtime.sendMessage = () => { throw new Error('Extension context invalidated.'); }; // extension reloaded under the page
await bridgeListeners.message({ source: bridgeWindow, data: { bwliteReq: 'bridge-5', kind: 'get', options: { challenge: 'c' } } });
assert.equal(JSON.stringify(bridgePosts.at(-1).m), JSON.stringify({ bwliteRes: 'bridge-5', fallback: true }), 'a dead extension context hands the request to the browser');
console.log('bridge boundary checks ok');

// Minimal Chrome storage/runtime harness for service-worker regressions; no browser or Docker is needed.
const changesListeners = [], runtimeListeners = [], commandListeners = [], tabUpdates = [], tabRemovals = [], iconFrames = [], sentTabs = [], createdWindows = [];
const windowFocusEvents = [];
async function expectReminderMotion(context) {
  const start = iconFrames.length;
  const deadline = Date.now() + 3500;
  const pulsed = () => {
    const frames = iconFrames.slice(start).map(frame => frame[16]);
    return frames.includes('icons/save-small-16.png') && frames.includes('icons/save-16.png');
  };
  while (!pulsed() && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 50));
  assert.ok(pulsed(), context);
}
const makeArea = (area) => {
  const data = new Map();
  const keyList = (keys) => keys === null ? [...data.keys()] : Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : Object.keys(keys || {});
  return {
    data,
    async get(keys) { const out = {}; for (const k of keyList(keys)) if (data.has(k)) out[k] = data.get(k); return out; },
    async set(values) { const changes = {}; for (const [k, v] of Object.entries(values)) { changes[k] = { oldValue: data.get(k), newValue: v }; data.set(k, v); } for (const fn of changesListeners) await fn(changes, area); },
    async remove(keys) { const changes = {}; for (const k of keyList(keys)) if (data.has(k)) { changes[k] = { oldValue: data.get(k) }; data.delete(k); } for (const fn of changesListeners) await fn(changes, area); },
    async clear() { return this.remove([...data.keys()]); },
  };
};
const localStore = makeArea('local'), sessionStore = makeArea('session');
globalThis.chrome = {
  storage: {
    local: localStore, session: sessionStore,
    onChanged: { addListener: (fn) => changesListeners.push(fn) },
  },
  action: { setIcon: async ({ path }) => iconFrames.push(path), setBadgeBackgroundColor: () => {}, setBadgeText: async () => {}, openPopup: async () => {} },
  commands: { onCommand: { addListener: fn => commandListeners.push(fn) } },
  tabs: {
    query: async () => [], get: async (id) => ({ id, url: 'https://two.example/home' }),
    sendMessage: async (...args) => sentTabs.push(args),
    onUpdated: { addListener: (fn) => tabUpdates.push(fn) }, onRemoved: { addListener: fn => tabRemovals.push(fn) },
  },
  windows: { create: async (o) => createdWindows.push(o), update: async () => {},
    WINDOW_ID_NONE: -1, getLastFocused: async () => ({ focused: false, state: 'normal' }),
    onFocusChanged: { addListener: fn => windowFocusEvents.push(fn) } },
  runtime: { id: 'fixture', getURL: path => 'chrome-extension://fixture/' + path, onMessage: { addListener: (fn) => runtimeListeners.push(fn) } },
  scripting: { executeScript: async () => [] },
};
await import(`../background.js?offline=${Date.now()}`);
const sendRuntime = (message, sender = { tab: { id: 1 }, url: 'https://one.example/' }) => new Promise((resolve) => {
  for (const listener of runtimeListeners) {
    let answered = false;
    const reply = (value) => { answered = true; resolve(value); };
    const ret = listener(message, sender, reply);
    if (ret !== true && !answered) resolve(undefined);
  }
});
{
  const popup = { id: chrome.runtime.id, url: chrome.runtime.getURL('popup.html') };
  const account = { id: 'history', protectedKey: 'fixture-wrapped-key' };
  const key = crypto.getRandomValues(new Uint8Array(64));
  const slot = 'history:generatorHistory';
  const history = (op, fields = {}, sender = popup) => sendRuntime({
    bwliteGeneratorHistory: { accountId: account.id, protectedKey: account.protectedKey, op, ...fields },
  }, sender);
  const entry = { id: 'event-1', value: 'fixture-password', mode: 'password', createdAt: 1 };
  await localStore.set({ accounts: [account, { id: 'without-wrapper' }] });
  await sessionStore.set({ 'history:key': bw.b64(key), 'without-wrapper:key': bw.b64(key), 'removed:key': bw.b64(key) });
  const web = { ...popup, tab: { id: 1 }, frameId: 0, url: 'https://one.example/' };
  for (const sender of [web, { ...popup, frameId: 3 }, { ...popup, id: 'other' },
    { ...popup, url: chrome.runtime.getURL('other.html') }, { ...popup, url: popup.url + '#save=abc' }]) {
    assert.equal(await history('list', {}, sender), null, 'only the top-level generator popup may read history');
    assert.equal(await history('add', { entry }, sender), null);
  }
  assert.equal(await history('list', { protectedKey: 'previous-wrapped-key' }), null);
  assert.equal(await history('list', { accountId: 'removed' }), null);
  assert.deepEqual(await history('list', { accountId: 'without-wrapper', protectedKey: undefined }), { ok: true, rows: [] });
  assert.equal(await history('add', { entry: { ...entry, value: 7 } }), null);
  assert.equal(await history('mark', { id: entry.id, status: 'unknown' }), null);
  assert.equal(await history('unknown'), null);
    await localStore.set({ 'history:c:changed': { id: 'changed', type: 1, revisionDate: '2', reprompt: 1 } });
    assert.equal(await history('add', { entry, source: { id: 'changed', rev: '2' } }), null,
      'an editor history write queued behind a policy change must not save a protected password');
  assert.equal(localStore.data.has(slot), false);
  const [added, marked, listed] = await Promise.all([
    history('add', { entry }), history('mark', { id: entry.id, status: true }),
    history('list', {}, { ...popup, frameId: 0, tab: { id: 1 } }),
  ]);
  assert.deepEqual(added, { ok: true });
  assert.deepEqual(marked, { ok: true });
  assert.deepEqual(listed, { ok: true, rows: [{ ...entry, copied: true }] }, 'read follows accepted writes in order');
  const cipher = localStore.data.get(slot);
  assert.match(cipher, /^2\./);
  assert.deepEqual(JSON.parse(new TextDecoder().decode(await bw.decrypt(cipher, key))), listed.rows);
  await sessionStore.remove('history:key');
  assert.equal(await history('clear'), null, 'a stale popup may not erase a locked vault’s history');
  await sessionStore.set({ 'history:key': 'not-a-vault-key' });
  assert.equal(await history('list'), null);
  assert.equal(localStore.data.get(slot), cipher);
  await sessionStore.set({ 'history:key': bw.b64(key) });
  await Promise.all([history('clear'), history('mark', { id: entry.id, status: null })]);
  assert.deepEqual(await history('list'), { ok: true, rows: [] });
  assert.equal(localStore.data.has(slot), false, 'late copy after clear does not recreate history');
  await sessionStore.remove(['history:key', 'without-wrapper:key', 'removed:key']);
}
const accountA = { id: 'a', label: 'A' }, accountB = { id: 'b', label: 'B' };
await localStore.set({ accounts: [accountA, accountB] });
const testVaultKey = new Uint8Array(64), testSessionKey = bw.b64(testVaultKey);
async function seedBackgroundItems(id, entries) {
  const profile = { organizations: [], requireUriChecksums: false };
  const enc = value => value ? bw.encrypt(value, testVaultKey) : null;
  const ciphers = await Promise.all(entries.map(async entry => ({
    id: entry.id, revisionDate: '2026-01-01T00:00:00Z', type: 1, name: await enc(entry.name || entry.id),
    reprompt: entry.reprompt ? 1 : 0, viewPassword: entry.viewPassword, login: { username: await enc(entry.username), password: await enc(entry.password),
      totp: await enc(entry.totp), uris: await Promise.all(entry.uris.map(async (uri, n) => ({ uri: await enc(uri), match: entry.m?.[n] }))) },
  })));
  await localStore.set({ [`${id}:profile`]: profile, [`${id}:ids`]: ciphers.map(c => c.id),
    ...Object.fromEntries(ciphers.map(c => [`${id}:c:${c.id}`, c])) });
  const list = (await bw.listVault({ profile, ciphers }, testVaultKey)).map(i => ({ ...i, a: id }));
  await sessionStore.set({ [`${id}:key`]: testSessionKey, [`${id}:summary8`]: JSON.stringify(list) });
}
await sessionStore.set({ 'a:key': testSessionKey, 'a:summary8': '{bad' });
await seedBackgroundItems('b', [{ id: 'b1', name: 'B', username: 'u', password: 'p', uris: ['https://two.example'] }]);
const menu = await sendRuntime({ bwliteMenu: true }, { tab: { id: 1 }, url: 'https://two.example/login' });
assert.equal(menu[0].username, 'u', 'one corrupt account must not hide another account');
{
  const origin = 'https://login.two.example';
  const savedUri = origin + '/portal/login';
  const target = { tab: { id: 1 }, url: savedUri };
  const entry = { password: 'fixture-password', uris: [savedUri] };
  const recent = { ...entry, id: 'recent', username: 'recent-user' };
  const exact = { ...entry, id: 'wanted', username: 'wanted-user', uris: ['https://unrelated.example/portal', origin + '/portal', savedUri] };
  const suggestions = username => sendRuntime({ bwliteMenu: true, username }, target);
  const choices = async username => (await suggestions(username)).map(i => i.username);
  try {
    const otherLogins = Array.from({ length: 8 }, (_, i) => ({ ...recent, id: `recent-${i}`, username: `other-${i}` }));
    await seedBackgroundItems('b', [recent, ...otherLogins, exact]);
    await localStore.set({ used: { 'b:recent': 100 } });
    assert.equal((await choices())[0], recent.username);
    for (const typed of ['wanted-user', 'WANTED-USER', 'wanted-']) {
      assert.equal((await choices(typed))[0], exact.username, 'the username is ranked before truncating the menu');
    }
    const addresses = [
      { id: 'sibling', uris: ['https://accounts.two.example/portal/login'] },
      { id: 'never', uris: [savedUri, 'https://accounts.two.example'], m: [5, null] },
      { id: 'hostname', uris: ['https://login.two.example:8443/portal/login'] },
      { id: 'origin', uris: [origin + '/port'] },
      { id: 'prefix', uris: [origin + '/portal'] },
      { id: 'path', uris: [savedUri + '?tenant=one'] },
      { id: 'regex', uris: ['^https://login\\.two\\.example/portal/login$'], m: [4] },
    ];
    await seedBackgroundItems('b', [...addresses.map(a => ({ ...entry, ...a, username: a.id })), exact]);
    await localStore.set({ autoFillMatch: 'hostPath', used: { 'b:sibling': 10, 'b:origin': 9 } });
    assert.deepEqual(await choices(), ['wanted-user', 'path', 'prefix', 'origin', 'hostname', 'sibling', 'never', 'regex']);
    const byUsername = new Map((await suggestions()).map(({ username, uri }) => [username, uri]));
    assert.equal(byUsername.get('wanted-user'), savedUri);
    assert.equal(byUsername.get('path'), savedUri + '?tenant=one');
    assert.equal(byUsername.get('never'), 'https://accounts.two.example');
    assert.equal(byUsername.get('regex'), addresses.at(-1).uris[0]);
  } finally {
    await localStore.remove(['used', 'autoFillMatch']);
    await seedBackgroundItems('b', [{ id: 'b1', name: 'B', username: 'u', password: 'p', uris: ['https://two.example'] }]);
  }
}
const httpForm = { tab: { id: 1 }, url: 'http://two.example/login' };
assert.deepEqual(await sendRuntime({ bwliteMenu: true }, httpForm), []);
assert.equal(await sendRuntime({ bwliteFillKey: 'b:b1' }, httpForm), null);
assert.equal(bw.allowsFillTransport({ uris: ['http://two.example'] }, httpForm.url), true);
assert.equal(bw.allowsFillTransport({ uris: ['https://TWO.example/path'], m: [3] }, httpForm.url), false);
assert.equal(bw.allowsFillTransport({ uris: ['https://two.example'], m: [5] }, httpForm.url), true);
assert.equal(bw.allowsFillTransport({ uris: ['https://other.example'] }, httpForm.url,
  bw.equivalents([['two.example', 'other.example']])), false);
await localStore.set({ accounts: [accountA, accountB, { id: 'c', label: 'C' }] });
await sessionStore.set({ 'c:summary8': JSON.stringify([{ a: 'c', id: 'c1', name: 'C', username: 'leak', uris: ['https://two.example'] }]) });
const noStaleList = await sendRuntime({ bwliteMenu: true }, { tab: { id: 1 }, url: 'https://two.example/login' });
assert.ok(!noStaleList.some((i) => i.username === 'leak'), 'a list without its session key is never exposed');
await localStore.set({
  'a:eq': [['one.example', 'shared.example']], 'b:eq': [['two.example', 'other.example']],
});
await seedBackgroundItems('a', [{ id: 'a1', name: 'A', username: 'a', password: 'p', uris: ['https://one.example'] }]);
await seedBackgroundItems('b', [{ id: 'b1', name: 'B', username: 'b', password: 'p', uris: ['https://two.example'] }]);
const perAccountMenu = await sendRuntime({ bwliteMenu: true }, { tab: { id: 1 }, url: 'https://shared.example/login' });
assert.deepEqual(perAccountMenu.map((i) => i.username), ['a'], 'equivalent domains stay scoped to their account');
{
  const frameUrl = 'https://one.example/signin';
  const scripted = chrome.scripting.executeScript;
  const targetFrames = [];
  chrome.scripting.executeScript = async ({ target, files, args }) => {
    if (files) return [];
    if (!args) return [{ frameId: 2, documentId: 'embedded', result: [
      { href: frameUrl, focused: true, score: 120, fields: { username: true, password: true } },
    ] }];
    if (target.allFrames) return [{ frameId: 2, documentId: 'embedded', result:
      { href: frameUrl, focused: true, score: 120, token: 'idp-form' } }];
    targetFrames.push({ documentId: target.documentIds?.[0], username: args[2] });
    return [{ result: true }];
  };
  try {
    await commandListeners[0]('autofill', { id: 7, url: 'https://portal.example/' });
    assert.deepEqual(targetFrames, [{ documentId: 'embedded', username: 'a' }],
      'the keyboard command discovers a login that matches only the identity-provider frame');
  } finally {
    chrome.scripting.executeScript = scripted;
    await localStore.remove('used');
  }
}
await seedBackgroundItems('b', [{ id: 'b1', name: 'B', username: 'b', password: 'p', totp: 'otpauth://totp/x?secret=JBSWY3DPEHPK3PXP&digits=7', uris: ['https://two.example'] }]);
const badTotpFill = await sendRuntime({ bwliteFillKey: 'b:b1' }, { tab: { id: 1 }, url: 'https://two.example/login' });
assert.equal(badTotpFill.password, 'p', 'bad TOTP does not suppress password fill');
assert.equal(badTotpFill.code, null, 'bad TOTP is omitted from the clipboard payload');
const autoPage = { tab: { id: 1 }, frameId: 0, url: 'https://two.example/home', origin: 'https://two.example' };
const automatic = (sender, kind = 'login', passwordOnly = false) => sendRuntime({ bwliteAuto: { href: sender.url, kind, passwordOnly } }, sender);
assert.deepEqual(await automatic(autoPage), { username: 'b', password: 'p' });
assert.deepEqual(await automatic(autoPage, 'username'), { username: 'b', password: '' });
{
  const slot = 'b:c:b1', raw = localStore.data.get(slot);
  await localStore.set({ [slot]: { ...raw, login: { ...raw.login, autofillOnPageLoad: false } } });
  assert.equal(await automatic(autoPage), null);
  assert.equal(await automatic(autoPage, 'username'), null);
  assert.ok((await sendRuntime({ bwliteMenu: true }, autoPage)).length, 'disabling page-load fill preserves manual login selection');
  await localStore.set({ [slot]: raw });
}
{
  const json = sessionStore.data.get('b:summary8'), accounts = localStore.data.get('accounts');
  await localStore.set({ 'b:index8': await bw.encrypt(json, testVaultKey),
    accounts: accounts.map(a => a.id === 'b' ? { ...a, persistKey: testSessionKey } : a) });
  await sessionStore.remove(['b:summary8', 'b:key']);
  const set = sessionStore.set.bind(sessionStore);
  let refused = 0;
  sessionStore.set = async values => {
    if ('b:summary8' in values) { refused++; throw new Error('Session storage quota exceeded'); }
    return set(values);
  };
  try {
    assert.equal((await automatic(autoPage)).password, 'p', 'a large never-lock vault restores its key and can fill without a session list');
    assert.equal(sessionStore.data.get('b:key'), testSessionKey);
    assert.equal(sessionStore.data.has('b:summary8'), false);
    const attempts = refused;
    assert.ok(attempts > 0);
    assert.equal((await automatic(autoPage)).password, 'p');
    assert.equal(refused, attempts, 'the next fill reuses the worker summary when the session cache is full');
  } finally {
    sessionStore.set = set;
    await localStore.set({ accounts });
    await sessionStore.set({ 'b:summary8': json });
  }
}
{
  const get = localStore.get.bind(localStore);
  const rawReads = [];
  localStore.get = async keys => {
    rawReads.push(...[keys].flat().filter(key => typeof key === 'string' && key.includes(':c:')));
    return get(keys);
  };
  try {
    await sendRuntime({ bwliteMenu: true }, autoPage);
    await automatic(autoPage, 'username');
    assert.deepEqual(rawReads, ['b:c:b1'], 'username delivery verifies only the selected encrypted item');
    assert.equal((await automatic(autoPage)).password, 'p');
    assert.deepEqual([...new Set(rawReads)], ['b:c:b1'], 'quick-fill opens only the selected encrypted login');
    localStore.get = async keys => {
      const result = await get(keys);
      if ([keys].flat().includes('b:c:b1')) await sessionStore.remove('b:key');
      return result;
    };
    assert.equal(await automatic(autoPage), null, 'locking while reading a cipher revokes the pending password');
    localStore.get = get;
    await seedBackgroundItems('b', [{ id: 'b1', name: 'B', username: 'b', password: 'p', uris: ['https://two.example'] }]);
    const accounts = localStore.data.get('accounts');
    try {
      localStore.get = async keys => {
        const result = await get(keys);
        if ([keys].flat().includes('b:c:b1')) localStore.data.set('accounts', accounts.filter(a => a.id !== 'b'));
        return result;
      };
      assert.equal(await automatic(autoPage), null, 'account removal revokes delivery before the storage notification arrives');
    } finally { localStore.data.set('accounts', accounts); }
  } finally {
    localStore.get = get;
    await seedBackgroundItems('b', [{ id: 'b1', name: 'B', username: 'b', password: 'p', uris: ['https://two.example'] }]);
  }
}
{
  const slot = 'pending:1', credential = { username: 'b', password: 'p' };
  const step = { at: Date.now(), frameId: 0, origin: autoPage.origin, username: 'different', registration: false };
  await sessionStore.set({ [slot]: step });
  assert.equal(await automatic(autoPage, 'login', true), null, 'a password-only step must honor the account already submitted');
  assert.deepEqual(await automatic(autoPage), credential, 'a separate complete login form checks its own identity');
  for (const patch of [{ username: 'b' }, { at: Date.now() - 61000 }, { origin: 'https://one.example' }, { frameId: 3 }]) {
    await sessionStore.set({ [slot]: { ...step, ...patch } });
    assert.deepEqual(await automatic(autoPage, 'login', true), credential);
  }
  await sessionStore.set({ [slot]: { ...step, username: 'b', registration: true } });
  assert.equal(await automatic(autoPage, 'login', true), null, 'a password-only registration step must stay empty');
  await sessionStore.remove(slot);
  await sessionStore.set({ 'pending:3': step });
  assert.deepEqual(await automatic(autoPage, 'login', true), credential, 'another tab does not affect this password step');
  await sessionStore.remove('pending:3');

  const set = sessionStore.set.bind(sessionStore);
  let started, release;
  const writing = new Promise(resolve => { started = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  sessionStore.set = async values => {
    if (values[slot]) { started(); await gate; }
    return set(values);
  };
  try {
    const submitted = sendRuntime({ bwliteSubmit: { username: 'different', password: '' } }, autoPage);
    await writing;
    const next = automatic(autoPage, 'login', true);
    await new Promise(resolve => setImmediate(resolve));
    release();
    await submitted;
    assert.equal(await next, null, 'the password lookup waits for the preceding username step to be stored');
  } finally {
    release();
    sessionStore.set = set;
    await sessionStore.remove(slot);
  }
}
assert.equal(await automatic({ ...autoPage, frameId: 1 }), null);
assert.equal(await automatic({ ...autoPage, origin: 'null' }), undefined);
await localStore.set({ autoFill: false });
assert.equal(await automatic(autoPage), null);
await localStore.set({ autoFill: true });
const autoEntry = { id: 'one', username: 'u', password: 'p', uris: ['https://two.example'] };
for (const entries of [[{ ...autoEntry, reprompt: true }], [autoEntry, { ...autoEntry, id: 'two' }],
  [{ ...autoEntry, uris: ['https://login.two.example'] }], [{ ...autoEntry, m: [5] }]]) {
  await seedBackgroundItems('b', entries);
  assert.equal(await automatic(autoPage), null);
}
{
  const saved = 'https://login.example.co.uk:8443/sign-in';
  const entry = { ...autoEntry, uris: [saved] };
  const tabsGet = chrome.tabs.get;
  let url;
  chrome.tabs.get = async id => ({ id, url });
  const attempt = (href, kind) => {
    url = href;
    return automatic({ ...autoPage, url, origin: new URL(url).origin }, kind);
  };
  const samePath = saved + '?return=%2F#form';
  const otherPath = saved + '/other';
  const otherPort = saved.replace(':8443', '');
  const otherSubdomain = saved.replace('login.', 'accounts.');
  try {
    await seedBackgroundItems('b', [entry]);
    for (const [mode, allowed] of Object.entries({
      domain: [true, true, true, true], hostname: [true, true, true, false],
      host: [true, true, false, false], hostPath: [true, false, false, false], invalid: [true, true, false, false],
    })) {
      await localStore.set({ autoFillMatch: mode });
      for (const [i, target] of [samePath, otherPath, otherPort, otherSubdomain].entries()) {
        assert.equal((await attempt(target))?.password, allowed[i] ? 'p' : undefined, `${mode} on ${target}`);
      }
    }
    await localStore.set({ autoFillMatch: 'domain', 'b:eq': [['example.co.uk', 'example.com']] });
    assert.equal(await attempt(saved.replace('example.co.uk', 'unrelated.co.uk')), null);
    assert.equal(await attempt(saved.replace('example.co.uk', 'example.com')), null, 'equivalent domains only apply to manual fill');
    assert.equal(await attempt(saved.replace('https:', 'http:')), null);
    await seedBackgroundItems('b', [{ ...entry, uris: [saved.replace('https:', 'http:')] }]);
    assert.equal(await attempt(saved), null, 'a saved HTTP URL does not authorize page-load autofill');
    await seedBackgroundItems('b', [{ ...entry, uris: [saved, otherSubdomain], m: [5, 3] }]);
    assert.equal(await attempt(saved), null, 'a different allowed URI does not override Never on the matched address');
    assert.equal(await attempt(otherSubdomain + '?q=1'), null, 'explicit Exact still checks the full URI');
    assert.equal((await attempt(otherSubdomain))?.password, 'p');
    await seedBackgroundItems('b', [entry, { ...entry, id: 'two', uris: [otherSubdomain] }]);
    assert.equal(await attempt(saved), null, 'base-domain mode declines to choose among several logins');
    await localStore.set({ autoFillMatch: 'host' });
    assert.equal((await attempt(saved))?.password, 'p', 'only actual matches count in Host mode');
    await seedBackgroundItems('b', [entry]);
    const get = localStore.get.bind(localStore);
    try {
      for (const kind of ['login', 'username']) {
        await localStore.set({ autoFillMatch: 'domain' });
        localStore.get = async keys => {
          const value = await get(keys);
          if ([keys].flat().includes('b:c:one')) localStore.data.set('autoFillMatch', 'host');
          return value;
        };
        assert.equal(await attempt(otherSubdomain, kind), null, `${kind} delivery respects a narrower preference before notification`);
      }
    } finally { localStore.get = get; }
    await localStore.set({ autoFillMatch: 'domain' });
    await seedBackgroundItems('b', [{ ...entry, uris: ['https://team-one.github.io/sign-in'] }]);
    assert.equal(await attempt('https://team-two.github.io/sign-in'), null, 'private public suffixes do not merge different tenants');
  } finally {
    chrome.tabs.get = tabsGet;
    await localStore.remove(['autoFillMatch', 'b:eq']);
    await seedBackgroundItems('b', [{ ...autoEntry, m: [5] }]);
  }
}
await Promise.all([
  sendRuntime({ bwliteUsed: { a: 'b', id: 'b1' } }, {}),
  sendRuntime({ bwliteUsed: { a: 'b', id: 'b2' } }, {}),
]);
assert.deepEqual(Object.keys((await localStore.get('used')).used).sort(), ['b:b1', 'b:b2']);
const fallback = await sendRuntime({ bwliteReq: 'rp-1', kind: 'create', options: {
  challenge: 'c', rp: { id: 'github.io', name: 'x' }, user: { id: 'u', name: 'u' }, pubKeyCredParams: [{ alg: -7 }],
} }, { origin: 'https://login.github.io', tab: { id: 1 }, url: 'https://login.github.io/' });
assert.equal(fallback.fallback, true, 'a private public suffix cannot be an RP ID');
const pagesFallback = await sendRuntime({ bwliteReq: 'rp-pages', kind: 'create', options: {
  challenge: 'c', rp: { id: 'pages.dev', name: 'x' }, user: { id: 'u', name: 'u' }, pubKeyCredParams: [{ alg: -7 }],
} }, { origin: 'https://app.pages.dev', tab: { id: 1 }, url: 'https://app.pages.dev/' });
assert.equal(pagesFallback.fallback, true, 'a private pages.dev suffix cannot be an RP ID');
const malformedAllow = await sendRuntime({ bwliteReq: 'pk-malformed', kind: 'get', options: {
  challenge: 'c', allowCredentials: [{ id: 'ok' }, { noId: true }],
} }, { origin: 'https://app.example', tab: { id: 1 }, url: 'https://app.example/' });
assert.equal(malformedAllow.fallback, true, 'malformed allowCredentials never broaden a restricted request');
await sendRuntime({ bwliteReq: 'rp-2', kind: 'create', options: {
  challenge: 'c', rp: { id: 'login.github.io', name: 'x' }, user: { id: 'u', name: 'u' }, pubKeyCredParams: [{ alg: -7 }],
} }, { origin: 'https://login.github.io', tab: { id: 1 }, url: 'https://login.github.io/' });
assert.ok(createdWindows.length, 'a registrable private suffix may be an RP ID');
const windowsBefore = createdWindows.length;
await sendRuntime({ bwliteReq: 'rp-real', kind: 'create', options: {
  challenge: 'c'.repeat(1670), timeout: 60000, rp: { name: 'x' }, user: { id: 'u', name: 'u' }, pubKeyCredParams: [{ alg: -7 }],
  authenticatorSelection: { residentKey: 'required', userVerification: 'required' }, extensions: { appid: 'x' },
} }, { origin: 'https://login.github.io', tab: { id: 2 }, url: 'https://login.github.io/' }); // tab 1 has rp-2 pending
assert.equal(createdWindows.length, windowsBefore + 1, 'everyday options (timeout, UV, residentKey, extensions) open bw lite+');
const securityKey = await sendRuntime({ bwliteReq: 'rp-key', kind: 'create', options: {
  challenge: 'c', rp: { name: 'x' }, user: { id: 'u', name: 'u' }, pubKeyCredParams: [{ alg: -7 }],
  authenticatorSelection: { authenticatorAttachment: 'cross-platform' },
} }, { origin: 'https://login.github.io', tab: { id: 1 }, url: 'https://login.github.io/' });
assert.equal(securityKey.fallback, true, 'a request for a security key goes to the browser');
await sendRuntime({ bwliteReq: 'rp-3', kind: 'create', options: {
  challenge: 'c', rp: { name: 'x' }, user: { id: 'u', name: 'u' }, pubKeyCredParams: [{ alg: -7 }],
} }, { origin: 'https://localhost', tab: { id: 3 }, url: 'https://localhost/' });
// One pending request per tab (tab 1 still has rp-2); WebAuthn L3 tolerates unknown transports and empty pubKeyCredParams.
const create = (extra = {}) => ({ challenge: 'c', rp: { name: 'x' }, user: { id: 'u', name: 'u' }, pubKeyCredParams: [{ alg: -7 }], ...extra });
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
assert.equal(createdWindows.length, windowsBeforeL3 + 2, 'unknown transports and empty pubKeyCredParams open bw lite+');
for (const k of sessionStore.data.keys()) if (k.startsWith('pk:')) sessionStore.data.delete(k);
const queue = () => sessionStore.data.get('saveQueue') || [];
const captureNew = async (data, sender) => {
  const existing = new Set(queue());
  await sendRuntime({ bwliteSubmit: data }, sender);
  return queue().find(id => !existing.has(id)) || null;
};
await captureNew({ username: 'alice', password: '' }, { tab: { id: 7 }, url: 'https://one.example/login' });
await seedBackgroundItems('b', [{ id: 'b1', name: 'B', username: 'bob', password: 'old', uris: ['https://two.example'] }]);
const offerKey = await captureNew({ username: '', password: 'secret', title: 'Member sign-in' },
  { tab: { id: 7 }, url: 'https://two.example/login?token=private#access' });
const offerRecord = sessionStore.data.get('save:' + offerKey);
assert.equal(offerRecord.username, 'bob', 'a previous origin username must not leak into the offer');
assert.equal(offerRecord.url, 'https://two.example/login', 'the login path survives without URL secrets');
const windowCount = createdWindows.length;
for (const fn of tabUpdates) await fn(7, { url: 'https://different.test/done' }, { id: 7, url: 'https://different.test/done' });
assert.ok(queue().includes(offerKey), 'cross-site navigation preserves the draft in the toolbar');
for (const fn of tabRemovals) await fn(7);
assert.ok(sessionStore.data.has('save:' + offerKey), 'closing the login tab preserves the toolbar review');
const untrusted = { tab: { id: 7 }, frameId: 0, url: 'https://two.example/home' };
assert.equal(await sendRuntime({ bwliteBarReady: true }, untrusted), undefined);
await sendRuntime({ bwliteSaveOpen: offerKey }, untrusted);
await sendRuntime({ bwliteBarDismiss: offerKey }, untrusted);
const edit = { name: 'Bad draft', username: '', password: 'replacement', url: 'https://other.example' };
await sendRuntime({ bwlitePendingDraft: { id: offerKey, draft: edit } }, untrusted);
assert.equal(await sendRuntime({ bwliteCommitPending: { id: offerKey, draft: edit } }, untrusted), undefined);
assert.ok(queue().includes(offerKey));
assert.equal(sessionStore.data.get('save:' + offerKey).draft, undefined, 'a page cannot edit a queued credential');
assert.equal(createdWindows.length, windowCount, 'saving a login opens no separate window');
await expectReminderMotion('a pending login keeps animating when a visible browser window reports no OS focus');
// Some platforms briefly report no focused browser window when switching windows.
// Losing or missing the subsequent notification must not freeze the alert on yellow.
for (const fn of windowFocusEvents) { fn(11); fn(-1); }
await expectReminderMotion('a missing follow-up focus event cannot stop the unread reminder');
for (const fn of windowFocusEvents) { fn(11); fn(-1); fn(22); }
await expectReminderMotion('the same unread login animates after switching browser windows');
const toolbarDocument = { id: chrome.runtime.id, frameId: 0, documentId: 'real-toolbar', url: chrome.runtime.getURL('popup.html') };
chrome.runtime.getContexts = async ({ contextTypes, documentIds }) =>
  contextTypes.includes('POPUP') && documentIds.includes('real-toolbar') ? [{ contextType: 'POPUP' }] : [];
const openedReview = sender => sendRuntime({ bwliteReviewOpened: true }, sender);
assert.equal(await openedReview(untrusted), null);
assert.equal(await openedReview({ ...toolbarDocument, tab: { id: 4 } }), null);
assert.equal(await openedReview({ ...toolbarDocument, documentId: 'not-a-popup' }), null);
assert.equal(await openedReview({ ...toolbarDocument, url: toolbarDocument.url + '#pk=approval' }), null);
assert.equal(sessionStore.data.get('seenSaveIds'), undefined);
assert.equal((await openedReview(toolbarDocument)).ok, true);
assert.deepEqual(sessionStore.data.get('seenSaveIds'), [offerKey]);
assert.deepEqual(queue(), [offerKey], 'opening the toolbar acknowledges the alert while preserving the review');
assert.equal(iconFrames.at(-1)[16], 'icons/16.png');
const acknowledgedFrames = iconFrames.length;
for (const fn of windowFocusEvents) { fn(-1); fn(11); }
await new Promise(resolve => setTimeout(resolve, 1200));
assert.equal(iconFrames.length, acknowledgedFrames, 'focus changes cannot re-arm an acknowledged login');
await captureNew({ username: 'carol', password: '' }, { tab: { id: 7 }, url: 'https://login.two.example/' });
assert.equal(sessionStore.data.get('pending:7')?.username, 'carol', 'the username step outlives the service worker');
const subKey = await captureNew({ username: '', password: 'pw2', title: 'Carol’s website' },
  { tab: { id: 7 }, url: 'https://login.two.example/password' });
const splitOffer = sessionStore.data.get('save:' + subKey);
assert.deepEqual([splitOffer.name, splitOffer.username, splitOffer.origin], ['Carol’s website', 'carol', 'https://login.two.example']);
assert.deepEqual(queue(), [offerKey, subKey], 'unrelated submissions queue independently in capture order');
assert.equal(await captureNew({ username: 'carol', password: 'pw2' }, { tab: { id: 7 }, url: splitOffer.url }), null,
  'repeating an identical submission leaves the pending review intact');
assert.ok(iconFrames.some(frame => frame[16] === 'icons/save-16.png'), 'a captured login highlights the toolbar icon');
assert.equal(iconFrames.at(-1)[16], 'icons/save-16.png', 'a later submission re-arms a previously acknowledged alert');
await removePendingSave(sessionStore, offerKey);
await removePendingSave(sessionStore, subKey);
await seedBackgroundItems('b', [autoEntry, { ...autoEntry, id: 'two', username: 'second', password: 'old2' }]);
const saveSender = { ...autoPage, tab: { id: 10 } };
const submit = data => captureNew(data, saveSender);
const changeKey = await submit({ username: '', previousPassword: 'old2', password: 'replacement' });
assert.equal(sessionStore.data.get('save:' + changeKey).id, 'two', 'the old password disambiguates a change');
assert.equal(sessionStore.data.get('save:' + changeKey).previousPassword, undefined);
assert.equal(await removePendingSave(sessionStore, changeKey), true);
assert.equal(sessionStore.data.has('save:' + changeKey), false);
assert.equal(await submit({ username: '', password: 'unknown', previousPassword: 'unrecognized' }), null);
assert.equal(await submit({ username: 'u', password: 'p' }), null, 'unchanged logins produce no offer');
const newKey = await submit({ username: '', password: 'registered', registration: true });
assert.equal(sessionStore.data.get('save:' + newKey).kind, 'add');
await submit({ username: 'second', password: '' });
const separate = await submit({ username: '', password: 'other-registration', registration: true });
assert.equal(sessionStore.data.get('save:' + separate).username, '', 'a login step cannot supply a registration username');
const samePasswordAsOther = await submit({ username: '', previousPassword: 'old2', password: 'p' });
assert.equal(sessionStore.data.get('save:' + samePasswordAsOther).id, 'two');
await seedBackgroundItems('b', [{ ...autoEntry, viewPassword: false }]);
for (const password of ['existing-or-new', autoEntry.password]) {
  assert.equal(await submit({ username: autoEntry.username, password, registration: true }), null,
    'a registration matching a hidden credential must not reveal whether its password differs');
}
await seedBackgroundItems('b', [{ ...autoEntry, name: 'Mailbox', uris: ['https://mail.two.example'] }]);
const registrationKey = await submit({ username: 'u', password: 'registered', registration: true });
assert.equal(sessionStore.data.get('save:' + registrationKey)?.kind, 'add', 'registering on a sibling origin preserves the existing account');
{
  const slot = 'pending:10';
  await submit({ username: 'new-user', password: '', registration: true });
  const step = sessionStore.data.get(slot);
  const passwordOnly = { username: '', password: 'new-password', ambiguousPasswordStep: true };
  for (const [prior, submission, kind, user] of [
    [step, passwordOnly, 'add', 'new-user'],
    [step, { username: '', password: 'new-password' }, 'update', 'u'],
    [step, { ...passwordOnly, username: 'u' }, 'update', 'u'],
    [step, { ...passwordOnly, previousPassword: 'p' }, 'update', 'u'],
    [{ ...step, frameId: 2 }, passwordOnly, 'update', 'u'],
    [{ ...step, origin: 'https://mail.two.example' }, passwordOnly, 'update', 'u'],
    [{ ...step, at: Date.now() - 61e3 }, passwordOnly, 'update', 'u'],
  ]) {
    await sessionStore.set({ [slot]: prior });
    const key = await submit(submission);
    const offer = sessionStore.data.get('save:' + key);
    assert.deepEqual([offer?.kind, offer?.username], [kind, user], 'only a scoped ambiguous continuation may inherit a registration');
    await removePendingSave(sessionStore, key);
  }
}
assert.ok(await submit({ username: 'u', password: 'p', registration: true }),
  'even identical credentials on another origin can belong to a separate registration');
await seedBackgroundItems('b', [autoEntry]);
assert.equal(await submit({ username: 'u', password: 'p', registration: true }), null, 'an identical registration on the saved origin is already stored');
assert.ok(queue().includes(registrationKey), 'later captures cannot discard an unrelated unreviewed submission');
for (const key of [...queue()]) await removePendingSave(sessionStore, key);
assert.equal(iconFrames.at(-1)[16], 'icons/16.png', 'the last dismissal restores the regular toolbar icon');
console.log('background cache, write, RP, and save-scope checks ok');

// Source-loaded popup harness. It evaluates the production popup code in a
// small VM DOM/storage environment, so these checks exercise the actual event
// handlers and start path instead of test-only helper exports.
const english = JSON.parse(await readSource('_locales/en/messages.json'));
const chinese = JSON.parse(await readSource('_locales/zh_CN/messages.json'));
assert.equal(manifest.default_locale, 'en');
assert.deepEqual(Object.keys(chinese).sort(), Object.keys(english).sort());
for (const [key, entry] of Object.entries(english)) {
  assert.deepEqual(chinese[key].placeholders, entry.placeholders, key);
  for (const translation of [entry, chinese[key]]) {
    const names = [...translation.message.matchAll(/\$(\w+)\$/g)].map(m => m[1].toLowerCase());
    assert.deepEqual([...new Set(names)].sort(), Object.keys(entry.placeholders || {}).sort(), key);
  }
}
function mockI18n(catalog) {
  return { getMessage(key, values = []) {
    const entry = catalog[key];
    assert.ok(entry, `missing translation: ${key}`);
    return entry.message.replace(/\$(\w+)\$/g, (_, name) => {
      const index = entry.placeholders[name.toLowerCase()].content.slice(1);
      return values[Number(index) - 1];
    });
  } };
}

const i18nSource = await readSource('i18n/messages.js');
const popupSource = await readSource('popup.js');
const popupProgram = i18nSource.replace(/^export /gm, '') + '\n' + popupSource
  .replace(/^import[^\n]*\n/gm, '')
  .replace(/\nstart\(\)\.catch\([\s\S]*\);\s*$/, '\n')
  + `\nthis.__popup = { start, adoptAccounts, loginView, setList, setKey, loadItem, syncAccount, deleteItem, saveItem, storeCipher, sess, getAccounts: () => accounts, getPk: () => pk, getSv: () => sv, getApp: () => app };\n`;

function popupStorage(name, initial, notify) {
  const data = new Map(Object.entries(initial || {}));
  const keys = (input) => input === null ? [...data.keys()]
    : Array.isArray(input) ? input : typeof input === 'string' ? [input] : Object.keys(input || {});
  return {
    data,
    async get(input) {
      const out = {};
      for (const key of keys(input)) if (data.has(key)) out[key] = data.get(key);
      return out;
    },
    async set(values) {
      const changes = {};
      for (const [key, value] of Object.entries(values)) {
        changes[key] = { oldValue: data.get(key), newValue: value };
        data.set(key, value);
      }
      await notify(changes, name);
    },
    async remove(input) {
      const changes = {};
      for (const key of keys(input)) if (data.has(key)) {
        changes[key] = { oldValue: data.get(key) };
        data.delete(key);
      }
      if (Object.keys(changes).length) await notify(changes, name);
    },
    async clear() { await this.remove([...data.keys()]); },
  };
}

function popupElement(tag) {
  return new class {
    constructor() {
      this.tagName = String(tag).toUpperCase(); this.children = []; this.listeners = {};
      this.style = {}; this.dataset = {}; this.textContent = ''; this.disabled = false;
      this.hidden = false; this.value = ''; this.checked = false; this.removed = false;
    }
    append(...children) {
      for (const child of children) {
        if (typeof child === 'string') this.textContent += child;
        else if (child) this.children.push(child);
      }
    }
    replaceChildren(...children) { this.children = []; this.textContent = ''; this.append(...children); }
    addEventListener(type, fn) { this.listeners[type] = fn; if (type === 'click') this.onclick = fn; }
    remove() { this.removed = true; }
    focus() { this.focused = true; }
    setAttribute(name, value) { this[name] = String(value); }
    get firstChild() { return this.children[0]; }
  }();
}

const popupKey = bw.b64(new Uint8Array(64));
const popupAccount = (id, label = id) => ({ id, server: 'https://vault.example', email: `${id}@example.com`, label });
const popupList = (id, extra = {}) => [{ id: `${id}-item`, name: 'Login', username: 'user', password: 'pass', uris: ['https://example.com'], a: id, ...extra }];

function makePopup(hash, initial = {}, options = {}) {
  const listeners = [];
  const notify = async (changes, area) => { for (const fn of [...listeners]) await fn(changes, area); };
  const local = popupStorage('local', initial.local, notify), session = popupStorage('session', initial.session, notify);
  const sent = [], runtimeMessages = [], parentMessages = [];
  const state = { closed: false };
  const app = popupElement('main');
  const document = {
    activeElement: null,
    body: { scrollHeight: 0 },
    documentElement: { dataset: {}, append(...children) { this.children ||= []; this.children.push(...children); } },
    createElement: (tag) => popupElement(tag),
    addEventListener: () => {},
    querySelectorAll: () => [],
    getElementById(id) {
      const walk = (node) => {
        if (!node) return null;
        if (node.id === id) return node;
        for (const child of node.children || []) { const found = walk(child); if (found) return found; }
        return null;
      };
      return id === 'app' ? app : walk(app);
    },
  };
  const window = {
    close: () => { state.closed = true; },
    postMessage: (message, origin) => parentMessages.push({ message, origin }),
  };
  window.top = options.framed ? {} : window;
  window.parent = window;
  const bwHarness = { ...bw, ...(options.bw || {}) };
  const chrome = {
    i18n: mockI18n(options.catalog || english),
    storage: { local, session, onChanged: { addListener: (fn) => listeners.push(fn) } },
    tabs: {
      query: async () => options.tabs || [{ id: 9, url: 'https://example.com/login' }],
      sendMessage: async (...args) => { sent.push(args); },
      get: async (id) => ({ id, windowId: 1 }),
    },
    runtime: {
      sendMessage: async (message) => {
        runtimeMessages.push(message);
        return options.onRuntime ? options.onRuntime(message) : {};
      },
    },
    windows: { update: async () => {} },
  };
  const context = {
    window, top: window.top, parent: window.parent, location: { hash }, document, chrome,
    bw: bwHarness, cacheSavedCipher, cipherPlacement, clearLegacyLists, legacyIndexes, readVaultIndex, writeVaultList, writeVaultSummary,
    encryptedLoginOptions, readLoginOptions, loginReviewFields, normalizeLoginReviewDraft,
    vaultApiSession, vaultItemIsCurrent, readVaultItem: options.readVaultItem || readVaultItem,
    fillTab: options.fillTab || (async () => false), loginsBySite,
    prepareManualFill: async () => null, fillManualSelection: async () => false,
    findFillSites: async tab => [{ href: tab.url, focused: false }], withStateLock, mutateAccounts, readAccountsWithoutLegacyTrust, removePendingSave,
    navigator: { clipboard: { writeText: async () => {} } }, localStorage: {},
    crypto: globalThis.crypto || nodeCrypto.webcrypto, TextDecoder, URL, Intl, structuredClone,
    console, setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {},
    addEventListener: () => {},
  };
  vm.runInNewContext(popupProgram, context, { filename: 'popup-harness-popup.js' });
  return { local, session, sent, runtimeMessages, parentMessages, app, context, api: context.__popup,
    get closed() { return state.closed; } };
}

const pkRequest = { id: 'request', kind: 'get', options: { challenge: 'c', rpId: 'example.com', userVerification: 'discouraged' },
  origin: 'https://example.com', rpId: 'example.com', tabId: 9, expires: Date.now() + 60e3 };
const listenerPopup = makePopup('#pk=handoff', { session: { 'pk:handoff': pkRequest } });
await listenerPopup.api.start();
await listenerPopup.session.set({ 'unrelated:key': 'still-open' });
assert.equal(listenerPopup.closed, false, 'unrelated session writes do not cancel a passkey window');
assert.ok(listenerPopup.api.getPk(), 'passkey hand-off survives an unrelated storage event');
await listenerPopup.session.remove('pk:handoff');
assert.equal(listenerPopup.closed, true, 'deleting the passkey hand-off cancels the window');
assert.equal(listenerPopup.sent.at(-1)[1].bwliteRes, 'request');

let passkeyCalls = 0;
const popupSummary = items => JSON.stringify(items.map(bw.toVaultSummary));
const encryptPopupField = value => bw.encrypt(value, bw.unb64(popupKey));
{
  const account = { ...popupAccount('edit-reply'), lastSync: Date.now() };
  const raw = { id: 'existing', type: 1, revisionDate: 'initial', name: await encryptPopupField('Before'), login: {} };
  const key = bw.unb64(popupKey);
  const summary = { ...await bw.decryptLogin(raw, {}, key, 'summary'), a: account.id };
  const slot = account.id + ':c:' + raw.id;
  let reply;
  const writes = [];
  const popup = makePopup('', {
    local: { accounts: [account], [slot]: raw, [account.id + ':ids']: [raw.id] },
    session: { [account.id + ':key']: popupKey, [account.id + ':summary8']: JSON.stringify([summary]) },
  }, { onRuntime: async message => {
    if (!message.bwliteSaveLogin) return {};
    writes.push(message.bwliteSaveLogin);
    return reply;
  } });
  await popup.api.start();
  const [open] = popup.api.getAccounts();
  const item = await popup.api.loadItem(summary, 'edit');
  const value = { ...item, name: 'After', review: {} };
  reply = null;
  const sentBeforeClose = popup.api.saveItem(open, item, value);
  assert.equal(writes.length, 1, 'a click dispatches to the worker before the popup can close');
  await assert.rejects(sentBeforeClose, err => err.unconfirmed);
  assert.deepEqual(popup.local.data.get(slot), raw);
  reply = { ok: false, savedLogin: true, error: { message: 'collection failed' } };
  await assert.rejects(popup.api.saveItem(open, item, value), err => err.savedLogin && err.message === 'collection failed');
  reply = { ok: true };
  assert.equal(await popup.api.saveItem(open, item, value), true);
  const sent = writes.at(-1);
  assert.equal(sent.value.name, 'After');
  assert.equal(sent.item.placement, cipherPlacement(raw));
  assert.deepEqual(Object.keys(sent.item.raw), ['edit']);
  assert.ok(!('key' in sent.value) && !('raw' in sent.value), 'worker receives explicit editor fields only');
  reply = { ok: false, error: { messageId: 'loginChanged', messageArgs: [] } };
  await assert.rejects(popup.api.saveItem(open, item, { ...item, review: {} }), /changed elsewhere/i);
}
{
  const id = 'network-order', rawSlot = id + ':c:row', slot = id + ':summary8';
  const account = { ...popupAccount(id), protectedKey: 'wrapped', lastSync: Date.now(),
    tokens: { access: 'original', refresh: 'initial', expires: Date.now() + 3600e3 } };
  const raw = { id: 'row', type: 1, revisionDate: 'first', login: { password: await encryptPopupField('fixture') } };
  const row = { a: id, id: raw.id, rev: raw.revisionDate, name: 'login', username: '', uris: [] };
  let begun = Promise.withResolvers(), resume = Promise.withResolvers(), pauseNext = true;
  let downloads = 0, remote = [raw];
  const refreshAttempts = [];
  const revisionFailure = Object.assign(new Error('Revision lookup failed'), {
    messageId: 'apiFailed', messageArgs: ['GET', '/accounts/revision-date', 404],
  });
  const popup = makePopup('', { local: { accounts: [account], [rawSlot]: raw, [id + ':ids']: [raw.id],
    [id + ':profile']: { requireUriChecksums: false } }, session: { [id + ':key']: popupKey, [slot]: JSON.stringify([row]) } },
  { bw: { api: async (_session, path, _method, _body, _authorize, { refreshBefore } = {}) => {
    if (path === '/accounts/revision-date') throw revisionFailure;
    const ciphers = remote;
    downloads++;
    refreshAttempts.push(refreshBefore);
    if (pauseNext) { pauseNext = false; begun.resolve(); await resume.promise; }
    return { profile: {}, ciphers };
  }, deleteCipher: async () => { remote = []; } } });
  await popup.api.start();
  const [current] = popup.api.getAccounts();
  await assert.rejects(popup.api.syncAccount(current, { force: false }), error => error === revisionFailure);
  assert.equal(downloads, 0, 'a failed revision lookup does not fall through to a full download');
  const sync = popup.api.syncAccount(current);
  await begun.promise;
  await popup.api.deleteItem(row);
  resume.resolve();
  await sync;
  assert.ok(!popup.local.data.get(rawSlot), 'a download started before a successful deletion must not resurrect the raw item');
  assert.deepEqual(JSON.parse(popup.session.data.get(slot)), []);
  assert.equal(downloads, 2, 'the conflicting sync fetches a fresh snapshot');
  // A concurrent saved response can tighten policies while an older download is waiting.
  remote = [raw];
  begun = Promise.withResolvers(); resume = Promise.withResolvers(); pauseNext = true;
  const older = popup.api.syncAccount(current);
  await begun.promise;
  const restricted = { ...raw, revisionDate: 'updated', reprompt: 1, viewPassword: false };
  remote = [restricted];
  await withStateLock(() => popup.api.storeCipher(current, restricted));
  resume.resolve();
  await older;
  assert.equal(downloads, 4);
  assert.deepEqual(refreshAttempts, [true, false, true, false], 'each sync requests a forced token refresh only once');
  assert.equal(popup.local.data.get(rawSlot).reprompt, 1);
  assert.equal(JSON.parse(popup.session.data.get(slot))[0].viewPassword, false);

  for (const change of [{ server: 'https://second.example' }, { protectedKey: 'rewrapped' }, {
    tokens: { access: 'relogin', refresh: 'new-session', expires: Date.now() + 3600e3 },
  }]) {
    await popup.local.set({ accounts: [account] });
    popup.api.adoptAccounts([structuredClone(account)]);
    const session = popup.api.sess(popup.api.getAccounts()[0]);
    const newer = { ...account, ...change };
    await popup.local.set({ accounts: [newer] });
    await assert.rejects(session.onTokens({ access: 'late', refresh: 'late' }));
    assert.deepEqual(popup.local.data.get('accounts')[0].tokens, newer.tokens,
      'a delayed refresh must leave the current server, wrapper and token session in control');
  }
  const valid = popup.api.sess(popup.api.getAccounts()[0]);
  await valid.onTokens({ access: 'rotated', refresh: 'third' });
  await valid.onTokens({ access: 'rotated-again', refresh: 'fourth' });
  assert.equal(popup.local.data.get('accounts')[0].tokens.refresh, 'fourth', 'the active operation can rotate its own tokens again');
}
{
  const id = 'cache-upgrade', rawSlot = id + ':c:record', index = id + ':index8', summary = id + ':summary8';
  const account = { ...popupAccount(id), protectedKey: 'old-wrapper', generatorPolicies: [], lastSync: Date.now() };
  const raw = { id: 'record', type: 1, revisionDate: 'before', login: { password: await encryptPopupField('selected') } };
  const row = { a: id, id: raw.id, rev: 'before', name: 'first', username: '', uris: [] };
  const popup = makePopup('', { local: { accounts: [account], [rawSlot]: raw, [index]: await encryptPopupField(JSON.stringify([row])) },
    session: { [id + ':key']: popupKey, [summary]: JSON.stringify([row]) } });
  await popup.api.start();
  const [current] = popup.api.getAccounts();
  const realGet = popup.local.get.bind(popup.local);
  popup.local.get = async keys => {
    const value = await realGet(keys);
    if ([keys].flat().includes(rawSlot)) popup.local.data.set(rawSlot, { ...raw, reprompt: 1 });
    return value;
  };
  await assert.rejects(popup.api.loadItem(row, 'password'), /no longer available/i,
    'a policy changed during the initial read must prevent delivery');
  popup.local.get = realGet;
  popup.local.data.set(rawSlot, raw);
  const realSet = popup.local.set.bind(popup.local);
  popup.local.set = async change => {
    assert.equal(popup.session.data.has(summary), false, 'the session copy must be invalidated first');
    assert.ok(change[index] && change[rawSlot], 'the disk index and changed cipher commit together');
    throw new Error('interrupted disk write');
  };
  await assert.rejects(popup.api.setList(current, [], { [rawSlot]: { ...raw, deletedDate: 'now' } }), /interrupted disk write/);
  popup.local.set = realSet;
  assert.equal((await readVaultIndex(popup.local, id, bw.unb64(popupKey)))[0].id, raw.id,
    'an interrupted write restores the previous complete generation');
  await popup.session.set({ [summary]: JSON.stringify([row]) });
  const replacement = crypto.getRandomValues(new Uint8Array(64));
  await popup.api.setKey(current, replacement, { protectedKey: 'new-wrapper' }, 'old-wrapper');
  assert.equal(popup.session.data.has(summary), false, 'a rotated key never inherits the previous plaintext list');
  assert.equal(popup.local.data.get('accounts')[0].generatorPolicies, undefined, 'a new wrapper needs a fresh policy sync before generation');
  assert.equal(popup.session.data.get(id + ':key'), bw.b64(replacement));
  await assert.rejects(popup.api.setKey(current, bw.unb64(popupKey), undefined, 'old-wrapper'), /lock/i,
    'an older unlock cannot restore a replaced account key');
  await popup.local.set({ [id + ':profile']: { requireUriChecksums: false } });
  await popup.session.set({ [summary]: JSON.stringify([row]) });
  await popup.api.setKey(current, replacement.slice(), { requireUriChecksums: true }, 'new-wrapper');
  assert.equal(popup.local.data.get(id + ':profile').requireUriChecksums, true);
  assert.equal(popup.session.data.has(summary), false);
  assert.equal(popup.local.data.get(index), null, 'stronger login security state invalidates a previously accepted URI index');
}
const passkeyAccount = popupAccount('acct', 'Vault');
const passkeyItem = popupList('acct', { id: 'cipher', passkeys: [{ rpId: 'example.com', credentialId: 'b64.AAEC', userName: 'user' }] });
const cipherCredential = Object.fromEntries(await Promise.all(Object.entries({ ...passkeyItem[0].passkeys[0], keyValue: 'test-signing-material' })
  .map(async ([name, value]) => [name, await encryptPopupField(value)])));
const passkeyPopup = makePopup('#pk=use', {
  local: { accounts: [passkeyAccount], 'acct:c:cipher': { id: 'cipher', type: 1, login: { fido2Credentials: [cipherCredential] } } },
  session: {
    'acct:key': popupKey, 'acct:summary8': popupSummary(passkeyItem), 'pk:use': { ...pkRequest, id: 'use-request' },
  },
}, { bw: { passkeyGet: async (credential, _options, _origin, verified) => {
  assert.equal(credential.keyValue, 'test-signing-material');
  assert.equal(verified, false, 'choosing an unlocked credential confirms presence only');
  passkeyCalls++;
  return { id: 'credential-result' };
} } });
await passkeyPopup.api.start();
const findButton = (node, text) => {
  if (node?.tagName === 'BUTTON' && node.textContent === text) return node;
  for (const child of node?.children || []) { const found = findButton(child, text); if (found) return found; }
  return null;
};
const chinesePopup = makePopup('', {}, { catalog: chinese });
await chinesePopup.api.start();
assert.equal(chinesePopup.context.document.documentElement.lang, 'zh-CN');
assert.ok(findButton(chinesePopup.app, '登录'));
assert.equal(chinesePopup.context.t('openWebsite', 'https://example.com/$1'), '在新标签页打开 https://example.com/$1');
await assert.rejects(bw.totp(''), e => chinesePopup.context.errorText(e) === 'TOTP 密钥无效');
assert.equal(chinesePopup.context.errorText(new Error('Server detail')), 'Server detail');

let searchFills = 0;
const imePopup = makePopup('', {
  local: { accounts: [{ ...popupAccount('acct'), lastSync: Date.now() }],
    'acct:c:acct-item': { id: 'acct-item', type: 1, login: { password: await encryptPopupField('pass') } } },
  session: { 'acct:key': popupKey, 'acct:summary8': popupSummary(popupList('acct', { name: '邮箱' })) },
}, { catalog: chinese, fillTab: async (_, item) => { assert.equal(item.password, 'pass'); searchFills++; return false; } });
await imePopup.api.start();
const imeSearch = imePopup.context.document.getElementById('search');
imeSearch.value = '邮箱';
imeSearch.listeners.input();
await imeSearch.listeners.keydown({ key: 'Enter', isComposing: true });
assert.equal(searchFills, 0, 'confirming an IME candidate keeps the popup open without filling');
await imeSearch.listeners.keydown({ key: 'Enter', isComposing: false });
assert.equal(searchFills, 1, 'Enter after composition fills the selected match');

const useButton = findButton(passkeyPopup.app, 'Use');
assert.ok(useButton?.onclick, 'passkey view renders the real Use handler');
await useButton.onclick({ isTrusted: true });
assert.equal(passkeyCalls, 1, 'Use invokes passkey signing');
assert.equal(passkeyPopup.sent.at(-1)[1].bwliteRes, 'use-request', 'passkey Use answers the originating request');
assert.deepEqual(passkeyPopup.sent.at(-1)[1].result, { id: 'credential-result' });
const expiryPk = makePopup('#pk=expiry', { session: { 'pk:expiry': { ...pkRequest, id: 'expiry-request', expires: Date.now() + 20 } } });
await expiryPk.api.start();
await new Promise((resolve) => setTimeout(resolve, 40));
assert.equal(expiryPk.closed, true, 'a passkey window closes at its deadline');
assert.equal(expiryPk.sent.at(-1)[1].error.name, 'NotAllowedError', 'the page hears the timeout');
assert.equal(JSON.stringify(expiryPk.sent.at(-1)[2]), '{"frameId":0}','no documentId means no documentId option (Firefox < 153)');
// A create excluded by a bw lite+ passkey still offers the security key; a locked second vault offers unlock.
const excludePk = makePopup('#pk=exclude', {
  local: { accounts: [passkeyAccount, popupAccount('locked')] },
  session: { 'acct:key': popupKey, 'acct:summary8': popupSummary(passkeyItem), 'pk:exclude': { ...pkRequest, kind: 'create',
    options: { challenge: 'c', rp: { name: 'x' }, user: { id: 'u', name: 'u' }, pubKeyCredParams: [],
      excludeCredentials: [{ id: bw.b64u(bw.credIdBytes('b64.AAEC')), type: 'public-key' }] } } },
});
await excludePk.api.start();
assert.ok(!excludePk.closed && findButton(excludePk.app, 'Use device or security key'), 'an excluded create is not auto-answered');
assert.equal(findButton(excludePk.app, 'Save as new login'), null, 'an excluded create offers no save');
assert.ok(findButton(excludePk.app, '1 locked'), 'a locked vault can be unlocked from the passkey window');

// Opening the popup syncs a vault last synced over 5 minutes ago in the background; a recent one is left alone.
const textOf = (node) => `${node?.textContent || ''} ${(node?.children || []).map(textOf).join(' ')}`;
const findById = (node, id) => node?.id === id ? node : (node?.children || []).reduce((f, c) => f || findById(c, id), null);
{
  const legacy = popupAccount('legacy');
  const popup = makePopup('', { local: { server: legacy.server, email: legacy.email,
    protectedKey: 'legacy wrapper', deviceId: 'legacy device', neverLock: true, autoFill: false } });
  await popup.api.start();
  const migrated = await popup.local.get(['accounts', 'protectedKey', 'neverLock', 'autoFill']);
  assert.equal(migrated.accounts[0].protectedKey, 'legacy wrapper');
  assert.equal(migrated.protectedKey, undefined, 'the old wrapper is removed after migrating the account');
  assert.equal(migrated.neverLock, true);
  assert.equal(migrated.autoFill, false);
}
{
  const a = { ...popupAccount('old-http'), server: 'http://intranet.example.test', kdf: { kdf: 0, kdfIterations: 1 }, lastSync: Date.now() };
  const key = bw.unb64(popupKey);
  a.protectedKey = await bw.encrypt(key, await bw.stretch(await bw.makeMasterKey(PASSWORD, a.email, a.kdf)));
  const index = await bw.encrypt(popupSummary(popupList(a.id, { name: 'Offline entry' })), key);
  const popup = makePopup('', { local: { accounts: [a], [a.id + ':index8']: index } });
  await popup.api.start();
  const form = popup.app.children[1];
  form.children[0].children[0].value = PASSWORD;
  form.listeners.submit({ preventDefault() {} });
  for (let n = 0; n < 100 && !findById(popup.app, 'search'); n++) await new Promise(resolve => setTimeout(resolve, 5));
  assert.ok(textOf(popup.app).includes('Offline entry'), 'an existing remote HTTP vault still opens its encrypted offline data');
  await findButton(popup.app, 'Settings').onclick();
  await findButton(popup.app, 'Vault options').onclick();
  await findButton(popup.app, 'Manage vaults').onclick();
  const remove = findButton(popup.app, 'Remove');
  await remove.onclick();
  await remove.onclick();
  assert.equal((await popup.local.get('accounts')).accounts.length, 0);
  assert.equal(popup.local.data.has(a.id + ':index8'), false, 'the owner can remove the old vault locally');
}
for (const [lastSync, expectSync] of [[Date.now() - 6 * 60e3, true], [Date.now() - 60e3, false]]) {
  let syncCalls = 0;
  const fresh = [{ id: 'fresh-item', name: 'Login', username: 'fresh-user', hasPassword: true, uris: ['https://example.com'] }];
  const popup = makePopup('', {
    local: { accounts: [{ ...popupAccount('acct', 'Vault'), lastSync }] },
    session: { 'acct:key': popupKey, 'acct:summary8': popupSummary(popupList('acct')) },
  }, { bw: { api: async (_, path) => (path === '/sync' && syncCalls++, { ciphers: [], profile: {}, domains: {} }), listVault: async () => fresh } });
  await popup.api.start();
  const search = findById(popup.app, 'search');
  search.value = 'fresh'; search.listeners.input(); // typing while the sync runs
  popup.context.document.activeElement = search;
  for (let i = 0; i < 20 && !textOf(popup.app).includes('fresh-user'); i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(syncCalls, expectSync ? 1 : 0, expectSync ? 'a stale vault syncs when the popup opens' : 'a recent vault does not sync on open');
  assert.equal(textOf(popup.app).includes('fresh-user'), expectSync, 'the list shows what the background sync brought');
  if (expectSync) {
    const redrawn = findById(popup.app, 'search');
    assert.ok(redrawn !== search && redrawn.focused && redrawn.value === 'fresh', 'the redraw keeps the search text and focus');
  }
}

{
  let started, release;
  const firstStarted = new Promise(resolve => { started = resolve; });
  const waitForFirst = new Promise(resolve => { release = resolve; });
  let calls = 0;
  const popup = makePopup('', {
    local: { accounts: [{ ...popupAccount('policy'), lastSync: Date.now() }] },
    session: { 'policy:key': popupKey, 'policy:summary8': '[]' },
  }, { bw: { api: async () => {
    const n = ++calls;
    if (n === 1) { started(); await waitForFirst; }
    return { profile: { organizations: [] }, ciphers: [], policies: [], policiesNew: [
      { type: 2, enabled: true, data: { minLength: n * 20 } },
    ] };
  } } });
  await popup.api.start();
  const writes = [], write = popup.local.set.bind(popup.local);
  popup.local.set = async data => { writes.push(data); return write(data); };
  const first = vm.runInNewContext('syncAccount(accounts[0])', popup.context);
  await firstStarted;
  const second = vm.runInNewContext('syncAccount(accounts[0])', popup.context);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 1, 'a second sync cannot overwrite a newer organization policy with an old response');
  release();
  await Promise.all([first, second]);
  const commits = writes.filter(data => data['policy:index8']);
  assert.deepEqual(commits.map(data => data.accounts[0].generatorPolicies[0].data.minLength), [20, 40],
    'each accepted index and the corresponding policy are in one storage write');
}
const staleAccount = popupAccount('stale');
const adoptPopup = makePopup('', { local: { accounts: [staleAccount] } });
adoptPopup.api.adoptAccounts([{ ...staleAccount, persistKey: popupKey }]);
adoptPopup.api.adoptAccounts([{ ...staleAccount }]);
assert.equal(adoptPopup.api.getAccounts()[0].persistKey, undefined, 'an omitted persisted key is removed from the existing account object');
await adoptPopup.api.start();
assert.equal(adoptPopup.api.getAccounts()[0].persistKey, undefined, 'adopting current storage removes a stale persisted key');

const saveBase = {
  kind: 'add', name: 'Website title', username: 'user', password: 'new', origin: 'https://example.com',
  url: 'https://example.com/login', at: Date.now(), tabId: 9,
};
const protectedAccount = { ...popupAccount('protected', 'Work'), kdf: { kdf: 0, kdfIterations: 2 }, lastSync: Date.now() };
const verificationBytes = await bw.stretch(await bw.makeMasterKey('correct', protectedAccount.email, protectedAccount.kdf));
protectedAccount.protectedKey = await bw.encrypt(bw.unb64(popupKey), verificationBytes);
const protectedItem = popupList(protectedAccount.id, { name: 'Mailbox', reprompt: true, uris: [saveBase.url, 'https://mail.example.com'], rev: '1' })[0];
const protectedProfile = { privateKey: 'fixture', requireUriChecksums: false };
const protectedRaw = { id: protectedItem.id, type: 1, revisionDate: '1', reprompt: 1,
  login: { uris: await Promise.all(protectedItem.uris.map(async uri => ({ uri: await encryptPopupField(uri) }))) } };
protectedItem.uriStamp = await bw.uriSourceStamp(protectedRaw, protectedProfile);
const writes = [];
const offerId = 'protected-review';
const protectPopup = ({ derive = bw.makeMasterKey, offerStamp = protectedItem.uriStamp } = {}) => makePopup('', {
  local: { accounts: [protectedAccount], 'protected:profile': protectedProfile, [`protected:c:${protectedItem.id}`]: protectedRaw },
  session: { 'protected:key': popupKey, 'protected:summary8': popupSummary([protectedItem]), saveQueue: [offerId],
    ['save:' + offerId]: { ...saveBase, accountIds: [protectedAccount.id], kind: 'update',
      id: protectedItem.id, a: protectedAccount.id, rev: '1', uriStamp: offerStamp } },
}, { bw: { makeMasterKey: derive }, onRuntime: async ({ bwliteCommitPending: request }) => {
  if (!request) return {};
  assert.equal(request.id, offerId);
  assert.equal(request.server, protectedAccount.server);
  assert.equal(request.protectedKey, protectedAccount.protectedKey);
  assert.ok(!('masterPassword' in request) && !('verificationKey' in request.draft));
  if (request.verificationKey !== bw.b64(verificationBytes)) return { ok: false, error: { messageId: 'wrongMasterPassword' } };
  writes.push([request.draft.accountId, request.draft.name, request.draft.username, request.draft.password, request.draft.url]);
  return { ok: true };
} });
const reviewButtons = popup => findById(popup.app, 'pending-logins').children[1].children;
const selectPending = (popup, key) => reviewButtons(popup).find(button => button.dataset.key === key).onclick();
const openReview = async (popup, key = offerId) => {
  await popup.api.start();
  assert.ok(findById(popup.app, 'search') && !findById(popup.app, 'pending-login'));
  await selectPending(popup, key);
};
const protectedReview = protectPopup();
await openReview(protectedReview);
const submitReview = popup => findById(popup.app, 'pending-login').listeners.submit({ preventDefault() {} });
assert.equal(findById(protectedReview.app, 'save-name').value, protectedItem.name);
assert.equal(findById(protectedReview.app, 'save-url').value, saveBase.url);
findById(protectedReview.app, 'save-url').value = 'invalid';
await submitReview(protectedReview);
assert.ok(textOf(protectedReview.app).includes(english.invalidLoginUrls.message), 'the captured website needs a valid address for a quick update');
findById(protectedReview.app, 'save-name').value = 'Edited name';
findById(protectedReview.app, 'save-username').value = 'edited user';
findById(protectedReview.app, 'save-password').value = 'edited password';
findById(protectedReview.app, 'save-url').value = 'https://example.com/chosen';
await submitReview(protectedReview);
assert.equal(writes.length, 0, 'a protected update requires the master password before writing');
assert.ok(findButton(protectedReview.app, 'Continue'), 'update displays the master-password challenge');
const verifyMaster = async (popup, value) => {
  const form = popup.app.children[1];
  form.children[0].children[0].value = value;
  await form.listeners.submit({ preventDefault() {} });
};
// Both ceremonies bind user verification to the account selected in the passkey window.
for (const [kind, preference, reprompt] of [['get', 'required', false], ['get', 'discouraged', true],
  ['create', undefined, false], ['create', 'discouraged', true]]) {
  const row = { ...passkeyItem[0], reprompt, passkeys: kind === 'get' ? passkeyItem[0].passkeys : undefined };
  const options = kind === 'get' ? { ...pkRequest.options, userVerification: preference }
    : { challenge, rp: { name: 'Example' }, user: { name: 'user', id: 'dXNlcg' }, authenticatorSelection: { userVerification: preference } };
  const raw = { id: row.id, type: 1, reprompt: reprompt ? 1 : 0, login: { fido2Credentials: kind === 'get' ? [cipherCredential] : [] } };
  const calls = [];
  const request = { ...pkRequest, kind, options };
  let failFirst = kind === 'get' && preference === 'required';
  const newPrompt = () => makePopup('#pk=verified', {
    local: { accounts: [passkeyAccount], 'acct:c:cipher': raw },
    session: { 'acct:key': popupKey, 'acct:summary8': popupSummary([row]), 'pk:verified': request },
  }, { bw: {
    unlock: async value => value === 'correct' ? new Uint8Array(64) : null,
    passkeyGet: async (_p, _o, _origin, verified) => {
      if (failFirst) { failFirst = false; throw new Error('Signing service unavailable'); }
      calls.push(verified);
      return { id: 'verified' };
    },
    passkeyCreate: async (_o, _origin, _rpId, verified) => { calls.push(verified); return { passkey: {}, result: { id: 'verified' } }; },
    saveCipher: async () => raw,
  } });
  if (kind === 'get' && reprompt) for (const stop of ['cancel', 'lock']) {
    const revoked = newPrompt();
    await revoked.api.start();
    await findButton(revoked.app, 'Use').onclick();
    if (stop === 'cancel') await findButton(revoked.app, 'Cancel').onclick();
    else await revoked.session.remove('acct:key');
    assert.equal(revoked.closed, true);
    assert.equal(revoked.sent.at(-1)[1].error.name, 'NotAllowedError');
    assert.deepEqual(calls, [], 'cancel or lock before verification never signs');
  }
  const prompt = newPrompt();
  await prompt.api.start();
  await findButton(prompt.app, kind === 'get' ? 'Use' : reprompt ? 'Save here' : 'Save as new login').onclick();
  await verifyMaster(prompt, 'wrong');
  assert.deepEqual(calls, [], 'a failed password check never authorizes ' + kind);
  if (failFirst) {
    await verifyMaster(prompt, 'correct');
    assert.ok(textOf(prompt.app).includes('Signing service unavailable'), 'continuation errors are visible on the password form');
  }
  await verifyMaster(prompt, 'correct');
  assert.deepEqual(calls, [true], 'the selected ceremony receives actual verification for ' + kind);
  assert.equal(prompt.sent.at(-1)?.[1].result?.id, 'verified');
}
await verifyMaster(protectedReview, 'wrong');
assert.equal(writes.length, 0, 'an incorrect master password cannot update a protected entry');
assert.ok(textOf(protectedReview.app).includes(english.wrongMasterPassword.message));
await verifyMaster(protectedReview, 'correct');
assert.deepEqual(writes, [[protectedAccount.id, 'Edited name', 'edited user', 'edited password', 'https://example.com/chosen']]);
const changedReview = protectPopup();
await openReview(changedReview);
assert.ok(textOf(changedReview.app).includes('Mailbox') && textOf(changedReview.app).includes('https://mail.example.com'),
  'the user sees the actual vault item and its saved URL before confirming an update');
await submitReview(changedReview);
await changedReview.local.set({ [`protected:c:${protectedItem.id}`]: { ...protectedRaw, revisionDate: '2' } });
await verifyMaster(changedReview, 'correct');
assert.equal(writes.length, 1, 'a revision change during re-verification cancels the pending update');
for (const restriction of [{ viewPassword: false }, { login: { uris: [] } }]) {
  const slot = `protected:c:${protectedItem.id}`;
  const review = protectPopup({ derive: async (...args) => {
    await review.local.set({ [slot]: { ...protectedRaw, ...restriction } });
    return bw.makeMasterKey(...args);
  } });
  await openReview(review);
  await submitReview(review);
  await verifyMaster(review, 'correct');
  assert.equal(writes.length, 1, 'a collection or URL change with the same revision cancels a write just before dispatch');
}
const staleOffer = protectPopup({ offerStamp: 'previous-URI-state' });
await openReview(staleOffer);
assert.ok(!findById(staleOffer.app, 'pending-login') && findButton(staleOffer.app, 'Discard'),
  'a stale URL binding cannot be edited or saved and may be discarded');
const readOnlyReview = protectPopup();
await readOnlyReview.local.set({ [`protected:c:${protectedItem.id}`]: { ...protectedRaw, edit: false } });
await openReview(readOnlyReview);
assert.ok(!findById(readOnlyReview.app, 'pending-login') && textOf(readOnlyReview.app).includes('read-only'));
const lockedReview = protectPopup();
await openReview(lockedReview);
await submitReview(lockedReview);
const lockedForm = lockedReview.app.children[1];
await lockedReview.session.remove('protected:key');
lockedForm.children[0].children[0].value = 'correct';
await lockedForm.listeners.submit({ preventDefault() {} });
assert.equal(writes.length, 1, 'locking a vault cancels an in-progress master-password check');
const cancelReview = protectPopup();
await openReview(cancelReview);
await submitReview(cancelReview);
await findButton(cancelReview.app, 'Cancel').onclick();
assert.ok(findById(cancelReview.app, 'pending-login') && writes.length === 1, 'cancelling the challenge returns to review');
let finishUnlock;
const unlockPending = new Promise(resolve => { finishUnlock = resolve; });
const removedReview = protectPopup({ derive: () => unlockPending });
await openReview(removedReview);
await submitReview(removedReview);
const removedVerification = verifyMaster(removedReview, 'correct');
await removePendingSave(removedReview.session, offerId);
finishUnlock(new Uint8Array(64));
await removedVerification;
assert.ok(!findById(removedReview.app, 'pending-login') && writes.length === 1, 'an offer discarded during verification cannot be written');
const listenerSave = makePopup('', {
  local: { accounts: [{ ...popupAccount('save'), lastSync: Date.now() }] },
  session: { saveQueue: ['listener', 'next'], 'save:listener': { ...saveBase, accountIds: ['save'], at: Date.now() - 3600e3 },
    'save:next': { ...saveBase, name: 'Second sign-in', accountIds: ['save'] }, 'save:key': popupKey,
    'save:summary8': popupSummary(popupList('save')) },
}, { tabs: [{ id: 99, url: 'https://after-redirect.example/other' }] });
await listenerSave.api.start();
await listenerSave.session.set({ 'unrelated:key': 'still-open' });
assert.ok(findById(listenerSave.app, 'search') && !findById(listenerSave.app, 'pending-login'));
assert.deepEqual(Array.from(reviewButtons(listenerSave), b => b.dataset.key), ['listener', 'next']);
await selectPending(listenerSave, 'next');
assert.equal(findById(listenerSave.app, 'save-name').value, 'Second sign-in', 'any pending login can be selected first');
await findButton(listenerSave.app, 'Back').onclick();
await selectPending(listenerSave, 'listener');
assert.equal(findById(listenerSave.app, 'save-name').value, saveBase.name);
assert.equal(findById(listenerSave.app, 'save-username').value, saveBase.username);
assert.equal(findById(listenerSave.app, 'save-password').type, 'password');
assert.equal(findById(listenerSave.app, 'save-password').value, saveBase.password);
assert.equal(findById(listenerSave.app, 'save-url').value, saveBase.url, 'a prior tab and a later origin leave the sign-in URL intact');
await findButton(listenerSave.app, 'Back').onclick();
assert.ok(findById(listenerSave.app, 'search'), 'pending logins still allow normal vault access');
await selectPending(listenerSave, 'listener');
await findButton(listenerSave.app, 'Discard').onclick();
assert.ok(findById(listenerSave.app, 'search') && !findById(listenerSave.app, 'pending-login'), 'discard returns to the vault');
assert.deepEqual(Array.from(reviewButtons(listenerSave), b => b.dataset.key), ['next']);
await selectPending(listenerSave, 'next');
assert.equal(findById(listenerSave.app, 'save-name').value, 'Second sign-in');
await findButton(listenerSave.app, 'Discard').onclick();
assert.deepEqual(listenerSave.session.data.get('saveQueue'), []);
assert.ok(findById(listenerSave.app, 'search'), 'discarding the last offer returns to the vault');
assert.ok(findById(listenerSave.app, 'pending-logins').hidden, 'the pending bar vanishes when the queue is empty');
const arriving = { ...saveBase, accountIds: ['save'], name: 'New while open' };
await listenerSave.session.set({ 'save:arriving': arriving, saveQueue: ['arriving'] });
assert.ok(!findById(listenerSave.app, 'pending-logins').hidden && findById(listenerSave.app, 'search'));
assert.ok(reviewButtons(listenerSave)[0].ariaLabel.includes(arriving.name), 'a new submission appears without taking the user out of search');
await removePendingSave(listenerSave.session, 'arriving');
assert.equal(listenerSave.parentMessages.length, 0, 'popup reviews keep credentials out of page messages');

// Reopening the toolbar while the previous popup's save is being sent cannot re-edit that request.
const acceptedDraft = { name: 'Reviewed', username: 'user', password: 'new', url: saveBase.url, accountId: 'save' };
const readyOffer = { ...saveBase, accountIds: ['save'], draft: acceptedDraft };
const acceptedOffer = { ...readyOffer, commit: { accountId: 'save' } };
const waitingSave = makePopup('', { local: { accounts: [{ ...popupAccount('save'), lastSync: Date.now() }] },
  session: { saveQueue: ['submitted'], 'save:submitted': acceptedOffer, 'save:key': popupKey, 'save:summary8': '[]' } },
{ onRuntime: async () => ({ ok: true }) });
await openReview(waitingSave, 'submitted');
assert.ok(!findById(waitingSave.app, 'pending-login') && textOf(waitingSave.app).includes(english.pendingSaveUnconfirmed.message));
assert.ok(!findButton(waitingSave.app, 'Update local vault'), 'an uncertain network result cannot be resubmitted');
await waitingSave.session.set({ 'save:submitted': readyOffer });
await new Promise(resolve => setImmediate(resolve));
assert.equal(findById(waitingSave.app, 'save-name').value, 'Reviewed', 'a definite server rejection restores the submitted fields');
await waitingSave.session.set({ 'save:submitted': { ...readyOffer, commit: { accountId: 'save', raw: { id: 'receipt' } } } });
await new Promise(resolve => setImmediate(resolve));
assert.ok(!findById(waitingSave.app, 'pending-login'));
await findButton(waitingSave.app, 'Update local vault').onclick();
assert.deepEqual(waitingSave.runtimeMessages.at(-1).bwliteCommitPending.draft, acceptedDraft);
await removePendingSave(waitingSave.session, 'submitted');
assert.ok(findById(waitingSave.app, 'search'), 'worker cleanup closes the accepted-state view');

const framedSave = makePopup('', {}, { framed: true });
await framedSave.api.start();
assert.equal(framedSave.closed, true, 'a web frame cannot render the toolbar');
assert.equal(framedSave.app.children.length, 0);
assert.equal(framedSave.parentMessages.length, 0);

// Logging in to a vault that is already added (master password changed elsewhere) updates it in place.
const loginCalls = [];
let expireTrust = false, revokeDuringLogin = false;
const reloginPopup = makePopup('', { local: { accounts: [{ ...popupAccount('acct', 'Vault'), protectedKey: 'old-pk', twoFactorToken: 'legacy' }], deviceId: 'dev' } }, { bw: {
  login: async (...args) => {
    loginCalls.push(args);
    if (!args[4] && (!args[5] || expireTrust)) {
      expireTrust = false;
      throw Object.assign(new Error('Two-step login'), { methods: ['2fa'] });
    }
    if (args[5] && revokeDuringLogin) {
      const { accounts } = await reloginPopup.local.get('accounts');
      await reloginPopup.local.set({ accounts: accounts.map(a => ({ ...a, rememberedTwoFactorToken: null })) });
    }
    return { kdf: { kdf: 0, kdfIterations: 1 }, protectedKey: 'new-pk', userKey: new Uint8Array(64),
      tokens: { access: 't', refresh: 'r', expires: Date.now() + 3600e3 }, twoFactorToken: args[4] ? 'remember-me' : revokeDuringLogin ? 'rotated' : undefined };
  },
  api: async () => ({ ciphers: [], profile: {}, domains: {} }) } });
const relogin = async (optIn = false) => {
  reloginPopup.api.loginView();
  const form = reloginPopup.app.children[1];
  form.children[1].children[0].value = 'ACCT@example.com';
  form.children[2].children[0].value = 'new password';
  await form.listeners.submit({ preventDefault() {} });
  if (!findById(reloginPopup.app, 'search')) {
    assert.equal(findById(reloginPopup.app, 'remember-two-factor').checked, false);
    findById(reloginPopup.app, 'remember-two-factor').checked = optIn;
    findById(reloginPopup.app, 'login-code').value = '123456';
    await form.listeners.submit({ preventDefault() {} });
  }
  for (let i = 0; i < 50 && !findById(reloginPopup.app, 'search'); i++) await new Promise((r) => setTimeout(r, 5));
};
await reloginPopup.api.start();
await relogin();
assert.equal(loginCalls[0][5], undefined, 'legacy trust issued without consent is discarded');
assert.equal((await reloginPopup.local.get('accounts')).accounts[0].rememberedTwoFactorToken, undefined, 'an unsolicited token is discarded');
await relogin(true);
await relogin();
const [patched, ...added] = (await reloginPopup.local.get('accounts')).accounts;
assert.equal(added.length, 0, 'logging in to an added vault does not add it twice');
assert.deepEqual([patched.id, patched.label, patched.protectedKey, patched.rememberedTwoFactorToken], ['acct', 'Vault', 'new-pk', 'remember-me']);
assert.equal(loginCalls.at(-1)[5], 'remember-me', 'the next login uses the explicitly remembered device');
assert.equal(reloginPopup.session.data.get('acct:key'), popupKey, 'the vault opens with the new key');
expireTrust = true;
await relogin();
assert.equal(loginCalls.at(-1)[5], null, 'a repeated challenge retires the expired token before the next OTP attempt');
assert.equal((await reloginPopup.local.get('accounts')).accounts[0].rememberedTwoFactorToken, null);
await relogin(true);
revokeDuringLogin = true;
await relogin();
assert.equal((await reloginPopup.local.get('accounts')).accounts[0].rememberedTwoFactorToken, null, 'token rotation cannot reverse a concurrent local revocation');

// Re-prompt logins ask for the master password before the password is copied; a policy-hidden password has no copy button.
const buttonsOf = (node, text) => [...(node?.tagName === 'BUTTON' && node.textContent === text ? [node] : []), ...(node?.children || []).flatMap((c) => buttonsOf(c, text))];
const rpItems = [{ ...popupList('rp')[0], id: 'r', username: 'ruser', reprompt: true }, { ...popupList('rp')[0], id: 'v', username: 'vuser', viewPassword: false }];
const rpPopup = makePopup('', { local: { accounts: [{ ...popupAccount('rp'), lastSync: Date.now() }],
  'rp:c:r': { type: 1, id: 'r', reprompt: 1, login: { password: await encryptPopupField('pass') } } },
  session: { 'rp:key': popupKey, 'rp:summary8': popupSummary(rpItems) } },
  { bw: { unlock: async (pw) => new Uint8Array(64).fill(pw === 'right' ? 0 : 1) } });
await rpPopup.api.start();
const copied = [];
rpPopup.context.navigator.clipboard.writeText = async (t) => { copied.push(t); };
const rpSearch = rpPopup.context.document.getElementById('search');
rpSearch.value = 'vuser'; rpSearch.listeners.input();
assert.equal(buttonsOf(rpPopup.app, 'pass').length, 0, 'viewPassword: false hides the copy button');
rpSearch.value = 'ruser'; rpSearch.listeners.input();
const passButtons = buttonsOf(rpPopup.app, 'pass');
assert.equal(passButtons.length, 1);
passButtons[0].onclick({ currentTarget: passButtons[0] });
const rpForm = rpPopup.app.children[1];
for (const pw of ['wrong', 'right']) {
  rpForm.children[0].children[0].value = pw;
  await rpForm.listeners.submit({ preventDefault() {} });
  assert.deepEqual(copied, pw === 'right' ? ['pass'] : [], `copies only after the right master password (${pw})`);
}

// A lock in a second popup revokes a password read already in flight.
let startedRead, finishRead;
const readingPassword = new Promise(resolve => { startedRead = resolve; });
const racePopup = makePopup('', {
  local: { accounts: [{ ...popupAccount('race'), lastSync: Date.now() }] },
  session: { 'race:key': popupKey, 'race:summary8': popupSummary(popupList('race')) },
}, { readVaultItem: async (_local, _summary, _key, purpose) => {
  assert.equal(purpose, 'password');
  startedRead();
  return new Promise(resolve => { finishRead = resolve; });
} });
await racePopup.api.start();
const staleCopies = [];
racePopup.context.navigator.clipboard.writeText = async text => staleCopies.push(text);
const raceButton = buttonsOf(racePopup.app, 'pass')[0];
const copyingFromClosedVault = raceButton.onclick({ currentTarget: raceButton });
await readingPassword;
await racePopup.session.remove('race:key');
finishRead({ password: 'stale password' });
await copyingFromClosedVault;
assert.deepEqual(staleCopies, [], 'a late decrypt cannot write to clipboard after lock');
console.log('popup storage, passkey, account, and pending login review checks ok');
// page.js: the credential it hands the page takes the toJSON that @github/webauthn-json assigns (in strict mode).
{
  const listeners = [];
  const ctx = {
    btoa, atob, crypto, setTimeout, clearTimeout, DOMException,
    PublicKeyCredential: class { static async getClientCapabilities() { return { conditionalGet: true }; } },
    AuthenticatorAssertionResponse: class {}, AuthenticatorAttestationResponse: class {},
    navigator: { credentials: { create: async () => null, get: async () => null } },
    addEventListener: (_, f) => listeners.push(f), removeEventListener: () => {},
    postMessage: (m) => queueMicrotask(() => listeners.forEach((f) => f({ source: vm.runInContext('window', ctx), data: { bwliteRes: m.bwliteReq, result: {
      id: 'aWQ', rawId: 'aWQ', type: 'public-key', clientExtensionResults: {},
      response: { clientDataJSON: 'e30', authenticatorData: 'AA', signature: 'AA', userHandle: null } } } }))),
  };
  ctx.window = ctx;
  vm.runInNewContext(await readSource('page.js'), ctx);
  const cred = await ctx.navigator.credentials.get({ publicKey: { challenge: new Uint8Array([1]) } });
  assert.doesNotThrow(() => { 'use strict'; cred.toJSON = () => 'mine'; }, 'credential.toJSON is assignable');
  assert.equal(cred.toJSON(), 'mine');
  assert.equal(await ctx.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(), true, 'sites see a platform authenticator');
  assert.equal(JSON.stringify(await ctx.PublicKeyCredential.getClientCapabilities()), '{"conditionalGet":true,"userVerifyingPlatformAuthenticator":true}',
    'client capabilities keep the native fields and add the platform authenticator');
  console.log('page credential checks ok');
}
const inpageSource = await readSource('inpage.js');
assert.doesNotMatch(inpageSource, /bwliteBar|bwliteSaveOpen|bwlite-save/, 'save reviews stay inside the extension');
assert.equal(inpageSource.includes('attachShadow({ mode: \'closed\' })'), true, 'the login menu keeps account names inside its closed shadow root');
assert.match(inpageSource, /addEventListener\('click', async \(e\) => \{[^}]*elementFromPoint/, 'a menu click fills only when it hit the visible menu');

await import('./test-capture.mjs');
await import('./test-cipher-blob.mjs');
await import('./test-pending-saves.mjs');
await import('./test-generator.mjs');
await import('./test-send.mjs');
await (await import('./test-vault-summary.mjs')).vaultSummaryChecks();
const { vaultTransferIntegrationChecks } = await import('./test-vault-transfer.mjs');
if (!process.argv.includes('--integration')) process.exit(0);

// Registration is not part of the extension; done here with the same primitives.
async function register(email, kdf) {
  const mk = await bw.makeMasterKey(PASSWORD, email, kdf);
  const userKey = crypto.getRandomValues(new Uint8Array(64));
  const rsa = await crypto.subtle.generateKey({ name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-1' }, true, ['encrypt', 'decrypt']);
  const pub = new Uint8Array(await crypto.subtle.exportKey('spki', rsa.publicKey));
  const json = { method: 'POST', headers: { 'Content-Type': 'application/json' } };
  const token = await (await fetch(`${SERVER}/identity/accounts/register/send-verification-email`, { ...json, body: JSON.stringify({ email, name: 'test' }) })).text();
  const r = await fetch(`${SERVER}/identity/accounts/register/finish`, {
    ...json,
    body: JSON.stringify({
      email, emailVerificationToken: token, masterPasswordHash: await bw.passwordHash(mk, PASSWORD), masterPasswordHint: null, ...kdf,
      userSymmetricKey: await bw.encrypt(userKey, await bw.stretch(mk)),
      userAsymmetricKeys: { publicKey: bw.b64(pub), encryptedPrivateKey: await bw.encrypt(new Uint8Array(await crypto.subtle.exportKey('pkcs8', rsa.privateKey)), userKey) },
    }),
  });
  assert.ok(r.ok, `register: ${r.status} ${await r.text()}`);
  return { userKey, publicKey: rsa.publicKey };
}

const run = Date.now();
const email = `pbkdf-${run}@example.com`;
const reg = await register(email, { kdf: 0, kdfIterations: 600000 });
const deviceId = crypto.randomUUID();

await assert.rejects(bw.login(SERVER, email, 'wrong', deviceId), /Username or password is incorrect|invalid/i);
const r = await bw.login(SERVER, email, PASSWORD, deviceId);
assert.deepEqual(r.userKey, reg.userKey);
assert.deepEqual(await bw.unlock(PASSWORD, email, r.kdf, r.protectedKey), reg.userKey);
await assert.rejects(bw.unlock('nope', email, r.kdf, r.protectedKey), /Wrong master password/);
const s = { server: SERVER, tokens: r.tokens };
const me = (await bw.api(s, '/sync')).profile.id;
console.log('pbkdf2 login + unlock ok');
await (await import('./test-send-integration.mjs')).sendIntegrationChecks({ session: s, userKey: r.userKey });

// Create, then edit a personal login
await bw.saveCipher(s, r.userKey, null, { name: 'Example', username: 'ben', password: 'pw1', totp: 'JBSWY3DPEHPK3PXP', notes: 'n', uris: ['https://example.com'] });
let vault = await bw.decryptVault(await bw.api(s, '/sync'), r.userKey);
assert.equal(vault.length, 1);
assert.deepEqual([vault[0].name, vault[0].username, vault[0].password, vault[0].uris], ['Example', 'ben', 'pw1', ['https://example.com']]);
// add a custom field the extension doesn't show, to make sure edits keep it
const raw = vault[0].raw;
await bw.api(s, `/ciphers/${raw.id}`, 'PUT', { ...raw, encryptedFor: me, attachments: undefined, fields: [{ type: 0, name: await bw.encrypt('pin', vault[0].key), value: await bw.encrypt('1234', vault[0].key) }] });
vault = await bw.decryptVault(await bw.api(s, '/sync'), r.userKey);
await bw.saveCipher(s, r.userKey, vault[0], { ...vault[0], password: 'pw2', uris: ['https://example.com', 'https://login.example.org'] });
const sync = await bw.api(s, '/sync');
vault = await bw.decryptVault(sync, r.userKey);
assert.equal(vault[0].password, 'pw2');
assert.deepEqual(vault[0].uris, ['https://example.com', 'https://login.example.org']);
const c = sync.ciphers[0];
assert.deepEqual(vault[0].fields, [{ type: 0, name: 'pin', value: '1234' }]);
assert.equal(c.fields.length, 1, 'custom field kept');
assert.equal(new TextDecoder().decode(await bw.decrypt(c.passwordHistory[0].password, vault[0].key)), 'pw1');
assert.equal(new TextDecoder().decode(await bw.decrypt(c.login.uris[1].uriChecksum, vault[0].key)),
  bw.b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('https://login.example.org'))));
console.log('create + edit ok (custom field kept, password history, uri checksum)');

// Passkey saved into the login survives the round trip through the server and still signs
await bw.saveCipher(s, r.userKey, vault[0], { ...vault[0], passkey: created.passkey });
const synced = (await bw.decryptVault(await bw.api(s, '/sync'), r.userKey))[0];
assert.equal(synced.passkeys.length, 1);
assert.equal(synced.passkeys[0].keyValue, created.passkey.keyValue);
assert.equal(synced.password, 'pw2');
await verifyGet(synced.passkeys[0], pkReg.publicKey);
console.log('passkey stored in vault ok');

// Incremental decrypt: unchanged items come back as the same object, changed ones are decrypted fresh
const prev = new Map(vault.map((i) => [i.id, i]));
assert.equal((await bw.decryptVault(sync, r.userKey, prev))[0], vault[0]);
const stale = new Map([[vault[0].id, { ...vault[0], rev: 'old', password: 'stale' }]]);
assert.equal((await bw.decryptVault(sync, r.userKey, stale))[0].password, 'pw2');
assert.equal(vault[0].d, undefined, 'derived domains are not trusted for matching');
assert.equal(vault[0].m, undefined, 'no match types set');
console.log('incremental decrypt ok');

// Item with its own cipher key
const ck = crypto.getRandomValues(new Uint8Array(64));
await bw.api(s, '/ciphers', 'POST', { type: 1, encryptedFor: me, key: await bw.encrypt(ck, r.userKey), name: await bw.encrypt('Keyed', ck), login: { username: await bw.encrypt('u', ck) } });
vault = await bw.decryptVault(await bw.api(s, '/sync'), r.userKey);
let keyed = vault.find((i) => i.name === 'Keyed');
await bw.saveCipher(s, r.userKey, keyed, { ...keyed, password: 'kp' });
keyed = (await bw.decryptVault(await bw.api(s, '/sync'), r.userKey)).find((i) => i.name === 'Keyed');
assert.equal(keyed.password, 'kp');
console.log('per-item cipher key ok');

// Organization item
const orgKey = crypto.getRandomValues(new Uint8Array(64));
const wrapped = '4.' + bw.b64(await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, reg.publicKey, orgKey));
const org = await bw.api(s, '/organizations', 'POST', { name: 'Org', billingEmail: email, key: wrapped, collectionName: await bw.encrypt('Default', orgKey), planType: 0 });
const cols = await bw.api(s, `/organizations/${org.id}/collections`);
await bw.api(s, '/ciphers/create', 'POST', {
  cipher: { type: 1, encryptedFor: me, organizationId: org.id, name: await bw.encrypt('Shared', orgKey), login: { password: await bw.encrypt('orgpw', orgKey) } },
  collectionIds: [cols.data[0].id],
});
vault = await bw.decryptVault(await bw.api(s, '/sync'), r.userKey);
let shared = vault.find((i) => i.name === 'Shared');
assert.equal(shared.password, 'orgpw');
await bw.saveCipher(s, r.userKey, shared, { ...shared, profile: (await bw.api(s, '/sync')).profile, password: 'orgpw2' });
shared = (await bw.decryptVault(await bw.api(s, '/sync'), r.userKey)).find((i) => i.name === 'Shared');
assert.equal(shared.password, 'orgpw2');
console.log('organization item read + edit ok');
await (await import('./test-pending-saves.mjs')).integrationPendingReview(s, r, org.id, cols.data[0].id, orgKey);

// Delete moves to the trash
await bw.deleteCipher(s, shared.id);
const trashed = (await bw.api(s, '/sync')).ciphers.find((c) => c.id === shared.id);
assert.ok(trashed?.deletedDate, 'in the trash');
assert.ok(!(await bw.decryptVault(await bw.api(s, '/sync'), r.userKey)).some((i) => i.id === shared.id));
console.log('delete to trash ok');

// Token refresh
let refreshed;
s.onTokens = (t) => (refreshed = t);
await bw.api(s, '/sync', 'GET', undefined, undefined, { refreshBefore: true });
assert.ok(refreshed?.access && refreshed.expires > Date.now());
console.log('token refresh ok');

// Argon2id account
const email2 = `argon-${run}@example.com`;
const reg2 = await register(email2, { kdf: 1, kdfIterations: 3, kdfMemory: 64, kdfParallelism: 4 });
const argonLogin = await bw.login(SERVER, email2, PASSWORD, deviceId);
assert.deepEqual(argonLogin.userKey, reg2.userKey);
console.log('argon2id login ok');
if (process.argv.includes('--browser')) {
  // Official clients also store Steam authenticator URIs. A client that cannot
  // generate these codes must still allow edits to the rest of the login.
  await bw.saveCipher(s, r.userKey, synced, { ...synced, totp: 'steam://JBSWY3DPEHPK3PXP' });
  const { browserChecks } = await import('./test-browser.mjs');
  await browserChecks({ server: SERVER, email, secondEmail: email2, masterPassword: PASSWORD,
    requireReprompt: item => bw.api(s, `/ciphers/${item.id}`, 'PUT', { ...item.raw, reprompt: 1, encryptedFor: me }),
    readVault: async () => bw.decryptVault(await bw.api(s, '/sync'), r.userKey) });
  await import('./test-locales-browser.mjs');
  await import('./test-vault-browser.mjs');
  await import('./test-generator-browser.mjs');
  await import('./test-forms-browser.mjs');
}
await vaultTransferIntegrationChecks({ server: SERVER, tokens: argonLogin.tokens }, argonLogin.userKey);
