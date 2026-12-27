import assert from 'node:assert/strict';
import * as bw from '../../platform/bitwarden.js';
import { updatePendingDraft } from '../../vault/pending-saves.js';
import { saveManualLogin } from '../../vault/manual-login-save.js';
import { cipherPlacement } from '../../vault/cache.js';
import { encryptedLoginOptions, readLoginOptions } from '../../vault/login-options.js';
import { account, advanced, commitFixture, original, request, review, userKey, wrapping } from './fixtures.mjs';
import { checkCollectionRoutes } from './collection-routes.mjs';

export async function checkOrganizationSaves() {
  const realFetch = globalThis.fetch;
  const { organizationId: org, folderId: folder, collectionIds: [one] } = advanced;
  const two = crypto.randomUUID(), orgItem = crypto.randomUUID();
  const revisionDate = n => new Date(Date.UTC(2026, 10, n)).toISOString();
  const rsa = await crypto.subtle.generateKey({ name: 'RSA-OAEP', hash: 'SHA-1', modulusLength: 2048, publicExponent: Uint8Array.of(1,0,1) },
    true, ['encrypt', 'decrypt']);
  const orgKey = crypto.getRandomValues(new Uint8Array(64));
  const orgProfile = { requireUriChecksums: false, privateKey: await bw.encrypt(new Uint8Array(await crypto.subtle.exportKey('pkcs8', rsa.privateKey)), userKey),
    organizations: [{ id: org, name: 'Team', status: 2, enabled: true, type: 2,
      key: '4.' + bw.b64(await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, rsa.publicKey, orgKey)) }] };
  const sync = { profile: orgProfile, folders: [{ id: folder, name: await bw.encrypt('Projects', userKey) }],
    collections: await Promise.all([one,two,'locked'].map(async id => ({ id, name: await bw.encrypt(id, orgKey), organizationId: org,
      readOnly: id === 'locked', object: 'collectionDetails' }))) };
  const catalog = await encryptedLoginOptions(sync, userKey);
  assert.ok(!catalog.includes('Projects'));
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
    let remote, revision = 0, rejectAssignment = false, restrictAssignment = false;
    const calls = [];
    globalThis.fetch = async (url, opts) => {
      const path = new URL(url).pathname, body = opts.body && JSON.parse(opts.body);
      calls.push(opts.method + ' ' + path);
      if (path === '/api/config') return Response.json({ version: 'next', gitHash: 'next' });
      assert.notEqual(opts.method, 'GET', 'the SDK uses the collection write response as the updated cipher');
      if (path.endsWith('/shared-folders_v2')) {
        assert.deepEqual(Object.keys(body), ['sharedFolderIds']);
        if (rejectAssignment) { rejectAssignment = false; return Response.json({}, { status: 404 }); }
        if (restrictAssignment) return Response.json({ cipher: { id: remote.id, type: 1, creationDate: original.creationDate, revisionDate: revisionDate(++revision), partialData: 'gated' } });
        const { collectionIds, ...previous } = remote;
        remote = { ...previous, sharedFolderIds: body.sharedFolderIds, revisionDate: revisionDate(++revision) };
        return Response.json({ cipher: remote, unavailable: false });
      }
      const payload = body.cipher || body;
      const id = opts.method === 'PUT' ? path.split('/')[3] : orgItem;
      const previous = remote?.id === id ? remote : undefined;
      remote = { ...previous, ...payload, id, edit: true, creationDate: original.creationDate, revisionDate: revisionDate(++revision),
        collectionIds: body.collectionIds || previous?.collectionIds };
      return Response.json(remote);
    };
    const orgAdd = await orgFixture();
    const opts = await readLoginOptions(orgAdd.disk, account.id, userKey);
    assert.deepEqual(opts.folders, [{ id: folder, name: 'Projects' }]);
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

    const readOnly = { ...remote, edit: false, permissions: { delete: false, restore: false }, viewPassword: false };
    const filing = await orgFixture(readOnly);
    const filingRequest = { accountId: account.id, server: account.server, protectedKey: account.protectedKey,
      item: { id: readOnly.id, rev: readOnly.revisionDate, raw: { edit: false }, reprompt: true, viewPassword: false,
        uriStamp: await bw.uriSourceStamp(readOnly, orgProfile), placement: cipherPlacement(readOnly) },
      value: { partial: true, review: { folderId: null, favorite: false } } };
    const orgFetch = globalThis.fetch;
    try {
      let dispatched = 0;
      globalThis.fetch = async (url, options) => {
        dispatched++;
        assert.equal(new URL(url).pathname, '/api/ciphers/' + orgItem + '/partial');
        assert.equal(options.method, 'PUT');
        assert.deepEqual(JSON.parse(options.body), { favorite: false });
        const { collectionIds, ...response } = readOnly;
        return Response.json({ ...response, revisionDate: revisionDate(++revision), favorite: false, folderId: null });
      };
      for (const review of [{ ...filingRequest.value.review, notes: 'changed' }, { favorite: false, folderId: 'unknown' }]) {
        assert.equal((await saveManualLogin(filing.disk, filing.memory, { ...filingRequest, value: { partial: true, review } })).ok, false);
      }
      assert.equal(dispatched, 0);
      assert.deepEqual(await saveManualLogin(filing.disk, filing.memory, filingRequest), { ok: true });
      const saved = (await filing.disk.get('work:c:' + orgItem))['work:c:' + orgItem];
      assert.deepEqual(saved.collectionIds, [one]);
      assert.equal(saved.viewPassword, false);
      assert.equal(saved.favorite, false);
      assert.deepEqual(saved.login, readOnly.login);
      assert.equal(dispatched, 1);
    } finally { globalThis.fetch = orgFetch; }

    const passkeyCreated = '2026-05-12T10:00:00.000Z';
    const credential = { keyValue: 'private passkey', keyType: 'public-key', keyAlgorithm: 'ECDSA', keyCurve: 'P-256',
      rpId: 'example.test', credentialId: crypto.randomUUID(), counter: '0', discoverable: 'true' };
    const encrypted = await Promise.all(Object.entries(credential).map(async ([k, v]) => [k, await bw.encrypt(v, userKey)]));
    const details = { ...original, login: { ...original.login, fido2Credentials: [{ ...Object.fromEntries(encrypted), creationDate: passkeyCreated }] },
      passwordHistory: [{ password: await bw.encrypt('older', userKey), lastUsedDate: original.creationDate }] };
    const move = await orgFixture(details);
    const verify = { ...request, verificationKey: bw.b64(wrapping) };
    assert.deepEqual(await move.save({ ...verify, draft: { ...review, organizationId: org, collectionIds: [one] } }), { ok: true });
    assert.equal(calls.at(-1), 'PUT /api/ciphers/' + original.id + '/share');
    item = await bw.decryptLogin(remote, orgProfile, userKey, 'review');
    assert.equal(item.organizationId, org);
    assert.equal(remote.login.fido2Credentials[0].creationDate, '2026-05-12T10:00:00+00:00');
    assert.equal(item.passkeyCreatedAt, passkeyCreated);
    assert.equal(item.passkeys, undefined, 'the review does not load private passkey fields');
    assert.notEqual(bw.b64(await bw.decrypt(remote.key, orgKey)), bw.b64(userKey), 'a transfer must never give the organization the personal vault key');
    assert.equal(new TextDecoder().decode(await bw.decrypt(remote.login.fido2Credentials[0].keyValue, item.key)), 'private passkey');
    assert.equal(new TextDecoder().decode(await bw.decrypt(remote.passwordHistory[1].password, item.key)), 'older');

    const editOrg = await orgFixture(remote);
    const change = { ...verify, draft: { ...review, collectionIds: [two], removePasskey: true, uris: [], notes: 'changed' } };
    rejectAssignment = true;
    const rejected = await editOrg.save(change);
    assert.equal(rejected.ok, false);
    assert.equal(rejected.error.messageId, 'loginCollectionsIncomplete');
    assert.deepEqual(bw.cipherCollectionIds(remote), [one]);
    assert.ok(calls.at(-1).endsWith('/shared-folders_v2'), JSON.stringify(rejected));
    assert.equal((await editOrg.memory.get('save:review'))['save:review'], undefined);
    assert.equal((await editOrg.disk.get('work:c:' + original.id))['work:c:' + original.id].revisionDate, remote.revisionDate);
    assert.equal((await editOrg.save(change)).ok, false);
    assert.equal(calls.filter(call => call.endsWith('/shared-folders_v2')).length, 1, 'no assignment-only retry');
    const reviewedAgain = await orgFixture(remote);
    assert.deepEqual(await reviewedAgain.save(change), { ok: true });
    assert.deepEqual(calls.slice(-2), ['PUT /api/ciphers/' + original.id, 'PUT /api/ciphers/' + original.id + '/shared-folders_v2']);
    assert.deepEqual(remote.sharedFolderIds, [two]);
    item = await bw.decryptLogin(remote, orgProfile, userKey, 'review');
    assert.deepEqual(item.uris, []);
    assert.equal(item.hasPasskey, false);
    assert.equal(item.notes, 'changed');
    const gated = await orgFixture(remote);
    restrictAssignment = true;
    assert.deepEqual(await gated.save({ ...verify, draft: { ...review, collectionIds: [one] } }), { ok: true });
    assert.equal((await gated.disk.get('work:c:' + original.id))['work:c:' + original.id], undefined);
    const partial = { ...remote, partialData: 'gated' };
    assert.deepEqual(await bw.listVault({ profile: orgProfile, ciphers: [partial] }, userKey), []);
    await assert.rejects(bw.decryptLogin(partial, orgProfile, userKey), { messageId: 'loginIncomplete' });
    const restricted = await orgFixture({ ...details, permissions: { share: false } });
    assert.equal((await restricted.save({ ...verify, draft: { ...review, organizationId: org, collectionIds: [one] } })).ok, false);

    // The browser sends both writes to the admin routes for an unassigned
    // organization item. Their mini responses omit the user's filing fields.
    const unassigned = { ...remote, object: 'cipherDetails', edit: true, viewPassword: true, sharedFolderIds: [], permissions: { delete: false, restore: false } };
    const first = '/api/ciphers/' + original.id + '/admin', second = '/api/ciphers/' + original.id + '/shared-folders-admin';
    for (const outcome of ['saved', 'forbidden', 'mismatch', 'restricted', 'readonly', 'assignment-failed']) {
      const fixture = await orgFixture(unassigned);
      const paths = [];
      let mini;
      globalThis.fetch = async (url, options) => {
        const path = new URL(url).pathname;
        paths.push(path);
        assert.equal(options.method, 'PUT');
        const body = JSON.parse(options.body);
        if (path === first) {
          if (outcome === 'forbidden') return Response.json({}, { status: 403 });
          const { folderId, favorite, ...fields } = body;
          mini = { ...fields, id: original.id, object: 'cipherMini', creationDate: original.creationDate, revisionDate: revisionDate(++revision),
            ...(outcome === 'restricted' && { partialData: '{}' }),
            ...(outcome === 'readonly' && { edit: false }),
            ...(outcome === 'mismatch' && { organizationId: crypto.randomUUID() }) };
          return Response.json(mini);
        }
        assert.equal(path, second);
        if (outcome === 'assignment-failed') return Response.json({}, { status: 409 });
        assert.deepEqual(body, { sharedFolderIds: [two] });
        return Response.json({ ...mini, object: 'cipherMiniDetails', sharedFolderIds: body.sharedFolderIds });
      };
      const saved = await fixture.save(change);
      assert.equal(saved.ok, outcome === 'saved', outcome);
      if (outcome === 'assignment-failed') {
        assert.equal(saved.error.messageId, 'loginCollectionsIncomplete');
        assert.equal((await fixture.save(change)).ok, false);
      }
      assert.deepEqual(paths, saved.ok || outcome === 'assignment-failed' ? [first, second] : [first]);
      const record = (await fixture.disk.get('work:c:' + original.id))['work:c:' + original.id];
      if (outcome === 'restricted') { assert.equal(record, undefined); continue; }
      assert.deepEqual(bw.cipherCollectionIds(record), saved.ok ? [two] : []);
      assert.deepEqual(record.permissions, unassigned.permissions);
      assert.equal(record.viewPassword, true);
      assert.equal(record.edit, outcome !== 'readonly');
    }
  } finally { globalThis.fetch = realFetch; }
  console.log('advanced login fields, encrypted folders, organization creation, sharing and collection recovery checks ok');

  await checkCollectionRoutes(catalog, userKey, org, one, two);
}
