// Run with node test/test-forms-browser.mjs after installing Playwright and Chromium.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

async function fixture(t, html, path = '/', automatic = false) {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.route('https://forms.example.test/**', route => route.fulfill({
    contentType: 'text/html; charset=utf-8', body: '<!doctype html><meta charset="utf-8">' + html,
  }));
  await page.goto('https://forms.example.test' + path);
  await page.evaluate(() => {
    window.captured = [];
    window.autoRequests = 0;
    window.chrome = { i18n: { getMessage: key => key }, runtime: {
      onMessage: { addListener() {} },
      async sendMessage(m) {
        if (m.bwliteSubmit) captured.push(m.bwliteSubmit);
        if (m.bwliteAuto) {
          autoRequests++;
          window.lastAutoRequest = m.bwliteAuto;
          return { username: 'Alice@example.test', password: 'saved-password' };
        }
        return null;
      },
    } };
    document.addEventListener('submit', e => e.preventDefault());
  });
  const scripts = ['kee-forms.js', 'kee-capture.js', 'inpage.js'];
  if (automatic) scripts.push('kee-auto.js');
  for (const name of scripts) await page.addScriptTag({ path: fileURLToPath(new URL(`../${name}`, import.meta.url)) });
  return page;
}

test('the worker gets password-only scope only for a form with no displayed identity', async t => {
  const page = await fixture(t, '<form>' + current + '</form>', '/login', true);
  await page.waitForFunction(() => autoRequests > 0);
  assert.equal(await page.evaluate(() => lastAutoRequest.passwordOnly), true);
  await page.locator('form').evaluate(form => form.insertAdjacentHTML('afterbegin',
    '<input readonly autocomplete=username value="Alice@example.test">'));
  await page.waitForFunction(() => autoRequests > 1);
  assert.equal(await page.evaluate(() => lastAutoRequest.passwordOnly), false);
});

test('a changed fixed account is rechecked after an account chooser updates it', async t => {
  const page = await fixture(t, '<form><input readonly autocomplete=username value="different">' + current + '</form>', '/', true);
  await page.waitForFunction(() => autoRequests > 0);
  assert.equal(await page.locator('#password').inputValue(), '');
  await page.locator('[readonly]').evaluate(el => el.setAttribute('value', 'Alice@example.test'));
  await page.waitForFunction(() => document.querySelector('#password').value === 'saved-password', null, { timeout: 2000 });
});

test('automatic fill preserves the case of site account identifiers', async t => {
  const page = await fixture(t, '<form><input disabled name=user value="alice@example.test">' + current + '</form>');
  assert.equal(await autoFill(page), false);
});

test('a disabled identity is captured alongside its submitted password', async t => {
  const page = await fixture(t, '<form><input disabled name=user value=alice>' + current + '<button>Sign in</button></form>');
  await page.locator('#password').fill('typed-password');
  await page.getByRole('button').click();
  assert.deepEqual(await page.evaluate(() => captured), [{ username: 'alice', password: 'typed-password' }]);
});

const current = '<input id="password" type="password" autocomplete="current-password">';
const username = '<input name="user" autocomplete="username" value="alice">';
const autoFill = page => page.evaluate(() => bwliteFill('Alice@example.test', 'saved-password', null,
  document.querySelector('input[type=password]'), { automatic: true }));

test('manual form selection and the field writer require a same-origin submission destination', async t => {
  const page = await fixture(t, '<form action="/register"><input autocomplete="username">' +
    '<input type="password" autocomplete="new-password"><button>Register</button></form>', '/register');
  const probe = () => page.evaluate(() => Boolean(bwliteProbeFill(true, true, false, false)));
  assert.equal(await probe(), true);
  await page.locator('button').evaluate(button => button.formAction = 'https://account-provider.example.test/register');
  assert.equal(await probe(), false);
  assert.equal(await page.evaluate(() => bwliteFill('alice', 'fixture', null, document.querySelector('[type=password]'))), false);
  assert.equal(await page.locator('[type=password]').inputValue(), '');
  await page.locator('button').evaluate(button => button.removeAttribute('formaction'));
  await page.locator('form').evaluate(form => form.action = 'http://forms.example.test/register');
  assert.equal(await probe(), false);
});

