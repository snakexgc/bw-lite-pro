import assert from 'node:assert/strict';
import { checkWidth } from './fixtures.mjs';

export async function checkSettings(page, locale) {
  const settings = page.locator('.main-nav').getByRole('button', { name: locale.settings, exact: true });
  const manage = page.getByRole('button', { name: locale.manage, exact: true });
  const neverLock = page.getByRole('checkbox', { name: locale.neverLock, exact: true });
  const autoFill = page.getByRole('checkbox', { name: locale.autoFill, exact: true });
  const matchDetection = page.getByRole('combobox', { name: locale.matchDetection, exact: true });
  const security = page.locator('#account-security');
  const autofill = page.locator('#autofill-settings');
  const vaultOptions = page.getByRole('button', { name: locale.vaultOptions, exact: true });
  const back = page.getByRole('button', { name: locale.back, exact: true });
  const appearance = el => {
    const style = getComputedStyle(el);
    return [style.border, style.borderRadius, style.padding, style.backgroundColor];
  };
  const loginCardAppearance = await page.locator('.login-card').first().evaluate(appearance);
  assert.equal(await neverLock.count(), 0);
  assert.equal(await manage.count(), 0);
  assert.equal(await page.locator('#app').evaluate(app => [...app.childNodes].filter(node =>
    node.nodeType === Node.TEXT_NODE && node.textContent.trim()).length), 0, 'the retired footer leaves no stray text');
  await settings.press('Enter');
  assert.equal(await settings.getAttribute('aria-current'), 'page');
  assert.equal(await page.evaluate(() => document.activeElement.tagName), 'H1');
  await checkWidth(page);
  await autofill.click();
  const defaultManager = page.getByRole('checkbox', { name: locale.defaultManager, exact: true });
  await defaultManager.and(page.locator(':enabled')).waitFor();
  assert.equal(await defaultManager.isChecked(), false);
  const manageBrowser = page.getByRole('link', { name: locale.manageBrowser, exact: true });
  assert.equal(await manageBrowser.getAttribute('href'), 'chrome://password-manager/settings');
  assert.equal(await page.evaluate(() => chrome.permissions.contains({ permissions: ['privacy'] })), false);
  if (locale.browser === 'en-US') {
    const requests = await page.evaluateHandle(() => {
      const { permissions } = globalThis.browser ?? chrome;
      const nativeRequest = permissions.request;
      const requested = [];
      permissions.request = async options => {
        requested.push(options);
        permissions.request = nativeRequest;
        return false;
      };
      return requested;
    });
    await defaultManager.click();
    await page.getByRole('alert').filter({ hasText: 'Allow the browser permission' }).waitFor();
    await defaultManager.and(page.locator(':enabled')).waitFor();
    assert.equal(await defaultManager.isChecked(), false);
    assert.deepEqual(await requests.jsonValue(), [{ permissions: ['privacy'] }]);
    await requests.dispose();
  }
  await checkWidth(page);
  assert.ok(await autoFill.isChecked());
  const enabled = page.locator(':enabled');
  assert.equal(await matchDetection.inputValue(), 'host');
  assert.deepEqual(await matchDetection.locator('option').allTextContents(), locale.matchModes);
  const help = page.locator('#setting-autoFillMatch-hint');
  const defaultHelp = await help.textContent();
  await matchDetection.selectOption('hostPath');
  await matchDetection.and(enabled).waitFor();
  assert.notEqual(await help.textContent(), defaultHelp);
  await autoFill.uncheck();
  await autoFill.and(enabled).waitFor();
  await back.click();
  assert.ok(await autofill.evaluate(button => document.activeElement === button));
  await security.click();
  await neverLock.check();
  await neverLock.and(enabled).waitFor();
  assert.ok(await page.evaluate(async () => {
    const data = await chrome.storage.local.get(['autoFill', 'neverLock', 'accounts']);
    const open = await chrome.storage.session.get(['one:key', 'two:key']);
    return data.autoFill === false && data.neverLock && data.accounts.every(a => a.persistKey && a.persistKey === open[`${a.id}:key`]);
  }));
  await page.reload();
  await settings.click();
  await autofill.click();
  assert.equal(await autoFill.isChecked(), false);
  assert.equal(await matchDetection.inputValue(), 'hostPath');
  await matchDetection.selectOption('host');
  await matchDetection.and(enabled).waitFor();
  await autoFill.check();
  await autoFill.and(enabled).waitFor();
  await back.click();
  await security.click();
  assert.ok(await neverLock.isChecked());
  await neverLock.uncheck();
  await neverLock.and(enabled).waitFor();
  assert.ok(await page.evaluate(async () => {
    const data = await chrome.storage.local.get(['autoFill', 'neverLock', 'accounts']);
    const open = await chrome.storage.session.get(['one:key', 'two:key']);
    return data.autoFill === true && data.neverLock === false && data.accounts.every(a => !a.persistKey && open[`${a.id}:key`]);
  }));
  await page.evaluate(async () => {
    const { accounts: [first, second] } = await chrome.storage.local.get('accounts');
    await chrome.storage.local.set({ accounts: [first, { id: 'separate', server: 'https://separate.example.test',
      email: 'account.with.a.long.name@regional.department.example.test', label: 'Separate vault', rememberedTwoFactorToken: 'fixture-token' }, second] });
  });
  await page.reload();
  await settings.click();
  await security.click();
  await page.locator('#logout-settings').click();
  const picker = page.locator('#logout-account');
  for (const id of ['separate', 'one']) {
    await picker.selectOption(id);
    const selected = page.locator('.logout-selection');
    assert.equal(await selected.textContent(), await picker.locator('option:checked').textContent());
    assert.ok(await selected.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight),
      'the selected account and server are visible in full');
  }
  await back.click();
  await back.click();
  await vaultOptions.click();
  await manage.click();
  assert.equal(await settings.getAttribute('aria-current'), 'page');
  const cards = page.locator('.vault-server-card');
  assert.deepEqual(await cards.getByRole('heading').allTextContents(), ['example.invalid', 'separate.example.test']);
  assert.deepEqual(await cards.first().evaluate(appearance), loginCardAppearance);
  const groupedRows = cards.first().locator('.vault-account');
  assert.equal(await groupedRows.count(), 2, 'different ports and paths share one hostname card');
  assert.deepEqual(await groupedRows.first().getByRole('button').allTextContents(), [locale.remove]);
  assert.match(await groupedRows.nth(1).locator('.login-username').textContent(), /^two@example\.invalid/);
  const separate = page.getByRole('region', { name: 'separate.example.test', exact: true });
  assert.deepEqual(await separate.getByRole('button').allTextContents(), [locale.forgetDevice, locale.remove]);
  const forget = separate.getByRole('button', { name: locale.forgetDevice, exact: true });
  const remove = separate.getByRole('button', { name: locale.remove, exact: true });
  const originalSize = page.viewportSize();
  await page.setViewportSize({ ...originalSize, width: 320 });
  await checkWidth(page);
  assert.ok(await separate.locator('.login-username').evaluate(el => el.scrollWidth <= el.clientWidth),
    'long account emails remain readable beside or above the actions');
  const left = await forget.boundingBox(), right = await remove.boundingBox();
  assert.ok(left.x + left.width <= right.x && left.y === right.y && left.height === right.height);
  assert.equal(right.x, (await groupedRows.first().locator('button').boundingBox()).x, 'remove buttons share a column');
  await page.setViewportSize(originalSize);
  await forget.click();
  await forget.waitFor({ state: 'detached' });
  const separateAccount = await page.evaluate(async () => (await chrome.storage.local.get('accounts')).accounts.find(a => a.id === 'separate'));
  assert.equal(separateAccount.rememberedTwoFactorToken, null);
  const previous = await remove.boundingBox();
  await remove.click();
  assert.deepEqual(await separate.locator('button').last().boundingBox(), previous, 'the confirmation stays in place');
  await separate.locator('button').last().click();
  await separate.waitFor({ state: 'detached' });
  const add = page.getByRole('button', { name: locale.addVault, exact: true });
  await add.click();
  await page.getByRole('button', { name: locale.cancel, exact: true }).click();
  await add.waitFor();
  await checkWidth(page);
  await page.getByRole('button', { name: locale.back, exact: true }).click();
  assert.ok(await manage.evaluate(button => document.activeElement === button));
  await page.locator('.nav-vault').click();
}
