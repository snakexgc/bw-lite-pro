// Run independently with node test/test-generator-browser.mjs.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const extension = fileURLToPath(new URL('../', import.meta.url));
const master = 'generator test master password';
const legacy = 'previously-copied-demo-passphrase';
const migrated = 'previously-migrated-demo-passphrase';
const confirmed = 'confirmed-demo-passphrase';
const unknown = 'Copy status unknown';
const button = (page, name) => page.getByRole('button', { name, exact: true });
const nav = page => page.getByRole('navigation', { name: 'Main navigation', exact: true });
const output = page => page.getByLabel('Generated value', { exact: true });

async function seedVault(popup) {
  await popup.evaluate(async ({ master, legacy, migrated, confirmed }) => {
    const bw = await import('./bw.js');
    const id = 'fixture', email = 'member@example.test';
    const key = crypto.getRandomValues(new Uint8Array(64));
    const kdf = { kdf: 0, kdfIterations: 1000 };
    const protectedKey = await bw.encrypt(key, await bw.stretch(await bw.makeMasterKey(master, email, kdf)));
    const list = JSON.stringify([{ a: id, id: 'sample', name: 'Sample login', username: 'fixture-member',
      password: 'fixture-password', uris: ['https://account.example.test/'] }]);
    await chrome.storage.local.set({
      accounts: [{ id, email, label: 'Fixture', server: 'https://vault.example.test', kdf, protectedKey, generatorPolicies: [], lastSync: Date.now() }],
      'fixture:profile': { organizations: [] }, 'fixture:ids': ['sample'], 'fixture:sends': [],
      'fixture:c:sample': { id: 'sample', type: 1, name: await bw.encrypt('Sample login', key),
        login: { username: await bw.encrypt('fixture-member', key), password: await bw.encrypt('fixture-password', key),
          uris: [{ uri: await bw.encrypt('https://account.example.test/', key) }] } },
      'fixture:index4': await bw.encrypt(list, key),
      'fixture:generatorHistory': await bw.encrypt(JSON.stringify([
        { value: legacy, mode: 'passphrase', createdAt: 1700000000000 },
        // Preserve the exact JSON key order emitted by the interim migrator and by new generations.
        { value: migrated, mode: 'passphrase', createdAt: 1699999999000, id: crypto.randomUUID(), copied: true },
        { id: crypto.randomUUID(), value: confirmed, mode: 'passphrase', createdAt: 1699999998000, copied: true },
      ]), key),
    });
    await chrome.storage.session.set({ 'fixture:key': bw.b64(key), 'fixture:list': list });
  }, { master, legacy, migrated, confirmed });
  await popup.reload();
  await popup.locator('#search').waitFor();
}

async function openGenerator(page) {
  await button(nav(page), 'Generator').click();
  await output(page).waitFor();
  assert.equal(await button(nav(page), 'Generator').getAttribute('aria-current'), 'page');
}

const historyRows = page => page.locator('.generator-history-list li');

