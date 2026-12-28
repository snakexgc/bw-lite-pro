import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { seedLogins } from './fixtures.mjs';

export async function checkCodeIcons(context, popupUrl) {
  const page = await context.newPage();
  const requests = [];
  const host = 'https://self.example.test/team';
  const cloud = 'https://icons.bitwarden.eu/login.example.com/icon.png';
  const self = host + '/icons/login.example.com/icon.png';
  const broken = host + '/icons/missing.example.com/icon.png';
  try {
    await page.route(/^https?:/, async route => {
      const request = route.request(), headers = await request.allHeaders();
      requests.push(request.url());
      assert.ok(!headers.authorization && !headers.cookie && !headers.referer);
      if (request.url() === broken) return route.fulfill({ contentType: 'text/html', body: '<html>Missing</html>' });
      const contentType = request.url() === self ? 'application/octet-stream' : 'image/png';
      return route.fulfill({ contentType, path: fileURLToPath(new URL('../../icons/48.png', import.meta.url)) });
    });
    await page.goto(popupUrl);
    await page.evaluate(async server => {
      const { local, session } = chrome.storage;
      const accounts = ['personal', 'team'].map(id => ({ id, email: id + '@example.test', label: id,
        server: id === 'personal' ? 'https://vault.bitwarden.eu' : server, lastSync: Date.now() }));
      await local.set({ accounts });
      for (const { id } of accounts) await session.set({ [id + ':key']: btoa('x'.repeat(64)) });
    }, host);
    const login = { a: 'personal', name: 'Login', uris: ['https://login.example.com/path?private=1'], totp: 'JBSWY3DPEHPK3PXP' };
    await page.evaluate(seedLogins, { entries: [
      { ...login, id: 'web', username: 'alice' },
      { ...login, id: 'domain', name: 'login.example.com', uris: [], username: 'bob' },
      { ...login, a: 'team', id: 'team', username: 'chris' },
      { ...login, a: 'team', id: 'bad', uris: ['missing.example.com'], username: 'dana' },
    ] });
    const viewport = page.viewportSize();
    await page.setViewportSize({ ...viewport, height: 290 });
    await page.reload();
    await page.locator('.nav-codes').click();
    const remote = page.locator('.code-icon img[src^="blob:"]');
    await remote.first().waitFor();
    assert.ok(!requests.includes(broken), 'cards below the viewport wait to request icons');
    await page.setViewportSize(viewport);
    await remote.nth(2).waitFor();
    const globe = page.locator('.code-card').filter({ hasText: 'dana' }).locator('img[src$="globe.svg"]');
    await globe.waitFor();
    await globe.evaluate(img => img.decode());
    await page.setViewportSize({ ...viewport, height: 290 });
    await globe.scrollIntoViewIfNeeded();
    await remote.first().scrollIntoViewIfNeeded();
    await page.setViewportSize(viewport);
    await remote.first().evaluate(img => img.decode());
    assert.ok(await remote.evaluateAll(images => images.every(img => img.naturalWidth === 48)));
    await page.locator('#codes-search').fill('alice');
    await remote.first().waitFor();
    assert.deepEqual(requests.sort(), [cloud, self, broken].sort(), 'only one request per icon service and website');

    await page.locator('.nav-settings').click();
    await page.locator('#appearance-settings').click();
    await page.locator('#setting-showCodeIcons:checked').uncheck();
    await page.locator('#setting-showCodeIcons:enabled').waitFor();
    await page.reload();
    await page.locator('.nav-codes').click();
    const fallback = page.locator('.code-icon img[src$="globe.svg"]');
    await fallback.nth(3).waitFor();
    await page.locator('.code-current .code-value').first().filter({ hasText: /\d/ }).waitFor();
    assert.equal(requests.length, 3, 'turning off icons prevents network requests even after reopening the popup');
    await page.evaluate(() => chrome.storage.local.remove('showCodeIcons'));
    await remote.nth(2).waitFor();
  } finally {
    await page.close();
  }
}
