import assert from 'node:assert/strict';
import { popupUrl as extensionPopupUrl } from '../platform/extension.js';
import { readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { chromium } from 'playwright';
import { concealedFields, fieldLabel, linkedFields, secretFields, types } from '../vault/item-types.js';

const extension = resolve(process.argv[2] ?? '.');
const locale = async code => JSON.parse(await readFile(join(extension, '_locales', code, 'messages.json'), 'utf8'));
const en = await locale('en'), zh = await locale('zh_CN');
const label = key => key === 'totp' ? 'authenticatorKey' : fieldLabel(key);
const typeLabel = type => 'type' + types[type][0].toUpperCase() + types[type].slice(1);
const messages = new Set(['rvLinked', 'vaultCopyField', 'vaultRestrictedItem', 'view', 'hideValue', 'show']);
for (let i = 1; i < types.length; i++) {
  messages.add(typeLabel(i));
  for (const key of secretFields[types[i]] ?? []) messages.add(label(key));
  for (const [, key] of linkedFields(i)) messages.add(key);
}
for (const messagesInLocale of [en, zh]) for (const key of messages) {
  assert.ok(messagesInLocale[key]?.message, 'Missing localized field or action: ' + key);
}

const context = await chromium.launchPersistentContext('', {
  channel: 'chromium', headless: true, locale: 'en-US', viewport: { width: 380, height: 580 },
  env: { ...process.env, LANGUAGE: 'en_US' },
  args: ['--lang=en-US', '--disable-extensions-except=' + extension, '--load-extension=' + extension],
});
try {
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(await worker.evaluate(extensionPopupUrl));
  await page.locator('#login-form').waitFor();
  const name = type => 'Fixture ' + types[type];
  const bodyValue = (type, key) => types[type] + ' ' + key + ' value';
  const catalog = types.slice(2).map((family, index) => {
    const type = index + 2;
    return { item: { name: name(type), type, notes: 'Notes for ' + family,
      [family]: Object.fromEntries((secretFields[family] ?? []).map(k => [k, bodyValue(type, k)])),
      ...(type === 3 && { fields: [{ type: 2, name: 'Approved', value: 'true' },
        { type: 3, name: 'Linked card', linkedId: 305, value: null }, { type: 1, name: 'Secret field', value: 'hidden custom' }] }),
    }, raw: { id: family, favorite: type === 2 } };
  });
  const login = { username: 'Fixture user', password: 'Archived login password', uris: [{ uri: 'https://example.test' }] };
  for (const [id, flags] of [['archive', { archivedDate: '2026-01-01' }], ['trash', { deletedDate: '2026-02-01' }]]) {
    catalog.push({ item: { name: id + ' login', type: 1, login }, raw: { id, ...flags } });
  }
  catalog.push({ item: { name: 'No password access', type: 3, card: { cardholderName: 'Visible holder', number: 'forbidden card number' },
    fields: [{ type: 1, name: 'Forbidden field', value: 'forbidden field value' }] }, raw: { id: 'hidden', viewPassword: false } });
  await page.evaluate(async catalog => {
    const bw = await import('/platform/bitwarden.js');
    const { mapContent } = await import('/transfer/cipher-codec.js');
    const key = crypto.getRandomValues(new Uint8Array(64)), orgKey = crypto.getRandomValues(new Uint8Array(64));
    const rsa = await crypto.subtle.generateKey({ name: 'RSA-OAEP', modulusLength: 2048,
      publicExponent: Uint8Array.of(1, 0, 1), hash: 'SHA-1' }, true, ['encrypt', 'decrypt']);
    const profile = { privateKey: await bw.encrypt(new Uint8Array(await crypto.subtle.exportKey('pkcs8', rsa.privateKey)), key),
      organizations: [{ id: 'org', key: '4.' + bw.b64(await crypto.subtle.encrypt('RSA-OAEP', rsa.publicKey, orgKey)) }] };
    const org = text => bw.encrypt(text, orgKey);
    const restricted = { id: 'pam', type: 1, organizationId: 'org', revisionDate: '2026-02-01',
      name: await org('forbidden original name'), notes: await org('forbidden notes'),
      login: { username: await org('forbidden username'), password: await org('forbidden password') },
      partialData: { name: await org('Public PAM description') } };
    const ids = catalog.map(row => row.raw.id).concat(restricted.id);
    const records = { 'vault:c:pam': restricted };
    for (const { item, raw } of catalog) {
      records['vault:c:' + raw.id] = { ...await mapContent(item, value => bw.encrypt(value, key), 'encrypt'),
        ...raw, type: item.type, revisionDate: '2026-02-01' };
    }
    records['vault:c:card'].attachments = [
      { id: 'short', fileName: await bw.encrypt('receipt.pdf', key), sizeName: '1 KB' },
      { id: 'long', fileName: await bw.encrypt('statement'.repeat(12) + '.pdf', key), sizeName: '123.4 MB' },
    ];
    const kdf = { kdf: 0, kdfIterations: 5000 }, email = 'catalog@example.test';
    const wrapping = await bw.stretch(await bw.makeMasterKey('fixture password', email, kdf));
    await chrome.storage.local.set({ ...records, 'vault:catalogIds': ids, 'vault:ids': ids,
      'vault:profile': profile, 'vault:generation': 'catalog-fixture', 'vault:transfer': { policies: [] },
      'vault:index8': await bw.encrypt('[]', key), accounts: [{ id: 'vault', server: 'https://vault.example.test',
        email, kdf, protectedKey: await bw.encrypt(key, wrapping), tokens: { access: 'fixture' },
        label: 'Fixture vault', lastSync: Date.now(), syncSchema: 1 }] });
    await chrome.storage.session.set({ 'vault:key': bw.b64(key), 'vault:summary8': '[]' });
  }, catalog);
  await page.reload();
  await page.locator('#search').waitFor();
  const deadline = Date.now() + 5000;
  let alarm;
  while (!alarm && Date.now() < deadline) {
    alarm = await worker.evaluate(() => chrome.alarms.get('bwlite:vault-sync'));
    if (!alarm) await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.equal(alarm?.periodInMinutes, 5);
  await page.locator('.vault-all').click();
  const card = title => page.locator('.login-card').filter({ has: page.getByRole('heading', { name: title }) });
  const open = async title => {
    await card(title).getByRole('button', { name: 'View', exact: true }).click();
    await page.locator('h1').filter({ hasText: title }).waitFor();
  };
  const back = () => page.getByRole('button', { name: 'Back', exact: true }).click();
  const detail = page.locator('section.review-fields');
  const containsValue = value => page.evaluate(value => document.body.innerText.includes(value) ||
    Array.from(document.querySelectorAll('input, textarea')).some(input => input.value.includes(value)), value);
  await page.evaluate(() => { Object.defineProperty(navigator.clipboard, 'writeText', { value: async text => { window.copiedValue = text; } }); });
  for (let type = 2; type <= 8; type++) {
    await open(name(type));
    await detail.getByText(en[typeLabel(type)].message, { exact: true }).waitFor();
    await detail.getByText('Notes for ' + types[type], { exact: true }).waitFor();
    for (const key of secretFields[types[type]] ?? []) {
      const title = en[label(key)].message, value = bodyValue(type, key);
      if (concealedFields.has(key) && !(type === 4 && key === 'licenseNumber')) {
        const input = detail.getByLabel(title, { exact: true });
        assert.equal(await input.getAttribute('type'), 'password', types[type] + '.' + key);
        assert.equal(await input.inputValue(), value);
      } else await detail.getByText(value, { exact: true }).waitFor();
    }
    if (type === 3) {
      const approved = detail.getByRole('checkbox', { name: 'Approved' });
      assert.ok(await approved.isChecked());
      assert.ok(await approved.evaluate(box => {
        const label = box.closest('label').getBoundingClientRect(), check = box.getBoundingClientRect();
        return Math.abs(label.y + label.height / 2 - check.y - check.height / 2) < 1;
      }), 'the custom field label sits beside its checkbox');
      await detail.locator('summary').filter({ hasText: en.vaultAttachments.message }).click();
      const files = await detail.locator('.review-attachments').evaluate(list => {
        const right = list.getBoundingClientRect().right;
        return [...list.querySelectorAll('dt')].map(name => {
          const a = name.getBoundingClientRect(), b = name.nextElementSibling.getBoundingClientRect();
          return { height: a.height, aligned: a.right < b.left && b.right === right &&
            Math.abs(a.y + a.height / 2 - b.y - b.height / 2) < 1 };
        });
      });
      assert.equal(files.length, 2);
      assert.ok(files[1].height > files[0].height && files.every(file => file.aligned),
        'long file names wrap with sizes centered in a separate right-aligned column');
      await detail.getByText('Linked card', { exact: true }).waitFor();
      assert.equal(await detail.getByText('Number', { exact: true }).count(), 2);
      const number = detail.getByLabel('Number', { exact: true });
      await number.locator('..').getByRole('button', { name: 'Show', exact: true }).click();
      await page.waitForFunction(() => document.querySelector('input[aria-label=Number]').type === 'text');
      await detail.getByRole('button', { name: 'Copy Number', exact: true }).click();
      await page.waitForFunction(expected => window.copiedValue === expected, bodyValue(type, 'number'));
    }
    await back();
  }
  await page.locator('.vault-back').click();
  for (const choice of ['archive', 'trash']) {
    await page.locator('.vault-category[data-category="' + choice + '"]').click();
    await open(choice + ' login');
    await detail.getByText('Fixture user', { exact: true }).waitFor();
    assert.equal(await detail.getByLabel('Password', { exact: true }).getAttribute('type'), 'password');
    assert.equal(await page.getByRole('button', { name: 'Edit', exact: true }).count(), 0);
    await back();
    await page.getByRole('region', { name: choice === 'archive' ? 'Archive' : 'Trash' }).waitFor();
    await card(choice + ' login').waitFor();
    await page.locator('.vault-back').click();
  }
  await page.locator('.vault-all').click();
  await open('No password access');
  await detail.getByText('Visible holder').waitFor();
  assert.equal(await containsValue('forbidden'), false);
  assert.equal(await detail.getByRole('button', { name: 'Show' }).count(), 0);
  await back();
  await open('Public PAM description');
  assert.equal(await containsValue('forbidden'), false);
  assert.equal(await page.getByRole('button', { name: 'Edit', exact: true }).count(), 0);
  await page.evaluate(async () => {
    const slot = 'vault:profile', { [slot]: profile } = await chrome.storage.local.get(slot);
    await chrome.storage.local.set({ [slot]: { ...profile, organizations: [] } });
  });
  await page.locator('#search').waitFor();
  await card(name(3)).waitFor();
  assert.equal(await card('Public PAM description').count(), 0);
  await open(name(3));
  await page.evaluate(async () => {
    await chrome.storage.local.set({ 'vault:transfer': { policies: [{ type: 15, organizationId: 'org', data: [3] }] } });
  });
  await page.locator('#search').waitFor();
  await card(name(4)).waitFor();
  assert.equal(await card(name(3)).count(), 0);
  assert.equal(await containsValue(bodyValue(3, 'number')), false);
  await open(name(4));
  await page.evaluate(() => chrome.storage.session.remove('vault:key'));
  await page.locator('#unlock-form').waitFor();
  assert.equal(await containsValue(bodyValue(4, 'ssn')), false);
  console.log('Chromium catalog covers seven item types, linked and concealed fields, archive, trash, PAM, policy changes and lock');
} finally { await context.close(); }