test('revealed login password supports an empty field, switching accounts and hiding it again', async t => {
  const page = await fixture(t, '<form><input type="text" name="username"><div class="tea-input-password">' +
    '<input type="password" name="password" placeholder="Password"><span class="tea-input-password__op"><button type="button">◉</button></span>' +
    '</div><button>登录</button></form>', '/login');
  const eye = page.locator('.tea-input-password__op button');
  await eye.evaluate(button => button.addEventListener('click', () => {
    const field = document.querySelector('[name=password]');
    field.type = field.type === 'password' ? 'text' : 'password';
  }));
  const chooseFromPopup = account => page.evaluate(account => {
    const probe = bwliteProbeFill(true, true, false, false);
    if (probe) bwliteFillPrepared(probe.token, account, account + '-secret', null, []);
  }, account);
  const checkAccount = async (account, expectedType) => {
    assert.equal(await page.locator('[name=username]').inputValue(), account);
    assert.equal(await page.locator('[name=password]').inputValue(), account + '-secret');
    assert.equal(await page.locator('[name=password]').getAttribute('type'), expectedType);
  };
  await eye.click(); // The user can reveal the field before the first fill scan.
  await chooseFromPopup('alice');
  await checkAccount('alice', 'text');
  await page.evaluate(() => {
    const send = chrome.runtime.sendMessage;
    chrome.runtime.sendMessage = async msg => {
      if (msg.bwliteMenu) return ['alice', 'bob'].map(k => ({ k, username: k, name: 'Test account' }));
      if (msg.bwliteFillKey) return { username: msg.bwliteFillKey, password: msg.bwliteFillKey + '-secret' };
      return send(msg);
    };
  });
  await page.locator('[name=password]').click();
  const menu = page.locator('bwlite-menu');
  await menu.waitFor();
  const box = await menu.boundingBox();
  await menu.click({ position: { x: 12, y: box.height * 0.75 } }); // Second account in the closed-shadow menu.
  await checkAccount('bob', 'text');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  assert.deepEqual(await page.evaluate(() => captured), [{ username: 'bob', password: 'bob-secret' }]);
  await eye.click();
  await chooseFromPopup('alice');
  await checkAccount('alice', 'password');
});

test('a login without a form can replace a password already revealed before inspection', async t => {
  const page = await fixture(t, '<div role="form"><input name="username" value="alice">' +
    '<input name="password" type="text" placeholder="Password" value="previous-secret"><button type="button">Sign in</button></div>', '/login');
  await page.evaluate(() => bwliteFill('bob', 'bob-secret', null, document.querySelector('[name=username]')));
  assert.deepEqual(await page.locator('input').evaluateAll(els => els.map(el => el.value)), ['bob', 'bob-secret']);
  assert.equal(await page.locator('[name=password]').getAttribute('type'), 'text');
});

test('manual selection recognizes an unlabeled password observed before it was revealed', async t => {
  const page = await fixture(t, '<form><input autocomplete="username"><input type="password"><button>Sign in</button></form>', '/login');
  const password = page.locator('input').nth(1);
  await password.evaluate(field => {
    bwliteForms.analyze(field);
    field.type = 'text';
    bwliteFill('alice', 'saved-password', null, field);
  });
  assert.equal(await password.inputValue(), 'saved-password');
  assert.equal(await password.getAttribute('type'), 'text');
});

test('an initially revealed password stays empty during unattended fill', async t => {
  const page = await fixture(t, '<form><input name="username"><input name="password" type="text" placeholder="Password"><button>Sign in</button></form>', '/login', true);
  await page.waitForTimeout(200); // Allow the normal automatic scan to run.
  const password = page.locator('[name=password]');
  assert.equal(await password.inputValue(), '');
  await password.evaluate(field => bwliteFill('Alice@example.test', 'saved-password', null, field, { automatic: true }));
  assert.equal(await password.inputValue(), '');
});

