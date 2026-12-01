import assert from 'node:assert/strict';
import { withStateLock } from '../coord.js';
import { enqueuePendingSave, removePendingSave, restorePendingSaves, revokePendingSaves, updatePendingDraft } from '../pending-saves.js';
import { commitPendingSave, saveManualLogin } from '../save-commit.js';
import { cacheSavedCipher, cipherPlacement, vaultItemIsCurrent } from '../vault-cache.js';
import { applyLoginCollections, encryptedLoginOptions, readLoginOptions } from '../login-options.js';
import * as bw from '../bw.js';

function storage(initial = {}) {
  const data = structuredClone(initial);
  return {
    getKeys: async () => Object.keys(data),
    async get(keys) {
      if (keys === null) return structuredClone(data);
      const wanted = Array.isArray(keys) ? keys : [keys];
      return structuredClone(Object.fromEntries(wanted.filter(key => key in data).map(key => [key, data[key]])));
    },
    async set(values) { Object.assign(data, structuredClone(values)); },
    async remove(keys) { for (const key of Array.isArray(keys) ? keys : [keys]) delete data[key]; },
  };
}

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

// Exercise the actual worker write, encryption, URI checks and shared cache
// with an isolated server response. No DOM or live popup is involved.
const userKey = crypto.getRandomValues(new Uint8Array(64)), wrapping = crypto.getRandomValues(new Uint8Array(64));
const account = { id: 'work', server: 'https://vault.example', email: 'user@example', protectedKey: await bw.encrypt(userKey, wrapping),
  tokens: { access: 'h.' + btoa(JSON.stringify({ sub: 'user' })) + '.s' } };
const site = 'https://login.example/login';
const review = { name: 'Edited title', username: 'new user', password: 'new pass', url: site + '/edited', accountId: account.id };
const request = { id: 'review', draft: review, protectedKey: account.protectedKey, server: account.server };
const profile = { requireUriChecksums: false };
const original = { id: 'original', type: 1, revisionDate: 'old-revision', reprompt: 1, name: await bw.encrypt('Original', userKey),
  notes: await bw.encrypt('keep note', userKey), fields: [{ name: await bw.encrypt('Extra', userKey) }],
  login: { username: await bw.encrypt('old user', userKey), password: await bw.encrypt('old pass', userKey),
    uris: await Promise.all([site, 'https://mail.example'].map(async uri => ({ uri: await bw.encrypt(uri, userKey) }))) } };
const stamp = await bw.uriSourceStamp(original, profile);
const oldProfileDisk = storage({ 'work:profile': { privateKey: '' } }), oldProfileSession = storage();
const [strictSummary] = await cacheSavedCipher(oldProfileDisk, oldProfileSession, 'work', userKey, original);
assert.deepEqual(strictSummary.uris, [], 'save responses cannot introduce unchecked URLs for a legacy offline profile');
assert.ok(await vaultItemIsCurrent(oldProfileDisk, strictSummary), 'cached saves and reads apply the same legacy URI policy');
function commitFixture(update = false) {
  const slot = 'save:review', origin = new URL(site).origin;
  const offer = { kind: update ? 'update' : 'add', username: 'user', password: 'pw', accountIds: ['work'], origin, url: site,
    ...(update && { a: account.id, id: original.id, uriStamp: stamp, rev: original.revisionDate }) };
  const disk = storage({ accounts: [account], 'work:profile': profile, 'work:ids': update ? [original.id] : [],
    ...(update && { 'work:c:original': original }) });
  const memory = storage({ 'work:key': bw.b64(userKey), 'work:summary8': '[]', saveQueue: ['review'], [slot]: offer });
  return { disk, memory, save: (args = request) => commitPendingSave(disk, memory, args) };
}

