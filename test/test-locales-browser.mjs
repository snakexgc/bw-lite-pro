import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const extension = fileURLToPath(new URL('../', import.meta.url));
const english = { lang: 'en', login: 'Log in', save: 'Save', settings: 'Settings', manage: 'Manage vaults',
  addVault: 'Add vault', security: 'Account security', autofill: 'Autofill', vaultOptions: 'Vault options',
  neverLock: 'Never lock', autoFill: 'Automatically fill a single matching login on HTTPS pages',
  matchDetection: 'Default URI match detection', matchModes: ['Base domain', 'Hostname', 'Host', 'Host and path'],
  forgetDevice: 'Forget device', remove: 'Remove',
  server: 'Server', email: 'Email', password: 'Master password', authenticatorCode: 'Authenticator code',
  emailCode: 'Email code', switchMethod: 'Switch method', resendCode: 'Resend code',
  suggestions: 'Autofill suggestions', all: 'All items', results: 'Search results', fill: 'Fill', fillOnce: 'Fill once', cancel: 'Cancel',
  back: 'Back', discard: 'Discard',
  description: 'Minimal unofficial', command: 'Fill the top login for this site' };
const cases = [
  { browser: 'zh-CN', lang: 'zh-CN', login: '登录', save: '保存', settings: '设置', manage: '管理密码库',
    addVault: '添加密码库', security: '账号安全', autofill: '自动填充', vaultOptions: '密码库选项',
    neverLock: '永不锁定', autoFill: '在 HTTPS 页面上仅有一个匹配登录项时自动填充',
    matchDetection: '默认 URI 匹配检测', matchModes: ['基础域名', '主机名', '主机', '主机和路径'],
    forgetDevice: '忘记设备', remove: '移除',
    server: '服务器', email: '邮箱', password: '主密码', authenticatorCode: '身份验证器验证码',
    emailCode: '邮箱验证码', switchMethod: '切换方式', resendCode: '重发验证码',
    suggestions: '自动填充建议', all: '所有项目', results: '搜索结果', fill: '填充', fillOnce: '填充一次', cancel: '取消',
    back: '返回', discard: '丢弃',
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

async function checkSettings(page, locale) {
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
      email: 'account@example.test', label: 'Separate vault', rememberedTwoFactorToken: 'fixture-token' }, second] });
  });
  await page.reload();
  await settings.click();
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
  await forget.click();
  await forget.waitFor({ state: 'detached' });
  const separateAccount = await page.evaluate(async () => (await chrome.storage.local.get('accounts')).accounts.find(a => a.id === 'separate'));
  assert.equal(separateAccount.rememberedTwoFactorToken, null);
  const remove = separate.getByRole('button', { name: locale.remove, exact: true });
  await remove.click();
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

