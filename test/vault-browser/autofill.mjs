import assert from 'node:assert/strict';
import { loginFormHtml, items, login, openSitePopup, portal, region } from './fixtures.mjs';

async function checkHostSuggestions(context, worker) {
  const site = await context.newPage();
  await site.route('**/*', route => route.fulfill({ contentType: 'text/html', body: loginFormHtml }));
  await site.goto('https://accounts.example.test/login');
  const popup = await openSitePopup(context, worker);
  const suggestions = region(popup, 'Autofill suggestions');
  const count = suggestions.locator('.section-count');
  const tabId = await popup.evaluate(async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0].id);
  const expectCount = async expected => {
    await count.filter({ hasText: new RegExp('^' + expected + '$') }).waitFor();
    await popup.waitForFunction(async ({ tabId, text }) => await chrome.action.getBadgeText({ tabId }) === text,
      { tabId, text: expected ? String(expected) : '' }, { polling: 100 });
  };
  assert.equal(await count.innerText(), '3', 'the default host rule excludes sibling subdomains');
  await expectCount(3);
  assert.deepEqual((await suggestions.locator('.login-username').allTextContents()).sort(),
    [items[0].username, items[1].username, 'teammate'].sort());
  await worker.evaluate(() => chrome.storage.local.set({ autoFillMatch: 'domain' }));
  await expectCount(8);
  await worker.evaluate(() => chrome.storage.local.set({ autoFillMatch: 'host' }));
  await expectCount(3);
  await site.goto('https://accounts.example.test:8443/login');
  await expectCount(0);
  await worker.evaluate(() => chrome.storage.local.set({ autoFillMatch: 'hostname' }));
  await expectCount(3);
  await site.goto(portal);
  await expectCount(0);

  const studio = items.find(item => item.id === 'studio');
  const httpUrl = studio.uris[0].replace('https:', 'http:');
  const user = site.locator('[autocomplete="username"]'), password = site.locator('[type="password"]');
  await worker.evaluate(() => chrome.storage.local.set({ autoFill: true, autoFillMatch: 'host' }));
  await site.goto(httpUrl);
  await expectCount(1);
  await suggestions.getByText(new URL(httpUrl).origin, { exact: true }).waitFor();
  await user.click();
  const menu = site.locator('[data-bwlite-menu]');
  await menu.waitFor();
  assert.equal(await user.inputValue(), '');
  assert.equal(await password.inputValue(), '', 'a sole HTTPS login waits for selection on HTTP');
  await menu.click({ position: { x: 12, y: 10 } });
  await site.waitForFunction(() => document.querySelector('[type="password"]').value !== '');
  assert.equal(await password.inputValue(), studio.password);
  await site.goto(portal);
  await expectCount(0);
  await site.goto(httpUrl);
  await expectCount(1);
  assert.equal(await password.inputValue(), '');
  const fill = suggestions.getByRole('button', { name: 'Fill', exact: true });
  await Promise.all([popup.waitForEvent('close'), fill.click()]);
  assert.equal(await user.inputValue(), studio.username);
  assert.equal(await password.inputValue(), studio.password);

  await site.route(studio.uris[0], route => route.fulfill({ contentType: 'text/html; charset=utf-8',
    body: '<form><input type="text" autocomplete="new-password" placeholder="请输入用户名/邮箱">' +
      '<input type="password" autocomplete="new-password" placeholder="请输入密码"><button>登录</button></form>' }));
  await site.goto(studio.uris[0]);
  const malformedUser = site.locator('input[type=text]');
  await malformedUser.click();
  const malformedPopup = await openSitePopup(context, worker);
  const malformedFill = region(malformedPopup, 'Autofill suggestions').getByRole('button', { name: 'Fill', exact: true });
  await Promise.all([malformedPopup.waitForEvent('close'), malformedFill.click()]);
  assert.equal(await malformedUser.inputValue(), studio.username);
  assert.equal(await password.inputValue(), studio.password);
  await site.close();
}

