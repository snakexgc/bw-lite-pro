// Exercises Send through the unlocked popup and a real native toolbar file handoff.
import assert from 'node:assert/strict';

const button = (root, name) => root.getByRole('button', { name, exact: true });
const heading = (root, name) => root.getByRole('heading', { name, exact: true });

export async function sendBrowserChecks(popup, { secondEmail, masterPassword }) {
  const textName = 'Browser text fixture', fileName = 'Browser file fixture.txt';
  const sendRequests = [];
  const recordSendRequest = request => {
    const path = new URL(request.url()).pathname;
    if (/\/api\/(?:sync|sends(?:\/|$))/.test(path)) sendRequests.push([request.method(), path]);
  };
  popup.on('request', recordSendRequest);
  await popup.evaluate(() => {
    navigator.clipboard.writeText = async value => { window.fixtureClipboard = value; };
  });
  await button(popup.locator('.main-nav'), 'Send').click();
  await button(popup, 'New text').click();
  await popup.getByLabel('Name', { exact: true }).fill(textName);
  await popup.getByLabel('Text', { exact: true }).fill('A private fixture message');
  await button(popup, 'Create Send').click();
  await heading(popup, 'Send created').waitFor();
  const createdRequests = sendRequests.slice();
  assert.deepEqual(createdRequests.map(([method, path]) => [method, path.replace(/\/sends\/[^/]+$/, '/sends/:id')]),
    [['POST', '/api/sends'], ['GET', '/api/sends/:id']]);
  await button(popup, 'Copy link').click();
  await popup.waitForFunction(() => typeof window.fixtureClipboard === 'string');
  const textLink = await popup.evaluate(() => window.fixtureClipboard);
  assert.match(new URL(textLink).hash, /^#\/send\/[\w-]+\/[\w-]{22}$/);
  await button(popup, 'Back').click();
  const textCard = popup.locator('.send-card').filter({ has: heading(popup, textName) });
  await textCard.waitFor();
  assert.deepEqual(await textCard.locator('button').evaluateAll(buttons => buttons.map(b =>
    [b.textContent, b.classList.contains('quiet')])), [['Copy link', true], ['View Send', true], ['Delete', true]]);
  await button(textCard, 'Delete').click();
  await button(textCard, 'Cancel').click();
  await button(textCard, 'View Send').click();
  assert.equal(await popup.locator('[name=text]').isDisabled(), true);
  assert.deepEqual(sendRequests, createdRequests, 'returning to the list and viewing a Send both reuse synced state');
  await button(popup, 'Create with a new link').click();
  const newName = textName + ' copy';
  await popup.locator('[name=name]').fill(newName);
  await popup.locator('[name=text]').fill('An updated fixture message');
  await button(popup, 'Create Send').click();
  await heading(popup, 'Send created').waitFor();
  const copyRequests = sendRequests.slice(createdRequests.length);
  assert.deepEqual(copyRequests.map(([method, path]) => [method, path.replace(/\/sends\/[^/]+$/, '/sends/:id')]),
    [['POST', '/api/sends'], ['GET', '/api/sends/:id']]);
  assert.notEqual(copyRequests[1][1], createdRequests[1][1], 'copying reloads only the newly created Send');
  popup.off('request', recordSendRequest);
  await button(popup, 'Copy link').click();
  await popup.waitForFunction(original => window.fixtureClipboard !== original, textLink);
  await button(popup, 'Back').click();
  const copy = popup.locator('.send-card').filter({ has: heading(popup, newName) });
  await button(copy, 'Delete').click();
  await button(copy, 'Delete').click();
  await copy.waitFor({ state: 'detached' });
  await button(textCard, 'Copy link').click();
  await popup.waitForFunction(original => window.fixtureClipboard === original, textLink);

  // The owner still has the authenticated deletion route if the stored seed is unreadable.
  await popup.route('**/api/sync', async route => {
    const response = await route.fetch();
    const data = await response.json();
    data.sends.push({ id: 'damaged-fixture', type: 0, key: 'invalid' });
    await route.fulfill({ response, json: data });
  });
  await button(popup, 'Refresh').click();
  const damaged = popup.locator('.send-card').filter({ hasText: 'damaged-fixture' });
  await damaged.waitFor();
  assert.equal(await button(damaged, 'Delete').count(), 1);
  assert.equal(await button(damaged, 'Copy link').count(), 0);
  await button(damaged, 'Delete').click();
  await damaged.getByText('Permanently delete “damaged-fixture”?').waitFor();
  await button(damaged, 'Cancel').click();
  await popup.unroute('**/api/sync');

  await button(popup.locator('.main-nav'), 'Settings').click();
  await button(popup, 'Vault options').click();
  await button(popup, 'Manage vaults').click();
  await button(popup, 'Add vault').click();
  await popup.getByLabel('Email', { exact: true }).fill(secondEmail);
  await popup.getByLabel('Label', { exact: true }).fill('Second Send vault');
  await popup.getByLabel('Master password', { exact: true }).fill(masterPassword);
  await button(popup, 'Log in').click();
  await popup.locator('#search').waitFor();
  await button(popup.locator('.main-nav'), 'Send').click();
  const account = popup.getByRole('combobox', { name: 'Vault', exact: true });
  const firstId = await account.inputValue();
  await account.selectOption({ label: 'Second Send vault' });
  await popup.locator('.send-empty').waitFor();
  assert.equal(await textCard.count(), 0);
  const secondId = await account.inputValue();

  // A file chooser or a click outside the toolbar must not close the upload form.
  await popup.evaluate(() => chrome.action.openPopup());
  const toolbar = () => chrome.extension.getViews({ type: 'popup' })[0];
  await popup.waitForFunction(() => chrome.extension.getViews({ type: 'popup' })[0]?.document.querySelector('.nav-send'));
  const action = await popup.evaluateHandle(toolbar);
  await action.evaluate(w => w.document.querySelector('.nav-send').click());
  await popup.waitForFunction(w => w.document.querySelector('.send-view select'), action);
  await action.evaluate((w, id) => {
    const select = w.document.querySelector('.send-view select');
    select.value = id;
    select.dispatchEvent(new w.Event('change', { bubbles: true }));
  }, secondId);
  await popup.waitForFunction((w) => w.document.querySelector('.send-empty'), action);
  const opening = popup.context().waitForEvent('page');
  await action.evaluate(w => [...w.document.querySelectorAll('button')].find(b => b.textContent === 'New file').click());
  const filePopup = await opening;
  try {
    await heading(filePopup, 'New file Send').waitFor();
    await filePopup.getByText('Second Send vault', { exact: true }).waitFor();
    await filePopup.locator('input[type=file]').setInputFiles({ name: fileName, mimeType: 'text/plain', buffer: Buffer.from('file bytes') });
    assert.equal(await filePopup.locator('[name=name]').inputValue(), fileName);
    await button(filePopup, 'Create Send').click();
    await heading(filePopup, 'Send created').waitFor();
  } finally {
    await filePopup.close();
    await action.dispose();
  }
  await button(popup.locator('.main-nav'), 'Vault').click();
  await button(popup.locator('.main-nav'), 'Send').click();
  for (const [name, id] of [[fileName, secondId], [textName, firstId]]) {
    await account.selectOption(id);
    const card = popup.locator('.send-card').filter({ has: heading(popup, name) });
    await button(card, 'View Send').click();
    if (name === fileName) assert.equal(await popup.locator('.send-filename').textContent(), fileName);
    else {
      assert.equal(await popup.locator('[name=text]').inputValue(), 'A private fixture message');
      await button(popup, 'Back').click();
    }
    const actions = name === fileName ? popup.locator('.send-form') : card;
    await button(actions, 'Delete').click();
    await button(actions, 'Cancel').waitFor();
    await button(actions, 'Delete').click();
    await button(popup, 'New text').waitFor();
    await popup.locator('.send-status').filter({ hasText: 'deleted' }).waitFor();
    assert.equal(await card.count(), 0);
  }
  console.log('Chromium Send navigation, independent links, unreadable revocation controls, file upload and deletion ok');
}
