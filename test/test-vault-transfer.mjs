import { accessFixture } from './auth-fixtures.mjs';
const transferAccess = accessFixture('transfer@example.test');
import assert from 'node:assert/strict';
import { pbkdf2Sync } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { api, decStr, decrypt, encrypt, makeMasterKey, stretch, unb64 } from '../platform/bitwarden.js';
import { importVault, makeVaultFile, readVaultFile } from '../transfer/index.js';
import { generateVaultSshKey } from '../vault/ssh-key.js';

const date = '2026-06-01T12:00:00.000Z';
const login = { name: 'Transfer fixture, "quoted"', folderId: 'folder', type: 1, favorite: true, reprompt: 1,
  notes: 'first line\nsecond line', fields: [{ type: 1, name: 'Recovery', value: 'secret field' }],
  passwordHistory: [{ password: 'previous secret', lastUsedDate: date }], login: {
    username: 'archive-user', password: 'archive-secret', totp: 'JBSWY3DPEHPK3PXP', autofillOnPageLoad: false,
    uris: [{ uri: 'https://example.test/path?values=one,two', match: 3 }],
    fido2Credentials: [{ credentialId: 'credential', keyType: 'public-key', keyAlgorithm: 'ECDSA', keyCurve: 'P-256',
      keyValue: 'fixture-private-key', rpId: 'example.test', counter: '0', discoverable: 'true', creationDate: date }],
  } };
const generated = await generateVaultSshKey();
const fixture = { encrypted: false, folders: [{ id: 'folder', name: 'Transfer folder' }], items: [login,
  { name: 'Transfer secure note', type: 2, secureNote: { type: 0 }, notes: 'note contents' },
  { name: 'Transfer card', type: 3, card: { number: '4111111111111111' } },
  { name: 'Transfer identity', type: 4, identity: { firstName: 'Fixture' } },
  { name: 'Transfer SSH key', type: 5, sshKey: { ...generated, publicKey: 'stale', keyFingerprint: 'stale' } },
  { name: 'Transfer bank account', type: 6, bankAccount: { iban: 'fixture-iban' } },
  { name: 'Transfer license', type: 7, driversLicense: { licenseNumber: 'fixture-license' } },
  { name: 'Transfer passport', type: 8, passport: { passportNumber: 'fixture-passport' } },
] };

const beforeReader = globalThis.fetch;
let draft;
try {
  globalThis.fetch = async () => assert.fail('SSH import must remain offline');
  let lookups = 0;
  draft = await readVaultFile(JSON.stringify(fixture), 'json', { ecdsaEnabled: () => { lookups++; return false; } });
  assert.equal(lookups, 1, 'check the SSH feature before parsing even an Ed25519 key');
} finally { globalThis.fetch = beforeReader; }
assert.ok(draft.items[4].sshKey.publicKey === generated.publicKey);
assert.ok(draft.items[4].sshKey.keyFingerprint === generated.keyFingerprint);
assert.equal(draft.items[0].login.autofillOnPageLoad, null);
const badKey = { name: 'Invalid key', type: 5, sshKey: { privateKey: 'bad input' } };
assert.equal((await readVaultFile(JSON.stringify({ items: [badKey, login] }), 'json')).skippedSsh, 1);
await assert.rejects(readVaultFile(JSON.stringify({ items: [badKey] }), 'json'), { messageId: 'vaultSshInvalidKey' });
const placeholderFolder = await readVaultFile(JSON.stringify({ ...fixture, folders: [{ id: '', name: '' }, ...fixture.folders] }), 'json');
assert.deepEqual(placeholderFolder.folders, fixture.folders);
const shortCsv = await readVaultFile('folder,type,name,notes,login_totp\r\n,note,Fixture note,Contents', 'csv');
assert.equal(shortCsv.items[0].notes, 'Contents');
const legacyCsv = await readVaultFile('folder,name,login_password,password,login_uri,fields\r\n/Work\\Apps,Example,,old,example.org,ignored', 'csv');
assert.deepEqual(legacyCsv.folders.map(row => row.name), ['Work/Apps', 'Work']);
assert.equal(legacyCsv.items[0].login.password, 'old');
assert.equal(legacyCsv.items[0].login.uris[0].uri, 'http://example.org');
await assert.rejects(readVaultFile('type,name\nlogin,--', 'csv'), { messageId: 'transferInvalidFile' });
await assert.rejects(readVaultFile('name,type\nBad,"login', 'csv'), { messageId: 'transferInvalidFile' });
await assert.rejects(readVaultFile(JSON.stringify({ items: [{ ...login, organizationId: 'org' }] }), 'json'),
  { messageId: 'transferPersonalOnly' });
