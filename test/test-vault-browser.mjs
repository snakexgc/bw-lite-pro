// Run independently with node test/test-vault-browser.mjs.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const extension = fileURLToPath(new URL('../', import.meta.url));
const longUrl = 'https://accounts.example.test/sign-in/team/engineering/permissions?return_to=%2Fprojects%2Fcurrent#account';
const otherUrl = 'https://members.example.test/login?source=desktop#signin';
const portal = 'https://portal.example.test/login';
const login = { a: 'personal', name: 'Example Workspace', password: 'fixture-password', uris: [longUrl, otherUrl] };
const items = [
  { ...login, id: 'work', username: 'alex@example.test' },
  { ...login, id: 'admin', username: 'alex.admin@example.test' },
  { ...login, id: 'docs', name: '1Panel - docs.example.test/guide', username: 'reader', uris: ['docs.example.test/guide'] },
  { ...login, id: 'native', name: 'Native app', username: 'app-user',
    uris: ['androidapp://com.example.mobile', 'https://pattern.example.test/.*', './settings', '../signin'], m: [null, 4, null, null] },
  { ...login, id: 'contractor', username: 'contractor', uris: ['https://contractors.example.test/'] },
  { ...login, id: 'same-name', name: 'status.example.test', username: 'operator', uris: ['status.example.test'] },
  { ...login, id: 'unnamed', name: undefined, username: 'guest', uris: ['guest.example.test'] },
  { ...login, id: 'blank', name: '  ', username: 'auditor', uris: ['audit.example.test'] },
  { ...login, a: 'team', id: 'shared', username: 'teammate' },
  { ...login, a: 'team', id: 'offline', name: 'Offline account', username: '', uris: [] },
  { ...login, a: 'team', id: 'username-only', name: '', username: 'only-user', uris: [] },
];

