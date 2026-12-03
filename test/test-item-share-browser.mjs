import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';
import { readSend } from '../send-model.js';
import { canShareItem } from '../vault/item-share.js';
import { sendPolicyFromSync } from '../send-policy.js';

const server = 'https://vault.example.test', extension = resolve(process.argv[2] ?? '.');
const source = crypto.randomUUID(), destination = crypto.randomUUID(), group = crypto.randomUUID();
const basic = { type: 1, organizationId: 'org', collectionIds: ['shared'] };
const org = { id: 'org', type: 2, status: 2, enabled: true, usePolicies: true };
const access = (permission, policy, organization = org) => sendPolicyFromSync({
  profile: { premium: true, organizations: [organization] }, collections: [{ id: 'shared', ...permission }],
  policies: policy ? [{ organizationId: 'org', enabled: true, type: 21, data: policy }] : [],
});
assert.ok(canShareItem(access({}), basic));
for (const policy of [{ disableSend: true }, { allowedSendTypes: [0, 1] }, { whoCanAccess: 1 }]) {
  assert.equal(canShareItem(access({}, policy), basic), false);
}
for (const permission of [{ hidePasswords: true }, { readOnly: true }]) {
  assert.equal(canShareItem(access(permission), basic), false);
  assert.ok(canShareItem(access(permission, null, { ...org, type: 1, allowAdminAccessToAllCollectionItems: true }), basic));
}
for (const flags of [{ type: 5 }, { viewPassword: false }, { partialData: {} }, { archivedDate: 'now' }, { deletedDate: 'now' }]) {
  assert.equal(canShareItem(access({}), { ...basic, ...flags }), false);
}
const context = await chromium.launchPersistentContext('', { channel: 'chromium', headless: true, locale: 'en-US',
  env: { ...process.env, LANGUAGE: 'en_US' }, args: ['--lang=en-US', '--disable-extensions-except=' + extension, '--load-extension=' + extension] });
