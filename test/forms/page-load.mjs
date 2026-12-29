import assert from 'node:assert/strict';
import { popupUrl as extensionPopupUrl } from '../../platform/extension.js';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { current, fixture, signup } from './fixture.mjs';

test('page-load URI settings drive the form filler, while a no-form signup requires an explicit selection', async t => {
  const extension = fileURLToPath(new URL('../../', import.meta.url));
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true, locale: 'en-US', env: { ...process.env, LANGUAGE: 'en_US' },
    args: ['--lang=en-US', `--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  t.after(() => context.close());
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const origin = 'https://registration.example.test';
  const savedUri = 'http://registration.example.test/sign-in/?source=vault';
  const setup = await context.newPage();
  await setup.goto(await worker.evaluate(extensionPopupUrl));
  // Let the first-run popup finish initializing storage before installing the fixture.
  await setup.getByRole('button', { name: 'Log in', exact: true }).waitFor();
  await setup.evaluate(async uri => {
    const bw = await import('/platform/bitwarden.js');
    const key = crypto.getRandomValues(new Uint8Array(64));
    const item = { id: 'one', a: 'test', name: 'Example account', username: 'Alice@example.test', password: 'saved-password',
      totp: 'JBSWY3DPEHPK3PXP', uris: [uri] };
    await chrome.storage.local.set({ accounts: [{ id: 'test', email: 'fixture@example.test', label: 'Fixture',
      server: 'https://vault.example.test', lastSync: Date.now() }], autoFill: true,
      'test:c:one': { id: item.id, type: 1, name: await bw.encrypt(item.name, key),
        login: { username: await bw.encrypt(item.username, key), password: await bw.encrypt(item.password, key),
          totp: await bw.encrypt(item.totp, key), uris: [{ uri: await bw.encrypt(uri, key) }], autofillOnPageLoad: false } } });
    const legacySummary = { ...bw.toVaultSummary(item), autofillDisabled: true };
    await chrome.storage.session.set({ 'test:key': bw.b64(key), 'test:summary8': JSON.stringify([legacySummary]) });
  }, savedUri);
  await setup.close();
  await context.route(url => url.protocol === 'https:' && ['registration.example.test', 'accounts.example.test'].includes(url.hostname),
    route => route.fulfill({ contentType: 'text/html; charset=utf-8',
    body: route.request().url().endsWith('/sign-up/') ? signup : '<form><input autocomplete="username">' + current + '<button>Sign in</button></form>' }));
  const site = await context.newPage();
  await site.goto(origin + '/sign-in/');
  await site.waitForFunction(() => document.querySelector('#password').value === 'saved-password');
  for (const action of ['popup', 'menu']) {
    await site.goto(origin + '/sign-up/');
    await site.waitForTimeout(200); // The same vault and origin automatically filled /sign-in/.
    assert.equal(await site.locator('#email').inputValue(), '');
    assert.equal(await site.locator('#password').inputValue(), '');
    await site.locator('#invite_code').fill('invitation');
    // Record writes in the isolated world so the test never touches the host clipboard.
    await worker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => {
        navigator.clipboard.writeText = async () => { document.documentElement.dataset.clipboardWritten = 'yes'; };
      } });
    });
    if (action === 'popup') {
      const opened = context.waitForEvent('page');
      await worker.evaluate(() => chrome.tabs.create({ active: false, url: chrome.runtime.getURL(chrome.runtime.getManifest().action.default_popup) }));
      const popup = await opened;
      const suggestions = popup.getByRole('region', { name: 'Autofill suggestions', exact: true });
      await suggestions.waitFor();
      await popup.evaluate(() => { navigator.clipboard.writeText = async () => chrome.storage.session.set({ popupClipboardWritten: true }); });
      await Promise.all([popup.waitForEvent('close'), suggestions.getByRole('button', { name: 'Fill', exact: true }).click()]);
    } else {
      await site.locator('#agree').uncheck();
      await site.locator('#password').click();
      // A real pointer event selects the sole login in the extension's closed shadow root.
      await site.locator('[data-bwlite-menu]').click({ position: { x: 12, y: 10 } });
    }
    await site.waitForFunction(() => document.querySelector('#password').value === 'saved-password');
    assert.equal(await site.locator('#email').inputValue(), 'Alice@example.test');
    assert.equal(await site.locator('#invite_code').inputValue(), 'invitation');
    assert.equal(await site.locator('#agree').isChecked(), action === 'popup');
    assert.equal(await site.locator('html').getAttribute('data-clipboard-written'), null, 'registration does not copy a TOTP from the page');
    assert.equal(await worker.evaluate(async () => (await chrome.storage.session.get('popupClipboardWritten')).popupClipboardWritten),
      undefined, 'registration does not copy a TOTP from the popup');
  }
  const settings = await context.newPage();
  await settings.goto(await worker.evaluate(extensionPopupUrl));
  await settings.getByRole('button', { name: 'Settings', exact: true }).click();
  await settings.locator('#autofill-settings').click();
  const match = settings.getByRole('combobox', { name: 'Default URI match detection', exact: true });
  for (const [mode, target] of [['domain', 'https://accounts.example.test/sign-in/'],
    ['hostname', 'https://registration.example.test:8443/sign-in/'], ['hostPath', origin + '/sign-in/?return=%2F#form']]) {
    await match.selectOption(mode);
    await match.and(settings.locator(':enabled')).waitFor();
    await site.bringToFront();
    await site.goto(target);
    await site.waitForFunction(() => document.querySelector('#password').value === 'saved-password');
    assert.equal(await site.locator('[autocomplete="username"]').inputValue(), 'Alice@example.test');
  }

  const automatic = settings.getByRole('checkbox', { name: 'Automatically fill a single matching login on HTTPS pages', exact: true });
  await automatic.uncheck();
  await automatic.and(settings.locator(':enabled')).waitFor();
  assert.equal(await settings.evaluate(async () => (await chrome.storage.local.get('autoFill')).autoFill), false);
  await site.bringToFront();
  await site.goto(origin + '/sign-in/');
  await site.waitForTimeout(200); // This same form filled before the setting was turned off.
  assert.equal(await site.locator('#password').inputValue(), '');

  await settings.evaluate(async savedUri => {
    const bw = await import('/platform/bitwarden.js');
    const stored = await chrome.storage.session.get(['test:key', 'test:summary8']);
    const key = bw.unb64(stored['test:key']);
    const recent = { id: 'recent', a: 'test', name: 'Recent account', username: 'recent@example.test',
      password: 'recent-password', uris: [savedUri] };
    await chrome.storage.local.set({ used: { 'test:recent': Date.now() },
      'test:c:recent': { id: recent.id, type: 1, name: await bw.encrypt(recent.name, key),
        login: { username: await bw.encrypt(recent.username, key), password: await bw.encrypt(recent.password, key),
          uris: [{ uri: await bw.encrypt(savedUri, key) }] } } });
    await chrome.storage.session.set({ 'test:summary8': JSON.stringify([
      ...JSON.parse(stored['test:summary8']), bw.toVaultSummary(recent),
    ]) });
  }, savedUri);
  await site.bringToFront();
  await site.goto(origin + '/sign-in/');
  const username = site.locator('[autocomplete="username"]');
  await username.click();
  const menu = site.locator('[data-bwlite-menu]');
  const oldMenu = await menu.elementHandle();
  await username.fill('Alice@example.test');
  await site.waitForFunction(el => !el.isConnected, oldMenu);
  const cdp = await context.newCDPSession(site);
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
  const host = root.children.find(node => node.nodeName === 'HTML').children.find(node => node.attributes?.includes('data-bwlite-menu'));
  const [shadow] = host.shadowRoots;
  assert.equal(shadow.shadowRootType, 'closed');
  const cards = shadow.children.find(node => node.nodeName === 'DIV').children;
  assert.deepEqual(cards.map(card => card.children.map(node => node.children[0].nodeValue)), [
    ['Alice@example.test', savedUri], ['recent@example.test', savedUri],
  ], 'each matching account has its own card with the complete saved URI');
  for (const card of cards) {
    const { computedStyle } = await cdp.send('CSS.getComputedStyleForNode', { nodeId: card.nodeId });
    const styles = Object.fromEntries(computedStyle.map(({ name, value }) => [name, value]));
    assert.equal(styles['border-top-width'], '1px');
    assert.equal(styles['border-top-left-radius'], '8px');
  }
  await cdp.detach();
  await menu.click({ position: { x: 12, y: 10 } });
  await site.waitForFunction(() => document.querySelector('#password').value !== '');
  assert.equal(await site.locator('#password').inputValue(), 'saved-password', 'typing the username moves that account to the first row');

  await worker.evaluate(() => chrome.storage.local.set({ autoFillMatch: 'domain' }));
  await site.goto('https://accounts.example.test/sign-in/');
  await username.click();
  await menu.waitFor();
  await worker.evaluate(() => chrome.storage.local.set({ autoFillMatch: 'host' }));
  await menu.waitFor({ state: 'detached' });
  assert.equal(await site.locator('#password').inputValue(), '', 'narrowing to Host dismisses the sibling-domain menu without filling');
});

test('field suggestions wrap full URLs and preserve website Enter handling until a passkey or OTP is selected', async t => {
  const page = await fixture(t, '<style>input{box-sizing:border-box;width:min(400px,90vw)}</style>' +
    '<form><input id="user" autocomplete="username webauthn">' + current + '<button>Sign in</button></form>', '/login');
  const uri = 'https://forms.example.test/login?returnTo=' + 'saved-path/'.repeat(38) + '#account';
  await page.evaluate(uri => {
    const attach = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function(options) {
      const shadow = attach.call(this, options);
      if (this.hasAttribute('data-bwlite-menu')) window.observedMenu = shadow;
      return shadow;
    };
    window.bwliteHasPendingPasskey = () => window.pendingPasskey === true;
    window.bwlitePasskeyChoices = async () => window.pendingPasskey
      ? [{ username: 'same@example.test', name: 'Team key', credential: 'fixture' }] : [];
    window.bwliteChoosePasskey = entry => { window.chosenPasskey = entry.credential; };
    const rows = [{ k: 'first', username: 'same@example.test', uri }, { k: 'last', username: 'last@example.test', uri }];
    chrome.runtime.sendMessage = async message => {
      if (message.bwliteMenu) return message.otp ? rows.map((row, i) => {
        const period = i ? 30 : 86400;
        return { ...row, code: '123456', expires: Math.floor(Date.now() / 1000) + period, period };
      }) : rows;
      if (message.bwliteFillKey) { window.filled = message.bwliteFillKey; return { code: '123456' }; }
    };
    window.submits = 0;
    document.querySelector('form').addEventListener('submit', () => { window.submits++; });
  }, uri);
  const input = page.locator('#user'), menu = page.locator('[data-bwlite-menu]');
  for (const size of [{ width: 550, height: 200 }, { width: 246, height: 520 }]) {
    await page.setViewportSize(size);
    await input.click();
    await menu.waitFor();
    const view = await page.evaluate(() => {
      const buttons = [...observedMenu.querySelectorAll('button')], box = buttons[0].parentElement;
      return { last: buttons.at(-1).querySelector('small').textContent, overflow: box.scrollWidth > box.clientWidth,
        gap: buttons[1].getBoundingClientRect().top - buttons[0].getBoundingClientRect().bottom };
    });
    assert.deepEqual(view, { last: uri, overflow: false, gap: 0 });
    const submits = await page.evaluate(() => window.submits);
    await input.press('ArrowDown');
    await input.press('Enter');
    assert.equal(await page.evaluate(() => window.submits), submits + 1, 'ordinary account suggestions leave Enter to the website');
    assert.equal(await input.evaluate(node => node === document.activeElement), true);
    assert.equal(await page.evaluate(() => window.filled ?? window.chosenPasskey), undefined);
    await page.evaluate(() => { window.pendingPasskey = true; bwliteRefreshPasskeys(); });
    await page.locator('[data-bwlite-menu]:popover-open').waitFor();
    await menu.click({ position: { x: 12, y: 10 } });
    assert.equal(await page.evaluate(() => window.chosenPasskey), 'fixture');
    await page.evaluate(() => { window.chosenPasskey = undefined; window.pendingPasskey = false; });
    await input.click();
    await menu.waitFor();
    await input.press('Escape');
    await menu.waitFor({ state: 'detached' });
    assert.equal(await input.evaluate(node => node === document.activeElement), true);
  }
  await page.locator('form').evaluate(form => {
    document.documentElement.dir = 'rtl';
    form.innerHTML = '<label>Verification code<input autocomplete="one-time-code" maxlength="6"></label>';
  });
  await page.setViewportSize({ width: 246, height: 178 });
  const otp = page.locator('[autocomplete=one-time-code]');
  await otp.click();
  await menu.waitFor();
  const layout = await page.evaluate(() => [...observedMenu.querySelectorAll('.otp')].map(line => {
    const digits = line.querySelector('[data-code]'), code = digits.getBoundingClientRect();
    const time = line.querySelector('time'), clock = time.getBoundingClientRect();
    return { direction: getComputedStyle(digits).direction, left: clock.left, radius: getComputedStyle(time).borderRadius,
      centered: Math.abs(code.top + code.height / 2 - clock.top - clock.height / 2) < 0.5 };
  }));
  assert.equal(layout.length, 2);
  assert.ok(layout.every(row => row.radius === '8px'), 'wide countdowns use the same corner radius as account cards');
  assert.ok(layout.every(row => row.direction === 'ltr' && row.centered), 'an RTL page must not reverse the code groups or shift their centers');
  assert.ok(Math.abs(layout[0].left - layout[1].left) < 0.5, 'short and long countdowns share one column');
  await otp.press('ArrowUp');
  const selected = await page.evaluate(() => {
    const row = observedMenu.querySelector('[aria-selected=true]');
    return { username: row.querySelector('b').textContent, scroll: row.parentElement.scrollTop,
      codeBeforeUrl: row.querySelector('.otp').nextElementSibling?.textContent };
  });
  assert.equal(selected.username, 'last@example.test');
  assert.equal(selected.codeBeforeUrl, uri, 'the code and countdown are visible ahead of a long URL on a short page');
  assert.ok(selected.scroll > 0);
  await otp.press('Enter');
  await page.waitForFunction(() => window.filled === 'last');
  assert.equal(await otp.inputValue(), '123456');
  assert.equal(await otp.evaluate(node => node === document.activeElement), true);
});