await assert.rejects(readVaultFile(JSON.stringify({ ...fixture, items: [{ ...login, type: 'constructor' }] }), 'json'),
  { messageId: 'transferUnsupportedItem' });

const { key, cipher, signedAccountV2 } = JSON.parse(await readFile(new URL('cipher-blob-fixture.json', import.meta.url), 'utf8'));
const userKey = unb64(key);
const sync = { profile: {}, folders: [], ciphers: [cipher, { ...cipher, id: 'trash', deletedDate: date },
  { ...cipher, id: 'shared', organizationId: 'org' }, { ...cipher, id: 'hidden', viewPassword: false }] };
const clear = await makeVaultFile(sync, userKey, 'json');
const restored = await readVaultFile(clear, 'json');
assert.equal(restored.items.length, 1);
assert.ok(restored.items[0].login.fido2Credentials[0].keyValue);
assert.equal(JSON.parse(clear).items[0].key, undefined);
assert.equal(JSON.parse(clear).items[0].data, undefined);
const accountFile = await makeVaultFile(sync, userKey, 'account');
const accountRestore = await readVaultFile(accountFile, 'json', { userKey });
assert.equal(accountRestore.items[0].login.autofillOnPageLoad, true);
assert.ok(accountRestore.items[0].login.passwordRevisionDate);
const expectedFromBlob = structuredClone(restored);
Object.assign(expectedFromBlob.items[0].login, { autofillOnPageLoad: true, passwordRevisionDate: '2024-01-15T12:00:00Z' });
assert.deepEqual(accountRestore, expectedFromBlob);
await assert.rejects(readVaultFile(accountFile, 'json', { userKey: new Uint8Array(64) }), { messageId: 'transferWrongAccount' });
await assert.rejects(makeVaultFile({ ...sync, policiesNew: [{ type: 10, enabled: true }] }, userKey, 'json'),
  { messageId: 'transferExportBlocked' });

const password = 'a password for this synthetic file';
const secured = await makeVaultFile(sync, userKey, 'password', password);
const envelope = JSON.parse(secured);
assert.ok(!secured.includes(restored.items[0].name));
const uniqueKey = await stretch(pbkdf2Sync(password, envelope.salt, envelope.kdfIterations, 32, 'sha256'));
assert.equal(await decStr(envelope.data, uniqueKey), clear, 'Bitwarden uses the base64 salt text as the KDF input');
await assert.rejects(readVaultFile(secured, 'json'), { messageId: 'transferPasswordRequired' });
await assert.rejects(readVaultFile(secured, 'json', { password: 'wrong' }), { messageId: 'transferWrongFilePassword' });
assert.deepEqual(await readVaultFile(secured, 'json', { password }), restored);
await assert.rejects(readVaultFile(JSON.stringify({ ...envelope, kdfIterations: 90000000 }), 'json', { password }),
  { messageId: 'transferInvalidFile' });

const argon = { ...envelope, kdfType: 1, kdfIterations: 2, kdfMemory: 16, kdfParallelism: 1 };
globalThis.hashwasm ??= createRequire(import.meta.url)('../vendor/argon2.umd.min.js');
const argonKey = await stretch(await makeMasterKey(password, '', { unlockSalt: argon.salt, kdf: 1, ...argon }));
argon.encKeyValidation_DO_NOT_EDIT = await encrypt('check', argonKey);
argon.data = await encrypt(clear, argonKey);
assert.deepEqual(await readVaultFile(JSON.stringify(argon), 'json', { password }), restored);