async function checkEditorOwner(page) {
  await page.evaluate(async () => {
    const bw = await import('./bw.js');
    const key = crypto.getRandomValues(new Uint8Array(64));
    const { accounts } = await chrome.storage.local.get('accounts');
    const restricted = { id: 'restricted', type: 1, viewPassword: false, edit: false,
      name: await bw.encrypt('Restricted login', key), login: { totp: await bw.encrypt('PRIVATESEED', key) } };
    const personal = { id: 'normal', type: 1, name: await bw.encrypt('Second login', key), login: {} };
    await chrome.storage.local.set({ accounts: [...accounts, { ...accounts[0], id: 'second', label: 'Second',
      generatorPolicies: [{ type: 2, enabled: true, data: { minLength: 37 } }] }],
      'second:profile': { organizations: [] }, 'second:ids': [restricted.id, personal.id],
      'second:c:restricted': restricted, 'second:c:normal': personal });
    await chrome.storage.session.set({ 'second:key': bw.b64(key) });
  });
  await page.reload();
  await page.getByText('Restricted login', { exact: true }).waitFor();
  const card = name => page.locator('.login-card').filter({ hasText: name });
  await button(card('Restricted login'), 'edit').click();
  assert.ok(await page.locator('#save-totp').isDisabled(), 'restricted seed is unavailable in the editor');
  assert.equal(await page.locator('#save-totp').inputValue(), '');
  await button(page, 'Cancel').click();
  for (const existing of [true, false]) {
    if (existing) await button(card('Second login'), 'edit').click();
    else {
      await button(page, 'new').click();
      await page.locator('#save-account').selectOption('second');
    }
    await button(page, 'Gen').click();
    const pass = page.locator('#save-password');
    await page.waitForFunction(el => el.value.length > 0, await pass.elementHandle());
    const value = await pass.inputValue();
    assert.equal(value.length, 37);
    await page.waitForFunction(async value => {
      const bw = await import('./bw.js');
      const slot = 'second:generatorHistory', data = (await chrome.storage.local.get(slot))[slot];
      const key = (await chrome.storage.session.get('second:key'))['second:key'];
      if (!data) return false;
      return JSON.parse(new TextDecoder().decode(await bw.decrypt(data, bw.unb64(key)))).some(row => row.value === value);
    }, value);
    if (!existing) {
      await page.locator('#save-account').selectOption('fixture');
      assert.equal(await pass.inputValue(), '', 'a generated credential cannot move into another account');
    }
    await button(page, 'Cancel').click();
  }
  const leaked = await page.evaluate(async () => {
    const bw = await import('./bw.js');
    async function history(id) {
      const slot = id + ':generatorHistory', keySlot = id + ':key';
      const data = (await chrome.storage.local.get(slot))[slot];
      const key = (await chrome.storage.session.get(keySlot))[keySlot];
      return data ? JSON.parse(new TextDecoder().decode(await bw.decrypt(data, bw.unb64(key)))).map(row => row.value) : [];
    }
    const first = new Set(await history('fixture'));
    return (await history('second')).some(value => first.has(value));
  });
  assert.equal(leaked, false);
  await button(card('Second login'), 'edit').click();
  await page.locator('#save-password').waitFor(); // openEdit awaits loadItem before the form and editingItem exist
  await page.evaluate(async () => {
    const slot = 'second:c:normal';
    await chrome.storage.local.set({ [slot]: { ...(await chrome.storage.local.get(slot))[slot], viewPassword: false } });
  });
  await page.locator('#search').waitFor({ timeout: 3000 });
  assert.equal(await button(page, 'Gen').count(), 0, 'a changed permission closes the existing editor');
}

// A sync in another extension context can hold the vault lock. Generated
// values must still appear immediately and survive closing the popup.
async function checkGenerationDuringSync(context, driver, popupUrl) {
  await driver.evaluate(() => chrome.storage.local.remove('generatorPreferences'));
  const popup = await context.newPage();
  await popup.goto(popupUrl);
  await popup.locator('#search').waitFor();
  await driver.evaluate(() => new Promise(held => {
    navigator.locks.request('bwlite:state', () => new Promise(release => {
      window.finishSync = release;
      held();
    }));
  }));
  let values;
  try {
    await openGenerator(popup);
    const generated = await popup.evaluate(async () => {
      const result = document.querySelector('.generator-result');
      const copy = document.querySelector('.generator-actions .primary');
      const values = [];
      const capture = () => values.push(copy.disabled ? '' : result.textContent);
      capture();
      for (const mode of ['passphrase', 'username', 'password']) {
        document.querySelector(`[name="generator-mode"][value="${mode}"]`).click();
        capture();
      }
      navigator.clipboard.writeText = async value => { window.copiedValue = value; };
      copy.click();
      await Promise.resolve();
      return { values, copied: window.copiedValue };
    });
    assert.ok(generated.values.every(Boolean), 'every mode displays a copyable preview while history is blocked');
    assert.equal(generated.copied, generated.values.at(-1));
    values = generated.values;
  } finally {
    await popup.close();
    await driver.evaluate(() => window.finishSync());
  }
  await driver.waitForFunction(async expected => {
    const bw = await import('./bw.js');
    const { 'fixture:key': key } = await chrome.storage.session.get('fixture:key');
    const { 'fixture:generatorHistory': cipher } = await chrome.storage.local.get('fixture:generatorHistory');
    if (!cipher) return false;
    const rows = JSON.parse(new TextDecoder().decode(await bw.decrypt(cipher, bw.unb64(key))));
    return rows[0]?.copied === true && expected.every((value, i) => rows[i]?.value === value);
  }, values.reverse());
}

