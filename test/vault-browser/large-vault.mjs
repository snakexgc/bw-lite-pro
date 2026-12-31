import assert from 'node:assert/strict';
import { items, longUrl, region, seedLogins } from './fixtures.mjs';

async function checkPickerSearch(page) {
  const search = page.locator('#totp-search');
  const rows = page.locator('#totp-results .totp-login');
  const matchCase = page.locator('.vault-search-matchCase');
  const wholeWord = page.locator('.vault-search-wholeWord');
  const regex = page.locator('.vault-search-options .vault-search-regex');
  const ids = () => rows.evaluateAll(choices => choices.map(choice => choice.dataset.id));
  assert.match(await search.getAttribute('title'), /u:/);
  for (const [term, expected] of [
    ['w:site-385', ['385']], ['n:Account 385', ['385']], ['n:user-385', []],
    ['u:site-385', []], ['!u:user-', ['work']], ['u:USER-385', ['385']],
  ]) {
    await search.fill(term);
    assert.deepEqual(await ids(), expected, term);
  }
  assert.equal(await page.locator('.vault-search-prefix').innerText(), 'u:');
  await matchCase.click();
  assert.deepEqual(await ids(), []);
  assert.ok(await search.evaluate(input => document.activeElement === input));
  await search.fill('site-385 user-385');
  assert.deepEqual(await ids(), ['385'], 'matching case preserves unordered picker keywords');
  await search.fill('SITE-385 user-385');
  assert.deepEqual(await ids(), []);
  await matchCase.click();
  assert.deepEqual(await ids(), ['385']);
  await search.fill('u:user-38');
  assert.equal(await rows.count(), 6);
  await wholeWord.click();
  assert.deepEqual(await ids(), []);
  await wholeWord.click();
  await regex.click();
  await search.fill('u:[');
  await page.locator('#totp-search[aria-invalid="true"]').waitFor();
  assert.ok(await page.locator('#totp-search-feedback').isVisible());
  await search.press('Enter');
  assert.deepEqual(await ids(), []);
  assert.equal(await page.locator('#totp-error').innerText(), '');
  await search.fill('u:^user-385$');
  await rows.first().waitFor();
  assert.deepEqual(await ids(), ['385']);
  assert.ok(await page.locator('#totp-search-feedback').isHidden());
  await search.press('ArrowDown');
  assert.ok(await rows.first().evaluate(row => document.activeElement === row));

  // Leave during the worker debounce. Returning must finish the latest search.
  await search.evaluate(input => {
    input.value = 'u:^user-384$';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('totp-new').click();
  });
  await page.locator('#edit-login').getByRole('button', { name: 'Cancel', exact: true }).click();
  await rows.first().waitFor();
  assert.deepEqual(await ids(), ['384']);
  await page.locator('.vault-search-clear').click();
  assert.equal(await search.inputValue(), '');
  assert.equal(await rows.count(), 30);
  await regex.click();
}

