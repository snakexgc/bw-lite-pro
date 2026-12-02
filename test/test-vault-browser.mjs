// Run independently with node test/test-vault-browser.mjs.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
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
  { ...login, a: 'team', id: 'username-only', name: '', username: 'only-user', uris: [], viewPassword: false },
  { ...login, a: 'team', id: 'studio', name: 'Studio dashboard', username: 'studio-member',
    password: 'studio-fixture', uris: ['https://studio.sample.test/login'], rev: '2026-11-01T00:00:00Z' },
];

const region = (page, name) => page.getByRole('region', { name, exact: true });
async function openSitePopup(context, worker) {
  const opened = context.waitForEvent('page');
  await worker.evaluate(() => chrome.tabs.create({ active: false, url: chrome.runtime.getURL('popup.html') }));
  const popup = await opened;
  await popup.locator('#search').waitFor();
  return popup;
}

// Exercise both the encrypted records used by fill and the lightweight list used by search.
async function seedLogins({ entries, legacy }) {
  const bw = await import('./bw.js');
  for (const id of ['personal', 'team']) {
    const items = entries.filter(item => item.a === id);
    const key = bw.unb64((await chrome.storage.session.get(id + ':key'))[id + ':key']);
    const enc = value => value ? bw.encrypt(value, key) : null;
    const raws = await Promise.all(items.map(async item => ({
      id: item.id, type: 1, revisionDate: item.rev, viewPassword: item.viewPassword,
      reprompt: item.reprompt ? 1 : 0, name: await enc(item.name),
      login: { username: await enc(item.username), password: await enc(item.password), totp: await enc(item.totp),
        uris: await Promise.all(item.uris.map(async (uri, i) => ({ uri: await enc(uri), match: item.m?.[i],
          uriChecksum: await enc(bw.b64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(uri))))) }))) },
    })));
    const list = JSON.stringify(legacy ? items : items.map(bw.toVaultSummary));
    await chrome.storage.local.set({ [id + ':ids']: items.map(i => i.id), [id + ':profile']: { privateKey: '' },
      [id + (legacy ? ':index4' : ':index8')]: await bw.encrypt(list, key),
      ...Object.fromEntries(raws.map(raw => [id + ':c:' + raw.id, raw])) });
    await chrome.storage.session.set({ [id + (legacy ? ':list' : ':summary8')]: list });
  }
}

