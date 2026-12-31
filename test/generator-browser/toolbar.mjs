import assert from 'node:assert/strict';
import { button, nav, openGenerator } from './fixtures.mjs';

export async function checkNavHover(page) {
  const bar = nav(page), vault = button(bar, 'Vault'), codes = button(bar, 'Codes'), generator = button(bar, 'Generator');
  const background = tab => tab.evaluate(el => getComputedStyle(el).backgroundColor);
  const bounds = await bar.boundingBox();
  for (const theme of ['dark', 'light']) {
    for (const tab of [generator, codes, vault]) {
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
  for (const tab of [codes, generator]) {
    await page.keyboard.press('Tab');
    assert.ok(await tab.evaluate(el => el.matches(':focus-visible') &&
      getComputedStyle(el).outlineStyle !== 'none'), 'keyboard navigation has a visible focus ring');
  }
  assert.equal(await button(nav(page), 'Vault').getAttribute('aria-current'), 'page');
}

export async function checkToolbarLayout(driver) {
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
    const controls = d.querySelectorAll('button, input, select, textarea, .vault-search, .login-card, .codes-filter, .generator-modes, .generator-modes span, .generator-preview');
    return {
      width: w.innerWidth, height: w.innerHeight, pageTop: d.scrollingElement.scrollTop,
      radii: [...new Set(Array.from(controls, el => w.getComputedStyle(el).borderRadius))],
      brand: rect('.bar .brand'), lock: rect('[title="Lock all vaults"]'), nav: rect('.main-nav'),
      vaultButton: rect('.nav-vault'), codesButton: rect('.nav-codes'), generatorButton: rect('.nav-generator'), settingsButton: rect('.nav-settings'),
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
        // Starting each order in Codes covers every pair of tabs in both directions in 24 rounds.
        for (const order of permutations(['vault', 'generator', 'send', 'settings'])) {
          for (const id of ['codes', ...order]) {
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
  assert.deepEqual(short.radii, ['8px'], 'cards and controls share one corner radius across tabs');
  assert.equal(short.width, 480, 'short vault opens at Bitwarden’s default popup width');
  assert.equal(short.height, 600, 'short vault opens at the default height when the display has room');
  assert.equal(short.nav.width, short.width);
  assert.equal(short.nav.y + short.nav.height, short.height);
  await select(popup, '.vault-all');
  await ready(popup, '.login-card .login-username');
  await checkShort(popup);
  assert.deepEqual(await measure(popup), short, 'the single-item list keeps the shared controls in place');
  await select(popup, '.vault-back');
  await select(popup, '.nav-codes');
  await ready(popup, '#codes-search');
  await checkShort(popup);
  assert.deepEqual(await measure(popup), short, 'an empty codes tab keeps the toolbar size and shared controls');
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
  await select(popup, '.nav-vault');
  await ready(popup, '#search');
  await popup.evaluate(w => w.close());
  await driver.waitForFunction(() => !chrome.extension.getViews({ type: 'popup' }).length);

  await driver.evaluate(async () => {
    const bw = await import('/platform/bitwarden.js');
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

  // Opening a secondary view must keep the browser-owned popup at the same size.
  await select(popup, '#vault-new');
  await ready(popup, 'button[data-new-type="1"]:enabled');
  assert.deepEqual(await popup.evaluate(w => [w.innerWidth, w.innerHeight]), [480, 600]);
  await select(popup, 'button[data-new-type="1"]');
  await ready(popup, '#save-name');
  assert.deepEqual(await popup.evaluate(w => [w.innerWidth, w.innerHeight]), [480, 600]);
  const editorTextNodes = await popup.evaluate(w => [...w.document.querySelectorAll('main, .vault-editor > .main-scroll')]
    .flatMap(node => [...node.childNodes]).filter(node => node.nodeType === w.Node.TEXT_NODE).map(node => node.textContent));
  assert.deepEqual(editorTextNodes, [], 'the editor has no stray text around its heading or form');
  const checkEditorFooter = async view => {
    const layout = await view.evaluate(w => {
      const form = w.document.querySelector('.vault-editor');
      const bar = form.querySelector('.editor-actions');
      const last = form.querySelector('.editor-section:last-child button');
      const scroll = last.closest('.main-scroll') || form.closest('main');
      const max = scroll.scrollHeight - scroll.clientHeight;
      const stops = [0, max / 2, max].map(top => {
        scroll.scrollTop = top;
        const bounds = bar.getBoundingClientRect();
        return { bottomGap: w.innerHeight - bounds.bottom, scrollTop: scroll.scrollTop,
          coversBottom: [1, w.innerWidth / 2, w.innerWidth - 2].every(x => bar.contains(w.document.elementFromPoint(x, w.innerHeight - 1))) };
      });
      const lastBounds = last.getBoundingClientRect();
      return { stops, lastVisible: lastBounds.top >= scroll.getBoundingClientRect().top && lastBounds.bottom <= bar.getBoundingClientRect().top };
    });
    assert.ok(layout.stops.at(-1).scrollTop > 0, 'the test scrolls a long form');
    assert.ok(layout.stops.every(stop => Math.abs(stop.bottomGap) < 1), 'the action bar reaches the viewport bottom: ' + JSON.stringify(layout.stops));
    assert.ok(layout.stops.every(stop => stop.coversBottom), 'the action bar covers the bottom from edge to edge');
    assert.ok(layout.lastVisible, 'the last field can be scrolled fully above the action bar');
  };
  await checkEditorFooter(popup);
  await select(popup, '.editor-actions button[type="button"]');
  await ready(popup, '#search');
  for (const [target, content] of [['.nav-generator', '.generator-result'], ['.generator-history-link', '.generator-history-list li'], ['.nav-vault', '#search']]) {
    await select(popup, target);
    await ready(popup, content);
    assert.deepEqual(await measure(popup), short, 'changing views keeps the navigation and header in place');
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
  await button(nav(driver), 'Vault').click();
  await driver.locator('#vault-new').click();
  await driver.locator('button[data-new-type="1"]').click();
  await driver.locator('#save-name').waitFor();
  await checkEditorFooter(window);
}
