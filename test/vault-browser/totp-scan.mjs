import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { items, login, openSitePopup, seedLogins } from './fixtures.mjs';

const seed = 'JBSWY3DPEHPK3PXP';
const setup = 'https://qr.example.test/setup';
const studio = items.find(item => item.id === 'studio');
const multiple = 'https://accounts.example.test/setup?return=private-query#private-fragment';
const exact = 'https://multiple.example.test/setup';
const configured = 'https://configured.example.test/setup';

async function checkPickerLayout(page) {
  const size = page.viewportSize();
  const search = page.locator('#totp-search');
  await search.fill('example.test'); // Include enough logins to scroll even in the taller popup.
  let previous;
  for (const height of [460, 600]) {
    await page.setViewportSize({ ...size, height });
    const layout = await page.locator('#totp-results').evaluate(list => {
      const rect = id => document.getElementById(id).getBoundingClientRect();
      const results = list.getBoundingClientRect(), create = rect('totp-new'), hint = rect('totp-new-hint');
      const cancel = rect('totp-cancel');
      return {
        height: results.height, scrollable: list.scrollHeight > list.clientHeight,
        gap: create.top - results.bottom, bottom: innerHeight - cancel.bottom,
        grouped: hint.top >= results.bottom && hint.bottom <= cancel.top && create.bottom <= cancel.top,
      };
    });
    assert.ok(layout.scrollable && layout.grouped);
    assert.ok(layout.gap >= 0 && layout.gap <= 24 && layout.bottom >= 0 && layout.bottom <= 24,
      'the login list reaches the bottom actions and Cancel stays in view');
    if (previous) assert.ok(Math.abs((height - layout.height) - previous) <= 1, 'only the login list grows on resize');
    previous = height - layout.height;
  }
  await page.setViewportSize(size);
  await search.clear();
}

async function checkBinding(scan, url) {
  const selected = scan.locator('#totp-selected');
  const save = scan.locator('#totp-add-form [type=submit]');
  const search = scan.locator('#totp-search');
  const results = scan.locator('#totp-results button');
  const expectSelected = async (id, account) => {
    await selected.waitFor();
    assert.equal(await selected.getAttribute('data-id'), id);
    assert.equal(await selected.getAttribute('data-account'), account);
    assert.ok(await save.isVisible());
    assert.ok(await save.evaluate(button => button.getBoundingClientRect().bottom <= innerHeight),
      'the link action remains in view with a code preview and a selected login');
    assert.ok(await scan.locator('#totp-new-hint').isHidden());
  };
  if (url === exact) {
    // Two logins share this site, but only one username matches the QR label.
    await expectSelected('alice', 'personal');
    return;
  }
  if (url === studio.uris[0]) {
    // The only site match is in a different vault from the default.
    await expectSelected(studio.id, studio.a);
    await scan.locator('#totp-change').click();
    await search.fill(items[0].username);
    await scan.locator('#totp-results button[data-id="work"][data-account="personal"]').click();
    await expectSelected('work', 'personal');
    return;
  }
  assert.ok(await selected.isHidden(), 'ambiguous and configured logins must not be chosen automatically');
  assert.ok(await save.isHidden());
  assert.ok(await scan.locator('#totp-new-hint').isVisible());
  assert.ok(await scan.locator('#edit-login').isHidden());
  if (url === configured) {
    await search.fill('configured.example.test');
    assert.ok(await results.filter({ hasText: 'Configured login' }).isDisabled());
    return;
  }
  assert.equal(url, multiple);
  const suggestions = await results.evaluateAll(rows => rows.map(row => row.dataset.id));
  for (const id of ['work', 'admin', 'shared']) assert.ok(suggestions.includes(id));
  await search.fill('unrelated.invalid');
  await search.press('Enter');
  assert.equal(await scan.locator('#totp-error').innerText(), '');
  assert.ok(await scan.locator('#totp-new-hint').isVisible());
  assert.ok(await save.isHidden(), 'an empty result cannot silently submit a new item');
  await scan.locator('#totp-new').click();
  const editor = scan.locator('#edit-login');
  await editor.waitFor();
  assert.equal(await editor.locator('#save-type').inputValue(), '1');
  assert.ok(await editor.locator('#save-type').isDisabled(), 'only a login can store the setup key');
  const name = editor.locator('#save-name');
  const username = editor.locator('#save-username');
  assert.equal(await name.inputValue(), 'Example');
  assert.equal(await username.inputValue(), 'alice');
  assert.equal(await editor.locator('#save-totp').inputValue(), seed);
  assert.equal(await editor.locator('#save-totp').getAttribute('type'), 'password');
  assert.equal(await editor.locator('#save-url').inputValue(), 'https://accounts.example.test/setup',
    'new logins keep the source path and omit private queries and fragments');
  await editor.locator('#save-account').selectOption('team');
  await editor.locator('#save-password').fill('Fixture password');
  await editor.locator('#save-notes').fill('Fixture notes');
  await editor.locator('#save-url').fill('https://custom.example.test/login');
  await editor.getByRole('button', { name: 'Cancel', exact: true }).click();
  await search.waitFor();
  assert.equal(await search.inputValue(), 'unrelated.invalid');
  assert.equal(await scan.locator('#totp-key').inputValue(), seed);
  assert.equal(await scan.locator('.totp-source').innerText(), 'Example · alice');
  assert.ok(await save.isHidden());
  await scan.locator('#totp-key').fill('otpauth://totp/Mail:bob?secret=' + seed);
  assert.equal(await scan.locator('.totp-source').innerText(), 'Mail · bob');
  await scan.locator('#totp-new').click();
  assert.equal(await name.inputValue(), 'Mail');
  assert.equal(await username.inputValue(), 'bob');
  await editor.getByRole('button', { name: 'Cancel', exact: true }).click();
  await search.waitFor();
}

