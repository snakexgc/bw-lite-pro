// Offline cross-check. SDK_ROOT must contain the verified 1389 "package" and "sdk" trees.
// CLIENTS_ROOT points to the audited browser checkout, including esbuild and rxjs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { relatedOrigins } from '../passkeys/related-origins.js';
import { loadSdk } from './audit/sdk.mjs';
import * as lite from '../platform/bitwarden.js';
import { saveLoginFiling, applyLoginCollections } from '../vault/login-options.js';
import { writeTypedCipher } from '../vault/typed-writer.js';
import { matchesSavedLogin } from '../vault/login-write-confirmation.js';
import { secretFields, types } from '../vault/item-types.js';
import { importVault, readVaultFile } from '../transfer/index.js';

const root = process.env.SDK_ROOT, clients = resolve(process.env.CLIENTS_ROOT || '../clients');
if (!root) throw new Error('Set SDK_ROOT to the isolated SDK directory');
const pkg = process.env.SDK_PACKAGE || resolve(root, 'package'), require = createRequire(resolve(clients, 'package.json'));
const json = file => JSON.parse(readFileSync(file, 'utf8'));
const sdk = await loadSdk(pkg);

// Compile the checked-out request and response models, injecting the exact locked Web WASM module.
const bundle = require('esbuild').buildSync({
  absWorkingDir: clients, external: ['@bitwarden/sdk-internal'], bundle: true, write: false, platform: 'node',
  format: 'cjs', tsconfig: 'tsconfig.base.json', define: { 'process.env.FLAGS': '"{}"' },
  stdin: { resolveDir: clients, contents: `
    export {isValidRpId} from './libs/common/src/platform/services/fido2/domain-utils.ts'
    export {Cipher} from './libs/common/src/vault/models/domain/cipher.ts'
    export {CipherRequest} from './libs/common/src/vault/models/request/cipher.request.ts'
    export {ApiService} from './libs/common/src/services/api.service.ts'
    export {ImportApiService} from './libs/importer/src/services/import-api.service.ts'
    export {CipherExport} from './libs/common/src/models/export/cipher.export.ts'
    export {Fido2CredentialView} from './libs/common/src/vault/models/view/fido2-credential.view.ts'
  ` },
});
const module = { exports: {} };
Function('module', 'exports', 'require', bundle.outputFiles[0].text)(module, module.exports,
  name => name === '@bitwarden/sdk-internal' ? sdk : require(name));
const { Cipher, CipherExport, CipherRequest, ApiService, ImportApiService, Fido2CredentialView } = module.exports;
const { of } = require('rxjs');
const app = 'https://vault.example:8443/tenant';
const id = crypto.randomUUID(), cid = crypto.randomUUID(), target = crypto.randomUUID();
const date = '2026-01-02T03:04:05.123Z';
const values = { name: '账户 + ✨', username: 'test', password: '', totp: '', notes: '', uris: ['https://example.test'] };
const settings = { apiUrl: app + '/api', identityUrl: app + '/identity', deviceType: 'ChromeExtension',
  deviceIdentifier: crypto.randomUUID(), bitwardenClientVersion: '2026.12.0', userAgent: navigator.userAgent };
