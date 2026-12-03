import assert from 'node:assert/strict';
import { test } from 'node:test';
import { autoFill, current, fixture, signup } from './fixture.mjs';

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