{
  const key = unb64(signedAccountV2.key);
  const profile = { id: 'synthetic-profile-id', accountKeys: signedAccountV2.accountKeys };
  const fetch = globalThis.fetch;
  let wire;
  try {
    globalThis.fetch = async (url, options) => {
      assert.equal(new URL(url).pathname, '/api/ciphers/import');
      assert.equal(options.method, 'POST');
      assert.equal(options.headers.Authorization, 'Bearer ' + transferAccess);
      assert.equal(options.headers['Content-Type'], 'application/json; charset=utf-8');
      assert.equal(options.headers.Accept, undefined);
      wire = JSON.parse(options.body);
      return new Response(null, { status: 204 });
    };
    await importVault({ server: 'https://fixture.invalid', tokens: { access: transferAccess } }, { profile }, key, draft, () => true);
    assert.ok(wire.ciphers.every(row => row.data && row.name === null && row.notes === null && row.key.startsWith('7.')));
    assert.ok(wire.ciphers.every(row => Number.isFinite(Date.parse(row.lastKnownRevisionDate))));
    assert.deepEqual(wire.folderRelationships, [{ key: 0, value: 0 }]);
    const target = 'e19d642a-318b-4599-b788-a6ee2f0772d3';
    const targetSync = { profile, folders: [{ id: target, name: await encrypt('Target', key) }] };
    const source = { folders: [{ id: 'child', name: 'Work' }], items: [
      { ...draft.items[0], folderId: 'child' }, { ...draft.items[1], folderId: 'unrelated' }, draft.items[2]] };
    const mixed = { ...targetSync, policiesNew: [{ type: 15, enabled: true, data: [3] }] };
    const totals = await importVault({ server: 'https://fixture.invalid', tokens: { access: transferAccess } },
      mixed, key, source, () => true, target);
    assert.deepEqual(totals, { items: 2, folders: 1, skipped: 1 });
    assert.deepEqual(wire.folders.map(row => row.id), [target, undefined]);
    assert.deepEqual(await Promise.all(wire.folders.map(row => decStr(row.name, key))), ['Target', 'Target/Work']);
    assert.equal(wire.ciphers[1].folderId, target);
    assert.deepEqual(wire.folderRelationships, [{ key: 1, value: 0 }, { key: 0, value: 1 }]);
    await importVault({ server: 'https://fixture.invalid', tokens: { access: transferAccess } }, { profile }, key, draft, () => true);
    const json = await makeVaultFile({ profile, ciphers: wire.ciphers, folders: [{ ...wire.folders[0], id: 'folder' }] }, key, 'json');
    const roundTrip = await readVaultFile(json, 'json');
    // CipherBlobV1 always serializes the effective login setting, even when
    // the input JSON export predates it (blob/conversions/mod.rs).
  const stable = rows => rows.map(row => row.sshKey ? { ...row, sshKey: { ...row.sshKey, privateKey: !!row.sshKey.privateKey } } : row);
  assert.deepEqual(stable(roundTrip.items), stable(draft.items.map(row => ({ ...row, folderId: null,
      ...(row.type === 1 && { login: { httpAuthenticationEnabled: false, ...row.login } }),
  }))), 'modern blobs preserve all eight item types');

    const session = { server: 'https://fixture.invalid', tokens: { access: transferAccess } };
    const folderId = 'e19d642a-318b-4599-b788-a6ee2f0772d0';
    const restore = await readVaultFile(JSON.stringify({ folders: [{ id: folderId, name: 'Original' }],
      items: [{ ...login, folderId, revisionDate: date }] }), 'json');
    await importVault(session, { profile }, key, restore, () => true);
    assert.equal(wire.folders[0].id, folderId);
    assert.equal(wire.ciphers[0].folderId, folderId);
    assert.equal(wire.ciphers[0].lastKnownRevisionDate, date);
    assert.equal(wire.ciphers[0].organizationId, undefined);

    const csv = await readVaultFile('folder,type,name\nWork,note,Imported note', 'csv');
    await importVault(session, { profile }, key, csv, () => true);
    assert.equal(wire.folders[0].id, undefined);
    assert.equal(wire.ciphers[0].folderId, undefined);
    assert.deepEqual(wire.folderRelationships, [{ key: 0, value: 0 }]);
    let cancelled = false;
    globalThis.fetch = async () => new Response(new ReadableStream({
      pull(controller) { controller.enqueue(new Uint8Array(64 * 1024)); },
      cancel() { cancelled = true; },
    }), { status: 400, headers: { 'Content-Type': 'application/json' } });
    await assert.rejects(importVault(session, { profile }, key, csv, () => true), error =>
      error.messageId === 'transferImportRejected' && !error.validationMessages);
    assert.equal(cancelled, true, 'an oversized response without Content-Length is cancelled');
    globalThis.fetch = async () => new Response('private fixture response', { status: 409 });
    await assert.rejects(api(session, '/sync'), error => error.messageId === 'apiFailed' &&
      !error.message.includes('private fixture') && !error.messageArgs.some(value => String(value).includes('private fixture')));
  } finally { globalThis.fetch = fetch; }
}

