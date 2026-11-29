// Optional Chromium integration with the throwaway Vaultwarden account created by test.mjs.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { sendBrowserChecks } from './test-send-browser.mjs';

const fixtureUser = 'fixture-user@example.test';

async function checkEmbeddedLogin(context, worker, loginOrigin, loginForm) {
  await context.route(loginOrigin + '/embedded', route => route.fulfill({ contentType: 'text/html', body: loginForm }));
  const page = await context.newPage();
  try {
    for (const portal of ['https://frame-host.example.test/', loginOrigin + '/challenge']) {
      await context.route(portal, route => route.fulfill({ contentType: 'text/html',
        body: '<form><input id="outer" autocomplete="one-time-code"></form><iframe src="' + loginOrigin + '/embedded"></iframe>' }));
      await page.goto(portal);
      const frame = page.frameLocator('iframe');
      await frame.locator('#user').waitFor();
      await page.locator('#outer').focus();
      // A background extension page uses the same active-tab lookup as the toolbar popup.
      const opened = context.waitForEvent('page');
      await worker.evaluate(() => chrome.tabs.create({ active: false, url: chrome.runtime.getURL('popup.html') }));
      const popup = await opened;
      try {
        await Promise.all([popup.waitForEvent('close', { timeout: 10000 }),
          popup.getByRole('region', { name: 'Autofill suggestions', exact: true }).getByRole('button', { name: 'Fill', exact: true }).click()]);
        assert.equal(await frame.locator('#pass').inputValue(), 'fixture-first');
        assert.equal(await frame.locator('#user').inputValue(), fixtureUser);
        assert.equal(await page.locator('#outer').inputValue(), '');
      } finally {
        if (!popup.isClosed()) await popup.close();
      }
    }
  } finally {
    await page.close();
  }
}

