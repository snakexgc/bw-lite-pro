import assert from 'node:assert/strict';
import { popupUrl as extensionPopupUrl } from '../../platform/extension.js';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

test('the installed extension previews and fills the selected authenticator code on a website', async t => {
  const extension = fileURLToPath(new URL('../../', import.meta.url));
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true, locale: 'en-US',
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  t.after(() => context.close());
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const uri = 'https://verify.example.test/step';
  const secret = 'otpauth://totp/Example?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&digits=8&period=7';
  const setup = await context.newPage();
  await setup.goto(await worker.evaluate(extensionPopupUrl));
  await setup.locator('#login-code,button').first().waitFor();
  await setup.evaluate(async ({ uri, secret }) => {
    const bw = await import('/platform/bitwarden.js');
    const key = crypto.getRandomValues(new Uint8Array(64));
    const profile = { organizations: [], requireUriChecksums: false };
    const entries = [['Password only', uri], ['Re-prompt', uri, secret], ['Unrelated', 'https://another.test', secret], ['My authenticator', uri, secret]];
    const ciphers = await Promise.all(entries.map(async ([name, address, seed], i) => ({
      id: String(i), type: 1, name: await bw.encrypt(name, key), reprompt: i === 1 ? 1 : 0,
      login: { username: await bw.encrypt('Alice', key), password: await bw.encrypt('saved-password', key),
        totp: seed ? await bw.encrypt(seed, key) : null, uris: [{ uri: await bw.encrypt(address, key) }] },
    })));
    const list = (await bw.listVault({ profile, ciphers }, key)).map(item => ({ ...item, a: 'test' }));
    await chrome.storage.local.set({ accounts: [{ id: 'test', label: 'Test' }], autoFill: false, 'test:profile': profile,
      ...Object.fromEntries(ciphers.map(c => ['test:c:' + c.id, c])) });
    await chrome.storage.session.set({ 'test:key': bw.b64(key), 'test:summary8': JSON.stringify(list) });
  }, { uri, secret });
  await setup.close();
  const site = await context.newPage();
  await site.route(uri, route => route.fulfill({ contentType: 'text/html', body: '<form><input autocomplete=username value=untouched>' +
    '<input type=password value=unchanged><label>Authenticator code<input name=mfaCode></label></form>' }));
  await site.goto(uri);
  const input = site.locator('[name=mfaCode]');
  await input.click();
  const menu = site.locator('[data-bwlite-menu]');
  await menu.waitFor({ timeout: 4000 });
  const readPreview = () => worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const [result] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => {
      const host = document.querySelector('[data-bwlite-menu]');
      const root = host && chrome.dom.openOrClosedShadowRoot(host);
      const label = root?.querySelector('[data-code]')?.getAttribute('data-code');
      return { count: root?.querySelectorAll('button').length, label, text: root?.textContent,
        seconds: Number(root?.querySelector('time')?.textContent) };
    } });
    return result.result;
  });
  const preview = await readPreview();
  assert.equal(preview.count, 1);
  assert.match(preview.text, /My authenticator/);
  assert.match(preview.label, /^\d{4} \d{4}$/);
  assert.ok(preview.seconds >= 1 && preview.seconds <= 7);
  assert.equal(await input.inputValue(), '');
  assert.equal(await menu.evaluate(el => el.shadowRoot), null);
  assert.equal(await site.evaluate(code => window.find(code), preview.label), false, 'the page cannot search for displayed code digits');
  await site.waitForTimeout(preview.seconds * 1000 + 250);
  assert.notEqual((await readPreview()).label, preview.label, 'the open preview rolls over with the entry period');
  const before = Date.now();
  await menu.click({ position: { x: 10, y: 10 } });
  await site.waitForFunction(() => /^\d{8}$/.test(document.querySelector('[name=mfaCode]').value));
  const bw = await import('../../platform/bitwarden.js');
  const valid = await Promise.all([before, Date.now()].map(now => bw.totp(secret, now)));
  assert.ok(valid.map(v => v.code).includes(await input.inputValue()));
  assert.deepEqual(await site.locator('input').evaluateAll(inputs => inputs.slice(0, 2).map(el => el.value)), ['untouched', 'unchanged']);
  await input.fill('');
  await input.click();
  await menu.evaluate(el => el.style.opacity = '0');
  await menu.click({ position: { x: 10, y: 10 }, force: true });
  await menu.waitFor({ state: 'detached' });
  assert.equal(await input.inputValue(), '', 'clicking an invisible suggestion does not fill');
  await site.locator('form').evaluate(form => {
    form.innerHTML = '<fieldset><legend>Verification code</legend>' + '<input maxlength=1 inputmode=numeric>'.repeat(8) + '</fieldset>';
    form.addEventListener('input', e => { e.target.dataset.inputEvents = String(Number(e.target.dataset.inputEvents || 0) + 1); });
  });
  const boxes = site.locator('fieldset input');
  await boxes.nth(3).click();
  await menu.waitFor();
  const keyboardStart = Date.now();
  await boxes.nth(3).press('ArrowDown');
  await boxes.nth(3).press('Enter');
  await site.waitForFunction(() => [...document.querySelectorAll('fieldset input')].every(el => el.value.length === 1));
  const digits = await boxes.evaluateAll(els => els.map(el => el.value).join(''));
  const expected = await Promise.all([keyboardStart, Date.now()].map(now => bw.totp(secret, now)));
  assert.ok(expected.some(v => v.code === digits));
  assert.ok(await boxes.evaluateAll(els => els.every(el => el.dataset.inputEvents === '1')));
  await boxes.nth(3).click();
  await menu.waitFor();
  await worker.evaluate(() => chrome.storage.session.remove('test:key'));
  await menu.waitFor({ state: 'detached', timeout: 3000 });
});
