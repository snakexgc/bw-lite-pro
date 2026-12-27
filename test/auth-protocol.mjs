import assert from 'node:assert/strict';
import { login, passwordGrant, prelogin, refresh } from '../platform/bitwarden.js';
import { serverFeature, warmServerConfig } from '../platform/server-features.js';
import { vaultApiSession } from '../auth/account-state.js';
import { PASSWORD } from './environment.mjs';
import { accessFixture, routedResponse } from './auth-fixtures.mjs';

// All traffic is intercepted before constructing the first credential-bearing request.
// Store synthetic requests in memory only. Assertions on sensitive fields compare booleans.
const originalFetch = globalThis.fetch;
const email = 'Case+test@Example.test', id = '00000000-0000-4000-8000-000000000002';
const access = accessFixture(email);
const server = 'https://auth-protocol.example.test:8443/子路径';
const api = new URL(server).href + '/api', identity = new URL(server).href + '/identity';
const kdfSettings = { kdfType: 0, iterations: 5000 }, kdf = { kdf: 0, kdfIterations: 5000 };
const flag = 'pm-27060-password-prelogin-from-sdk';
const calls = [];
let answer;
const response = (body, status = 200, type = 'application/json') =>
  new Response([204, 205].includes(status) ? null : body, { status, headers: { 'Content-Type': type } });
