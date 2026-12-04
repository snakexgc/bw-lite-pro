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
  tokens: { access: 'fixture', expires: Date.now() + 86400000 }, lastSync: Date.now(), syncSchema: 1 };
const local = storage({ accounts: [account], 'test:ids': [] });
const session = storage({});
const key = crypto.getRandomValues(new Uint8Array(64));
const sync = { profile: { id: 'userid', organizations: [] }, ciphers: [], sends: [], domains: {} };
const requests = [];
const originalFetch = globalThis.fetch;
let revision = Date.now() + 10000;
globalThis.fetch = async (input, options) => {
  const path = new URL(input).pathname;
  assert.equal(options.headers.Authorization, 'Bearer fixture');
  requests.push(path);
  if (path === '/api/accounts/revision-date') return Response.json(revision);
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
  assert.deepEqual(requests.splice(0), ['/api/accounts/revision-date', '/api/sync']);
  assert.deepEqual((await session.get('test:syncResponse'))['test:syncResponse'].ciphers, []);
  assert.deepEqual(await session.get(['test:key', 'test:summary8']), {}, 'a locked sync publishes no unlock key or plaintext summary');
  assert.deepEqual(await local.get(['test:index8', 'test:syncResponse']), {}, 'a staged response does not replace the disk cache');
  await tick();
  assert.deepEqual(requests, [], 'a locked response is not downloaded on every tick');
  await session.set({ 'test:key': b64(key) });
  assert.deepEqual((await tick()).items, []);
  assert.deepEqual(requests, [], 'unlock validates and applies the staged encrypted vault without another request');
  assert.deepEqual(await session.get(['test:syncResponse','test:syncPending']), {});
  assert.ok((await local.get('test:index8'))['test:index8']);
  await setAccount({ lastSync: Date.now() - 6 * 3600000 });
  revision = 1;
  await tick();
  assert.deepEqual(requests.splice(0), ['/api/accounts/revision-date']);
  await setAccount({ syncSchema: undefined });
  await tick();
  assert.deepEqual(requests.splice(0), ['/api/sync'], 'existing encrypted caches gain Send, transfer and catalog metadata');
  await syncVaultAccount(local, session, account);
  assert.deepEqual(requests.splice(0), ['/api/sync'], 'manual sync bypasses the interval and revision probe');
  await setAccount({ lastSync: 0, tokens: null });
  await tick();
  assert.deepEqual(requests, [], 'signed-out accounts never send requests');
} finally { globalThis.fetch = originalFetch; }
console.log('Scheduled, locked, migration and explicit vault synchronization passed');