test('password words in text controls do not turn username, OTP or custom fields into passwords', async t => {
  const page = await fixture(t, '<form><input id="password-user" autocomplete="username">' +
    '<input id="account-secret" type="password" autocomplete="current-password">' +
    '<input id="password-hint" placeholder="Password hint" value="my hint">' +
    '<input id="password-code" autocomplete="one-time-code" value="654321">' +
    '<input id="password-reminder" placeholder="Password reminder"><button>Sign in</button></form>', '/login');
  await page.evaluate(() => bwliteFill('alice', 'saved-password', null, document.querySelector('#password-user'),
    { fields: [{ type: 0, name: 'password-reminder', value: 'custom text' }] }));
  const values = await page.locator('input').evaluateAll(els => els.map(el => el.value));
  assert.deepEqual(values, ['alice', 'saved-password', 'my hint', '654321', 'custom text']);
});

test('a plaintext password strength checker neither fills nor captures a login alongside a sign-in form', async t => {
  const page = await fixture(t, '<form id="password-strength-checker"><label>Password<input name="password" type="text" value="test sample"></label>' +
    '<button>Check strength</button></form>', '/tools/check-password');
  assert.equal(await page.evaluate(() => bwliteProbeFill(true, true, false, false)), null);
  await page.locator('body').evaluate(body => body.insertAdjacentHTML('beforeend', '<form id="site-login"><input name="username">' +
    '<label>Password<input name="password" type="text"></label><button>Sign in</button></form>'));
  const sample = page.locator('#password-strength-checker input');
  await sample.evaluate(el => bwliteFill('alice', 'saved-password', null, el));
  assert.equal(await sample.inputValue(), 'test sample');
  await page.getByRole('button', { name: 'Check strength' }).click();
  assert.deepEqual(await page.evaluate(() => captured), []);
  await page.locator('#site-login [name=username]').evaluate(el => bwliteFill('alice', 'saved-password', null, el));
  assert.deepEqual(await page.locator('#site-login input').evaluateAll(els => els.map(el => el.value)), ['alice', 'saved-password']);
  assert.equal(await sample.inputValue(), 'test sample');
});

// A registration page can group its controls with divs and a JavaScript button.
const signup = '<h2>创建您的账户</h2><div class="login-form">' +
  '<div class="form-group"><label for="email">邮箱地址</label><input type="email" id="email" placeholder="请输入正确邮箱地址"></div>' +
  '<div class="form-group"><label for="password">密码</label><div class="password-wrap"><input type="password" id="password" placeholder="请输入密码">' +
  '<button class="toggle-pwd" type="button"></button></div></div>' +
  '<div class="form-group"><label for="invite_code">邀请码</label><input type="text" id="invite_code" placeholder="邀请码（选填）"></div>' +
  '<button class="login-btn">注册</button><div><input type="checkbox" id="agree" checked><label for="agree">我同意服务协议</label></div>' +
  '<p>已有账号？ <a href="/sign-in/">登录</a></p></div>';

test('registration with an invitation fills only the chosen email and password and still captures a signup', async t => {
  const page = await fixture(t, signup, '/sign-up/', true);
  assert.equal(await page.evaluate(() => bwliteForms.analyze().kind), 'register');
  assert.equal(await autoFill(page), false);
  await page.locator('#invite_code').fill('existing invitation');
  await page.locator('#agree').uncheck();
  await page.locator('.login-btn').evaluate(button => button.insertAdjacentHTML('beforebegin',
    '<input autocomplete="one-time-code" value="876543">'));
  assert.equal(await page.evaluate(() => bwliteFill('Alice@example.test', 'saved-password', '123456', document.querySelector('#password'))), true);
  assert.equal(await page.locator('#email').inputValue(), 'Alice@example.test');
  assert.equal(await page.locator('#password').inputValue(), 'saved-password');
  assert.equal(await page.locator('#invite_code').inputValue(), 'existing invitation');
  assert.equal(await page.locator('[autocomplete="one-time-code"]').inputValue(), '876543');
  assert.equal(await page.locator('#agree').isChecked(), false);
  await page.getByRole('button', { name: '注册' }).click();
  assert.deepEqual(await page.evaluate(() => captured), [{ username: 'Alice@example.test', password: 'saved-password', registration: true }]);
});

