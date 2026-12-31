import { makePopup, popupAccount, popupKey } from './harness.mjs';
import { encryptPopupField } from './fixtures.mjs';
import * as bw from '../../platform/bitwarden.js';
import assert from 'node:assert/strict';
import { cipherPlacement, readVaultIndex } from '../../vault/cache.js';
import { withStateLock } from '../../auth/account-state.js';

{
  const id = 'offline-filing', summary = id + ':summary8', options = id + ':loginOptions';
  const account = { ...popupAccount(id), lastSync: Date.now() };
  const old = { a: id, id: 'entry', rev: 'before', name: 'Login', username: 'user', uris: [] };
  const raw = { id: old.id, revisionDate: old.rev, type: 1, folderId: 'work', login: { password: 'unreadable' } };
  const popup = await makePopup('', { local: { accounts: [account], [options]: 'corrupt', [id + ':c:entry']: raw },
    session: { [id + ':key']: popupKey, [summary]: JSON.stringify([old]) } });
  await popup.api.start();
  const [current] = popup.api.getAccounts();
  const list = () => popup.api.accountTask(current, () => popup.api.latestList(current, true));
  assert.equal((await list())[0].id, old.id, 'a broken directory cannot hide cached logins');
  assert.deepEqual(JSON.parse(popup.session.data.get(summary)), [old]);
  popup.local.data.set(options, await encryptPopupField(JSON.stringify({ folders: [{ id: 'work', name: 'Team' }] })));
  assert.equal((await list())[0].folderId, 'work');
  assert.deepEqual(JSON.parse(popup.session.data.get(summary)), [{ ...old, folderId: 'work', collectionIds: [] }]);
}

{
  const account = { ...popupAccount('edit-reply'), lastSync: Date.now() };
  const raw = { id: 'existing', type: 1, revisionDate: 'initial', name: await encryptPopupField('Before'), login: {} };
  const key = bw.unb64(popupKey);
  const summary = { ...await bw.decryptLogin(raw, {}, key, 'summary'), a: account.id };
  const slot = account.id + ':c:' + raw.id;
  let reply;
  const writes = [];
  const popup = await makePopup('', {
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
  const popup = await makePopup('', { local: { accounts: [account], [rawSlot]: raw, [id + ':ids']: [raw.id],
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
  assert.equal(await popup.api.syncAccount(current, { force: false }), undefined);
  assert.equal(downloads, 0, 'a failed revision lookup does not fall through to a full download');
  const sync = popup.api.syncAccount(current);
  await begun.promise;
  await popup.api.deleteItem(row);
  resume.resolve();
  await assert.rejects(sync, { messageId: 'loginChanged' });
  assert.ok(Number.isFinite(Date.parse(popup.local.data.get(rawSlot)?.deletedDate)), 'a stale download cannot undo a confirmed soft delete');
  assert.deepEqual(JSON.parse(popup.session.data.get(slot)), []);
  assert.equal(downloads, 1, 'conflicting sync drops stale data without repeating GET');
  // A concurrent saved response can tighten policies while an older download is waiting.
  remote = [raw];
  begun = Promise.withResolvers(); resume = Promise.withResolvers(); pauseNext = true;
  const older = popup.api.syncAccount(current);
  await begun.promise;
  const restricted = { ...raw, revisionDate: 'updated', reprompt: 1, viewPassword: false };
  remote = [restricted];
  await withStateLock(() => popup.api.storeCipher(current, restricted));
  resume.resolve();
  await assert.rejects(older, { messageId: 'loginChanged' });
  assert.equal(downloads, 2);
  assert.deepEqual(refreshAttempts, [true, true], 'each sync requests a forced token refresh only once');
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
  const popup = await makePopup('', { local: { accounts: [account], [rawSlot]: raw, [index]: await encryptPopupField(JSON.stringify([row])) },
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
