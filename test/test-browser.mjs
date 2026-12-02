// Optional Chromium integration with the throwaway Vaultwarden account created by test.mjs.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { sendBrowserChecks } from './test-send-browser.mjs';

const fixtureUser = 'fixture-user@example.test';

async function checkVaultTransfer(popup, { email, secondEmail, masterPassword, readVault }) {
  const button = (page, name) => page.getByRole('button', { name, exact: true });
  const selectAccount = async (page, label, address) => {
    const select = page.getByLabel(label, { exact: true });
    assert.equal(await select.inputValue(), '', 'multiple unlocked accounts require an explicit selection');
    const value = await select.locator('option').filter({ hasText: address }).getAttribute('value');
    await select.selectOption(value);
  };
  const openImport = async () => {
    await popup.locator('#import-vault').click();
    await popup.getByRole('heading', { name: 'Import vault', exact: true }).waitFor();
  };
  const name = 'Browser transfer fixture';
  const payload = { encrypted: false, folders: [], items: [{ name, type: 1, login: { password: 'browser-transfer-secret' } }] };
  await popup.locator('.nav-settings').click();
  await button(popup, 'Vault options').click();
  await openImport();
  await selectAccount(popup, 'Import into personal vault', secondEmail);
  await popup.getByLabel('Import file', { exact: true }).setInputFiles({ name: 'transfer.json',
    mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(payload)) });
  await button(popup, 'Review import').click();
  await popup.getByText('transfer.json contains 1 item(s) and 0 folder(s).', { exact: true }).waitFor();
  await button(popup, 'Import vault').click();
  await popup.getByText('Imported 1 item(s) and 0 folder(s).', { exact: true }).waitFor();
  assert.ok(!(await readVault()).some(item => item.name === name), 'the other account is unaffected by the import');
  await button(popup, 'Back').click();

  await button(popup, 'Export vault').click();
  await selectAccount(popup, 'Export from personal vault', secondEmail);
  const filePassword = 'temporary export fixture password';
  await popup.getByLabel('File password', { exact: true }).fill(filePassword);
  await popup.getByLabel('Confirm file password', { exact: true }).fill(filePassword);
  await popup.getByLabel('Master password', { exact: true }).fill('wrong master password');
  await button(popup, 'Export vault').click();
  await popup.getByRole('alert').filter({ hasText: 'Wrong master password' }).waitFor();
  await popup.getByLabel('Master password', { exact: true }).fill(masterPassword);
  const [download] = await Promise.all([popup.waitForEvent('download'), button(popup, 'Export vault').click()]);
  const backup = await readFile(await download.path());
  assert.equal(JSON.parse(backup).passwordProtected, true);
  assert.ok(!backup.includes('browser-transfer-secret'));
  await button(popup, 'Back').click();
  await openImport();
  await selectAccount(popup, 'Import into personal vault', email);
  await popup.getByText('Paste file contents instead', { exact: true }).click();
  await popup.getByLabel('File contents', { exact: true }).fill(backup.toString('utf8'));
  await button(popup, 'Review import').click();
  await popup.getByLabel('File password', { exact: true }).fill(filePassword);
  await button(popup, 'Review import').click();
  await button(popup, 'Import vault').click();
  await popup.getByText('Imported 1 item(s) and 0 folder(s).', { exact: true }).waitFor();
  assert.equal((await readVault()).find(item => item.name === name).password, 'browser-transfer-secret');
  console.log('Chromium Vaultwarden import, master-password validation, encrypted download and cross-account restore verified');
}