try {
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  let enabled = false, configRequests = 0, row, reads = 0, deletes = 0, posts = 0;
  await page.route(server + '/api/config', route => {
    assert.equal(route.request().headers().authorization, 'Bearer fixture');
    configRequests++;
    return route.fulfill({ json: { featureStates: { 'pm-34203-temporary-item-sharing': enabled } } });
  });
  await page.route(server + '/api/sends', route => {
    const request = route.request();
    assert.equal(request.method(), 'POST');
    assert.ok(!request.postData().includes('fixture secret'));
    posts++;
    row = { ...request.postDataJSON(), id: destination, accessId: 'fixture-access', accessCount: 0,
      revisionDate: new Date().toISOString() };
    return route.fulfill({ json: row });
  });
  await page.route(server + '/api/sends/' + destination, route => {
    if (route.request().method() === 'DELETE') { deletes++; return route.fulfill({ status: 204 }); }
    assert.equal(route.request().method(), 'GET');
    reads++;
    return route.fulfill({ json: row });
  });
  await page.goto(new URL('popup.html', worker.url()).href);
  await page.locator('#login-form').waitFor();
  const userKey = await page.evaluate(async ({ server, source, group }) => {
    const bw = await import('./bw.js'), { mapContent } = await import('./transfer/cipher-codec.js');
    const key = crypto.getRandomValues(new Uint8Array(64)), text = value => bw.encrypt(value, key);
    const date = new Date().toISOString();
    const data = { name: 'Source for sharing', type: 1, notes: 'Shared note', login: {
      username: 'alice', password: 'fixture secret', uris: [], fido2Credentials: [{
        credentialId: 'omitted-id', keyType: 'public-key', keyAlgorithm: 'ECDSA', keyCurve: 'P-256', keyValue: 'omitted-passkey',
        rpId: 'example.test', counter: '1', discoverable: 'true', creationDate: date }] },
      passwordHistory: [{ password: 'omitted-history', lastUsedDate: date }] };
    const raw = { ...await mapContent(data, text, 'encrypt'), type: 1, id: source, creationDate: date, revisionDate: date,
      reprompt: 1, folderId: group, attachments: [{ id: 'omitted-attachment', fileName: await text('omitted file') }] };
    const profile = { organizations: [] }, rows = (await bw.listVault({ profile, ciphers: [raw] }, key)).map(row => ({ ...row, a: 'share' }));
    const email = 'share@example.test', kdf = { kdf: 0, kdfIterations: 5000 };
    const wrapper = await bw.stretch(await bw.makeMasterKey('master fixture', email, kdf));
    await chrome.storage.local.set({ accounts: [{ id: 'share', email, kdf, server, protectedKey: await bw.encrypt(key, wrapper),
      lastSync: Date.now(), syncSchema: 1, tokens: { access: 'fixture' }, label: 'Test vault',
      sendPolicy: { premium: false, disabled: false, types: ['text', 'file', 'item'], whoCanAccess: 0, domains: [] } }],
      'share:loginOptions': await text(JSON.stringify({ folders: [{ id: group, name: 'Private folder' }], collections: [], organizations: [] })),
      ['share:c:' + source]: raw, 'share:ids': [source], 'share:catalogIds': [], 'share:sends': [],
      'share:profile': profile, 'share:transfer': { policies: [] }, 'share:index8': await text(JSON.stringify(rows)) });
    await chrome.storage.session.set({ 'share:key': bw.b64(key), 'share:summary8': JSON.stringify(rows) });
    return Array.from(key);
  }, { server, source, group });
  const share = () => page.getByRole('button', { name: 'Share via link', exact: true });
  await page.reload();
  await page.getByRole('heading', { name: 'Source for sharing' }).waitFor();
  assert.equal(await share().count(), 0);
  assert.equal(configRequests, 0);
  await page.evaluate(async () => {
    const { accounts } = await chrome.storage.local.get('accounts');
    accounts[0].sendPolicy = { ...accounts[0].sendPolicy, premium: true, itemSharing: { organizations: [], collections: [] } };
    await chrome.storage.local.set({ accounts });
  });
  const firstConfig = page.waitForResponse(server + '/api/config');
  await page.reload(); await firstConfig;
  assert.equal(await share().count(), 0);
  enabled = true;
  await page.reload();
  await share().click();
  const prompt = page.locator('form input[type=password]');
  await prompt.waitFor();
  await prompt.fill('master fixture');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.locator('[name=emails]').fill('reader@example.test');
  await page.locator('[name=oneTime]').check();
  await page.locator('[name=expiryHours]').selectOption('24');
  await page.evaluate(() => Object.defineProperty(navigator.clipboard, 'writeText', { value: async url => { window.sharedUrl = url; } }));
  await page.getByRole('button', { name: 'Create and copy link' }).click();
  await page.getByRole('heading', { name: 'Active links' }).waitFor();
  await page.waitForFunction(() => window.sharedUrl?.includes('fixture-access/'));
  assert.equal(posts, 1);
  assert.equal(reads, 1);
  assert.equal(row.type, 2);
  assert.equal(row.authType, 0);
  assert.equal(row.emails, 'reader@example.test');
  assert.equal(row.maxAccessCount, 1);
  assert.equal(row.expirationDate, row.deletionDate);
  assert.ok(Math.abs(Date.parse(row.deletionDate) - Date.now() - 86400000) < 10000);
  const send = await readSend(row, new Uint8Array(userKey), server);
  assert.equal(send.sharedItem.data.login.password, 'fixture secret');
  assert.deepEqual(send.sharedItem.data.login.fido2Credentials, []);
  assert.deepEqual(send.sharedItem.data.passwordHistory, []);
  assert.deepEqual(send.sharedItem.attachments, []);
  assert.equal(send.itemId, source);
  assert.equal(send.sharedItem.folder, 'Private folder');
  assert.equal(send.name, 'Share for vault item Source for sharing');
  if (process.argv[3]) {
    const sdk = createRequire(import.meta.url)(resolve(process.argv[3]));
    const url = await page.evaluate(() => window.sharedUrl);
    const decoded = sdk.SendClient.decrypt_send_access(url.split('/').at(-1), { id: row.accessId, type: row.type,
      name: row.name, data: row.data, expirationDate: row.expirationDate });
    assert.equal(decoded.data.data.login.password, 'fixture secret');
    assert.equal(decoded.data.data.name, 'Source for sharing');
    assert.equal(decoded.data.metadata.folderName, 'Private folder');
    assert.equal(decoded.data.data.login.fido2Credentials?.length ?? 0, 0);
    assert.equal(decoded.data.data.passwordHistory?.length ?? 0, 0);
    console.log('Official SendClient decrypted the Chromium-created share and its folder metadata');
  }
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('heading', { name: 'Active links' }).waitFor({ state: 'detached' });
  assert.equal(deletes, 1);
  await page.evaluate(async () => {
    const { accounts } = await chrome.storage.local.get('accounts');
    accounts[0].sendPolicy.disabled = true;
    await chrome.storage.local.set({ accounts });
  });
  await page.locator('#search').waitFor();
  assert.equal(await share().count(), 0);
  assert.equal(posts, 1);
  console.log('Chromium authenticated item sharing, free and disabled gates, reprompt, sealed snapshot, copy and deletion passed');
} finally { await context.close(); }