async function checkLargeVault(context, worker, popupUrl) {
  await worker.evaluate(async last => {
    const entries = Array.from({ length: 386 }, (_, i) => {
      const id = String(i).padStart(3, '0');
      return { a: 'personal', id, name: `Account ${id}`, username: `user-${id}`, password: 'fixture', uris: [`https://site-${id}.test/`] };
    });
    const seed = 'JBSWY3DPEHPK3PXP';
    entries[0].totp = seed;
    await chrome.storage.session.set({ 'personal:list': JSON.stringify([...entries, { ...last, totp: seed }]), 'team:list': '[]' });
  }, items[0]);
  const page = await context.newPage();
  await page.goto(popupUrl);
  const search = page.locator('#search');
  await search.waitFor();
  assert.equal(await page.locator('.context').innerText(), '387 logins');
  await search.fill('user-');
  assert.equal(await page.locator('.context').innerText(), '386 logins matching “user-”');
  await search.evaluate((input, last) => {
    for (const value of ['user-00', '', last]) {
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }, items[0].username);
  await page.getByText(items[0].username, { exact: true }).waitFor();
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  assert.equal(await page.locator('.context').innerText(), '1 login matching “alex@example.test”');
  assert.deepEqual(await page.locator('.login-username').allTextContents(), [items[0].username]);
  await search.fill('');
  assert.equal(await page.locator('.context').innerText(), '387 logins');

  const lastCard = page.locator('.login-card').filter({ has: page.getByText(items[0].username, { exact: true }) });
  await lastCard.waitFor({ state: 'attached' });
  const names = await page.locator('.login-username').allTextContents();
  assert.equal(names.length, 387);
  assert.equal(new Set(names).size, 387);
  assert.equal(names.at(-1), items[0].username);
  const code = /^\d{6} · \d+s$/;
  await page.locator('.login-card').first().getByRole('button', { name: code }).waitFor();
  assert.equal(await lastCard.getByTitle('Copy TOTP code').textContent(), 'TOTP', 'the offscreen code has not been calculated');
  // Offscreen cards take their measured heights as they approach the viewport.
  await page.waitForFunction(() => {
    const doc = document.scrollingElement;
    doc.scrollTop = doc.scrollHeight;
    const rect = document.querySelector('.login-card:last-child').getBoundingClientRect();
    return rect.top >= 0 && rect.bottom <= innerHeight;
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

const context = await chromium.launchPersistentContext('', {
  channel: 'chromium', headless: true, locale: 'en-US', viewport: { width: 380, height: 580 },
  env: { ...process.env, LANGUAGE: 'en_US' },
  args: ['--lang=en-US', `--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
});
try {
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const popupUrl = new URL('popup.html', worker.url()).href;
  const popup = await context.newPage();
  await popup.goto(popupUrl);
  await popup.getByRole('button', { name: 'Log in', exact: true }).waitFor();
  await popup.evaluate(async items => {
    const bw = await import('./bw.js');
    const key = crypto.getRandomValues(new Uint8Array(64));
    const entry = items[0];
    const raw = {
      id: entry.id, type: 1, name: await bw.encrypt(entry.name, key),
      login: {
        username: await bw.encrypt(entry.username, key), password: await bw.encrypt(entry.password, key),
        uris: await Promise.all(entry.uris.map(async uri => ({ uri: await bw.encrypt(uri, key) }))),
      },
    };
    await chrome.storage.local.set({
      accounts: ['personal', 'team'].map(id => ({ id, label: id === 'team' ? 'Engineering team vault' : 'Personal',
        email: `${id}@example.test`, server: 'https://vault.example.test', lastSync: Date.now() })),
      'personal:profile': { privateKey: '' }, [`personal:c:${entry.id}`]: raw, autoFill: false,
    });
    for (const id of ['personal', 'team']) {
      await chrome.storage.session.set({ [`${id}:key`]: bw.b64(key), [`${id}:list`]: JSON.stringify(items.filter(i => i.a === id)) });
    }
  }, items);
  await popup.reload();
  await popup.locator('#search').waitFor();
  const workspace = popup.locator('.login-card').filter({ has: popup.getByText(items[0].username, { exact: true }) });
  assert.equal(await workspace.count(), 1, 'logins for the same workspace share a card');
  assert.ok(await workspace.getByText('Example Workspace', { exact: true }).isVisible(), 'the saved name identifies the accounts sharing these sites');
  assert.ok(await workspace.getByText('Personal', { exact: true }).isVisible());
  for (const username of ['alex@example.test', 'alex.admin@example.test']) {
    assert.ok(await workspace.getByText(username, { exact: true }).isVisible());
  }
  assert.deepEqual(await workspace.getByRole('link').evaluateAll(a => a.map(link => link.href)), [longUrl, otherUrl]);
  assert.equal(await workspace.getByText('contractor', { exact: true }).count(), 0);
  const contractor = popup.locator('.login-card').filter({ hasText: 'contractor' });
  assert.equal(await contractor.getByRole('link').getAttribute('href'), 'https://contractors.example.test/');
  const documentation = popup.locator('.login-card').filter({ hasText: 'reader' });
  assert.equal(await documentation.getByRole('link').getAttribute('href'), 'https://docs.example.test/guide');
  const fullName = documentation.getByText('1Panel - docs.example.test/guide', { exact: true });
  assert.ok(await fullName.isVisible(), 'the saved name is displayed in full, including a URL suffix');
  const rows = [fullName, documentation.getByText('docs.example.test/guide', { exact: true }), documentation.getByText('reader', { exact: true })];
  const [nameBox, siteBox, userBox] = await Promise.all(rows.map(row => row.boundingBox()));
  assert.ok(nameBox.y + nameBox.height <= siteBox.y && siteBox.y + siteBox.height <= userBox.y, 'the name, site, and username have separate rows in that order');
  const pageCount = context.pages().length;
  await fullName.click();
  assert.equal(popup.url(), popupUrl);
  assert.equal(context.pages().length, pageCount, 'clicking the saved name does not open a tab');
  const sameName = popup.locator('.login-card').filter({ hasText: 'operator' });
  const repeatedText = sameName.getByText('status.example.test', { exact: true });
  assert.equal(await repeatedText.count(), 2, 'even a name identical to its site is displayed above it');
  assert.equal(await sameName.getByRole('link').count(), 1);
  const repeated = await repeatedText.first().boundingBox();
  const action = await sameName.getByRole('link').boundingBox();
  assert.ok(repeated.y + repeated.height <= action.y, 'the link icon is below the name, on the site row');
  const namedHeight = (await sameName.boundingBox()).height;
  for (const [username, uri] of [['guest', 'guest.example.test'], ['auditor', 'audit.example.test']]) {
    const card = popup.locator('.login-card').filter({ has: popup.getByText(username, { exact: true }) });
    const bounds = await card.boundingBox();
    const firstSite = await card.getByText(uri, { exact: true }).boundingBox();
    assert.ok(namedHeight - bounds.height >= repeated.height, 'a missing or whitespace-only name consumes no row');
    assert.ok(firstSite.y - bounds.y < repeated.height, 'the website starts at the top of the card');
  }
  const native = popup.locator('.login-card').filter({ hasText: 'app-user' });
  for (const uri of items[3].uris) assert.ok(await native.getByText(uri, { exact: true }).isVisible());
  assert.equal(await native.getByRole('link').count(), 0, 'custom schemes, regular-expression match rules and relative paths are display-only');
  const team = popup.locator('.login-card').filter({ hasText: 'teammate' });
  assert.ok(await team.getByText('Engineering team vault', { exact: true }).isVisible());
  const offline = popup.locator('.login-card').filter({ hasText: 'Offline account' });
  assert.equal(await offline.getByRole('link').count(), 0);
  assert.ok(await offline.isVisible(), 'an entry with no website falls back to its saved name');
  const usernameOnly = popup.locator('.login-card').filter({ hasText: 'only-user' });
  const onlyUser = await usernameOnly.getByText('only-user', { exact: true }).boundingBox();
  assert.ok(onlyUser.y - (await usernameOnly.boundingBox()).y < onlyUser.height,
    'an entry without a name or website starts with its username');

  for (const theme of ['dark', 'light']) {
    if (theme === 'light') await popup.getByRole('button', { name: 'day', exact: true }).click();
    assert.equal(await popup.locator('html').evaluate(el => getComputedStyle(el).colorScheme), theme);
    assert.equal(await popup.evaluate(() => document.documentElement.scrollWidth), 380);
    const uri = workspace.getByText(longUrl, { exact: true });
    assert.ok(await uri.evaluate(el => el.scrollWidth > el.clientWidth && getComputedStyle(el).textOverflow === 'ellipsis'),
      'long web addresses truncate at popup width');
    const open = await workspace.getByRole('link').first().boundingBox();
    assert.ok(open.width > 0 && open.x >= 0 && open.x + open.width <= 380);
    const teamIcon = await team.getByRole('link').first().boundingBox();
    const label = team.getByText('Engineering team vault', { exact: true });
    const badge = await label.boundingBox();
    assert.ok(teamIcon.x + teamIcon.width <= badge.x || badge.y + badge.height <= teamIcon.y,
      'a long vault label leaves the website action visible');
    assert.ok(badge.height <= await label.evaluate(el => parseFloat(getComputedStyle(el).lineHeight)) + 1, 'a long vault label stays on one line');
  }

  // Keep the destination local and exercise real browser navigation for both mouse and keyboard.
  await context.route('https://*.example.test/**', route => route.fulfill({ contentType: 'text/html',
    body: '<form><input autocomplete="username"><input type="password" autocomplete="current-password"><button>Sign in</button></form>' }));
  for (const [index, expected] of [longUrl, otherUrl].entries()) {
    const link = workspace.getByRole('link').nth(index);
    const opened = context.waitForEvent('page');
    if (index === 0) await link.click();
    else await link.press('Enter');
    const destination = await opened;
    await destination.waitForURL(expected);
    assert.equal(popup.url(), popupUrl);
    assert.equal(await destination.evaluate(() => window.opener), null);
    await destination.close();
  }

  await popup.locator('#search').fill(items[0].username);
  // Capture clipboard writes inside the test popup, preserving the host clipboard.
  await popup.evaluate(() => { navigator.clipboard.writeText = async text => { window.copiedValue = text; }; });
  for (const [action, expected] of [['Copy username', items[0].username], ['Copy password', login.password]]) {
    await workspace.getByTitle(action, { exact: true }).click();
    assert.equal(await popup.evaluate(() => window.copiedValue), expected);
  }
  await workspace.getByTitle('Edit', { exact: true }).click();
  assert.equal(await popup.getByLabel('Username', { exact: true }).inputValue(), items[0].username);
  assert.equal(await popup.getByLabel('URLs', { exact: true }).inputValue(), [longUrl, otherUrl].join('\n'));
  await popup.close();

  const site = await context.newPage();
  await site.goto(portal);
  const opened = context.waitForEvent('page');
  await worker.evaluate(() => chrome.tabs.create({ active: false, url: chrome.runtime.getURL('popup.html') }));
  const fillPopup = await opened;
  await fillPopup.locator('#search').fill(items[1].username);
  const filled = fillPopup.waitForEvent('close');
  await fillPopup.getByRole('button', { name: 'Fill', exact: true }).click();
  await filled;
  assert.equal(await site.locator('[autocomplete="username"]').inputValue(), items[1].username);
  assert.equal(await site.locator('[type="password"]').inputValue(), login.password);
  await checkLargeVault(context, worker, popupUrl);
} finally {
  await context.close();
}
console.log('Chromium vault card and website navigation checks ok');
