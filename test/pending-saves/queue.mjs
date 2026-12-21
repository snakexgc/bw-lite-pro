import assert from 'node:assert/strict';
import { withStateLock } from '../../auth/account-state.js';
import { enqueuePendingSave, removePendingSave, restorePendingSaves, revokePendingSaves, updatePendingDraft } from '../../vault/pending-saves.js';
import { storage } from './fixtures.mjs';

async function checkRepeatedLogins() {
  const local = storage({ accounts: [{ id: 'a' }] });
  const session = storage({ 'a:key': 'open', saveQueue: [] });
  const origin = 'http://127.0.0.1:8650';
  const first = { origin, url: origin + '/', name: 'Login', username: 'alice', password: 'first', kind: 'add', accountIds: ['a'], at: 1 };
  const capture = changes => withStateLock(() => enqueuePendingSave(session, { ...first, ...changes }));
  const queue = async () => (await session.get('saveQueue')).saveQueue;
  await capture({});
  const [old] = await queue();
  const draft = { name: 'Edited', username: 'alice', password: 'edited', url: first.url };
  await updatePendingDraft(session, old, draft);
  await capture({ at: 3 });
  await capture({ at: 2, password: 'late' });
  assert.deepEqual(await queue(), [old], 'a slow tab cannot replace a more recent identical submission');
  assert.deepEqual((await session.get('save:' + old))['save:' + old].draft, draft, 'an identical submission preserves edits');

  const other = 'http://127.0.0.1:8651';
  await capture({ origin: other, url: other + '/' });
  const [, otherId] = await queue();
  assert.ok(otherId, 'a different port can host a different service');
  await capture({ at: 4, password: 'new' });
  const latest = (await queue()).at(-1);
  assert.deepEqual(await queue(), [otherId, latest]);
  assert.deepEqual(await session.get('save:' + old), {});
  assert.equal(await updatePendingDraft(session, old, draft), false, 'a stale editor cannot overwrite a replacement');
  assert.deepEqual((await session.get('save:' + latest))['save:' + latest], { ...first, at: 4, password: 'new' });

  // Older versions could queue several passwords per login. Tab processing
  // order may differ from submission order, and timestamps can tie.
  await session.set({ saveQueue: [otherId, 'tie', latest, 'slow'], 'save:tie': { ...first, at: 4 }, 'save:slow': first });
  await restorePendingSaves(session, local);
  assert.deepEqual(await queue(), [otherId, latest]);
  assert.deepEqual(await session.get(['save:tie', 'save:slow']), {});

  const sent = { ...first, commit: { accountId: 'a' } };
  await session.set({ saveQueue: ['sent'], 'save:sent': sent });
  await capture({ at: 5 });
  assert.deepEqual(await queue(), ['sent'], 'an identical submission cannot repeat a dispatched write');
  await capture({ at: 5, password: 'retry' });
  await restorePendingSaves(session, local);
  assert.deepEqual((await session.get('save:sent'))['save:sent'], sent, 'a new capture cannot replace a dispatched write');
  await removePendingSave(session, 'sent');
  const [retry] = await queue();
  assert.equal((await session.get('save:' + retry))['save:' + retry].password, 'retry', 'the latest password survives a previous write finishing');
}

export async function checkPendingQueue() {
  await checkRepeatedLogins();
  const session = storage({ 'save:key': 'account-called-save', 'b:key': 'open-b', 'a:key': 'open-a' });
  const local = storage({ accounts: [{ id: 'a' }, { id: 'b' }] });
  const legacy = crypto.randomUUID();
  await session.set({ ['save:' + legacy]: { expires: 1 }, 'pending:1': { key: legacy }, 'pending:2': { username: 'split' } });
  await restorePendingSaves(session, local);
  assert.deepEqual(await session.get([ 'save:' + legacy, 'pending:1', 'pending:2', 'save:key', 'saveQueue' ]), {
    'pending:2': { username: 'split' }, 'save:key': 'account-called-save', saveQueue: [],
  });

  function capture(name, accountIds, host = 'login.example', kind = 'add') {
    const offer = { kind, name, username: name, password: 'fixture', accountIds, origin: 'https://' + host, url: 'https://' + host + '/login' };
    if (kind === 'update') Object.assign(offer, { a: accountIds[0], id: 'old-item', rev: '1', uriStamp: 'stamp' });
    return withStateLock(() => enqueuePendingSave(session, offer));
  }
  await Promise.all([capture('new', ['a', 'b']), capture('change', ['a'], 'other.example', 'update'), capture('second', ['b'], 'other.example')]);
  let { saveQueue: ids } = await session.get('saveQueue');
  assert.equal(ids.length, 3, 'concurrent submissions from different tabs retain every distinct login');
  const [first, change, second] = ids;
  const draft = { name: 'My account', username: 'renamed', password: 'changed', url: 'https://edited.example/path', accountId: 'a',
    organizationId: 'a-org', folderId: 'a-folder', collectionIds: ['a-collection'] };
  assert.equal(await updatePendingDraft(session, first, draft), true);
  assert.equal(await updatePendingDraft(session, first, { ...draft, accountId: 'ineligible' }), false);
  await restorePendingSaves(session, local);
  assert.deepEqual((await session.get('save:' + first))['save:' + first].draft, draft, 'a worker restart preserves all edits');

  // Simulate an account removal while no worker is running. The remaining vault
  // can still receive the add, but the departed vault's update cannot survive.
  await local.set({ accounts: [{ id: 'b' }] });
  await restorePendingSaves(session, local);
  assert.deepEqual((await session.get('saveQueue')).saveQueue, [first, second]);
  const restricted = (await session.get('save:' + first))['save:' + first];
  assert.deepEqual(restricted.accountIds, ['b']);
  assert.deepEqual(restricted.draft, { name: draft.name, username: draft.username, password: draft.password, url: draft.url });
  assert.deepEqual(await session.get('save:' + change), {});
  await Promise.all([updatePendingDraft(session, first, { ...draft, accountId: 'b' }),
    revokePendingSaves(session, new Set(), new Set(['login.example']))]);
  assert.deepEqual((await session.get('saveQueue')).saveQueue, [second], 'Never applies to the source hostname even after URL edits');
  assert.equal(await updatePendingDraft(session, first, { ...draft, accountId: 'b' }), false, 'a late edit cannot restore an excluded offer');
  await capture('lock-b', ['b']);
  await revokePendingSaves(session, new Set(['b']), new Set());
  assert.deepEqual((await session.get('saveQueue')).saveQueue, [], 'locking the last eligible vault revokes every pending review');

  await capture('review', ['b']);
  const [reviewId] = (await session.get('saveQueue')).saveQueue;
  assert.deepEqual(await Promise.all([removePendingSave(session, reviewId), updatePendingDraft(session, reviewId, draft), removePendingSave(session, reviewId)]),
    [true, false, false], 'only one dismissal succeeds; late events cannot resurrect credentials');

  await capture('interrupted', ['b']);
  const [interrupted] = (await session.get('saveQueue')).saveQueue;
  const realSet = session.set;
  session.set = async () => { throw new Error('simulated index write failure'); };
  await assert.rejects(removePendingSave(session, interrupted), /index write failure/);
  assert.deepEqual(await session.get('save:' + interrupted), {}, 'the credential was removed before the index write');
  session.set = realSet;
  await restorePendingSaves(session, local);
  assert.deepEqual((await session.get('saveQueue')).saveQueue, [], 'restart clears an interrupted removal from the index');
  console.log('pending login queue, migration, revocation and recovery checks ok');
}
