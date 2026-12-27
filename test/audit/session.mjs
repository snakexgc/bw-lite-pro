import assert from 'node:assert/strict';
import { api, refresh, accessTokenClaims } from '../../auth/session.js';
import { vaultApiSession } from '../../auth/account-state.js';
import { responseValue } from '../../platform/transport.js';
import { syncVaultAccount } from '../../vault/sync.js';
import { b64 } from '../../platform/bitwarden.js';

const jwt = obj => 'a.' + Buffer.from(JSON.stringify(obj)).toString('base64url') + '.b';
const clock = Date.now, before = globalThis.fetch;
const now = Math.floor(clock() / 1000);
const account = { id: 'a', server: 'https://account.example.test', protectedKey: 'fixture',
  tokens: { access: jwt({ sub: '账户', exp: now + 3600 }), refresh: 'test' }, syncSchema: 1, lastSync: 1 };
const replacement = jwt({ sub: '账户', exp: now + 7200 });
function storage(initial) {
  const data = structuredClone(initial);
  return { data, get: async () => structuredClone(data),
    set: async values => Object.assign(data, structuredClone(values)),
    remove: async keys => { for (const k of [keys].flat()) delete data[k]; } };
}
const local = storage({ accounts: [account], 'a:ids': ['old'] });
const session = storage({ 'a:key': b64(new Uint8Array(64)) });
const calls = [];
let answer;
try {
  globalThis.fetch = async (url, opts) => {
    const request = new Request(url, opts);
    calls.push(new URL(url).pathname);
    return answer(request);
  };
  assert.equal(responseValue({ Name: null, name: 'wrong' }, 'Name'), null);
  assert.equal(responseValue({ FEATURESTATES: 2 }, 'FeatureStates'), 2);
  assert.equal(accessTokenClaims(account.tokens.access).sub, '账户');
  const identifiers = await Promise.all([account, { ...account, id: 'b' }].map(a => vaultApiSession(a, local).getDeviceId()));
  assert.match(local.data.deviceId, /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/);
  assert.deepEqual(identifiers, [local.data.deviceId, local.data.deviceId]);
  for (const [ms, count] of [[0, 1], [499, 1], [500, 1], [501, 2]]) {
    Date.now = () => now * 1000 + ms;
    answer = r => r.url.endsWith('token') ? Response.json({ access_token: replacement, token_type: 'Bearer' }) : Response.json({});
    const tokens = { ...account.tokens, access: jwt({ sub: '账户', exp: now + 300 }) };
    await api({ server: account.server, tokens }, '/sync');
    assert.equal(calls.splice(0).length, count);
  }
  Date.now = clock;
  for (const domain of ['bitwarden.com', 'bitwarden.eu', 'bitwarden-gov.com', 'example.test']) {
    const server = 'https://vault.' + domain;
    for (const [exp, refreshBefore] of [[now + 5, false], [now + 7200, true], [undefined, false]]) {
      const access = jwt({ sub: '账户', exp });
      await assert.rejects(api({ server, tokens: { access } }, '/sync', 'GET', undefined, undefined, { refreshBefore }),
        { messageId: 'sessionExpired' });
      assert.deepEqual(calls, []);
    }
    answer = async request => {
      assert.equal(new URLSearchParams(await request.text()).get('client_id'), 'undefined');
      return Response.json({ access_token: replacement, token_type: 'Bearer' });
    };
    await refresh(server, 'fixture', account.tokens.access);
    assert.deepEqual(calls.splice(0), [domain === 'example.test' ? '/identity/connect/token' : '/connect/token']);
  }
  answer = () => Response.json({ access_token: jwt({ sub: 'different' }), token_type: 'Bearer' });
  await assert.rejects(refresh(account.server, 'fixture', account.tokens.access), { messageId: 'invalidIdentityToken' });
  calls.length = 0;
  const current = vaultApiSession(account, local, null, undefined, session);
  answer = r => {
    if (calls.length === 1) {
      local.data.accounts[0].tokens.access = replacement;
      return Response.json({}, { status: 401 });
    }
    assert.ok(r.headers.get('authorization') === 'Bearer ' + replacement);
    return Response.json(100);
  };
  assert.equal(await api(current, '/accounts/revision-date'), 100);
  assert.deepEqual(calls.splice(0), Array(2).fill('/api/accounts/revision-date'));
  const use = () => syncVaultAccount(local, session, account, { skipTokenRefresh: true });
  for (const reply of [
    () => new Response(null, { status: 204 }), () => new Response('x'),
    () => Response.json({}), () => Response.json({ profile: { id: '账户' } }),
    () => Response.json({ profile: { id: 'wrong' }, ciphers: [] }),
    () => Response.json({ profile: { id: '账户' }, ciphers: [] }),
    () => new Response('{', { headers: { 'Content-Type': 'application/json' } }),
    () => { throw new TypeError('offline'); },
  ]) {
    local.data.accounts[0].securityStampHash = 'previous';
    answer = reply;
    await assert.rejects(use());
    assert.deepEqual(calls.splice(0), ['/api/sync']);
    assert.equal(local.data.accounts[0].lastSync, 1);
    assert.deepEqual(local.data['a:ids'], ['old']);
    assert.ok(session.data['a:key']);
  }
  local.data.accounts[0].securityStampHash = null;
  answer = () => Response.json(new Date(1).toISOString());
  await syncVaultAccount(local, session, account, { force: false });
  assert.deepEqual(calls.splice(0), ['/api/accounts/revision-date']);
  assert.ok(local.data.accounts[0].lastSync > 1);
  const snapshot = { Profile: { Id: '账户' }, Ciphers: [], Sends: [] };
  answer = r => {
    if (r.url.endsWith('/connect/token')) return Response.json({ access_token: replacement, token_type: 'Bearer' });
    if (r.url.endsWith('/config')) return Response.json({ FeatureStates: {} });
    if (r.url.endsWith('revision-date')) return Response.json(Date.now() + 5000);
    return Response.json(snapshot);
  };
  await syncVaultAccount(local, session, account, { force: false });
  assert.deepEqual(calls.splice(0), ['/api/accounts/revision-date','/identity/connect/token','/api/sync','/api/config']);
  await use();
  assert.deepEqual(calls.splice(0), ['/api/sync']);
  await syncVaultAccount(local, session, account);
  assert.deepEqual(calls.splice(0), ['/identity/connect/token','/api/sync']);
  // Stale callers use the current bearer even if the cached one has not expired.
  answer = r => {
    assert.ok(r.headers.get('authorization') === 'Bearer ' + replacement);
    return Response.json(0);
  };
  await api(vaultApiSession(account, local), '/accounts/revision-date');
  assert.deepEqual(calls.splice(0), ['/api/accounts/revision-date']);
  let grants = 0;
  answer = r => {
    if (!r.url.endsWith('token')) return Response.json(snapshot);
    const access = ++grants === 1 ? jwt({ sub: '账户', exp: now + 40 }) : replacement;
    return Response.json({ access_token: access, token_type: 'Bearer' });
  };
  await api({ server: account.server, tokens: account.tokens }, '/sync', 'GET', undefined, undefined, { refreshBefore: true });
  assert.deepEqual(calls.splice(0), ['/identity/connect/token','/identity/connect/token','/api/sync']);
  const other = { ...account, id: 'b', tokens: { access: jwt({ sub: 'other', exp: now + 500 }), refresh: 'second' } };
  const isolated = storage({ accounts: [account, other] });
  const rotate = (a, renew) => vaultApiSession(a, isolated, async fn => {
    isolated.data.accounts = fn(isolated.data.accounts);
  }).refreshTokens(a.tokens, renew);
  let attempts = 0;
  const fail = async () => { attempts++; throw new TypeError('offline'); };
  const failed = await Promise.allSettled([rotate(account, fail), rotate(account, fail)]);
  assert.deepEqual(failed.map(r => r.status), ['rejected', 'rejected']);
  assert.equal(attempts, 1);
  const same = async () => { attempts++; return account.tokens; };
  const rotations = await Promise.all([rotate(account, same), rotate(account, same), rotate(other, async () => other.tokens)]);
  assert.equal(attempts, 2);
  assert.deepEqual(rotations, [account.tokens, account.tokens, other.tokens]);
  // Rotating credentials for this subject while /sync is pending must not repeat the GET.
  answer = () => {
    local.data.accounts[0].tokens.access = account.tokens.access;
    return Response.json(snapshot);
  };
  await use();
  assert.deepEqual(calls.splice(0), ['/api/sync']);
  local.data.accounts[0].lastSync = Date.now() + 10000;
  answer = () => Response.json(Date.now());
  await syncVaultAccount(local, session, account, { force: false });
  assert.deepEqual(calls.splice(0), ['/api/accounts/revision-date']);
  answer = () => Response.json(-1);
  await syncVaultAccount(local, session, account, { force: false });
  assert.deepEqual(local.data.accounts, []);
  assert.deepEqual(calls, ['/api/accounts/revision-date']);
} finally {
  Date.now = clock;
  globalThis.fetch = before;
}
console.log('Token boundaries, account isolation, sync order and malformed responses passed');