const realFetch = globalThis.fetch;
{
  const { disk, memory } = commitFixture(true), slot = 'work:c:original';
  // Bitwarden Cloud includes a JSON mirror of a legacy login on read. If
  // sent back, Data wins over Login even when the submitted Login changed.
  const wireData = login => JSON.stringify({ Username: login.username, Password: login.password, Uris: login.uris });
  let remote = { ...original, data: wireData(original.login) };
  await disk.set({ [slot]: remote });
  const selected = { id: remote.id, rev: remote.revisionDate, reprompt: true,
    uriStamp: await bw.uriSourceStamp(remote, profile), raw: { edit: remote.edit }, placement: cipherPlacement(remote) };
  const display = await bw.decryptLogin(remote, profile, userKey, 'review');
  const value = { ...display, username: 'Cloud username', password: 'Cloud password' };
  const server = 'https://vault.bitwarden.com';
  await disk.set({ accounts: [{ ...account, server }] });
  globalThis.fetch = async (_url, options) => {
    if (options.method === 'PUT') {
      const sent = JSON.parse(options.body), login = sent.data ? remote.login : sent.login;
      remote = { ...remote, ...sent, login, data: wireData(login), revisionDate: 'cloud-new-revision' };
    }
    return Response.json(remote);
  };
  try {
    assert.deepEqual(await saveManualLogin(disk, memory, { accountId: account.id, server, protectedKey: account.protectedKey,
      item: selected, value }), { ok: true }, 'a successful cloud edit must be confirmed with the new values');
    const readBack = await bw.api({ server, tokens: account.tokens }, '/ciphers/' + original.id + '/details');
    assert.equal((await bw.decryptLogin(readBack, profile, userKey)).password, value.password);
    assert.equal((await bw.decryptLogin((await disk.get(slot))[slot], profile, userKey)).username, value.username);
    const changedUris = { ...readBack, login: { ...readBack.login, uris: [] } };
    assert.notEqual(await bw.uriSourceStamp(changedUris, profile), await bw.uriSourceStamp(readBack, profile),
      'the legacy data mirror does not mask changes to the effective URI list');
  } finally { globalThis.fetch = realFetch; }
}
{
  const { disk, memory } = commitFixture(true);
  const guard = { id: original.id, rev: original.revisionDate, reprompt: true, uriStamp: stamp,
    raw: { edit: original.edit }, placement: cipherPlacement(original) };
  const value = { name: 'Manual edit', username: 'manual', password: 'updated', totp: '', notes: 'new notes', uris: [site] };
  const edit = { accountId: account.id, server: account.server, protectedKey: account.protectedKey, item: guard, value };
  let count = 0;
  globalThis.fetch = async (_url, options) => {
    count++;
    return Response.json({ ...original, ...JSON.parse(options.body), revisionDate: 'manual-revision' });
  };
  try {
    const save = (changes = {}) => saveManualLogin(disk, memory, { ...edit, ...changes });
    assert.equal((await save({ protectedKey: 'other account' })).ok, false);
    assert.equal((await save({ value: { ...value, totp: 'invalid!' } })).error.messageId, 'invalidTotpSecret');
    assert.equal(count, 0);
    const results = await Promise.all([save(), save()]);
    assert.deepEqual(results[0], { ok: true });
    assert.equal(results[1].error.messageId, 'loginChanged');
    assert.equal(count, 1, 'two submitters editing the same revision cannot overwrite each other');
    const raw = (await disk.get('work:c:original'))['work:c:original'];
    assert.equal((await bw.decryptLogin(raw, profile, userKey)).password, 'updated');
    assert.equal(JSON.parse((await memory.get('work:summary8'))['work:summary8'])[0].username, 'manual');
    globalThis.fetch = async () => new Response(null, { status: 204 });
    assert.equal((await save({ item: null })).error.messageId, 'loginSaveUnconfirmed');
  } finally { globalThis.fetch = realFetch; }
}
let writes = [], rejectCache = false;
try {
  globalThis.fetch = async (url, options) => {
    assert.ok(url.startsWith(account.server + '/api/ciphers'));
    writes.push(options);
    return Response.json({ ...JSON.parse(options.body), id: options.method === 'PUT' ? original.id : 'created', revisionDate: 'new-revision' });
  };
  const add = commitFixture(), diskSet = add.disk.set;
  rejectCache = true;
  add.disk.set = async values => {
    if (rejectCache && 'work:index8' in values) { rejectCache = false; throw Error('simulated cache failure'); }
    return diskSet(values);
  };
  assert.equal((await add.save()).ok, false);
  assert.equal(writes.length, 1);
  assert.ok((await add.memory.get('save:review'))['save:review'].commit.raw.id);
  assert.equal((await Promise.all([add.save(), add.save()])).filter(result => result.ok).length, 1);
  assert.equal(writes.length, 1, 'cache retries and concurrent confirmations never send a second POST');
  assert.deepEqual((await add.memory.get('saveQueue')).saveQueue, []);
  let raw = (await add.disk.get('work:c:created'))['work:c:created'];
  const saved = await bw.decryptLogin(raw, profile, userKey);
  assert.deepEqual([saved.name, saved.username, saved.password, saved.uris], [review.name, review.username, review.password, [review.url]]);

  const proved = { ...request, verificationKey: bw.b64(wrapping) };
  const edit = commitFixture(true);
  for (const args of [request, { ...request, verificationKey: bw.b64(userKey) }])
    assert.equal((await edit.save(args)).error.messageId, 'wrongMasterPassword');
  for (const args of [{ ...proved, server: 'https://other.example' }, { ...proved, protectedKey: 'different' },
    { ...proved, draft: { ...review, accountId: 'other' } }]) assert.equal((await edit.save(args)).ok, false);
  assert.equal(writes.length, 1);
  assert.deepEqual(await edit.save(proved), { ok: true });
  raw = (await edit.disk.get('work:c:original'))['work:c:original'];
  const changed = await bw.decryptLogin(raw, profile, userKey);
  const changedReview = await bw.decryptLogin(raw, profile, userKey, 'review');
  assert.deepEqual([changed.uris, changed.notes, changedReview.fields[0].name], [[review.url, 'https://mail.example'], 'keep note', 'Extra']);
  assert.notEqual(bw.b64(changed.key), bw.b64(userKey), 'editing a keyless cipher assigns its own key');
  assert.equal(new TextDecoder().decode(await bw.decrypt(raw.passwordHistory[0].password, changed.key)), 'old pass');
  assert.equal(writes.at(-1).method, 'PUT');
  assert.equal(writes.length, 2);

  for (const delta of [{ revisionDate: 'newer' }, { edit: false }, { viewPassword: false }, { reprompt: 0 }, { partialData: 'restricted' },
    { folderId: 'moved' }, { favorite: true }, { collectionIds: ['changed'] },
    { login: { ...original.login, uris: [] } }]) {
    const stale = commitFixture(true), get = stale.memory.get;
    let changedBeforeDispatch = false;
    stale.memory.get = async keys => {
      // The full edit has already been loaded and verified. Change its data
      // just as the final authorization starts, immediately before fetch.
      if (!changedBeforeDispatch && Array.isArray(keys) && keys.length === 2 && keys.includes('work:key') && keys.includes('save:review')) {
        changedBeforeDispatch = true;
        await stale.disk.set({ 'work:c:original': { ...original, ...delta } });
      }
      return get(keys);
    };
    assert.equal((await stale.save(proved)).ok, false);
    assert.equal(changedBeforeDispatch, true);
    assert.equal(writes.length, 2, 'an intervening revision, URI or policy change prevents dispatch');
  }

  const lostReply = commitFixture();
  const mixed = commitFixture();
  const existingSummary = { id: 'existing', name: 'Prior login', username: 'kept', uris: [site], a: account.id };
  await mixed.disk.set({ 'work:index8': await bw.encrypt(JSON.stringify([existingSummary]), userKey) });
  await mixed.memory.set({ 'work:summary8': JSON.stringify([{ ...existingSummary, id: 'foreign-item', a: 'another' }]) });
  assert.deepEqual(await mixed.save(), { ok: true });
  const refreshed = JSON.parse((await mixed.memory.get('work:summary8'))['work:summary8']);
  assert.deepEqual(refreshed.map(item => item.id), ['created', 'existing'], 'discard a session summary containing another vault and preserve the sorted disk generation');
  globalThis.fetch = async () => { writes.push('interrupted request'); throw TypeError('connection lost'); };
  assert.equal((await lostReply.save()).error.messageId, 'pendingSaveUnconfirmed');
  assert.equal((await lostReply.save()).error.messageId, 'pendingSaveUnconfirmed');
  assert.equal(writes.length, 4, 'an ambiguous response cannot replay a creation');
} finally { globalThis.fetch = realFetch; }
console.log('worker-confirmed saves, vault permissions and duplicate prevention checks ok');

