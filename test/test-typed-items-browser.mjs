import assert from 'node:assert/strict';
import { popupUrl as extensionPopupUrl } from '../platform/extension.js';
import { createServer } from 'node:http';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { b64, decStr, encrypt, makeMasterKey, stretch } from '../platform/bitwarden.js';
import { mapContent, readItem } from '../transfer/cipher-codec.js';
import { loadBitwardenSdk } from '../platform/sdk.js';
import { accessFixture } from './auth-fixtures.mjs';

const cases = [
  { type: 2, key: 'secureNote', values: {}, editField: 'notes' },
  { type: 3, key: 'card', values: { number: '4111111111111111', cardholderName: 'Cardholder fixture' }, editField: 'cardholderName' },
  { type: 4, key: 'identity', values: { firstName: 'Personal fixture', city: 'Seattle' }, editField: 'firstName' },
  { type: 5, key: 'sshKey', values: {}, editField: 'notes' },
  { type: 6, key: 'bankAccount', values: { bankName: 'Bank fixture', iban: 'US000001' }, editField: 'bankName' },
  { type: 7, key: 'driversLicense', values: { firstName: 'Driver fixture', licenseNumber: 'L123456' }, editField: 'firstName' },
  { type: 8, key: 'passport', values: { surname: 'Passport fixture', passportNumber: 'P123456' }, editField: 'surname' },
];
const revision = new Date().toISOString();
const userKey = crypto.getRandomValues(new Uint8Array(64)), orgKey = crypto.getRandomValues(new Uint8Array(64));
const orgId = crypto.randomUUID(), collectionId = crypto.randomUUID(), folderId = crypto.randomUUID();
const rsa = await crypto.subtle.generateKey({ name: 'RSA-OAEP', hash: 'SHA-256', modulusLength: 2048,
  publicExponent: Uint8Array.of(1, 0, 1) }, true, ['encrypt', 'decrypt']);
const profile = { id: crypto.randomUUID(), privateKey: await encrypt(new Uint8Array(await crypto.subtle.exportKey('pkcs8', rsa.privateKey)), userKey),
  organizations: [{ id: orgId, name: 'Organization fixture', status: 2, type: 2, enabled: true, usePolicies: true,
    key: '3.' + b64(await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, rsa.publicKey, orgKey)) }] };
const ciphers = new Map(), writes = [], unexpected = [];
const access = accessFixture('typed@example.test', profile.id);
let sshFeatures = {}, configCalls = 0;
const sync = { profile, folders: [{ id: folderId, name: await encrypt('Work folder', userKey) }],
  collections: [{ id: collectionId, organizationId: orgId, name: await encrypt('Team collection', orgKey), object: 'collectionDetails' }] };
async function seed(name, type, content, overrides) {
  const { key } = cases.find(test => test.type === type);
  const owner = overrides.organizationId ? orgKey : userKey;
  const id = crypto.randomUUID();
  const fields = await mapContent({ type, name, [key]: content }, value => encrypt(value, owner), 'encrypt');
  ciphers.set(id, { ...fields, type, id, creationDate: revision, revisionDate: revision, edit: true, viewPassword: true, ...overrides });
  return id;
}
const org = { organizationId: orgId, collectionIds: [collectionId] };
const readOnlyId = await seed('Read-only identity', 4, { firstName: 'Read-only fixture' }, { ...org, edit: false });
const hiddenId = await seed('Concealed card', 3, { number: '4500000000000108', cardholderName: 'Visible holder' }, { ...org, viewPassword: false });
await seed('Archived note', 2, { type: 0 }, { archivedDate: revision });
await seed('Discarded note', 2, { type: 0 }, { deletedDate: revision });
await seed('Protected passport', 8, { surname: 'Protected fixture' }, { reprompt: 1 });
await seed('PAM item', 3, { number: '4000000000000002' }, { ...org, partialData: { name: await encrypt('PAM item', orgKey) } });

