import assert from 'node:assert/strict';
import { seedVault } from '../generator-browser/fixtures.mjs';

export async function checkPopupResume(context, worker, url) {
  const control = await context.newPage();
  await control.goto(url);
  await seedVault(control);
  await control.evaluate(async () => {
    const { accounts } = await chrome.storage.local.get('accounts');
    // This fixture is already synced. A migration sync can redraw the vault while the editor opens.
    accounts[0].syncSchema = 1;
    accounts[0].tokens = { access: 'fixture.' + btoa('{"sub":"fixture","exp":4102444800,"client_id":"browser"}') + '.fixture' };
    await chrome.storage.local.set({ accounts, 'fixture:transfer': { policies: [] } });
  });
  const waitFor = selector => control.waitForFunction(s => chrome.extension.getViews({ type: 'popup' })[0]?.document.querySelector(s), selector);
  const click = selector => control.evaluate(s => chrome.extension.getViews({ type: 'popup' })[0].document.querySelector(s).click(), selector);
  const open = async selector => {
    await worker.evaluate(() => chrome.action.openPopup());
    await waitFor(selector);
  };
  const close = async () => {
    await control.evaluate(() => chrome.extension.getViews({ type: 'popup' })[0].close());
    await control.waitForFunction(() => !chrome.extension.getViews({ type: 'popup' }).length);
  };
  const fill = fields => control.evaluate(values => {
    const view = chrome.extension.getViews({ type: 'popup' })[0];
    for (const [selector, value] of Object.entries(values)) {
      const input = view.document.querySelector(selector);
      input.value = value;
      input.dispatchEvent(new view.Event('input', { bubbles: true }));
    }
  }, fields);
  const values = selectors => control.evaluate(selectors => {
    const doc = chrome.extension.getViews({ type: 'popup' })[0].document;
    return selectors.map(s => doc.querySelector(s)?.value);
  }, selectors);
  const newItem = async type => {
    await click('#vault-new');
    const option = `button[data-new-type="${type}"]:enabled`;
    await waitFor(option);
    await click(option);
    if (type === 'folder') return waitFor('#folder-name');
    await waitFor('#save-name');
    assert.deepEqual(await values(['#save-type']), [String(type)]);
  };
  try {
    const other = await context.newPage();
    await other.route('https://other.test/', route => route.fulfill({ contentType: 'text/html', body: 'Other site' }));
    await other.goto('https://other.test/');
    await open('#search');
    await fill({ '#search': 'fixture-member' });
    await close();
    await open('#search');
    assert.deepEqual(await values(['#search']), ['fixture-member'], 'reopening the toolbar in the same tab keeps the search');
    const [searchWindow] = await Promise.all([context.waitForEvent('page'), click('.open-in-window')]);
    await searchWindow.locator('#search').waitFor();
    assert.equal(await searchWindow.locator('#search').inputValue(), 'fixture-member');
    await searchWindow.locator('.login-account').waitFor();
    assert.equal(await searchWindow.locator('.login-fill').count(), 0);
    await searchWindow.close();
    await other.bringToFront();
    await open('#search');
    assert.deepEqual(await values(['#search']), ['fixture-member'], 'the detached search retains the original tab association');
    await close();
    await other.close();
    await control.bringToFront();
    await open('#search');
    assert.deepEqual(await values(['#search']), [''], 'a previous tab’s search cannot hide the new tab’s suggestions');
    await click('.nav-codes');
    await waitFor('#codes-search');
    await click('.codes-filter .vault-search-matchCase');
    await click('.codes-filter .vault-search-options .vault-search-regex');
    await fill({ '#codes-search': 'u:^example' });
    await close();
    await open('.nav-codes[aria-current=page]');
    assert.deepEqual(await values(['#codes-search']), ['u:^example'], 'the toolbar reopens Codes with its own search');
    await waitFor('.codes-filter .vault-search-matchCase[aria-pressed="true"]');
    await waitFor('.codes-filter .vault-search-options .vault-search-regex[aria-pressed="true"]');
    await click('.nav-settings');
    await click('#appearance-settings');
    await close();
    await open('#setting-theme');
    await click('.nav-vault');
    await waitFor('.vault-filter .vault-search-options .vault-search-regex[aria-pressed="false"]');
    await newItem('folder');
    await fill({ '#folder-name': 'Travel/Bookings' });
    await close();
    await open('#folder-name');
    assert.deepEqual(await values(['#folder-name']), ['Travel/Bookings']);
    await click('.editor-actions button[type=button]');
    await waitFor('#vault-new');
    await newItem(1);
    await click('.review-list:has(#save-url) > button');
    await waitFor('#save-url-2');
    const fields = { '#save-name': 'Unfinished login', '#save-password': 'draft fixture password', '#save-url-2': 'https://draft.example.test/', '#save-notes': 'unsaved note' };
    await fill(fields);
    await close();
    await open('#save-name');
    assert.deepEqual(await values(Object.keys(fields)), Object.values(fields), 'the toolbar popup resumes an unfinished login');
    assert.deepEqual(await values(['#save-type']), ['1']);
    const [detached] = await Promise.all([context.waitForEvent('page'), click('.open-in-window')]);
    await detached.waitForURL(url + '?popout=1');
    await detached.locator('#save-name').waitFor();
    assert.equal(await detached.locator('#save-password').inputValue(), fields['#save-password']);
    assert.equal(await detached.locator('#save-password').getAttribute('type'), 'password');
    assert.equal(await detached.locator('.open-in-window').count(), 0);
    assert.equal(await detached.evaluate(async () => (await chrome.windows.getCurrent()).type), 'popup');
    await control.waitForFunction(() => !chrome.extension.getViews({ type: 'popup' }).length);
    await detached.locator('#save-notes').fill('updated in independent window');
    await detached.close();
    await open('#save-name');
    assert.deepEqual(await values(['#save-notes']), ['updated in independent window']);
    await click('.editor-actions button[type=button]');
    await close();
    await open('#search');

    const createdId = crypto.randomUUID();
    await worker.evaluate(id => {
      const fetch = globalThis.fetch;
      globalThis.fetch = (url, options) => String(url) === 'https://vault.example.test/api/ciphers' && options.method === 'POST'
        ? Promise.resolve(Response.json({ ...JSON.parse(options.body), id, edit: true, creationDate: new Date().toISOString(), revisionDate: new Date().toISOString() }))
        : fetch(url, options);
    }, createdId);
    await newItem(1);
    await fill({ '#save-name': 'Saved from resumed draft', '#save-password': 'fixture value' });
    await close();
    await open('#save-name');
    await click('.editor-actions button[type=submit]');
    await close();
    await control.waitForFunction(async slot => (await chrome.storage.local.get(slot))[slot], 'fixture:c:' + createdId);
    await open('#search');
    assert.equal(await worker.evaluate(async () => (await chrome.storage.session.get('popupView')).popupView?.draft), undefined);

    await newItem(2);
    await fill({ '#save-name': 'Unfinished note', '#save-notes': 'typed draft' });
    await close();
    await open('#save-notes');
    assert.deepEqual(await values(['#save-type', '#save-name', '#save-notes']), ['2', 'Unfinished note', 'typed draft']);
    await close();
    await control.locator('.bar nav > button:last-child').click();
    await open('#unlock-form');
    assert.equal(await worker.evaluate(async () => (await chrome.storage.session.get('popupView')).popupView?.draft), undefined);
  } finally {
    await control.evaluate(() => chrome.extension.getViews({ type: 'popup' })[0]?.close());
    await control.close();
  }
}
