import assert from 'node:assert/strict';

export async function checkVaultCategories(context, popupUrl) {
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(popupUrl);
  await page.evaluate(async () => {
    const bw = await import('/platform/bitwarden.js');
    const key = crypto.getRandomValues(new Uint8Array(64));
    const encrypt = value => bw.encrypt(value, key);
    const accounts = ['first', 'second'].map(id => ({ id, label: id, email: id + '@example.test',
      server: 'https://vault.example.test', lastSync: Date.now(), syncSchema: 1 }));
    const item = (a, id, folderId, collectionIds = []) => ({ id, a, name: id, username: a + '-' + id,
      folderId, collectionIds, uris: [], favorite: id === 'child' });
    const folders = [{ id: 'same', name: 'Work' }];
    const catalog = ['note', 'archived', 'deleted'];
    const records = {};
    for (const id of catalog) records['first:c:' + id] = {
      id, type: 2, name: await encrypt(id), secureNote: { type: 0 }, folderId: 'same', collectionIds: ['team'],
      archivedDate: id !== 'note' ? '2026-01-01' : null, deletedDate: id === 'deleted' ? '2026-01-02' : null,
    };
    await chrome.storage.local.set({ accounts, ...records, 'first:transfer': { policies: [] }, 'first:catalogIds': catalog,
      'first:loginOptions': await encrypt(JSON.stringify({
        folders: [{ id: 'nested', name: 'Work/Sub/Team' }, ...folders, { id: 'empty', name: 'Empty' }],
        organizations: [{ id: 'org', name: 'Organization' }],
        collections: [{ id: 'team', name: 'Team', organizationId: 'org', readOnly: true },
          { id: 'sub', name: 'Team/Support', organizationId: 'org' }],
      })),
      'second:loginOptions': await encrypt(JSON.stringify({ folders, organizations: [], collections: [] })),
    });
    await chrome.storage.session.set({
      'first:key': bw.b64(key), 'second:key': bw.b64(key),
      'first:summary8': JSON.stringify([item('first', 'child', 'nested', ['sub', 'team']), item('first', 'loose', null)]),
      'second:summary8': JSON.stringify([item('second', 'child', 'same', ['team'])]),
    });
  });
  await page.reload();
  const category = key => page.locator('.vault-category[data-category="' + key + '"]');
  const count = key => category(key).locator('.category-count').innerText();
  const back = () => page.locator('.vault-back').click();
  const heading = id => page.locator('#vault-toggle-' + id);
  const search = page.locator('#search');
  await heading('hidden').waitFor();
  assert.deepEqual(await page.locator('.vault-toggle').evaluateAll(nodes => nodes.map(n => n.id.slice(13))),
    ['favorites', 'types', 'folders', 'collections', 'hidden']);
  assert.deepEqual(await page.locator('.vault-toggle .section-count').allTextContents(), ['2', '8', '4', '1', '2']);
  const typeKeys = () => page.locator('[data-category^="type-"]').evaluateAll(nodes => nodes.map(n => n.dataset.category));
  assert.deepEqual(await typeKeys(), ['type-1', 'type-3', 'type-4', 'type-2', 'type-5']);
  assert.deepEqual(await page.locator('.category-count').allTextContents(),
    ['3', '0', '0', '1', '0', '0', '1', '1', '1', '2', '1', '1']);
  await heading('types').click();
  assert.equal(await heading('types').getAttribute('aria-expanded'), 'false');
  assert.equal(await count('unfiled'), '1', 'a shared folder puts No folder in My folders even below 100');
  await page.reload();
  await heading('types').waitFor();
  assert.deepEqual(await typeKeys(), [], 'collapsing a section survives reopening the vault');
  await heading('types').press('Enter');
  await category('type-3').click();
  assert.equal(await page.locator('.section-empty').innerText(), 'No items');
  await back();
  await category('folder:first:same').click();
  assert.equal(await count('folder:first:nested'), '1');
  assert.equal(await category('folder:first:nested').locator('.category-text span').innerText(), 'Sub/Team');
  assert.deepEqual(await page.locator('.login-name').allTextContents(), ['note']);
  await category('folder:first:nested').click();
  await search.fill('child');
  assert.deepEqual(await page.locator('.login-username').allTextContents(), ['first-child']);
  await back();
  await category('folder:first:nested').waitFor();
  await back();
  await category('folder:second:same').click();
  assert.deepEqual(await page.locator('.login-username').allTextContents(), ['second-child']);
  await back();
  await category('collection:first:team').click();
  assert.equal(await count('collection:first:sub'), '1');
  assert.deepEqual(await page.locator('.login-name').allTextContents(), ['child', 'note']);
  await back();
  for (const [key, name] of [['archive', 'archived'], ['trash', 'deleted'], ['unfiled', 'loose']]) {
    await category(key).click();
    assert.deepEqual(await page.locator('.login-name').allTextContents(), [name]);
    await back();
  }
  await page.evaluate(async () => {
    const { accounts: [account] } = await chrome.storage.local.get('accounts');
    const list = Array.from({ length: 100 }, (_, i) =>
      ({ a: account.id, id: String(i), name: 'Item ' + i, username: '', uris: [], folderId: null, collectionIds: [] }));
    await chrome.storage.local.set({ accounts: [{ ...account, sendPolicy: { premium: false } }],
      'first:catalogIds': [], 'first:loginOptions': null,
      'first:serverConfig': { server: account.server, expires: Date.now() + 100000, features: { 'pm-32009-new-item-types': true } } });
    await chrome.storage.session.set({ 'first:summary8': JSON.stringify(list) });
  });
  await page.reload();
  assert.equal(await count('unfiled'), '100');
  assert.equal(await category('archive').isDisabled(), true);
  assert.deepEqual(await typeKeys(), ['type-1', 'type-3', 'type-6', 'type-4', 'type-7', 'type-8', 'type-2', 'type-5']);
  await page.evaluate(async () => {
    const slot = 'first:summary8';
    const items = JSON.parse((await chrome.storage.session.get(slot))[slot]);
    await chrome.storage.session.set({ [slot]: JSON.stringify(items.slice(1)) });
  });
  await page.reload();
  assert.equal(await heading('unfiled').locator('.section-count').innerText(), '99');
  assert.equal(await heading('folders').count(), 0);
  await page.close();
}
