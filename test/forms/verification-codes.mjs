import assert from 'node:assert/strict';
import { test } from 'node:test';
import { current, fixture, username } from './fixture.mjs';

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

test('segmented verification inputs accept exactly one digit each and reject ambiguous destinations', async t => {
  const boxes = length => Array.from({ length }, (_, n) => '<label>Digit ' + (n + 1) +
    '<input maxlength=1 inputmode=numeric' + (n ? '' : ' autocomplete=one-time-code') + '></label>').join('');
  for (const n of [6, 8]) {
    const code = '01234567'.slice(0, n);
    const page = await fixture(t, '<div role=group aria-label="Verification code">' + boxes(n) + '</div>');
    const write = value => page.evaluate(value => bwliteFill('', '', value, document.querySelectorAll('input')[2]), value);
    assert.equal(await write(n === 6 ? '12345678' : '123456'), false);
    assert.equal(await write(code), true);
    assert.deepEqual(await page.locator('input').evaluateAll(els => els.map(el => el.value)), [...code]);
  }
  for (const html of ['<input autocomplete=one-time-code aria-label="Backup code">',
    '<input name=security_code autocomplete=cc-csc>', '<input name=postal_code>',
    '<input name=verificationCode maxlength=4>', boxes(5)]) {
    const page = await fixture(t, '<form>' + html + '</form>');
    assert.equal(await page.evaluate(() => bwliteFill('', '', '123456', document.querySelector('input'))), false, html);
  }
});
