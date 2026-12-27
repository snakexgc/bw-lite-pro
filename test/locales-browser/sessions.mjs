import assert from 'node:assert/strict';
import { accessFixture, identityFixture, kdfFixture } from '../auth-fixtures.mjs';
import { checkWidth } from './fixtures.mjs';

export async function checkFirstLoginAfterVerification(page, locale) {
  const server = 'https://first-login.example.test', email = 'first@example.test', password = 'fixture master password';
  await page.evaluate(async () => {
    await chrome.storage.local.set({ accounts: [] });
    await chrome.storage.session.clear();
  });
  await page.reload();
  const wrapped = await page.evaluate(async ({ email, password }) => {
    const bw = await import('/platform/bitwarden.js');
    const wrapping = await bw.stretch(await bw.makeMasterKey(password, email, { kdf: 0, kdfIterations: 5000 }));
    return bw.encrypt(new Uint8Array(64).fill(2), wrapping);
  }, { email, password });
  await page.route(`${server}/api/config`, route => route.fulfill({ json: { featureStates: {} } }));
  await page.route(`${server}/identity/accounts/prelogin/password`, route => route.fulfill({ json: { kdfSettings: kdfFixture() } }));
  await page.route(`${server}/identity/connect/token`, route => {
    const body = new URLSearchParams(route.request().postData());
    if (body.get('newDeviceOtp') !== '123456') return route.fulfill({ status: 400, json: { ErrorModel: { Message: 'new device verification required' } } });
    return route.fulfill({ json: identityFixture(email, wrapped) });
  });
  const finishSync = Promise.withResolvers();
  await page.route(`${server}/api/sync`, async route => {
    await finishSync.promise;
    await route.fulfill({ json: { profile: { id: 'fixture-account' }, ciphers: [] } });
  });
  const gate = await page.evaluateHandle(() => {
    const set = chrome.storage.session.set.bind(chrome.storage.session);
    const reached = Promise.withResolvers(), proceed = Promise.withResolvers();
    let showedUnlock = false;
    const observer = new MutationObserver(records => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node.nodeType === Node.ELEMENT_NODE && [...node.querySelectorAll('button')].some(button => button.textContent === 'Unlock'))
            showedUnlock = true;
        }
      }
    });
    observer.observe(document.getElementById('app'), { childList: true, subtree: true });
    chrome.storage.session.set = async values => {
      if (Object.keys(values).some(slot => slot.endsWith(':key'))) {
        const { accounts } = await chrome.storage.local.get('accounts');
        reached.resolve(accounts.length);
        await proceed.promise;
      }
      return set(values);
    };
    return { reached: reached.promise, proceed: proceed.resolve, sawUnlock: () => { observer.disconnect(); return showedUnlock; } };
  });
  const login = page.getByRole('button', { name: locale.login, exact: true });
  await page.getByLabel(locale.server, { exact: true }).fill(server);
  await page.getByLabel(locale.email, { exact: true }).fill(email);
  await page.getByLabel(locale.password, { exact: true }).fill(password);
  await login.click();
  await page.locator('#login-code').fill('123456');
  let publishedAccounts;
  try {
    const sync = page.waitForRequest(`${server}/api/sync`, { timeout: 10000 });
    await login.click();
    publishedAccounts = await gate.evaluate(g => g.reached);
    await gate.evaluate(g => g.proceed());
    await sync;
    await page.evaluate(async () => {
      await chrome.storage.session.set({ 'other-popup:key': 'old key' });
      const observed = new Promise(resolve => {
        const listener = (changes, area) => {
          if (area !== 'session' || changes['other-popup:key']?.newValue !== undefined || !changes['other-popup:key']) return;
          chrome.storage.onChanged.removeListener(listener);
          resolve();
        };
        chrome.storage.onChanged.addListener(listener);
      });
      await chrome.storage.session.remove('other-popup:key');
      await observed;
    });
    assert.equal(await page.getByRole('button', { name: 'Unlock', exact: true }).count(), 0,
      'the first sign-in must not show the serverless unlock form during sync');
    await page.getByRole('button', { name: 'Opening vault…', exact: true }).waitFor();
    assert.equal(await page.getByLabel(locale.server, { exact: true }).inputValue(), server);
    assert.equal(publishedAccounts, 0, 'a new account must not become visible before its session key');
  } finally { finishSync.resolve(); }
  await page.locator('#search').waitFor();
  assert.equal(await gate.evaluate(g => g.sawUnlock()), false, 'the unlock screen never renders during first sign-in');
}

