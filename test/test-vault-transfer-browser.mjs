import { accessFixture } from './auth-fixtures.mjs';
import assert from 'node:assert/strict';
import { popupUrl as extensionPopupUrl } from '../platform/extension.js';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { readVaultFile } from '../transfer/index.js';

const extension = resolve(process.argv[2] ?? '.');
const context = await chromium.launchPersistentContext('', {
  channel: 'chromium', headless: true, locale: 'en-US', viewport: { width: 380, height: 580 },
  env: { ...process.env, LANGUAGE: 'en_US' },
  args: ['--lang=en-US', `--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
});
try {
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const page = await context.newPage();
  await page.goto(await worker.evaluate(extensionPopupUrl));
  await page.locator('#login-form').waitFor();
  const server = 'https://vault.example.test', master = 'fixture master password', exportPassword = 'fixture export password';
  const fixture = JSON.stringify({ encrypted: false, folders: [], items: [{
    type: 1, name: 'Transfer smoke test', login: { password: 'fixture login secret' },
  }] });
  const access = accessFixture('transfer@example.test', 'fixture-profile');
  await page.route(server + '/identity/connect/token', route => route.fulfill({ json: { access_token: access, token_type: 'Bearer' } }));
  await page.evaluate(async ({ server, master, access }) => {
    const bw = await import('/platform/bitwarden.js');
    const email = 'transfer@example.test', kdf = { kdf: 0, kdfIterations: 5000 };
    const key = new Uint8Array(64), wrapping = await bw.stretch(await bw.makeMasterKey(master, email, kdf));
    await chrome.storage.local.set({ accounts: [{ id: 'transfer-test', server, email, kdf,
      protectedKey: await bw.encrypt(key, wrapping), tokens: { access, refresh: 'fixture' }, label: 'Test vault', lastSync: Date.now() }] });
    await chrome.storage.session.set({ 'transfer-test:key': bw.b64(key), 'transfer-test:summary8': '[]' });
  }, { server, master, access });
  let ciphers = [];
  const profile = { id: 'fixture-profile' };
  const targetId = 'a7f1608d-1244-43b7-9995-18f6284e097e';
  const folders = await page.evaluate(async id => {
    const bw = await import('/platform/bitwarden.js');
    return [{ id, name: await bw.encrypt('Receipts', new Uint8Array(64)) }];
  }, targetId);
  let syncCount = 0, imports = 0;
  await page.route(server + '/api/config', route => route.fulfill({ json: { featureStates: {} } }));
  await page.route(`${server}/api/sync`, route => {
    syncCount++;
    return route.fulfill({ json: { profile, folders, ciphers } });
  });
  await page.route(`${server}/api/ciphers/import`, async route => {
    const request = route.request();
    assert.equal(request.method(), 'POST');
    assert.ok(!request.postData().includes('fixture login secret'));
    imports++;
    assert.equal(request.postDataJSON().folders[0].id, targetId);
    assert.deepEqual(request.postDataJSON().folderRelationships, [{ key: 0, value: 0 }]);
    if (imports === 1) return route.fulfill({ status: 400, json: { validationErrors: {
      'Ciphers[0].Name': ['Value is too long'], 'Folders[0].Name': ['Invalid folder name'], other: ['private debug detail'] } } });
    ciphers = request.postDataJSON().ciphers.map((row, index) => ({ ...row, id: `fixture-${index}`, revisionDate: new Date().toISOString() }));
    await route.fulfill({ status: 204 });
  });
  await page.reload();
  const incomplete = page.getByText('Vault data is incomplete. Sync this vault and try again.', { exact: true });
  await page.locator('.nav-generator').click();
  await page.getByText('Sync this vault to load its generator policy.').waitFor();
  await page.locator('.nav-send').click();
  await incomplete.waitFor();
  await page.locator('.nav-settings').click();
  await page.locator('#vault-settings').click();
  await page.locator('#import-vault').click();
  await incomplete.waitFor();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.locator('#export-vault').click();
  await page.getByLabel('File password', { exact: true }).fill(exportPassword);
  await page.getByLabel('Confirm file password', { exact: true }).fill(exportPassword);
  await page.getByLabel('Master password', { exact: true }).fill(master);
  await page.getByRole('button', { name: 'Export vault', exact: true }).click();
  await incomplete.waitFor();
  assert.equal(syncCount, 0, 'missing local policy and snapshot do not trigger hidden synchronization');
  await page.locator('.nav-vault').click();
  const response = page.waitForResponse(server + '/api/sync');
  await page.locator('#sync').click();
  await response;
  await page.waitForFunction(async () => !!(await chrome.storage.local.get('transfer-test:transfer'))['transfer-test:transfer']);
  assert.equal(syncCount, 1);
  await page.locator('.nav-settings').click();
  await page.locator('#vault-settings').click();
  const initial = context.pages().length;
  const failures = [];
  await page.locator('#export-vault').click();
  try {
    await page.locator('#transfer-master-password').waitFor({ timeout: 2000 });
    assert.equal(await page.locator('#transfer-format').inputValue(), 'password');
    await page.getByRole('button', { name: 'Back', exact: true }).click();
  } catch { failures.push('Export does not display its form'); }

  await page.locator('#import-vault').click();
  try {
    const file = page.locator('#transfer-file');
    const name = 'long-backup-name-'.repeat(6) + 'fixture.json';
    await file.waitFor({ timeout: 2000 });
    await file.setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(fixture) });
    await page.getByRole('button', { name: 'Review import', exact: true }).click();
    await page.getByText(name + ' contains 1 item(s) and 0 folder(s).', { exact: true }).waitFor();
  } catch {
    const window = context.pages().find(candidate => candidate !== page && candidate.url().includes('vaultTransfer=import'));
    const blank = window && !await window.locator('#app > *').count();
    failures.push(blank ? 'Import opened a blank window' : 'Import does not display its form inline');
  }
  assert.equal(context.pages().length, initial, failures.join('. ') || 'Import and export should stay in the existing popup');
  assert.deepEqual(failures, []);
  const [account, file] = await Promise.all(['#transfer-account', '#transfer-file'].map(id => page.locator(id).boundingBox()));
  assert.deepEqual([file.x, file.width, file.height], [account.x, account.width, account.height], 'File picker aligns with account selector');
  const [submit, change] = await page.locator('.transfer-actions button').evaluateAll(buttons =>
    buttons.map(button => button.getBoundingClientRect().toJSON()));
  assert.deepEqual([submit.top, submit.height], [change.top, change.height], 'Import and change file buttons share one row and height');
  assert.ok(submit.bottom <= (await page.locator('.main-nav').boundingBox()).y, 'Review actions stay above the navigation');
  await page.getByRole('button', { name: 'Change file or account', exact: true }).click();
  await page.getByText('Paste file contents instead', { exact: true }).click();
  await page.getByLabel('File contents', { exact: true }).fill(fixture);
  await page.locator('#transfer-folder').selectOption(targetId);
  await page.getByRole('button', { name: 'Review import', exact: true }).click();
  await page.getByText('Pasted contents contains 1 item(s) and 0 folder(s).', { exact: true }).waitFor();
  const beforeImport = syncCount;
  assert.equal(beforeImport, 1, 'opening transfer views must only read the snapshot');
  await page.getByRole('button', { name: 'Import vault', exact: true }).click();
  const errors = page.getByRole('alert');
  await errors.getByText('[1] [Login] Transfer smoke test — Value is too long', { exact: true }).waitFor();
  await errors.getByText('[Folder] Receipts — Invalid folder name', { exact: true }).waitFor();
  assert.ok(!(await errors.innerText()).includes('private debug detail'));
  assert.equal(syncCount, beforeImport);
  const followup = page.waitForResponse(server + '/api/sync');
  await page.getByRole('button', { name: 'Import vault', exact: true }).click();
  await page.getByText('Imported 1 item(s) and 0 folder(s).', { exact: true }).waitFor();
  assert.equal(await page.locator('#transfer-contents').inputValue(), '');
  await followup;
  assert.equal(syncCount, beforeImport + 1, 'only the confirmed import requires a full sync');

  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.locator('#export-vault').click();
  await page.getByLabel('File password', { exact: true }).fill(exportPassword);
  await page.getByLabel('Confirm file password', { exact: true }).fill(exportPassword);
  await page.getByLabel('Master password', { exact: true }).fill(master);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export vault', exact: true }).click()]);
  const backup = await readFile(await download.path(), 'utf8');
  assert.ok(!backup.includes('fixture login secret'));
  assert.equal((await readVaultFile(backup, 'json', { password: exportPassword })).items[0].login.password, 'fixture login secret');
  assert.equal(context.pages().length, initial);
  console.log('Chromium package imports a file or pasted contents and downloads an encrypted backup from the existing popup');
} finally {
  await context.close();
}
