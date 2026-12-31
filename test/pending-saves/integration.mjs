import assert from 'node:assert/strict';
import * as bw from '../../platform/bitwarden.js';
import { commitPendingSave } from '../../vault/pending-login-save.js';
import { saveManualLogin } from '../../vault/manual-login-save.js';
import { createFolder } from '../../vault/folder-save.js';
import { cipherPlacement } from '../../vault/cache.js';
import { encryptedLoginOptions, readLoginOptions } from '../../vault/login-options.js';
import { advanced, review, site, storage } from './fixtures.mjs';

// Called by the integration runner with a disposable account/organization.
export async function integrationPendingReview(api, credentials, organizationId, collectionId, ownerKey) {
  const key = credentials.userKey, acct = { id: 'integration', server: api.server, tokens: api.tokens, protectedKey: credentials.protectedKey };
  const disk = storage({ accounts: [acct] }), mem = storage({ 'integration:key': bw.b64(key) });
  const createdFolder = await createFolder(disk, mem, { accountId: acct.id, server: acct.server,
    protectedKey: acct.protectedKey, name: 'Review folder' });
  assert.equal(createdFolder.ok, true, JSON.stringify(createdFolder.error));
  const [folder] = (await readLoginOptions(disk, acct.id, key)).folders;
  assert.deepEqual(folder, { id: createdFolder.folderId, name: 'Review folder' });
  const collection = await bw.api(api, '/organizations/' + organizationId + '/collections', 'POST', {
    name: await bw.encrypt('Review collection', ownerKey), groups: [], users: [] });
  const synced = await bw.api(api, '/sync'), currentProfile = { ...synced.profile, requireUriChecksums: bw.requiresUriChecksums(synced.profile) };
  const options = await encryptedLoginOptions(synced, key);
  await disk.set({ 'integration:profile': currentProfile, 'integration:loginOptions': options });
  const catalog = await readLoginOptions(disk, acct.id, key);
  assert.ok(catalog.collections.some(c => c.id === collection.id && !c.readOnly));
  assert.ok(catalog.folders.some(f => f.id === folder.id && f.name === 'Review folder'));
  async function write(draft, before) {
    const id = crypto.randomUUID();
    const offer = { kind: before ? 'update' : 'add', origin: 'https://login.example', url: site, accountIds: [acct.id],
      ...(before && { a: acct.id, id: before.id, rev: before.revisionDate, uriStamp: await bw.uriSourceStamp(before, currentProfile) }) };
    if (before) await disk.set({ ['integration:c:' + before.id]: before });
    await mem.set({ saveQueue: [id], ['save:' + id]: offer });
    const reply = await commitPendingSave(disk, mem, { id, server: acct.server, protectedKey: acct.protectedKey,
      draft: { ...review, accountId: acct.id, ...draft } });
    return { reply, id };
  }
  async function readback(before) {
    const result = await bw.api(api, '/sync');
    return result.ciphers.find(cipher => !cipher.deletedDate && (before ? cipher.id === before.id : !synced.ciphers.some(old => old.id === cipher.id)));
  }

  async function observeAssignment(before, desired, operation) {
    const base = new URL(bw.urls(api.server).api), path = '/ciphers/' + before.id, calls = [];
    const localFetch = globalThis.fetch;
    try {
      globalThis.fetch = async (input, options) => {
        const url = new URL(input);
        assert.equal(url.origin, base.origin);
        assert.equal(options.headers.Authorization, 'Bearer ' + api.tokens.access);
        const response = await localFetch(input, options);
        if (options.method !== 'GET') calls.push({ method: options.method, path: url.pathname.slice(base.pathname.length),
          body: JSON.parse(options.body), status: response.status });
        return response;
      };
      const result = await operation();
      assert.deepEqual(calls.map(c => [c.method, c.path]), [['PUT', path], ['PUT', path + '/shared-folders_v2']]);
      assert.equal(calls[0].status, 200);
      assert.deepEqual(calls[1].body, { sharedFolderIds: [desired] });
      const supported = calls[1].status === 200;
      if (supported) assert.deepEqual(result.reply, { ok: true });
      else {
        assert.equal(calls[1].status, 404);
        assert.equal(result.reply.ok, false);
      }
      return { ...result, supported };
    } finally { globalThis.fetch = localFetch; }
  }
  const extra = { ...advanced, accountId: acct.id, reprompt: false, folderId: folder.id, organizationId, collectionIds: [collectionId] };
  assert.deepEqual((await write(extra)).reply, { ok: true });
  const created = await readback();
  const checked = await bw.decryptLogin(created, currentProfile, key, 'review');
  for (const field of ['organizationId','collectionIds','folderId','favorite','autofillOnPageLoad','httpAuthenticationEnabled','notes','totp','fields'])
    assert.deepEqual(checked[field], extra[field], field);
  assert.deepEqual(checked.m, [1,4,5]);
  const pending = await observeAssignment(created, collection.id,
    () => write({ collectionIds: [collection.id], notes: 'Updated notes' }, created));
  const reassigned = await readback(created);
  assert.deepEqual(bw.cipherCollectionIds(reassigned), [pending.supported ? collection.id : collectionId]);
  if (!pending.supported) {
    assert.equal(pending.reply.error.messageId, 'loginCollectionsIncomplete');
    assert.match(pending.reply.error.messageArgs[0], /404/);
    const slot = 'save:' + pending.id;
    const state = await mem.get([slot, 'saveQueue']);
    assert.equal(state[slot], undefined, 'a completed edit cannot be replayed after assignment fails');
    assert.ok(!state.saveQueue?.includes(pending.id));
    const saved = (await disk.get('integration:c:' + created.id))['integration:c:' + created.id];
    assert.equal(saved.revisionDate, reassigned.revisionDate, 'the first write remains in the local cache');
  }
  const item = await bw.decryptLogin(reassigned, currentProfile, key, 'review');
  assert.equal(item.notes, 'Updated notes');
  await disk.set({ ['integration:c:' + item.id]: reassigned });
  const desired = pending.supported ? collectionId : collection.id;
  const manual = await observeAssignment(reassigned, desired, async () => ({
    reply: await saveManualLogin(disk, mem, { accountId: acct.id, server: acct.server, protectedKey: acct.protectedKey,
      item: { id: item.id, rev: item.rev, uriStamp: item.uriStamp, reprompt: item.reprompt, viewPassword: item.viewPassword,
        raw: { edit: reassigned.edit }, placement: cipherPlacement(reassigned) },
      value: { name: item.name, username: 'manual organization edit', password: item.password, totp: item.totp, notes: item.notes,
        uris: item.uris, review: { collectionIds: [desired] } } }),
  }));
  assert.equal(manual.supported, pending.supported);
  if (!manual.supported) {
    assert.equal(manual.reply.savedLogin, true);
    assert.equal(manual.reply.error.messageId, 'loginCollectionsIncomplete');
    assert.match(manual.reply.error.messageArgs[0], /404/);
  }
  const remote = await bw.api(api, '/ciphers/' + item.id);
  assert.deepEqual(bw.cipherCollectionIds(remote), [collectionId]);
  assert.equal((await bw.decryptLogin(remote, currentProfile, key, 'review')).username, 'manual organization edit');
  const cached = (await disk.get('integration:c:' + item.id))['integration:c:' + item.id];
  assert.deepEqual(bw.cipherCollectionIds(cached), bw.cipherCollectionIds(remote));
  assert.deepEqual(bw.cipherCollectionIds(await readback(created)), [collectionId]);
  await bw.deleteCipher(api, reassigned.id);

  const personal = await bw.saveCipher(api, key, null, { ...review, name: 'Move to organization', notes: 'Move this', uris: [site] });
  assert.deepEqual((await write({ organizationId, collectionIds: [collectionId] }, personal)).reply, { ok: true });
  const moved = await readback(personal);
  assert.equal(moved.organizationId, organizationId);
  assert.notEqual(bw.b64(await bw.decrypt(moved.key, ownerKey)), bw.b64(key));
  assert.equal((await bw.decryptLogin(moved, currentProfile, key, 'review')).notes, 'Move this');
  await bw.deleteCipher(api, moved.id);
  console.log('Vaultwarden organization create/share and official collection assignment checks ok (HTTP ' + (pending.supported ? 200 : 404) + ')');
}
