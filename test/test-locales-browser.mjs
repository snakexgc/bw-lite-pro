import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const extension = fileURLToPath(new URL('../', import.meta.url));
const english = { lang: 'en', login: 'Log in', save: 'Save', vaults: 'Vaults (2)',
  server: 'Server', email: 'Email', password: 'Master password', authenticatorCode: 'Authenticator code',
  emailCode: 'Email code', switchMethod: 'Switch method', resendCode: 'Resend code',
  suggestions: 'Autofill suggestions', all: 'All items', results: 'Search results', fill: 'Fill', fillOnce: 'Fill once', cancel: 'Cancel',
  description: 'Minimal unofficial', command: 'Fill the top login for this site' };
const cases = [
  { browser: 'zh-CN', lang: 'zh-CN', login: '登录', save: '保存', vaults: '密码库 (2)',
    server: '服务器', email: '邮箱', password: '主密码', authenticatorCode: '身份验证器验证码',
    emailCode: '邮箱验证码', switchMethod: '切换方式', resendCode: '重发验证码',
    suggestions: '自动填充建议', all: '所有项目', results: '搜索结果', fill: '填充', fillOnce: '填充一次', cancel: '取消',
    description: '轻量级非官方', command: '填充此网站的首选登录项' },
  { browser: 'en-US', ...english },
  { browser: 'fr', ...english },
];

async function checkWidth(page) {
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    content: document.documentElement.scrollWidth,
    overflowingButtons: [...document.querySelectorAll('button')].filter(button => {
      const rect = button.getBoundingClientRect();
      return rect.left < 0 || rect.right > document.documentElement.clientWidth;
    }).map(button => button.textContent),
  }));
  assert.deepEqual(dimensions, { viewport: 380, content: 380, overflowingButtons: [] });
}

async function checkVerification(page, locale) {
  const server = 'https://vault.example.test';
  let logins = 0, emails = 0;
  await page.route(`${server}/identity/accounts/prelogin`, route => route.fulfill({ json: { kdf: 0, kdfIterations: 1 } }));
  await page.route(`${server}/identity/connect/token`, route => {
    logins++;
    return route.fulfill({ status: 400, json: { TwoFactorProviders2: { '0': null, '1': {}, '7': {} } } });
  });
  await page.route(`${server}/api/two-factor/send-email-login`, route => {
    emails++;
    return route.fulfill({ status: 204 });
  });
  const insecure = 'http://vault.example.test';
  let insecureRequests = 0;
  await page.route(insecure + '/**', route => { insecureRequests++; return route.abort(); });
  await page.getByLabel(locale.server, { exact: true }).fill(insecure);
  await page.getByLabel(locale.email, { exact: true }).fill('test@example.test');
  await page.getByLabel(locale.password, { exact: true }).fill('test password');
  await page.getByRole('button', { name: locale.login, exact: true }).click();
  await page.getByRole('alert').filter({ hasText: 'HTTPS' }).waitFor();
  assert.equal(insecureRequests, 0, 'the popup rejects remote HTTP before contacting the vault');
  await page.getByLabel(locale.server, { exact: true }).fill(server);
  await page.getByRole('button', { name: locale.login, exact: true }).click();
  const switchMethod = page.getByRole('button', { name: locale.switchMethod, exact: true });
  const resend = page.getByRole('button', { name: locale.resendCode, exact: true });
  const authenticator = page.getByLabel(locale.authenticatorCode, { exact: true });
  const emailCode = page.getByLabel(locale.emailCode, { exact: true });
  const checkButtonPosition = async () => {
    const label = await page.locator('label[for="login-code"]').boundingBox();
    const button = await switchMethod.boundingBox();
    assert.ok(button.x >= label.x + label.width && button.x - label.x - label.width <= 12);
    return button.x;
  };
  await authenticator.fill('012345');
  const rememberDevice = page.locator('#remember-two-factor');
  assert.equal(await rememberDevice.isChecked(), false);
  await rememberDevice.check();
  const authenticatorPosition = await checkButtonPosition();
  assert.equal(emails, 0);
  await switchMethod.click();
  await resend.waitFor();
  assert.equal(await emailCode.inputValue(), '', 'switching methods clears the previous code');
  assert.ok(await checkButtonPosition() < authenticatorPosition, 'the button follows the width of the current label');
  await checkWidth(page);
  assert.equal(emails, 1);
  await switchMethod.click();
  await authenticator.waitFor();
  await switchMethod.click();
  await resend.waitFor();
  assert.equal(emails, 1, 'the sent code remains valid when switching back');
  assert.equal(logins, 1, 'the switch never submits the form');
  await page.getByLabel(locale.email, { exact: true }).fill('different@example.test');
  await switchMethod.waitFor({ state: 'hidden' });
  await emailCode.waitFor({ state: 'hidden' });
  assert.equal(await rememberDevice.isChecked(), false, 'changing accounts clears the trust choice');
  assert.equal(await emailCode.inputValue(), '', 'changing credentials clears the previous challenge');
}

