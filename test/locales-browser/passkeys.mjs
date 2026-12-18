import assert from 'node:assert/strict';
import { checkWidth } from './fixtures.mjs';

const widths = [410, 320, 260];

async function checkPicker(page, count) {
  await page.locator('.passkey-alternatives').waitFor();
  for (const width of widths) {
    await page.setViewportSize({ width, height: 820 });
    await checkWidth(page);
    const layout = await page.locator('.passkey-list').evaluate(list => {
      const box = el => el.getBoundingClientRect();
      const [device, cancel] = [...list.querySelectorAll('.passkey-alternatives button')].map(box);
      const rows = [...list.querySelectorAll('.row')];
      return {
        count: rows.length,
        alternatives: device.top === cancel.top && device.bottom === cancel.bottom && device.right < cancel.left,
        aligned: rows.every(row => {
          const [info, action] = [...row.children].map(box);
          if (innerWidth === 260) return info.bottom < action.top && info.left === action.left && info.right === action.right;
          return action.left === cancel.left && action.right === cancel.right && info.right === device.right &&
            Math.abs(info.y + info.height / 2 - action.y - action.height / 2) < 1;
        }),
        readable: [...list.querySelectorAll('b, small, button')].every(el => el.scrollWidth <= el.clientWidth),
      };
    });
    assert.deepEqual(layout, { count, alternatives: true, aligned: true, readable: true }, `passkey choices at ${width}px`);
  }
}

export async function checkPasskeyLayout(context, worker, url, locale) {
  const zh = locale.lang === 'zh-CN';
  const rpId = 'identity'.repeat(6) + '.example.test';
  const username = 'team-member'.repeat(4) + '@example.test';
  await worker.evaluate(async ({ rpId, username }) => {
    const accounts = ['a', 'b', 'locked'].map(id => ({
      id, email: id + '@example.test', label: 'Long vault label ' + id, server: 'https://example.test', lastSync: Date.now(),
    }));
    const key = btoa(String.fromCharCode(...new Uint8Array(64)));
    const origin = 'https://' + rpId;
    const login = (a, id, username, credentialId) => ({ a, id, username, name: 'Example', uris: [origin],
      passkeys: credentialId ? [{ credentialId, userName: username, rpId, discoverable: 'true' }] : [] });
    const request = (id, kind, options) => ({ id, kind, rpId, origin, tabId: 0, options, expires: Date.now() + 60000 });
    const create = { user: { name: username }, rp: { id: rpId, name: 'Example' } };
    await chrome.storage.local.set({ accounts });
    await chrome.storage.session.set({
      'a:key': key, 'b:key': key,
      'a:summary8': JSON.stringify([login('a', 'first', username, 'b64.AAEC'), login('a', 'second', 'other')]),
      'b:summary8': JSON.stringify([login('b', 'third', 'work', 'b64.AAED')]),
      'pk:create': request('create', 'create', create),
      'pk:use': request('use', 'get', { rpId, userVerification: 'required' }),
      'pk:direct': { ...request('direct', 'get', { rpId, userVerification: 'required' }), frameId: 0, contextId: 'fixture',
        selection: { account: 'a', cipher: 'first', credential: 'b64.AAEC', userPresent: true } },
      'pk:empty': request('empty', 'get', { rpId, allowCredentials: [{ id: 'BAUG', type: 'public-key' }] }),
      'pk:exists': request('exists', 'create', { ...create, excludeCredentials: [{ id: 'AAEC', type: 'public-key' }] }),
    });
  }, { rpId, username });
  for (const [id, count] of [['create', 4], ['use', 2], ['empty', 0], ['exists', 0]]) {
    const page = await context.newPage();
    await page.goto(url + '#pk=' + id);
    await checkPicker(page, count);
    const account = page.locator('.row').filter({ hasText: username });
    if (id === 'create') {
      await account.getByRole('button', { name: zh ? '替换通行密钥' : 'Replace passkey' }).click();
      await checkPicker(page, 0);
      const confirm = await page.locator('.passkey-list > button').boundingBox();
      assert.equal(confirm.width, (await page.locator('.passkey-list').boundingBox()).width);
    } else if (id === 'use') {
      await account.getByRole('button', { name: zh ? '使用' : 'Use', exact: true }).click();
      const password = page.locator('input[type=password]');
      await password.waitFor();
      assert.ok((await page.locator('label').textContent()).includes(rpId));
      for (const width of widths) {
        await page.setViewportSize({ width, height: 580 });
        await checkWidth(page);
        const field = await password.boundingBox();
        const prompt = await page.locator('form label').evaluate(label => ({
          width: label.getBoundingClientRect().width, wrap: getComputedStyle(label).textWrapStyle,
        }));
        assert.equal(prompt.width, field.width);
        assert.notEqual(prompt.wrap, 'balance', 'The prompt uses the input width before wrapping');
        const [next, cancel] = await page.locator('form button').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect()));
        assert.equal(next.left, field.x);
        assert.equal(cancel.right, field.x + field.width);
        assert.equal(next.height, field.height);
        assert.deepEqual([next.top, next.width, next.height], [cancel.top, cancel.width, cancel.height]);
      }
    }
    await page.close();
  }
  // A passkey chosen on the website skips the picker. Let the browser control
  // the viewport here so the test measures actual window resizes.
  const opened = context.waitForEvent('page');
  await worker.evaluate(url => chrome.windows.create({ type: 'popup', width: 410, height: 320, url }), url + '#pk=direct');
  const win = await opened;
  try {
    const fits = () => win.waitForFunction(() => {
      const box = document.querySelector('main').getBoundingClientRect();
      return box.width === innerWidth && Math.abs(box.height - innerHeight) < 2;
    }, null, { timeout: 5000 });
    await win.locator('input[type=password]').waitFor();
    await fits();
    const initial = await win.evaluate(() => innerHeight);
    await win.getByRole('alert', { includeHidden: true }).evaluate(el => { el.textContent = 'Verification failed'; });
    await fits();
    assert.ok(await win.evaluate(() => innerHeight) > initial);
  } finally {
    await win.close();
  }
}
