import assert from 'node:assert/strict';
import { checkWidth } from './fixtures.mjs';

const datePattern = String.raw`^\d{4}-\d{2}-\d{2}$`;

export async function checkAdvancedVaultSearch(page) {
  const rows = [
    { name: 'Portal', username: 'alice' },
    { name: 'Portalized', username: 'bob' },
    { name: 'portal access', username: 'carol' },
    { name: 'Saved site', username: 'PortalUser', uris: ['https://example.test/login', 'https://example.test/Portal'] },
    { name: 'Literal URL', username: 'erin', uris: ['https://example.test/Portal!n:zzz'] },
    { name: 'Literal n:Portal', username: 'frank' },
    { name: '2031-09-21', username: 'user-date' },
    { name: 'Regex sample ' + datePattern, username: 'user-sample' },
  ];
  await page.evaluate(async rows => {
    const bw = await import('/platform/bitwarden.js');
    const key = crypto.getRandomValues(new Uint8Array(64));
    const encrypt = value => bw.encrypt(value, key);
    const account = { id: 'search-fixture', server: 'https://example.test', email: 'search@example.test',
      label: 'Search fixture', lastSync: Date.now() };
    const archived = { id: 'archived', type: 1, archivedDate: '2031-01-01',
      name: await encrypt('Archived site'), login: { username: await encrypt('archive-user'),
        uris: [{ uri: await encrypt('https://archive.example.test/Portal') }] } };
    await chrome.storage.local.set({ accounts: [account], 'search-fixture:c:archived': archived,
      'search-fixture:catalogIds': ['archived'], 'search-fixture:transfer': { policies: [] } });
    const list = rows.map((row, index) => ({ a: account.id, id: String(index), uris: [], ...row }));
    await chrome.storage.session.set({ 'search-fixture:key': bw.b64(key), 'search-fixture:summary8': JSON.stringify(list) });
  }, rows);
  await page.reload();
  const search = page.locator('#search');
  const results = page.getByRole('region', { name: '搜索结果', exact: true });
  const caseSensitive = page.getByRole('button', { name: '区分大小写', exact: true });
  const wholeWord = page.getByRole('button', { name: '全字匹配', exact: true });
  const regex = page.getByRole('button', { name: '使用正则表达式', exact: true });
  const checkResults = async expected => {
    await results.waitFor({ timeout: 5000 });
    await page.waitForFunction(length => document.querySelector('.vault-section .section-count')?.textContent === String(length),
      expected.length, { timeout: 5000 });
    assert.deepEqual((await results.locator('.login-name').allTextContents()).sort(), [...expected].sort());
  };
  const find = async (term, expected) => {
    await search.fill(term);
    await checkResults(expected);
  };
  const query = text => page.locator('.vault-search-mirror').getByText(text, { exact: true });

  await find('w:portal', ['Saved site', 'Literal URL']);
  assert.equal(await page.locator('.vault-search-prefix').allTextContents().then(parts => parts.join('')), 'w:');
  await find('n:portal', ['Portal', 'Portalized', 'portal access', 'Literal n:Portal']);
  await find('u:portal', ['Saved site']);
  await find('!u:portal', rows.filter(row => row.name !== 'Saved site').map(row => row.name));
  await find('!w:portal', rows.filter(row => !row.uris).map(row => row.name));
  await find('!n:portal', ['Saved site', 'Literal URL', '2031-09-21', 'Regex sample ' + datePattern]);
  await find('Literal n:Portal', ['Literal n:Portal']);
  assert.equal(await page.locator('.vault-search-mirror').isVisible(), false, 'operators in the middle are ordinary text');
  await find('w:Portal!n:zzz', ['Literal URL']);
  assert.equal(await page.locator('.vault-search-ignored').count(), 0, 'the suffix stays in the query');
  await find('w!n:Portal', ['Saved site', 'Literal URL']);
  const ignored = page.locator('.vault-search-ignored');
  assert.equal(await ignored.textContent(), '!n');
  assert.equal(await ignored.evaluate(el => getComputedStyle(el).textDecorationLine), 'line-through');
  await find('U!wN:portal', ['Saved site']);
  assert.equal(await ignored.textContent(), '!wN');

  await caseSensitive.click();
  assert.equal(await caseSensitive.getAttribute('aria-pressed'), 'true');
  assert.equal(await search.evaluate(el => el === document.activeElement), true, 'clicking a mode keeps the typing focus');
  await find('n:portal', ['portal access']);
  await find('u:portal', []);
  await wholeWord.focus();
  await page.keyboard.press('Space');
  assert.equal(await wholeWord.getAttribute('aria-pressed'), 'true');
  await find('n:Portal', ['Portal', 'Literal n:Portal']);
  await find('w:Portal', ['Saved site', 'Literal URL']);
  await find('u:Portal', []);

  await regex.click();
  assert.equal(await regex.getAttribute('aria-pressed'), 'true');
  await find('n!w: ' + datePattern, ['2031-09-21']);
  assert.equal(await query(datePattern).evaluate(el => el.className), 'vault-search-regex');
  await find('n:Portal|access', ['Portal', 'portal access', 'Literal n:Portal']);
  await find('u:^PortalUser$', ['Saved site']);
  await find('!w:Portal$', rows.filter(row => row.name !== 'Saved site').map(row => row.name));

  const invalid = 'n:[';
  await search.fill(invalid);
  await page.getByText('正则表达式无效', { exact: true }).waitFor();
  assert.equal(await search.getAttribute('aria-invalid'), 'true');
  await find('n:^Portal$', ['Portal']);
  assert.notEqual(await search.getAttribute('aria-invalid'), 'true');
  await wholeWord.click();
  await regex.click();
  await find('n: ' + datePattern, ['Regex sample ' + datePattern]);

  await search.clear();
  await page.locator('.vault-category[data-category="archive"]').click();
  await find('u:archive-user', ['Archived site']);
  await find('w:archive.example.test', ['Archived site']);
  await search.clear();
  await page.locator('.vault-back').click();
  await find('w:archive.example.test', []);
  await search.fill('w:' + 'example.test/'.repeat(20));
  await search.press('End');
  await page.waitForFunction(() => {
    const input = document.getElementById('search'), paint = document.querySelector('.vault-search-mirror > span');
    return input.scrollLeft > 0 && new DOMMatrix(getComputedStyle(paint).transform).m41 === -input.scrollLeft;
  });
  await search.press('Home');
  await page.waitForFunction(() => {
    const input = document.getElementById('search'), paint = document.querySelector('.vault-search-mirror > span');
    return input.scrollLeft === 0 && new DOMMatrix(getComputedStyle(paint).transform).m41 === 0;
  });
  await page.getByRole('button', { name: '清除搜索', exact: true }).click();
  assert.equal(await search.inputValue(), '');
  await page.getByRole('region', { name: '无文件夹', exact: true }).waitFor();

  for (const width of [480, 380, 320]) {
    await page.setViewportSize({ width, height: 480 });
    await checkWidth(page);
    const controls = await page.locator('.vault-search-options button').evaluateAll(buttons => buttons.map(button => {
      const bounds = button.getBoundingClientRect();
      const icon = getComputedStyle(button, '::before');
      return { width: bounds.width, height: bounds.height, top: bounds.top,
        iconSize: [icon.width, icon.height], drawn: icon.maskImage !== 'none' };
    }));
    assert.equal(controls.length, 3);
    for (const control of controls) {
      assert.ok(control.width >= 24 && control.height >= 24);
      assert.deepEqual(control, controls[0], 'mode buttons share a size and vertical position');
      assert.deepEqual(control.iconSize, ['16px', '16px'], 'each icon uses the same drawing area');
      assert.ok(control.drawn, 'each button renders a fixed icon');
    }
  }
}