for (const locale of cases) {
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true, locale: locale.browser, viewport: { width: 380, height: 580 },
    env: { ...process.env, LANGUAGE: locale.browser.replace('-', '_') }, // Chromium's UI locale on Linux
    args: [`--lang=${locale.browser}`, `--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const page = await context.newPage();
    const url = new URL('popup.html', worker.url()).href;
    await page.goto(url);
    await page.getByRole('button', { name: locale.login, exact: true }).waitFor();
    assert.equal(await page.evaluate(() => chrome.i18n.getUILanguage()), locale.browser);
    assert.equal(await page.locator('html').getAttribute('lang'), locale.lang);
    const manifest = await page.evaluate(() => chrome.runtime.getManifest());
    assert.equal(manifest.name, 'bw lite+');
    assert.equal(await page.title(), manifest.name);
    assert.equal(await page.locator('h1 .brand').innerText(), manifest.name);
    assert.ok(manifest.description.startsWith(locale.description));
    assert.equal(manifest.commands.autofill.description, locale.command);
    await checkVerification(page, locale);

    await page.evaluate(async () => {
      const accounts = ['one', 'two'].map(id => ({
        id, server: 'https://example.invalid', email: `${id}@example.invalid`,
        label: `Example long vault label ${id}`, lastSync: Date.now(),
      }));
      const key = btoa(String.fromCharCode(...new Uint8Array(64)));
      const session = {};
      for (const account of accounts) {
        session[`${account.id}:key`] = key;
        session[`${account.id}:summary6`] = JSON.stringify([{
          a: account.id, id: 'example', name: 'Account $1', username: `example-${account.id}`, hasPassword: true,
          uris: [`https://${account.id}.example.test/login`],
        }]);
      }
      const tab = await chrome.tabs.getCurrent();
      session['save:layout'] = { kind: 'add', username: 'example', password: 'fixture', origin: 'https://example.invalid',
        tabId: tab.id, expires: Date.now() + 60_000 };
      await chrome.storage.local.set({ accounts });
      await chrome.storage.session.set(session);
    });
    await page.reload();
    await page.getByRole('button', { name: locale.vaults, exact: true }).waitFor();
    assert.equal(await page.locator('.bar .brand').innerText(), manifest.name);
    assert.equal(await page.getByRole('region', { name: locale.all, exact: true }).locator('.section-count').innerText(), '2');
    assert.equal(await page.getByRole('region', { name: locale.suggestions, exact: true }).count(), 0);
    await page.locator('#search').fill('$1');
    assert.equal(await page.getByRole('region', { name: locale.results, exact: true }).locator('.section-count').innerText(), '2');
    await checkWidth(page);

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

    const save = await context.newPage();
    await save.goto(`${url}#save=layout`);
    await save.getByRole('button', { name: locale.save, exact: true }).waitFor();
    assert.equal(await save.locator('.bar .brand').innerText(), manifest.name);
    assert.equal(await save.locator('select option').count(), 2);
    await checkWidth(save);
  } finally {
    await context.close();
  }
}
console.log('Chromium Chinese, English and fallback locale checks ok');
