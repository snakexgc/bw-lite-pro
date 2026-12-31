import assert from 'node:assert/strict';
import * as bw from '../platform/bitwarden.js';
import { createFolder } from '../vault/folder-save.js';
import { readLoginOptions } from '../vault/login-options.js';
import { account, storage, userKey } from './pending-saves/fixtures.mjs';

const request = { accountId: account.id, server: account.server, protectedKey: account.protectedKey, name: '  Work/个人  ' };
const old = { id: crypto.randomUUID(), name: 'Work' }, id = crypto.randomUUID();
const options = { folders: [old], organizations: [{ id: 'org' }], collections: [{ id: 'shared' }], allowPersonal: false };
const transfer = { folders: [{ id: old.id, name: await bw.encrypt(old.name, userKey) }], policies: [{ type: 5 }] };
const initial = { accounts: [{ ...account, lastSync: 15 }, { ...account, id: 'home', lastSync: 18 }],
  'work:loginOptions': await bw.encrypt(JSON.stringify(options), userKey), 'work:transfer': transfer,
  'work:generation': 'start', 'home:loginOptions': 'unrelated' };
const disk = storage(initial), memory = storage({ 'work:key': bw.b64(userKey) });
const save = (fields = {}) => createFolder(disk, memory, { ...request, ...fields });
const read = () => readLoginOptions(disk, account.id, userKey);
const revisionDate = '2026-12-01T12:00:00Z';
const realFetch = globalThis.fetch;
const posts = [];
let respond = name => Response.json({ Id: id, Name: name, RevisionDate: revisionDate });
try {
  globalThis.fetch = async (url, { method, headers, body }) => {
    assert.equal(url, account.server + '/api/folders');
    assert.equal(method, 'POST');
    assert.equal(headers.Authorization, 'Bearer ' + account.tokens.access);
    const data = JSON.parse(body);
    assert.deepEqual(Object.keys(data), ['name']);
    assert.equal(await bw.decStr(data.name, userKey), request.name.trim());
    posts.push(data.name);
    return respond(data.name);
  };
  for (const invalid of [{ name: ' ' }, { name: {} }, { server: 'https://other.test' },
    { protectedKey: 'changed' }, { accountId: 'home' }, { accountId: 'other:work' }]) {
    assert.equal((await save(invalid)).ok, false);
  }
  assert.equal(posts.length, 0);
  assert.deepEqual(await save(), { ok: true, folderId: id });
  const cached = await disk.get(null);
  assert.equal(JSON.stringify(cached).includes('个人'), false);
  assert.notEqual(cached['work:generation'], initial['work:generation']);
  assert.equal(cached['home:loginOptions'], 'unrelated');
  assert.deepEqual(await read(), { ...options, folders: [old, { id, name: request.name.trim() }], synchronized: true });
  assert.deepEqual(cached['work:transfer'], { ...transfer, folders: [...transfer.folders, { id, name: posts[0], revisionDate }] });

  const concurrent = { id: crypto.randomUUID(), name: 'Other' };
  respond = async name => {
    const next = { ...options, folders: [old, concurrent, { id, name: request.name.trim() }] };
    await disk.set({ 'work:loginOptions': await bw.encrypt(JSON.stringify(next), userKey),
      'work:transfer': { ...transfer, folders: [...transfer.folders, { id, name, revisionDate }] } });
    return Response.json({ id, name, revisionDate });
  };
  assert.deepEqual(await save(), { ok: true, folderId: id });
  assert.deepEqual((await read()).folders.map(row => row.id), [old.id, concurrent.id, id],
    'a sync during creation neither loses unrelated folders nor duplicates the confirmed one');

  for (const patch of [{ id: 'invalid' }, { name: 'unexpected' }, { revisionDate: null }]) {
    await disk.set(initial);
    respond = name => Response.json({ id, name, revisionDate, ...patch });
    assert.equal((await save()).error.messageId, 'folderSaveUnconfirmed');
    const latest = await disk.get(null);
    assert.deepEqual(latest.accounts.map(row => row.lastSync), [0, 18]);
    assert.equal(latest['work:loginOptions'], initial['work:loginOptions']);
    assert.deepEqual(latest['work:transfer'], initial['work:transfer']);
  }
  await disk.set(initial);
  respond = () => Response.json({ message: 'private server details' }, { status: 400 });
  const rejected = await save();
  assert.equal(rejected.error.messageId, 'apiFailed');
  assert.equal(JSON.stringify(rejected).includes('private server details'), false);
  assert.deepEqual(await disk.get(null), initial);

  respond = async name => {
    await memory.remove('work:key');
    return Response.json({ id, name, revisionDate });
  };
  const closed = await save();
  assert.equal(closed.savedFolder, true);
  assert.equal(closed.error.messageId, 'folderSavedCacheError');
  assert.equal((await disk.get('work:loginOptions'))['work:loginOptions'], initial['work:loginOptions']);
  assert.equal((await save()).error.messageId, 'vaultClosedDuringSave');
  assert.equal(posts.length, 7, 'never retry creation on an ambiguous result, rejected request, or lock');
} finally { globalThis.fetch = realFetch; }

console.log('Encrypted personal folder creation, cache publication, account isolation and server confirmation passed');
