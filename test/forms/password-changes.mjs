import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture } from './fixture.mjs';

test('a two-password change carries the previous password for vault verification', async t => {
  const page = await fixture(t, '<form><input type=password value="old"><input type=password value="new"><button>Change password</button></form>');
  await page.getByRole('button').click();
  assert.deepEqual(await page.evaluate(() => captured), [{ username: '', previousPassword: 'old', password: 'new' }]);
});

test('a reset page with a generic Save submits the confirmed new password for update', async t => {
  const page = await fixture(t, '<form><input type=password autocomplete=new-password value="changed">' +
    '<input type=password autocomplete=new-password value="changed"><button>Save</button></form>', '/account/reset-password');
  await page.getByRole('button').click();
  assert.deepEqual(await page.evaluate(() => captured), [{ username: '', password: 'changed', passwordReset: true }]);
});

test('two unlabelled old and new fields can change a password on the change-password route', async t => {
  const page = await fixture(t, '<form><input type=password value="old"><input type=password value="replacement">' +
    '<button>Save</button></form>', '/settings/change-password');
  await page.getByRole('button').click();
  assert.deepEqual(await page.evaluate(() => captured), [{ username: '', previousPassword: 'old', password: 'replacement' }]);
});

test('a reset does not treat an unlabelled confirmation as the old password', async t => {
  const page = await fixture(t, '<form><input type=password autocomplete=new-password value="replacement">' +
    '<input type=password value="wrong-confirmation"><button>Reset password</button></form>', '/password/reset');
  await page.getByRole('button').click();
  assert.deepEqual(await page.evaluate(() => captured), []);
});

test('a change form with an empty old password does not offer an unverified update', async t => {
  const page = await fixture(t, '<form><input type=password autocomplete=current-password>' +
    '<input type=password autocomplete=new-password value="changed"><button>Change password</button></form>');
  await page.getByRole('button').click();
  assert.deepEqual(await page.evaluate(() => captured), []);
});

test('an alternative signup button does not classify a username login step as registration', async t => {
  const page = await fixture(t, '<form><input autocomplete=username name=user>' +
    '<button type=button>Continue</button><button type=button>Don’t have an account? Sign up</button></form>', '/login', true);
  await page.waitForFunction(() => document.querySelector('input').value === 'Alice@example.test', null, { timeout: 2400 });
  assert.equal(await page.evaluate(() => bwliteForms.analyze().kind), 'username');
});

test('a login with a nonstandard autocomplete value fills its labeled email and password', async t => {
  const page = await fixture(t, '<form><label>Email<input type=email autocomplete=none></label>' +
    '<label>Password<input type=password autocomplete=none></label><button>Log In</button></form>', '/login', true);
  await page.waitForFunction(() => document.querySelector('[type=password]').value === 'saved-password');
  assert.equal(await page.locator('[type=email]').inputValue(), 'Alice@example.test');
});

test('a two-password reset with mismatched confirmation stays silent', async t => {
  const page = await fixture(t, '<form><input type=password value="new"><input type=password value="typo"><button>Reset password</button></form>');
  await page.getByRole('button').click();
  assert.deepEqual(await page.evaluate(() => captured), []);
});
