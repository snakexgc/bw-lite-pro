import { accessFixture } from './auth-fixtures.mjs';
import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { pathToFileURL } from 'node:url';
import * as bw from '../platform/bitwarden.js';
import { sealCipherBlob } from '../vault/cipher-blob.js';
import { catalogDetail, catalogItems } from '../vault/item-catalog.js';
import { matchVaultSearch, parseVaultQuery, vaultSearchValues } from '../vault/search.js';
import { vaultResponse } from '../vault/sync-response.js';
import { clearLegacyLists, hydrateLoginPlacement, readVaultIndex, readVaultItem, vaultItemIsCurrent, writeVaultSummary } from '../vault/cache.js';

async function placementChecks(raw, summary, profile, key) {
  const moved = { ...raw, folderId: 'work', sharedFolderIds: ['team', 'support'] };
  const refresh = async (cipher, previous) =>
    (await bw.listVault({ profile, ciphers: [cipher] }, key, new Map([[raw.id, previous]])))[0];
  const filed = await refresh(moved, summary);
  assert.deepEqual(filed, { ...summary, folderId: 'work', collectionIds: ['team', 'support'] });
  assert.deepEqual(bw.toVaultSummary(await bw.decryptLogin(moved, profile, key)), filed);
  assert.equal(await refresh(moved, filed), filed);
  const reassigned = await refresh({ ...moved, collectionIds: ['new'] }, filed);
  assert.deepEqual(reassigned.collectionIds, ['new']);
  assert.deepEqual(await refresh(raw, reassigned), summary);
  assert.equal(bw.isVaultList([{ ...summary, folderId: { name: 'invalid' } }]), false);
  assert.equal(bw.isVaultList([{ ...summary, collectionIds: [{ name: 'invalid' }] }]), false);

  const { folderId, collectionIds, ...legacy } = summary;
  assert.ok(bw.isVaultList([legacy]));
  assert.deepEqual(await refresh(moved, legacy), filed);
  const old = Array.from({ length: 65 }, (_, i) => ({ ...legacy, a: 'account', id: 'login-' + i }));
  const items = [...old, { ...legacy, a: 'other' }, { ...filed, a: 'account' }];
  let directory;
  const reads = [];
  const local = { async get(slots) {
    if (slots === 'account:loginOptions') return { [slots]: directory };
    reads.push(slots.length);
    return Object.fromEntries(slots.map(slot => [slot, { ...moved, id: slot.slice('account:c:'.length) }]));
  } };
  assert.equal(await hydrateLoginPlacement(local, 'account', key, items), false);
  assert.deepEqual(reads, []);
  directory = await bw.encrypt(JSON.stringify({ folders: [], collections: [{ id: 'team' }] }), key);
  assert.equal(await hydrateLoginPlacement(local, 'account', key, items), true);
  assert.deepEqual(reads, [64, 1]);
  assert.deepEqual(old[64], { ...filed, a: 'account', id: 'login-64' });
  assert.equal(items[65].folderId, undefined);
  assert.equal(await hydrateLoginPlacement(local, 'account', key, items), false);
  assert.deepEqual(reads, [64, 1], 'upgraded summaries do not reread ciphers');
}