export async function vaultTransferIntegrationChecks(session, key) {
  const get = () => api(session, '/sync');
  const authorize = () => true;
  const initial = await get();
  await importVault(session, initial, key, draft, authorize);
  const next = await get();
  const backup = JSON.parse(await makeVaultFile(next, key, 'json'));
  const saved = backup.items.find(item => item.name === login.name);
  assert.equal(saved.login.password, login.login.password);
  assert.equal(saved.login.uris[0].match, 3);
  assert.equal(saved.login.fido2Credentials[0].keyValue, login.login.fido2Credentials[0].keyValue);
  assert.equal(saved.fields[0].type, 1);
  assert.equal(saved.passwordHistory[0].password, login.passwordHistory[0].password);
  assert.equal(saved.favorite, true);
  assert.equal(saved.reprompt, 1);
  assert.equal(backup.folders.find(folder => folder.id === saved.folderId).name, fixture.folders[0].name);
  assert.deepEqual(backup.items.filter(item => fixture.items.some(row => row.name === item.name)).map(item => item.type).sort(),
    [1, 2, 3, 4, 5, 6, 7, 8]);
  const raw = next.ciphers.find(item => item.id === saved.id);
  const itemKey = await decrypt(raw.key, key);
  assert.notEqual(raw.login.password, login.login.password);
  assert.equal(await decStr(raw.login.uris[0].uriChecksum, itemKey),
    Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(login.login.uris[0].uri))).toString('base64'));
  const csv = await readVaultFile(await makeVaultFile(next, key, 'csv'), 'csv');
  const csvLogin = csv.items.find(item => item.name === login.name);
  assert.equal(csvLogin.notes, login.notes);
  assert.equal(csvLogin.login.uris[0].uri, login.login.uris[0].uri);
  assert.equal(csv.items.some(item => item.type > 2), false);
  await assert.rejects(importVault(session, next, key, draft, () => false), { messageId: 'vaultClosedDuringSave' });
  assert.equal((await get()).ciphers.length, next.ciphers.length);
  const folder = backup.folders.find(row => row.id === saved.folderId);
  const restored = await readVaultFile(JSON.stringify({ folders: [folder], items: [saved] }), 'json');
  await importVault(session, next, key, restored, authorize);
  const afterRestore = await get();
  assert.equal(afterRestore.folders.length, next.folders.length, 'restoring to the same vault reuses the original folder');
  assert.ok(afterRestore.ciphers.some(row => row.id !== saved.id && row.folderId === folder.id &&
    !next.ciphers.some(previous => previous.id === row.id)));
  console.log('vault transfer: eight item types, encrypted request and folder relationships verified against Vaultwarden');
}
