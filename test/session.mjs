import { accessFixture } from './auth-fixtures.mjs';
import assert from 'node:assert/strict';
import * as bw from '../platform/bitwarden.js';
import { PASSWORD } from './environment.mjs';
import { oldFetch } from './transport.mjs';
import { mutateAccounts, vaultApiSession } from '../auth/account-state.js';
import { passwordPolicyFromSync, requiresPasswordChange } from '../auth/master-password-policy.js';

{
  const email = 'synthetic.member@example.test', password = 'synthetic';
  const policy = options => ({ masterPasswordPolicy: { enforceOnLogin: true, ...options } });
  assert.equal(await requiresPasswordChange(password, email, policy({ minComplexity: 1 })), true);
  assert.equal(await requiresPasswordChange('Synthet1c.member!', email, policy({ requireLower: true, requireUpper: true,
    requireNumbers: true, requireSpecial: true, minLength: 16 })), false);
  for (const options of [{ minLength: 12 }, { requireUpper: true }, { requireNumbers: true }, { requireSpecial: true }]) {
    assert.equal(await requiresPasswordChange(password, email, policy(options)), true);
  }
  assert.equal(await requiresPasswordChange('SYNTHETIC', email, policy({ requireLower: true })), true);
  assert.equal(await requiresPasswordChange('synthetic?', email, policy({ requireSpecial: true })), true);
  assert.equal(await requiresPasswordChange(password, email, policy({ enforceOnLogin: false, minLength: 40 })), false);
  const org = { type: 0, status: 2, enabled: true, usePolicies: true };
  assert.deepEqual(passwordPolicyFromSync({ profile: { organizations: [{ ...org, id: 'owner' }, { ...org, id: 'member', type: 2 },
    { ...org, id: 'provider', isProviderUser: true }] }, policiesNew: [
    { type: 1, enabled: true, organizationId: 'owner', data: { enforceOnLogin: true, minLength: 14 } },
    { type: 1, enabled: true, organizationId: 'member', data: { minLength: 19, requireNumbers: true } },
    { type: 1, enabled: true, organizationId: 'provider', data: { minLength: 200 } },
    { type: 1, enabled: true, organizationId: 'unknown', data: { requireUpper: true } },
  ] }), { enforceOnLogin: true, minLength: 19, requireNumbers: true });
  try {
    globalThis.fetch = async () => Response.json({ access_token: 'fixture', token_type: 'Bearer', ...policy({ minLength: 15 }) });
    await assert.rejects(bw.passwordGrant('https://fixture.invalid', email, password, 'device', undefined, undefined,
      { kdf: 0, kdfIterations: 5000 }), { messageId: 'passwordResetRequired' });
  } finally { globalThis.fetch = oldFetch; }
}

{
  const paths = [];
  let preloginStatus = 404, iterations = 5000;
  globalThis.fetch = async url => {
    const { pathname } = new URL(url);
    paths.push(pathname);
    if (pathname.endsWith('/config')) return Response.json({});
    return Response.json({ kdfSettings: { kdfType: 0, iterations } }, { status: preloginStatus });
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
    assert.deepEqual(paths, ['/identity/accounts/prelogin/password'], 'a KDF downgrade sends no password grant');
  } finally { globalThis.fetch = oldFetch; }
}

// Run the broader matrix after the cold-start checks above. Both use the same
// cloud API origin, which now shares one anonymous configuration across emails.
await import('./auth-protocol.mjs');

{
  const fresh = accessFixture('fresh@example.test'), renewed = accessFixture('renewed@example.test');
  const account = { id: 'concurrent-refresh', server: 'https://vault.example', protectedKey: 'current',
    tokens: { access: 'a.' + btoa(JSON.stringify({ sub: 'fixture-account', client_id: 'browser', exp: 0 })) + '.b', refresh: 'refresh-old', expires: 0 } };
  let accounts = [account], grants = 0, rejectReads = false;
  const calls = [];
  const local = {
    get: async () => ({ accounts: structuredClone(accounts), deviceId: 'test-device' }),
    set: async changed => { accounts = structuredClone(changed.accounts); },
  };
  const session = () => vaultApiSession(account, local, update => mutateAccounts(local, update));
  globalThis.fetch = async (url, options) => {
    if (url.endsWith('/connect/token')) {
      grants++;
      assert.equal(new URLSearchParams(options.body).get('refresh_token'), grants === 1 ? 'refresh-old' : 'refresh-new');
      return Response.json({ access_token: grants === 1 ? fresh : renewed, token_type: 'Bearer', refresh_token: 'refresh-new', expires_in: 3600 });
    }
    calls.push([options.method, options.headers.Authorization]);
    const accepted = options.headers.Authorization === 'Bearer ' + renewed ||
      (!rejectReads && options.headers.Authorization === 'Bearer ' + fresh);
    return Response.json({}, { status: accepted ? 200 : 401 });
  };
  try {
    await Promise.all([bw.api(session(), '/sync'), bw.api(session(), '/sync')]);
    assert.equal(grants, 1, 'concurrent reads share one near-expiry token refresh');
    assert.equal(accounts[0].tokens.refresh, 'refresh-new');
    assert.equal(calls.filter(([, auth]) => auth === 'Bearer ' + fresh).length, 2);
    rejectReads = true;
    await assert.rejects(bw.api(session(), '/sync'), { messageId: 'apiFailed' });
    assert.deepEqual(calls.slice(-2), [['GET', 'Bearer ' + fresh], ['GET', 'Bearer ' + fresh]],
      'an unauthorized read is retried with the normal expiration check');
    assert.equal(grants, 1);
    await assert.rejects(bw.api(session(), '/sends/file', 'POST', new FormData(), undefined, { sdk: true, expectJson: false }), { messageId: 'apiFailed' });
    assert.deepEqual(calls.slice(-1), [['POST', 'Bearer ' + fresh]]);
    await assert.rejects(bw.api(session(), '/ciphers', 'POST', { type: 1 }, undefined, { sdk: true }), { messageId: 'apiFailed' });
    assert.deepEqual(calls.slice(-2), [['POST', 'Bearer ' + fresh], ['POST', 'Bearer ' + fresh]]);
    assert.equal(grants, 1, 'the browser SDK returns 401 for client-managed tokens without replaying the write');
  } finally { globalThis.fetch = oldFetch; }
}