async function checkCloseDuringManualSave(context, popup, server, readVault, entry) {
  const editor = await context.newPage();
  await editor.goto(popup.url());
  await editor.locator('#search').fill(entry.name);
  await editor.getByTitle('Edit', { exact: true }).click();
  const updatedUser = 'edited-before-closing';
  await editor.getByLabel('Username', { exact: true }).fill(updatedUser);
  const handled = Promise.withResolvers();
  await context.route(server + '/api/ciphers/' + entry.id, async route => {
    try {
      const response = await route.fetch();
      assert.equal(response.ok(), true);
      await editor.close();
      await route.fulfill({ response });
      handled.resolve();
    } catch (error) { handled.reject(error); }
  }, { times: 1 });
  await Promise.all([editor.waitForEvent('close', { timeout: 10000 }),
    editor.getByRole('button', { name: 'Save', exact: true }).click(), handled.promise]);
  assert.equal((await readVault()).find(item => item.id === entry.id).username, updatedUser);
  await popup.reload();
  await popup.locator('#search').fill(entry.name);
  await popup.getByText(updatedUser, { exact: true }).waitFor({ timeout: 5000 });
}

// Exercise the manual edit button against the disposable server independently
// of the captured-login review and the lower-level saveCipher checks.
async function checkManualEditor(context, popup, server, readVault, requireReprompt) {
  const initial = (await readVault()).find(item => item.name === 'Keyed');
  assert.ok(initial);
  const openEditor = async name => {
    await popup.locator('#search').fill(name);
    await popup.locator('.login-card').filter({ has: popup.getByText(name, { exact: true }) })
      .getByTitle('Edit', { exact: true }).click();
  };
  const save = async (shortcut = false) => {
    if (shortcut) await popup.keyboard.press('ControlOrMeta+s');
    else await popup.getByRole('button', { name: 'Save', exact: true }).click();
    await popup.waitForFunction(() => document.querySelector('#search') || document.querySelector('form .err')?.textContent,
      undefined, { timeout: 5000 });
    assert.deepEqual(await popup.locator('form .err').allTextContents(), []);
    await popup.locator('#search').waitFor();
  };
  await openEditor(initial.name);
  await popup.getByLabel('Username', { exact: true }).fill('edited-keyed-user');
  await save();
  await openEditor(initial.name);
  assert.equal(await popup.getByLabel('Username', { exact: true }).inputValue(), 'edited-keyed-user',
    'clicking Save and reopening immediately reads the updated local cipher');
  await popup.getByRole('button', { name: 'Cancel', exact: true }).click();
  const updated = (await readVault()).find(item => item.id === initial.id);
  assert.equal(updated.username, 'edited-keyed-user', 'manual save reaches the existing cipher on the server');
  await popup.reload();
  await openEditor(initial.name);
  assert.equal(await popup.getByLabel('Username', { exact: true }).inputValue(), updated.username);
  const path = server + '/api/ciphers/' + initial.id;
  const staleReply = route => route.request().method() === 'PUT'
    ? route.fulfill({ json: { ...updated.raw, revisionDate: new Date().toISOString() } }) : route.fallback();
  await context.route(path, staleReply);
  try {
    await popup.getByLabel('Username', { exact: true }).fill('unconfirmed-edit');
    await popup.getByRole('button', { name: 'Save', exact: true }).click();
    await popup.waitForFunction(() => document.querySelector('#search') || document.querySelector('form .err')?.textContent);
    assert.equal(await popup.locator('#search').count(), 0, 'an apparently successful response with the old cipher must not dismiss the editor');
    assert.match(await popup.locator('form .err').innerText(), /did not confirm the saved login/);
    assert.equal(await popup.getByLabel('Username', { exact: true }).inputValue(), 'unconfirmed-edit');
    assert.ok(await popup.getByRole('button', { name: 'Save', exact: true }).isDisabled());
    assert.equal((await readVault()).find(i => i.id === initial.id).username, updated.username);
  } finally { await context.unroute(path, staleReply); }
  await popup.getByRole('button', { name: 'Cancel', exact: true }).click();

  await openEditor(initial.name);
  const emptyReply = async route => {
    if (route.request().method() !== 'PUT') return route.fallback();
    assert.ok((await route.fetch()).ok(), 'the local vault accepted the update');
    await route.fulfill({ status: 204 });
  };
  await context.route(path, emptyReply);
  try {
    await popup.getByLabel('Username', { exact: true }).fill('edited-with-empty-response');
    await popup.keyboard.press('ControlOrMeta+s');
    await popup.locator('form .err').filter({ hasText: 'did not confirm the saved login' }).waitFor();
    await popup.getByRole('button', { name: 'Cancel', exact: true }).click();
  } finally { await context.unroute(path, emptyReply); }
  await popup.locator('.nav-settings').click();
  await popup.getByRole('button', { name: 'Vault options', exact: true }).click();
  const manualSync = popup.getByRole('button', { name: 'Sync now', exact: true });
  await manualSync.click();
  await manualSync.and(popup.locator(':enabled')).waitFor();
  assert.equal(await popup.getByRole('alert').filter({ visible: true }).count(), 0);
  await popup.locator('.nav-vault').click();
  await openEditor(initial.name);
  assert.equal(await popup.getByLabel('Username', { exact: true }).inputValue(), 'edited-with-empty-response');
  await popup.getByRole('button', { name: 'Cancel', exact: true }).click();
  const latest = (await readVault()).find(i => i.id === initial.id);
  // Vaultwarden ignores differences under two whole seconds when checking
  // lastKnownRevisionDate. Let the last edit age while exercising the fields.
  const nextRevisionAt = performance.now() + 2100;
  assert.equal(latest.username, 'edited-with-empty-response');
  const legacy = (await readVault()).find(item => item.name === 'Example');
  await openEditor(legacy.name);
  const name = 'Manually edited login', password = 'manually-updated-password';
  const website = 'https://login.example.test/manual';
  await popup.locator('#save-name').fill(name);
  await popup.getByLabel('Username', { exact: true }).fill('edited-legacy-user');
  await popup.locator('#save-password').fill(password);
  await popup.locator('#save-url-2').fill(website);
  await popup.getByLabel('URI match detection', { exact: true }).nth(1).selectOption('3');
  await popup.getByText('Authenticator, notes and security', { exact: true }).click();
  assert.equal(await popup.locator('#save-totp').inputValue(), legacy.totp);
  assert.ok(await popup.getByLabel('Passkey created', { exact: true }).inputValue());
  await popup.locator('#save-notes').fill('Saved from the vault editor');
  await popup.locator('#save-favorite').check();
  await popup.locator('#save-autofill').selectOption('false');
  await popup.getByText('Owner, collections and folder', { exact: true }).click();
  const folderId = await popup.locator('#save-folder').selectOption({ label: 'Review folder' });
  await popup.getByText('Custom fields', { exact: true }).click();
  assert.equal(await popup.getByLabel('Field name', { exact: true }).inputValue(), 'pin');
  await popup.getByLabel('Value', { exact: true }).fill('5678');
  await popup.getByRole('button', { name: 'Add custom field' }).click();
  await popup.getByLabel('Field name', { exact: true }).last().fill('alias');
  await popup.getByLabel('Field type', { exact: true }).last().selectOption('3');
  await popup.getByLabel('Linked to', { exact: true }).selectOption('101');
  await save();
  await openEditor(name);
  assert.equal(await popup.locator('#save-password').inputValue(), password);
  await popup.getByRole('button', { name: 'Cancel', exact: true }).click();
  const retained = (await readVault()).find(item => item.id === legacy.id);
  assert.deepEqual([retained.name, retained.username, retained.password, retained.notes, retained.raw.favorite],
    [name, 'edited-legacy-user', password, 'Saved from the vault editor', true]);
  assert.equal(retained.raw.folderId, folderId[0]);
  assert.equal(retained.raw.login.autofillOnPageLoad, false);
  assert.deepEqual(retained.uris, [legacy.uris[0], website]);
  assert.deepEqual(retained.m, [null, 3]);
  assert.deepEqual(retained.fields, [{ type: 0, name: 'pin', value: '5678' }]);
  assert.equal(retained.raw.fields[1].linkedId, 101);
  assert.deepEqual(retained.raw.login.fido2Credentials, legacy.raw.login.fido2Credentials,
    'editing login fields preserves the stored passkey');
  assert.equal(retained.totp, legacy.totp, 'unrelated changes preserve an existing unsupported TOTP seed');
  await popup.locator('#sync').click();
  await popup.getByRole('button', { name: 'sync', exact: true }).waitFor();
  await popup.reload();
  await openEditor(name);
  assert.equal(await popup.locator('#save-password').inputValue(), password);
  assert.equal(await popup.locator('#save-url-2').inputValue(), website);
  assert.equal(await popup.getByLabel('URI match detection', { exact: true }).nth(1).inputValue(), '3');
  assert.equal(await popup.locator('#save-folder').inputValue(), folderId[0]);
  assert.equal(await popup.getByLabel('Linked to', { exact: true }).inputValue(), '101');
  await popup.getByText('Authenticator, notes and security', { exact: true }).click();
  await popup.locator('#save-totp').fill('!');
  await popup.getByRole('button', { name: 'Save', exact: true }).click();
  await popup.locator('form .err').filter({ hasText: 'Bad TOTP secret' }).waitFor();
  assert.equal((await readVault()).find(item => item.id === legacy.id).totp, legacy.totp);
  await popup.getByRole('button', { name: 'Cancel', exact: true }).click();

  // A second client advances the server revision while this form stays open.
  await openEditor(initial.name);
  await new Promise(resolve => setTimeout(resolve, Math.max(0, nextRevisionAt - performance.now())));
  await requireReprompt(latest);
  await popup.getByLabel('Username', { exact: true }).fill('stale-overwrite');
  await popup.getByRole('button', { name: 'Save', exact: true }).click();
  await popup.locator('form .err').filter({ hasText: 'Login changed elsewhere' }).waitFor({ timeout: 5000 });
  const newer = (await readVault()).find(item => item.id === initial.id);
  assert.equal(newer.username, latest.username);
  assert.equal(newer.reprompt, true);
  console.log('Chromium login edits handle empty/stale write responses and preserve concurrent server changes');
  return retained;
}

