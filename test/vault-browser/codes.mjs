import assert from 'node:assert/strict';
import { master } from '../generator-browser/fixtures.mjs';
import { seedLogins } from './fixtures.mjs';

const seed = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const custom = 'otpauth://totp/test?secret=JBSWY3DPEHPK3PXP&digits=8&period=7&algorithm=SHA256';

async function seedCodes(page) {
  await page.evaluate(async master => {
    const bw = await import('/platform/bitwarden.js');
    const accounts = [];
    for (const id of ['personal', 'team']) {
      const key = crypto.getRandomValues(new Uint8Array(64));
      const email = id + '@example.test', kdf = { kdf: 0, kdfIterations: 1000 };
      const protectedKey = await bw.encrypt(key, await bw.stretch(await bw.makeMasterKey(master, email, kdf)));
      accounts.push({ id, email, kdf, protectedKey, server: 'https://vault.example.test', label: id, lastSync: Date.now() });
      await chrome.storage.session.set({ [id + ':key']: bw.b64(key) });
    }
    await chrome.storage.local.set({ accounts });
  }, master);
  const login = { a: 'personal', name: 'Account', id: 'same-id', username: 'alice', uris: [], totp: seed };
  const entries = [
    login,
    { ...login, a: 'team', username: 'bob', totp: custom, viewPassword: false, uris: ['https://work.example.test'] },
    { ...login, id: 'no-key', username: 'no-key', totp: undefined },
    { ...login, id: 'bad', name: 'Bad key', username: 'invalid', totp: 'not-a-key!' },
    { ...login, id: 'first', name: 'Protected one', username: 'first', reprompt: true },
    { ...login, id: 'second', name: 'Protected two', username: 'second', reprompt: true },
    ...Array.from({ length: 48 }, (_, i) => ({ ...login, id: 'extra-' + i, name: 'Service ' + i, username: 'user-' + i })),
    { ...login, id: 'tail', name: 'ZZZ', username: 'end-of-list' },
  ];
  await page.evaluate(seedLogins, { entries });
  await page.reload();
  await page.locator('#search').waitFor();
  await page.evaluate(() => {
    // Only this extension page uses the fixed clock. Leave browser timers and other windows running.
    Date.now = () => 59_000;
    navigator.clipboard.writeText = async value => { window.copiedCode = value; };
  });
}

async function expectCodes(card, current, next, seconds) {
  for (const [kind, value] of [['current', current], ['next', next]]) {
    const digits = card.locator('button.code-' + kind + ' .code-value');
    const middle = value.length / 2;
    await digits.filter({ hasText: new RegExp('^' + value.slice(0, middle) + '\\s+' + value.slice(middle) + '$') }).waitFor();
  }
  await card.locator('.code-time').filter({ hasText: new RegExp('^' + seconds + '\\D*$') }).waitFor();
}

async function checkCodeLayout(card) {
  const [left, right] = await card.locator('.code-value').evaluateAll(values => values.map(value => {
    const style = getComputedStyle(value), button = value.parentElement;
    return {
      size: style.fontSize, weight: style.fontWeight, color: style.color,
      width: button.offsetWidth, height: button.offsetHeight, fits: value.offsetWidth <= button.offsetWidth,
    };
  }));
  assert.notEqual(left.color, right.color);
  assert.ok(left.fits && right.fits);
  assert.deepEqual(left, { ...right, color: left.color }, 'both codes have equal typography and copy targets');
}

async function checkCountdown(card) {
  const [start, middle] = await card.evaluate(row => {
    const bar = row.querySelector('.code-progress'), ring = row.querySelector('.code-time');
    const animations = [bar, ring].map(el => el.getAnimations()[0]);
    // Sample two positions within the very same second, independent of the test runner's speed.
    return [3000, 3500].map(elapsed => {
      for (const animation of animations) animation.currentTime = elapsed;
      return [new DOMMatrix(getComputedStyle(bar).transform).a,
        parseFloat(getComputedStyle(ring).getPropertyValue('--code-sweep')) / 360];
    });
  });
  for (const [bar, ring] of [start, middle]) assert.ok(Math.abs(bar - ring) < 0.001);
  assert.ok(Math.abs(start[0] - middle[0] - 0.5 / 7) < 0.001, 'the seven-second bar and ring move continuously');
}