{
  const server = 'https://verification.example';
  const email = 'login@example.test';
  const deviceId = 'test-device';
  const kdf = { kdf: 0, kdfIterations: 5000 };
  const requests = [];
  let challenge = { TwoFactorProviders2: { '0': null, '1': { Email: 'l***@example.test' }, '7': {} } };
  globalThis.fetch = async (url, options) => {
    requests.push({ url, ...options });
    if (url.endsWith('/config')) return Response.json({ featureStates: { 'pm-27060-password-prelogin-from-sdk': false } });
    if (url.endsWith('/accounts/prelogin/password')) return Response.json({ kdfSettings: { kdfType: 0, iterations: 5000 }, salt: 'ignored with the SDK flag off' });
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
    await assert.rejects(login(), e => !e.methods, 'the identity challenge discriminator is case-sensitive');
    challenge = { TwoFactorProviders: [0, '1', 7] };
    await assert.rejects(login(), e => !e.methods, 'the legacy provider list alone is not a challenge');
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
    const details = { '0': null, '1': { Email: 'l***@example.test' }, '2': { AuthUrl: 'https://api-login.duosecurity.com/oauth/v1/authorize' },
      '3': {}, '6': { AuthUrl: 'https://api-test.duofederal.com/oauth/v1/authorize' },
      '7': { challenge: 'YQ', allowCredentials: [] } };
    challenge = { TwoFactorProviders2: details };
    const multiple = await login().catch(e => e);
    assert.deepEqual(multiple.methods, ['organizationDuo', 'webauthn', 'yubikey', 'duo', '2fa', 'email']);
    assert.equal(multiple.details[1].Email, 'l***@example.test');
    challenge = { SsoOrganizationIdentifier: 'example' };
    await assert.rejects(login(), { messageId: 'ssoLoginRequired' });
  } finally {
    globalThis.fetch = oldFetch;
  }
}

{
  const account = { id: 'subject', server: 'https://auth-revocation.example', protectedKey: 'wrapped',
    tokens: { access: accessFixture('current@example.test'), refresh: 'old', expires: Date.now() + 3600e3 } };
  const other = { ...account, id: 'other' };
  const store = initial => {
    const data = structuredClone(initial);
    return { get: async fields => fields == null ? structuredClone(data) : Object.fromEntries(
      (Array.isArray(fields) ? fields : [fields]).map(k => [k, structuredClone(data[k])])),
      set: async values => Object.assign(data, structuredClone(values)), remove: async keys => keys.forEach(k => delete data[k]),
      getKeys: async () => Object.keys(data), data };
  };
  try {
    for (const status of [401, 403, 'invalid_grant', 'stale', 'sdk']) {
      const local = store({ accounts: [account, other], used: { 'subject:item': 1, 'other:item': 2 }, 'subject:c:item': 'old' });
      const memory = store({ 'subject:key': 'old key', 'other:key': 'other key' });
      const session = vaultApiSession(account, local, mutate => mutateAccounts(local, mutate), undefined, memory);
      let calls = 0;
      globalThis.fetch = async url => {
        calls++;
        if (status === 'stale') local.data.accounts[0].tokens = { ...account.tokens, access: 'replacement' };
        if (status === 'invalid_grant') {
          assert.ok(url.endsWith('/connect/token'));
          return Response.json({ error: 'invalid_grant' }, { status: 400 });
        }
        return Response.json({}, { status: typeof status === 'number' ? status : 403 });
      };
      await assert.rejects(bw.api(session, '/sync', 'GET', undefined, undefined,
        { refreshBefore: status === 'invalid_grant', sdk: status === 'sdk' }));
      assert.equal(calls, status === 401 ? 2 : 1);
      const revoked = status !== 'stale' && status !== 'sdk';
      assert.equal(local.data.accounts.some(row => row.id === 'subject'), !revoked);
      assert.equal('subject:key' in memory.data, !revoked);
      assert.equal('subject:c:item' in local.data, !revoked);
      assert.equal('subject:item' in local.data.used, !revoked);
      assert.ok(local.data.accounts.some(row => row.id === 'other') && memory.data['other:key']);
    }
  } finally { globalThis.fetch = oldFetch; }
}
