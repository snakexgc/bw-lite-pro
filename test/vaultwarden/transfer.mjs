import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

async function checkVaultTransfer(popup, { email, secondEmail, masterPassword, readVault }) {
  const button = (page, name) => page.getByRole('button', { name, exact: true });
  const selectAccount = async (page, label, address) => {
    const select = page.getByLabel(label, { exact: true });
    assert.equal(await select.inputValue(), '', 'multiple unlocked accounts require an explicit selection');
    const value = await select.locator('option').filter({ hasText: address }).getAttribute('value');
    await select.selectOption(value);
  };
  const openImport = async () => {
    await popup.locator('#import-vault').click();
    await popup.getByRole('heading', { name: 'Import vault', exact: true }).waitFor();
  };
  const name = 'Browser transfer fixture';
  const payload = { encrypted: false, folders: [], items: [{ name, type: 1, login: { password: 'browser-transfer-secret' } }] };
  await popup.locator('.nav-settings').click();
  await button(popup, 'Vault options').click();
  await openImport();
  await selectAccount(popup, 'Import into personal vault', secondEmail);
  await popup.getByLabel('Import file', { exact: true }).setInputFiles({ name: 'transfer.json',
    mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(payload)) });
  await button(popup, 'Review import').click();
  await popup.getByText('transfer.json contains 1 item(s) and 0 folder(s).', { exact: true }).waitFor();
  await button(popup, 'Import vault').click();
  await popup.getByText('Imported 1 item(s) and 0 folder(s).', { exact: true }).waitFor();
  assert.ok(!(await readVault()).some(item => item.name === name), 'the other account is unaffected by the import');
  await button(popup, 'Back').click();

  await button(popup, 'Export vault').click();
  await selectAccount(popup, 'Export from personal vault', secondEmail);
  const filePassword = 'temporary export fixture password';
  await popup.getByLabel('File password', { exact: true }).fill(filePassword);
  await popup.getByLabel('Confirm file password', { exact: true }).fill(filePassword);
  await popup.getByLabel('Master password', { exact: true }).fill('wrong master password');
  await button(popup, 'Export vault').click();
  await popup.getByRole('alert').filter({ hasText: 'Wrong master password' }).waitFor();
  await popup.getByLabel('Master password', { exact: true }).fill(masterPassword);
  const [download] = await Promise.all([popup.waitForEvent('download'), button(popup, 'Export vault').click()]);
  const backup = await readFile(await download.path());
  assert.equal(JSON.parse(backup).passwordProtected, true);
  assert.ok(!backup.includes('browser-transfer-secret'));
  await button(popup, 'Back').click();
  await openImport();
  await selectAccount(popup, 'Import into personal vault', email);
  await popup.getByText('Paste file contents instead', { exact: true }).click();
  await popup.getByLabel('File contents', { exact: true }).fill(backup.toString('utf8'));
  await button(popup, 'Review import').click();
  await popup.getByLabel('File password', { exact: true }).fill(filePassword);
  await button(popup, 'Review import').click();
  await button(popup, 'Import vault').click();
  await popup.getByText('Imported 1 item(s) and 0 folder(s).', { exact: true }).waitFor();
  assert.equal((await readVault()).find(item => item.name === name).password, 'browser-transfer-secret');
  console.log('Chromium Vaultwarden import, master-password validation, encrypted download and cross-account restore verified');
}

export { checkVaultTransfer };
