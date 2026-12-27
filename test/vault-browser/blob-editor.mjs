import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

export async function checkBlobEditor(context, popupUrl) {
  const { cipher, modern, signedAccountV2 } = JSON.parse(await readFile(new URL('../cipher-blob-fixture.json', import.meta.url), 'utf8'));
  const server = 'https://blob.vault.test', popup = await context.newPage();
  await popup.goto(popupUrl);
  await popup.locator('#search').waitFor();
  await popup.evaluate(async ({ cipher, modern, signedAccountV2, server }) => {
    const bw = await import('/platform/bitwarden.js');
    const { encryptCoseValue } = await import('/platform/cose.js');
    const userKey = bw.unb64(signedAccountV2.key);
    const itemKey = await bw.decrypt(modern.itemKey, bw.unb64(modern.key));
    const raw = { ...cipher, key: '7.' + bw.b64(await encryptCoseValue(itemKey, userKey, true)) };
    const securityVersion = await bw.syncSecurityVersion({ accountKeys: signedAccountV2.accountKeys }, userKey);
    const profile = { requireUriChecksums: true, securityVersion };
    const [previous] = await bw.listVault({ ciphers: [raw], profile }, userKey);
    const old = JSON.stringify([{ ...previous, a: 'blob', uriStamp: 'blob:previous-index' }]);
    await chrome.storage.local.set({
      accounts: [{ id: 'blob', email: 'blob@example.test', label: 'Blob fixture', server, lastSync: Date.now(),
        tokens: { access: 'fixture.' + btoa('{"sub":"fixture","exp":4102444800,"client_id":"browser"}') + '.fixture' } }],
      'blob:ids': [cipher.id], 'blob:profile': profile,
      ['blob:c:' + cipher.id]: raw,
      'blob:index7': await bw.encrypt(old, userKey),
    });
    await chrome.storage.session.set({ 'blob:key': signedAccountV2.key, 'blob:summary7': old });
    bw.clearKey(itemKey);
    bw.clearKey(userKey);
  }, { cipher, modern, signedAccountV2, server });

  let written;
  await context.route(server + '/api/ciphers/' + cipher.id, async route => {
    assert.equal(route.request().method(), 'PUT');
    written = route.request().postDataJSON();
    await route.fulfill({ json: { ...cipher, ...written, revisionDate: '2026-11-19T08:30:00Z' } });
  });
  await popup.reload();
  await popup.getByText('Test Login', { exact: true }).waitFor();
  await popup.locator('.nav-codes').click();
  for (const which of ['current', 'next']) {
    await popup.locator('.code-' + which + ' .code-value').filter({ hasText: /\d/ }).waitFor();
  }
  await popup.locator('.nav-vault').click();
  await popup.getByTitle('Edit', { exact: true }).click();
  assert.equal(await popup.getByLabel('Username', { exact: true }).inputValue(), 'testuser@example.com');
  await popup.locator('#save-username').fill('edited-blob-user');
  await popup.locator('#save-password').fill('edited-blob-password');
  await popup.getByRole('button', { name: 'Save', exact: true }).click();
  await popup.getByText('edited-blob-user', { exact: true }).waitFor();
  assert.equal(JSON.parse(written.data).format_version, 1);
  assert.equal(written.login, undefined);
  await popup.getByTitle('Edit', { exact: true }).click();
  assert.equal(await popup.locator('#save-password').inputValue(), 'edited-blob-password');
  assert.ok(await popup.locator('#save-notes').isVisible());
  assert.equal(await popup.locator('#save-notes').inputValue(), 'Login notes');
  assert.ok(await popup.getByLabel('Passkey created', { exact: true }).inputValue());
  assert.ok(await popup.getByRole('heading', { name: 'Item history', exact: true }).isVisible());
  assert.ok(await popup.getByText('Last edited', { exact: true }).isVisible());
  const history = popup.locator('#vault-password-history');
  const historyDate = history.locator('dt').first();
  assert.ok(await historyDate.isVisible());
  const firstDate = await historyDate.textContent();
  assert.ok(firstDate.trim());
  assert.equal(await history.locator('dd').first().textContent(), '••••••••');
  assert.equal(await popup.getByText('p@ssw0rd123', { exact: true }).count(), 0);
  await popup.getByRole('button', { name: 'Show passwords', exact: true }).click();
  await popup.getByText('p@ssw0rd123', { exact: true }).waitFor();
  await popup.getByRole('button', { name: 'Hide passwords', exact: true }).click();
  assert.equal(await popup.getByText('p@ssw0rd123', { exact: true }).count(), 0);
  assert.equal(await historyDate.textContent(), firstDate);
  assert.ok(!(await popup.evaluate(async () => (await chrome.storage.session.get('blob:summary8'))['blob:summary8']))
    .includes('edited-blob-password'));
  const restricted = await popup.evaluate(async id => {
    const slot = 'blob:c:' + id;
    const raw = { ...(await chrome.storage.local.get(slot))[slot], edit: false, permissions: { delete: false, restore: false } };
    await chrome.storage.local.set({ [slot]: raw });
    return raw;
  }, cipher.id);
  await popup.getByTitle('Edit', { exact: true }).click();
  assert.equal(await popup.locator('#save-password').isEditable(), false);
  assert.equal(await popup.locator('#save-favorite').isEnabled(), true);
  await popup.locator('#save-favorite').setChecked(!restricted.favorite);
  assert.equal(await popup.locator('.danger').count(), 0);
  let filing;
  await context.route(server + '/api/ciphers/' + cipher.id + '/partial', async route => {
    filing = route.request().postDataJSON();
    await route.fulfill({ json: { ...restricted, ...filing, revisionDate: '2026-12-02T00:00:00Z' } });
  });
  await popup.getByRole('button', { name: 'Save', exact: true }).click();
  await popup.locator('#search').waitFor();
  assert.deepEqual(filing, { ...(restricted.folderId && { folderId: restricted.folderId }), favorite: !restricted.favorite });
  await popup.close();
}
