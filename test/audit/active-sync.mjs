import assert from 'node:assert/strict';
import { accessFixture } from '../auth-fixtures.mjs';

function store(data) {
  return { data,
    get: async keys => structuredClone(Object.fromEntries([keys].flat().filter(k => k in data).map(k => [k, data[k]]))),
    set: async obj => Object.assign(data, structuredClone(obj)),
    remove: async keys => { for (const k of [keys].flat()) delete data[k]; },
  };
}

const accounts = ['one', 'two'].map(id => ({
  id, server: 'https://' + id + '.invalid', protectedKey: 'fixture', lastSync: 1, syncSchema: 1,
  tokens: { access: accessFixture(id + '@example.invalid', id), refresh: crypto.randomUUID() },
}));
const local = store({ accounts, activeAccountId: 'two' }), session = store({});
globalThis.chrome = { storage: { local, session } };
const { syncActiveVault } = await import('../../background/sync.js');
const paths = [];
globalThis.fetch = async (url, init) => {
  const request = new Request(url, init), target = new URL(request.url);
  const account = accounts.find(a => a.server === target.origin);
  assert.equal(account?.id, 'two');
  assert.equal(request.headers.has('authorization'), target.pathname.startsWith('/api/') && !target.pathname.endsWith('config'));
  paths.push(target.pathname);
  if (target.pathname.endsWith('revision-date')) return Response.json(Date.now());
  if (target.pathname.endsWith('token')) return Response.json({ access_token: account.tokens.access, token_type: 'Bearer' });
  if (target.pathname.endsWith('config')) return Response.json({ featureStates: {} });
  if (target.pathname.endsWith('sync')) return Response.json({ profile: { id: account.id }, ciphers: [] });
  throw Error('unexpected path');
};
await syncActiveVault();
await syncActiveVault();
assert.deepEqual(paths, ['/api/accounts/revision-date', '/identity/connect/token', '/api/sync', '/api/config']);
assert.equal(session.data['one:syncPending'], undefined);
assert.equal(session.data['two:syncResponse'].profile.id, 'two');
assert.equal(local.data.accounts[0].lastSync, 1);
console.log('Background sync selected the active account only, including while locked');