export async function checkLargeVault(context, popupUrl) {
  const entries = Array.from({ length: 386 }, (_, i) => {
    const id = String(i).padStart(3, '0');
    return { a: 'personal', id, name: `Account ${id}`, username: `user-${id}`, password: 'fixture', uris: [`https://site-${id}.test/`] };
  });
  const seed = 'JBSWY3DPEHPK3PXP';
  entries[0].totp = seed;
  const page = await context.newPage();
  await page.goto(popupUrl);
  await page.evaluate(seedLogins, { entries: [...entries, { ...items[0], totp: seed }] });
  await page.reload();
  const search = page.locator('#search');
  await page.locator('.vault-category[data-category="type-1"]').filter({ hasText: '387' }).waitFor();
  assert.equal(await page.locator('.login-card').count(), 0, 'a large vault opens without rendering hundreds of logins');
  await page.locator('.vault-all').click();
  assert.equal(await region(page, 'All items').locator('.section-count').innerText(), '387');
  await search.fill('user-');
  assert.equal(await region(page, 'Search results').locator('.section-count').innerText(), '386');
  await search.evaluate((input, last) => {
    for (const value of ['user-00', '', last]) {
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }, items[0].username);
  await page.getByText(items[0].username, { exact: true }).waitFor();
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  assert.equal(await region(page, 'Search results').locator('.section-count').innerText(), '1');
  assert.deepEqual(await page.locator('.login-username').allTextContents(), [items[0].username]);
  await search.fill('');
  assert.equal(await region(page, 'All items').locator('.section-count').innerText(), '387');

  const lastCard = page.locator('.login-card').filter({ has: page.getByText(items[0].username, { exact: true }) });
  await lastCard.waitFor({ state: 'attached' });
  const names = await page.locator('.login-username').allTextContents();
  assert.equal(names.length, 387);
  assert.equal(new Set(names).size, 387);
  assert.equal(names.at(-1), items[0].username);
  const code = /^\d{6} · \d+s$/;
  await page.locator('.login-card').first().getByRole('button', { name: code }).waitFor();
  assert.equal(await lastCard.getByTitle('Copy TOTP code').textContent(), 'TOTP', 'the offscreen code has not been calculated');
  // As the estimated heights settle, the tail can move below the viewport again.
  await page.waitForFunction(() => {
    const list = document.querySelector('.vault-sections');
    list.scrollTop = list.scrollHeight;
    const button = document.querySelector('.login-card:last-child .totp');
    const rect = button.getBoundingClientRect();
    const bounds = list.getBoundingClientRect();
    return list.scrollTop > 0 && document.scrollingElement.scrollTop === 0 &&
      rect.top >= bounds.top && rect.bottom <= bounds.bottom && button.textContent !== 'TOTP';
  });
  await lastCard.getByRole('button', { name: code }).waitFor();
  assert.equal(await lastCard.getByRole('link').first().getAttribute('href'), longUrl);
  await page.evaluate(() => { navigator.clipboard.writeText = async text => { window.copiedValue = text; }; });
  await lastCard.getByTitle('Copy username', { exact: true }).click();
  assert.equal(await page.evaluate(() => window.copiedValue), items[0].username);
  await lastCard.getByTitle('Edit', { exact: true }).click();
  assert.equal(await page.getByLabel('Username', { exact: true }).inputValue(), items[0].username);
  // A detached popup uses the real toolbar draft cache. A plain extension tab
  // would never exercise popupView, even if an editor leaked the setup key.
  await page.goto(popupUrl + '?popout=1');
  await page.locator('.nav-codes').click();
  await page.waitForFunction(async () => (await chrome.storage.session.get('popupView')).popupView?.screen === 'codes');
  await page.evaluate(secret => {
    window.exposedSetupKey = false;
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'session' && JSON.stringify(changes.popupView ?? {}).includes(secret)) window.exposedSetupKey = true;
    });
  }, seed);
  await page.locator('#codes-add').click();
  const lookup = page.locator('#totp-search'), save = page.locator('#totp-add-form [type=submit]');
  const selected = page.locator('#totp-selected'), create = page.locator('#totp-new');
  const results = page.locator('#totp-results button[data-id]');
  await lookup.waitFor();
  assert.ok(await selected.isHidden());
  assert.ok(await page.locator('#totp-new-hint').isVisible());
  assert.ok(await save.isHidden());
  await checkPickerSearch(page);
  for (const text of ['Account 385', 'user-385', 'site-385.test', 'SITE-385 user-385']) {
    await lookup.fill(text);
    await results.filter({ hasText: 'user-385' }).waitFor();
    assert.equal(await results.count(), 1, 'all vault entries remain searchable by name, username and URL');
    assert.ok(await selected.isHidden(), 'a single manual search result still needs an explicit choice');
  }
  await lookup.press('Enter');
  await selected.waitFor();
  assert.equal(await selected.getAttribute('data-id'), '385');
  assert.equal(await selected.getAttribute('data-account'), 'personal');
  assert.ok(await save.isVisible());
  await page.locator('#totp-change').click();
  await lookup.fill('Account 000');
  assert.ok(await results.filter({ hasText: 'user-000' }).isDisabled());
  await lookup.fill('not-a-login');
  await lookup.press('Enter');
  assert.ok(await page.locator('#totp-new-hint').isVisible());
  assert.ok(await save.isHidden());
  await create.click();
  const editor = page.locator('#edit-login');
  await editor.waitFor();
  const totp = editor.locator('#save-totp');
  assert.equal(await totp.inputValue(), '');
  assert.ok(await totp.evaluate(input => input.required && input.validity.valueMissing));
  await editor.getByRole('button', { name: 'Cancel', exact: true }).click();
  await lookup.waitFor();
  assert.equal(await lookup.inputValue(), 'not-a-login');
  const key = page.locator('#totp-key');
  await key.fill('https://invalid.example/');
  await create.click();
  await page.locator('#totp-error:not(:empty)').waitFor();
  assert.ok(await editor.isHidden(), 'a malformed key must be corrected before creating a login');
  await key.fill(seed);
  await create.click();
  await editor.waitFor();
  assert.equal(await editor.locator('#save-url').inputValue(), '', 'a detached setup has no website to invent');
  assert.equal(await totp.inputValue(), seed);
  await editor.locator('#save-account').selectOption('personal');
  await editor.locator('#save-name').fill('New login');
  await editor.locator('#save-username').fill('new-user');
  await editor.locator('#save-password').fill('fixture password');
  await editor.locator('#save-notes').fill('unsaved note');
  assert.equal(await page.evaluate(async secret =>
    JSON.stringify(await chrome.storage.session.get('popupView')).includes(secret), seed), false);
  await editor.getByRole('button', { name: 'Cancel', exact: true }).click();
  await lookup.waitFor();
  assert.equal(await key.inputValue(), seed);
  assert.equal(await lookup.inputValue(), 'not-a-login');
  assert.ok(await save.isHidden());
  assert.equal(await page.evaluate(() => window.exposedSetupKey), false, 'the editor must never put the setup key in a session draft');
  await page.locator('.vault-search-matchCase').click();
  await lookup.fill('u:user-385');
  await page.locator('#totp-cancel').click();
  await page.locator('.nav-vault').click();
  await page.waitForFunction(async () => (await chrome.storage.session.get('popupView')).popupView?.screen === 'vault');
  assert.equal(await search.inputValue(), '', 'the TOTP login filter stays in the picker');
  assert.equal(await page.locator('.vault-search-matchCase').getAttribute('aria-pressed'), 'false');
  await page.close();
}