export async function browserChecks({ server, email, secondEmail, masterPassword, readVault, requireReprompt }) {
  const extension = fileURLToPath(new URL('../', import.meta.url));
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true, locale: 'en-US',
    args: ['--lang=en-US', `--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const popup = await context.newPage();
    await popup.goto(new URL('popup.html', worker.url()).href);
    await popup.getByLabel('Server', { exact: true }).fill(server);
    await popup.getByLabel('Email', { exact: true }).fill(email);
    await popup.getByLabel('Master password', { exact: true }).fill(masterPassword);
    await popup.getByRole('button', { name: 'Log in', exact: true }).click();
    await popup.locator('#search').waitFor();
    await popup.close();

    const origin = 'https://auth.bwlite.test';
    const login = '<form onsubmit="event.preventDefault()"><input id="user" autocomplete="username"><input id="pass" type="password" autocomplete="current-password"><button>Sign in</button><button type="button">Reset password</button></form>';
    const pages = {
      '/signup': '<form onsubmit="event.preventDefault()"><input id="user" autocomplete="username"><input id="pass" type="password" autocomplete="new-password"><input id="confirm" type="password" autocomplete="new-password"><button>Create account</button></form>',
      '/change': '<form action="/done"><input id="old" type="password" autocomplete="current-password"><input id="pass" type="password" autocomplete="new-password"><input id="confirm" type="password" autocomplete="new-password"><button>Change password</button></form>',
      '/login': '<form role="search"><input type="search" id="search"></form>',
      '/done': '<p>Password changed</p>',
    };
    await context.route(origin + '/**', route => route.fulfill({ contentType: 'text/html',
      body: '<!doctype html><title>Local login fixture</title>' + pages[new URL(route.request().url()).pathname] }));
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    async function reviewAndSave(label, afterClick) {
      await page.locator('bwlite-save').waitFor({ state: 'attached' });
      // Hit-test a real mouse click on the extension's closed shadow-root review button.
      const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
      function find(node) {
        if (node.nodeName === 'BUTTON' && node.children?.some(n => n.nodeValue === 'Review save')) return node;
        for (const child of [...(node.children || []), ...(node.shadowRoots || [])]) {
          const match = find(child);
          if (match) return match;
        }
      }
      const button = find(root);
      assert.ok(button, 'the review button appears');
      const { model } = await cdp.send('DOM.getBoxModel', { nodeId: button.nodeId });
      const box = model.content;
      const opened = context.waitForEvent('page');
      await page.mouse.click((box[0] + box[4]) / 2, (box[1] + box[5]) / 2);
      const review = await opened;
      await review.getByRole('button', { name: label, exact: true }).click();
      if (afterClick) await afterClick(review);
      if (!review.isClosed()) await review.waitForEvent('close');
      await page.bringToFront();
    }
    await page.goto(origin + '/signup');
    await page.locator('#user').fill(fixtureUser);
    await page.locator('#pass').fill('fixture-first');
    await page.locator('#confirm').fill('fixture-first');
    await page.getByRole('button', { name: 'Create account' }).click();
    await reviewAndSave('Save');
    const saved = async () => (await readVault()).filter(i => i.uris.includes(origin));
    const created = await saved();
    assert.equal(created.length, 1);
    assert.equal(created[0].username, fixtureUser);
    assert.equal(created[0].password, 'fixture-first');

    async function checkFill(expected) {
      await page.goto(origin + '/login');
      await page.evaluate(html => document.body.insertAdjacentHTML('beforeend', html), login);
      await page.waitForFunction(p => document.querySelector('#pass').value === p, expected);
      assert.equal(await page.locator('#user').inputValue(), fixtureUser);
      assert.equal(await page.locator('#search').inputValue(), '');
    }
    await checkFill('fixture-first');
    await checkEmbeddedLogin(context, worker, origin, login);
    await page.bringToFront();
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.waitForTimeout(200);
    assert.equal(await page.locator('bwlite-save').count(), 0, 'an unchanged login produces no save bar');
    await page.goto(origin + '/signup');
    await page.waitForTimeout(200);
    assert.equal(await page.locator('#pass').inputValue(), '', 'existing credentials stay out of registrations');
    await page.goto(origin + '/change');
    await page.locator('#old').fill('fixture-first');
    await page.locator('#pass').fill('fixture-changed');
    await page.locator('#confirm').fill('fixture-changed');
    await page.getByRole('button', { name: 'Change password' }).click();
    await page.waitForURL(origin + '/done*');
    await reviewAndSave('Update');
    const updated = await saved();
    assert.equal(updated.length, 1);
    assert.equal(updated[0].id, created[0].id);
    assert.equal(updated[0].password, 'fixture-changed');
    await checkFill('fixture-changed');
    const sibling = 'https://forum.bwlite.test';
    await context.route(sibling + '/signup', route => route.fulfill({ contentType: 'text/html; charset=utf-8',
      body: '<form onsubmit="event.preventDefault();location.assign(\'/password\')"><input id="user" type="email"><button>Continue</button></form>' }));
    await context.route(sibling + '/password', route => route.fulfill({ contentType: 'text/html; charset=utf-8',
      body: '<form onsubmit="event.preventDefault()"><input id="pass" type="password"><button>Continue</button></form>' }));
    await page.goto(sibling + '/signup');
    await page.locator('#user').fill(fixtureUser);
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.locator('#pass').fill('forum-password');
    await page.getByRole('button', { name: 'Continue' }).click();
    await reviewAndSave('Save');
    const forumEntry = (await readVault()).find(i => i.uris.includes(sibling));
    assert.ok(forumEntry && forumEntry.id !== updated[0].id && forumEntry.password === 'forum-password');
    assert.equal(forumEntry.username, updated[0].username);
    assert.equal((await saved())[0].password, 'fixture-changed');

    // Set the policy on the actual test cipher, sync the extension, then change its password.
    await requireReprompt(updated[0]);
    const vaultPage = await context.newPage();
    await vaultPage.goto(new URL('popup.html', worker.url()).href);
    await vaultPage.locator('#sync').click();
    await vaultPage.getByRole('button', { name: 'sync', exact: true }).waitFor();
    assert.ok(await vaultPage.evaluate(async id => Object.entries(await chrome.storage.session.get(null))
      .some(([k, v]) => k.endsWith(':summary6') && JSON.parse(v).some(i => i.id === id && i.reprompt)), updated[0].id));
    await vaultPage.close();
    await page.goto(origin + '/change');
    await page.locator('#old').fill('fixture-changed');
    await page.locator('#pass').fill('verified-password');
    await page.locator('#confirm').fill('verified-password');
    await page.getByRole('button', { name: 'Change password' }).click();
    await page.waitForURL(origin + '/done*');
    await reviewAndSave('Update', async review => {
      const password = review.locator('input[type=password]');
      await review.locator('input[type=password], .err:not(:empty)').first().waitFor();
      assert.equal(await password.count(), 1, await review.locator('body').innerText());
      await password.fill('incorrect fixture password');
      await review.getByRole('button', { name: 'Continue' }).click();
      await review.locator('.err').filter({ hasText: /wrong master password/i }).waitFor();
      assert.equal((await saved())[0].password, 'fixture-changed');
      await password.fill(masterPassword);
      await review.getByRole('button', { name: 'Continue' }).click();
    });
    assert.equal((await saved())[0].password, 'verified-password');
    assert.equal((await readVault()).find(i => i.id === forumEntry.id).password, 'forum-password');
    console.log('unpacked extension: registration, sibling-site isolation, change and protected update verified against Vaultwarden');
    await checkWebsitePasskey(context, masterPassword);
    const sendPopup = await context.newPage();
    await sendPopup.goto(new URL('popup.html', worker.url()).href);
    await sendPopup.locator('#search').waitFor();
    await sendBrowserChecks(sendPopup, { secondEmail, masterPassword });
  } finally {
    await context.close();
  }
}

export async function checkWebsitePasskey(context, masterPassword) {
  const origin = 'https://passkeys.example.test';
  await context.route(origin + '/signin', route => route.fulfill({ contentType: 'text/html', body: '<title>Passkey fixture</title>' }));
  const site = await context.newPage();
  try {
    await site.goto(origin + '/signin');
    let createdId;
    for (const [kind, preference] of [['create', 'required'], ['get', 'required'], ['get', 'discouraged']]) {
      const opened = context.waitForEvent('page');
      await site.evaluate(({ kind, preference }) => {
        const challenge = crypto.getRandomValues(new Uint8Array(32));
        const publicKey = kind === 'create' ? { challenge, rp: { name: 'Passkey fixture' },
          user: { id: new Uint8Array([1, 2, 3]), name: 'fixture', displayName: 'Fixture' },
          pubKeyCredParams: [{ alg: -7, type: 'public-key' }], authenticatorSelection: { userVerification: preference } }
          : { challenge, userVerification: preference };
        window.fixturePasskey = navigator.credentials[kind]({ publicKey }).then(credential => {
          const data = kind === 'create' ? credential.response.getAuthenticatorData() : credential.response.authenticatorData;
          return { id: credential.id, flags: new Uint8Array(data)[32] };
        });
      }, { kind, preference });
      const picker = await opened;
      await picker.getByRole('button', { name: kind === 'create' ? 'Save as new login' : 'Use', exact: true }).click();
      if (preference === 'required') {
        const password = picker.locator('input[type=password]');
        await password.fill(masterPassword);
        await picker.getByRole('button', { name: 'Continue', exact: true }).click();
      }
      const result = await site.evaluate(() => window.fixturePasskey);
      assert.equal(result.flags & 0x05, preference === 'required' ? 0x05 : 0x01);
      if (kind === 'create') createdId = result.id;
      else assert.equal(result.id, createdId);
    }
  } finally { await site.close(); }
}
