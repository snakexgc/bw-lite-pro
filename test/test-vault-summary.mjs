import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { pathToFileURL } from 'node:url';
import * as bw from '../bw.js';
import { readVaultIndex, readVaultItem, writeVaultSummary } from '../vault-cache.js';

async function cacheChecks(raw, full, summary, profile, key) {
  const stored = new Map([['account:profile', profile], ['account:ids', [raw.id]], ['account:c:' + raw.id, raw]]);
  const local = {
    get: async keys => Object.fromEntries([keys].flat().filter(k => stored.has(k)).map(k => [k, stored.get(k)])),
    set: async data => Object.entries(data).forEach(([k, v]) => stored.set(k, v)),
    remove: async keys => [keys].flat().forEach(k => stored.delete(k)),
    getKeys: async () => [...stored.keys()],
  };
  const disk = 'account:index5', old = 'account:index4';
  const expected = JSON.parse(JSON.stringify([{ ...summary, a: 'account' }]));
  async function checkDiskIndex() {
    const recovered = await readVaultIndex(local, 'account', key);
    assert.deepEqual(JSON.parse(JSON.stringify(recovered)), expected);
    const plain = JSON.parse(new TextDecoder().decode(await bw.decrypt(stored.get(disk), key)));
    assert.deepEqual(plain, expected);
    assert.ok(bw.isVaultList(plain));
  }
  await checkDiskIndex(); // Build without a server from source ciphers.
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

  const slot = 'account:summary';
  stored.set(slot, 'stale');
  const failing = error => ({ ...local, set: async () => { throw error; } });
  assert.equal(await writeVaultSummary(failing(new Error('QUOTA_BYTES quota exceeded')), 'account', 'large'), false);
  assert.equal(stored.has(slot), false);
  stored.set(slot, 'previous');
  await assert.rejects(writeVaultSummary(failing(new Error('ordinary storage failure')), 'account', 'new'), /ordinary storage failure/);
  assert.equal(stored.get(slot), 'previous');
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
  const raw = {
    type: 1, id: 'selected', revisionDate: '1', key: await bw.encrypt(cipherKey, key),
    name: await e('Portal'), notes: await e('private note'), reprompt: 1, viewPassword: false,
    login: { username: await e('alice'), password: await e('private password'), totp: await e('private seed'),
      uris: [{ uri: await e(url), match: 3 }], fido2Credentials: [{
        rpId: await e('example.test'), credentialId: await e('credential'), userName: await e('alice'),
        keyValue: await e('private signing key'), userHandle: await e('private handle'),
      }] },
    fields: [{ type: 1, name: await e('pin'), value: await e('private custom field') }],
  };
  const profile = { privateKey: 'unrelated-invalid-private-key', organizations: [{ id: 'unused', key: 'invalid' }] };
  const sync = { profile, ciphers: [raw] };
  const [summary] = await bw.listVault(sync, key);
  assert.ok(bw.isVaultList([summary]));
  assert.deepEqual(JSON.parse(JSON.stringify(summary)), {
    id: raw.id, rev: '1', name: 'Portal', username: 'alice', uris: [url], m: [3],
    hasPassword: true, hasTotp: true, hasFields: true, note: true, reprompt: true, viewPassword: false,
    passkeys: [{ rpId: 'example.test', credentialId: 'credential', userName: 'alice' }],
  });
  assert.equal(bw.isVaultList([{ ...summary, fields: [] }]), false);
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
  assert.deepEqual(await bw.listVault({ profile: orgProfile, ciphers: [orgItem] }, key), [summary]);
  assert.equal((await bw.decryptLogin(orgItem, orgProfile, key, 'fill')).password, response.password);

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
