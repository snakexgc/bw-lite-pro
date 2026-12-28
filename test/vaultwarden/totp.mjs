import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { checkTotpScan } from '../vault-browser/totp-scan.mjs';

export async function checkTotpSetup(context, worker, popupUrl, readVault, requireReprompt, masterPassword) {
  const createdName = 'Manual TOTP login';
  const scannedName = 'Scanned TOTP login';
  const site = 'https://qr.example.test/setup';
  const seed = 'JBSWY3DPEHPK3PXP';
  const custom = 'otpauth://totp/TOTP?secret=' + seed + '&digits=8&period=45';
  const openNew = async (page, url, totp) => {
    await page.locator('#totp-new').click();
    await page.locator('#edit-login').waitFor();
    assert.equal(await page.locator('#save-name').inputValue(), 'Example');
    assert.equal(await page.locator('#save-username').inputValue(), 'alice');
    assert.equal(await page.locator('#save-totp').inputValue(), totp);
    assert.equal(await page.locator('#save-totp').getAttribute('type'), 'password');
    assert.equal(await page.locator('#save-url').inputValue(), url);
  };
  const saveNew = async (page, name) => {
    await page.locator('#save-name').fill(name);
    await page.locator('#edit-login [type=submit]').click();
    await page.locator('#codes-search, #edit-login-error:not(:empty)').first().waitFor();
    if (await page.locator('#edit-login-error:not(:empty)').count()) assert.fail(await page.locator('#edit-login-error').textContent());
    const card = page.locator('.code-card').filter({ hasText: name });
    await card.locator('.code-current:not(:disabled)').waitFor();
    return card;
  };
  const clickSave = async page => {
    await page.locator('#totp-add-form [type=submit]').click();
    await page.locator('#codes-search, #totp-error:not(:empty), .password-prompt').first().waitFor();
    if (await page.locator('#totp-error:not(:empty)').count()) assert.fail(await page.locator('#totp-error').textContent());
  };
  const page = await context.newPage();
  try {
    await page.goto(popupUrl);
    await page.locator('.nav-codes').click();
    await page.locator('#codes-add').click();
    await page.locator('#totp-search').fill(createdName);
    await page.locator('#totp-key').fill('https://invalid.example/');
    await page.locator('#totp-new').click();
    await page.locator('#totp-error:not(:empty)').waitFor();
    assert.ok(await page.locator('#edit-login').isHidden());
    await page.locator('#totp-image').setInputFiles(fileURLToPath(new URL('../fixtures/totp-qr.png', import.meta.url)));
    await page.locator('.totp-preview').waitFor();
    assert.equal(await page.locator('.totp-source').innerText(), 'Example · alice');
    await page.locator('#totp-key').fill('otpauth://totp/Example:alice?secret=' + seed + '&digits=8&period=45');
    await openNew(page, '', custom);
    await page.locator('#save-name').fill(createdName);
    await page.locator('.editor-actions button[type=button]').click();
    await page.locator('#totp-add-form .totp-preview').waitFor();
    assert.ok((await page.locator('#totp-key').inputValue()).includes(seed));
    assert.ok(!(await readVault()).some(item => item.name === createdName));
    await openNew(page, '', custom);
    const card = await saveNew(page, createdName);
    assert.match(await card.locator('.code-next .code-value').innerText(), /^\d{4} \d{4}$/);

    const username = 'alice+qr@example.test', password = 'fixture-password', notes = 'Added from the QR setup page';
    await checkTotpScan(context, worker, popupUrl, async scan => {
      await openNew(scan, site, seed);
      await scan.locator('#save-username').fill(username);
      await scan.locator('#save-password').fill(password);
      await scan.locator('#save-notes').fill(notes);
      await scan.locator('#save-favorite').check();
      await saveNew(scan, scannedName);
    });
    const vault = await readVault();
    const created = vault.filter(row => row.name === createdName);
    assert.equal(created.length, 1);
    assert.equal(created[0].username, 'alice');
    assert.equal(created[0].password, '');
    assert.deepEqual(created[0].uris, []);
    assert.equal(created[0].totp, custom);
    const scanned = vault.filter(row => row.name === scannedName);
    assert.equal(scanned.length, 1);
    assert.equal(scanned[0].username, username);
    assert.equal(scanned[0].password, password);
    assert.equal(scanned[0].notes, notes);
    assert.equal(scanned[0].raw.favorite, true);
    assert.equal(scanned[0].totp, seed);
    assert.deepEqual(scanned[0].uris, [site]);
    const account = vault.find(row => row.name === 'Imported nonresident passkey');
    assert.ok(account && !account.totp);
    await requireReprompt(account);
    await page.locator('#sync').click();
    await page.locator('#sync:enabled').waitFor();
    await checkTotpScan(context, worker, popupUrl, async scan => {
      const results = scan.locator('#totp-results button[data-id]');
      assert.ok(await scan.locator('#totp-selected').isHidden());
      assert.ok(await results.filter({ hasText: scannedName }).isDisabled(), 'an existing TOTP cannot be overwritten');
      await scan.locator('#totp-search').fill(createdName);
      assert.ok(await results.filter({ hasText: createdName }).isDisabled());
      await scan.locator('#totp-search').fill(account.name);
      await results.filter({ hasText: account.name }).click();
      await scan.locator('#totp-selected').waitFor();
      assert.equal(await scan.locator('#totp-selected').getAttribute('data-id'), account.id);
      await clickSave(scan);
      await scan.locator('.password-prompt input').fill(masterPassword);
      await scan.locator('.password-prompt .primary').click();
      await scan.locator('#codes-search, #totp-error:not(:empty)').first().waitFor();
      if (await scan.locator('#totp-error:not(:empty)').count()) assert.fail(await scan.locator('#totp-error').textContent());
      await scan.locator('.code-card').filter({ hasText: account.name }).locator('.code-reveal').waitFor();
    });
    const updated = (await readVault()).find(row => row.id === account.id);
    assert.equal(updated.totp, seed);
    assert.equal(updated.username, account.username);
    assert.equal(updated.password, account.password);
    assert.equal(updated.notes, account.notes);
    assert.deepEqual(updated.uris, account.uris);
    assert.deepEqual(updated.passkeys, account.passkeys);
    console.log('Vaultwarden full login creation from Codes and a scanned QR, plus binding to a protected login passed');
  } finally { await page.close(); }
}
