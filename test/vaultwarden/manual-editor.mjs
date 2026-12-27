import assert from 'node:assert/strict';

async function checkCloseDuringManualSave(context, popup, server, readVault, entry) {
  const editor = await context.newPage();
  await editor.goto(popup.url());
  await editor.locator('#search').fill(entry.name);
  await editor.getByTitle('Edit', { exact: true }).click();
  const updatedUser = 'edited-before-closing';
  await editor.getByLabel('Username', { exact: true }).fill(updatedUser);
  const handled = Promise.withResolvers();
  await context.route(server + '/api/ciphers/' + entry.id, async route => {
    try {
      const response = await route.fetch();
      assert.equal(response.ok(), true);
      await editor.close();
      await route.fulfill({ response });
      handled.resolve();
    } catch (error) { handled.reject(error); }
  }, { times: 1 });
  await Promise.all([editor.waitForEvent('close', { timeout: 10000 }),
    editor.getByRole('button', { name: 'Save', exact: true }).click(), handled.promise]);
  assert.equal((await readVault()).find(item => item.id === entry.id).username, updatedUser);
  await popup.reload();
  await popup.locator('#search').fill(entry.name);
  await popup.getByText(updatedUser, { exact: true }).waitFor({ timeout: 5000 });
}

// Exercise the manual edit button against the disposable server independently
// of the captured-login review and the lower-level saveCipher checks.
async function checkManualEditor(context, popup, server, readVault, requireReprompt) {
  const initial = (await readVault()).find(item => item.name === 'Keyed');
  assert.ok(initial);
  const openEditor = async name => {
    await popup.locator('#search').fill(name);
    await popup.locator('.login-card').filter({ has: popup.getByText(name, { exact: true }) })
      .getByTitle('Edit', { exact: true }).click();
  };
  const save = async (shortcut = false) => {
    if (shortcut) await popup.keyboard.press('ControlOrMeta+s');
    else await popup.getByRole('button', { name: 'Save', exact: true }).click();
    await popup.waitForFunction(() => document.querySelector('#search') || document.querySelector('#edit-login-error')?.textContent,
      undefined, { timeout: 5000 });
    assert.deepEqual(await popup.locator('#edit-login-error').allTextContents(), []);
    await popup.locator('#search').waitFor();
  };
  await openEditor(initial.name);
  await popup.getByLabel('Username', { exact: true }).fill('edited-keyed-user');
  await save();
  await openEditor(initial.name);
  assert.equal(await popup.getByLabel('Username', { exact: true }).inputValue(), 'edited-keyed-user',
    'clicking Save and reopening immediately reads the updated local cipher');
  await popup.getByRole('button', { name: 'Cancel', exact: true }).click();
  const updated = (await readVault()).find(item => item.id === initial.id);
  assert.equal(updated.username, 'edited-keyed-user', 'manual save reaches the existing cipher on the server');
  await popup.reload();
  await openEditor(initial.name);
  assert.equal(await popup.getByLabel('Username', { exact: true }).inputValue(), updated.username);
  const path = server + '/api/ciphers/' + initial.id;
  const staleReply = route => route.request().method() === 'PUT'
    ? route.fulfill({ json: { ...updated.raw, revisionDate: new Date().toISOString() } }) : route.fallback();
  await context.route(path, staleReply);
  try {
    await popup.getByLabel('Username', { exact: true }).fill('unconfirmed-edit');
    await popup.getByRole('button', { name: 'Save', exact: true }).click();
    await popup.waitForFunction(() => document.querySelector('#search') || document.querySelector('#edit-login-error')?.textContent);
    assert.equal(await popup.locator('#search').count(), 0, 'an apparently successful response with the old cipher must not dismiss the editor');
    assert.match(await popup.locator('#edit-login-error').innerText(), /did not confirm the saved login/);
    assert.equal(await popup.getByLabel('Username', { exact: true }).inputValue(), 'unconfirmed-edit');
    assert.ok(await popup.getByRole('button', { name: 'Save', exact: true }).isDisabled());
    assert.equal((await readVault()).find(i => i.id === initial.id).username, updated.username);
  } finally { await context.unroute(path, staleReply); }
  await popup.getByRole('button', { name: 'Cancel', exact: true }).click();

  await openEditor(initial.name);
  const emptyReply = async route => {
    if (route.request().method() !== 'PUT') return route.fallback();
    assert.ok((await route.fetch()).ok(), 'the local vault accepted the update');
    await route.fulfill({ status: 204 });
  };
  await context.route(path, emptyReply);
  try {
    await popup.getByLabel('Username', { exact: true }).fill('edited-with-empty-response');
    await popup.keyboard.press('ControlOrMeta+s');
    await popup.locator('#edit-login-error').filter({ hasText: 'did not confirm the saved login' }).waitFor();
    await popup.getByRole('button', { name: 'Cancel', exact: true }).click();
  } finally { await context.unroute(path, emptyReply); }
  await popup.locator('.nav-settings').click();
  await popup.getByRole('button', { name: 'Vault options', exact: true }).click();
  const manualSync = popup.getByRole('button', { name: 'Sync now', exact: true });
  await manualSync.click();
  await manualSync.and(popup.locator(':enabled')).waitFor();
  assert.equal(await popup.getByRole('alert').filter({ visible: true }).count(), 0);
  await popup.locator('.nav-vault').click();
  await openEditor(initial.name);
  assert.equal(await popup.getByLabel('Username', { exact: true }).inputValue(), 'edited-with-empty-response');
  await popup.getByRole('button', { name: 'Cancel', exact: true }).click();
  const latest = (await readVault()).find(i => i.id === initial.id);
  // Vaultwarden ignores differences under two whole seconds when checking
  // lastKnownRevisionDate. Let the last edit age while exercising the fields.
  const nextRevisionAt = performance.now() + 2100;
  assert.equal(latest.username, 'edited-with-empty-response');
  const legacy = (await readVault()).find(item => item.name === 'Example');
  assert.deepEqual(legacy.m, [null, 3]);
  assert.equal(legacy.raw.login.autofillOnPageLoad, false);
  await openEditor(legacy.name);
  const name = 'Manually edited login', password = 'manually-updated-password';
  const website = 'https://login.example.test/manual';
  const additional = 'https://editor-qa.invalid/another';
  await popup.locator('#save-name').fill(name);
  await popup.getByLabel('Username', { exact: true }).fill('edited-legacy-user');
  await popup.locator('#save-password').fill(password);
  const websites = popup.locator('.editor-section').filter({ has: popup.getByRole('heading', { name: 'Websites', exact: true }) });
  assert.equal(await websites.getByRole('combobox').count(), 0);
  await popup.locator('#save-url-2').fill(website);
  const websiteRow = popup.locator('.review-row').filter({ has: popup.locator('#save-url-2') });
  await websiteRow.getByRole('button', { name: 'Move up', exact: true }).click();
  await popup.getByRole('button', { name: 'Add website', exact: true }).click();
  await popup.locator('#save-url-3').fill(additional);
  const credentials = popup.locator('.editor-section').filter({ has: popup.getByRole('heading', { name: 'Login credentials', exact: true }) });
  assert.ok(await credentials.locator('#save-totp').isVisible());
  assert.equal(await popup.locator('#save-totp').inputValue(), legacy.totp);
  assert.ok(await popup.getByLabel('Passkey created', { exact: true }).inputValue());
  await popup.locator('#save-notes').fill('Saved from the vault editor');
  await popup.locator('#save-favorite').check();
  const folderId = await popup.locator('#save-folder').selectOption({ label: 'Review folder' });
  assert.equal(await popup.getByLabel('Field name', { exact: true }).inputValue(), 'pin');
  await popup.getByLabel('Value', { exact: true }).fill('5678');
  await popup.getByRole('button', { name: 'Add custom field' }).click();
  await popup.getByLabel('Field name', { exact: true }).last().fill('alias');
  await popup.getByLabel('Field type', { exact: true }).last().selectOption('3');
  await popup.getByLabel('Linked to', { exact: true }).selectOption('101');
  await save();
  await openEditor(name);
  assert.equal(await popup.locator('#save-password').inputValue(), password);
  await popup.getByRole('button', { name: 'Cancel', exact: true }).click();
  const retained = (await readVault()).find(item => item.id === legacy.id);
  assert.deepEqual([retained.name, retained.username, retained.password, retained.notes, retained.raw.favorite],
    [name, 'edited-legacy-user', password, 'Saved from the vault editor', true]);
  assert.equal(retained.raw.folderId, folderId[0]);
  assert.equal(retained.raw.login.autofillOnPageLoad, false, 'editing preserves the stored preference for other clients');
  assert.deepEqual(retained.uris, [website, legacy.uris[0], additional]);
  assert.deepEqual(retained.m, [3, null, null], 'the existing rule moves with its address and a new address uses the default');
  assert.deepEqual(retained.fields, [{ type: 0, name: 'pin', value: '5678' }]);
  assert.equal(retained.raw.fields[1].linkedId, 101);
  assert.equal(legacy.passkeys.length, 1);
  assert.deepEqual(retained.passkeys, legacy.passkeys, 'fresh encryption preserves all passkey fields');
  assert.equal(Date.parse(retained.raw.login.fido2Credentials[0].creationDate),
    Date.parse(legacy.raw.login.fido2Credentials[0].creationDate));
  assert.equal(retained.totp, legacy.totp, 'unrelated changes preserve an existing Steam Guard key');
  await popup.locator('#sync').click();
  await popup.getByRole('button', { name: 'sync', exact: true }).waitFor();
  await popup.reload();
  await openEditor(name);
  assert.equal(await popup.locator('#save-password').inputValue(), password);
  assert.equal(await popup.locator('#save-url').inputValue(), website);
  assert.equal(await popup.locator('#save-url-3').inputValue(), additional);
  assert.equal(await popup.locator('#save-folder').inputValue(), folderId[0]);
  assert.equal(await popup.getByLabel('Linked to', { exact: true }).inputValue(), '101');
  await popup.locator('#save-totp').fill('!');
  await popup.getByRole('button', { name: 'Save', exact: true }).click();
  await popup.locator('#edit-login-error').filter({ hasText: 'Bad TOTP secret' }).waitFor();
  assert.equal((await readVault()).find(item => item.id === legacy.id).totp, legacy.totp);
  await popup.getByRole('button', { name: 'Cancel', exact: true }).click();

  // A second client advances the server revision while this form stays open.
  await openEditor(initial.name);
  await new Promise(resolve => setTimeout(resolve, Math.max(0, nextRevisionAt - performance.now())));
  await requireReprompt(latest);
  await popup.getByLabel('Username', { exact: true }).fill('stale-overwrite');
  await popup.getByRole('button', { name: 'Save', exact: true }).click();
  await popup.locator('#edit-login-error').filter({ hasText: 'Login changed elsewhere' }).waitFor({ timeout: 5000 });
  const newer = (await readVault()).find(item => item.id === initial.id);
  assert.equal(newer.username, latest.username);
  assert.equal(newer.reprompt, true);
  console.log('Chromium login edits handle empty/stale write responses and preserve concurrent server changes');
  return retained;
}

export { checkCloseDuringManualSave, checkManualEditor };
