import assert from 'node:assert/strict';
import { checkWidth, popupSize } from './fixtures.mjs';
import { checkSettings } from './settings.mjs';

export async function checkLocalizedVault(page, locale, manifest) {
  await page.evaluate(async () => {
    const accounts = ['one', 'two'].map(id => ({
      id, server: id === 'one' ? 'https://example.invalid' : 'https://example.invalid:8443/team', email: `${id}@example.invalid`,
      label: `Example long vault label ${id}`, lastSync: Date.now(), generatorPolicies: [],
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
  const filter = await page.locator('.vault-filter').boundingBox();
  assert.ok(search.width > filter.width / 2, 'the search field occupies most of the filter bar');
  assert.equal(await page.locator('.vault-filter select').count(), 0);
  assert.equal(await page.locator('.bar .brand').innerText(), manifest.name);
  assert.equal(await page.getByRole('region', { name: locale.noFolder, exact: true }).locator('.section-count').innerText(), '2');
  assert.equal(await page.getByRole('region', { name: locale.suggestions, exact: true }).count(), 0);
  await page.locator('.vault-all').click();
  assert.equal(await page.getByRole('region', { name: locale.all, exact: true }).locator('.section-count').innerText(), '2');
  await page.locator('.vault-back').click();
  await page.locator('#search').fill('$1');
  assert.equal(await page.getByRole('region', { name: locale.results, exact: true }).locator('.section-count').innerText(), '2');
  await checkWidth(page);
  await checkSettings(page, locale);
  const codes = page.locator('.nav-codes');
  assert.equal(await codes.textContent(), locale.lang === 'zh-CN' ? '验证码' : 'Codes');
  await codes.click();
  await page.locator('.codes-empty').waitFor();
  await checkWidth(page);
  await page.locator('.nav-generator').click();
  const actions = page.locator('.generator-actions');
  await actions.waitFor();
  const sizes = await actions.locator('button').evaluateAll(buttons =>
    buttons.map(b => [b.offsetWidth, b.offsetHeight, b.scrollWidth <= b.clientWidth]));
  assert.deepEqual(sizes, [[86, 34, true], [86, 34, true]], `Generator buttons in ${locale.browser}`);
  await page.locator('.nav-vault').click();
  await page.locator('#search').waitFor();
}

export async function checkManualFill(context, worker, locale) {
  const origin = 'https://login.example.invalid';
  await context.route(origin + '/**', route => route.fulfill({ contentType: 'text/html', body:
    '<form><input autocomplete="username"><input type="password" autocomplete="current-password"><button>Sign in</button></form>' }));
  const site = await context.newPage();
  await site.goto(origin);
  const opened = context.waitForEvent('page');
  await worker.evaluate(() => chrome.tabs.create({ active: false, url: chrome.runtime.getURL(chrome.runtime.getManifest().action.default_popup) }));
  const sitePopup = await opened;
  await sitePopup.setViewportSize(popupSize);
  const suggestions = sitePopup.getByRole('region', { name: locale.suggestions, exact: true });
  assert.equal(await suggestions.locator('.section-count').innerText(), '0');
  assert.equal(await sitePopup.getByRole('region', { name: locale.noFolder, exact: true }).locator('.section-count').innerText(), '2');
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

export async function checkChineseAccountCards(page) {
  await page.evaluate(async () => {
    const key = btoa(String.fromCharCode(...new Uint8Array(64)));
    const account = { id: 'layout', server: 'https://vault.example.test', email: 'fixture@example.test', label: '测试', lastSync: Date.now() };
    const users = ['alice@example.test', 'ben.personal@example.test', 'charlie.with.a.very.long.account.name@example.test'];
    const rows = users.map((username, i) => ({ a: 'layout', id: String(i), rev: '1', name: i === 2 ? 'Google Cloud' : 'Google', username,
      uris: ['https://accounts.example.test/'], hasPassword: true, note: i === 1, hasTotp: i === 2, reprompt: true,
      passkeys: [{ credentialId: 'test', rpId: 'accounts.example.test', userName: username, discoverable: 'true' }] }));
    await chrome.storage.local.set({ accounts: [account] });
    await chrome.storage.session.set({ 'layout:key': key, 'layout:summary8': JSON.stringify(rows) });
  });
  await page.reload();
  await page.locator('#search').fill('google');
  await page.getByText('alice@example.test', { exact: true }).waitFor();
  const cards = page.locator('.login-card');
  assert.deepEqual(await cards.evaluateAll(nodes => nodes.map(card => card.querySelectorAll('.login-account').length)), [2, 1],
    'accounts with the same name and address share a card, and a different name gets its own card');
  for (const width of [480, 380, 320]) {
    await page.setViewportSize({ width, height: 480 });
    const rows = await cards.locator('.login-account').evaluateAll(nodes => nodes.map(row => {
      const bounds = node => node.getBoundingClientRect();
      const name = bounds(row.querySelector('.login-username'));
      const buttons = [...row.querySelectorAll('.actions button')].map(bounds);
      const meta = row.querySelector('.login-meta'), details = [...meta.children];
      const rects = details.map(bounds);
      const card = row.closest('.login-card');
      const bubble = bounds(card), style = getComputedStyle(card);
      return { centered: buttons.every(b => Math.abs(b.top + b.height / 2 - name.top - name.height / 2) < 1),
        metadataBelow: buttons.every(b => b.bottom <= bounds(meta).top),
        detailsStartAtUsername: Math.abs(rects[0].left - name.left) < 1,
        detailsAligned: rects.every(r => Math.abs(r.top + r.height / 2 - rects[0].top - rects[0].height / 2) < 1) &&
          details.every(el => getComputedStyle(el).fontSize === getComputedStyle(meta).fontSize),
        labels: details.map(el => el.textContent),
        bordered: parseFloat(style.borderInlineStartWidth) > 0 && parseFloat(style.borderRadius) > 0,
        width: bubble.width, left: bubble.left, right: bubble.right,
        allInside: buttons.every(b => b.left >= bubble.left && b.right <= bubble.right),
      };
    }));
    assert.deepEqual(rows.map(r => r.labels), [['通行密钥'], ['通行密钥', '备注'], ['TOTP', '通行密钥']]);
    for (const row of rows) {
      assert.ok(row.centered && row.metadataBelow, 'Chinese usernames align with their actions above the authentication details');
      assert.ok(row.detailsStartAtUsername, 'the first detail starts at the left edge of the username');
      assert.ok(row.detailsAligned, 'passkeys, codes and notes share a vertical center and text size');
      assert.ok(row.bordered && row.width >= width - 32 && row.left >= 0 && row.right <= width && row.allInside,
        'each rounded card fits the viewport and contains its account actions');
    }
  }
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
  await save.setViewportSize(popupSize);
  await save.goto(url);
  await save.locator('#search').waitFor();
  const bubbles = save.locator('.pending-login-bubble');
  const other = save.getByRole('button', { name: /Another sign-in.*other/ });
  await other.waitFor();
  assert.equal(await bubbles.count(), 2);
  assert.equal(await save.locator('#pending-login').count(), 0);
  await checkWidth(save);
  const saved = save.getByRole('region', { name: locale.noFolder, exact: true });
  const savedCard = saved.locator('.login-card').first();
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
  const filter = await save.locator('.vault-filter').boundingBox();
  for (const row of [other, savedCard, saved.locator('.vault-toggle')]) {
    const box = await row.boundingBox();
    assert.ok(Math.abs(box.x - filter.x) < 1 && Math.abs(box.width - filter.width) < 1,
      'pending, filter and saved rows share both edges across separate scroll areas');
  }
  await other.hover();
  assert.deepEqual(await appearance(other), savedStyle, 'hover keeps the saved-card appearance');
  await other.click();
  assert.equal(await save.locator('#save-password').inputValue(), 'second fixture');
  const [password, reveal] = await save.locator('.review-password :is(input, button)').evaluateAll(controls =>
    controls.map(control => { const { y, height } = control.getBoundingClientRect(); return [y, height]; }));
  assert.deepEqual(reveal, password, 'the reveal button shares the input borders');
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