async function cacheChecks(raw, full, summary, profile, key) {
  const stored = new Map([['account:profile', profile], ['account:ids', [raw.id]], ['account:c:' + raw.id, raw]]);
  const local = {
    get: async keys => Object.fromEntries([keys].flat().filter(k => stored.has(k)).map(k => [k, stored.get(k)])),
    set: async data => Object.entries(data).forEach(([k, v]) => stored.set(k, v)),
    remove: async keys => [keys].flat().forEach(k => stored.delete(k)),
    getKeys: async () => [...stored.keys()],
  };
  const disk = 'account:index8', old = 'account:index4';
  const blocked = { ...profile, loginAllowedOrganizations: [] };
  assert.deepEqual(await bw.listVault({ ciphers: [raw], profile: blocked }, key), []);
  await assert.rejects(bw.decryptLogin(raw, blocked, key, 'fill'));
  stored.set('account:transfer', { policies: [{ type: 15, organizationId: 'restricted', data: [1] }] });
  assert.equal(await vaultItemIsCurrent(local, { ...summary, a: 'account' }), false);
  stored.delete('account:transfer');
  const expected = JSON.parse(JSON.stringify([{ ...summary, a: 'account' }]));
  async function checkDiskIndex() {
    const recovered = await readVaultIndex(local, 'account', key);
    assert.deepEqual(JSON.parse(JSON.stringify(recovered)), expected);
    const plain = JSON.parse(new TextDecoder().decode(await bw.decrypt(stored.get(disk), key)));
    assert.deepEqual(plain, expected);
    assert.ok(bw.isVaultList(plain));
  }
  await checkDiskIndex(); // Build without a server from source ciphers.
  stored.set(old, await bw.encrypt('[]', key));
  stored.set('account:index5', await bw.encrypt('[]', key));
  stored.set('account:summary8', JSON.stringify(expected));
  await clearLegacyLists(local, ['account'], local);
  assert.equal(stored.has('account:summary8'), false, 'a warm session cannot bypass finishing an interrupted index migration');
  await checkDiskIndex();
  assert.ok(!stored.has(old) && !stored.has('account:index5'), 'restart finishes clearing both obsolete indexes');
  stored.set(disk, await bw.encrypt(JSON.stringify([{ ...expected[0], password: 'must not survive' }]), key));
  await checkDiskIndex(); // A stale full row in the new format must be replaced.
  stored.delete(disk);
  const { raw: ignoredRaw, key: ignoredKey, ...oldFields } = full;
  stored.set(old, await bw.encrypt(JSON.stringify([{ ...oldFields, a: 'wrong-account' }]), key));
  stored.delete('account:ids'); // Only the old encrypted index is available for this upgrade.
  await checkDiskIndex();
  assert.equal(stored.has(old), false);

  const selected = await readVaultItem(local, expected[0], key, 'password');
  assert.equal(selected.password, full.password);
  assert.equal(selected.totp, undefined);
  stored.set('account:c:' + raw.id, { ...raw, reprompt: 0 });
  assert.equal(await vaultItemIsCurrent(local, expected[0]), false, 'new policy invalidates already selected data');
  stored.set('account:c:' + raw.id, raw);
  for (const change of [{ rev: 'other' }, { reprompt: false }, { viewPassword: true }]) {
    await assert.rejects(readVaultItem(local, { ...expected[0], ...change }, key, 'password'),
      error => error.messageId === 'loginChanged');
  }
  stored.set('account:ids', [raw.id]);
  const savedIndex = stored.get(disk);
  const wrongKey = crypto.getRandomValues(new Uint8Array(64));
  const warning = mock.method(console, 'warn', () => {});
  try {
    assert.equal(await readVaultIndex(local, 'account', wrongKey), null);
    assert.equal(warning.mock.calls[0].arguments[2].messageId, 'macMismatch');
  } finally { warning.mock.restore(); }
  assert.equal(stored.get(disk), savedIndex, 'an unreadable encrypted vault must not be replaced by an empty list');

  const slot = 'account:summary8';
  stored.set(slot, 'stale');
  const failing = error => ({ ...local, set: async () => { throw error; } });
  assert.equal(await writeVaultSummary(failing(new Error('QUOTA_BYTES quota exceeded')), 'account', 'large'), false);
  assert.equal(stored.has(slot), false);
  stored.set(slot, 'previous');
  await assert.rejects(writeVaultSummary(failing(new Error('ordinary storage failure')), 'account', 'new'), /ordinary storage failure/);
  assert.equal(stored.has(slot), false, 'a stale session snapshot must not survive an interrupted write');
}