async function checkRows(page, expected) {
  const rows = await historyRows(page).evaluateAll(items => items.map(item => ({
    value: item.querySelector('.generator-history-value').textContent,
    status: item.querySelector('.generator-history-copy [role="img"]')?.getAttribute('aria-label'),
  })));
  assert.deepEqual(rows, expected);
}

async function checkHistory(page, expected) {
  await button(page, 'Generator history').click();
  await page.getByText('Loading history…', { exact: true }).waitFor({ state: 'hidden' });
  await checkRows(page, expected);
}

async function copyPreview(page) {
  const value = await output(page).textContent();
  await button(page, 'Copy').click();
  await page.locator('[role=status]').filter({ hasText: /copied/i }).waitFor();
  assert.equal(await page.evaluate(() => window.lastCopied), value);
  return value;
}

async function rejectCopy(page, from) {
  await page.evaluate(() => { window.denyCopy = true; window.lastCopied = 'untouched clipboard'; });
  await button(from, 'Copy').click();
  await page.getByRole('alert').filter({ hasText: /copy/i }).waitFor();
  assert.equal(await page.evaluate(() => window.lastCopied), 'untouched clipboard');
  await page.evaluate(() => { window.denyCopy = false; });
}

async function checkStatusIcons(page) {
  for (const [name, asset] of [['Not copied', 'cross'], ['Copied', 'check'], [unknown, 'question-circle']]) {
    const icon = historyRows(page).getByRole('img', { name, exact: true }).first();
    const { title, mask, color, beforeCopy } = await icon.evaluate(el => {
      const style = getComputedStyle(el), copy = el.parentElement.querySelector('button');
      return { title: el.title, mask: style.maskImage, color: style.color.match(/\d+/g).map(Number),
        beforeCopy: el.getBoundingClientRect().right <= copy.getBoundingClientRect().left };
    });
    assert.equal(title, name);
    assert.ok(mask.includes('/icons/' + asset + '.svg'), name + ' uses the corresponding symbol');
    assert.ok(beforeCopy, 'the status icon is directly to the left of Copy');
    const [red, green, blue] = color;
    if (name === unknown) assert.ok(red === green && red === blue, 'unknown uses a neutral gray');
    else if (name === 'Copied') assert.ok(green > red && green > blue, 'copied uses green');
    else assert.ok(red > green && red > blue, 'not copied uses red');
  }
}

async function checkNavHover(page) {
  const bar = nav(page), vault = button(bar, 'Vault'), generator = button(bar, 'Generator');
  const background = tab => tab.evaluate(el => getComputedStyle(el).backgroundColor);
  const bounds = await bar.boundingBox();
  for (const theme of ['dark', 'light']) {
    for (const tab of [generator, vault]) {
      await page.locator('.bar .brand').hover();
      const idle = await background(tab);
      await tab.hover();
      const hover = await background(tab);
      assert.notEqual(hover, idle, 'hovering the button highlights it without clicking');
      assert.notEqual(hover, await page.locator('body').evaluate(el => getComputedStyle(el).color),
        'the navigation uses a subtle hover color in either theme');
      if (tab === generator && theme === 'dark') {
        await page.waitForTimeout(1100); // Longer than the previous hover animation.
        assert.equal(await background(tab), hover, 'the highlight stays under a stationary pointer');
      }
      const box = await tab.boundingBox();
      const x = box.x + box.width / 2;
      const edge = bounds.y + bounds.height - 1;
      await page.mouse.move(x, edge);
      assert.ok(await bar.evaluate((el, [x, y]) => document.elementFromPoint(x, y) === el, [x, edge]),
        'the popup bottom edge belongs to the navigation container outside the buttons');
      assert.equal(await background(tab), idle, 'the highlight clears immediately at the bottom gutter');
      await tab.hover();
      assert.equal(await background(tab), hover);
      await page.mouse.move(x, bounds.y + bounds.height + 10);
      assert.equal(await background(tab), idle, 'moving directly outside the viewport clears the highlight');
    }
    assert.equal(await generator.getAttribute('aria-current'), null, 'hover leaves the selected tab alone');
    await button(bar, 'Settings').click();
    await page.locator('#appearance-settings').click();
    await page.getByLabel('Theme', { exact: true }).selectOption(theme === 'dark' ? 'light' : 'dark');
    await vault.click();
  }
  await button(nav(page), 'Vault').focus();
  await page.keyboard.press('Tab');
  assert.ok(await generator.evaluate(el => el.matches(':focus-visible') &&
    getComputedStyle(el).outlineStyle !== 'none'), 'keyboard navigation has a visible focus ring');
  assert.equal(await button(nav(page), 'Vault').getAttribute('aria-current'), 'page');
}