const rsa = await crypto.subtle.generateKey({ name: 'RSA-OAEP', hash: 'SHA-1', modulusLength: 2048, publicExponent: Uint8Array.of(1,0,1) },
  true, ['encrypt', 'decrypt']);
const orgKey = crypto.getRandomValues(new Uint8Array(64));
const orgProfile = { requireUriChecksums: false, privateKey: await bw.encrypt(new Uint8Array(await crypto.subtle.exportKey('pkcs8', rsa.privateKey)), userKey),
  organizations: [{ id: 'org', name: 'Team', status: 2, enabled: true, type: 2,
    key: '4.' + bw.b64(await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, rsa.publicKey, orgKey)) }] };
const sync = { profile: orgProfile, folders: [{ id: 'folder', name: await bw.encrypt('Projects', userKey) }],
  collections: await Promise.all(['one','two','locked'].map(async id => ({ id, name: await bw.encrypt(id, orgKey), organizationId: 'org',
    readOnly: id === 'locked', object: 'collectionDetails' }))) };
const catalog = await encryptedLoginOptions(sync, userKey);
assert.ok(!catalog.includes('Projects'));
const extraFields = [
  { type: 0, name: 'label', value: 'normal', linkedId: null }, { type: 1, name: 'pin', value: 'hidden', linkedId: null },
  { type: 2, name: 'remember', value: 'false', linkedId: null }, { type: 3, name: 'alias', value: null, linkedId: 100 },
];
const advanced = { ...review, notes: 'note', totp: 'JBSWY3DPEHPK3PXP', fields: extraFields, favorite: true, reprompt: true,
  organizationId: 'org', collectionIds: ['one'], folderId: 'folder', uris: [{ uri: 'https://member.example', match: 1 },
    { uri: '^https://app[0-9]+', match: 4 }, { uri: 'custom-app://manual', match: 5 }], autofillOnPageLoad: false, httpAuthenticationEnabled: true };
