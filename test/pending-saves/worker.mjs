import assert from 'node:assert/strict';
import * as bw from '../../platform/bitwarden.js';
import { saveManualLogin } from '../../vault/manual-login-save.js';
import { cacheSavedCipher, cipherPlacement, vaultItemIsCurrent } from '../../vault/cache.js';
import { account, commitFixture, original, profile, request, review, site, stamp, storage, userKey, wrapping } from './fixtures.mjs';

export async function checkWorkerSaves() {
  const oldProfileDisk = storage({ 'work:profile': { privateKey: '' } }), oldProfileSession = storage();
  const [strictSummary] = await cacheSavedCipher(oldProfileDisk, oldProfileSession, 'work', userKey, original);
  assert.deepEqual(strictSummary.uris, [], 'save responses cannot introduce unchecked URLs for a legacy offline profile');
  assert.ok(await vaultItemIsCurrent(oldProfileDisk, strictSummary), 'cached saves and reads apply the same legacy URI policy');

  const realFetch = globalThis.fetch;
  {
    const { disk, memory } = commitFixture(true), slot = 'work:c:' + original.id;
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
    const tokens = { access: 'h.' + btoa(JSON.stringify({ sub: 'user', exp: Math.floor(Date.now() / 1000) + 3600 })) + '.s' };
    await disk.set({ accounts: [{ ...account, server, tokens }] });
    globalThis.fetch = async (_url, options) => {
      if (options.method === 'PUT') {
        const sent = JSON.parse(options.body), login = sent.data ? remote.login : sent.login;
        remote = { ...remote, ...sent, login, data: wireData(login), revisionDate: '2026-12-01T00:00:00Z' };
      }
      return Response.json(remote);
    };
    try {
      assert.deepEqual(await saveManualLogin(disk, memory, { accountId: account.id, server, protectedKey: account.protectedKey,
        item: selected, value }), { ok: true }, 'a successful cloud edit must be confirmed with the new values');
      const readBack = await bw.api({ server, tokens }, '/ciphers/' + original.id + '/details');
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
      return Response.json({ ...original, ...JSON.parse(options.body), revisionDate: '2026-12-02T00:00:00Z' });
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
      const raw = (await disk.get('work:c:' + original.id))['work:c:' + original.id];
      assert.equal((await bw.decryptLogin(raw, profile, userKey)).password, 'updated');
      assert.equal(JSON.parse((await memory.get('work:summary8'))['work:summary8'])[0].username, 'manual');
      globalThis.fetch = async () => new Response(null, { status: 204 });
      assert.equal((await save({ item: null })).error.messageId, 'loginSaveUnconfirmed');
    } finally { globalThis.fetch = realFetch; }
  }
  const created = crypto.randomUUID();
  let writes = [], rejectCache = false;
  try {
    globalThis.fetch = async (url, options) => {
      assert.ok(url.startsWith(account.server + '/api/ciphers'));
      writes.push(options);
      return Response.json({ ...JSON.parse(options.body), id: options.method === 'PUT' ? original.id : created,
        edit: true, creationDate: original.creationDate, revisionDate: '2026-12-03T00:00:00Z' });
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
    let raw = (await add.disk.get('work:c:' + created))['work:c:' + created];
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
    raw = (await edit.disk.get('work:c:' + original.id))['work:c:' + original.id];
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
          await stale.disk.set({ ['work:c:' + original.id]: { ...original, ...delta } });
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
    assert.deepEqual(refreshed.map(item => item.id), [created, 'existing'], 'discard a session summary containing another vault and preserve the sorted disk generation');
    globalThis.fetch = async () => { writes.push('interrupted request'); throw TypeError('connection lost'); };
    assert.equal((await lostReply.save()).error.messageId, 'pendingSaveUnconfirmed');
    assert.equal((await lostReply.save()).error.messageId, 'pendingSaveUnconfirmed');
    assert.equal(writes.length, 4, 'an ambiguous response cannot replay a creation');
  } finally { globalThis.fetch = realFetch; }
  console.log('worker-confirmed saves, vault permissions and duplicate prevention checks ok');
}