async function checkVerification(page, locale) {
  const server = 'https://vault.example.test';
  let logins = 0, emails = 0;
  await page.route(`${server}/api/config`, route => route.fulfill({ json: { featureStates: {} } }));
  await page.route(`${server}/identity/accounts/prelogin/password`, route => route.fulfill({ json: { kdf: 0, kdfIterations: 5000 } }));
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

async function checkFirstLoginAfterVerification(page, locale) {
  const server = 'https://first-login.example.test', email = 'first@example.test', password = 'fixture master password';
  await page.evaluate(async () => {
    await chrome.storage.local.set({ accounts: [] });
    await chrome.storage.session.clear();
  });
  await page.reload();
  const wrapped = await page.evaluate(async ({ email, password }) => {
    const bw = await import('./bw.js');
    const wrapping = await bw.stretch(await bw.makeMasterKey(password, email, { kdf: 0, kdfIterations: 5000 }));
    return bw.encrypt(new Uint8Array(64).fill(2), wrapping);
  }, { email, password });
  await page.route(`${server}/api/config`, route => route.fulfill({ json: { featureStates: {} } }));
  await page.route(`${server}/identity/accounts/prelogin/password`, route => route.fulfill({ json: { kdf: 0, kdfIterations: 5000 } }));
  await page.route(`${server}/identity/connect/token`, route => {
    const body = new URLSearchParams(route.request().postData());
    if (body.get('newDeviceOtp') !== '123456') return route.fulfill({ status: 400, json: { error_description: 'New device verification required' } });
    return route.fulfill({ json: { Key: wrapped, access_token: 'first-login-access', expires_in: 3600 } });
  });
  const finishSync = Promise.withResolvers();
  await page.route(`${server}/api/sync`, async route => {
    await finishSync.promise;
    await route.fulfill({ json: { profile: {}, ciphers: [] } });
  });
  const gate = await page.evaluateHandle(() => {
    const set = chrome.storage.session.set.bind(chrome.storage.session);
    const reached = Promise.withResolvers(), proceed = Promise.withResolvers();
    let showedUnlock = false;
    const observer = new MutationObserver(records => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node.nodeType === Node.ELEMENT_NODE && [...node.querySelectorAll('button')].some(button => button.textContent === 'Unlock'))
            showedUnlock = true;
        }
      }
    });
    observer.observe(document.getElementById('app'), { childList: true, subtree: true });
    chrome.storage.session.set = async values => {
      if (Object.keys(values).some(slot => slot.endsWith(':key'))) {
        const { accounts } = await chrome.storage.local.get('accounts');
        reached.resolve(accounts.length);
        await proceed.promise;
      }
      return set(values);
    };
    return { reached: reached.promise, proceed: proceed.resolve, sawUnlock: () => { observer.disconnect(); return showedUnlock; } };
  });
  const login = page.getByRole('button', { name: locale.login, exact: true });
  await page.getByLabel(locale.server, { exact: true }).fill(server);
  await page.getByLabel(locale.email, { exact: true }).fill(email);
  await page.getByLabel(locale.password, { exact: true }).fill(password);
  await login.click();
  await page.locator('#login-code').fill('123456');
  let publishedAccounts;
  try {
    const sync = page.waitForRequest(`${server}/api/sync`, { timeout: 10000 });
    await login.click();
    publishedAccounts = await gate.evaluate(g => g.reached);
    await gate.evaluate(g => g.proceed());
    await sync;
    await page.evaluate(async () => {
      await chrome.storage.session.set({ 'other-popup:key': 'old key' });
      const observed = new Promise(resolve => {
        const listener = (changes, area) => {
          if (area !== 'session' || changes['other-popup:key']?.newValue !== undefined || !changes['other-popup:key']) return;
          chrome.storage.onChanged.removeListener(listener);
          resolve();
        };
        chrome.storage.onChanged.addListener(listener);
      });
      await chrome.storage.session.remove('other-popup:key');
      await observed;
    });
    assert.equal(await page.getByRole('button', { name: 'Unlock', exact: true }).count(), 0,
      'the first sign-in must not show the serverless unlock form during sync');
    await page.getByRole('button', { name: 'Opening vault…', exact: true }).waitFor();
    assert.equal(await page.getByLabel(locale.server, { exact: true }).inputValue(), server);
    assert.equal(publishedAccounts, 0, 'a new account must not become visible before its session key');
  } finally { finishSync.resolve(); }
  await page.locator('#search').waitFor();
  assert.equal(await gate.evaluate(g => g.sawUnlock()), false, 'the unlock screen never renders during first sign-in');
}

