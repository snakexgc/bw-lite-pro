import assert from 'node:assert/strict';
import { pbkdf2Sync } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { api, decStr, decrypt, encrypt, makeMasterKey, stretch, unb64 } from '../bw.js';
import { importVault, makeVaultFile, readVaultFile } from '../vault-transfer.js';

const date = '2026-06-01T12:00:00.000Z';
const login = { name: 'Transfer fixture, "quoted"', folderId: 'folder', type: 1, favorite: true, reprompt: 1,
  notes: 'first line\nsecond line', fields: [{ type: 1, name: 'Recovery', value: 'secret field' }],
  passwordHistory: [{ password: 'previous secret', lastUsedDate: date }], login: {
    username: 'archive-user', password: 'archive-secret', totp: 'JBSWY3DPEHPK3PXP', autofillOnPageLoad: false,
    uris: [{ uri: 'https://example.test/path?values=one,two', match: 3 }],
    fido2Credentials: [{ credentialId: 'credential', keyType: 'public-key', keyAlgorithm: 'ECDSA', keyCurve: 'P-256',
      keyValue: 'fixture-private-key', rpId: 'example.test', counter: '0', discoverable: 'true', creationDate: date }],
  } };
const fixture = { encrypted: false, folders: [{ id: 'folder', name: 'Transfer folder' }], items: [login,
  { name: 'Transfer secure note', type: 2, secureNote: { type: 0 }, notes: 'note contents' },
  { name: 'Transfer card', type: 3, card: { number: '4111111111111111' } },
  { name: 'Transfer identity', type: 4, identity: { firstName: 'Fixture' } },
  { name: 'Transfer SSH key', type: 5, sshKey: { keyFingerprint: 'fixture-fingerprint', privateKey: 'fixture-private', publicKey: 'fixture-public' } },
  { name: 'Transfer bank account', type: 6, bankAccount: { iban: 'fixture-iban' } },
  { name: 'Transfer license', type: 7, driversLicense: { licenseNumber: 'fixture-license' } },
  { name: 'Transfer passport', type: 8, passport: { passportNumber: 'fixture-passport' } },
] };

const draft = await readVaultFile(JSON.stringify(fixture), 'json');
const placeholderFolder = await readVaultFile(JSON.stringify({ ...fixture, folders: [{ id: '', name: '' }, ...fixture.folders] }), 'json');
assert.deepEqual(placeholderFolder.folders, fixture.folders);
const shortCsv = await readVaultFile('folder,type,name,notes,login_totp\r\n,note,Fixture note,Contents', 'csv');
assert.equal(shortCsv.items[0].notes, 'Contents');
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
assert.deepEqual(await readVaultFile(accountFile, 'json', { userKey }), restored);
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
    globalThis.fetch = async (_, options) => {
      wire = JSON.parse(options.body);
      return new Response(null, { status: 204 });
    };
    await importVault({ server: 'https://fixture.invalid', tokens: { access: 'fixture' } }, { profile }, key, draft, () => true);
    assert.ok(wire.ciphers.every(row => row.data && row.name === undefined && row.key.startsWith('7.')));
    assert.deepEqual(wire.folderRelationships, [{ key: 0, value: 0 }]);
    const json = await makeVaultFile({ profile, ciphers: wire.ciphers, folders: [{ ...wire.folders[0], id: 'folder' }] }, key, 'json');
    const roundTrip = await readVaultFile(json, 'json');
    assert.deepEqual(roundTrip.items, draft.items.map(row => ({ ...row, folderId: null })), 'modern blobs preserve all eight item types');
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
  console.log('vault transfer: eight item types, encrypted request and folder relationships verified against Vaultwarden');
}
