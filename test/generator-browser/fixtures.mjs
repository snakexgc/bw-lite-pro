import assert from 'node:assert/strict';

export const master = 'generator test master password';
export const legacy = 'previously-copied-demo-passphrase';
export const migrated = 'previously-migrated-demo-passphrase';
export const confirmed = 'confirmed-demo-passphrase';
export const unknown = 'Copy status unknown';
export const button = (page, name) => page.getByRole('button', { name, exact: true });
export const nav = page => page.getByRole('navigation', { name: 'Main navigation', exact: true });
export const output = page => page.getByLabel('Generated value', { exact: true });

export async function seedVault(popup) {
  await popup.evaluate(async ({ master, legacy, migrated, confirmed }) => {
    const bw = await import('/platform/bitwarden.js');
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

export async function openGenerator(page) {
  await button(nav(page), 'Generator').click();
  await output(page).waitFor();
  assert.equal(await button(nav(page), 'Generator').getAttribute('aria-current'), 'page');
}

export const historyRows = page => page.locator('.generator-history-list li');