async function checkReloginAfterVerification(page, locale) {
  const credentials = { server: 'https://relogin.example.test', email: 'existing@example.test', password: 'fixture master password' };
  const wrapped = await page.evaluate(async ({ server, email, password }) => {
    const bw = await import('./bw.js');
    const kdf = { kdf: 0, kdfIterations: 5000 };
    const wrapping = await bw.stretch(await bw.makeMasterKey(password, email, kdf));
    const oldKey = new Uint8Array(64), newKey = new Uint8Array(64).fill(1);
    await chrome.storage.local.set({ accounts: [{ id: 'existing', server, email, label: 'Existing vault', kdf,
      protectedKey: await bw.encrypt(oldKey, wrapping), lastSync: Date.now() }] });
    await chrome.storage.session.set({ 'existing:key': bw.b64(oldKey), 'existing:summary8': '[]' });
    return bw.encrypt(newKey, wrapping);
  }, credentials);
  const { server, email, password } = credentials;
  await page.route(`${server}/api/config`, route => route.fulfill({ json: { featureStates: {} } }));
  await page.route(`${server}/identity/accounts/prelogin/password`, route => route.fulfill({ json: { kdf: 0, kdfIterations: 5000 } }));
  await page.route(`${server}/identity/connect/token`, route => {
    const body = new URLSearchParams(route.request().postData());
    const tokens = { access_token: 'fixture-access', refresh_token: 'fixture-refresh', expires_in: 3600 };
    if (body.get('grant_type') === 'refresh_token') return route.fulfill({ json: tokens });
    if (body.get('twoFactorToken') !== '123456') return route.fulfill({ status: 400, json: { TwoFactorProviders2: { '0': null } } });
    return route.fulfill({ json: { Key: wrapped, ...tokens } });
  });
  const finishSync = Promise.withResolvers();
  let syncRequests = 0;
  await page.route(`${server}/api/sync`, async route => {
    if (++syncRequests > 1) return route.fulfill({ json: { profile: {}, ciphers: [] } });
    await finishSync.promise;
    await route.fulfill({ status: 503, json: { message: 'Fixture sync failed' } });
  });
  const other = await page.context().newPage();
  await other.goto(page.url());
  await other.locator('#search').waitFor();
  await page.reload();
  await page.locator('.nav-settings').click();
  await page.getByRole('button', { name: locale.vaultOptions, exact: true }).click();
  await page.getByRole('button', { name: locale.manage, exact: true }).click();
  await page.getByRole('button', { name: locale.addVault, exact: true }).click();
  const serverField = page.getByLabel(locale.server, { exact: true });
  const logIn = page.getByRole('button', { name: locale.login, exact: true });
  await page.getByLabel(locale.email, { exact: true }).fill(email);
  await page.getByLabel(locale.password, { exact: true }).fill(password);
  await logIn.click();
  await page.getByLabel(locale.authenticatorCode, { exact: true }).fill('123456');
  try {
    await Promise.all([page.waitForRequest(`${server}/api/sync`, { timeout: 5000 }), logIn.click()]);
    await other.getByRole('button', { name: 'Unlock', exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Unlock', exact: true }).count(), 0,
      'replacing the session key during two-step sign-in must not show the unlock form');
    assert.equal(await serverField.inputValue(), server);
  } finally { finishSync.resolve(); }
  await page.locator('#search').waitFor();
  await page.locator('#status').filter({ hasText: '503' }).waitFor();
  assert.equal(await logIn.count(), 0, 'a successful login opens the vault when sync fails');
  await page.locator('#sync').click();
  await page.getByRole('button', { name: 'sync', exact: true }).and(page.locator(':enabled')).waitFor();
  assert.equal(await page.locator('#status').textContent(), '', 'manual sync recovers without another login');
  assert.equal(syncRequests, 2);
  await other.close();
}

async function checkLogout(page, locale) {
  const ids = ['logout-one', 'logout-two'];
  await page.evaluate(async ids => {
    const key = btoa(String.fromCharCode(...new Uint8Array(64)));
    await chrome.storage.session.clear();
    await chrome.storage.local.set({ accounts: ids.map(id => ({ id, server: 'https://logout.example.test',
      email: `${id}@example.test`, label: id, lastSync: Date.now(), tokens: { access: 'fixture' }, persistKey: key,
      rememberedTwoFactorToken: 'fixture-trust' })),
    'logout-one:c:stale': 'orphan fixture', 'logout-one:generatorHistory': 'fixture', 'logout-two:c:kept': 'fixture',
    used: { 'logout-one:item': 1, 'logout-two:item': 2 } });
    await chrome.storage.session.set(Object.fromEntries(ids.flatMap(id => [[`${id}:key`, key], [`${id}:summary8`, '[]'],
      [`${id}:sendConfig`, { fixture: true }]])));
  }, ids);
  const other = await page.context().newPage();
  try {
    await other.goto(page.url());
    await other.locator('#search').waitFor();
    await page.reload();
    await page.locator('.nav-settings').click();
    await page.locator('#account-security').click();
    await page.locator('#logout-settings').click();
    await checkWidth(page);
    const target = page.locator('#logout-account');
    assert.equal(await target.inputValue(), '', 'merged vaults require an explicit logout target');
    await target.selectOption(ids[0]);
    await page.getByRole('button', { name: locale.back, exact: true }).click();
    assert.equal(await page.evaluate(async () => (await chrome.storage.local.get('accounts')).accounts.length), 2);
    await page.locator('#logout-settings').click();
    await target.selectOption(ids[0]);
    await page.locator('.logout-form .primary').click();
    await page.locator('#search').waitFor();
    assert.deepEqual(await page.evaluate(async id => {
      const local = await chrome.storage.local.get(null), session = await chrome.storage.session.get(null);
      return { ids: local.accounts.map(a => a.id), oldSlots: [...Object.keys(local), ...Object.keys(session), ...Object.keys(local.used)]
        .filter(slot => slot.startsWith(`${id}:`)), keptCipher: local['logout-two:c:kept'], keptKey: !!session['logout-two:key'] };
    }, ids[0]), { ids: [ids[1]], oldSlots: [], keptCipher: 'fixture', keptKey: true });

    await other.getByRole('button', { name: 'lock', exact: true }).click();
    const logout = page.getByRole('button', { name: 'Log out', exact: true });
    await logout.click();
    await page.getByText('logout-two@example.test · https://logout.example.test', { exact: true }).waitFor();
    await page.locator('.logout-form .primary').click();
    await page.getByLabel(locale.server, { exact: true }).waitFor();
    await other.getByLabel(locale.server, { exact: true }).waitFor();
    assert.deepEqual(await page.evaluate(async () => (await chrome.storage.local.get('accounts')).accounts), []);
  } finally { await other.close(); }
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
    if (locale.browser === 'en-US') {
      await checkFirstLoginAfterVerification(page, locale);
      await checkReloginAfterVerification(page, locale);
      await checkLogout(page, locale);
    }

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
    assert.equal(await page.locator('.bar .brand').innerText(), manifest.name);
    assert.equal(await page.getByRole('region', { name: locale.all, exact: true }).locator('.section-count').innerText(), '2');
    assert.equal(await page.getByRole('region', { name: locale.suggestions, exact: true }).count(), 0);
    await page.locator('#search').fill('$1');
    assert.equal(await page.getByRole('region', { name: locale.results, exact: true }).locator('.section-count').innerText(), '2');
    await checkWidth(page);
    await checkSettings(page, locale);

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
  } finally {
    await context.close();
  }
}
console.log('Chromium Chinese, English and fallback locale checks ok');
