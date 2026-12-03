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