export async function vaultSummaryChecks() {
  const key = crypto.getRandomValues(new Uint8Array(64));
  const disposable = key.slice();
  const ciphertext = await bw.encrypt('temporary', disposable);
  bw.clearKey(disposable);
  assert.ok(disposable.every(byte => byte === 0));
  await assert.rejects(bw.decrypt(ciphertext, disposable), /MAC mismatch/);
  const cipherKey = crypto.getRandomValues(new Uint8Array(64));
  const e = value => bw.encrypt(value, cipherKey);
  const url = 'https://example.test/login';
  const checksum = await e(bw.b64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(url)))));
  const raw = {
    type: 1, id: crypto.randomUUID(), revisionDate: '2026-12-01T01:15:00Z', key: await bw.encrypt(cipherKey, key),
    name: await e('Portal'), notes: await e('private note'), reprompt: 1, viewPassword: false,
    login: { username: await e('alice'), password: await e('private password'), totp: await e('private seed'),
      uris: [{ uri: await e(url), uriChecksum: checksum, match: 3 }], fido2Credentials: [{
        rpId: await e('example.test'), credentialId: await e('credential'), userName: await e('alice'),
        keyValue: await e('private signing key'), userHandle: await e('private handle'),
        keyType: await e('public-key'), keyAlgorithm: await e('ECDSA'), keyCurve: await e('P-256'),
        counter: await e('0'), discoverable: await e('true'), creationDate: '2026-01-01T00:00:00+00:00',
      }] },
    fields: [{ type: 1, name: await e('pin'), value: await e('private custom field') }],
  };
  const profile = { privateKey: 'unrelated-invalid-private-key', organizations: [{ id: 'unused', key: 'invalid' }] };
  const sync = { profile, ciphers: [raw] };
  const edit = await bw.decryptLogin(raw, profile, key, 'review');
  assert.equal(edit.fields[0].value, '');
  assert.equal(edit.password, undefined);
  const testSession = { server: 'https://vault.example.test', tokens: { access: accessFixture('test@example.test', 'test') } };
  const fetch = mock.method(globalThis, 'fetch', async (_url, options) => Response.json({ ...JSON.parse(options.body),
    id: raw.id, edit: true, creationDate: '2026-01-01T00:00:00Z', revisionDate: '2026-02-02T00:00:00Z' }));
  try {
    for (const review of [{ fields: [] }, { removePasskey: true }]) {
      await assert.rejects(bw.saveCipher(testSession, key, edit, { ...edit, review }),
        error => error.messageId === 'readOnlyLogin', 'a restricted edit cannot discard a concealed field or passkey');
    }
    const blob = { type: 1, id: 'sealed', revisionDate: '1', data: '{"format_version":99,"data":"sealed fixture"}' };
    for (const purpose of ['edit', 'review']) {
      await assert.rejects(bw.decryptLogin(blob, {}, key, purpose), error => error.messageId === 'unsupportedLoginFormat',
        'an unsupported blob version must not open as an empty editable login');
    }
    await assert.rejects(bw.saveCipher(testSession, key, { raw: blob, id: blob.id, uris: [] }, { name: 'Edited', uris: [] }),
      error => error.messageId === 'unsupportedLoginFormat', 'structured fields cannot update a sealed payload');
    assert.equal(fetch.mock.callCount(), 0);
    const saved = await bw.saveCipher(testSession, key, edit, { ...edit, name: 'Renamed' });
    assert.deepEqual(saved.fields, raw.fields);
    assert.deepEqual(saved.login.fido2Credentials, raw.login.fido2Credentials);
    assert.equal(saved.login.password, raw.login.password);
    assert.equal(saved.login.totp, raw.login.totp);
    const teamField = { type: 0, name: 'Team', value: 'Support', linkedId: null };
    const savedFields = await bw.saveCipher(testSession, key, edit, { ...edit, review: { fields: [teamField, ...edit.fields] } });
    assert.deepEqual(savedFields.fields[1], raw.fields[0], 'editing a visible field retains the original hidden field ciphertext');
    const reopened = await bw.decryptLogin(savedFields, profile, key, 'review');
    assert.deepEqual(reopened.fields[0], teamField);
    for (const fields of [[{ ...edit.fields[0], name: 'Changed' }], [{ ...edit.fields[0], value: 'Changed' }], [...edit.fields, ...edit.fields]]) {
      await assert.rejects(bw.saveCipher(testSession, key, edit, { ...edit, review: { fields } }), { messageId: 'readOnlyLogin' });
    }
    const visible = await bw.decryptLogin({ ...raw, fields: [] }, profile, key, 'review');
    const changed = await bw.saveCipher(testSession, key, visible, { ...visible, review: {
      fields: [{ type: 0, name: 'Project', value: 'Public' }],
    } });
    assert.equal((await bw.decryptLogin(changed, profile, key, 'review')).fields[0].value, 'Public');
  } finally { fetch.mock.restore(); }
  const [summary] = await bw.listVault(sync, key);
  const persisted = structuredClone(raw);
  persisted.login.uris = raw.login.uris.map(({ match, uriChecksum, uri }) => ({ match, uriChecksum, uri }));
  assert.equal(await bw.uriSourceStamp(persisted, profile), summary.uriStamp,
    'storage may reorder object properties without changing any URI or policy');
  const mixed = structuredClone(raw);
  mixed.login.uris.unshift({ uri: await e('https://unverified.test'), match: 1 },
    { uri: await e('https://wrong.test'), uriChecksum: checksum, match: 5 });
  assert.deepEqual((await bw.listVault({ profile, ciphers: [mixed] }, key))[0].uris, [url],
    'keyed login URLs must validate individually');
  assert.deepEqual((await bw.decryptLogin(mixed, profile, key)).m, [3]);
  const keyless = { ...mixed, key: undefined };
  assert.deepEqual((await bw.listVault({ profile: { accountKeys: { securityState: { securityVersion: 2 } } }, ciphers: [keyless] }, cipherKey))[0].uris, [url]);
  assert.deepEqual((await bw.listVault({ profile: {}, ciphers: [keyless] }, cipherKey))[0].uris, ['https://unverified.test', url]);
  {
    const data = { 'u:profile': { privateKey: '' }, 'u:ids': [keyless.id], ['u:c:' + keyless.id]: keyless };
    const local = { get: async slots => Object.fromEntries([slots].flat().map(k => [k, data[k]])),
      set: async values => Object.assign(data, values), remove: async slots => [slots].flat().forEach(k => delete data[k]) };
    assert.deepEqual((await readVaultIndex(local, 'u', cipherKey))[0].uris, [url],
      'pre-upgrade persisted profiles do not establish that unchecked keyless URLs are safe');
    data['u:profile'] = { requireUriChecksums: false };
    delete data['u:index8'];
    assert.deepEqual((await readVaultIndex(local, 'u', cipherKey))[0].uris, ['https://unverified.test', url],
      'confirmed Crypto V1 accounts can use old keyless URLs after sync');
  }
  const cachedUrls = new Map([[summary.id, summary]]);
  const removedChecksum = structuredClone(raw);
  delete removedChecksum.login.uris[0].uriChecksum;
  assert.deepEqual((await bw.listVault({ profile, ciphers: [removedChecksum] }, key, cachedUrls))[0].uris, [],
    'a retained revision cannot override changed URI security inputs');
  assert.ok(bw.isVaultList([summary]));
  assert.deepEqual(JSON.parse(JSON.stringify(summary)), {
    id: raw.id, rev: raw.revisionDate, name: 'Portal', username: 'alice', uris: [url], m: [3], uriStamp: summary.uriStamp,
    folderId: null, collectionIds: [],
    hasPassword: true, hasTotp: true, hasFields: true, note: true, reprompt: true, viewPassword: false, favorite: false,
    passkeys: [{ rpId: 'example.test', credentialId: 'credential', userName: 'alice', discoverable: 'true' }],
  });
  await placementChecks(raw, summary, profile, key);
  assert.equal(bw.isVaultList([{ ...summary, fields: [] }]), false);
  const archived = { ...raw, archivedDate: '2026-12-01T10:00:00Z' };
  assert.deepEqual(await bw.listVault({ profile, ciphers: [archived] }, key, cachedUrls), []);
  await assert.rejects(bw.decryptLogin(archived, profile, key, 'fill'), { messageId: 'loginIncomplete' });
  const details = { ...raw, favorite: true, viewPassword: true,
    attachments: [{ id: 'f', fileName: await e('Receipt.pdf'), sizeName: '1 KB' }],
    passwordHistory: [{ lastUsedDate: '2025-12-01T00:00:00Z', password: await e('old value') }] };
  const detail = await bw.decryptLogin(details, profile, key, 'review');
  assert.deepEqual(detail.attachments, [{ name: 'Receipt.pdf', size: '1 KB' }]);
  assert.deepEqual(detail.passwordHistoryDates, ['2025-12-01T00:00:00Z']);
  assert.equal(detail.history, undefined);
  assert.equal((await bw.decryptLogin(details, profile, key, 'history')).history[0].password, 'old value');
  assert.deepEqual((await bw.decryptLogin({ ...details, viewPassword: false }, profile, key, 'review')).passwordHistoryDates, []);
  await assert.rejects(bw.decryptLogin({ ...details, viewPassword: false }, profile, key, 'history'), { messageId: 'readOnlyLogin' });
  assert.equal((await bw.listVault({ profile, ciphers: [details] }, key, cachedUrls))[0].favorite, true);
  assert.equal(bw.isVaultList([{ ...summary, passkeys: [{ ...summary.passkeys[0], keyValue: 'secret' }] }]), false);
  assert.equal(bw.isVaultList([{ ...summary, m: [{ secret: 'value' }] }]), false);
  const full = await bw.decryptLogin(raw, profile, key, 'full');
  await cacheChecks(raw, full, summary, profile, key);
  assert.deepEqual(bw.toVaultSummary(full), summary);
  assert.equal(bw.isVaultList([full]), false);
  const response = await bw.decryptLogin(raw, profile, key, 'fill');
  assert.equal(response.password, 'private password');
  assert.equal(response.totp, 'private seed');
  assert.equal(response.fields[0].value, 'private custom field');
  assert.equal(response.passkeys, undefined);
  assert.equal(response.notes, undefined);
  const password = await bw.decryptLogin(raw, profile, key, 'password');
  assert.equal(password.password, response.password);
  assert.equal(password.totp, undefined);
  assert.equal(password.key, undefined);
  assert.equal((await bw.decryptLogin(raw, profile, key, 'totp')).totp, response.totp);
  assert.equal((await bw.decryptLogin(raw, profile, key, 'passkey')).passkeys[0].keyValue, 'private signing key');
  await assert.rejects(bw.decryptLogin({ ...raw, deletedDate: 'now' }, profile, key, 'fill'));

  // Corrupted secrets are neither read nor decrypted while browsing the list.
  const damaged = structuredClone(raw);
  damaged.login.password = damaged.login.totp = damaged.login.fido2Credentials[0].keyValue = damaged.notes = damaged.fields[0].value = 'corrupt';
  assert.deepEqual(await bw.listVault({ profile, ciphers: [damaged] }, key), [summary]);
  await assert.rejects(bw.decryptLogin(damaged, profile, key, 'password'));
  const offPath = structuredClone(raw);
  offPath.login.fido2Credentials[0].keyValue = offPath.notes = 'corrupt';
  assert.equal((await bw.decryptLogin(offPath, profile, key, 'fill')).password, response.password);
  offPath.login.password = offPath.fields[0].value = 'corrupt';
  assert.equal((await bw.decryptLogin(offPath, profile, key, 'totp')).totp, response.totp);
  const cachedFull = new Map([[raw.id, full]]);
  assert.deepEqual(await bw.listVault(sync, key, cachedFull), [summary]);
  const previous = new Map([[raw.id, summary]]);
  assert.equal((await bw.listVault(sync, key, previous))[0], summary);
  const unrestricted = { ...raw, viewPassword: true, reprompt: 0 };
  const changed = (await bw.listVault({ profile, ciphers: [unrestricted] }, key, previous))[0];
  assert.ok(!changed.reprompt && changed.viewPassword !== false);

  // Organization keys are unwrapped only for the selected organization, including logins with a separate item key.
  const rsa = await crypto.subtle.generateKey({
    name: 'RSA-OAEP', modulusLength: 2048, publicExponent: Uint8Array.of(1, 0, 1), hash: 'SHA-1',
  }, true, ['encrypt', 'decrypt']);
  const orgKey = crypto.getRandomValues(new Uint8Array(64));
  const wrapped = await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, rsa.publicKey, orgKey);
  const orgProfile = {
    privateKey: await bw.encrypt(new Uint8Array(await crypto.subtle.exportKey('pkcs8', rsa.privateKey)), key),
    organizations: [...profile.organizations, { id: 'selected-org', key: '4.' + bw.b64(wrapped) }],
  };
  const orgItem = { ...raw, organizationId: 'selected-org', key: await bw.encrypt(cipherKey, orgKey) };
  assert.deepEqual(await bw.listVault({ profile: orgProfile, ciphers: [orgItem] }, key),
    [{ ...summary, uriStamp: await bw.uriSourceStamp(orgItem, orgProfile) }]);
  assert.equal((await bw.decryptLogin(orgItem, orgProfile, key, 'fill')).password, response.password);
  const providerKey = crypto.getRandomValues(new Uint8Array(64));
  const provider = { ...orgProfile, organizations: [{ id: 'selected-org', key: 'unusable direct key' }],
    providers: [{ id: 'provider', key: '4.' + bw.b64(await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, rsa.publicKey, providerKey)) }],
    providerOrganizations: [{ id: 'selected-org', providerId: 'provider', key: await bw.encrypt(orgKey, providerKey) }] };
  assert.equal((await bw.decryptLogin(orgItem, provider, key, 'fill')).password, response.password);
  const fromApi = { Profile: { Organizations: [], ProviderOrganizations: [{ ProviderId: 'p', Id: 'o' }] },
    CIPHERS: [{ Id: 'i', Login: { PasswordRevisionDate: 'date' }, VIEWPASSWORD: false }], Policies: [{ Data: { KeyKeptAsSent: true } }] };
  assert.deepEqual(vaultResponse(fromApi), { profile: { organizations: [], providerOrganizations: [{ providerId: 'p', id: 'o' }] },
    ciphers: [{ id: 'i', login: { passwordRevisionDate: 'date' }, viewPassword: false }], policies: [{ data: { KeyKeptAsSent: true } }] });
  assert.throws(() => vaultResponse({ viewPassword: false, ViewPassword: true }));
  const partial = { ...orgItem, folderId: 'org-folder', sharedFolderIds: ['shared'],
    partialData: JSON.stringify({ name: await e('Public name'), username: raw.login.username, uris: [
      { uri: await e('https://invalid.example'), uriChecksum: checksum }, raw.login.uris[0] ], password: raw.login.password }) };
  const state = { 'a:catalogIds': [partial.id], 'a:transfer': { policies: [] }, 'a:profile': provider, ['a:c:' + partial.id]: partial };
  const store = { get: async slots => Object.fromEntries(slots.map(slot => [slot, state[slot]])) };
  const [description] = await catalogItems(store, 'a', key);
  assert.deepEqual([description.folderId, description.collectionIds], ['org-folder', ['shared']]);
  assert.equal(Object.hasOwn(description, 'organizationId'), false);
  assert.deepEqual([description.name, description.uris, description.restricted], ['Public name', [url], true]);
  assert.equal(Object.hasOwn(description, 'username'), false);
  const restricted = await catalogDetail(store, description, key);
  assert.deepEqual(restricted.data, { name: 'Public name', login: { uris: [{ uri: url }] } });
  assert.deepEqual(restricted.attachments, []);
  assert.equal(restricted.data.login.password, undefined);
  const personalPartial = { ...partial, organizationId: null };
  state['a:c:' + partial.id] = personalPartial;
  assert.deepEqual(await catalogItems(store, 'a', key), []);
  assert.equal(await catalogDetail(store, description, key), null);

  const data = await sealCipherBlob({ name: 'Alice', typeData: { type: 'login', username: 'Bob' } },
    cipherKey, bw.wrapVaultKey, bw.b64);
  state['a:catalogIds'] = [archived.id, 'trash', 'damaged'];
  state['a:c:' + archived.id] = archived;
  state['a:c:trash'] = { ...raw, id: 'trash', deletedDate: 'now', data };
  state['a:c:damaged'] = { ...archived, id: 'damaged', login: { ...raw.login, username: 'corrupt' } };
  const catalog = await catalogItems(store, 'a', key);
  assert.deepEqual(catalog.map(item => [item.group, item.name, item.username]), [
    ['archive', 'Portal', 'alice'], ['trash', 'Alice', 'Bob'], ['archive', 'Portal', undefined],
  ]);
  assert.deepEqual(catalog[2].uris, [url], 'a damaged username does not hide the item or its websites');
  const search = (text, modes = {}) => {
    const query = parseVaultQuery(text);
    const values = [...catalog, description].map(item => vaultSearchValues(item, query, modes));
    return matchVaultSearch(values, query, modes);
  };
  assert.deepEqual(search('u:Alice'), [0]);
  assert.deepEqual(search('!U:alice'), [1, 2, 3]);
  assert.deepEqual(search('u:example.test'), []);
  assert.deepEqual(search('u:^B.*$', { regex: true, matchCase: true }), [1]);
  assert.deepEqual(search('u:.*', { regex: true }), [0, 1], 'unreadable and restricted usernames are unavailable');
  const modernPublic = await crypto.subtle.importKey('spki', await crypto.subtle.exportKey('spki', rsa.publicKey),
    { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt']);
  const wrappedSha256 = await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, modernPublic, orgKey);
  for (const [type, payload] of [[3, wrappedSha256], [5, wrappedSha256], [6, wrapped]]) {
    const wrappedKey = type + '.' + bw.b64(payload) + (type > 4 ? '|' + bw.b64(new Uint8Array(32)) : '');
    const newer = { accountKeys: { publicKeyEncryptionKeyPair: { wrappedPrivateKey: orgProfile.privateKey } },
      organizationsNew: [{ id: 'selected-org', key: wrappedKey }] };
    assert.equal((await bw.decryptLogin(orgItem, newer, key, 'fill')).password, response.password);
  }

  const size = 1000;
  const login = { username: raw.login.username, uris: raw.login.uris, password: raw.login.password,
    totp: raw.login.totp, fido2Credentials: raw.login.fido2Credentials };
  const ciphers = Array.from({ length: size }, (_, i) => ({
    id: 'item-' + i, type: 1, revisionDate: '1', name: raw.name, notes: raw.notes, login, fields: raw.fields,
  }));
  const started = performance.now();
  const rows = await bw.listVault({ profile, ciphers }, cipherKey);
  const built = performance.now();
  const byId = new Map(rows.map(row => [row.id, row]));
  const refreshed = await bw.listVault({ profile, ciphers }, cipherKey, byId);
  const reused = performance.now();
  assert.equal(rows.length, size);
  assert.ok(refreshed.every(row => row === byId.get(row.id)));
  assert.equal(rows.filter(row => row.username === 'alice' && row.uris.includes(url)).length, size);
  const searched = performance.now();
  const one = await bw.decryptLogin(ciphers[size - 1], profile, cipherKey, 'fill');
  assert.equal(one.password, 'private password');
  const filled = performance.now();
  console.log(`Vault summaries: ${size} fixtures, cold ${Math.round(built - started)} ms, unchanged ${Math.round(reused - built)} ms, search ${(searched - reused).toFixed(1)} ms, one fill ${(filled - searched).toFixed(1)} ms`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await vaultSummaryChecks();
