import assert from 'node:assert/strict';
import { items, openSitePopup, region, seedLogins } from './fixtures.mjs';

const studio = items.find(item => item.id === 'studio');
const form = `<form>
  <input id="decoy-user" autocomplete="username">
  <input id="decoy-pass" type="password" autocomplete="current-password">
  <input id="u" type="text" name="studio-private-a">
  <input id="p" type="password" name="studio-private-b">
  <button>Sign in</button>
</form>`;

export async function checkFieldMenus(context, worker) {
  // Updating an unknown native menu ID rejects. Do not change the registered contexts.
  assert.ok(await worker.evaluate(async () => {
    for (const id of ['fieldMarkUsername', 'fieldMarkPassword', 'fieldMarkClear']) {
      await chrome.contextMenus.update(id, {});
    }
    return chrome.contextMenus.onClicked.hasListeners();
  }));
  const previous = await worker.evaluate(async () => {
    const settings = await chrome.storage.local.get(['autoFill', 'used']);
    const keys = Object.keys(await chrome.storage.sync.get(null));
    await chrome.storage.local.set({ autoFill: false });
    return { settings, keys };
  });
  const rules = () => worker.evaluate(async keys => Object.entries(await chrome.storage.sync.get(null))
    .filter(([key]) => key.startsWith('fieldRule:') && !keys.includes(key)), previous.keys);
  const site = await context.newPage();
  const url = studio.uris[0];
  const next = url + '?session=private-query';
  await site.route('**/*', route => [url, next].includes(route.request().url())
    ? route.fulfill({ contentType: 'text/html', body: form }) : route.abort());
  let control;
  try {
    await site.goto(url);
    control = await openSitePopup(context, worker);
    // The preceding autofill test leaves the Studio entry behind a master-password prompt.
    await control.evaluate(seedLogins, { entries: items });
    // Playwright cannot select native menu items, and MV3 workers disallow import().
    // Run the registered handler from an inactive extension page against the real tab.
    const choose = menuItemId => control.evaluate(async info => {
      const { handleFieldMenu } = await import('/background/field-menus.js');
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab.url !== info.pageUrl) throw new Error('Expected the Studio fixture tab to remain active');
      await handleFieldMenu(info, tab);
    }, { menuItemId, pageUrl: site.url(), frameId: 0, editable: true });
    const mark = async (selector, menuItemId) => {
      await site.locator(selector).click({ button: 'right' });
      await site.locator('button').focus(); // The right-click target must survive a focus change.
      await choose(menuItemId);
    };
    const values = () => site.locator('input').evaluateAll(inputs => inputs.map(input => input.value));
    const shortcut = () => control.evaluate(async () => {
      const { handleAutofillCommand } = await import('/background/autofill.js');
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      await handleAutofillCommand('autofill', tab);
    });
    const fill = async expected => {
      const popup = await openSitePopup(context, worker);
      const suggestions = region(popup, 'Autofill suggestions');
      await suggestions.getByText(studio.username, { exact: true }).waitFor();
      const button = suggestions.getByRole('button', { name: 'Fill', exact: true });
      await Promise.all([popup.waitForEvent('close'), button.click()]);
      assert.deepEqual(await values(), expected);
    };

    await site.locator('#decoy-user').dispatchEvent('contextmenu');
    await choose('fieldMarkUsername');
    assert.deepEqual(await rules(), [], 'a synthetic context menu cannot mark a field');
    await mark('#u', 'fieldMarkPassword');
    await mark('#p', 'fieldMarkUsername');
    assert.deepEqual(await rules(), [], 'passwords cannot be redirected into clear text');
    await mark('#u', 'fieldMarkUsername');
    await fill(['', '', studio.username, '']);
    await mark('#p', 'fieldMarkPassword');
    const saved = await rules();
    assert.equal(saved.length, 1);
    const [[key, rule]] = saved;
    assert.match(key, /^fieldRule:[\w-]{22}$/);
    assert.deepEqual(Object.keys(rule).sort(), ['password', 'username']);
    for (const hash of Object.values(rule)) assert.match(hash, /^[\w-]{43}$/);
    for (const text of ['studio.sample.test', 'studio-private', studio.username, studio.password]) {
      assert.ok(!JSON.stringify(saved).includes(text), 'synced rules omit URLs, field names and credentials');
    }
    await site.goto(next);
    await worker.evaluate(() => chrome.storage.local.set({ autoFill: true }));
    assert.equal(await worker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const [frame] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: async () => {
        const login = await chrome.runtime.sendMessage({ bwliteAuto: { href: location.href, kind: 'login' } });
        return login === null;
      } });
      return frame.result;
    }), true, 'assigned fields require an explicit fill');
    await worker.evaluate(() => chrome.storage.local.set({ autoFill: false }));
    await fill(['', '', studio.username, studio.password]);
    await site.reload();
    await site.locator('#u').click();
    await site.locator('[data-bwlite-menu="login"]').click({ position: { x: 12, y: 10 } });
    await site.waitForFunction(() => document.getElementById('p').value !== '');
    assert.deepEqual(await values(), ['', '', studio.username, studio.password]);
    await site.reload();
    await shortcut();
    assert.deepEqual(await values(), ['', '', studio.username, studio.password]);

    // A valid match must not fall through to the recognized decoy fields.
    await site.reload();
    await site.locator('#p').evaluate(el => el.readOnly = true);
    await shortcut();
    assert.deepEqual(await values(), ['', '', '', '']);
    await site.locator('#p').evaluate(el => el.readOnly = false);
    await site.locator('#p').evaluate(el => el.after(el.cloneNode()));
    await shortcut();
    assert.deepEqual(await values(), ['', '', '', '', ''], 'a duplicate field must not receive a password');
    await site.reload();
    await site.locator('form').evaluate(form => form.action = 'https://unrelated.example.test/');
    await shortcut();
    assert.deepEqual(await values(), ['', '', '', '']);

    await site.reload();
    await site.locator('#u').evaluate(el => el.addEventListener('input', () => {
      const password = document.getElementById('p');
      password.replaceWith(password.cloneNode());
    }));
    await shortcut();
    assert.deepEqual(await values(), ['', '', studio.username, ''], 'do not write to a replacement password node');
    await site.reload();
    await mark('#p', 'fieldMarkClear');
    assert.deepEqual(await rules(), [], 'the same rule can be cleared with a different query');
    await fill([studio.username, studio.password, '', '']);
  } finally {
    await control?.close();
    await site.close();
    const keys = (await rules()).map(([key]) => key);
    await worker.evaluate(async ({ keys, settings }) => {
      if (keys.length) await chrome.storage.sync.remove(keys);
      await chrome.storage.local.remove(['autoFill', 'used'].filter(key => !(key in settings)));
      await chrome.storage.local.set(settings);
    }, { keys, settings: previous.settings });
  }
}