export async function checkTotpScan(context, worker, popupUrl, saveImage) {
  // Chromium rejects an update if the extension has no native menu with this ID.
  await worker.evaluate(() => chrome.contextMenus.update('scanTotpQr', {}));
  const vaultSnapshot = () => worker.evaluate(() => chrome.storage.local.get([
    'personal:ids', 'team:ids', 'personal:index8', 'team:index8',
  ]));
  const png = readFileSync(new URL('../fixtures/totp-qr.png', import.meta.url));
  const site = await context.newPage();
  let control;
  try {
    const scenarios = saveImage ? [['image', setup]] : [
      ['image', studio.uris[0]], ['image', exact], ['canvas', multiple], ['invalid', setup], ['background', configured],
    ];
    await site.route('**/*', route => {
      const url = route.request().url();
      if (new URL(url).pathname === '/totp.png') return route.fulfill({ contentType: 'image/png', body: png });
      if (!scenarios.some(([, page]) => page.split('#')[0] === url)) return route.abort();
      return route.fulfill({ contentType: 'text/html', body:
        '<img src="/totp.png"><canvas hidden width="360" height="360"></canvas>' });
    });
    control = await openSitePopup(context, worker);
    if (!saveImage) await control.evaluate(seedLogins, { entries: [
      ...items,
      { ...login, id: 'other', username: 'other', uris: [exact] },
      { ...login, id: 'alice', username: 'alice', uris: [exact] },
      { ...login, id: 'configured', name: 'Configured login', username: 'alice', uris: [configured], totp: seed },
    ] });
    const before = await vaultSnapshot();
    // The simulated click runs here, so its single-use tickets also live here.
    await control.evaluate(async () => {
      const { deliverTotpScan } = await import('/background/totp-scan.js');
      chrome.runtime.onMessage.addListener(deliverTotpScan);
    });

    for (const [kind, pageUrl] of scenarios) {
      await site.bringToFront();
      await site.goto(pageUrl);
      await site.locator('img').evaluate(image => image.decode());
      if (pageUrl === studio.uris[0]) {
        // The ordinary Codes tab should make the same recommendation without a QR label.
        const manual = await openSitePopup(context, worker);
        try {
          await manual.locator('.nav-codes').click();
          await manual.locator('#codes-add').click();
          await manual.locator('#totp-selected[data-id="studio"][data-account="team"]').waitFor();
          assert.equal(await manual.locator('#totp-key').inputValue(), '');
          await manual.locator('#totp-change').click();
          await checkPickerLayout(manual);
          await manual.locator('#totp-key').fill(seed);
          await manual.locator('#totp-new').click();
          assert.equal(await manual.locator('#save-name').inputValue(), 'studio.sample.test');
          assert.equal(await manual.locator('#save-url').inputValue(), studio.uris[0]);
          assert.equal(await manual.locator('#save-totp').inputValue(), seed);
        } finally { await manual.close(); }
      }
      const srcUrl = new URL('/totp.png', pageUrl).href;
      if (kind === 'background') {
        await site.evaluate(() => {
          const div = document.createElement('div');
          div.style.cssText = 'margin: 80px 0 0 47px; width: 260px; height: 260px; background: url(/totp.png) center/cover';
          document.body.replaceChildren(div);
        });
        // Simulating a menu selection does not grant activeTab. Supply the
        // raster of this actual page to test the visible-area crop and decoder.
        const screenshot = await site.screenshot({ type: 'png' });
        await control.evaluate(png => { chrome.tabs.captureVisibleTab = async () => png; },
          'data:image/png;base64,' + screenshot.toString('base64'));
      } else if (kind !== 'image') await site.locator('canvas').evaluate((canvas, valid) => {
        const image = document.querySelector('img');
        image.hidden = true;
        canvas.hidden = false;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = 'white';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        if (valid) ctx.drawImage(image, 0, 0);
      }, kind === 'canvas');
      await site.locator(kind === 'image' ? 'img' : kind === 'background' ? 'body > div' : 'canvas').click({ button: 'right' });

      // Playwright delivers the trusted click. Invoke the native menu callback
      // from the inactive extension page because the browser menu is outside the DOM.
      const [scan] = await Promise.all([context.waitForEvent('page'), control.evaluate(async info => {
        const { handleQrMenu } = await import('/background/totp-scan.js');
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab.url !== info.pageUrl) throw Error('Expected the QR fixture to remain active');
        await handleQrMenu(info, tab);
      }, { menuItemId: 'scanTotpQr', pageUrl, frameId: 0, editable: false,
        ...(kind === 'image' ? { mediaType: 'image', srcUrl } : {}) })]);
      try {
        await scan.locator('#totp-add-form').waitFor();
        assert.ok(scan.url().startsWith(popupUrl));
        assert.equal(await scan.evaluate(async () => (await chrome.windows.getCurrent()).type), 'popup');
        const key = scan.locator('#totp-key');
        assert.equal(await key.getAttribute('type'), 'password');
        if (kind === 'invalid') {
          await scan.locator('#totp-error').filter({ hasText: /\S/ }).waitFor();
          assert.equal(await key.inputValue(), '');
        } else {
          await scan.locator('.totp-preview').filter({ hasText: /\d{3}\s?\d{3}/ }).waitFor();
          assert.ok((await key.inputValue()).includes(seed));
          assert.equal(await scan.locator('.totp-source').innerText(), 'Example · alice');
          if (!saveImage) await checkBinding(scan, pageUrl);
        }
        const state = await worker.evaluate(async () => JSON.stringify([
          await chrome.storage.sync.get(null), await chrome.storage.session.get('popupView'),
        ]));
        assert.ok(!scan.url().includes(seed) && !state.includes(seed), 'QR secrets must stay out of URLs, sync and popup drafts');
        if (saveImage) await saveImage(scan);
        else await scan.locator('#totp-cancel').click();
        await scan.locator('#codes-search').waitFor();
      } finally {
        await scan.close();
      }
    }
    if (!saveImage) assert.deepEqual(await vaultSnapshot(), before, 'scanning and cancelling never saves a login');
  } finally {
    await control?.close();
    await site.close();
  }
}