async function orgFixture(cipher) {
  const fixture = commitFixture(!!cipher);
  await fixture.disk.set({ 'work:profile': orgProfile, 'work:loginOptions': catalog });
  if (cipher) {
    const slot = 'save:review', offer = (await fixture.memory.get(slot))[slot];
    await fixture.disk.set({ ['work:c:' + cipher.id]: cipher, 'work:ids': [cipher.id] });
    await fixture.memory.set({ [slot]: { ...offer, id: cipher.id, rev: cipher.revisionDate, uriStamp: await bw.uriSourceStamp(cipher, orgProfile) } });
  }
  return fixture;
}
try {
  let remote, revision = 0, rejectAssignment = false;
  const calls = [];
  globalThis.fetch = async (url, opts) => {
    const path = new URL(url).pathname, body = opts.body && JSON.parse(opts.body);
    calls.push(opts.method + ' ' + path);
    assert.notEqual(opts.method, 'GET', 'the SDK uses the collection write response as the updated cipher');
    if (path.endsWith('/shared-folders_v2')) {
      assert.deepEqual(Object.keys(body), ['sharedFolderIds']);
      if (rejectAssignment) { rejectAssignment = false; return Response.json({}, { status: 503 }); }
      const { collectionIds, ...previous } = remote;
      remote = { ...previous, sharedFolderIds: body.sharedFolderIds, revisionDate: String(++revision) };
      return Response.json({ cipher: remote, unavailable: false });
    }
    const payload = body.cipher || body;
    const id = opts.method === 'PUT' ? path.split('/')[3] : 'org-item';
    const previous = remote?.id === id ? remote : undefined;
    remote = { ...previous, ...payload, id, revisionDate: String(++revision),
      collectionIds: body.collectionIds || previous?.collectionIds };
    return Response.json(remote);
  };
  const orgAdd = await orgFixture();
  const opts = await readLoginOptions(orgAdd.disk, account.id, userKey);
  assert.deepEqual(opts.folders, [{ id: 'folder', name: 'Projects' }]);
  assert.equal(opts.collections.find(c => c.id === 'locked').readOnly, true);
  assert.equal(await updatePendingDraft(orgAdd.memory, 'review', { ...advanced, verificationKey: 'secret', unexpected: 'ignore' }), true);
  assert.deepEqual((await orgAdd.memory.get('save:review'))['save:review'].draft, advanced, 'advanced metadata round-trips only through whitelisted fields');
  for (const delta of [{ collectionIds: [] }, { collectionIds: ['locked'] }, { organizationId: 'other' }, { folderId: 'not-a-folder' }])
    assert.equal((await orgAdd.save({ ...request, draft: { ...advanced, ...delta } })).error.messageId, 'invalidLoginLocation');
  assert.equal(calls.length, 0);
  assert.deepEqual(await orgAdd.save({ ...request, draft: advanced }), { ok: true });
  assert.deepEqual(calls, ['POST /api/ciphers/create']);
  let item = await bw.decryptLogin(remote, orgProfile, userKey, 'review');
  for (const k of ['organizationId','collectionIds','folderId','notes','totp','fields','favorite','reprompt','autofillOnPageLoad','httpAuthenticationEnabled'])
    assert.deepEqual(item[k], advanced[k], k);
  assert.deepEqual(item.uris, advanced.uris.map(u => u.uri));
  assert.deepEqual(item.m, [1,4,5]);
  assert.notEqual(bw.b64(item.key), bw.b64(userKey));
  assert.equal(Object.hasOwn(remote.fields[3], 'value'), false);
  assert.ok(!JSON.stringify(remote).includes('JBSWY3DPEHPK3PXP'));

  const passkeyCreated = '2026-05-12T10:00:00.000Z';
  const details = { ...original, login: { ...original.login, fido2Credentials: [{ keyValue: await bw.encrypt('private passkey', userKey), creationDate: passkeyCreated }] },
    passwordHistory: [{ password: await bw.encrypt('older', userKey), lastUsedDate: 'old' }] };
  const move = await orgFixture(details);
  const verify = { ...request, verificationKey: bw.b64(wrapping) };
  assert.deepEqual(await move.save({ ...verify, draft: { ...review, organizationId: 'org', collectionIds: ['one'] } }), { ok: true });
  assert.equal(calls.at(-1), 'PUT /api/ciphers/original/share');
  item = await bw.decryptLogin(remote, orgProfile, userKey, 'review');
  assert.equal(item.organizationId, 'org');
  assert.equal(item.passkeyCreatedAt, passkeyCreated);
  assert.equal(item.passkeys, undefined, 'the review does not load private passkey fields');
  assert.notEqual(bw.b64(await bw.decrypt(remote.key, orgKey)), bw.b64(userKey), 'a transfer must never give the organization the personal vault key');
  assert.equal(new TextDecoder().decode(await bw.decrypt(remote.login.fido2Credentials[0].keyValue, item.key)), 'private passkey');
  assert.equal(new TextDecoder().decode(await bw.decrypt(remote.passwordHistory[1].password, item.key)), 'older');

  const editOrg = await orgFixture(remote);
  const change = { ...verify, draft: { ...review, collectionIds: ['two'], removePasskey: true, uris: [], notes: 'changed' } };
  rejectAssignment = true;
  const rejected = await editOrg.save(change);
  assert.equal(rejected.ok, false);
  assert.ok(calls.at(-1).endsWith('/shared-folders_v2'), JSON.stringify(rejected));
  assert.ok((await editOrg.memory.get('save:review'))['save:review'].commit.raw);
  assert.deepEqual(await editOrg.save(change), { ok: true });
  assert.equal(calls.filter(call => call === 'PUT /api/ciphers/original').length, 1, 'retry only the collection assignment after a successful cipher update');
  assert.deepEqual(remote.sharedFolderIds, ['two']);
  item = await bw.decryptLogin(remote, orgProfile, userKey, 'review');
  assert.deepEqual(item.uris, []);
  assert.equal(item.hasPasskey, false);
  assert.equal(item.notes, 'changed');
  const restricted = await orgFixture({ ...details, permissions: { share: false } });
  assert.equal((await restricted.save({ ...verify, draft: { ...review, organizationId: 'org', collectionIds: ['one'] } })).ok, false);
} finally { globalThis.fetch = realFetch; }
console.log('advanced login fields, encrypted folders, organization creation, sharing and collection recovery checks ok');

