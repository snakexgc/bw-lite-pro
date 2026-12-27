import { accessFixture, routedResponse } from './auth-fixtures.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { saveManualLogin } from '../vault/manual-login-save.js';
import { typedRevision } from '../vault/typed-commit.js';
import { readItem } from '../transfer/cipher-codec.js';
import { b64, decStr, decrypt, encrypt, unb64 } from '../platform/crypto.js';
import { cipherBlob, openCipherBlob, sealCipherBlob } from '../vault/cipher-blob.js';
import { secretFields, types } from '../vault/item-types.js';
import { generateVaultSshKey } from '../vault/ssh-key.js';

const fixture = JSON.parse(await readFile(new URL('./cipher-blob-fixture.json', import.meta.url), 'utf8'));
const originalFetch = globalThis.fetch;
function store(initial) {
  const data = structuredClone(initial);
  return {
    get: async keys => Object.fromEntries([keys].flat().map(key => [key, structuredClone(data[key])])),
    set: async fields => Object.assign(data, structuredClone(fields)),
    remove: async keys => [keys].flat().forEach(key => delete data[key]),
  };
}
const account = { id: 'typed', server: 'https://vault.example', protectedKey: 'wrapped', tokens: { access: accessFixture('test@example.test', 'user') } };
const policy = { policies: [] }, prefix = account.id + ':';
try {
  for (const [version, key] of [[1, crypto.getRandomValues(new Uint8Array(64))], [2, unb64(fixture.modern.key)]]) {
    const local = store({ accounts: [account], [prefix + 'profile']: { securityVersion: version }, [prefix + 'transfer']: policy,
      [prefix + 'ids']: [], [prefix + 'catalogIds']: [] }), session = store({ [prefix + 'key']: b64(key) });
    let id, requests = [], remote;
    globalThis.fetch = async (url, opts) => {
      const body = JSON.parse(opts.body);
      const path = new URL(url).pathname, revisionDate = new Date().toISOString();
      requests.push({ path, method: opts.method, body });
      const c = { creationDate: revisionDate, ...(remote ?? {}), ...body, id, revisionDate, edit: true, viewPassword: true };
      if (path.endsWith('/partial')) Object.assign(c, { edit: false, viewPassword: remote.viewPassword, folderId: body.folderId ?? null });
      return Response.json(remote = c);
    };
    const commit = (value, item) => saveManualLogin(local, session, { accountId: account.id, protectedKey: account.protectedKey, server: account.server,
      ...(item && { item }), value });
    for (let type = 2; type <= 8; type++) {
      id = crypto.randomUUID(); remote = null;
      const tag = types[type], fields = secretFields[tag] ?? [], changes = Object.fromEntries(fields.map(name => [name, 'value_' + name]));
      const slot = prefix + 'c:' + id;
      const created = await commit({ type, name: 'Title', changes, review: { notes: 'Note', fields: [{ type: 1, name: 'PIN', value: 'old secret' }] } });
      assert.equal(created.ok, true, JSON.stringify(created));
      const raw = (await local.get(slot))[slot];
      assert.equal(requests.at(-1).path, '/api/ciphers');
      assert.equal(requests.at(-1).method, 'POST');
      assert.ok(!JSON.stringify(requests.at(-1).body).includes('value_'));
      assert.ok((await local.get(prefix + 'catalogIds'))[prefix + 'catalogIds'].includes(id));
      assert.equal(!!raw.data, version === 2);
      const plain = await readItem(raw, key);
      assert.equal(plain.name, 'Title');
      assert.deepEqual(plain[tag], type === 2 ? { type: 0 } : changes);
      const current = { id, stamp: await typedRevision(raw) };
      const updated = await commit({ type, name: 'Renamed', changes: {}, review: { favorite: true, fields: [] } }, current);
      assert.equal(updated.ok, true, JSON.stringify(updated));
      const edited = (await local.get(slot))[slot], data = await readItem(edited, key);
      assert.equal(data.name, 'Renamed');
      assert.ok(edited.key !== raw.key, 'an edit rewraps the item key');
      if (version === 1 && type === 3) assert.ok(edited.card.number !== raw.card.number, 'refresh unchanged protected fields');
      assert.deepEqual(data[tag], plain[tag]);
      assert.equal(data.passwordHistory[0].password, 'PIN: old secret');
      const count = requests.length;
      assert.equal((await commit({ type, name: 'stale', changes: {} }, current)).ok, false);
      assert.equal(requests.length, count);
      if (type === 3) {
        await local.set({ [prefix + 'transfer']: { policies: [{ type: 15, data: [3] }] } });
        assert.equal((await commit({ type, name: 'Restricted', changes: {} })).ok, false);
        assert.equal(requests.length, count);
        await local.set({ [prefix + 'transfer']: policy });
        const gated = { ...edited, partialData: '{}' };
        await local.set({ [slot]: gated });
        assert.equal((await commit({ type, name: 'Gated', changes: {} }, { id, stamp: await typedRevision(gated) })).ok, false);
        assert.equal(requests.length, count);
        const hidden = remote = { ...edited, viewPassword: false, edit: false };
        await local.set({ [slot]: hidden });
        const filed = await commit({ type, partial: true, review: { folderId: null, favorite: false } }, { id, stamp: await typedRevision(hidden) });
        assert.equal(filed.ok, true, JSON.stringify(filed));
        assert.equal(requests.at(-1).path, '/api/ciphers/' + id + '/partial');
        assert.deepEqual(requests.at(-1).body, { favorite: false });
        if (version === 1) {
          const itemKey = await decrypt(edited.key, key), future = await encrypt('future', itemKey);
          const attach = { id: 'attachment', fileName: await encrypt('attachment.txt', itemKey), key: await encrypt('file-key', itemKey) };
          const legacy = remote = { ...edited, attachments: [attach], card: { ...edited.card, futureField: future } };
          await local.set({ [slot]: legacy });
          const edit = await commit({ type, name: 'Forward compatible', changes: {} }, { id, stamp: await typedRevision(legacy) });
          assert.equal(edit.ok, true, JSON.stringify(edit));
          assert.equal(requests.at(-1).body.card.futureField, future);
          const rewrapped = requests.at(-1).body.attachments2.attachment;
          assert.ok(rewrapped.fileName !== attach.fileName && rewrapped.key !== attach.key);
          assert.equal(await decStr(rewrapped.fileName, itemKey), 'attachment.txt');
          assert.equal(await decStr(rewrapped.key, itemKey), 'file-key');
        }
      }
    }
  }
  {
    const key = unb64(fixture.modern.key), orgKey = crypto.getRandomValues(new Uint8Array(64));
    const rsa = await crypto.subtle.generateKey({ name: 'RSA-OAEP', hash: 'SHA-256', modulusLength: 2048,
      publicExponent: Uint8Array.of(1, 0, 1) }, true, ['encrypt', 'decrypt']);
    const orgId = crypto.randomUUID(), teamId = crypto.randomUUID();
    const profile = { securityVersion: 2, privateKey: await encrypt(new Uint8Array(await crypto.subtle.exportKey('pkcs8', rsa.privateKey)), key),
      organizations: [{ id: orgId, key: '3.' + b64(await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, rsa.publicKey, orgKey)) }] };
    const options = { allowPersonal: true, folders: [], organizations: [{ id: orgId }], collections: [{ id: teamId, organizationId: orgId, readOnly: false }] };
    const local = store({ accounts: [account], [prefix + 'profile']: profile, [prefix + 'loginOptions']: await encrypt(JSON.stringify(options), key),
      [prefix + 'transfer']: policy, [prefix + 'ids']: [], [prefix + 'catalogIds']: [] }), session = store({ [prefix + 'key']: b64(key) });
    const id = crypto.randomUUID(), slot = prefix + 'c:' + id, calls = [];
    globalThis.fetch = async (url, opts) => {
      const path = new URL(url.url ?? url).pathname;
      calls.push(path);
      if (path.endsWith('/delete')) return routedResponse(url, new Response(null, { status: 200 }));
      const body = JSON.parse(opts.body);
      return Response.json({ ...(body.cipher ?? body), collectionIds: body.collectionIds ?? [], id, edit: true, viewPassword: true,
        permissions: { delete: true, restore: false }, creationDate: new Date().toISOString(), revisionDate: new Date().toISOString() });
    };
    const commit = (value, item) => saveManualLogin(local, session, { accountId: account.id, protectedKey: account.protectedKey,
      server: account.server, ...(item && { item }), value });
    const guard = async raw => ({ id, stamp: await typedRevision(raw) });
    const basic = { type: 3, name: 'Card', changes: { code: '123' } };
    assert.equal((await commit(basic)).ok, true);
    const raw = (await local.get(slot))[slot], itemKey = await decrypt(raw.key, key);
    const content = await openCipherBlob(cipherBlob(raw, 'card'), itemKey, decrypt, unb64, 'card');
    content.extension = { futureVersion: 99 };
    content.typeData.unknownField = 'extra';
    const future = { ...raw, data: await sealCipherBlob(content, itemKey, encrypt, b64) };
    await local.set({ [slot]: future });
    const renamed = await commit({ ...basic, name: 'Future' }, await guard(future));
    assert.equal(renamed.ok, true, JSON.stringify(renamed));
    const modern = (await local.get(slot))[slot];
    const preserved = await openCipherBlob(cipherBlob(modern, 'card'), itemKey, decrypt, unb64, 'card');
    assert.deepEqual(preserved.extension, content.extension);
    assert.equal(preserved.typeData.unknownField, 'extra');
    const share = { ...basic, review: { organizationId: orgId, collectionIds: [teamId] } };
    const before = calls.length;
    assert.equal((await commit(share, await guard(modern))).error.messageId, 'vaultUnsupportedEdit');
    assert.equal(calls.length, before);
    await local.set({ [slot]: raw });
    const result = await commit(share, await guard(raw));
    assert.equal(result.ok, true, JSON.stringify(result));
    const shared = (await local.get(slot))[slot];
    assert.equal(calls.at(-1), '/api/ciphers/' + id + '/share');
    assert.equal((await readItem(shared, orgKey)).card.code, '123');
    const cannotTrash = { ...shared, permissions: { delete: false } };
    await local.set({ [slot]: cannotTrash });
    const trash = { type: 3, trash: true };
    assert.equal((await commit(trash, await guard(cannotTrash))).ok, false);
    assert.ok(!calls.at(-1).endsWith('/delete'));
    const removable = { ...shared, edit: false };
    await local.set({ [slot]: removable });
    assert.equal((await commit(trash, await guard(removable))).ok, true);
    assert.ok((await local.get(slot))[slot].deletedDate);
    assert.equal(calls.at(-1), '/api/ciphers/' + id + '/delete');
  }
  const ssh = await generateVaultSshKey();
  assert.match(ssh.privateKey, /^-----BEGIN OPENSSH PRIVATE KEY-----/);
  assert.match(ssh.publicKey, /^ssh-ed25519 /);
  assert.match(ssh.keyFingerprint, /^SHA256:/);
  console.log('Typed vault writes: all seven item types, structured and blob create/edit, history, attachments, partial filing, policies and stale state passed');
} finally { globalThis.fetch = originalFetch; }
