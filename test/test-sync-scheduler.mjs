import { accessFixture } from './auth-fixtures.mjs';
import assert from 'node:assert/strict';
import { b64 } from '../platform/bitwarden.js';
import { syncVaultAccount } from '../vault/sync.js';

function storage(initial) {
  const values = structuredClone(initial);
  return {
    get: async keys => structuredClone(Object.fromEntries((typeof keys === 'string' ? [keys] : keys ?? Object.keys(values))
      .filter(key => key in values).map(key => [key, values[key]]))),
    set: async patch => Object.assign(values, structuredClone(patch)),
    remove: async keys => { for (const key of typeof keys === 'string' ? [keys] : keys) delete values[key]; },
  };
}

const account = { id: 'test', server: 'https://vault.example.test', protectedKey: 'fixture-wrapper',
  tokens: { access: accessFixture('test@example.test', 'userid'), refresh: 'fixture', expires: Date.now() + 86400000 }, lastSync: Date.now(), syncSchema: 1 };
const local = storage({ accounts: [account], 'test:ids': [] });
const session = storage({});
const key = crypto.getRandomValues(new Uint8Array(64));
const sync = { profile: { id: 'userid', organizations: [] }, ciphers: [], sends: [], domains: {} };
const requests = [];
const originalFetch = globalThis.fetch;
let revision = Date.now() + 10000;
globalThis.fetch = async (input, options) => {
  const path = new URL(input).pathname;
  requests.push(path);
  if (path === '/identity/connect/token') return Response.json({ access_token: account.tokens.access, token_type: 'Bearer' });
  if (path === '/api/config' && !options.headers.Authorization) assert.ok(options.headers['Device-Identifier']);
  else assert.equal(options.headers.Authorization, 'Bearer ' + account.tokens.access);
  if (path === '/api/accounts/revision-date') return Response.json(revision);
  if (path === '/api/config') return Response.json({ featureStates: {} });
  assert.equal(path, '/api/sync');
  return Response.json(sync);
};
const tick = () => syncVaultAccount(local, session, account, { scheduled: true, force: false });
const setAccount = async patch => {
  const current = (await local.get('accounts')).accounts[0];
  await local.set({ accounts: [{ ...current, ...patch }] });
};
try {
  await tick();
  assert.deepEqual(requests, [], 'the five-minute tick does not fetch a recently synced account');
  await setAccount({ lastSync: Date.now() - 6 * 3600000 });
  await tick();
  assert.deepEqual(requests.splice(0), ['/api/accounts/revision-date', '/identity/connect/token', '/api/sync', '/api/config']);
  assert.deepEqual((await session.get('test:syncResponse'))['test:syncResponse'].ciphers, []);
  assert.deepEqual(await session.get(['test:key', 'test:summary8']), {}, 'a locked sync publishes no unlock key or plaintext summary');
  assert.deepEqual(await local.get(['test:index8', 'test:syncResponse']), {}, 'a staged response does not replace the disk cache');
  await tick();
  assert.deepEqual(requests, [], 'a locked response is not downloaded on every tick');
  await session.set({ 'test:key': b64(key) });
  assert.deepEqual((await tick()).items, []);
  assert.deepEqual(requests.splice(0), ['/api/config'], 'unlock uses authenticated config without repeating the sync');
  assert.deepEqual(await session.get(['test:syncResponse','test:syncPending']), {});
  assert.ok((await local.get('test:index8'))['test:index8']);
  await setAccount({ lastSync: Date.now() - 6 * 3600000 });
  revision = 1;
  await tick();
  assert.deepEqual(requests.splice(0), ['/api/accounts/revision-date']);
  await setAccount({ syncSchema: undefined });
  await tick();
  assert.deepEqual(requests.splice(0), [], 'schema migration never triggers a separate server sync');
  await syncVaultAccount(local, session, account);
  assert.deepEqual(requests.splice(0), ['/identity/connect/token', '/api/sync'], 'manual sync bypasses the interval and revision probe');
  // The foreground call queues behind a background sync in a separate context.
  await setAccount({ lastSync: 1 });
  revision = Date.now() + 10000;
  const delivered = Promise.withResolvers(), resume = Promise.withResolvers();
  const route = globalThis.fetch;
  globalThis.fetch = async (...args) => {
    const reply = await route(...args);
    if (args[0].endsWith('/api/sync')) { delivered.resolve(); await resume.promise; }
    return reply;
  };
  const pending = tick();
  await delivered.promise;
  const manual = syncVaultAccount(local, session, account, { key });
  resume.resolve();
  await pending;
  assert.deepEqual((await manual).items, []);
  assert.deepEqual(requests.splice(0), ['/api/accounts/revision-date', '/identity/connect/token', '/api/sync']);
  for (const first of ['background', 'popup']) {
    await setAccount({ lastSync: 1 });
    const waiting = Promise.withResolvers(), unblock = Promise.withResolvers();
    const marker = crypto.randomUUID();
    globalThis.fetch = async (...args) => {
      const reply = await route(...args);
      if (!args[0].endsWith('/api/sync')) return reply;
      waiting.resolve();
      await unblock.promise;
      throw new TypeError(marker);
    };
    const foreground = () => syncVaultAccount(local, session, account, { key });
    const leader = first === 'background' ? tick() : foreground();
    await waiting.promise;
    const follower = first === 'background' ? foreground() : tick();
    const results = Promise.allSettled([leader, follower]);
    await new Promise(resolve => setImmediate(resolve));
    unblock.resolve();
    const [a, b] = await results;
    assert.equal(a.status, 'rejected');
    assert.equal(b.reason?.messageId, 'syncFailed');
    assert.ok(!JSON.stringify(b.reason).includes(marker));
    const record = (await session.get('test:syncFailure'))['test:syncFailure'];
    assert.deepEqual(Object.keys(record).sort(), ['generation', 'id', 'scheduled']);
    assert.equal(record.scheduled, first === 'background');
    assert.deepEqual(requests.splice(0).sort(), ['/api/accounts/revision-date', '/api/sync', '/identity/connect/token']);
    globalThis.fetch = route;
    await foreground();
    assert.deepEqual(requests.splice(0), ['/identity/connect/token', '/api/sync'], 'a later manual attempt is independent');
  }
  await setAccount({ lastSync: 1 });
  globalThis.fetch = async (...args) => {
    const reply = await route(...args);
    if (args[0].endsWith('/revision-date')) throw Error('probe failed');
    return reply;
  };
  await Promise.all([tick(), syncVaultAccount(local, session, account, { key })]);
  assert.deepEqual(requests.splice(0), ['/api/accounts/revision-date', '/identity/connect/token', '/api/sync']);
  globalThis.fetch = route;
  await session.remove('test:key');
  const write = session.set;
  session.set = async values => {
    if ('test:syncResponse' in values) throw Error('QUOTA');
    return write(values);
  };
  await syncVaultAccount(local, session, account);
  assert.deepEqual(requests.splice(0), ['/identity/connect/token', '/api/sync']);
  const sealed = (await local.get('test:syncSpill'))['test:syncSpill'];
  assert.match(sealed, /^2\./);
  assert.ok(!sealed.includes('userid'));
  const marker = (await session.get('test:syncPending'))['test:syncPending'];
  await session.set({ 'test:syncPending': { ...marker, started: Date.now() - 7 * 3600000 } });
  revision = 1;
  await tick();
  assert.deepEqual(requests.splice(0), ['/api/accounts/revision-date']);
  await session.set({ 'test:key': b64(key) });
  assert.deepEqual((await tick()).items, []);
  assert.deepEqual(requests.splice(0), [], 'quota fallback never downloads the response twice');
  assert.deepEqual(await local.get('test:syncSpill'), {});
  assert.deepEqual(await session.get('test:syncPending'), {});
  await setAccount({ lastSync: 0, tokens: null });
  await tick();
  assert.deepEqual(requests, [], 'signed-out accounts never send requests');
} finally { globalThis.fetch = originalFetch; }
console.log('Scheduled, locked, migration and explicit vault synchronization passed');