async function checkToolbarLayout(driver) {
  // Chromium manages the toolbar popup's viewport. Drive its real window from a same-extension page.
  const open = async () => {
    await driver.evaluate(() => chrome.action.openPopup());
    await driver.waitForFunction(() => chrome.extension.getViews({ type: 'popup' })[0]?.document.querySelector('.main-nav'));
    return driver.evaluateHandle(() => chrome.extension.getViews({ type: 'popup' })[0]);
  };
  const measure = popup => popup.evaluate(async w => {
    await new Promise(done => w.requestAnimationFrame(() => w.requestAnimationFrame(done)));
    const d = w.document;
    const rect = selector => {
      const { x, y, width, height } = d.querySelector(selector).getBoundingClientRect();
      return { x, y, width, height };
    };
    return {
      width: w.innerWidth, height: w.innerHeight, pageTop: d.scrollingElement.scrollTop,
      brand: rect('.bar .brand'), lock: rect('[title="Lock all vaults"]'), nav: rect('.main-nav'),
      vaultButton: rect('.nav-vault'), generatorButton: rect('.nav-generator'), settingsButton: rect('.nav-settings'),
    };
  });
  const checkShort = async popup => {
    const [content, available] = await popup.evaluate(w => {
      const area = w.document.querySelector('.main-scroll');
      return [area.scrollHeight, area.clientHeight];
    });
    assert.equal(content, available, 'short content fits without scrolling');
  };
  const revealControl = (popup, selector, requireScroll = true) => driver.waitForFunction(([w, selector, requireScroll]) => {
    const last = w.document.querySelector(selector);
    if (!last) return false;
    const area = last.closest('.main-scroll');
    last.scrollIntoView({ block: 'center' });
    const rect = last.getBoundingClientRect(), bounds = area.getBoundingClientRect();
    return (!requireScroll || area.scrollTop > 0) && rect.top >= bounds.top && rect.bottom <= bounds.bottom;
  }, [popup, selector, requireScroll]);
  const select = (popup, selector) => popup.evaluate((w, s) => w.document.querySelector(s).click(), selector);
  const ready = (popup, selector) => driver.waitForFunction(([w, s]) => w.document.querySelector(s), [popup, selector]);
  const checkSwitches = async popup => {
    await driver.waitForFunction(w => w.outerHeight >= w.innerHeight, popup);
    const changes = await popup.evaluate(async w => {
      const tab = id => w.document.querySelector(`.nav-${id}`);
      const bounds = () => [w.innerWidth, w.innerHeight, w.outerWidth, w.outerHeight];
      const frame = () => new Promise(resolve => w.requestAnimationFrame(resolve));
      await frame();
      await frame();
      const before = bounds();
      const changes = [];
      const check = () => {
        const after = bounds();
        const nav = w.document.querySelector('.main-nav').getBoundingClientRect();
        const navAtEdge = Math.abs(nav.width - w.innerWidth) < 0.1 && Math.abs(nav.bottom - w.innerHeight) < 0.1;
        if (changes.length < 6 && (!navAtEdge || after.some((value, i) => value !== before[i]))) {
          changes.push({ tab: w.document.querySelector('main').dataset.mainTab, before, after, navAtEdge });
        }
      };
      const permutations = tabs => tabs.length === 1 ? [tabs] : tabs.flatMap(id =>
        permutations(tabs.filter(other => other !== id)).map(rest => [id, ...rest]));
      w.addEventListener('resize', check);
      try {
        for (const order of permutations(['vault', 'generator', 'send', 'settings'])) {
          for (const id of order) {
            tab(id).click();
            check();
            await frame();
            check();
          }
        }
        await frame();
        check();
      } finally { w.removeEventListener('resize', check); }
      return changes;
    });
    assert.deepEqual(changes, [], 'the native popup has one size across all 24 tab orders');
  };

  let popup = await open();
  const short = await measure(popup);
  assert.equal(short.width, 380, 'short vault opens at the popup width');
  assert.equal(short.height, 580, 'short vault opens at full height when the display has room');
  assert.equal(short.nav.width, short.width);
  assert.equal(short.nav.y + short.nav.height, short.height);
  await checkShort(popup);
  await select(popup, '.nav-generator');
  await ready(popup, '.generator-result');
  assert.deepEqual(await measure(popup), short, 'generator keeps the toolbar size and shared control positions');
  await select(popup, '.generator-history-link');
  await ready(popup, '.generator-history-list');
  await checkShort(popup);
  assert.deepEqual(await measure(popup), short);
  await select(popup, '.nav-settings');
  await select(popup, '#appearance-settings');
  await revealControl(popup, '#setting-theme', false);
  assert.deepEqual(await measure(popup), short, 'revealing settings keeps the shared controls in place');
  await select(popup, '.nav-settings');
  await select(popup, '#vault-settings');
  await select(popup, '#manage-vaults');
  await ready(popup, '.settings-heading button');
  assert.deepEqual(await measure(popup), short, 'vault management keeps the settings tab visible');
  await checkSwitches(popup);
  await popup.evaluate(w => w.close());
  await driver.waitForFunction(() => !chrome.extension.getViews({ type: 'popup' }).length);

  await driver.evaluate(async () => {
    const bw = await import('./bw.js');
    const { 'fixture:key': key } = await chrome.storage.session.get('fixture:key');
    const items = Array.from({ length: 50 }, (_, i) => ({ a: 'fixture', id: String(i), name: 'Entry ' + i,
      username: 'member-' + i, password: 'fixture-password', uris: ['https://site-' + i + '.example.test/'] }));
    const history = items.map(item => ({ value: 'Synthetic passphrase ' + item.id, mode: 'passphrase', createdAt: Date.now() }));
    await chrome.storage.session.set({ 'fixture:summary8': JSON.stringify(items.map(bw.toVaultSummary)) });
    await chrome.storage.local.set({ 'fixture:generatorHistory': await bw.encrypt(JSON.stringify(history), bw.unb64(key)) });
  });
  popup = await open();
  assert.deepEqual(await measure(popup), short, 'opening a long vault uses the same window as a short vault');
  await revealControl(popup, '.login-card:last-child .login-username');
  assert.deepEqual(await measure(popup), short, 'scrolling logins keeps the brand, actions and navigation in view');
  await select(popup, '.nav-generator');
  await ready(popup, '.generator-result');
  await select(popup, '.generator-history-link');
  await driver.waitForFunction(w => w.document.querySelectorAll('.generator-history-list li').length === 50, popup);
  assert.equal(await popup.evaluate(w => w.document.querySelector('.generator-history-list li:last-child .generator-history-value').textContent),
    'Synthetic passphrase 48', 'a new generation evicts the oldest of 50 prior entries');
  await revealControl(popup, '.generator-history-list li:last-child');
  assert.deepEqual(await measure(popup), short, 'scrolling long password history keeps the same controls in place');
  await select(popup, '.nav-vault');
  await ready(popup, '#search');
  assert.deepEqual(await measure(popup), short);

  // Ask Chromium for a native popup taller than the body's preferred 580px.
  await popup.evaluate(w => { w.document.documentElement.style.minHeight = '600px'; });
  await driver.waitForFunction(w => w.innerHeight === 600, popup);
  const tall = await measure(popup);
  assert.equal(tall.nav.y + tall.nav.height, tall.height, 'the navigation meets the actual popup bottom');
  for (const [target, content] of [['.nav-generator', '.generator-result'], ['.generator-history-link', '.generator-history-list li'], ['.nav-vault', '#search']]) {
    await select(popup, target);
    await ready(popup, content);
    assert.deepEqual(await measure(popup), tall, 'changing views keeps the navigation and header in place');
    assert.ok(await popup.evaluate(w => w.document.elementFromPoint(w.innerWidth / 2, w.innerHeight - 1)?.matches('.main-nav')),
      'the navigation gutter reaches the actual popup bottom');
  }
  await popup.evaluate(w => w.close());

  // Also exercise a constrained viewport where the default generator cannot fit vertically.
  await driver.setViewportSize({ width: 340, height: 300 });
  await driver.reload();
  await driver.locator('#search').waitFor();
  const window = await driver.evaluateHandle(() => globalThis);
  const compact = await measure(window);
  assert.equal(compact.nav.width, 340);
  assert.equal(compact.nav.y + compact.nav.height, 300);
  assert.equal(await driver.evaluate(() => document.documentElement.scrollWidth), 340);
  await openGenerator(driver);
  await driver.getByRole('radio', { name: 'Password', exact: true }).check();
  await button(driver, 'Generator history').scrollIntoViewIfNeeded();
  assert.ok(await driver.locator('.main-scroll').evaluate(area => area.scrollTop > 0));
  assert.deepEqual(await measure(window), compact, 'short viewports keep the bar and navigation outside the scrolling options');
  await button(nav(driver), 'Settings').click();
  await driver.locator('#appearance-settings').scrollIntoViewIfNeeded();
  assert.ok(await driver.locator('.main-scroll').evaluate(area => area.scrollTop > 0));
  assert.deepEqual(await measure(window), compact, 'settings scrolls within the same compact viewport');
}