async function checkLargeVault(context, popupUrl) {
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

async function checkBlobEditor(context, popupUrl) {
  const { cipher, modern, signedAccountV2 } = JSON.parse(await readFile(new URL('./cipher-blob-fixture.json', import.meta.url), 'utf8'));
  const server = 'https://blob.vault.test', popup = await context.newPage();
  await popup.goto(popupUrl);
  await popup.locator('#search').waitFor();
  await popup.evaluate(async ({ cipher, modern, signedAccountV2, server }) => {
    const bw = await import('./bw.js');
    const { encryptCoseValue } = await import('./cipher-blob.js');
    const userKey = bw.unb64(signedAccountV2.key);
    const itemKey = await bw.decrypt(modern.itemKey, bw.unb64(modern.key));
    const raw = { ...cipher, key: '7.' + bw.b64(await encryptCoseValue(itemKey, userKey, true)) };
    const securityVersion = await bw.syncSecurityVersion({ accountKeys: signedAccountV2.accountKeys }, userKey);
    const profile = { requireUriChecksums: true, securityVersion };
    const [previous] = await bw.listVault({ ciphers: [raw], profile }, userKey);
    const old = JSON.stringify([{ ...previous, a: 'blob', uriStamp: 'blob:previous-index' }]);
    await chrome.storage.local.set({
      accounts: [{ id: 'blob', email: 'blob@example.test', label: 'Blob fixture', server, lastSync: Date.now(),
        tokens: { access: 'fixture.' + btoa('{"sub":"fixture"}') + '.fixture' } }],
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
  await popup.getByText('Authenticator, notes and security', { exact: true }).click();
  assert.equal(await popup.locator('#save-notes').inputValue(), 'Login notes');
  assert.ok(await popup.getByLabel('Passkey created', { exact: true }).inputValue());
  assert.ok(!(await popup.evaluate(async () => (await chrome.storage.session.get('blob:summary8'))['blob:summary8']))
    .includes('edited-blob-password'));
  await popup.close();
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
  await popup.evaluate(async () => {
    const bw = await import('./bw.js');
    const key = crypto.getRandomValues(new Uint8Array(64));
    await chrome.storage.local.set({
      accounts: ['personal', 'team'].map(id => ({ id, label: id === 'team' ? 'Engineering team vault' : 'Personal',
        email: `${id}@example.test`, server: 'https://vault.example.test', lastSync: Date.now() })),
      autoFill: false,
    });
    for (const id of ['personal', 'team']) {
      await chrome.storage.session.set({ [`${id}:key`]: bw.b64(key) });
    }
  });
  await popup.evaluate(seedLogins, { entries: items, legacy: true });
  await popup.reload();
  await popup.locator('#search').waitFor();
  assert.ok(await popup.evaluate(async () => {
    const bw = await import('./bw.js');
    const cache = await chrome.storage.session.get(null);
    return ['personal', 'team'].every(id => !(id + ':list' in cache)
      && bw.isVaultList(JSON.parse(cache[id + ':summary8'])) && !cache[id + ':summary8'].includes('fixture-password'));
  }), 'upgrading offline replaces legacy plaintext lists with summaries for both accounts');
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
    if (theme === 'light') {
      const tabs = popup.getByRole('navigation', { name: 'Main navigation' });
      await tabs.getByRole('button', { name: 'Settings', exact: true }).click();
      await popup.locator('#appearance-settings').click();
      await popup.getByLabel('Theme', { exact: true }).selectOption('light');
      await tabs.getByRole('button', { name: 'Vault', exact: true }).click();
    }
    assert.equal(await popup.locator('html').evaluate(el => getComputedStyle(el).colorScheme), theme);
    assert.equal(await popup.evaluate(() => document.documentElement.scrollWidth), 380);
    const uri = workspace.getByText(longUrl, { exact: true });
    assert.ok(await uri.evaluate(el => el.scrollWidth > el.clientWidth && getComputedStyle(el).textOverflow === 'ellipsis'),
      'long web addresses truncate at popup width');
    const open = await workspace.getByRole('link').first().boundingBox();
    assert.ok(open.width > 0 && open.x >= 0 && open.x + open.width <= 380);
    const teamLink = team.getByRole('link').first();
    // content-visibility can defer offscreen cards. Wait until the visible link can receive pointer input.
    await teamLink.hover({ trial: true });
    const { separated, singleLine } = await teamLink.evaluate(link => {
      const label = link.closest('.login-card').querySelector('.vault span');
      const icon = link.getBoundingClientRect(), text = label.getBoundingClientRect();
      return {
        separated: icon.right <= text.left || text.bottom <= icon.top,
        singleLine: text.height <= parseFloat(getComputedStyle(label).lineHeight) + 1,
      };
    });
    assert.ok(separated, 'a long vault label leaves the website action visible');
    assert.ok(singleLine, 'a long vault label stays on one line');
  }

  // Keep the destination local and exercise real browser navigation for both mouse and keyboard.
  const form = '<form><input autocomplete="username"><input type="password" autocomplete="current-password"><button>Sign in</button></form>';
  await context.route('https://*.example.test/**', route => route.fulfill({ contentType: 'text/html', body: form }));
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
    await popup.waitForFunction(value => window.copiedValue === value, expected);
  }
  await workspace.getByTitle('Edit', { exact: true }).click();
  assert.equal(await popup.getByLabel('Username', { exact: true }).inputValue(), items[0].username);
  assert.equal(await popup.locator('#save-url').inputValue(), longUrl);
  assert.equal(await popup.locator('#save-url-2').inputValue(), otherUrl);
  await popup.close();

  const embedded = 'https://widget.partner.test/form';
  await context.route(portal, route => route.fulfill({ contentType: 'text/html', body: form + `<iframe src="${embedded}"></iframe>` }));
  await context.route(embedded, route => route.fulfill({ contentType: 'text/html', body: form }));
  const site = await context.newPage();
  await worker.evaluate(() => chrome.storage.local.set({ autoFill: true }));
  await site.goto(portal);
  const storeAccess = await worker.evaluate(async href => {
    const [tab] = await chrome.tabs.query({ url: href });
    const [frame] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: async () => {
      return Promise.all(['local', 'session'].map(async area => {
        try { await chrome.storage[area].get('non-sensitive-test-key'); return true; }
        catch { return false; }
      }));
    } });
    return frame.result;
  }, portal);
  assert.deepEqual(storeAccess, [false, false], 'ordinary content scripts cannot read either extension vault store');
  const fillPopup = await openSitePopup(context, worker);
  const suggestions = region(fillPopup, 'Autofill suggestions');
  const all = region(fillPopup, 'All items');
  assert.ok(await suggestions.isVisible(), 'an HTTPS site shows its autofill suggestions before the full vault');
  assert.ok(await all.isVisible());
  assert.ok((await suggestions.boundingBox()).y < (await all.boundingBox()).y);
  assert.equal(await suggestions.locator('.section-count').innerText(), '8');
  assert.equal(await all.locator('.section-count').innerText(), '12');
  const fillButtons = suggestions.getByRole('button', { name: 'Fill', exact: true });
  const labelCenters = await suggestions.locator('.actions').first().getByRole('button').evaluateAll(buttons => buttons.map(button => {
    const range = document.createRange();
    range.selectNodeContents(button);
    const box = range.getBoundingClientRect();
    return box.y + box.height / 2;
  }));
  assert.equal(labelCenters.length, 4);
  assert.ok(Math.max(...labelCenters) - Math.min(...labelCenters) <= 0.5, 'the four action labels share a center line');
  const palette = el => [getComputedStyle(el).color, getComputedStyle(el).backgroundColor];
  const vaultPalette = await fillPopup.locator('body').evaluate(palette);
  assert.deepEqual(await fillButtons.first().evaluate(palette), vaultPalette);
  assert.deepEqual(await fillButtons.nth(1).evaluate(palette), vaultPalette);
  await fillButtons.first().hover();
  assert.deepEqual(await fillButtons.first().evaluate(palette), vaultPalette, 'hover keeps the Fill label and background colors');
  assert.ok(await suggestions.getByText(items[1].username, { exact: true }).isVisible());
  assert.ok(await all.getByText(items[1].username, { exact: true }).isVisible(), 'all items includes suggested entries too');
  assert.equal(await suggestions.getByText('studio-member', { exact: true }).count(), 0);
  assert.ok(await all.getByText('studio-member', { exact: true }).isVisible());
  const restricted = all.locator('.login-card').filter({ hasText: 'only-user' });
  assert.equal(await restricted.getByRole('button', { name: 'Fill', exact: true }).count(), 0);
  const search = fillPopup.locator('#search');
  await search.fill('studio-member');
  const results = region(fillPopup, 'Search results');
  assert.equal(await results.locator('.section-count').innerText(), '1');
  assert.equal(await suggestions.count(), 0);
  assert.equal(await all.count(), 0);
  assert.ok(await results.getByText('studio-member', { exact: true }).isVisible());
  const user = site.locator('[autocomplete="username"]');
  const password = site.locator('[type="password"]');
  await search.press('Enter');
  assert.ok(await results.isVisible(), 'Enter on an unrelated login leaves the selection untouched');
  assert.equal(await user.inputValue(), '', 'unattended fill and Enter leave unrelated credentials in the vault');
  assert.equal(await password.inputValue(), '');
  await results.getByRole('button', { name: 'Fill', exact: true }).click();
  const confirm = fillPopup.getByRole('button', { name: 'Fill once', exact: true });
  await confirm.waitFor();
  const review = await fillPopup.locator('main').innerText();
  for (const expected of ['Studio dashboard', new URL(portal).origin, 'https://studio.sample.test/login']) assert.ok(review.includes(expected));
  assert.equal(await password.inputValue(), '');
  await fillPopup.getByRole('button', { name: 'Cancel', exact: true }).click();
  assert.equal(await user.inputValue(), '');
  await search.fill('studio-member');
  await results.getByRole('button', { name: 'Fill', exact: true }).click();
  await Promise.all([fillPopup.waitForEvent('close'), confirm.click()]);
  assert.equal(await user.inputValue(), 'studio-member');
  assert.equal(await password.inputValue(), 'studio-fixture');
  assert.equal(await site.frameLocator('iframe').locator('[type="password"]').inputValue(), '', 'manual selection fills the top-level form');
  assert.deepEqual(await worker.evaluate(async () => JSON.parse((await chrome.storage.session.get('team:summary8'))['team:summary8'])
    .find(i => i.id === 'studio').uris), ['https://studio.sample.test/login']);

  await site.reload();
  const matchedPopup = await openSitePopup(context, worker);
  assert.equal(await password.inputValue(), '', 'the one-time fill does not authorize unattended filling after a reload');
  await matchedPopup.locator('#search').fill(items[1].username);
  await Promise.all([matchedPopup.waitForEvent('close'), matchedPopup.locator('#search').press('Enter')]);
  assert.equal(await user.inputValue(), items[1].username);
  assert.equal(await password.inputValue(), login.password);

  await site.reload();
  const reviewStudio = async () => {
    const popup = await openSitePopup(context, worker);
    await popup.locator('#search').fill('studio-member');
    await region(popup, 'Search results').getByRole('button', { name: 'Fill', exact: true }).click();
    await popup.getByRole('button', { name: 'Fill once', exact: true }).waitFor();
    return popup;
  };
  const stalePopup = await reviewStudio();
  await site.reload(); // The same URL now belongs to a different document.
  await stalePopup.getByRole('button', { name: 'Fill once', exact: true }).click();
  await stalePopup.getByText('The page or login form changed. Reopen the extension to try again.', { exact: true }).waitFor();
  assert.equal(await user.inputValue(), '');
  assert.equal(await password.inputValue(), '', 'a confirmation from the previous document cannot fill its replacement');
  await stalePopup.close();
  const changedPopup = await reviewStudio();
  const changeStudio = patch => worker.evaluate(async fields => {
    const key = 'team:summary8';
    const cached = JSON.parse((await chrome.storage.session.get(key))[key]);
    Object.assign(cached.find(item => item.id === 'studio'), fields);
    const rawKey = 'team:c:studio', raw = (await chrome.storage.local.get(rawKey))[rawKey];
    await chrome.storage.local.set({ [rawKey]: { ...raw, revisionDate: fields.rev, viewPassword: fields.viewPassword,
      reprompt: fields.reprompt ? 1 : 0 } });
    await chrome.storage.session.set({ [key]: JSON.stringify(cached) });
  }, patch);
  await changeStudio({ rev: '2026-11-02T00:00:00Z', viewPassword: false });
  await changedPopup.getByRole('button', { name: 'Fill once', exact: true }).click();
  await changedPopup.locator('#status').filter({ hasText: /^Login changed elsewhere; sync and try again$/ }).waitFor();
  assert.equal(await user.inputValue(), '');
  assert.equal(await password.inputValue(), '', 'the reviewed login became restricted before confirmation');
  await changedPopup.close();
  await changeStudio({ rev: '2026-11-03T00:00:00Z', viewPassword: true, reprompt: true });
  const protectedPopup = await reviewStudio();
  await protectedPopup.getByRole('button', { name: 'Fill once', exact: true }).click();
  await protectedPopup.getByLabel('Master password for Studio dashboard', { exact: true }).waitFor();
  assert.equal(await password.inputValue(), '', 'consenting to the destination still requires the saved master-password re-prompt');
  await protectedPopup.close();
  await checkLargeVault(context, popupUrl);
  await checkBlobEditor(context, popupUrl);
} finally {
  await context.close();
}
console.log('Chromium vault card and website navigation checks ok');
