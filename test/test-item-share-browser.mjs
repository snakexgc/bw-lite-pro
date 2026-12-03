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
  let enabled = false, offline = false, configRequests = 0, configGate, row, reads = 0, deletes = 0, posts = 0;
  await page.route(server + '/api/config', async route => {
    assert.equal(route.request().headers().authorization, 'Bearer fixture');
    configRequests++;
    await configGate;
    if (offline) return route.abort();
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
  const share = () => page.getByRole('button', { name: 'Share', exact: true });
  await page.addInitScript(() => {
    const firstFrame = () => {
      const row = document.querySelector('.login-card .row');
      if (!row) return requestAnimationFrame(firstFrame);
      const edit = row.querySelector('[title="Edit"]');
      const share = [...row.querySelectorAll('button')].find(b => b.textContent === 'Share' && b.checkVisibility({ visibilityProperty: true }));
      window.firstAccountFrame = {
        edit: edit.getBoundingClientRect().x,
        share: !!share, disabled: share?.disabled,
      };
    };
    requestAnimationFrame(firstFrame);
  });
  await page.reload();
  await page.getByRole('heading', { name: 'Source for sharing' }).waitFor();
  assert.equal(await share().count(), 0);
  assert.equal(configRequests, 0);
  await page.goto('about:blank');
  await worker.evaluate(async () => {
    const { accounts } = await chrome.storage.local.get('accounts');
    accounts[0].sendPolicy = { ...accounts[0].sendPolicy, premium: true, itemSharing: { organizations: [], collections: [] } };
    await chrome.storage.local.set({ accounts });
  });
  let releaseConfig;
  configGate = new Promise(resolve => { releaseConfig = resolve; });
  const firstConfig = page.waitForResponse(server + '/api/config');
  await page.goto(new URL('popup.html', worker.url()).href);
  await page.waitForFunction(() => window.firstAccountFrame);
  const unconfirmed = await page.evaluate(() => window.firstAccountFrame);
  assert.ok(unconfirmed.share && unconfirmed.disabled);
  releaseConfig();
  await firstConfig;
  await share().waitFor({ state: 'hidden' });
  assert.equal((await page.getByTitle('Edit', { exact: true }).boundingBox()).x, unconfirmed.edit, 'a server denial preserves the other action positions');
  await page.reload();
  await page.waitForFunction(() => window.firstAccountFrame);
  assert.equal(await page.evaluate(() => window.firstAccountFrame.share), false, 'a confirmed server denial hides Share from the first frame');
  enabled = true;
  // Use a new extension session to distinguish a first check from reopening the popup.
  await page.evaluate(async () => {
    const key = await chrome.storage.session.get('share:key');
    await chrome.storage.session.clear();
    await chrome.storage.session.set(key);
  });
  configGate = new Promise(resolve => { releaseConfig = resolve; });
  await page.reload();
  await page.waitForFunction(() => window.firstAccountFrame);
  const cold = await page.evaluate(() => window.firstAccountFrame);
  assert.ok(cold.share && cold.disabled, 'the first account frame includes a visible disabled Share while server availability is unknown');
  releaseConfig();
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent === 'Share' && !b.disabled));
  assert.equal((await page.getByTitle('Edit', { exact: true }).boundingBox()).x, cold.edit, 'confirming availability never moves the other actions');
  assert.equal(await share().innerText(), 'Share');
  // Hold a scheduled revision check to make sure cached controls do not depend on synchronization.
  let releaseRevision;
  const revision = new Promise(resolve => { releaseRevision = resolve; });
  await page.route(server + '/api/accounts/revision-date', async route => {
    await revision;
    return route.fulfill({ json: 1 });
  });
  await page.evaluate(async () => {
    const { accounts } = await chrome.storage.local.get('accounts');
    accounts[0].lastSync = 1;
    await chrome.storage.local.set({ accounts });
  });
  const syncing = page.waitForRequest(server + '/api/accounts/revision-date');
  await page.reload();
  await syncing;
  await page.waitForFunction(() => window.firstAccountFrame);
  const warm = await page.evaluate(() => window.firstAccountFrame);
  assert.ok(warm.share && !warm.disabled, 'the first painted row has an actionable Share while sync is pending');
  releaseRevision();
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
  offline = true;
  await page.goto('about:blank');
  await worker.evaluate(async () => {
    await chrome.storage.session.remove('share:itemShareFeature');
    const { accounts } = await chrome.storage.local.get('accounts');
    accounts[0].sendPolicy.disabled = false;
    await chrome.storage.local.set({ accounts });
  });
  await page.goto(new URL('popup.html', worker.url()).href);
  await page.getByTitle('Could not check sharing availability. Reopen the vault to retry.').waitFor();
  assert.ok(await share().isDisabled(), 'an unavailable server leaves other vault actions usable and Share visibly disabled');
  offline = false;
  await page.reload();
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent === 'Share' && !b.disabled));
  await page.evaluate(async source => {
    const slot = 'share:c:' + source, raw = (await chrome.storage.local.get(slot))[slot];
    await chrome.storage.local.set({ [slot]: { ...raw, collectionIds: ['read-only-collection'] } });
  }, source);
  await page.reload();
  await page.waitForFunction(() => window.firstAccountFrame);
  assert.equal(await page.evaluate(() => window.firstAccountFrame.share), false, 'a stale login summary cannot briefly offer Share after collection access changes');
  console.log('Chromium authenticated item sharing, free and disabled gates, reprompt, sealed snapshot, copy and deletion passed');
} finally { await context.close(); }