test('explicit signup fills a labeled new password and its confirmation together', async t => {
  const page = await fixture(t, '<form><input type="email" autocomplete="username">' +
    '<label>New password<input type="password" autocomplete="new-password"></label>' +
    '<label>Confirm password<input type="password" autocomplete="new-password"></label><button>Create account</button></form>', '/sign-up/');
  assert.equal(await page.evaluate(() => bwliteFill('Alice@example.test', 'saved-password', null, document.querySelector('[type=email]'))), true);
  assert.deepEqual(await page.locator('[type=password]').evaluateAll(els => els.map(el => el.value)), ['saved-password', 'saved-password']);
  await page.getByRole('button').click();
  assert.deepEqual(await page.evaluate(() => captured), [{ username: 'Alice@example.test', password: 'saved-password', registration: true }]);
});

test('signup does not treat two unidentified secrets as password and confirmation', async t => {
  const page = await fixture(t, '<form><input type="email"><input type="password" value="first">' +
    '<input type="password" value="second"><button>Create account</button></form>', '/sign-up/');
  await page.evaluate(() => bwliteFill('Alice@example.test', 'saved-password', null, document.querySelector('[type=email]')));
  assert.deepEqual(await page.locator('[type=password]').evaluateAll(els => els.map(el => el.value)), ['first', 'second']);
});

for (const [label, hint] of [['New password', ' autocomplete="new-password"'], ['Account password', '']]) {
  test(`signup fills the ${label} field while preserving a separate trading password`, async t => {
    const page = await fixture(t, `<form><input type="email"><label>${label}<input id="account" type="password"${hint}></label>` +
      '<label>Trading password<input type="password" value="trading-only"></label><button>Create account</button></form>', '/sign-up/');
    await page.evaluate(() => bwliteFill('Alice@example.test', 'saved-password', null, document.querySelector('[type=email]')));
    assert.deepEqual(await page.locator('[type=password]').evaluateAll(els => els.map(el => el.value)), ['saved-password', 'trading-only']);
  });
}

test('a masked invitation code alone never receives the account password', async t => {
  const page = await fixture(t, '<form><label>Invitation code<input id="invite_code" type="password" value="invitation"></label>' +
    '<button>Create account</button></form>', '/sign-up/');
  await page.evaluate(() => bwliteFill('Alice@example.test', 'saved-password', null, document.querySelector('#invite_code')));
  assert.equal(await page.locator('#invite_code').inputValue(), 'invitation');
});

test('a new-password hint alone does not authorize filling an unclassified form', async t => {
  const page = await fixture(t, '<form><input type="email"><input type="password" autocomplete="new-password"><button>Continue</button></form>', '/account');
  await page.evaluate(() => bwliteFill('Alice@example.test', 'saved-password', null, document.querySelector('input[type="password"]')));
  assert.equal(await page.locator('[type=password]').inputValue(), '');
});

test('explicit fill keeps replacement passwords untouched even when the URL suggests signup', async t => {
  for (const old of [true, false]) {
    const name = old ? 'Change password' : 'Reset password';
    const page = await fixture(t, '<form>' + (old ? current : '') +
      '<input type="password" autocomplete="new-password" value="new-choice"><input type="password" autocomplete="new-password" value="new-choice">' +
      `<button>${name}</button></form>`, old ? '/sign-up/' : '/reset-password');
    await page.evaluate(() => bwliteFill('Alice@example.test', 'saved-password', null, document.querySelector('input')));
    if (old) assert.equal(await page.locator('#password').inputValue(), 'saved-password');
    assert.deepEqual(await page.locator('[autocomplete="new-password"]').evaluateAll(els => els.map(el => el.value)), ['new-choice', 'new-choice']);
  }
});

