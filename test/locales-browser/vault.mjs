import assert from 'node:assert/strict';
import { checkWidth } from './fixtures.mjs';
import { checkSettings } from './settings.mjs';

export async function checkLocalizedVault(page, locale, manifest) {
  await page.evaluate(async () => {
    const accounts = ['one', 'two'].map(id => ({
      id, server: id === 'one' ? 'https://example.invalid' : 'https://example.invalid:8443/team', email: `${id}@example.invalid`,
      label: `Example long vault label ${id}`, lastSync: Date.now(),
    }));
    const key = btoa(String.fromCharCode(...new Uint8Array(64)));
    const session = {};
    for (const account of accounts) {
      session[`${account.id}:key`] = key;
      session[`${account.id}:summary8`] = JSON.stringify([{
        a: account.id, id: 'example', name: 'Account $1', username: `example-${account.id}`, hasPassword: true,
        uris: [`https://${account.id}.example.test/login`],
      }]);
    }
    await chrome.storage.local.set({ accounts });
    await chrome.storage.session.set(session);
  });
  await page.reload();
  await page.locator('#search').waitFor();
  const search = await page.locator('#search').boundingBox();
  const filter = await page.locator('.vault-filter select').boundingBox();
  assert.ok(search.width > filter.width, 'the search field has more space than the vault filter');
  assert.equal(await page.locator('.bar .brand').innerText(), manifest.name);
  assert.equal(await page.getByRole('region', { name: locale.all, exact: true }).locator('.section-count').innerText(), '2');
  assert.equal(await page.getByRole('region', { name: locale.suggestions, exact: true }).count(), 0);
  await page.locator('#search').fill('$1');
  assert.equal(await page.getByRole('region', { name: locale.results, exact: true }).locator('.section-count').innerText(), '2');
  await checkWidth(page);
  await checkSettings(page, locale);
}

export async function checkManualFill(context, worker, locale) {
  const origin = 'https://login.example.invalid';
  await context.route(origin + '/**', route => route.fulfill({ contentType: 'text/html', body:
    '<form><input autocomplete="username"><input type="password" autocomplete="current-password"><button>Sign in</button></form>' }));
  const site = await context.newPage();
  await site.goto(origin);
  const opened = context.waitForEvent('page');
  await worker.evaluate(() => chrome.tabs.create({ active: false, url: chrome.runtime.getURL('popup.html') }));
  const sitePopup = await opened;
  const suggestions = sitePopup.getByRole('region', { name: locale.suggestions, exact: true });
  assert.equal(await suggestions.locator('.section-count').innerText(), '0');
  assert.equal(await sitePopup.getByRole('region', { name: locale.all, exact: true }).locator('.section-count').innerText(), '2');
  await sitePopup.locator('#search').fill('example-one');
  await sitePopup.getByRole('button', { name: locale.fill, exact: true }).click();
  await sitePopup.getByRole('button', { name: locale.fillOnce, exact: true }).waitFor();
  const prompt = await sitePopup.locator('main').innerText();
  for (const value of [origin, 'Account $1', 'https://one.example.test/login']) assert.ok(prompt.includes(value));
  await checkWidth(sitePopup);
  await sitePopup.getByRole('button', { name: locale.cancel, exact: true }).click();
  assert.equal(await sitePopup.locator('#search').inputValue(), 'example-one');
  assert.equal(await site.locator('[type="password"]').inputValue(), '');
  await sitePopup.close();
  await site.close();
}

export async function checkPendingSave(context, worker, url, locale) {
  await worker.evaluate(() => chrome.storage.session.set({
    saveQueue: ['layout', 'layout-two'],
    'save:layout': { kind: 'add', accountIds: ['one', 'two'], name: 'Example sign-in', username: 'example',
      password: 'fixture', origin: 'https://example.invalid', url: 'https://example.invalid/login' },
    'save:layout-two': { kind: 'add', accountIds: ['one'], name: 'Another sign-in', username: 'other',
      password: 'second fixture', origin: 'https://another.invalid', url: 'https://another.invalid/login' },
  }));
  const save = await context.newPage();
  await save.goto(url);
  await save.locator('#search').waitFor();
  const bubbles = save.locator('.pending-login-bubble');
  const other = save.getByRole('button', { name: /Another sign-in.*other/ });
  await other.waitFor();
  assert.equal(await bubbles.count(), 2);
  assert.equal(await save.locator('#pending-login').count(), 0);
  await checkWidth(save);
  const savedCard = save.getByRole('region', { name: locale.all, exact: true }).locator('.login-card').first();
  const appearance = card => card.evaluate(el => {
    const style = getComputedStyle(el);
    const lines = ['.login-name', '.login-uri', '.login-username'].map(selector => {
      const textStyle = getComputedStyle(el.querySelector(selector));
      return [textStyle.fontSize, textStyle.fontWeight, textStyle.color];
    });
    return [style.backgroundColor, style.border, style.borderRadius, style.padding, lines];
  });
  const savedStyle = await appearance(savedCard);
  assert.deepEqual(await appearance(other), savedStyle);
  await other.hover();
  assert.deepEqual(await appearance(other), savedStyle, 'hover keeps the saved-card appearance');
  await other.click();
  assert.equal(await save.locator('#save-password').inputValue(), 'second fixture');
  const actions = save.locator('#pending-login .review-actions button');
  assert.deepEqual((await actions.allTextContents()).sort(), [locale.back, locale.save, locale.discard].sort());
  const sameRow = await actions.evaluateAll(buttons => {
    const rects = buttons.map(b => b.getBoundingClientRect());
    return rects.every(r => r.width > 0) && Math.max(...rects.map(r => r.top)) < Math.min(...rects.map(r => r.bottom));
  });
  assert.ok(sameRow, 'Back, Save and Discard are visible together on one row');
  await save.locator('#save-name').fill('Changed second name');
  await save.getByRole('button', { name: locale.back, exact: true }).click();
  await save.getByRole('button', { name: /Changed second name.*other/ }).click();
  assert.equal(await save.locator('#save-name').inputValue(), 'Changed second name');
  await save.getByRole('button', { name: locale.discard, exact: true }).click();
  await save.locator('#search').waitFor();
  await save.getByRole('button', { name: /Example sign-in.*example/ }).click();
  await save.getByRole('button', { name: locale.save, exact: true }).waitFor();
  assert.equal(await save.locator('#save-name').inputValue(), 'Example sign-in');
  assert.equal(await save.locator('#save-password').getAttribute('type'), 'password');
  assert.equal(await save.locator('#save-url').inputValue(), 'https://example.invalid/login');
  assert.equal(await save.locator('#save-account option').count(), 2);
  await checkWidth(save);
}
