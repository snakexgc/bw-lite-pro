import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

test('a new login animates the toolbar icon and acknowledging it restores the normal icon', async t => {
  const extension = fileURLToPath(new URL('../../', import.meta.url));
  const context = await chromium.launchPersistentContext('', {
    channel: process.env.BWLITE_TEST_BROWSER || 'chromium', headless: true,
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  t.after(() => context.close());
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  await worker.evaluate(async () => {
    const key = btoa('x'.repeat(64));
    await chrome.storage.local.set({ accounts: [{ id: 'test', label: 'Fixture', email: 'alice@example.test',
      server: 'https://vault.example.test', syncSchema: 1, lastSync: Date.now() }] });
    await chrome.storage.session.set({ 'test:key': key, 'test:summary8': '[]' });
    // Observe completed browser calls. Recording just the arguments misses image load failures.
    const setIcon = chrome.action.setIcon.bind(chrome.action);
    globalThis.iconFrames = [];
    chrome.action.setIcon = async details => {
      try {
        await setIcon(details);
        const icon = details.path[16].split('/').pop();
        if (iconFrames.length || icon !== '16.png') iconFrames.push(icon);
      } catch (error) {
        iconFrames.push(String(error));
        throw error;
      }
    };
  });
  const page = await context.newPage();
  const url = 'https://reminder.example.test/login';
  await page.route(url, route => route.fulfill({ contentType: 'text/html', body:
    '<form onsubmit="event.preventDefault()"><input autocomplete="username" value="alice">' +
    '<input type="password" autocomplete="current-password" value="fixture"><button>Sign in</button></form>' }));
  await page.goto(url);
  await page.getByRole('button', { name: 'Sign in' }).click();
  const frames = await worker.evaluate(async () => {
    const deadline = Date.now() + 5000;
    while (iconFrames.length < 5 && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 50));
    return iconFrames;
  });
  assert.deepEqual(frames.slice(0, 5), ['save-16.png', 'save-mid-16.png', 'save-small-16.png', 'save-mid-16.png', 'save-16.png']);
  const restored = await worker.evaluate(async () => {
    await chrome.action.openPopup();
    const deadline = Date.now() + 5000;
    while (iconFrames.at(-1) !== '16.png' && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 50));
    const { saveQueue, seenSaveIds = [] } = await chrome.storage.session.get(['saveQueue', 'seenSaveIds']);
    return { pending: saveQueue.length, read: seenSaveIds.includes(saveQueue[0]), icon: iconFrames.at(-1) };
  });
  assert.deepEqual(restored, { pending: 1, read: true, icon: '16.png' });
});