async function checkActiveTab(context, worker) {
  const studio = items.find(item => item.id === 'studio');
  const used = await worker.evaluate(async () => (await chrome.storage.local.get('used')).used);
  await worker.evaluate(() => chrome.storage.local.set({ autoFill: false }));
  const studioTab = await context.newPage(), portalTab = await context.newPage();
  for (const page of [studioTab, portalTab]) {
    await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: loginFormHtml }));
  }
  await studioTab.goto(studio.uris[0]);
  await portalTab.goto(portal);
  const popup = await openSitePopup(context, worker);
  const suggestions = region(popup, 'Autofill suggestions');
  const studioUser = suggestions.getByText(studio.username, { exact: true });
  await suggestions.getByText(items[1].username, { exact: true }).waitFor();

  await studioTab.bringToFront();
  await studioUser.waitFor();
  assert.equal(await suggestions.locator('.section-count').innerText(), '1');
  await studioTab.goto('https://unrelated.other.test/login');
  await suggestions.locator('.section-count').filter({ hasText: /^0$/ }).waitFor();
  await studioTab.goto(studio.uris[0]);
  await studioUser.waitFor();

  await portalTab.goto(portal + '?background');
  assert.deepEqual(await suggestions.locator('.login-username').allTextContents(), [studio.username]);
  const fill = suggestions.getByRole('button', { name: 'Fill', exact: true });
  await Promise.all([popup.waitForEvent('close'), fill.click()]);
  assert.equal(await studioTab.locator('[autocomplete="username"]').inputValue(), studio.username);
  assert.equal(await studioTab.locator('[type="password"]').inputValue(), studio.password);
  assert.equal(await portalTab.locator('[autocomplete="username"]').inputValue(), '');
  assert.equal(await portalTab.locator('[type="password"]').inputValue(), '');
  await Promise.all([studioTab.close(), portalTab.close()]);
  await worker.evaluate(used => used ? chrome.storage.local.set({ used }) : chrome.storage.local.remove('used'), used);
}

export async function checkSiteAutofill(context, worker) {
  try {
    await checkHostSuggestions(context, worker);
    // These scenarios intentionally use a portal and logins on sibling hosts.
    await worker.evaluate(() => chrome.storage.local.set({ autoFillMatch: 'domain' }));
    await checkActiveTab(context, worker);
    await checkPortalAutofill(context, worker);
  } finally {
    await worker.evaluate(() => chrome.storage.local.remove('autoFillMatch'));
  }
}

async function checkPortalAutofill(context, worker) {
  const embedded = 'https://widget.partner.test/form';
  await context.route(portal, route => route.fulfill({ contentType: 'text/html', body: loginFormHtml + `<iframe src="${embedded}"></iframe>` }));
  await context.route(embedded, route => route.fulfill({ contentType: 'text/html', body: loginFormHtml }));
  const site = await context.newPage();
  await worker.evaluate(() => chrome.storage.local.set({ autoFill: true }));
  await site.goto(portal);
  const storeAccess = await worker.evaluate(async href => {
    const [tab] = await chrome.tabs.query({ url: href });
    const [frame] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: async () => {
      return Promise.all(['local', 'session', 'sync'].map(async area => {
        try { await chrome.storage[area].get('non-sensitive-test-key'); return true; }
        catch { return false; }
      }));
    } });
    return frame.result;
  }, portal);
  assert.deepEqual(storeAccess, [false, false, false], 'content scripts cannot read vault stores or synced field rules directly');
  const fillPopup = await openSitePopup(context, worker);
  const suggestions = region(fillPopup, 'Autofill suggestions');
  const unfiled = region(fillPopup, 'No folder');
  await unfiled.waitFor();
  assert.ok(await suggestions.isVisible(), 'an HTTPS site shows autofill suggestions above the vault categories');
  assert.ok((await suggestions.boundingBox()).y < (await fillPopup.locator('.vault-category').first().boundingBox()).y);
  assert.ok((await suggestions.boundingBox()).y < (await unfiled.boundingBox()).y);
  assert.equal(await suggestions.locator('.section-count').innerText(), '8');
  assert.equal(await unfiled.locator('.section-count').innerText(), '12');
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
  assert.ok(await unfiled.getByText(items[1].username, { exact: true }).isVisible(), 'suggested entries also appear in their folder');
  assert.equal(await suggestions.getByText('studio-member', { exact: true }).count(), 0);
  assert.ok(await unfiled.getByText('studio-member', { exact: true }).isVisible());
  const restricted = unfiled.locator('.login-card').filter({ hasText: 'only-user' });
  assert.equal(await restricted.getByRole('button', { name: 'Fill', exact: true }).count(), 0);
  const search = fillPopup.locator('#search');
  await search.fill('studio-member');
  const results = region(fillPopup, 'Search results');
  assert.equal(await results.locator('.section-count').innerText(), '1');
  assert.equal(await suggestions.count(), 0);
  assert.equal(await unfiled.count(), 0);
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
}
