import { accessFixture } from '../auth-fixtures.mjs';
const access = accessFixture('import@example.test');
// CLIENTS_ROOT and SDK_ROOT are the same isolated checkouts as audit-vault.mjs.
// Exercise the importers and final TS Request. Only local key and folder services
// are substituted. No request is allowed to reach the network.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadSdk } from './sdk.mjs';
import * as bw from '../../platform/bitwarden.js';
import { importVault, readVaultFile, makeVaultFile } from '../../transfer/index.js';
import { fileKey } from '../../transfer/file-reader.js';
import { generateVaultSshKey } from '../../vault/ssh-key.js';

const root = process.env.SDK_ROOT, clients = resolve(process.env.CLIENTS_ROOT ?? '../clients');
const sdk = await loadSdk(process.env.SDK_PACKAGE ?? resolve(root, 'package'));
const require = createRequire(resolve(clients, 'package.json'));
const { of } = require('rxjs');
const compiled = require('esbuild').buildSync({
  absWorkingDir: clients, external: ['@bitwarden/sdk-internal'], bundle: true, write: false, platform: 'node',
  logOverride: { 'call-import-namespace': 'silent' }, // Unused JSZip export service in an importer barrel.
  format: 'cjs', tsconfig: 'tsconfig.base.json', define: { 'process.env.FLAGS': '"{}"' },
  stdin: { resolveDir: clients, contents: `
    export {Cipher} from './libs/common/src/vault/models/domain/cipher'
    export {CipherView} from './libs/common/src/vault/models/view/cipher.view'
    export {Folder} from './libs/common/src/vault/models/domain/folder'
    export {FolderView} from './libs/common/src/vault/models/view/folder.view'
    export {ApiService} from './libs/common/src/services/api.service'
    export {ImportApiService} from './libs/importer/src/services/import-api.service'
    export {ImportService} from './libs/importer/src/services/import.service'
    export {BitwardenCsvImporter} from './libs/importer/src/importers/bitwarden/bitwarden-csv-importer'
    export {BitwardenPasswordProtectedImporter} from './libs/importer/src/importers/bitwarden/bitwarden-password-protected-importer'
  ` },
});
const mod = { exports: {} };
Function('module', 'exports', 'require', compiled.outputFiles[0].text)(mod, mod.exports,
  name => name === '@bitwarden/sdk-internal' ? sdk : require(name));
const { ApiService, ImportApiService, ImportService, Cipher, CipherView, Folder, FolderView,
  BitwardenCsvImporter, BitwardenPasswordProtectedImporter } = mod.exports;
