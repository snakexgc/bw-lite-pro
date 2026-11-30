import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as bw from '../bw.js';
import { cipherPlacement, readVaultIndex, vaultItemIsCurrent } from '../vault-cache.js';
import { saveManualLogin } from '../save-commit.js';

// LoginDataV1 known-answer vector from SDK 28bd625, with both keys wrapped
// using the matching official SDK's PureCrypto.wrap_symmetric_key.
// https://github.com/bitwarden/sdk-internal/blob/28bd625961c9290641f554ebec8eaa02d11e566f/crates/bitwarden-vault/src/cipher/blob/v1.rs
const { key: encoded, cipher, modern, sdkV2 } = JSON.parse(await readFile(new URL('./cipher-blob-fixture.json', import.meta.url), 'utf8'));
const key = bw.unb64(encoded);
const profile = { requireUriChecksums: true };
const [summary] = await bw.listVault({ profile, ciphers: [cipher] }, key);
assert.equal(summary.name, 'Test Login', 'the login name comes from the authenticated blob');
assert.equal(summary.username, 'testuser@example.com');
assert.deepEqual(summary.uris, ['https://example.com/login']);
assert.deepEqual(summary.m, [0]);
assert.ok(summary.hasPassword && summary.hasTotp);
assert.ok(!JSON.stringify(summary).includes('p@ssw0rd123'));
assert.equal(summary.passkeys[0].credentialId, 'credential-id-123');

const item = await bw.decryptLogin(cipher, profile, key, 'review');
assert.equal(item.password, 'p@ssw0rd123');
assert.equal(item.notes, 'Login notes');
assert.equal(item.fields[0].linkedId, 100);
assert.equal(item.hasPasskey, true);
const fill = await bw.decryptLogin(cipher, profile, key, 'fill');
assert.equal(fill.password, item.password);
assert.deepEqual(fill.fields, []);
const creds = await bw.decryptLogin(cipher, profile, key, 'passkey');
assert.equal(creds.passkeys[0].counter, '42');
const modernKey = bw.unb64(modern.key), modernCipher = { ...cipher, key: modern.itemKey };
assert.equal((await bw.decryptLogin(modernCipher, profile, modernKey, 'review')).password, item.password,
  'the official COSE-wrapped item key is usable with the migrated vault key');
assert.deepEqual(bw.vaultKeyBytes(modern.key), modernKey);

function storage(initial) {
  const values = { ...initial };
  return {
    get: async keys => Object.fromEntries([keys].flat().map(key => [key, values[key]])),
    set: async entries => Object.assign(values, structuredClone(entries)),
    remove: async keys => [keys].flat().forEach(key => delete values[key]),
  };
}

const realFetch = globalThis.fetch;
{
  // Public SDK test vector from the v2026.11.0 browser extension's pinned SDK.
  // https://github.com/bitwarden/sdk-internal/blob/5b7fbb413cf0eff108b0abdbc22607945cc36d8b/test-vectors/users/v2-pbkdf2-blob.json
  const { email, password, iterations, salt, wrappedKey, passwordHash, userKey, userKeyId } = sdkV2;
  const kdf = { KdfType: 0, Iterations: iterations };
  let authSalt = salt, authIterations = iterations;
  try {
    globalThis.fetch = async (url, options) => {
      if (url.endsWith('/prelogin/password')) return Response.json({ KdfSettings: { ...kdf, Iterations: authIterations }, Salt: authSalt });
      assert.ok(url.endsWith('/connect/token'));
      const expectedHash = authSalt === salt ? passwordHash : await bw.passwordHash(
        await bw.makeMasterKey(password, email, { kdf: 0, kdfIterations: authIterations, unlockSalt: authSalt }), password);
      const grant = new URLSearchParams(options.body);
      assert.equal(grant.get('password'), expectedHash);
      assert.equal(grant.get('username'), email);
      assert.equal(options.headers['Bitwarden-Client-Version'], '2026.11.0');
      return Response.json({ access_token: 'fixture', expires_in: 60, UserDecryptionOptions: { MasterPasswordUnlock: {
        Salt: salt, Kdf: kdf, MasterKeyWrappedUserKey: wrappedKey,
      } } });
    };
    for (const auth of [{ authSalt: salt, authIterations: iterations }, { authSalt: 'different-account-salt', authIterations: 5000 }]) {
      ({ authSalt, authIterations } = auth);
      const login = await bw.login('https://vault.example.test', email.toUpperCase(), password, 'test-device');
      const expected = bw.unb64(userKey);
      assert.deepEqual(login.userKey.subarray(0, expected.length), expected);
      assert.deepEqual(await bw.unlock(password, email, login.kdf, login.protectedKey), login.userKey);
      await bw.checkSyncKey({ userDecryption: { userKeyId } }, login.userKey);
      await assert.rejects(bw.checkSyncKey({ userDecryption: { userKeyId: 'different-key' } }, login.userKey), { messageId: 'vaultKeyChanged' });
      const item = await bw.decryptLogin(sdkV2.cipher, profile, login.userKey, 'review');
      assert.deepEqual([item.name, item.username, item.password], [sdkV2.name, sdkV2.username, sdkV2.passwordValue]);
    }
  } finally { globalThis.fetch = realFetch; }
}
{
  const email = 'modern-fixture@example.test', password = 'synthetic master password';
  const kdf = { kdf: 0, kdfIterations: 3, unlockSalt: 'separate-fixture-unlock-salt' };
  const wrapped = await bw.encrypt(modernKey, await bw.stretch(await bw.makeMasterKey(password, email, kdf)));
  try {
    globalThis.fetch = async url => url.endsWith('/prelogin/password') ? Response.json({ kdf: 0, kdfIterations: 5000 })
      : Response.json({ access_token: 'fixture', expires_in: 60, userDecryptionOptions: { masterPasswordUnlock: {
        salt: kdf.unlockSalt, kdf: { kdfType: 0, iterations: kdf.kdfIterations }, masterKeyWrappedUserKey: wrapped,
      } } });
    const loggedIn = await bw.login('https://vault.example.test', email, password, 'test-device');
    assert.deepEqual(loggedIn.userKey, modernKey);
    assert.deepEqual(await bw.unlock(password, email, loggedIn.kdf, loggedIn.protectedKey), modernKey);
  } finally { globalThis.fetch = realFetch; }
}

