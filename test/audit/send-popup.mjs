// Run the actual extension UI in a throwaway Chromium profile. Both accounts,
// identity grants, vaults, files and storage endpoints are synthetic.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { encrypt, makeMasterKey, stretch } from '../../platform/bitwarden.js';
import { popupUrl as extensionPopupUrl } from '../../platform/extension.js';
import { accessFixture, identityFixture, kdfFixture } from '../auth-fixtures.mjs';
import { sendBrowserChecks } from '../test-send-browser.mjs';

const server = 'https://sends.example.test', masterPassword = crypto.randomUUID();
const emails = ['first@example.test', 'second@example.test'];
const kdf = { kdf: 0, kdfIterations: 5000 };
const accounts = await Promise.all(emails.map(async email => {
  const id = crypto.randomUUID(), access = accessFixture(email, id), refresh = crypto.randomUUID();
  const wrapped = await encrypt(crypto.getRandomValues(new Uint8Array(64)), await stretch(await makeMasterKey(masterPassword, email, kdf)));
  return { email, id, access, refresh, wrapped, sends: new Map(), renewals: 0 };
}));
const owner = req => accounts.find(a => req.headers().authorization === 'Bearer ' + a.access);
function syncFixture(req) {
  const account = owner(req);
  assert.ok(account);
  return { profile: { id: account.id, premium: true, securityStamp: 'test', organizations: [] },
    folders: [], collections: [], ciphers: [], sends: [...account.sends.values()] };
}
const extension = fileURLToPath(new URL('../../', import.meta.url));
const context = await chromium.launchPersistentContext('', {
  channel: 'chromium', headless: true, locale: 'en-US', env: { ...process.env, LANGUAGE: 'en_US' },
  args: ['--lang=en-US', '--disable-background-networking', '--disable-extensions-except=' + extension,
    '--load-extension=' + extension],
});
try {
  context.setDefaultTimeout(9000);
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const unexpected = [];
  await context.route(/^https?:/, async route => {
    const req = route.request(), { origin, pathname } = new URL(req.url()), method = req.method();
    if (origin !== server) return route.abort();
    const send = json => route.fulfill({ json });
    if (pathname === '/api/config') return send({ featureStates: {} });
    if (pathname === '/identity/accounts/prelogin/password') return send({ kdfSettings: kdfFixture(kdf) });
    if (pathname === '/identity/connect/token') {
      const body = new URLSearchParams(req.postData()), renewal = body.get('grant_type') === 'refresh_token';
      const account = accounts.find(a => renewal ? body.get('refresh_token') === a.refresh : body.get('username') === a.email);
      if (!account || body.get('client_id') !== 'browser') return route.abort();
      if (renewal) account.renewals++;
      return send({ ...identityFixture(account.email, account.wrapped, kdf), access_token: account.access, refresh_token: account.refresh });
    }
    const account = owner(req);
    if (!account) return route.abort();
    if (pathname === '/api/sync') return send(syncFixture(req));
    if (pathname === '/api/accounts/revision-date') return send(0);
    if (pathname.startsWith('/api/sends')) {
      const [, , , id, sub] = pathname.split('/'), rows = account.sends;
      if (method === 'POST' && (!id || id === 'file')) {
        const data = req.postDataJSON();
        assert.equal(data.deletionDate, data.expirationDate);
        const row = { ...data, id: crypto.randomUUID(), accessId: crypto.randomUUID(), accessCount: 0,
          revisionDate: new Date().toISOString() };
        if (data.type === 1) row.file = { ...row.file, id: 'file', size: String(data.fileLength) };
        rows.set(row.id, row);
        return send(data.type === 1 ? { fileUploadType: 0, url: '', sendResponse: row } : row);
      }
      const row = rows.get(id);
      if (!row) return route.fulfill({ status: 404 });
      if (method === 'POST' && sub === 'file') return route.fulfill({ status: 204 });
      if (method === 'GET') return send(row);
      if (method === 'PUT') {
        Object.assign(row, sub === 'remove-password' ? { authType: 2, password: null } : req.postDataJSON());
        row.revisionDate = new Date().toISOString();
        return send(row);
      }
      if (method === 'DELETE') {
        rows.delete(id);
        return route.fulfill({ status: 204 });
      }
    }
    unexpected.push(method);
    return route.abort();
  });
  const popup = await context.newPage();
  await popup.goto(await worker.evaluate(extensionPopupUrl));
  await popup.getByLabel('Server', { exact: true }).fill(server);
  await popup.getByLabel('Email', { exact: true }).fill(emails[0]);
  await popup.getByLabel('Master password', { exact: true }).fill(masterPassword);
  await popup.getByRole('button', { name: 'Log in', exact: true }).click();
  await popup.locator('#search').waitFor();
  await sendBrowserChecks(popup, { secondEmail: emails[1], masterPassword, syncFixture });
  assert.ok(accounts[0].renewals > 0);
  assert.equal(accounts[1].renewals, 0, 'manual sync must only renew the selected vault');
  assert.ok(accounts.every(a => !a.sends.size));
  assert.equal(unexpected.length, 0);
  console.log('Offline Chromium Send checks passed for two accounts with forced token refresh.');
} finally { await context.close(); }