test('page-load URI settings drive the form filler, while a no-form signup requires an explicit selection', async t => {
  const extension = fileURLToPath(new URL('../', import.meta.url));
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true, locale: 'en-US', env: { ...process.env, LANGUAGE: 'en_US' },
    args: ['--lang=en-US', `--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  t.after(() => context.close());
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const origin = 'https://registration.example.test';
  const savedUri = origin + '/sign-in/?source=vault';
  const setup = await context.newPage();
  await setup.goto(new URL('popup.html', worker.url()).href);
  // Let the first-run popup finish initializing storage before installing the fixture.
  await setup.getByRole('button', { name: 'Log in', exact: true }).waitFor();
  await setup.evaluate(async uri => {
    const bw = await import('./bw.js');
    const key = crypto.getRandomValues(new Uint8Array(64));
    const item = { id: 'one', a: 'test', name: 'Example account', username: 'Alice@example.test', password: 'saved-password',
      totp: 'JBSWY3DPEHPK3PXP', uris: [uri] };
    await chrome.storage.local.set({ accounts: [{ id: 'test', email: 'fixture@example.test', label: 'Fixture',
      server: 'https://vault.example.test', lastSync: Date.now() }], autoFill: true,
      'test:c:one': { id: item.id, type: 1, name: await bw.encrypt(item.name, key),
        login: { username: await bw.encrypt(item.username, key), password: await bw.encrypt(item.password, key),
          totp: await bw.encrypt(item.totp, key), uris: [{ uri: await bw.encrypt(uri, key) }] } } });
    await chrome.storage.session.set({ 'test:key': bw.b64(key), 'test:summary8': JSON.stringify([bw.toVaultSummary(item)]) });
  }, savedUri);
  await setup.close();
  await context.route(url => url.protocol === 'https:' && ['registration.example.test', 'accounts.example.test'].includes(url.hostname),
    route => route.fulfill({ contentType: 'text/html; charset=utf-8',
    body: route.request().url().endsWith('/sign-up/') ? signup : '<form><input autocomplete="username">' + current + '<button>Sign in</button></form>' }));
  const site = await context.newPage();
  await site.goto(origin + '/sign-in/');
  await site.waitForFunction(() => document.querySelector('#password').value === 'saved-password');
  for (const action of ['popup', 'menu']) {
    await site.goto(origin + '/sign-up/');
    await site.waitForTimeout(200); // The same vault and origin automatically filled /sign-in/.
    assert.equal(await site.locator('#email').inputValue(), '');
    assert.equal(await site.locator('#password').inputValue(), '');
    await site.locator('#invite_code').fill('invitation');
    // Record writes in the isolated world so the test never touches the host clipboard.
    await worker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => {
        navigator.clipboard.writeText = async () => { document.documentElement.dataset.clipboardWritten = 'yes'; };
      } });
    });
    if (action === 'popup') {
      const opened = context.waitForEvent('page');
      await worker.evaluate(() => chrome.tabs.create({ active: false, url: chrome.runtime.getURL('popup.html') }));
      const popup = await opened;
      const suggestions = popup.getByRole('region', { name: 'Autofill suggestions', exact: true });
      await suggestions.waitFor();
      await popup.evaluate(() => { navigator.clipboard.writeText = async () => chrome.storage.session.set({ popupClipboardWritten: true }); });
      await Promise.all([popup.waitForEvent('close'), suggestions.getByRole('button', { name: 'Fill', exact: true }).click()]);
    } else {
      await site.locator('#agree').uncheck();
      await site.locator('#password').click();
      // A real pointer event selects the sole login in the extension's closed shadow root.
      await site.locator('bwlite-menu').click({ position: { x: 12, y: 10 } });
    }
    await site.waitForFunction(() => document.querySelector('#password').value === 'saved-password');
    assert.equal(await site.locator('#email').inputValue(), 'Alice@example.test');
    assert.equal(await site.locator('#invite_code').inputValue(), 'invitation');
    assert.equal(await site.locator('#agree').isChecked(), action === 'popup');
    assert.equal(await site.locator('html').getAttribute('data-clipboard-written'), null, 'registration does not copy a TOTP from the page');
    assert.equal(await worker.evaluate(async () => (await chrome.storage.session.get('popupClipboardWritten')).popupClipboardWritten),
      undefined, 'registration does not copy a TOTP from the popup');
  }
  const settings = await context.newPage();
  await settings.goto(new URL('popup.html', worker.url()).href);
  await settings.getByRole('button', { name: 'Settings', exact: true }).click();
  await settings.locator('#autofill-settings').click();
  const match = settings.getByRole('combobox', { name: 'Default URI match detection', exact: true });
  for (const [mode, target] of [['domain', 'https://accounts.example.test/sign-in/'],
    ['hostname', 'https://registration.example.test:8443/sign-in/'], ['hostPath', origin + '/sign-in/?return=%2F#form']]) {
    await match.selectOption(mode);
    await match.and(settings.locator(':enabled')).waitFor();
    await site.bringToFront();
    await site.goto(target);
    await site.waitForFunction(() => document.querySelector('#password').value === 'saved-password');
    assert.equal(await site.locator('[autocomplete="username"]').inputValue(), 'Alice@example.test');
  }

  await settings.evaluate(async savedUri => {
    const bw = await import('./bw.js');
    const stored = await chrome.storage.session.get(['test:key', 'test:summary8']);
    const key = bw.unb64(stored['test:key']);
    const recent = { id: 'recent', a: 'test', name: 'Recent account', username: 'recent@example.test',
      password: 'recent-password', uris: [savedUri] };
    await chrome.storage.local.set({ autoFill: false, used: { 'test:recent': Date.now() },
      'test:c:recent': { id: recent.id, type: 1, name: await bw.encrypt(recent.name, key),
        login: { username: await bw.encrypt(recent.username, key), password: await bw.encrypt(recent.password, key),
          uris: [{ uri: await bw.encrypt(savedUri, key) }] } } });
    await chrome.storage.session.set({ 'test:summary8': JSON.stringify([
      ...JSON.parse(stored['test:summary8']), bw.toVaultSummary(recent),
    ]) });
  }, savedUri);
  await site.bringToFront();
  await site.goto(origin + '/sign-in/');
  const username = site.locator('[autocomplete="username"]');
  await username.click();
  const menu = site.locator('bwlite-menu');
  const oldMenu = await menu.elementHandle();
  await username.fill('Alice@example.test');
  await site.waitForFunction(el => !el.isConnected, oldMenu);
  const cdp = await context.newCDPSession(site);
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
  const host = root.children.find(node => node.nodeName === 'HTML').children.find(node => node.nodeName === 'BWLITE-MENU');
  const [shadow] = host.shadowRoots;
  assert.equal(shadow.shadowRootType, 'closed');
  const cards = shadow.children.find(node => node.nodeName === 'DIV').children;
  assert.deepEqual(cards.map(card => card.children.map(node => node.children[0].nodeValue)), [
    ['Alice@example.test', savedUri], ['recent@example.test', savedUri],
  ], 'each matching account has its own card with the complete saved URI');
  for (const card of cards) {
    const { computedStyle } = await cdp.send('CSS.getComputedStyleForNode', { nodeId: card.nodeId });
    const styles = Object.fromEntries(computedStyle.map(({ name, value }) => [name, value]));
    assert.equal(styles['border-top-width'], '1px');
    assert.equal(styles['border-top-left-radius'], '8px');
  }
  await cdp.detach();
  await menu.click({ position: { x: 12, y: 10 } });
  await site.waitForFunction(() => document.querySelector('#password').value !== '');
  assert.equal(await site.locator('#password').inputValue(), 'saved-password', 'typing the username moves that account to the first row');
});

for (const attr of ['readonly', 'disabled']) {
  test('automatic fill respects the displayed ' + attr + ' identity', async t => {
    const page = await fixture(t, '<form><input ' + attr + ' autocomplete="username" value="Bob@example.test">' + current + '</form>');
    assert.equal(await autoFill(page), false);
    assert.equal(await page.locator('#password').inputValue(), '');
    await page.locator('[autocomplete=username]').evaluate(el => el.value = 'Alice@example.test');
    assert.equal(await autoFill(page), true);
    assert.equal(await page.locator('[autocomplete=username]').inputValue(), 'Alice@example.test');
  });
}

test('split registration keeps its purpose even on a username-only first step', async t => {
  const page = await fixture(t, '<form>' + username + '<button>Continue</button></form>', '/signup');
  assert.equal(await page.evaluate(() => bwliteForms.analyze().autoFillable), false);
  await page.getByRole('button').click();
  assert.deepEqual(await page.evaluate(() => captured), [{ username: 'alice', password: '', registration: true }]);
});

for (const [description, path, fields, action, ambiguous] of [
  ['plain continuation', '/password', '', 'Continue', true],
  ['current-password field', '/password', 'autocomplete="current-password"', 'Continue', false],
  ['login path', '/login/password', '', 'Continue', false],
  ['login action', '/password', '', 'Sign in', false],
  ['change-password path', '/account/change-password', '', 'Continue', false],
]) {
  test('captures the intent of a password-only ' + description, async t => {
    const page = await fixture(t, `<form><input type=password value="new-value" ${fields}><button>${action}</button></form>`, path);
    await page.getByRole('button').click();
    const [message] = await page.evaluate(() => captured);
    assert.ok(message);
    assert.equal(message.ambiguousPasswordStep === true, ambiguous);
  });
}

test('an accessible sign-in label identifies a JavaScript Enter login', async t => {
  const page = await fixture(t, '<span id="submit-label">Sign in</span><form><input type=password value="value" onkeydown="if(event.key===\'Enter\')event.preventDefault()"><button type=button aria-labelledby="submit-label">→</button></form>', '/password');
  await page.locator('input').press('Enter');
  await page.waitForFunction(() => captured.length > 0);
  assert.equal(await page.evaluate(() => captured[0].ambiguousPasswordStep === true), false);
});

for (const label of ['创建账号', '创建账户']) {
  test('recognizes registration button ' + label, async t => {
    const page = await fixture(t, '<form>' + username + '<input type=password value="new-value"><button type=button>' + label + '</button></form>');
    assert.equal(await page.evaluate(() => bwliteForms.analyze().kind), 'register');
    await page.getByRole('button').click();
    assert.deepEqual(await page.evaluate(() => captured), [{ username: 'alice', password: 'new-value', registration: true }]);
  });
}

test('a sign-in with a separate masked PIN fills and captures the primary password', async t => {
  const page = await fixture(t, '<form>' + username + '<label>PIN<input type=password name=pin value="1234"></label>' +
    '<label>Password<input type=password name=pwd></label><button>Sign in</button></form>');
  assert.equal(await page.evaluate(() => bwliteFill('alice', 'saved-password', null, document.querySelector('[name=pwd]'))), true);
  assert.equal(await page.locator('[name=pwd]').inputValue(), 'saved-password');
  assert.equal(await page.locator('[name=pin]').inputValue(), '1234');
  await page.getByRole('button').click();
  assert.deepEqual(await page.evaluate(() => captured), [{ username: 'alice', password: 'saved-password' }]);
});

test('a sign-in with two indistinguishable masked fields leaves both alone', async t => {
  const page = await fixture(t, '<form>' + username + '<input type=password value=a><input type=password value=b><button>Sign in</button></form>');
  await page.evaluate(() => bwliteFill('alice', 'saved-password', null, document.querySelector('[name=user]')));
  assert.deepEqual(await page.locator('[type=password]').evaluateAll(fields => fields.map(f => f.value)), ['a', 'b']);
  await page.getByRole('button').click();
  assert.deepEqual(await page.evaluate(() => captured), []);
});

test('a custom-only probe skips an ambiguous password-only login', async t => {
  const page = await fixture(t, '<form><input type=password><input type=password><button>Sign in</button></form>');
  assert.equal(await page.evaluate(() => bwliteProbeFill(false, false, false, true)), null);
});

test('one local JS sign-in button can submit credentials in a different language', async t => {
  const page = await fixture(t, '<form>' + username + current + '<button type=button>Anmelden</button></form>');
  await page.locator('#password').fill('typed-password');
  await page.getByRole('button').click();
  assert.deepEqual(await page.evaluate(() => captured), [{ username: 'alice', password: 'typed-password' }]);
});

test('ambiguous buttons, password toggles and invalid fields do not imply a login submission', async t => {
  const page = await fixture(t, '<form>' + username + current + '<button type=button>Eins</button><button type=button>Zwei</button></form>');
  await page.locator('#password').fill('typed-password');
  await page.getByText('Eins').click();
  await page.getByText('Zwei').evaluate(el => el.remove());
  const button = page.getByText('Eins');
  await button.evaluate(el => el.setAttribute('aria-pressed', 'false'));
  await button.click();
  await button.evaluate(el => { el.removeAttribute('aria-pressed'); el.textContent = 'Show password'; });
  await page.getByText('Show password').click();
  await page.locator('#password').evaluate(el => el.setCustomValidity('Incorrect format'));
  await page.getByRole('button').evaluate(el => el.textContent = 'Anmelden');
  await page.getByText('Anmelden').click();
  assert.deepEqual(await page.evaluate(() => captured), []);
});

test('opening an existing login dialog schedules automatic fill', async t => {
  const page = await fixture(t, '<button id=openLogin>Open</button><dialog><form><input autocomplete=username>' +
    current + '<button>Sign in</button></form></dialog>', '/', true);
  await page.waitForTimeout(200); // let the initial scan see the closed dialog
  assert.equal(await page.locator('#password').inputValue(), '');
  await page.evaluate(() => document.querySelector('dialog').showModal());
  await page.waitForFunction(() => document.querySelector('#password').value === 'saved-password', null, { timeout: 2000 });
});

test('manual fill supports a sole phone field on a login step', async t => {
  const page = await fixture(t, '<form><input type=tel name=phone placeholder="Phone number"><button>Continue</button></form>', '/login');
  assert.equal(await page.evaluate(() => bwliteFill('123456', '', null, document.querySelector('input'))), true);
  assert.equal(await page.locator('input').inputValue(), '123456');
});

test('unknown widgets on the login page do not get the manual phone fallback', async t => {
  const page = await fixture(t, '<form aria-label="newsletter subscription"><input type=tel><button>Subscribe</button></form>', '/login');
  assert.equal(await page.evaluate(() => bwliteFill('123456', '', null, document.querySelector('input'))), false);
});

test('a two-password change carries the previous password for vault verification', async t => {
  const page = await fixture(t, '<form><input type=password value="old"><input type=password value="new"><button>Change password</button></form>');
  await page.getByRole('button').click();
  assert.deepEqual(await page.evaluate(() => captured), [{ username: '', previousPassword: 'old', password: 'new' }]);
});

test('a two-password reset with mismatched confirmation stays silent', async t => {
  const page = await fixture(t, '<form><input type=password value="new"><input type=password value="typo"><button>Reset password</button></form>');
  await page.getByRole('button').click();
  assert.deepEqual(await page.evaluate(() => captured), []);
});

for (const [path, label] of [['/login', 'Continue'], ['/connexion', 'Connexion']]) {
  test('a masked PIN stays separate on a login submitted with ' + label, async t => {
    const page = await fixture(t, '<form>' + username + current +
      '<label>Security PIN<input name=pin type=password value="factor"></label><button>' + label + '</button></form>', path);
    assert.equal(await page.evaluate(() => bwliteForms.analyze().kind), 'login');
    await page.locator('#password').fill('account-password');
    await page.getByRole('button').click();
    assert.deepEqual(await page.evaluate(() => captured), [{ username: 'alice', password: 'account-password' }]);
  });
}

for (const [label, useCurrent] of [['Register', false], ['Change password', true]]) {
  test('a separate PIN is excluded from password confirmation on ' + label, async t => {
    const page = await fixture(t, '<form>' + username + (useCurrent ? current : '') +
      '<input name=pinCode type=password value="factor"><input autocomplete=new-password type=password value="new-account-password">' +
      '<input autocomplete=new-password type=password value="new-account-password"><button>' + label + '</button></form>');
    if (useCurrent) await page.locator('#password').fill('old-account-password');
    await page.getByRole('button').click();
    const expected = { username: 'alice', password: 'new-account-password' };
    if (useCurrent) expected.previousPassword = 'old-account-password';
    else expected.registration = true;
    assert.deepEqual(await page.evaluate(() => captured), [expected]);
  });
}

test('a PIN-only challenge never receives or saves an account password', async t => {
  const page = await fixture(t, '<form><label>PIN code<input type=password name=pincode value="factor"></label><button>Continue</button></form>');
  assert.equal(await page.evaluate(() => bwliteFill('alice', 'account-password', null, document.querySelector('input'))), false);
  await page.getByRole('button').click();
  assert.deepEqual(await page.evaluate(() => captured), []);
});

test('a PIN marked one-time-code can still receive a manually selected TOTP', async t => {
  const page = await fixture(t, '<form>' + username + current + '<input name=pin type=password autocomplete=one-time-code><button>Continue</button></form>');
  assert.equal(await page.evaluate(() => bwliteFill('alice', 'account-password', '123456', document.querySelector('#password'))), true);
  assert.equal(await page.locator('[name=pin]').inputValue(), '123456');
  await page.getByRole('button').click();
  assert.deepEqual(await page.evaluate(() => captured), [{ username: 'alice', password: 'account-password' }]);
});
