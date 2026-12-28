import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as bw from '../platform/bitwarden.js';
import { cipherPlacement, totpTarget } from '../vault/cache.js';
import { openCipherBlob, sealCipherBlob } from '../vault/cipher-blob.js';
import { saveManualLogin } from '../vault/manual-login-save.js';
import { account, commitFixture, original, profile, site, userKey } from './pending-saves/fixtures.mjs';

const seed = 'JBSWY3DPEHPK3PXP';
const code = { addTotp: true, totp: 'otpauth://totp/Example:user?secret=' + seed + '&digits=7&period=45' };
const expected = 'otpauth://totp/TOTP?secret=' + seed + '&digits=7&period=45';
const login = { name: ' Example ', username: 'login user', password: 'login password', notes: 'login notes',
  uris: [site], totp: seed, review: { favorite: true, uris: [{ uri: site, match: 3 }],
    fields: [{ name: 'Team', value: 'Development', type: 0, linkedId: null }] } };
const request = { accountId: account.id, server: account.server, protectedKey: account.protectedKey };
const slot = 'work:c:' + original.id;
const summary = raw => ({ a: account.id, id: raw.id, rev: raw.revisionDate, reprompt: raw.reprompt === 1,
  viewPassword: raw.viewPassword });

async function guard(disk, raw) {
  const target = await totpTarget(disk, summary(raw)); // A legacy summary has no URI stamp.
  assert.ok(target.uriStamp && !target.key && !target.password);
  return { ...summary(raw), uriStamp: target.uriStamp, placement: cipherPlacement(target.raw), raw: { edit: raw.edit } };
}

