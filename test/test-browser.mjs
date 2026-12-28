import { fileURLToPath } from 'node:url';
import { popupUrl as extensionPopupUrl } from '../platform/extension.js';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { checkCloseDuringManualSave, checkManualEditor } from './vaultwarden/manual-editor.mjs';
import { checkEmbeddedLogin } from './vaultwarden/embedded-login.mjs';
import { checkGooglePasskeyOptions } from './vaultwarden/google-passkey.mjs';
import { checkWebsitePasskey } from './test-passkeys-browser.mjs';
import { sendBrowserChecks } from './test-send-browser.mjs';
import { checkVaultTransfer } from './vaultwarden/transfer.mjs';
import { checkTotpSetup } from './vaultwarden/totp.mjs';

const fixtureUser = 'fixture-user@example.test';

async function browserChecks({ server, email, secondEmail, masterPassword, readVault, requireReprompt }) {
  const extension = fileURLToPath(new URL('../', import.meta.url));
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true, locale: 'en-US',
    args: ['--lang=en-US', `--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const popup = await context.newPage();
    await popup.goto(await worker.evaluate(extensionPopupUrl));
    await popup.getByLabel('Server', { exact: true }).fill(server);
    await popup.getByLabel('Email', { exact: true }).fill(email);
    await popup.getByLabel('Master password', { exact: true }).fill(masterPassword);
    const redirects = [[server + '/identity/connect/token', 307, 'POST'], [server + '/api/sync', 308, 'GET']];
    for (const [url, status] of redirects) {
      await popup.route(url, route => route.fulfill({ status, headers: { Location: url + '?redirected=1' } }));
    }
    const responses = redirects.map(([url]) => popup.waitForResponse(url + '?redirected=1'));
    const followed = await Promise.all([...responses, popup.getByRole('button', { name: 'Log in', exact: true }).click()]);
    await popup.locator('#search').waitFor();
    for (const [index, [url, , method]] of redirects.entries()) {
      assert.equal(followed[index].status(), 200);
      assert.equal(followed[index].request().method(), method);
      assert.equal(followed[index].request().redirectedFrom().url(), url);
      await popup.unroute(url);
    }
    console.log('Chromium followed the login POST 307 and vault sync GET 308');
    const manuallyEdited = await checkManualEditor(context, popup, server, readVault, requireReprompt);
    await checkCloseDuringManualSave(context, popup, server, readVault, manuallyEdited);
    await popup.close();

    const origin = 'https://auth.bwlite.test';
    const login = '<form onsubmit="event.preventDefault()"><input id="user" autocomplete="username"><input id="pass" type="password" autocomplete="current-password"><button>Sign in</button><button type="button">Reset password</button></form>';
    const landing = 'https://application.example.test/welcome';
    await context.route(landing, route => route.fulfill({ contentType: 'text/html', body: '<title>Application home</title>' }));
    const pages = {
      '/signup': '<form onsubmit="event.preventDefault(); location.assign(\'' + landing + '\')"><input id="user" autocomplete="username"><input id="pass" type="password" autocomplete="new-password"><input id="confirm" type="password" autocomplete="new-password"><button>Create account</button></form>',
      '/change': '<form action="/done"><input id="old" type="password" autocomplete="current-password"><input id="pass" type="password" autocomplete="new-password"><input id="confirm" type="password" autocomplete="new-password"><button>Change password</button></form>',
      '/login': '<form role="search"><input type="search" id="search"></form>',
      '/done': '<p>Password changed</p>',
    };
    await context.route(origin + '/**', route => route.fulfill({ contentType: 'text/html',
      body: '<!doctype html><title>Local login fixture</title>' + pages[new URL(route.request().url()).pathname] }));
    const page = await context.newPage();
    const openReview = async () => {
      const review = await context.newPage();
      await review.goto(await worker.evaluate(extensionPopupUrl));
      await review.locator('#search').waitFor();
      await review.locator('.pending-login-bubble').click();
      await review.locator('#save-password').waitFor();
      return review;
    };
    async function decide(review, label, afterClick) {
      await review.getByRole('button', { name: label, exact: true }).click();
      if (afterClick) await afterClick(review);
      await review.locator('#search').waitFor();
      assert.equal(await worker.evaluate(async () => (await chrome.storage.session.get('saveQueue')).saveQueue.length), 0);
      await review.close();
      await page.bringToFront();
    }
    await page.goto(origin + '/signup');
    await page.locator('#user').fill(fixtureUser);
    await page.locator('#pass').fill('fixture-first');
    await page.locator('#confirm').fill('fixture-first');
    const pagesBeforeSubmit = context.pages().length;
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.waitForURL(landing);
    assert.equal(await page.locator('bwlite-save').count(), 0);
    assert.equal(context.pages().length, pagesBeforeSubmit, 'submission and cross-site navigation open no extra window');
    let review = await openReview();
    assert.equal(await review.locator('#save-name').inputValue(), 'Local login fixture');
    assert.equal(await review.locator('#save-username').inputValue(), fixtureUser);
    assert.equal(await review.locator('#save-password').getAttribute('type'), 'password');
    assert.equal(await review.locator('#save-password').inputValue(), 'fixture-first');
    assert.equal(await review.locator('#save-url').inputValue(), origin + '/signup');
    await review.locator('#save-name').fill('My account');
    const correctedUser = 'member@example.test';
    await review.locator('#save-username').fill(correctedUser);
    await review.locator('#save-password').fill('fixture-corrected');
    await review.locator('#save-url').fill(origin + '/login');
    const alternate = 'https://alternate.example.test/account';
    await review.getByRole('button', { name: 'Add website' }).click();
    await review.locator('#save-url-2').fill(alternate);
    assert.equal(await review.getByLabel('URI match detection').count(), 0);
    assert.equal(await review.getByText('Autofill options', { exact: true }).count(), 0);
    assert.equal(await review.locator('#save-autofill, #save-http-auth').count(), 0);
    const details = 'Authenticator, notes and security';
    await review.getByText(details, { exact: true }).click();
    await review.locator('#save-favorite').check();
    await review.locator('#save-notes').fill('Captured after redirect');
    await review.getByText('Custom fields', { exact: true }).click();
    await review.getByRole('button', { name: 'Add custom field' }).click();
    await review.getByLabel('Field name', { exact: true }).fill('sign-in alias');
    await review.getByLabel('Field type', { exact: true }).selectOption('3');
    await review.getByLabel('Linked to', { exact: true }).selectOption('100');
    await review.close();
    review = await openReview();
    assert.equal(await review.locator('#save-name').inputValue(), 'My account');
    assert.equal(await review.locator('#save-url').inputValue(), origin + '/login');
    assert.equal(await review.locator('#save-url-2').inputValue(), alternate);
    assert.equal(await review.locator('#save-notes').inputValue(), 'Captured after redirect');
    assert.equal(await review.locator('#save-favorite').isChecked(), true);
    assert.equal(await review.getByLabel('Linked to', { exact: true }).inputValue(), '100');
    // Close the popup after the server accepts the create but before the extension
    // receives the reply. The worker must finish the save and consume the draft.
    const cipherEndpoint = server + '/api/ciphers';
    await context.route(cipherEndpoint, async route => {
      const response = await route.fetch();
      assert.equal(response.ok(), true);
      await review.close();
      await route.fulfill({ response });
    }, { times: 1 });
    await review.getByRole('button', { name: 'Save', exact: true }).click();
    const reopened = await context.newPage();
    await reopened.goto(await worker.evaluate(extensionPopupUrl));
    await reopened.locator('#search').waitFor();
    await reopened.waitForFunction(async () => !(await chrome.storage.session.get('saveQueue')).saveQueue.length);
    await reopened.locator('#pending-logins').waitFor({ state: 'hidden' });
    await reopened.close();
    await page.bringToFront();
    const saved = async () => (await readVault()).filter(i => i.uris.some(uri => new URL(uri).origin === origin));
    const created = await saved();
    assert.equal(created.length, 1);
    assert.deepEqual([created[0].name, created[0].username, created[0].password, created[0].uris],
      ['My account', correctedUser, 'fixture-corrected', [origin + '/login', alternate]]);
    function checkAdvanced(item) {
      assert.deepEqual(item.raw.login.uris.map(uri => uri.match ?? null), [null, null]);
      assert.equal(item.notes, 'Captured after redirect');
      assert.equal(item.raw.favorite, true);
      assert.equal(item.raw.login.autofillOnPageLoad ?? null, null);
      assert.deepEqual(item.raw.fields.map(({ type, linkedId }) => [type, linkedId]), [[3, 100]]);
    }
    checkAdvanced(created[0]);

    async function checkFill(expected) {
      await page.goto(origin + '/login');
      await page.evaluate(html => document.body.insertAdjacentHTML('beforeend', html), login);
      await page.waitForFunction(p => document.querySelector('#pass').value === p, expected);
      assert.equal(await page.locator('#user').inputValue(), correctedUser);
      assert.equal(await page.locator('#search').inputValue(), '');
    }
    await checkFill('fixture-corrected');
    await checkEmbeddedLogin(context, worker, origin, login, correctedUser, 'fixture-corrected');
    await page.bringToFront();
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.waitForTimeout(200);
    assert.equal(await worker.evaluate(async () => (await chrome.storage.session.get('saveQueue')).saveQueue.length), 0,
      'an unchanged login produces no toolbar reminder');
    await page.goto(origin + '/signup');
    await page.waitForTimeout(200);
    assert.equal(await page.locator('#pass').inputValue(), '', 'existing credentials stay out of registrations');
    await page.goto(origin + '/change');
    await page.locator('#old').fill('fixture-corrected');
    await page.locator('#pass').fill('fixture-changed');
    await page.locator('#confirm').fill('fixture-changed');
    await page.getByRole('button', { name: 'Change password' }).click();
    await page.waitForURL(origin + '/done*');
    await decide(await openReview(), 'Update');
    const updated = await saved();
    assert.equal(updated.length, 1);
    assert.equal(updated[0].id, created[0].id);
    assert.equal(updated[0].password, 'fixture-changed');
    checkAdvanced(updated[0]);
    await checkFill('fixture-changed');
    const sibling = 'https://forum.bwlite.test';
    await context.route(sibling + '/signup', route => route.fulfill({ contentType: 'text/html; charset=utf-8',
      body: '<form onsubmit="event.preventDefault();location.assign(\'/password\')"><input id="user" type="email"><button>Continue</button></form>' }));
    await context.route(sibling + '/password', route => route.fulfill({ contentType: 'text/html; charset=utf-8',
      body: '<form onsubmit="event.preventDefault()"><input id="pass" type="password"><button>Continue</button></form>' }));
    await page.goto(sibling + '/signup');
    await page.locator('#user').fill(correctedUser);
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.locator('#pass').fill('forum-password');
    await page.getByRole('button', { name: 'Continue' }).click();
    const forumReview = await openReview();
    await forumReview.getByText(details, { exact: true }).click();
    await forumReview.locator('#save-totp').fill('JBSWY3DPEHPK3PXP');
    await decide(forumReview, 'Save');
    const forumEntry = (await readVault()).find(i => i.uris.includes(sibling + '/password'));
    assert.ok(forumEntry && forumEntry.id !== updated[0].id && forumEntry.password === 'forum-password');
    assert.equal(forumEntry.username, updated[0].username);
    assert.equal(forumEntry.totp, 'JBSWY3DPEHPK3PXP');
    assert.equal((await saved())[0].password, 'fixture-changed');

    await page.goto(origin + '/signup');
    await page.locator('#user').fill('discarded-account');
    await page.locator('#pass').fill('discarded-password');
    await page.locator('#confirm').fill('discarded-password');
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.waitForURL(landing);
    await decide(await openReview(), 'Discard');
    assert.equal((await saved()).length, 1, 'discarding the draft writes no vault entry');

    // Set the policy on the actual test cipher, sync the extension, then change its password.
    await requireReprompt(updated[0]);
    const vaultPage = await context.newPage();
    await vaultPage.goto(await worker.evaluate(extensionPopupUrl));
    await vaultPage.locator('#sync').click();
    await vaultPage.getByRole('button', { name: 'sync', exact: true }).waitFor();
    assert.ok(await vaultPage.evaluate(async id => Object.entries(await chrome.storage.session.get(null))
      .some(([k, v]) => k.endsWith(':summary8') && JSON.parse(v).some(i => i.id === id && i.reprompt)), updated[0].id));
    await vaultPage.close();
    await page.goto(origin + '/change');
    await page.locator('#old').fill('fixture-changed');
    await page.locator('#pass').fill('verified-password');
    await page.locator('#confirm').fill('verified-password');
    await page.getByRole('button', { name: 'Change password' }).click();
    await page.waitForURL(origin + '/done*');
    const protectedReview = await openReview();
    assert.equal(await protectedReview.locator('#save-notes').count(), 0);
    await protectedReview.getByRole('button', { name: 'Unlock additional fields' }).click();
    await protectedReview.locator('input[type=password]').fill(masterPassword);
    await protectedReview.getByRole('button', { name: 'Continue' }).click();
    await protectedReview.getByText(details, { exact: true }).click();
    assert.equal(await protectedReview.locator('#save-notes').inputValue(), 'Captured after redirect');
    await protectedReview.locator('#save-notes').fill('Reviewed after verification');
    await protectedReview.getByRole('button', { name: 'Back', exact: true }).click();
    await protectedReview.locator('#search').waitFor();
    await protectedReview.close();
    await decide(await openReview(), 'Update', async review => {
      const password = review.locator('input[type=password]');
      await review.getByRole('button', { name: 'Continue' }).waitFor();
      assert.equal(await password.count(), 1, await review.locator('body').innerText());
      await password.fill('incorrect fixture password');
      await review.getByRole('button', { name: 'Continue' }).click();
      await review.locator('.err').filter({ hasText: /wrong master password/i }).waitFor();
      assert.equal((await saved())[0].password, 'fixture-changed');
      await password.fill(masterPassword);
      await review.getByRole('button', { name: 'Continue' }).click();
    });
    assert.equal((await saved())[0].password, 'verified-password');
    assert.equal((await saved())[0].notes, 'Reviewed after verification');
    assert.equal((await readVault()).find(i => i.id === forumEntry.id).password, 'forum-password');
    console.log('unpacked extension: registration, sibling-site isolation, change and protected update verified against Vaultwarden');
    await checkGooglePasskeyOptions(context, masterPassword);
    await checkWebsitePasskey(context, masterPassword);
    await checkTotpSetup(context, worker, await worker.evaluate(extensionPopupUrl), readVault, requireReprompt, masterPassword);
    const sendPopup = await context.newPage();
    await sendPopup.goto(await worker.evaluate(extensionPopupUrl));
    await sendPopup.locator('#search').waitFor();
    await sendBrowserChecks(sendPopup, { secondEmail, masterPassword });
    await checkVaultTransfer(sendPopup, { email, secondEmail, masterPassword, readVault });
  } finally {
    await context.close();
  }
}

export { browserChecks };