const server = createServer(async (request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  const json = (value, status = 200) => {
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(JSON.stringify(value));
  };
  try {
    if (request.method === 'POST' && path === '/identity/connect/token') {
      assert.equal(request.headers.authorization, undefined);
      return json({ access_token: access, token_type: 'Bearer', refresh_token: 'fixture' });
    }
    assert.ok(request.headers.authorization === 'Bearer ' + access);
    if (request.method === 'GET' && path === '/api/config') {
      configCalls++;
      return json({ featureStates: sshFeatures });
    }
    if (request.method === 'GET' && path === '/api/sync') return json({ ...sync, ciphers: [...ciphers.values()] });
    if (request.method === 'GET' && path === '/api/accounts/revision-date') return json(Date.now());
    if (request.method === 'POST' && path === '/api/folders') {
      const chunks = [];
      for await (const part of request) chunks.push(part);
      const body = JSON.parse(Buffer.concat(chunks));
      const folder = { id: crypto.randomUUID(), name: body.name, revisionDate: new Date().toISOString() };
      sync.folders.push(folder);
      return json(folder);
    }
    const [, id] = /^\/api\/ciphers\/([\da-f-]{36})(?:\/(?:partial|share|delete))?$/.exec(path) ?? [];
    if (request.method === 'GET' && id && ciphers.has(id)) return json(ciphers.get(id));
    const creating = ['/api/ciphers', '/api/ciphers/create'].includes(path) && request.method === 'POST';
    assert.ok(creating || (request.method === 'PUT' && id && ciphers.has(id)), request.method + ' ' + path);
    const chunks = [];
    for await (const part of request) chunks.push(part);
    if (path.endsWith('/delete')) {
      assert.equal(chunks.length, 0);
      ciphers.get(id).deletedDate = new Date().toISOString();
      writes.push({ id, method: request.method, path });
      response.writeHead(204);
      return response.end();
    }
    const body = JSON.parse(Buffer.concat(chunks)), cipherId = id ?? crypto.randomUUID();
    const existing = ciphers.get(cipherId);
    const raw = { creationDate: new Date().toISOString(), edit: true, viewPassword: true, passwordHistory: [], ...existing, ...(body.cipher ?? body),
      ...(body.collectionIds && { collectionIds: body.collectionIds }), id: cipherId, revisionDate: new Date().toISOString() };
    ciphers.set(cipherId, raw);
    writes.push({ id: cipherId, method: request.method, path, body });
    return json(raw);
  } catch (error) {
    unexpected.push(error);
    return json({}, 400);
  }
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const endpoint = 'http://127.0.0.1:' + server.address().port;
const extension = resolve(process.argv[2] ?? '.');
let context;
try {
  context = await chromium.launchPersistentContext('', { channel: 'chromium', headless: true, locale: 'en-US',
    viewport: { width: 380, height: 580 }, env: { ...process.env, LANGUAGE: 'en_US' },
    args: ['--lang=en-US', `--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
  context.setDefaultTimeout(10000);
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  const page = await context.newPage();
  await page.goto(await worker.evaluate(extensionPopupUrl));
  await page.locator('#login-form').waitFor();
  const account = { id: 'typed-fixture', label: 'Typed fixture', email: 'typed@example.test', server: endpoint,
    tokens: { access, refresh: 'fixture' }, kdf: { kdf: 0, kdfIterations: 5000 } };
  account.protectedKey = await encrypt(userKey, await stretch(await makeMasterKey('fixture master', account.email, account.kdf)));
  await worker.evaluate(async ({ account, encoded }) => {
    await chrome.storage.local.set({ accounts: [account] });
    await chrome.storage.session.set({ [account.id + ':key']: encoded });
  }, { account, encoded: b64(userKey) });
  await page.reload();
  const add = page.locator('#vault-new'), dialog = page.locator('#vault-new-dialog');
  const choose = type => dialog.locator('[data-new-type="' + type + '"]').click();
  await add.click();
  await dialog.waitFor();
  assert.deepEqual(await dialog.locator('[data-new-type]').allTextContents(),
    ['Login', 'Card', 'Identity', 'Secure note', 'Folder']);
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  await add.click();
  await choose('folder');
  await page.locator('#folder-name').fill('    ');
  await page.locator('#add-folder button[type="submit"]').click();
  await page.getByText('Enter a folder name.').waitFor();
  assert.equal(sync.folders.length, 1);
  const newFolder = 'Review folder';
  await page.locator('#folder-name').fill(newFolder);
  await page.locator('#folder-name').press('Enter');
  const createdFolder = page.locator('.vault-category').filter({ hasText: newFolder });
  await createdFolder.waitFor();
  assert.equal(sync.folders.length, 2);
  assert.equal(await decStr(sync.folders[1].name, userKey), newFolder);
  assert.equal(await createdFolder.locator('.category-count').innerText(), '0');
  await createdFolder.click();
  await add.click();
  await choose(1);
  assert.equal(await page.locator('#save-folder').inputValue(), sync.folders[1].id);
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.locator('.vault-back').click();
  await page.locator('.vault-all').click();
  const button = name => page.getByRole('button', { name, exact: true });
  const open = async name => {
    const card = page.locator('.login-card').filter({ has: page.getByRole('heading', { name, exact: true }) });
    await card.getByRole('button', { name: 'View', exact: true }).click();
  };
  const submit = async () => {
    const count = writes.length;
    await button('Save').click();
    const error = page.getByRole('alert').filter({ hasText: /\S/ });
    await page.locator('#search').or(error).first().waitFor();
    if (await error.count()) assert.fail('Typed save failed: ' + await error.first().innerText());
    await page.locator('#search').waitFor();
    assert.equal(writes.length, count + 1, 'one write per save');
    return writes.at(-1);
  };
  const newForm = async type => {
    await button('new').click();
    await choose(type > 4 ? 1 : type);
    if (type > 4) await page.locator('#save-type').selectOption(String(type));
    await page.locator('#edit-login').waitFor({ state: 'detached' });
    assert.equal(await page.locator('#save-type').inputValue(), String(type));
  };
  for (const { type, key, values, editField } of cases) {
    const name = 'Browser ' + key, notes = 'Notes for ' + key;
    await newForm(type);
    await page.locator('#save-name').fill(name);
    if (type === 7 || type === 8) {
      const dates = await page.locator('.editor-section input[type=date]').evaluateAll(inputs => {
        const height = document.querySelector('#save-name').getBoundingClientRect().height;
        return inputs.length > 0 && inputs.every(input => input.getBoundingClientRect().height === height);
      });
      assert.ok(dates, key + ' date pickers match the height of text fields');
    }
    assert.ok(await page.locator('#save-notes').isVisible(), 'notes are visible as soon as the editor opens');
    await page.locator('#save-notes').fill(notes);
    for (const [field, value] of Object.entries(values)) await page.locator('#typed-' + field).fill(value);
    if (type === 5) {
      const fixture = JSON.parse(await readFile(new URL('./ssh-import-fixture.json', import.meta.url), 'utf8'));
      const originalKey = await page.locator('#typed-publicKey').inputValue();
      await page.evaluate(text => Object.defineProperty(navigator, 'clipboard', { configurable: true,
        value: { readText: async () => text } }), fixture.pem);
      await button('Import private key').click();
      const passphrase = page.locator('#ssh-import-password');
      await passphrase.waitFor();
      await passphrase.fill('incorrect');
      await passphrase.press('Enter');
      await page.getByText('The passphrase did not unlock this private key.').waitFor();
      assert.equal(await page.locator('#typed-publicKey').inputValue(), originalKey);
      await passphrase.fill(fixture.passphrase);
      await passphrase.press('Enter');
      await page.waitForFunction(expected => document.querySelector('#typed-publicKey').value === expected, fixture.publicKey);
      assert.equal(await page.locator('#typed-publicKey').getAttribute('readonly'), '');
      for (const field of ['publicKey', 'privateKey', 'keyFingerprint']) values[field] = await page.locator('#typed-' + field).inputValue();
      assert.match(values.privateKey, /^-----BEGIN OPENSSH PRIVATE KEY-----/);
      assert.match(values.publicKey, /^ssh-ed25519 /);
      const publicBlob = Buffer.from(values.publicKey.split(' ')[1], 'base64');
      assert.equal(values.keyFingerprint, 'SHA256:' + createHash('sha256').update(publicBlob).digest('base64').replace(/=+$/, ''));
    }
    const created = await submit();
    assert.equal(created.method + ' ' + created.path, 'POST /api/ciphers');
    assert.equal(created.body.type, type);
    const wireText = JSON.stringify(created.body);
    for (const plain of [name, notes, ...Object.values(values)]) assert.ok(!wireText.includes(plain), 'wire contains only encrypted values');
    const plain = await readItem(created.body, userKey);
    assert.equal(plain.name, name);
    assert.equal(plain.notes, notes);
    if (type === 2) assert.equal(plain.secureNote.type, 0);
    for (const [field, value] of Object.entries(values)) assert.equal(plain[key][field], value);
    await open(name);
    await button('Edit').click();
    const changed = 'Updated ' + key;
    await page.locator(editField === 'notes' ? '#save-notes' : '#typed-' + editField).fill(changed);
    const edited = await submit();
    assert.equal(edited.method + ' ' + edited.path, 'PUT /api/ciphers/' + created.id);
    const updated = await readItem(edited.body, userKey);
    assert.equal((editField === 'notes' ? updated : updated[key])[editField], changed);
    for (const [field, value] of Object.entries(values)) if (field !== editField) assert.equal(updated[key][field], value);
  }

  const chooseOrganization = async () => {
    await page.locator('#save-owner').selectOption(orgId);
    await page.getByRole('checkbox', { name: 'Team collection', exact: true }).check();
  };
  await newForm(2);
  await page.locator('#save-name').fill('Organization note');
  await chooseOrganization();
  const createdForTeam = await submit();
  assert.equal(createdForTeam.method + ' ' + createdForTeam.path, 'POST /api/ciphers/create');
  assert.deepEqual(createdForTeam.body.collectionIds, [collectionId]);
  assert.equal((await readItem(createdForTeam.body.cipher, orgKey)).name, 'Organization note');
  await open('Browser identity');
  await button('Edit').click();
  await chooseOrganization();
  await page.locator('#save-confirm-transfer').check();
  const shared = await submit();
  assert.equal(shared.method + ' ' + shared.path, 'PUT /api/ciphers/' + shared.id + '/share');
  assert.deepEqual(shared.body.collectionIds, [collectionId]);
  assert.equal((await readItem(shared.body.cipher, orgKey)).identity.firstName, 'Updated identity');
  await assert.rejects(readItem(shared.body.cipher, userKey));

  await open('Read-only identity');
  await button('Edit').click();
  assert.equal(await page.locator('#save-name:enabled, #typed-firstName:enabled').count(), 0);
  assert.equal(await button('Delete').count(), 0);
  await page.locator('#save-favorite').check();
  await page.locator('#save-folder').selectOption(folderId);
  const partial = await submit();
  assert.equal(partial.method + ' ' + partial.path, 'PUT /api/ciphers/' + readOnlyId + '/partial');
  assert.deepEqual(partial.body, { folderId, favorite: true });

  await open('Concealed card');
  assert.ok(!(await page.locator('body').innerText()).includes('4500000000000108'));
  assert.ok(!await page.locator('input').evaluateAll(inputs => inputs.some(input => input.value === '4500000000000108')));
  await button('Edit').click();
  assert.deepEqual(await page.locator('input,textarea').evaluateAll(inputs =>
    inputs.map(input => input.value).filter(value => value === '4500000000000108')), []);
  assert.equal(await page.locator('#typed-number:enabled').count(), 0);
  await page.locator('#typed-cardholderName').fill('New visible holder');
  const concealed = await submit();
  assert.equal(concealed.path, '/api/ciphers/' + hiddenId);
  const afterHidden = await readItem(ciphers.get(hiddenId), orgKey);
  assert.equal(afterHidden.card.number, '4500000000000108');
  assert.equal(afterHidden.card.cardholderName, 'New visible holder');

  await open('Browser driversLicense');
  await button('Edit').click();
  const beforeDelete = writes.length;
  await button('Delete').click();
  assert.equal(writes.length, beforeDelete);
  await button('Sure?').click();
  await page.locator('#search').waitFor();
  const removed = writes.at(-1);
  assert.equal(removed.method + ' ' + removed.path, 'PUT /api/ciphers/' + removed.id + '/delete');
  const permittedWrites = writes.length;
  for (const [group, name] of [['active', 'PAM item'], ['archive', 'Archived note'], ['trash', 'Discarded note']]) {
    if (group !== 'active') {
      await page.locator('.vault-back').click();
      await page.locator('.vault-category[data-category="' + group + '"]').click();
    }
    await open(name);
    assert.equal(await button('Edit').count(), 0);
    await button('Back').click();
  }
  await page.locator('.vault-back').click();
  await page.locator('.vault-all').click();
  await open('Protected passport');
  const password = page.getByLabel('Master password for Protected passport', { exact: true });
  await password.fill('wrong fixture master');
  await button('Continue').click();
  await page.getByText('Wrong master password', { exact: true }).waitFor();
  assert.equal(await button('Edit').count(), 0);
  await password.fill('fixture master');
  await button('Continue').click();
  await button('Edit').waitFor();
  await button('Back').click();
  const { privateKey: ec } = generateKeyPairSync('ec', { namedCurve: 'secp384r1' });
  const ecPem = ec.export({ type: 'pkcs8', format: 'pem' });
  const sdk = await loadBitwardenSdk();
  const gated = [
    ['ecdsa-sha2-nistp384', ecPem, 'ssh-ecdsa'],
    ['ssh-mldsa44-ed25519', sdk.generate_ssh_key('MlDsa44Ed25519').privateKey, 'post-quantum-ssh-keys'],
    ['ssh-mldsa87-p384', sdk.generate_ssh_key('MlDsa87P384').privateKey, 'post-quantum-ssh-keys'],
  ];
  for (const [algorithm, pem, flag] of gated) for (const enabled of [false, true]) {
    sshFeatures = { 'ssh-ecdsa': !enabled, 'post-quantum-ssh-keys': !enabled, [flag]: enabled };
    await worker.evaluate(() => chrome.storage.local.remove('typed-fixture:serverConfig'));
    await page.reload();
    await page.locator('#search').waitFor();
    await newForm(5);
    const generated = await page.locator('#typed-publicKey').inputValue();
    await page.evaluate(pem => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: async () => pem } }), pem);
    const calls = configCalls;
    await button('Import private key').click();
    if (enabled) {
      await page.waitForFunction(algorithm => document.querySelector('#typed-publicKey').value.startsWith(algorithm + ' '), algorithm);
    } else {
      await page.getByText('This SSH key type is unavailable.').waitFor();
      assert.equal(await page.locator('#typed-publicKey').inputValue(), generated);
    }
    assert.equal(configCalls, calls + 1, 'one authenticated feature lookup for ' + algorithm);
  }
  await page.reload();
  await page.locator('#search').waitFor();
  await page.locator('.vault-all').click();
  await open('Browser sshKey');
  await button('Edit').click();
  await page.locator('#typed-publicKey').waitFor();
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
    readText: () => new Promise(done => { globalThis.finishClipboard = done; }),
  } }));
  await button('Import private key').click();
  await page.waitForFunction(() => typeof globalThis.finishClipboard === 'function');
  const sshId = writes.find(w => w.body?.type === 5).id;
  await page.evaluate(async slot => {
    const raw = (await chrome.storage.local.get(slot))[slot];
    await chrome.storage.local.set({ [slot]: { ...raw, edit: false, viewPassword: false } });
  }, account.id + ':c:' + sshId);
  await page.locator('#search').waitFor();
  await page.evaluate(pem => globalThis.finishClipboard(pem), ecPem);
  assert.equal(await page.locator('#typed-privateKey').count(), 0);
  assert.equal(writes.length, permittedWrites);
  sync.policiesNew = [{ type: 15, enabled: true, organizationId: orgId, data: [3] }];
  await page.locator('#sync').click();
  await page.getByRole('heading', { name: 'Concealed card', exact: true }).waitFor({ state: 'detached' });
  assert.equal(await page.getByRole('heading', { name: 'Browser card', exact: true }).count(), 0);
  await page.getByRole('heading', { name: 'Browser secureNote', exact: true }).waitFor();
  await button('new').click();
  await dialog.waitFor();
  assert.equal(await dialog.locator('[data-new-type="3"]').count(), 0);
  await choose(1);
  await page.locator('#save-type').waitFor();
  assert.equal(await page.locator('#save-type option[value="3"]').count(), 0);
  assert.equal(writes.length, permittedWrites);
  assert.deepEqual(unexpected, []);
  console.log('Chromium created and edited all seven non-login item types and enforced typed item permissions.');
} finally {
  await context?.close();
  server.closeAllConnections();
  await new Promise(done => server.close(done));
}
