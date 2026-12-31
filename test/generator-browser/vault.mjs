import assert from 'node:assert/strict';
import { button, openGenerator } from './fixtures.mjs';

export async function checkEditorOwner(page) {
  await page.evaluate(async () => {
    const bw = await import('/platform/bitwarden.js');
    const key = crypto.getRandomValues(new Uint8Array(64));
    const { accounts } = await chrome.storage.local.get('accounts');
    const restricted = { id: 'restricted', type: 1, viewPassword: false, edit: false,
      name: await bw.encrypt('Restricted login', key), login: { totp: await bw.encrypt('PRIVATESEED', key) } };
    const personal = { id: 'normal', type: 1, name: await bw.encrypt('Second login', key), login: {} };
    await chrome.storage.local.set({ accounts: [...accounts, { ...accounts[0], id: 'second', label: 'Second',
      generatorPolicies: [{ type: 2, enabled: true, data: { minLength: 37 } }] }],
      'second:profile': { organizations: [] }, 'second:ids': [restricted.id, personal.id],
      'second:c:restricted': restricted, 'second:c:normal': personal });
    await chrome.storage.session.set({ 'second:key': bw.b64(key) });
  });
  await page.reload();
  await page.getByText('Restricted login', { exact: true }).waitFor();
  const card = name => page.locator('.login-card').filter({ hasText: name });
  await button(card('Restricted login'), 'edit').click();
  assert.ok(await page.locator('#save-totp').isDisabled(), 'restricted seed is unavailable in the editor');
  assert.equal(await page.locator('#save-totp').inputValue(), '');
  await button(page, 'Cancel').click();
  for (const existing of [true, false]) {
    if (existing) await button(card('Second login'), 'edit').click();
    else {
      await page.locator('#vault-new').click();
      await page.locator('button[data-new-type="1"]').click();
      await page.locator('#save-account').selectOption('second');
    }
    await button(page, 'Gen').click();
    const pass = page.locator('#save-password');
    await page.waitForFunction(el => el.value.length > 0, await pass.elementHandle());
    const value = await pass.inputValue();
    assert.equal(value.length, 37);
    await page.waitForFunction(async value => {
      const bw = await import('/platform/bitwarden.js');
      const slot = 'second:generatorHistory', data = (await chrome.storage.local.get(slot))[slot];
      const key = (await chrome.storage.session.get('second:key'))['second:key'];
      if (!data) return false;
      return JSON.parse(new TextDecoder().decode(await bw.decrypt(data, bw.unb64(key)))).some(row => row.value === value);
    }, value);
    if (!existing) {
      await page.locator('#save-account').selectOption('fixture');
      assert.equal(await pass.inputValue(), '', 'a generated credential cannot move into another account');
    }
    await button(page, 'Cancel').click();
  }
  const leaked = await page.evaluate(async () => {
    const bw = await import('/platform/bitwarden.js');
    async function history(id) {
      const slot = id + ':generatorHistory', keySlot = id + ':key';
      const data = (await chrome.storage.local.get(slot))[slot];
      const key = (await chrome.storage.session.get(keySlot))[keySlot];
      return data ? JSON.parse(new TextDecoder().decode(await bw.decrypt(data, bw.unb64(key)))).map(row => row.value) : [];
    }
    const first = new Set(await history('fixture'));
    return (await history('second')).some(value => first.has(value));
  });
  assert.equal(leaked, false);
  await button(card('Second login'), 'edit').click();
  await page.locator('#save-password').waitFor(); // openEdit awaits loadItem before the form and editingItem exist
  await page.evaluate(async () => {
    const slot = 'second:c:normal';
    await chrome.storage.local.set({ [slot]: { ...(await chrome.storage.local.get(slot))[slot], viewPassword: false } });
  });
  await page.locator('#search').waitFor({ timeout: 3000 });
  assert.equal(await button(page, 'Gen').count(), 0, 'a changed permission closes the existing editor');
}

// A sync in another extension context can hold the vault lock. Generated
// values must still appear immediately and survive closing the popup.
export async function checkGenerationDuringSync(context, driver, popupUrl) {
  await driver.evaluate(() => chrome.storage.local.remove('generatorPreferences'));
  const popup = await context.newPage();
  await popup.goto(popupUrl);
  await popup.locator('#search').waitFor();
  await driver.evaluate(() => new Promise(held => {
    navigator.locks.request('bwlite:state', () => new Promise(release => {
      window.finishSync = release;
      held();
    }));
  }));
  let values;
  try {
    await openGenerator(popup);
    const generated = await popup.evaluate(async () => {
      const result = document.querySelector('.generator-result');
      const copy = document.querySelector('.generator-actions .primary');
      const values = [];
      const capture = () => values.push(copy.disabled ? '' : result.textContent);
      capture();
      for (const mode of ['passphrase', 'username', 'password']) {
        document.querySelector(`[name="generator-mode"][value="${mode}"]`).click();
        capture();
      }
      navigator.clipboard.writeText = async value => { window.copiedValue = value; };
      copy.click();
      await Promise.resolve();
      return { values, copied: window.copiedValue };
    });
    assert.ok(generated.values.every(Boolean), 'every mode displays a copyable preview while history is blocked');
    assert.equal(generated.copied, generated.values.at(-1));
    values = generated.values;
  } finally {
    await popup.close();
    await driver.evaluate(() => window.finishSync());
  }
  await driver.waitForFunction(async expected => {
    const bw = await import('/platform/bitwarden.js');
    const { 'fixture:key': key } = await chrome.storage.session.get('fixture:key');
    const { 'fixture:generatorHistory': cipher } = await chrome.storage.local.get('fixture:generatorHistory');
    if (!cipher) return false;
    const rows = JSON.parse(new TextDecoder().decode(await bw.decrypt(cipher, bw.unb64(key))));
    return rows[0]?.copied === true && expected.every((value, i) => rows[i]?.value === value);
  }, values.reverse());
}
