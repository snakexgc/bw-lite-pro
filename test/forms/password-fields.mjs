import assert from 'node:assert/strict';
import { test } from 'node:test';
import { autoFill, current, fixture } from './fixture.mjs';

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
  const menu = page.locator('[data-bwlite-menu]');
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