export async function checkReloginAfterVerification(page, locale) {
  const credentials = { server: 'https://relogin.example.test', email: 'existing@example.test', password: 'fixture master password' };
  const wrapped = await page.evaluate(async ({ server, email, password }) => {
    const bw = await import('/platform/bitwarden.js');
    const kdf = { kdf: 0, kdfIterations: 5000 };
    const wrapping = await bw.stretch(await bw.makeMasterKey(password, email, kdf));
    const oldKey = new Uint8Array(64), newKey = new Uint8Array(64).fill(1);
    await chrome.storage.local.set({ accounts: [{ id: 'existing', server, email, label: 'Existing vault', kdf,
      protectedKey: await bw.encrypt(oldKey, wrapping), lastSync: Date.now() }] });
    await chrome.storage.session.set({ 'existing:key': bw.b64(oldKey), 'existing:summary8': '[]' });
    return bw.encrypt(newKey, wrapping);
  }, credentials);
  const { server, email, password } = credentials;
  await page.route(`${server}/api/config`, route => route.fulfill({ json: { featureStates: {} } }));
  await page.route(`${server}/identity/accounts/prelogin/password`, route => route.fulfill({ json: { kdfSettings: kdfFixture() } }));
  await page.route(`${server}/identity/connect/token`, route => {
    const body = new URLSearchParams(route.request().postData());
    const tokens = { ...identityFixture(credentials.email, wrapped), refresh_token: 'fixture-refresh' };
    if (body.get('grant_type') === 'refresh_token') return route.fulfill({ json: tokens });
    if (body.get('twoFactorToken') !== '123456') return route.fulfill({ status: 400, json: { TwoFactorProviders2: { '0': null } } });
    return route.fulfill({ json: { Key: wrapped, ...tokens } });
  });
  const finishSync = Promise.withResolvers();
  let syncRequests = 0;
  await page.route(`${server}/api/sync`, async route => {
    if (++syncRequests > 1) return route.fulfill({ json: { profile: { id: 'fixture-account' }, ciphers: [] } });
    await finishSync.promise;
    await route.fulfill({ status: 503, json: { message: 'Fixture sync failed' } });
  });
  const other = await page.context().newPage();
  await other.goto(page.url());
  await other.locator('#search').waitFor();
  await page.reload();
  await page.locator('.nav-settings').click();
  await page.getByRole('button', { name: locale.vaultOptions, exact: true }).click();
  await page.getByRole('button', { name: locale.manage, exact: true }).click();
  await page.getByRole('button', { name: locale.addVault, exact: true }).click();
  const serverField = page.getByLabel(locale.server, { exact: true });
  const logIn = page.getByRole('button', { name: locale.login, exact: true });
  await page.getByLabel(locale.email, { exact: true }).fill(email);
  await page.getByLabel(locale.password, { exact: true }).fill(password);
  await logIn.click();
  await page.getByLabel(locale.authenticatorCode, { exact: true }).fill('123456');
  try {
    await Promise.all([page.waitForRequest(`${server}/api/sync`, { timeout: 5000 }), logIn.click()]);
    await other.getByRole('button', { name: 'Unlock', exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Unlock', exact: true }).count(), 0,
      'replacing the session key during two-step sign-in must not show the unlock form');
    assert.equal(await serverField.inputValue(), server);
  } finally { finishSync.resolve(); }
  await page.locator('#search').waitFor();
  await page.locator('#status').filter({ hasText: '503' }).waitFor();
  assert.equal(await logIn.count(), 0, 'a successful login opens the vault when sync fails');
  await page.locator('#sync').click();
  await page.getByRole('button', { name: 'sync', exact: true }).and(page.locator(':enabled')).waitFor();
  assert.equal(await page.locator('#status').textContent(), '', 'manual sync recovers without another login');
  assert.equal(syncRequests, 2);
  await other.close();
}

export async function checkLogout(page, locale) {
  const ids = ['logout-one', 'logout-two'];
  await page.evaluate(async ({ ids, access }) => {
    const key = btoa(String.fromCharCode(...new Uint8Array(64)));
    await chrome.storage.session.clear();
    await chrome.storage.local.set({ accounts: ids.map(id => ({ id, server: 'https://logout.example.test',
      email: `${id}@example.test`, label: id, lastSync: Date.now(), tokens: { access: access[id] }, persistKey: key,
      rememberedTwoFactorToken: 'fixture-trust' })),
    'logout-one:c:stale': 'orphan fixture', 'logout-one:generatorHistory': 'fixture', 'logout-two:c:kept': 'fixture',
    used: { 'logout-one:item': 1, 'logout-two:item': 2 } });
    await chrome.storage.session.set(Object.fromEntries(ids.flatMap(id => [[`${id}:key`, key], [`${id}:summary8`, '[]'],
      [`${id}:sendConfig`, { fixture: true }]])));
  }, { ids, access: Object.fromEntries(ids.map(id => [id, accessFixture(`${id}@example.test`, id)])) });
  const other = await page.context().newPage();
  try {
    await other.goto(page.url());
    await other.locator('#search').waitFor();
    await page.reload();
    await page.locator('.nav-settings').click();
    await page.locator('#account-security').click();
    await page.locator('#logout-settings').click();
    await checkWidth(page);
    const target = page.locator('#logout-account');
    assert.equal(await target.inputValue(), '', 'merged vaults require an explicit logout target');
    await target.selectOption(ids[0]);
    await page.getByRole('button', { name: locale.back, exact: true }).click();
    assert.equal(await page.evaluate(async () => (await chrome.storage.local.get('accounts')).accounts.length), 2);
    await page.locator('#logout-settings').click();
    await target.selectOption(ids[0]);
    await page.locator('.logout-form .primary').click();
    await page.locator('#search').waitFor();
    assert.deepEqual(await page.evaluate(async id => {
      const local = await chrome.storage.local.get(null), session = await chrome.storage.session.get(null);
      return { ids: local.accounts.map(a => a.id), oldSlots: [...Object.keys(local), ...Object.keys(session), ...Object.keys(local.used)]
        .filter(slot => slot.startsWith(`${id}:`)), keptCipher: local['logout-two:c:kept'], keptKey: !!session['logout-two:key'] };
    }, ids[0]), { ids: [ids[1]], oldSlots: [], keptCipher: 'fixture', keptKey: true });

    await other.getByRole('button', { name: 'lock', exact: true }).click();
    const logout = page.getByRole('button', { name: 'Log out', exact: true });
    await logout.click();
    await page.getByText('logout-two@example.test · https://logout.example.test', { exact: true }).waitFor();
    await page.locator('.logout-form .primary').click();
    await page.getByLabel(locale.server, { exact: true }).waitFor();
    await other.getByLabel(locale.server, { exact: true }).waitFor();
    assert.deepEqual(await page.evaluate(async () => (await chrome.storage.local.get('accounts')).accounts), []);
  } finally { await other.close(); }

  const last = 'logout-last-unlocked';
  await page.evaluate(async ({ id, access }) => {
    const key = btoa(String.fromCharCode(...new Uint8Array(64)));
    await chrome.storage.local.set({ accounts: [{ id, server: 'https://logout.example.test',
      email: `${id}@example.test`, label: id, lastSync: Date.now(), tokens: { access } }] });
    await chrome.storage.session.set({ [`${id}:key`]: key, [`${id}:summary8`]: '[]' });
  }, { id: last, access: accessFixture(`${last}@example.test`, last) });
  await page.reload();
  await page.locator('#search').waitFor();
  await page.locator('.nav-settings').click();
  await page.locator('#account-security').click();
  await page.locator('#logout-settings').click();
  await page.evaluate(id => {
    // Force the logout popup to handle session revocation before its own cleanup returns.
    const local = chrome.storage.local;
    const remove = local.remove.bind(local);
    const revoked = new Promise(resolve => {
      const listener = (changes, area) => {
        if (area !== 'session' || !changes[`${id}:key`]?.oldValue || changes[`${id}:key`].newValue !== undefined) return;
        chrome.storage.onChanged.removeListener(listener);
        resolve();
      };
      chrome.storage.onChanged.addListener(listener);
    });
    local.remove = async keys => {
      local.remove = remove;
      await Promise.all([remove(keys), revoked]);
    };
  }, last);
  await page.locator('.logout-form .primary').click();
  await page.getByLabel(locale.server, { exact: true }).waitFor({ timeout: 5000 });
  assert.deepEqual(await page.evaluate(async id => ({
    accounts: (await chrome.storage.local.get('accounts')).accounts,
    sessionKeys: (await chrome.storage.session.getKeys()).filter(key => key.startsWith(id + ':')),
  }), last), { accounts: [], sessionKeys: [] });
}