const originalFetch = globalThis.fetch;
const results = [];
let pending, status, mode, changeReply;
const shape = (body, field = '') => {
  if (Array.isArray(body)) return body.map(v => shape(v));
  if (body && typeof body === 'object') return Object.fromEntries(Object.entries(body).map(([k, v]) => [k, shape(v, k)]));
  if (typeof body !== 'string') return body;
  if (field === 'lastKnownRevisionDate') return body.replace(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/, 'UTC');
  if (/^[27]\./.test(body)) return 'enc' + body[0];
  if (field === 'data') return 'blob';
  return body;
};
// Compare reuse patterns as well as EncString type. Independent clients should
// never produce matching random bytes, but can repeat (or refresh) the same fields.
function reusedFields(previous, current, path = '', fields = []) {
  if (typeof current === 'string' && (/^[27]\./.test(current) || path === '.data') && current === previous) fields.push(path);
  if (current && typeof current === 'object') {
    for (const [key, value] of Object.entries(current)) reusedFields(previous?.[key], value, path + '.' + key, fields);
  }
  return fields;
}
globalThis.fetch = async (input, options) => {
  const request = new Request(input, options);
  assert.ok(request.url.startsWith(settings.apiUrl + '/ciphers'));
  const txt = await request.text();
  const body = txt ? JSON.parse(txt) : null;
  const encrypted = body?.cipher ?? body;
  const reused = request.method === 'PUT' && encrypted?.type ? reusedFields(pending, encrypted) : [];
  results.push({ reused, url: request.url, method: request.method, headers: Object.fromEntries(request.headers),
    credentials: request.credentials, cache: request.cache, mode: request.mode, redirect: request.redirect,
    referrerPolicy: request.referrerPolicy, body: shape(body) });
  if (mode === 'interrupt') throw new TypeError('offline');
  const fields = body?.cipher ?? body;
  if (fields?.type) pending = { ...fields, id, creationDate: date, revisionDate: date, edit: true, viewPassword: true };
  if (request.url.endsWith('/partial')) pending = { ...pending, ...fields, folderId: fields.folderId ?? null };
  let response = pending;
  if (fields?.sharedFolderIds) {
    const cipher = { ...pending, sharedFolderIds: fields.sharedFolderIds };
    response = request.url.endsWith('/shared-folders-admin') ? cipher : { cipher };
  }
  if (changeReply) response = changeReply(structuredClone(response));
  const content = status === 204 || mode === 'empty' ? null : mode === 'malformed' ? '{' : JSON.stringify(response ?? {});
  const reply = new Response(content, { status, headers: { 'Content-Type': mode.includes('/') ? mode : 'application/json' } });
  return Object.defineProperty(reply, 'url', { value: request.url });
};

async function run(f, code = 200, mime = '') {
  status = code;
  mode = mime;
  const start = results.length;
  let ok = false;
  try { await f(); ok = true; } catch {}
  assert.equal(results.length - start, 1, 'unexpected fetch count for ' + code + ' / ' + mime);
  return ok;
}

function compare(label, a, b) {
  // Only print mismatching field names. Never print tokens, ciphertext or fixture data.
  const mismatches = [];
  const walk = (l, r, path) => {
    if (l === r) return;
    if (!l || !r || typeof l !== 'object' || typeof r !== 'object' || Array.isArray(l) !== Array.isArray(r)) {
      mismatches.push(path);
      return;
    }
    for (const key of new Set([...Object.keys(l), ...Object.keys(r)])) walk(l[key], r[key], path + '.' + key);
  };
  walk(a, b, '');
  if (mismatches.length) console.log(label, mismatches);
  return mismatches.length;
}