const context = await chromium.launchPersistentContext('', {
  channel: 'chromium', headless: true, locale: 'en-US', viewport: null,
  env: { ...process.env, LANGUAGE: 'en_US' },
  args: ['--lang=en-US', '--screen-info={1280x960}', '--window-size=1024,900',
    '--disable-extensions-except=' + extension, '--load-extension=' + extension],
});
try {
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const popupUrl = new URL('popup.html', worker.url()).href;
  const popup = await context.newPage();
  await popup.goto(popupUrl);
  await button(popup, 'Log in').waitFor();
  await seedVault(popup);
  // Exercise the clipboard success and rejection paths without changing the host clipboard.
  await popup.evaluate(() => {
    navigator.clipboard.writeText = async value => {
      if (window.denyCopy) throw new DOMException('Clipboard denied', 'NotAllowedError');
      window.lastCopied = value;
    };
  });
  assert.deepEqual(await nav(popup).getByRole('button').allTextContents(), ['Vault', 'Generator', 'Send', 'Settings']);
  assert.equal(await button(nav(popup), 'Vault').getAttribute('aria-current'), 'page');
  const cardBox = await popup.getByText('fixture-member', { exact: true }).boundingBox();
  const navBox = await nav(popup).boundingBox();
  assert.ok(navBox.y >= cardBox.y + cardBox.height, 'navigation appears below the vault content');
  await checkNavHover(popup);
  const migratedEntry = { value: migrated, status: unknown };
  const expected = [{ value: legacy, status: unknown }, migratedEntry, { value: confirmed, status: 'Copied' }];
  const record = async page => {
    await button(page, 'Copy').and(page.locator(':enabled')).waitFor();
    const value = await output(page).textContent();
    assert.ok(value, 'a successful generation produces a preview');
    const row = { value, status: 'Not copied' };
    expected.unshift(row);
    return row;
  };
  await openGenerator(popup);
  const initial = await record(popup);
  await checkHistory(popup, expected);
  await checkStatusIcons(popup);
  await popup.locator('html').evaluate(el => { el.dataset.theme = 'light'; });
  await checkStatusIcons(popup);
  await popup.locator('html').evaluate(el => { delete el.dataset.theme; });
  const migratedRow = historyRows(popup).filter({ has: popup.getByText(migrated, { exact: true }) });
  await button(migratedRow, 'Copy').click();
  await migratedRow.getByRole('img', { name: 'Copied', exact: true }).waitFor();
  assert.equal(await popup.evaluate(() => window.lastCopied), migrated);
  migratedEntry.status = 'Copied';
  await checkRows(popup, expected);
  await button(popup, 'Back').click();
  const returnedPassword = await record(popup);
  assert.notEqual(returnedPassword.value, initial.value, 'returning from history generates a fresh password');
  assert.equal(await copyPreview(popup), returnedPassword.value);
  returnedPassword.status = 'Copied';
  await rejectCopy(popup, popup);
  returnedPassword.status = unknown;

  const mode = name => popup.getByRole('group', { name: 'Generator type' }).getByRole('radio', { name, exact: true });
  const field = name => popup.getByLabel(name, { exact: true });
  assert.ok(await mode('Password').isChecked());
  assert.equal(await field('Length').inputValue(), '15');
  for (const label of ['A–Z', 'a–z', '0–9', '!@#$%^&*', 'Avoid ambiguous characters']) {
    assert.ok(await field(label).isChecked(), label + ' is enabled by default');
  }
  await field('!@#$%^&*').uncheck();
  assert.match((await record(popup)).value, /^[a-zA-Z0-9]{15}$/);
  await field('!@#$%^&*').check();
  await record(popup);
  await field('Minimum special characters').fill('2');
  const edited = await record(popup);
  await button(popup, 'Regenerate').click();
  const regenerated = await record(popup);
  assert.notEqual(regenerated.value, edited.value);
  assert.match(regenerated.value, /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)[A-Za-z0-9!@#$%^&*]{15}$/);
  assert.doesNotMatch(regenerated.value, /[IOl01]/);
  assert.ok((regenerated.value.match(/[!@#$%^&*]/g) || []).length >= 2);
  await mode('Passphrase').check();
  const phrase = await record(popup);
  assert.equal(await copyPreview(popup), phrase.value);
  phrase.status = 'Copied';
  await mode('Password').check();
  assert.notEqual((await record(popup)).value, regenerated.value, 'revisiting a mode generates a fresh password');
  await mode('Passphrase').check();
  assert.notEqual((await record(popup)).value, phrase.value, 'revisiting Passphrase generates fresh words');
  await mode('Username').check();
  await record(popup);
  await popup.getByRole('combobox', { name: 'Username type', exact: true }).selectOption('catchall');
  await popup.getByRole('combobox', { name: 'Alias format', exact: true }).selectOption('website');
  await field('Website').fill('shop.example.test');
  assert.ok(await button(popup, 'Copy').isDisabled(), 'incomplete alias options cannot generate a value');
  await field('Domain').fill('inbox.example.test');
  const alias = await record(popup);
  assert.equal(alias.value, 'shop.example.test@inbox.example.test');
  const regenerate = button(popup, 'Regenerate');
  await regenerate.press('Enter');
  await regenerate.press('Enter');
  expected.unshift({ value: alias.value, status: 'Not copied' });
  const aliasAgain = await record(popup);
  assert.equal(aliasAgain.value, alias.value, 'two rapid generations of a website-based alias each get their own record');
  await rejectCopy(popup, popup);
  aliasAgain.status = unknown;
  await checkHistory(popup, expected);
  await button(popup, 'Back').click();
  const returnedAlias = await record(popup);
  assert.equal(returnedAlias.value, aliasAgain.value);
  await rejectCopy(popup, popup);
  assert.equal(await copyPreview(popup), returnedAlias.value);
  returnedAlias.status = 'Copied';
  await checkHistory(popup, expected);
  const originalAliasRow = historyRows(popup).filter({ has: popup.getByText(alias.value, { exact: true }) }).last();
  await rejectCopy(popup, originalAliasRow);
  alias.status = unknown;
  await checkRows(popup, expected);
  await button(originalAliasRow, 'Copy').click();
  await originalAliasRow.getByRole('img', { name: 'Copied', exact: true }).waitFor();
  assert.equal(await popup.evaluate(() => window.lastCopied), alias.value);
  alias.status = 'Copied';
  await checkRows(popup, expected);
  await rejectCopy(popup, originalAliasRow);
  alias.status = unknown;
  await checkRows(popup, expected);

  await button(popup, 'Back').click();
  await record(popup);
  await mode('Password').check();
  const beforeVault = await record(popup);
  await button(nav(popup), 'Vault').click();
  await button(popup, 'new').click();
  await button(popup, 'Gen').click();
  const editorPassword = popup.locator('#save-password');
  await popup.waitForFunction(el => el.value.length > 0, await editorPassword.elementHandle());
  expected.unshift({ value: await editorPassword.inputValue(), status: 'Not copied' });
  await button(popup, 'Cancel').click();
  await openGenerator(popup);
  assert.notEqual((await record(popup)).value, beforeVault.value, 'returning from Vault generates a fresh value');
  await checkHistory(popup, expected);
  const decryptedRows = await popup.evaluate(async () => {
    const bw = await import('./bw.js');
    const { 'fixture:key': key } = await chrome.storage.session.get('fixture:key');
    const { 'fixture:generatorHistory': cipher } = await chrome.storage.local.get('fixture:generatorHistory');
    return JSON.parse(new TextDecoder().decode(await bw.decrypt(cipher, bw.unb64(key)))).map(({ value, copied }) => [value, copied]);
  });
  const storedFlag = { Copied: true, 'Not copied': false, [unknown]: null };
  assert.deepEqual(decryptedRows, expected.map(row => [row.value, storedFlag[row.status]]),
    'the owning vault key decrypts every generation with its explicit true, false or null copy state');
  await popup.close();

  const reopened = await context.newPage();
  await reopened.goto(popupUrl);
  await openGenerator(reopened);
  await record(reopened);
  assert.equal(await reopened.getByLabel('Minimum special characters', { exact: true }).inputValue(), '2');
  await checkHistory(reopened, expected);
  await button(reopened, 'Clear history').click();
  await button(reopened, 'Cancel').click();
  await checkRows(reopened, expected);
  const locker = await context.newPage();
  await locker.goto(popupUrl);
  await button(locker, 'lock').click();
  await button(reopened, 'Unlock').waitFor();
  assert.equal(await historyRows(reopened).count(), 0);
  const lockedSnapshot = await reopened.evaluate(async () => JSON.stringify({
    text: document.body.textContent, local: await chrome.storage.local.get(null), session: await chrome.storage.session.get(null),
  }));
  for (const value of [legacy, initial.value, alias.value, phrase.value]) {
    assert.ok(!lockedSnapshot.includes(value), 'locking removes plaintext from the popup and extension storage');
  }
  await button(reopened, 'Settings').click();
  await button(reopened, 'Vault options').click();
  await button(reopened, 'Manage vaults').click();
  assert.equal(await nav(reopened).count(), 0, 'locked settings do not expose the unlocked tabs');
  assert.equal(await button(reopened, 'Sync now').count(), 0);
  await button(reopened, 'Back').click();
  await button(reopened, 'Back').click();
  await button(reopened, 'Back').click();
  await reopened.getByLabel('Master password', { exact: true }).fill(master);
  await button(reopened, 'Unlock').click();
  await openGenerator(reopened);
  await record(reopened);
  await checkHistory(reopened, expected);
  await button(reopened, 'Clear history').click();
  await button(reopened, 'Clear').click();
  await reopened.getByText('No history yet.', { exact: true }).waitFor();
  await checkRows(reopened, []);
  expected.length = 0;
  await button(reopened, 'Back').click();
  await record(reopened);
  await button(nav(reopened), 'Vault').click();
  await reopened.locator('#search').fill('fixture-member');
  await reopened.getByText('fixture-member', { exact: true }).waitFor();
  await reopened.close();
  const afterClear = await context.newPage();
  await afterClear.goto(popupUrl);
  await openGenerator(afterClear);
  await record(afterClear);
  await checkHistory(afterClear, expected);
  await checkToolbarLayout(afterClear);
  await checkGenerationDuringSync(context, afterClear, popupUrl);
  await checkEditorOwner(afterClear);
  console.log('ok: generator history, per-entry copy status, 50-entry limit, locking, clearing and toolbar layout');
} finally {
  await context.close();
}