try {
  let submitted;
  globalThis.fetch = async (_url, options) => {
    assert.equal(options.method, 'PUT');
    submitted = JSON.parse(options.body);
    return Response.json({ ...submitted, id: cipher.id, revisionDate: '2026-11-19T08:30:00Z' });
  };
  const saved = await bw.saveCipher({ server: 'https://vault.example.test', tokens: { access: 'a.' + btoa('{"sub":"fixture"}') + '.b' } },
    key, item, { ...item, name: 'Edited blob 新名称', password: 'changed-fixture-password', uris: ['https://example.test/sign-in'],
      review: { favorite: true, uris: [{ uri: 'https://example.test/sign-in', match: 3 }], autofillOnPageLoad: false } });
  assert.equal(typeof submitted.data, 'string');
  assert.equal(JSON.parse(submitted.data).format_version, 1);
  assert.equal(submitted.lastKnownRevisionDate, cipher.revisionDate);
  assert.ok(!('name' in submitted) && !('notes' in submitted) && !('login' in submitted) && !('fields' in submitted));
  const reopened = await bw.decryptLogin(saved, profile, key, 'review');
  assert.equal(reopened.name, 'Edited blob 新名称');
  assert.equal(reopened.password, 'changed-fixture-password');
  assert.deepEqual(reopened.uris, ['https://example.test/sign-in']);
  assert.deepEqual(reopened.m, [3]);
  assert.deepEqual(reopened.fields, item.fields);
  assert.equal(reopened.favorite, true);
  assert.equal(reopened.autofillOnPageLoad, false);
  assert.deepEqual((await bw.decryptLogin(saved, profile, key, 'passkey')).passkeys, creds.passkeys);
  assert.notEqual(await bw.uriSourceStamp(saved, profile), await bw.uriSourceStamp(cipher, profile));
} finally { globalThis.fetch = realFetch; }

{
  const server = 'https://vault.example.test', id = 'blob', slot = id + ':c:' + modernCipher.id;
  const account = { id, server, tokens: { access: 'a.' + btoa('{"sub":"fixture"}') + '.b' } };
  const local = storage({ accounts: [account], [slot]: modernCipher, 'blob:profile': profile, 'blob:ids': [cipher.id],
    'blob:index6': await bw.encrypt(JSON.stringify([{ ...summary, name: '', username: '', uris: [], a: id }]), modernKey) });
  const session = storage({ 'blob:key': modern.key });
  const [item] = await readVaultIndex(local, id, modernKey);
  assert.equal(item.name, 'Test Login', 'upgrade rebuilds the old blank summary from the encrypted source offline');
  assert.equal((await local.get('blob:index6'))['blob:index6'], undefined);
  try {
    globalThis.fetch = async (_url, options) =>
      Response.json({ ...modernCipher, ...JSON.parse(options.body), revisionDate: '2026-11-19T08:30:00Z' });
    const saved = await saveManualLogin(local, session, { accountId: id, server,
      item: { id: item.id, rev: item.rev, uriStamp: item.uriStamp, placement: cipherPlacement(modernCipher), raw: { edit: true } },
      value: { name: 'Saved in the worker', username: item.username, password: 'worker-password', notes: '', totp: '', uris: item.uris,
        review: { autofillOnPageLoad: false } } });
    assert.deepEqual(saved, { ok: true });
    const [updated] = JSON.parse((await session.get('blob:summary8'))['blob:summary8']);
    const raw = (await local.get(slot))[slot];
    assert.equal(updated.name, 'Saved in the worker');
    assert.equal(await vaultItemIsCurrent(local, updated), true);
    assert.equal(await vaultItemIsCurrent(local, updated, true), false, 'the opt-out inside a blob applies to automatic fill');
    assert.equal((await bw.decryptLogin(raw, profile, modernKey)).password, 'worker-password');
    await local.set({ [slot]: { ...raw, data: modernCipher.data } });
    assert.equal(await vaultItemIsCurrent(local, updated), false, 'an old blob cannot reuse the current summary even at the same revision');
  } finally { globalThis.fetch = realFetch; }
}

const outer = JSON.parse(cipher.data), bytes = bw.unb64(outer.envelope);
bytes[bytes.length - 1] ^= 1;
await assert.rejects(bw.decryptLogin({ ...cipher, data: JSON.stringify({ ...outer, envelope: bw.b64(bytes) }) }, profile, key, 'review'));
await assert.rejects(bw.decryptLogin({ ...cipher, data: JSON.stringify({ ...outer, format_version: 2 }) }, profile, key, 'review'),
  { messageId: 'unsupportedLoginFormat' });
console.log('Official Cipher Blob v1 fixture, read scopes, authenticated edit and tamper detection ok');