const app = 'https://vault.example.test:8443/sub';
const capture = [];
const original = globalThis.fetch;
const password = 'isolated file fixture', date = '2026-02-01T01:02:03.123Z';
const service = { decryptString: (s, key) => bw.decStr(s.encryptedString, key) };
Folder.prototype.decrypt = function(key) { return this.decryptWithKey(key, service); };
globalThis.fetch = async (url, init) => {
  const r = new Request(url, init);
  assert.equal(r.url, app + '/api/ciphers/import');
  assert.equal(r.method, 'POST');
  capture.push({ headers: Object.fromEntries(r.headers), body: await r.json() });
  return new Response(null, { status: 204 });
};
async function verify(source) {
  const { account, rawCryptographicState } = JSON.parse(readFileSync(resolve(root, 'sdk/test-vectors/users', source + '.json')));
  const { userId, accountCryptographicState: state, email } = account;
  const key = bw.unb64(rawCryptographicState.userKey);
  const settings = { apiUrl: app + '/api', identityUrl: app + '/identity', deviceType: 'ChromeExtension',
    deviceIdentifier: crypto.randomUUID(), bitwardenClientVersion: '2026.12.0', userAgent: navigator.userAgent };
  const client = new sdk.PasswordManagerClient({ get_access_token: async () => access }, settings, new sdk.ManagedSettingsClient());
  await client.crypto().initialize_user_crypto({ userId, email, accountCryptographicState: state, kdfParams: account.kdf,
    method: { decryptedKey: { decrypted_user_key: rawCryptographicState.userKey } } });
  const ciphers = client.vault().ciphers();
  const profile = { id: userId, securityVersion: state.V1 ? 1 : 2 };
  if (state.V2) profile.accountKeys = { signatureKeyPair: { wrappedSigningKey: state.V2.signing_key },
    securityState: { securityState: state.V2.security_state }, publicKeyEncryptionKeyPair: { signedPublicKey: state.V2.signed_public_key } };
  const keyService = { userKey$: () => of(key), orgKeys$: () => of({}) };
  const accountService = { activeAccount$: of({ id: userId }) };
  const server = { server: app, tokens: { access } };
  const ts = new ApiService({ getAccessToken: async () => access, tokenNeedsRefresh: () => false },
    { getDevice: () => 2, getClientType: () => 'browser', getApplicationVersionNumber: () => settings.bitwardenClientVersion,
      packageType: () => 'Chrome Extension' }, { getEnvironment$: () => of({ getApiUrl: () => settings.apiUrl }) },
    null, null, null, async () => {}, null, accountService, { createRequest: (url, opt) => new Request(url, opt) });
  const cipherService = {
    decrypt: async cipher => CipherView.fromSdkCipherView(await ciphers.decrypt(cipher.toSdkCipher())),
    encryptMany: async rows => (await ciphers.encrypt_list(rows.map(r => r.toSdkCipherView()))).map(row =>
      ({ ...row, cipher: Cipher.fromSdkCipher(row.cipher) })),
  };
  const api = Object.assign(Object.create(ImportService.prototype), { keyService, accountService, cipherService,
    importApiService: new ImportApiService(ts), restrictedTypesFor: async () => [],
    folderService: { encrypt: async f => ({ id: f.id, name: { encryptedString: await bw.encrypt(f.name, key) } }) },
  });
  const folderId = crypto.randomUUID(), target = Object.assign(new FolderView(), { name: '账户', id: crypto.randomUUID() });
  const sync = { profile, folders: [{ id: target.id, name: await bw.encrypt(target.name, key) }] };
  const items = [{ id: crypto.randomUUID(), folderId, type: 1, name: '用户', revisionDate: date, favorite: true,
    login: { username: 'user', autofillOnPageLoad: false, passwordRevisionDate: date, httpAuthenticationEnabled: true,
      uris: [{ uri: 'https://example.test/path', match: 3 }] } },
    { id: crypto.randomUUID(), type: 2, name: 'note', revisionDate: date, notes: '   ', secureNote: { type: 0 } }];
  const clear = JSON.stringify({ encrypted: false, folders: [{ id: folderId, name: 'Team' }], items });
  const draft = await readVaultFile(clear, 'json');
  await importVault(server, sync, key, draft, () => true);
  const encrypted = capture.shift().body;
  const originalVault = { profile, folders: encrypted.folders, ciphers: encrypted.ciphers.map((row, i) =>
    ({ ...row, id: items[i].id, revisionDate: date, creationDate: date, viewPassword: true })) };
  const cases = { json: clear, csv: 'folder,type,name,login_username,login_uri,fields\r\nOne/Two/Three,login,用户,user,example.test,field: value\r\n,note,note,,,',
    password: await makeVaultFile(originalVault, key, 'password', password),
    account: await makeVaultFile(originalVault, key, 'account') };
  if (state.V1) {
    const generated = await generateVaultSshKey();
    const input = JSON.stringify({ encrypted: false, folders: [], items: [generated.privateKey, 'bad'].map(privateKey =>
      ({ id: crypto.randomUUID(), name: 'fixture', type: 5, sshKey: { privateKey, publicKey: 'stale', keyFingerprint: 'stale' } })) });
    const parser = new BitwardenPasswordProtectedImporter(keyService, service, {}, cipherService, {}, accountService,
      () => password, { getFeatureFlag: async () => false }, {});
    const expected = await parser.parse(input);
    const actual = await readVaultFile(input, 'json', { ecdsaEnabled: () => false });
    assert.equal(expected.errors.length, 1);
    assert.equal(actual.skippedSsh, 1);
    assert.equal(actual.items.length, 1);
    for (const k of ['publicKey', 'keyFingerprint']) assert.ok(expected.ciphers[0].sshKey[k] === actual.items[0].sshKey[k]);
    console.log('SSH key re-encoding and rejection passed');
  }
  for (const [format, input] of Object.entries(cases)) for (const selected of [undefined, target]) {
    const parser = format === 'csv' ? new BitwardenCsvImporter() : new BitwardenPasswordProtectedImporter(
      keyService, service, { t: name => name }, cipherService,
      { deriveVaultExportKey: (p, salt) => fileKey(p, JSON.parse(input)) }, accountService, () => password, {}, {});
    const parsed = await parser.parse(input);
    assert.equal(parsed.success, true);
    await api.importImportResult(parsed, null, selected);
    const lite = await readVaultFile(input, format === 'csv' ? 'csv' : 'json', { password, userKey: key });
    await importVault(server, sync, key, lite, () => true, selected?.id);
    assert.equal(capture.length, 2);
    const norm = async ({ headers, body }) => {
      for (const folder of body.folders) folder.name = await bw.decStr(folder.name, key);
      for (const row of body.ciphers) {
        assert.ok(Number.isFinite(Date.parse(row.lastKnownRevisionDate)));
        if (format === 'csv') row.lastKnownRevisionDate = '<generated>';
      }
      const exported = JSON.parse(await makeVaultFile({ profile, folders: [], ciphers: body.ciphers.map((r, i) =>
        ({ ...r, id: items[i].id, viewPassword: true })) }, key, 'json'));
      assert.equal(exported.items.length, 2);
      return JSON.parse(JSON.stringify({ headers, body, clear: exported.items }, (name, value) =>
        name === 'data' ? 'blob' : typeof value === 'string' && /^[27]\./.test(value) ? value.slice(0, 2) : value));
    };
    const [a, b] = await Promise.all(capture.splice(0).map(norm));
    const mismatch = [];
    function compare(l, r, path = '') {
      if (l === r) return;
      if (!l || !r || typeof l !== 'object' || typeof r !== 'object' || Array.isArray(l) !== Array.isArray(r)) {
        mismatch.push(path); return;
      }
      for (const k of new Set([...Object.keys(l), ...Object.keys(r)])) compare(l[k], r[k], path + '.' + k);
    }
    compare(a, b);
    // Deliberately make the first (filed) row ineligible. The remaining
    // unfiled row must not inherit the removed row's folder by index.
    const restricted = await parser.parse(input);
    api.restrictedTypesFor = async () => [1];
    try { await api.importImportResult(restricted, null, selected); }
    finally { api.restrictedTypesFor = async () => []; }
    await importVault(server, { ...sync, policiesNew: [{ type: 15, enabled: true, data: [1] }] }, key,
      lite, () => true, selected?.id);
    const [left, right] = capture.splice(0).map(r => r.body);
    assert.equal(left.ciphers.length, 1);
    assert.equal(right.ciphers.length, 1);
    assert.ok(left.folderRelationships.some(pair => pair.key === 0 && pair.value >= Number(!!selected)),
      source + ' ' + format + ' stale official index');
    assert.deepEqual(right.folderRelationships, selected ? [{ key: 0, value: 0 }] : []);
    assert.deepEqual(mismatch, [], source + ' ' + format + (selected ? ' target ' : ' original ') + mismatch.join(','));
  }
  bw.clearKey(key);
  console.log(source, '8 paired import paths and 8 expected policy-index differences passed');
}
try {
  await verify('v1-pbkdf2-password');
  await verify('v2-pbkdf2-blob');
} finally { globalThis.fetch = original; }