// Called by the integration runner with a disposable account/organization.
export async function integrationPendingReview(api, credentials, organizationId, collectionId, ownerKey) {
  const key = credentials.userKey, acct = { id: 'integration', server: api.server, tokens: api.tokens, protectedKey: credentials.protectedKey };
  const folder = await bw.api(api, '/folders', 'POST', { name: await bw.encrypt('Review folder', key) });
  const collection = await bw.api(api, '/organizations/' + organizationId + '/collections', 'POST', {
    name: await bw.encrypt('Review collection', ownerKey), groups: [], users: [] });
  const synced = await bw.api(api, '/sync'), currentProfile = { ...synced.profile, requireUriChecksums: bw.requiresUriChecksums(synced.profile) };
  const options = await encryptedLoginOptions(synced, key);
  const disk = storage({ accounts: [acct], 'integration:profile': currentProfile, 'integration:loginOptions': options });
  const mem = storage({ 'integration:key': bw.b64(key) });
  const catalog = await readLoginOptions(disk, acct.id, key);
  assert.ok(catalog.collections.some(c => c.id === collection.id && !c.readOnly));
  assert.ok(catalog.folders.some(f => f.id === folder.id && f.name === 'Review folder'));
  async function write(draft, before, unsupported) {
    const id = crypto.randomUUID();
    const offer = { kind: before ? 'update' : 'add', origin: 'https://login.example', url: site, accountIds: [acct.id],
      ...(before && { a: acct.id, id: before.id, rev: before.revisionDate, uriStamp: await bw.uriSourceStamp(before, currentProfile) }) };
    if (before) await disk.set({ ['integration:c:' + before.id]: before });
    await mem.set({ saveQueue: [id], ['save:' + id]: offer });
    const reply = await commitPendingSave(disk, mem, { id, server: acct.server, protectedKey: acct.protectedKey,
      draft: { ...review, accountId: acct.id, ...draft } });
    if (unsupported) {
      assert.equal(reply.error?.messageId, 'apiFailed');
      assert.deepEqual(reply.error.messageArgs.slice(0, 3), ['PUT', `/ciphers/${before.id}/shared-folders_v2`, 404]);
    } else assert.deepEqual(reply, { ok: true });
    const result = await bw.api(api, '/sync');
    return result.ciphers.find(cipher => !cipher.deletedDate && (before ? cipher.id === before.id : !synced.ciphers.some(old => old.id === cipher.id)));
  }
  const extra = { ...advanced, accountId: acct.id, reprompt: false, folderId: folder.id, organizationId, collectionIds: [collectionId] };
  const created = await write(extra);
  const checked = await bw.decryptLogin(created, currentProfile, key, 'review');
  for (const field of ['organizationId','collectionIds','folderId','favorite','autofillOnPageLoad','httpAuthenticationEnabled','notes','totp','fields'])
    assert.deepEqual(checked[field], extra[field], field);
  assert.deepEqual(checked.m, [1,4,5]);
  const unchangedCollection = await write({ collectionIds: [collection.id], notes: 'Updated notes' }, created, true);
  assert.deepEqual(unchangedCollection.collectionIds, [collectionId]);
  const item = await bw.decryptLogin(unchangedCollection, currentProfile, key, 'review');
  assert.equal(item.notes, 'Updated notes', 'the cipher update is separate from the unavailable collection route');
  await disk.set({ ['integration:c:' + item.id]: unchangedCollection });
  const manual = await saveManualLogin(disk, mem, { accountId: acct.id, server: acct.server, protectedKey: acct.protectedKey,
    item: { id: item.id, rev: item.rev, uriStamp: item.uriStamp, reprompt: item.reprompt, viewPassword: item.viewPassword,
      raw: { edit: unchangedCollection.edit }, placement: cipherPlacement(unchangedCollection) },
    value: { name: item.name, username: 'manual organization edit', password: item.password, totp: item.totp, notes: item.notes,
      uris: item.uris, review: { collectionIds: [collection.id] } } });
  assert.equal(manual.savedLogin, true, JSON.stringify(manual));
  assert.equal(manual.error.messageId, 'loginCollectionsIncomplete');
  const remote = await bw.api(api, '/ciphers/' + item.id);
  assert.deepEqual(remote.collectionIds, [collectionId]);
  assert.equal((await bw.decryptLogin(remote, currentProfile, key, 'review')).username, 'manual organization edit');
  const cached = (await disk.get('integration:c:' + item.id))['integration:c:' + item.id];
  assert.deepEqual(cached.collectionIds, remote.collectionIds, 'the manual save caches the server collection after the 404');

  const cloudSession = { server: 'https://vault.bitwarden.com', tokens: { access: api.tokens.access } };
  const requests = [];
  const localFetch = globalThis.fetch;
  globalThis.fetch = async (input, options) => {
    const url = new URL(input);
    assert.equal(url.origin, 'https://api.bitwarden.com');
    assert.equal(options.headers.Authorization, 'Bearer ' + api.tokens.access);
    if (url.pathname === '/config') {
      requests.push([options.method, url.pathname]);
      return Response.json({ version: '2026.11.1', gitHash: '594bc2ee25617001ac0c0420060f8fc5cc723b29' });
    }
    const response = await localFetch(bw.urls(api.server).api + url.pathname, options);
    requests.push([options.method, url.pathname, JSON.parse(options.body), response.status]);
    return response;
  };
  try {
    const assign = (raw, desired, from) => applyLoginCollections({ local: disk, accountId: acct.id, key,
      server: cloudSession, raw, assignment: { collections: [desired], originalCollections: [from] }, authorize: async () => true });
    const forward = await assign(remote, collection.id, collectionId);
    assert.deepEqual(bw.cipherCollectionIds(forward.raw), [collection.id]);
    const back = await assign(forward.raw, collectionId, collection.id);
    assert.deepEqual(bw.cipherCollectionIds(back.raw), [collectionId]);
    const route = `/ciphers/${item.id}/collections_v2`;
    assert.deepEqual(requests, [['GET', '/config'], ['PUT', route, { collectionIds: [collection.id] }, 200],
      ['PUT', route, { collectionIds: [collectionId] }, 200]]);
  } finally { globalThis.fetch = localFetch; }
  assert.deepEqual((await bw.api(api, '/sync')).ciphers.find(cipher => cipher.id === item.id).collectionIds, [collectionId]);
  await bw.deleteCipher(api, unchangedCollection.id);

  const personal = await bw.saveCipher(api, key, null, { ...review, name: 'Move to organization', notes: 'Move this', uris: [site] });
  const moved = await write({ organizationId, collectionIds: [collectionId] }, personal);
  assert.equal(moved.organizationId, organizationId);
  assert.notEqual(bw.b64(await bw.decrypt(moved.key, ownerKey)), bw.b64(key));
  assert.equal((await bw.decryptLogin(moved, currentProfile, key, 'review')).notes, 'Move this');
  await bw.deleteCipher(api, moved.id);
  console.log('Vaultwarden organization create/share and collection routing for both official SDKs ok');
}
