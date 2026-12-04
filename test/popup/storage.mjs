import { PASSWORD, makePopup, popupAccount, popupKey, popupList } from './harness.mjs';
import assert from 'node:assert/strict';
import * as bw from '../../platform/bitwarden.js';
import { findButton, findById, popupSummary, textOf } from './fixtures.mjs';

{
  const legacy = popupAccount('legacy');
  const popup = await makePopup('', { local: { server: legacy.server, email: legacy.email,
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
  const popup = await makePopup('', { local: { accounts: [a], [a.id + ':index8']: index } });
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

for (const [lastSync, expectSync] of [[Date.now() - 6 * 3600e3, true], [Date.now() - 60e3, false]]) {
  let syncCalls = 0;
  const fresh = [{ id: 'fresh-item', name: 'Login', username: 'fresh-user', hasPassword: true, uris: ['https://example.com'] }];
  const popup = await makePopup('', {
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
  const popup = await makePopup('', {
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
  const first = popup.api.syncAccount(popup.api.getAccounts()[0]);
  await firstStarted;
  const second = popup.api.syncAccount(popup.api.getAccounts()[0]);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 1, 'a second sync cannot overwrite a newer organization policy with an old response');
  release();
  await Promise.all([first, second]);
  const commits = writes.filter(data => data['policy:index8']);
  assert.deepEqual(commits.map(data => data.accounts[0].generatorPolicies[0].data.minLength), [20, 40],
    'each accepted index and the corresponding policy are in one storage write');
}

const staleAccount = popupAccount('stale');

const adoptPopup = await makePopup('', { local: { accounts: [staleAccount] } });

adoptPopup.api.adoptAccounts([{ ...staleAccount, persistKey: popupKey }]);

adoptPopup.api.adoptAccounts([{ ...staleAccount }]);

assert.equal(adoptPopup.api.getAccounts()[0].persistKey, undefined, 'an omitted persisted key is removed from the existing account object');

await adoptPopup.api.start();

assert.equal(adoptPopup.api.getAccounts()[0].persistKey, undefined, 'adopting current storage removes a stale persisted key');