const realFetch = globalThis.fetch, writes = [];
try {
  globalThis.fetch = async (url, { method, body }) => {
    const sent = JSON.parse(body), id = method === 'PUT' ? url.split('/').at(-1) : crypto.randomUUID();
    assert.equal(url, account.server + '/api/ciphers' + (method === 'PUT' ? '/' + id : ''));
    assert.ok(!body.includes(seed));
    writes.push({ id, method, sent });
    return Response.json({ ...sent, id, edit: true, creationDate: original.creationDate,
      revisionDate: '2026-12-01T00:00:00Z' });
  };

  {
    const { disk, memory } = commitFixture();
    const save = value => saveManualLogin(disk, memory, { ...request, value });
    for (const value of [code, { ...code, name: 'Example', username: '' }, { ...login, addTotp: true }]) {
      assert.equal((await save(value)).error.messageId, 'loginUnavailable');
      assert.equal((await saveManualLogin(disk, memory, { ...request, item: null, value })).ok, false);
    }
    assert.equal((await save({ ...login, name: ' ' })).ok, false);
    assert.equal((await save({ ...login, totp: 'invalid!' })).error.messageId, 'invalidTotpSecret');
    assert.equal((await save({ ...login, totp: code.totp })).error.messageId, 'unsupportedTotpDigits');
    assert.equal((await save({ ...login, totp: 'steam://' + seed.toLowerCase() })).error.messageId, 'invalidTotpSecret');
    assert.equal(writes.length, 0, 'binding without a target cannot create a login, even with a full draft');

    for (const totp of [seed, 'steam://' + seed, expected]) {
      assert.deepEqual(await save({ ...login, totp }), { ok: true });
      const { id, method } = writes.at(-1);
      assert.equal(method, 'POST');
      const key = 'work:c:' + id;
      const item = await bw.decryptLogin((await disk.get(key))[key], profile, userKey, 'review');
      assert.equal(item.name, login.name.trim());
      for (const name of ['username', 'password', 'notes', 'uris']) assert.deepEqual(item[name], login[name]);
      assert.equal(item.totp, totp);
      assert.deepEqual(item.m, [3]);
      assert.equal(item.favorite, true);
      assert.deepEqual(item.fields, login.review.fields);
      const cached = (await memory.get('work:summary8'))['work:summary8'];
      assert.ok(JSON.parse(cached).find(row => row.id === id).hasTotp && !cached.includes(seed));
    }
  }

  {
    const count = writes.length;
    const { disk, memory } = commitFixture(true);
    const old = { ...original, favorite: true, folderId: crypto.randomUUID(),
      passwordHistory: [{ password: await bw.encrypt('older', userKey), lastUsedDate: original.creationDate }],
      login: { ...original.login, autofillOnPageLoad: false, httpAuthenticationEnabled: true,
        passwordRevisionDate: original.revisionDate, uris: [1, 3].map(match => ({ ...original.login.uris[0], match })) } };
    await disk.set({ [slot]: old });
    const item = await guard(disk, old);
    const save = (value = code) => saveManualLogin(disk, memory, { ...request, item, value });
    assert.equal((await save({ ...code, totp: 'invalid!' })).error.messageId, 'invalidTotpSecret');
    assert.equal((await save({ ...login, totp: expected })).error.messageId, 'unsupportedTotpDigits',
      'ordinary edits retain the existing validation for changed keys');
    for (const extra of [{ review: { favorite: false } }, { password: '' }, { partial: true }, { name: 'Rename' }])
      assert.equal((await save({ ...code, ...extra })).ok, false);
    const results = await Promise.all([save(), save()]);
    assert.deepEqual(results[0], { ok: true });
    assert.equal(results[1].error.messageId, 'loginChanged');
    assert.equal(writes.length, count + 1);
    assert.equal(writes.at(-1).method, 'PUT');
    const raw = (await disk.get(slot))[slot];
    const after = await bw.decryptLogin(raw, profile, userKey, 'review');
    assert.equal(after.totp, expected);
    const before = await bw.decryptLogin(old, profile, userKey, 'review');
    for (const field of ['name', 'username', 'password', 'notes', 'fields', 'uris', 'm', 'favorite', 'reprompt', 'folderId',
      'autofillOnPageLoad', 'httpAuthenticationEnabled']) assert.deepEqual(after[field], before[field], field);
    assert.equal(Date.parse(after.passwordRevisionDate), Date.parse(before.passwordRevisionDate));
    assert.equal(new TextDecoder().decode(await bw.decrypt(raw.passwordHistory[0].password, after.key)), 'older');
    const current = await guard(disk, raw);
    const add = () => saveManualLogin(disk, memory, { ...request, item: current, value: code });
    assert.equal((await add()).error.messageId, 'codesAlreadySet');
    assert.equal(writes.length, count + 1);
    delete raw.login.totp;
    await disk.set({ [slot]: raw });
    assert.deepEqual(await add(), { ok: true });
    const sent = writes.at(-1).sent;
    const { totp, ...unchanged } = sent.login;
    assert.ok(totp);
    assert.deepEqual(unchanged, raw.login, 'a keyed login retains existing ciphertext and URI checksums');
    for (const field of ['name', 'notes', 'fields', 'passwordHistory', 'key']) assert.deepEqual(sent[field], raw[field]);
  }

  {
    // An authenticated blob can contain fields with no corresponding editor control.
    const { cipher, modern } = JSON.parse(await readFile(new URL('./cipher-blob-fixture.json', import.meta.url)));
    const key = bw.unb64(modern.key), v2 = { securityVersion: 2, requireUriChecksums: true };
    const raw = { ...cipher, key: modern.itemKey };
    const item = await bw.decryptLogin(raw, v2, key, 'review');
    const open = data => openCipherBlob(JSON.parse(data), item.key, bw.decrypt, bw.unb64, 'login');
    const content = await open(raw.data);
    delete content.typeData.totp;
    raw.data = await sealCipherBlob(content, item.key, bw.wrapVaultKey, bw.b64);
    const { disk, memory } = commitFixture();
    await disk.set({ 'work:profile': v2, 'work:ids': [raw.id], ['work:c:' + raw.id]: raw });
    await memory.set({ 'work:key': modern.key });
    const result = await saveManualLogin(disk, memory, { ...request, item: await guard(disk, raw), value: code });
    assert.deepEqual(result, { ok: true });
    const saved = writes.at(-1).sent;
    assert.ok(!saved.login);
    content.typeData.totp = expected;
    assert.deepEqual(await open(saved.data), content);
  }

  const count = writes.length;
  for (const delta of [{ edit: false }, { viewPassword: false }, { reprompt: 0 }, { folderId: crypto.randomUUID() },
    { partialData: 'restricted' }, { login: { ...original.login, uris: [] } }, { revisionDate: original.creationDate }]) {
    const { disk, memory } = commitFixture(true);
    const item = await guard(disk, original);
    const changed = { ...original, ...delta };
    await disk.set({ [slot]: changed });
    if (changed.edit === false || changed.viewPassword === false)
      await assert.rejects(totpTarget(disk, summary(changed)), { messageId: 'readOnlyLogin' });
    assert.equal((await saveManualLogin(disk, memory, { ...request, item, value: code })).ok, false);
  }
  for (const lock of [true, false]) {
    const { disk, memory } = commitFixture(true);
    const item = await guard(disk, original);
    const read = memory.get;
    let reads = 0;
    memory.get = async keys => {
      if (keys === 'work:key' && ++reads === 2) {
        if (lock) await memory.remove(keys);
        else await disk.set({ [slot]: { ...original, login: { ...original.login, totp: await bw.encrypt(seed, userKey) } } });
      }
      return read(keys);
    };
    const response = await saveManualLogin(disk, memory, { ...request, item, value: code });
    assert.equal(response.error.messageId, lock ? 'vaultClosedDuringSave' : 'loginChanged');
  }
  {
    const { disk, memory } = commitFixture(true);
    await disk.set({ 'work:profile': { requireUriChecksums: true } });
    const item = await guard(disk, original);
    const result = await saveManualLogin(disk, memory, { ...request, item, value: code });
    assert.equal(result.error.messageId, 'vaultUnsupportedEdit', 'never sign or silently drop unverified legacy URLs');
    const policy = { allowPersonal: false, organizations: [], folders: [], collections: [] };
    await disk.set({ 'work:loginOptions': await bw.encrypt(JSON.stringify(policy), userKey) });
    assert.equal((await saveManualLogin(disk, memory, { ...request, value: login })).error.messageId, 'invalidLoginLocation');
  }
  assert.equal(writes.length, count, 'a lock, changed permissions or newly added secret blocks submission');

  for (const missing of ['totp', 'uris']) {
    const { disk, memory } = commitFixture(true);
    const item = await guard(disk, original);
    globalThis.fetch = async (_url, options) => {
      const sent = JSON.parse(options.body);
      delete sent.login[missing];
      return Response.json({ ...original, ...sent, revisionDate: '2026-12-01T00:00:00Z' });
    };
    const result = await saveManualLogin(disk, memory, { ...request, item, value: code });
    assert.equal(result.error.messageId, 'loginSaveUnconfirmed');
    assert.deepEqual((await disk.get(slot))[slot], original, 'an incomplete reply does not replace the cache');
  }
} finally { globalThis.fetch = realFetch; }

console.log('Full login creation, guarded TOTP addition and encrypted field preservation checks passed');