const challenge = async (...args) => {
  try { await login(...args); } catch (error) { return error; }
  assert.fail('expected a challenge');
};
try {
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    calls.push(request);
    return routedResponse(request, await answer(request.url, init));
  };
  answer = url => url.endsWith('/config')
    ? Response.json({ FeatureStates: { [flag]: true } }, { status: 201 })
    : url.endsWith('/prelogin/password') ? Response.json({ kdfSettings, salt: '  Mixed Case  ' })
    : Response.json({ TwoFactorProviders2: { 1: { Email: 'c***@example.test' } } }, { status: 400 });
  const emailChallenge = await challenge(server, email, PASSWORD, id);
  assert.deepEqual(emailChallenge.methods, ['email']);
  assert.deepEqual(calls.map(r => [r.method, r.url]), [['GET', api + '/config'],
    ['POST', identity + '/accounts/prelogin/password'], ['POST', identity + '/connect/token']]);
  assert.equal(calls[0].headers.get('Device-Identifier'), id);
  assert.equal(calls[1].headers.get('Content-Type'), 'application/json');
  assert.equal(calls[1].headers.has('Accept'), false);
  assert.equal(await calls[1].text(), JSON.stringify({ email: email.toLowerCase() }));
  assert.equal(emailChallenge.kdf.unlockSalt, 'mixed case');
  const raw = await calls[2].text();
  assert.ok(raw.includes('username=Case%2Btest%40Example.test') && raw.startsWith('scope=api%20offline_access&'));
  assert.ok(!calls[2].headers.has('Auth-Email') && !calls[2].headers.has('Device-Identifier'));
  assert.ok(calls.every(r => !r.headers.has('Authorization')));
  const hash = new URLSearchParams(raw).get('password');
  assert.ok(typeof hash === 'string' && /^[A-Za-z0-9+/]{43}=$/.test(hash));
  answer = url => url.endsWith('/prelogin/password') ? Response.json({ kdfSettings, salt: '  Mixed Case  ' })
    : Response.json({ ErrorModel: { Message: 'new device verification required' } }, { status: 400 });
  let deviceChallenge = await challenge(server, email, PASSWORD, id, null, 'synthetic');
  assert.deepEqual(deviceChallenge.methods, ['device']);
  const deadline = deviceChallenge.deadline;
  deviceChallenge = await deviceChallenge.continueLogin(PASSWORD, { kind: 'device', value: '000123' }, 'synthetic').catch(e => e);
  assert.deepEqual(deviceChallenge.methods, ['device']);
  assert.equal(deviceChallenge.deadline, deadline);
  const deviceForm = new URLSearchParams(await calls.at(-1).text());
  assert.ok(deviceForm.get('newDeviceOtp') === '000123' && deviceForm.get('twoFactorProvider') === '5' &&
    deviceForm.get('twoFactorRemember') === '0');
  const variants = [
    [emailChallenge.sendEmail, '/two-factor/send-email-login', ['authRequestAccessCode', 'authRequestId',
      'deviceIdentifier', 'email', 'masterPasswordHash', 'ssoEmail2FaSessionToken']],
    [deviceChallenge.resendDevice, '/accounts/resend-new-device-otp', ['email', 'masterPasswordHash']],
  ];
  const statuses = [200, 201, 202, 203, 204, 205, 206, 301, 302, 303, 307, 308, 400, 401, 403,
    404, 409, 412, 413, 415, 422, 429, 500, 502, 503, 504];
  for (const [submit, path, fields] of variants) {
    for (const status of statuses) {
      const before = calls.length;
      answer = () => response('invalid JSON', status);
      if ([200, 201, 204].includes(status)) await submit();
      else await assert.rejects(submit(), { messageId: 'sendEmailCodeFailed' });
      assert.equal(calls.length, before + 1);
      const request = calls.at(-1);
      assert.equal(request.url, api + path);
      assert.equal(request.method, 'POST');
      assert.equal(request.credentials, 'include');
      assert.equal(request.cache, 'no-store');
      assert.equal(request.headers.get('Device-Identifier'), id);
      assert.equal(request.headers.get('Content-Type'), 'application/json; charset=utf-8');
      assert.ok(!request.headers.has('Accept') && !request.headers.has('Authorization'));
      const body = await request.json();
      assert.deepEqual(Object.keys(body).sort(), fields);
      assert.ok(body.email === email && body.masterPasswordHash === hash);
      if (submit === emailChallenge.sendEmail) {
        assert.ok(body.deviceIdentifier === id && body.authRequestAccessCode === '' &&
          body.authRequestId === '' && body.ssoEmail2FaSessionToken === '');
      }
    }
    answer = () => { throw new TypeError('offline'); };
    const before = calls.length;
    await assert.rejects(submit(), TypeError);
    assert.equal(calls.length, before + 1);
  }
  const validToken = JSON.stringify({ access_token: access, token_type: 'Bearer', Kdf: 0, KdfIterations: 5000 });
  for (const type of ['text/plain', 'application/problem+json', 'application/vnd.vendor+json', 'application/json']) {
    answer = () => response(validToken, 200, type);
    assert.ok((await refresh(server, 'example', access)).access);
    await assert.rejects(passwordGrant(server, email, PASSWORD, id, null, null, kdf), {
      messageId: ['application/json', 'application/problem+json'].includes(type) ? 'loginIncomplete' : 'invalidIdentityToken',
    });
  }
  for (const status of statuses.filter(value => value !== 200)) {
    answer = () => response(validToken, status);
    await assert.rejects(refresh(server, 'example', access), [204, 205].includes(status) ? SyntaxError : { messageId: 'refreshFailed' });
  }
  answer = () => response('', 200, 'text/plain');
  await assert.rejects(refresh(server, 'example', access), SyntaxError);
  answer = () => Response.json({ ACCESS_TOKEN: access, TOKEN_TYPE: 'Bearer', REFRESH_TOKEN: 'test', EXPIRES_IN: 3600 });
  const alternate = await refresh(server, 'example', access);
  assert.ok(alternate.access && alternate.refresh === 'test' && alternate.expires > Date.now());
  answer = () => response('{"error":"invalid_grant"}', 400, 'application/problem+json');
  await assert.rejects(refresh(server, 'example', access), { messageId: 'sessionExpired' });
  answer = () => response('{"error":"invalid_grant"}', 400, 'text/plain');
  await assert.rejects(refresh(server, 'example', access), { messageId: 'refreshFailed' });

  for (const malformed of [kdf, { KDFSETTINGS: kdfSettings }, { kdfSettings, KdfSettings: kdfSettings },
    { kdfSettings: { ...kdfSettings, Iterations: 5000 } }, { kdfSettings, kdfMemory: '16' },
    { kdfSettings: { kdfType: 0, iterations: 2147483648 } }]) {
    answer = () => Response.json(malformed);
    await assert.rejects(prelogin(server, email, id), { messageId: 'preloginFailed' });
  }
  answer = () => response(JSON.stringify({ kdfSettings }), 202, 'application/vnd.example+json');
  assert.equal((await prelogin(server, email, id)).kdfIterations, 5000);
  const tsServer = server + '/ts';
  answer = url => url.endsWith('/config') ? response('', 204)
    : response(JSON.stringify({ kdfSettings }), 200, 'application/problem+json');
  await assert.rejects(prelogin(tsServer, email, id), { messageId: 'preloginFailed' });
  answer = () => Response.json({ kdfSettings, salt: 'unused' }, { status: 201 });
  assert.equal((await prelogin(tsServer, email, id)).unlockSalt, undefined);
  answer = () => Response.json({ ...kdf, kdfSettings: { kdfType: 0 } });
  await assert.rejects(prelogin(tsServer, email, id), { messageId: 'invalidPreloginKdf' });
  const client = { server, tokens: { access } }, key = new Uint8Array(64);
  const before = calls.length;
  answer = () => Response.json({ FeatureStates: { 'ssh-ecdsa': true } });
  assert.deepEqual(await Promise.all([serverFeature(client, key, 'ssh-ecdsa'),
    serverFeature(client, key, 'pm-34203-temporary-item-sharing')]), [true, false]);
  assert.equal(calls.length, before + 1);

  const data = { accounts: ['a', 'b'].map(id => ({ id, server, protectedKey: 'wrapped-' + id, tokens: { access: accessFixture(email, id) } })) };
  const local = {
    get: async names => Object.fromEntries([names].flat().map(name => [name, structuredClone(data[name])])),
    set: async fields => Object.assign(data, structuredClone(fields)),
  };
  const session = (i = 0) => vaultApiSession(data.accounts[i], local);
  const enabled = i => serverFeature(session(i), new Uint8Array(64), 'ssh-ecdsa');
  const initial = calls.length;
  await Promise.all([warmServerConfig(session(), undefined, () => true), enabled(0), enabled(0)]);
  assert.equal(await enabled(0), true);
  assert.equal(calls.length, initial + 1, 'sync and new popup contexts share the same user config');
  assert.deepEqual(Object.keys(data['a:serverConfig']).sort(), ['expires', 'features', 'protectedKey', 'server']);
  answer = () => Response.json({ featureStates: {} });
  assert.equal(await enabled(1), false);
  assert.equal(calls.length, initial + 1, 'rendering a second account cannot fetch its config');
  data.activeAccountId = 'b';
  assert.equal(await enabled(1), false);
  assert.equal(calls.length, initial + 2, 'a second account on the same server fetches its own config');
  assert.equal(await enabled(0), true, 'a valid cached flag stays scoped to its inactive account');
  assert.equal(calls.length, initial + 2);
  data.activeAccountId = 'a';
  data.accounts[0].protectedKey = 'replacement';
  assert.equal(await enabled(0), false);
  assert.equal(calls.length, initial + 3, 'a new wrapper invalidates the previous config');
  data['a:serverConfig'].expires = 0;
  data['a:serverConfig'].features['ssh-ecdsa'] = true;
  answer = () => { throw new TypeError('offline'); };
  assert.equal(await enabled(0), true, 'failed refresh falls back to the previous user config');
  assert.equal(data['a:serverConfig'].expires, 0, 'failed fetches do not refresh expired flags');
  let release;
  answer = () => new Promise(resolve => { release = resolve; });
  const slowClient = session(), slowKey = new Uint8Array(64);
  assert.equal(await serverFeature(slowClient, slowKey, 'ssh-ecdsa'), true, 'slow lookup returns the old account config');
  assert.equal(typeof release, 'function');
  release(Response.json({ featureStates: { 'ssh-ecdsa': true } }));
  assert.equal(await serverFeature(slowClient, slowKey, 'ssh-ecdsa'), true, 'in-flight lookup can still populate the cache');
  assert.equal(calls.length, initial + 5);
  data['a:serverConfig'].expires = 0;
  answer = () => {
    data.accounts.shift();
    delete data['a:serverConfig'];
    return Response.json({ featureStates: { 'ssh-ecdsa': true } });
  };
  assert.equal(await enabled(0), false);
  assert.equal(Object.hasOwn(data, 'a:serverConfig'), false, 'a late response cannot restore a removed account');

  const fallbackHost = server + '/fallback';
  answer = url => url.endsWith('/config') ? Response.json({ FeatureStates: { 'ssh-ecdsa': true } }) : Response.json({ kdfSettings });
  await prelogin(fallbackHost, email, id, local);
  const firstConfig = calls.length;
  await prelogin(fallbackHost, email, 'replacement-device', local);
  assert.equal(calls.length, firstConfig + 1, 'one global config per API URL across device identifiers');
  data.accounts.push({ id: 'c', server: fallbackHost, protectedKey: 'wrapped-c', tokens: { access: accessFixture(email, 'c') } });
  data.activeAccountId = 'c';
  answer = () => { throw new TypeError('offline'); };
  assert.equal(await enabled(1), true, 'first account config can fall back to the global config for this API URL');
  assert.equal(Object.hasOwn(data, 'c:serverConfig'), false, 'global fallback does not become a fresh user config');
  data.accounts[1].server = fallbackHost + '/other';
  assert.equal(await enabled(1), false, 'global fallback cannot cross API URLs');

  // A change of strategy invalidates the cached continuation in either direction.
  answer = () => Response.json({ TwoFactorProviders2: { 0: {} } }, { status: 400 });
  const followup = await deviceChallenge.continueLogin(PASSWORD, { kind: 'device', value: '000123' }, 'synthetic').catch(e => e);
  assert.equal(followup.messageId, 'loginChallengeExpired');
  assert.equal(followup.clearRememberedToken, true);
  assert.equal(followup.continueLogin, undefined);
  const count = calls.length;
  const expired = { messageId: 'loginChallengeExpired' };
  const otp = { kind: 'email', value: '000321' };
  await assert.rejects(deviceChallenge.continueLogin(PASSWORD, otp), expired);
  assert.throws(deviceChallenge.resendDevice, expired);
  assert.equal(calls.length, count);
  answer = () => Response.json({ ErrorModel: { Message: 'new device verification required' } }, { status: 400 });
  await assert.rejects(emailChallenge.continueLogin(PASSWORD, otp), expired);
  assert.throws(emailChallenge.sendEmail, expired);
  assert.equal(calls.length, count + 1);
  for (const cloud of ['https://vault.bitwarden.com', 'https://vault.bitwarden.eu', 'https://vault.bitwarden-gov.com', tsServer]) {
    answer = () => Response.json(kdf);
    await assert.rejects(prelogin(cloud, email, id), { messageId: 'preloginFailed' });
    answer = () => Response.json({ kdfSettings: { ...kdfSettings, memory: 16, parallelism: 4 } });
    assert.deepEqual(await prelogin(cloud, email, id), kdf);
    const grant = () => passwordGrant(cloud, email, PASSWORD, id, null, null, kdf);
    for (const json of [{ twoFactorProviders2: { 1: {} } }, { TwoFactorProviders: [1] },
      { ErrorModel: { Message: 'New device verification required.' } }, { ssoOrganizationIdentifier: 'fixture' }]) {
      answer = () => Response.json(json, { status: 400 });
      await assert.rejects(grant(), e => e.methods == null && e.messageId !== 'ssoLoginRequired');
    }
    for (const data of [{ Kdf: null }, { Kdf: '0' }, { Kdf: 0, KdfIterations: null }, { Kdf: 1, KdfIterations: 2, KdfMemory: 16 }, { Kdf: 0, KdfIterations: 5000, Key: 'fixture', UserDecryptionOptions: {
      MasterPasswordUnlock: { Kdf: { kdfType: 0 }, Salt: email, MasterKeyEncryptedUserKey: 'fixture' },
    } }]) {
      answer = () => Response.json({ ...JSON.parse(validToken), ...data });
      await assert.rejects(grant(), { messageId: 'invalidIdentityToken' });
    }
  }
  const realNow = Date.now;
  try {
    const start = realNow();
    let now = start, configs = 0;
    Date.now = () => now;
    const accountClient = { server, tokens: { access } }, accountKey = new Uint8Array(64);
    answer = url => {
      if (!url.endsWith('/config')) return Response.json({ kdfSettings });
      configs++;
      return Response.json({ FeatureStates: { 'ssh-ecdsa': true } });
    };
    for (const [elapsed, expected] of [[0, 2], [3600000, 2], [3600001, 4]]) {
      now = start + elapsed;
      accountClient.tokens.access = accessFixture(email);
      await prelogin(server + '/ttl', email, 'ttl');
      assert.equal(await serverFeature(accountClient, accountKey, 'ssh-ecdsa'), true);
      assert.equal(configs, expected, 'renew only after the full interval');
    }
    const base = calls.length;
    await Promise.all([prelogin(server + '/ttl', email, 'ttl'), prelogin(server + '/ttl', email.toLowerCase(), 'ttl'),
      prelogin(server + '/other', email, 'ttl')]);
    assert.equal(calls.slice(base).filter(r => r.url.endsWith('/prelogin/password')).length, 2,
      'coalesce within a server only');
  } finally { Date.now = realNow; }
  answer = () => Response.json({ ErrorModel: { Message: 'new device verification required' } }, { status: 400 });
  const trusted = await passwordGrant(server, email, PASSWORD, id, null, 'prior', kdf).catch(e => e);
  const previous = calls.length;
  await assert.rejects(trusted.continueLogin(PASSWORD, { kind: 'device', value: '000123' }, 'replacement'), expired);
  assert.equal(calls.length, previous, 'a device challenge cannot switch remembered tokens');
} finally {
  globalThis.fetch = originalFetch;
}