async function checkEmbeddedLogin(context, worker, loginOrigin, loginForm, username, password) {
  await context.route(loginOrigin + '/embedded', route => route.fulfill({ contentType: 'text/html', body: loginForm }));
  const page = await context.newPage();
  try {
    for (const portal of ['https://frame-host.example.test/', loginOrigin + '/challenge']) {
      await context.route(portal, route => route.fulfill({ contentType: 'text/html',
        body: '<form><input id="outer" autocomplete="one-time-code"></form><iframe src="' + loginOrigin + '/embedded"></iframe>' }));
      await page.goto(portal);
      await page.bringToFront();
      const frame = page.frameLocator('iframe');
      await frame.locator('#user').waitFor();
      await page.locator('#outer').focus();
      // A background extension page uses the same active-tab lookup as the toolbar popup.
      const opened = context.waitForEvent('page');
      await worker.evaluate(() => chrome.tabs.create({ active: false, url: chrome.runtime.getURL('popup.html') }));
      const popup = await opened;
      try {
        await popup.getByRole('region', { name: 'Autofill suggestions', exact: true }).getByRole('button', { name: 'Fill', exact: true }).click();
        if (!popup.isClosed()) await popup.waitForEvent('close', { timeout: 10000 });
        assert.equal(await frame.locator('#pass').inputValue(), password);
        assert.equal(await frame.locator('#user').inputValue(), username);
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
      await review.goto(new URL('popup.html', worker.url()).href);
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
    await reopened.goto(new URL('popup.html', worker.url()).href);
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
    await vaultPage.goto(new URL('popup.html', worker.url()).href);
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
    await checkWebsitePasskey(context, masterPassword);
    const sendPopup = await context.newPage();
    await sendPopup.goto(new URL('popup.html', worker.url()).href);
    await sendPopup.locator('#search').waitFor();
    await sendBrowserChecks(sendPopup, { secondEmail, masterPassword });
    await checkVaultTransfer(sendPopup, { email, secondEmail, masterPassword, readVault });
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