export async function checkCodes(context, popupUrl) {
  const page = await context.newPage();
  try {
    await page.goto(popupUrl);
    await seedCodes(page);
    await page.locator('.nav-codes').click();
    const search = page.locator('#codes-search'), cards = page.locator('.code-card');
    const card = text => cards.filter({ hasText: text });
    const alice = card('alice'), bob = card('bob'), tail = card('end-of-list');
    const rendered = row => row.locator('.code-value').filter({ hasText: /\d/ });
    await tail.waitFor({ state: 'attached' });
    assert.equal(await cards.count(), 54, 'each TOTP login in both vaults has a card, including duplicate item IDs');
    assert.equal(await card('no-key').count(), 0);
    await expectCodes(alice, '287082', '359152', 1);
    await expectCodes(bob, '45349119', '69332375', 4);
    await checkCodeLayout(alice);
    await checkCodeLayout(bob);
    await checkCountdown(bob);
    assert.equal(await rendered(tail).count(), 0, 'offscreen cards have no codes');
    assert.ok(await page.locator('.main-scroll').evaluate(area => area.scrollWidth <= area.clientWidth));
    for (const [button, value] of [['.code-current', '287082'], ['.code-next', '359152']]) {
      await alice.locator(button).click();
      await page.waitForFunction(value => window.copiedCode === value, value);
    }
    // Click in the same task as the clock jump, before the next display tick.
    const transition = await alice.evaluate(async row => {
      const button = row.querySelector('.code-next');
      const [current, next] = row.querySelectorAll('.code-value');
      const target = next.getBoundingClientRect().x;
      Date.now = () => 60_000;
      button.click();
      // Take a snapshot before the asynchronous vault read can finish.
      const refresh = row._tick();
      const snapshot = {
        promoted: current.textContent,
        fromRight: Math.abs(current.getBoundingClientRect().x - target) < 1,
        seconds: row.querySelector('.code-time').textContent,
      };
      await refresh;
      return { ...snapshot, fadingIn: getComputedStyle(next).opacity === '0' };
    });
    assert.deepEqual(transition, { promoted: '359 152', fromRight: true, fadingIn: true, seconds: '30' });
    await page.waitForFunction(() => window.copiedCode === '969429');
    await expectCodes(alice, '359152', '969429', 30);
    assert.ok(await alice.locator('.code-next').evaluate(button => button === document.activeElement),
      'the refresh leaves keyboard focus on the selected button');
    await expectCodes(bob, '45349119', '69332375', 3);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.deepEqual(await bob.evaluate(async row => {
      Date.now = () => 63_000;
      await row._tick();
      return [row.querySelector('.code-current .code-value').textContent,
        row.querySelector('.code-pair').getAnimations({ subtree: true }).length];
    }), ['6933 2375', 0], 'reduced motion keeps the code handoff without sliding');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await bob.evaluate(async row => {
      Date.now = () => 60_000;
      await row._tick();
    });
    await expectCodes(bob, '45349119', '69332375', 3);
    await tail.scrollIntoViewIfNeeded();
    await expectCodes(tail, '359152', '969429', 30);
    await rendered(alice).first().waitFor({ state: 'detached' });

    await search.fill('BOB');
    await expectCodes(bob, '45349119', '69332375', 3);
    assert.equal(await cards.count(), 1);
    await search.fill('work.example');
    await expectCodes(bob, '45349119', '69332375', 3);
    assert.ok(!await page.evaluate(seed => document.body.innerHTML.includes(seed), new URL(custom).searchParams.get('secret')),
      'no seed in the DOM');
    await search.fill('unknown.example');
    await page.locator('.codes-empty').waitFor();
    assert.equal(await cards.count(), 0);
    await search.fill('Bad key');
    await card('invalid').locator('.code-error').waitFor();
    assert.equal(await rendered(cards).count(), 0);
    await search.fill('Protected');
    const first = card('Protected one'), second = card('Protected two');
    await first.locator('.code-reveal').waitFor();
    assert.equal(await rendered(cards).count(), 0, 'protected codes remain hidden before verification');
    await first.locator('.code-reveal').click();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.equal(await search.inputValue(), 'Protected');
    await first.locator('.code-reveal').click();
    await page.locator('.password-prompt input').fill(master);
    await page.locator('.password-prompt .primary').click();
    await page.locator('.nav-codes[aria-current=page]').waitFor();
    await expectCodes(first, '359152', '969429', 30);
    await second.locator('.code-reveal').waitFor();
    assert.equal(await rendered(second).count(), 0, 'verification applies to only one item');
    await page.locator('.nav-vault').click();
    await page.locator('.nav-codes').click();
    await search.fill('Protected');
    await first.locator('.code-reveal').waitFor();
    assert.equal(await rendered(cards).count(), 0, 'verification does not survive leaving Codes');

    await search.fill('alice');
    await expectCodes(alice, '359152', '969429', 30);
    await page.evaluate(async seed => {
      const bw = await import('/platform/bitwarden.js');
      const { cacheSavedCipher } = await import('/vault/cache.js');
      const { local, session } = chrome.storage;
      const key = bw.unb64((await session.get('personal:key'))['personal:key']);
      const raw = (await local.get('personal:c:same-id'))['personal:c:same-id'];
      raw.revisionDate = new Date().toISOString();
      raw.login.totp = await bw.encrypt(seed, key);
      await cacheSavedCipher(local, session, 'personal', key, raw);
    }, custom);
    await expectCodes(alice, '45349119', '69332375', 3);
    assert.ok(await page.evaluate(async () => {
      const { 'personal:summary8': summary } = await chrome.storage.session.get('personal:summary8');
      return !summary.includes('JBSWY3DPEHPK3PXP') && !summary.includes('45349119') && !summary.includes('69332375');
    }), 'the new seed and its codes are absent from the search index');
    const other = await context.newPage();
    await other.goto(popupUrl);
    await other.getByTitle('Lock all vaults', { exact: true }).click();
    await page.locator('#unlock-form').waitFor();
    assert.equal(await cards.count(), 0, 'locking in another window clears all visible codes');
    await other.close();
  } finally {
    await page.close();
  }
}
