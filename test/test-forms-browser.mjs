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
