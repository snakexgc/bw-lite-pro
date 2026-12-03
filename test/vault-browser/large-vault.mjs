import assert from 'node:assert/strict';
import { items, longUrl, region, seedLogins } from './fixtures.mjs';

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
  await search.waitFor();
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
  await page.close();
}