async function verify(source) {
  const { account, rawCryptographicState } = json(resolve(root, 'sdk/test-vectors/users', source + '.json'));
  const { userId, accountCryptographicState, email, organizationKeys = {} } = account;
  const token = 'audit.' + Buffer.from(JSON.stringify({ sub: userId, exp: 2e9, client_id: 'browser' })).toString('base64url') + '.test';
  const client = new sdk.PasswordManagerClient({ get_access_token: async () => token }, settings, new sdk.ManagedSettingsClient());
  const saved = new Map();
  client.platform().state().register_client_managed_repositories({ cipher: {
    get: async k => saved.get(k) ?? null, set: async (k, v) => { saved.set(k, v); }, remove: async k => { saved.delete(k); },
  } });
  await client.crypto().initialize_user_crypto({ userId, email, accountCryptographicState, kdfParams: account.kdf,
    method: { decryptedKey: { decrypted_user_key: rawCryptographicState.userKey } } });
  await client.crypto().initialize_org_crypto({ organizationKeys: new Map(Object.entries(organizationKeys)) });
  const ciphers = client.vault().ciphers();
  const userKey = lite.unb64(rawCryptographicState.userKey), oid = Object.keys(organizationKeys)[0];
  const profile = { id: userId, privateKey: (accountCryptographicState.V1 ?? accountCryptographicState.V2).private_key,
    organizations: [{ id: oid, key: organizationKeys[oid] }], securityVersion: accountCryptographicState.V1 ? 1 : 2 };
  if (accountCryptographicState.V2) {
    const k = accountCryptographicState.V2;
    profile.accountKeys = { signatureKeyPair: { wrappedSigningKey: k.signing_key },
      securityState: { securityState: k.security_state }, publicKeyEncryptionKeyPair: { signedPublicKey: k.signed_public_key } };
  }
  const server = { server: app, getDeviceId: async () => settings.deviceIdentifier, tokens: { access: token } };
  const login = { name: values.name, type: 1, revisionDate: date, login: { username: values.username, uris: [{ uri: values.uris[0] }] } };
  const view = CipherExport.toView(login);
  const add = view.toSdkCreateCipherRequest();
  const start = results.length;
  status = 200; mode = '';
  const created = await ciphers.create(add);
  const edited = await ciphers.edit({ ...add, id, revisionDate: date, attachments: [], key: created.key });
  await ciphers.edit_partial({ id, folderId: target, favorite: true });
  await ciphers.edit_partial({ id, favorite: true });
  if (oid) {
    await ciphers.share_cipher({ ...edited, favorite: true }, oid, [cid], created);
    await ciphers.update_collection(id, [target]);
    const team = await ciphers.create({ ...add, organizationId: oid, collectionIds: [cid] });
    await ciphers.edit({ ...add, organizationId: oid, id, key: team.key, revisionDate: date, attachments: [] });
    const admin = ciphers.admin();
    const unassigned = { ...team, collectionIds: [] };
    await admin.edit({ ...add, organizationId: oid, id, key: team.key, revisionDate: date, attachments: [] }, unassigned);
    await admin.update_collection(id, [target]);
  }
  await ciphers.soft_delete(id);
  const mid = results.length;
  let raw = await lite.saveCipher(server, userKey, null, { ...values, profile });
  const read = async () => lite.decryptLogin(raw, profile, userKey, 'edit');
  raw = await lite.saveCipher(server, userKey, await read(), { ...values, profile });
  raw = await saveLoginFiling(server, raw, target, true);
  raw = await saveLoginFiling(server, raw, null, true);
  if (oid) {
    const org = { ...values, profile, review: { organizationId: oid, collectionIds: [cid] } };
    raw = await lite.saveCipher(server, userKey, await read(), org);
    const catalog = await lite.encrypt(JSON.stringify({ organizations: [{ id: oid }],
      collections: [cid, target].map(id => ({ id, organizationId: oid })), synchronized: true }), userKey);
    await applyLoginCollections({ server, raw, key: userKey, accountId: 'test', authorize: () => true,
      assignment: { originalCollections: [cid], collections: [target] }, local: { get: async key => ({ [key]: catalog }) } });
    raw = await lite.saveCipher(server, userKey, null, org);
    raw = await lite.saveCipher(server, userKey, await read(), org);
    raw.collectionIds = [];
    raw = await lite.saveCipher(server, userKey, await read(), { ...org, review: { ...org.review, collectionIds: [target] } });
    await applyLoginCollections({ server, raw, key: userKey, accountId: 'test', authorize: () => true,
      assignment: { originalCollections: [], collections: [target] }, local: { get: async key => ({ [key]: catalog }) } });
  }
  await lite.deleteCipher(server, id);
  const deltas = compare(source + ' cipher', results.slice(start, mid), results.slice(mid));
  const team = !!oid;
  const catalog = team && await lite.encrypt(JSON.stringify({ organizations: [{ id: oid }],
    collections: [cid, target].map(id => ({ id, organizationId: oid })), synchronized: true }), userKey);
  const assign = (raw, ids) => applyLoginCollections({ server, raw, key: userKey, accountId: 'test', authorize: () => true,
    assignment: { originalCollections: ids, collections: [target] }, local: { get: async key => ({ [key]: catalog }) } });
  let typedCount = 0;
  for (let type = 2; type <= 8; type++) {
    const tag = types[type];
    const changes = Object.fromEntries((secretFields[tag] ?? []).map(name => [name,
      ['dateOfBirth', 'issueDate', 'expirationDate'].includes(name) ? '2000-02-29' : '字段 ' + name]));
    const row = { type, name: values.name, [tag]: type === 2 ? { type: 0 } : changes, revisionDate: date };
    const input = CipherExport.toView(row).toSdkCreateCipherRequest();
    const edit = key => ({ ...input, id, revisionDate: date, attachments: [], key });
    const begin = results.length;
    const first = await ciphers.create(input);
    const editResult = await ciphers.edit(edit(first.key));
    await ciphers.edit_partial({ id, folderId: target, favorite: true });
    await ciphers.edit_partial({ id, favorite: true });
    if (team) {
      await ciphers.share_cipher({ ...editResult, favorite: true }, oid, [cid], first);
      await ciphers.update_collection(id, [target]);
      const orgCipher = await ciphers.create({ ...input, organizationId: oid, collectionIds: [cid] });
      await ciphers.edit({ ...edit(orgCipher.key), organizationId: oid });
      const admin = ciphers.admin();
      await admin.edit({ ...edit(orgCipher.key), organizationId: oid }, { ...orgCipher, collectionIds: [] });
      await admin.update_collection(id, [target]);
    }
    await ciphers.soft_delete(id);
    const split = results.length;
    const write = (raw, review) => writeTypedCipher(server, userKey, raw, { type, name: row.name, changes, review }, profile);
    let stored = await write(null);
    stored = await write(stored);
    stored = await saveLoginFiling(server, stored, target, true);
    stored = await saveLoginFiling(server, stored, null, true);
    if (team) {
      const review = { organizationId: oid, collectionIds: [cid] };
      stored = await write(stored, review);
      await assign(stored, [cid]);
      stored = await write(null, review);
      stored = await write(stored, review);
      stored = await write({ ...stored, collectionIds: [] }, { organizationId: oid, collectionIds: [target] });
      await assign(stored, []);
    }
    await lite.deleteCipher(server, id);
    assert.equal(compare(tag, results.slice(begin, split), results.slice(split)), 0);
    typedCount += split - begin;
  }
  console.log(source, typedCount, 'paired non-login routes passed');
  for (const owner of oid ? [null, oid] : [null]) {
    const review = owner ? { organizationId: owner, collectionIds: [cid] } : {};
    const initial = results.length;
    const first = await ciphers.create({ ...add, ...review });
    const cred = { credentialId: crypto.randomUUID(), keyType: 'public-key', keyAlgorithm: 'ECDSA', keyCurve: 'P-256',
      keyValue: 'synthetic', rpId: 'example.test', userName: 'test', userHandle: 'dQ', rpName: 'Example',
      userDisplayName: 'Test', counter: 0, discoverable: true, creationDate: new Date(date) };
    const second = { ...cred, credentialId: crypto.randomUUID(), counter: 7 };
    const steps = [cred, second, { ...second, counter: 8 }, null];
    const model = CipherExport.toView(login);
    for (const value of steps) {
      model.login.fido2Credentials = value ? [new Fido2CredentialView(value)] : [];
      await ciphers.edit({ ...model.toSdkCreateCipherRequest(), ...(owner && { organizationId: owner }),
        id, key: first.key, revisionDate: date, attachments: [] });
    }
    const split = results.length;
    let saved = await lite.saveCipher(server, userKey, null, { ...values, profile, review });
    for (const [n, value] of steps.entries()) {
      const item = await lite.decryptLogin(saved, profile, userKey, 'edit');
      const update = !value ? { review: { removePasskey: true } } : n === 2 ? { passkeyCounter: { index: 0, value: 8 } }
        : { passkey: new Fido2CredentialView(value).toSdkFido2CredentialFullView() };
      saved = await lite.saveCipher(server, userKey, item, { ...values, profile, ...update });
      const check = await lite.decryptLogin(saved, profile, userKey, 'passkey');
      assert.equal(check.passkeys?.[0]?.counter, value ? String(value.counter) : undefined);
    }
    assert.equal(compare('passkey', results.slice(initial, split), results.slice(split)), 0);
  }
  console.log(source, oid ? 10 : 5, 'paired passkey routes passed');
  if (profile.securityVersion === 1) {
    const mutation = delta => value => ({ ...value, ...delta });
    const cases = {
      noId: mutation({ id: undefined }), badId: mutation({ id: 'wrong' }), badFolder: mutation({ folderId: 'invalid' }),
      simpleId: mutation({ id: id.replaceAll('-', '') }), bracedId: mutation({ id: '{' + id + '}' }),
      urnId: mutation({ id: 'urn:uuid:' + id }), upperId: mutation({ id: id.toUpperCase() }),
      noCreation: mutation({ creationDate: null }), badTime: mutation({ revisionDate: 'not a date' }),
      localTime: mutation({ creationDate: '2026-01-01T00:00:00' }), noType: mutation({ type: undefined }),
      badType: mutation({ type: 9 }), asString: mutation({ type: '1' }), spelling: mutation({ type: undefined, Type: 1 }),
      special: mutation({ type: undefined, 'R#type': 1 }), alias: mutation({ revisionDate: undefined, RevisionDate: date }),
      duplicate: mutation({ RevisionDate: date }), fullCase: mutation({ revisionDate: undefined, REVISIONDATE: date }),
      noPermissions: mutation({ permissions: null }), invalidAccess: mutation({ permissions: { delete: true } }),
      bool: mutation({ favorite: 'false' }), reprompt: mutation({ reprompt: 42 }), missingEdit: mutation({ edit: undefined }),
      missingView: mutation({ viewPassword: null }), invalidUris: mutation({ login: { uris: [{} , { match: 6 }] } }),
      invalidField: mutation({ fields: [{ type: 5 }] }), invalidHistory: mutation({ passwordHistory: [{}] }),
      badAttachment: mutation({ attachments: [{ size: 5 }] }), badCredential: mutation({ login: { fido2Credentials: [{}] } }),
      invalidKey: mutation({ key: false }), malformedKey: mutation({ key: 'unknown' }),
    };
    for (const [label, mutate] of Object.entries(cases)) {
      changeReply = mutate;
      const official = await run(() => ciphers.create(add));
      const light = await run(() => lite.saveCipher(server, userKey, null, { ...values, profile }));
      assert.equal(official, ['special', 'alias', 'noPermissions', 'missingEdit', 'missingView', 'simpleId', 'bracedId', 'urnId', 'upperId'].includes(label), label);
      assert.equal(official, light, 'response: ' + label);
    }
    changeReply = null;
    console.log(Object.keys(cases).length, 'paired SDK response schema cases passed');
    // Filing metadata is server-authoritative even when a concurrent edit won.
    changeReply = mutation({ favorite: true, folderId: target });
    const sdkOutcome = await run(() => ciphers.create(add));
    const liteOutcome = await run(() => lite.saveCipher(server, userKey, null, { ...values, profile }, undefined,
      (row, sent) => { if (!row.favorite || row.folderId !== target || !matchesSavedLogin(row, sent, row.id, null, {})) throw Error('unconfirmed'); }));
    changeReply = null;
    assert.deepEqual([sdkOutcome, liteOutcome], [true, true], 'server-selected favorite and folder survive validation');
  }
  let importDeltas = 0;
  {
    const ts = new ApiService({ getAccessToken: async () => token, tokenNeedsRefresh: () => false },
      { getDevice: () => 2, getClientType: () => 'browser', getApplicationVersionNumber: () => settings.bitwardenClientVersion,
        packageType: () => 'Chrome Extension' }, { getEnvironment$: () => of({ getApiUrl: () => settings.apiUrl }) },
      null, null, null, async () => {}, null, { activeAccount$: of({ id: userId }) }, { createRequest: (url, opt) => new Request(url, opt) });
    const api = new ImportApiService(ts);
    const items = [
      { ...login, fields: [{ type: 0, name: 'group', value: 'value' }] },
      { type: 2, name: 'note', secureNote: { type: 0 } },
      { type: 3, name: 'card', card: { brand: 'Example' } },
      { type: 4, name: 'identity', identity: { firstName: 'Example' } },
      { type: 6, name: 'bank', bankAccount: { bankName: 'Example' } },
      { type: 7, name: 'license', driversLicense: { firstName: 'Example' } },
      { type: 8, name: 'passport', passport: { surname: 'Example' } },
    ].map(item => ({ ...item, revisionDate: date }));
    const encrypted = await ciphers.encrypt_list(items.map(item => CipherExport.toView(item).toSdkCipherView()));
    const payload = { ciphers: encrypted.map(context => new CipherRequest({ ...context, cipher: Cipher.fromSdkCipher(context.cipher) })),
      folders: [], folderRelationships: [] };
    const draft = await readVaultFile(JSON.stringify({ items }), 'json');
    const upload = () => importVault(server, { profile }, userKey, draft, () => true);
    await api.postImportCiphers(payload);
    await upload();
    importDeltas = compare('import', results.at(-2), results.at(-1));

    const pairs = profile.securityVersion === 1 ? [
      [() => ciphers.create(add), () => lite.saveCipher(server, userKey, null, { ...values, profile })],
      [() => ciphers.soft_delete(id), () => lite.deleteCipher(server, id)],
      [() => api.postImportCiphers(payload), upload],
    ] : [];
    const cases = [200, 201, 202, 204, 301, 302, 303, 307, 308, 400, 401, 403, 404, 409, 412, 413, 415, 422, 429, 500, 502, 503, 504]
      .map(status => [status]).concat(['text/plain', 'application/problem+json', 'application/x+json',
        'application/octet-stream', 'malformed', 'empty', 'interrupt'].map(mode => [200, mode]));
    for (const [official, light] of pairs) for (const scenario of cases) {
      const a = await run(official, ...scenario), b = await run(light, ...scenario);
      assert.equal(a, b, 'outcome for ' + scenario.join(' '));
    }
    if (pairs.length) console.log(cases.length * pairs.length, 'paired status, MIME and transport scenarios passed');
  }
  assert.equal(deltas + importDeltas, 0);
  console.log(source, mid - start, 'paired SDK routes passed');
}
try {
  await verify('v1-pbkdf2-password');
  await verify('v2-pbkdf2-blob');
  await verify('v2-argon2id-blob');
  const rp = 'example.net', requester = 'https://signin.example.org';
  const origin = { origins: [requester] };
  const responseCases = [
    ...[200, 201, 202, 203, 204, 301, 302, 303, 307, 308, 400, 401, 403, 404, 409, 412, 413, 415, 422, 429, 500, 502, 503, 504]
      .map(status => () => status === 204 ? new Response(null, { status }) : Response.json(origin, { status })),
    ...['text/plain', 'application/problem+json', 'Application/JSON', 'application/json;charset=utf-8']
      .map(mime => () => Response.json(origin, { headers: { 'Content-Type': mime } })),
    ...[[1, requester], [], ['invalid', requester],
      [...'abcde'].map(c => 'https://' + c + '.net').concat(requester),
      [...'abcd'].map(c => 'https://' + c + '.net').concat('https://a.com', requester)]
      .map(origins => () => Response.json({ origins })),
    () => new Response('{', { headers: { 'Content-Type': 'application/json' } }),
    () => { throw new TypeError('offline'); },
  ];
  for (const reply of responseCases) {
    const calls = [];
    globalThis.fetch = async (input, init) => {
      const request = new Request(input, init);
      calls.push([request.method, request.url, Object.fromEntries(request.headers), request.mode, request.credentials,
        request.cache, request.redirect, request.referrerPolicy, !!init.signal, await request.text()]);
      return reply();
    };
    const official = await module.exports.isValidRpId(rp, requester);
    const light = await relatedOrigins(rp, requester);
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[1], calls[0]);
    assert.equal(light, official);
  }
  console.log(responseCases.length, 'paired Related Origin checks passed');
} finally {
  globalThis.fetch = originalFetch;
}
