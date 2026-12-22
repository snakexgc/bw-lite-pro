import assert from 'node:assert/strict';
import { test } from 'node:test';
import { autoFill, current, fixture, username } from './fixture.mjs';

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

// Certimate marks both the unnamed username and password inputs as new-password.
const malformedLogin = (action = '登录') => '<form><label for="user-wrapper">用户名/邮箱</label>' +
  '<div id="user-wrapper"><input type="text" autocomplete="new-password" placeholder="请输入用户名/邮箱"></div>' +
  '<label for="password-wrapper">密码</label><div id="password-wrapper"><input type="password" autocomplete="new-password" placeholder="请输入密码">' +
  '<span role="button" tabindex="0" aria-label="显示"></span></div><button type="submit">' + action + '</button></form>';

const probeLogin = page => page.evaluate(() => bwliteProbeFill(true, true, false, false));
const fillPreparedLogin = (page, probe) => page.evaluate(token => bwliteFillPrepared(token, 'alice', 'saved-password', null, []), probe.token);
const inputValues = page => page.locator('form input').evaluateAll(fields => fields.map(field => field.value));

test('a login with conflicting password metadata needs a selected input for manual fill', async t => {
  const page = await fixture(t, malformedLogin(), '/#/login');
  assert.equal(await probeLogin(page), null);
  await page.locator('#user-wrapper input').focus();
  const probe = await probeLogin(page);
  assert.ok(probe);
  assert.ok(await fillPreparedLogin(page, probe));
  assert.deepEqual(await inputValues(page), ['alice', 'saved-password']);
});

test('manual compatibility fill uses the selected input as username even when the fields are reversed', async t => {
  const page = await fixture(t, malformedLogin(), '/#/login');
  await page.locator('#password-wrapper input').focus();
  const probe = await probeLogin(page);
  assert.ok(probe);
  assert.ok(await fillPreparedLogin(page, probe));
  assert.deepEqual(await inputValues(page), ['saved-password', 'alice']);
});

for (const [description, fields] of [
  ['only the password is marked as a new password', '<input autocomplete="username"><input type="password" autocomplete="new-password">'],
  ['only the email is marked as a new password', '<input type="email" autocomplete="new-password">' + current],
]) {
  test('manual compatibility fill handles a login where ' + description, async t => {
    const page = await fixture(t, '<form>' + fields + '<button>Sign in</button></form>', '/login');
    await page.locator('form input').first().focus();
    const probe = await probeLogin(page);
    assert.ok(probe);
    assert.ok(await fillPreparedLogin(page, probe));
    assert.deepEqual(await inputValues(page), ['alice', 'saved-password']);
  });
}

test('conflicting login metadata does not trigger unattended fill even with an input focused', async t => {
  const page = await fixture(t, malformedLogin(), '/#/login', true);
  await page.locator('#user-wrapper input').focus();
  await page.waitForTimeout(200); // Allow the initial automatic scan to run.
  assert.equal(await page.evaluate(() => autoRequests), 0);
  assert.equal(await autoFill(page), false);
  assert.deepEqual(await inputValues(page), ['', '']);
});

test('a malformed login still requires a same-origin submission destination', async t => {
  const page = await fixture(t, malformedLogin(), '/#/login');
  await page.locator('#user-wrapper input').focus();
  const probe = await probeLogin(page);
  assert.ok(probe);
  await page.locator('button').evaluate(button => button.formAction = 'https://other.example.test/login');
  assert.equal(await fillPreparedLogin(page, probe), false);
  assert.equal(await probeLogin(page), null);
  assert.deepEqual(await inputValues(page), ['', '']);
});

test('a prepared compatibility fill cannot be redirected to a replacement password field', async t => {
  const page = await fixture(t, malformedLogin(), '/#/login');
  await page.locator('#user-wrapper input').focus();
  const probe = await probeLogin(page);
  assert.ok(probe);
  await page.locator('#password-wrapper input').evaluate(field => field.replaceWith(field.cloneNode()));
  assert.equal(await fillPreparedLogin(page, probe), false);
  assert.deepEqual(await inputValues(page), ['', '']);
});

test('a prepared compatibility fill cannot reverse roles after focus moves', async t => {
  const page = await fixture(t, malformedLogin(), '/#/login');
  await page.locator('#user-wrapper input').focus();
  const probe = await probeLogin(page);
  assert.ok(probe);
  await page.locator('#password-wrapper input').focus();
  assert.equal(await fillPreparedLogin(page, probe), false);
  assert.deepEqual(await inputValues(page), ['', '']);
});

test('compatibility fill does not write a password if a username input handler changes focus', async t => {
  const page = await fixture(t, malformedLogin(), '/#/login');
  await page.locator('#user-wrapper input').evaluate(field => {
    field.addEventListener('input', () => document.querySelector('#password-wrapper input').focus());
  });
  await page.locator('#user-wrapper input').focus();
  const probe = await probeLogin(page);
  assert.ok(probe);
  await fillPreparedLogin(page, probe);
  assert.deepEqual(await inputValues(page), ['alice', '']);
});

test('manual compatibility fill does not guess the password among three conflicting inputs', async t => {
  const page = await fixture(t, malformedLogin(), '/#/login');
  await page.locator('form').evaluate(form => form.insertAdjacentHTML('afterbegin', '<input type="password" autocomplete="new-password">'));
  await page.locator('#user-wrapper input').focus();
  assert.equal(await probeLogin(page), null);
  assert.deepEqual(await inputValues(page), ['', '', '']);
});

test('manual compatibility fill does not change the roles of a correctly marked login', async t => {
  const page = await fixture(t, '<form><input autocomplete="username">' + current + '<button>Sign in</button></form>', '/login');
  await page.locator('#password').focus();
  const probe = await probeLogin(page);
  assert.ok(probe);
  assert.ok(await fillPreparedLogin(page, probe));
  assert.deepEqual(await inputValues(page), ['alice', 'saved-password']);
});

test('true registration and password reset forms do not use the selected input as a username fallback', async t => {
  const registration = await fixture(t, malformedLogin('注册'), '/signup');
  await registration.locator('#user-wrapper input').focus();
  assert.equal(await registration.evaluate(() => bwliteForms.analyze().kind), 'register');
  const signup = await probeLogin(registration);
  assert.ok(signup);
  assert.equal(await fillPreparedLogin(registration, signup), 'register');
  assert.equal((await inputValues(registration)).includes('alice'), false);

  const reset = await fixture(t, '<form><input type="password" autocomplete="new-password">' +
    '<input type="password" autocomplete="new-password"><button>Reset password</button></form>', '/reset-password');
  await reset.locator('form input').first().focus();
  assert.equal(await probeLogin(reset), null);
  assert.deepEqual(await inputValues(reset), ['', '']);
});

test('the field menu can fill a malformed login using the selected input as username', async t => {
  const page = await fixture(t, malformedLogin(), '/#/login');
  await page.evaluate(() => {
    chrome.runtime.sendMessage = async msg => {
      if (msg.bwliteMenu) return [{ k: 'login', username: 'alice', name: 'Test account' }];
      if (msg.bwliteFillKey) return { username: 'alice', password: 'saved-password' };
      return null;
    };
  });
  await page.locator('#user-wrapper input').click();
  const menu = page.locator('[data-bwlite-menu]');
  await menu.waitFor();
  await menu.click({ position: { x: 12, y: 12 } });
  await page.waitForFunction(() => document.querySelector('#password-wrapper input').value === 'saved-password');
  assert.deepEqual(await inputValues(page), ['alice', 'saved-password']);
});
