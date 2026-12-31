import assert from 'node:assert/strict';
import { loginFormHtml, items, login, longUrl, otherUrl, seedLogins } from './fixtures.mjs';

export async function checkVaultCards(context, popupUrl) {
  const popup = await context.newPage();
  await popup.goto(popupUrl);
  await popup.getByRole('button', { name: 'Log in', exact: true }).waitFor();
  await popup.evaluate(async () => {
    const bw = await import('/platform/bitwarden.js');
    const key = crypto.getRandomValues(new Uint8Array(64));
    await chrome.storage.local.set({
      accounts: ['personal', 'team'].map(id => ({ id, label: id === 'team' ? 'Engineering team vault' : 'Personal',
        email: `${id}@example.test`, server: 'https://vault.example.test', lastSync: Date.now() })),
      autoFill: false,
    });
    for (const id of ['personal', 'team']) {
      await chrome.storage.session.set({ [`${id}:key`]: bw.b64(key) });
    }
  });
  await popup.evaluate(seedLogins, { entries: items, legacy: true });
  await popup.reload();
  await popup.locator('#search').waitFor();
  assert.ok(await popup.evaluate(async () => {
    const bw = await import('/platform/bitwarden.js');
    const cache = await chrome.storage.session.get(null);
    return ['personal', 'team'].every(id => !(id + ':list' in cache)
      && bw.isVaultList(JSON.parse(cache[id + ':summary8'])) && !cache[id + ':summary8'].includes('fixture-password'));
  }), 'upgrading offline replaces legacy plaintext lists with summaries for both accounts');
  const workspace = popup.locator('.login-card').filter({ has: popup.getByText(items[0].username, { exact: true }) });
  await workspace.waitFor();
  assert.equal(await workspace.count(), 1, 'logins for the same workspace share a card');
  assert.ok(await workspace.getByText('Example Workspace', { exact: true }).isVisible(), 'the saved name identifies the accounts sharing these sites');
  assert.ok(await workspace.getByText('Personal', { exact: true }).isVisible());
  for (const username of ['alex@example.test', 'alex.admin@example.test']) {
    assert.ok(await workspace.getByText(username, { exact: true }).isVisible());
  }
  assert.deepEqual(await workspace.getByRole('link').evaluateAll(a => a.map(link => link.href)), [longUrl, otherUrl]);
  assert.equal(await workspace.getByText('contractor', { exact: true }).count(), 0);
  const contractor = popup.locator('.login-card').filter({ hasText: 'contractor' });
  assert.equal(await contractor.getByRole('link').getAttribute('href'), 'https://contractors.example.test/');
  const documentation = popup.locator('.login-card').filter({ hasText: 'reader' });
  assert.equal(await documentation.getByRole('link').getAttribute('href'), 'https://docs.example.test/guide');
  const fullName = documentation.getByText('1Panel - docs.example.test/guide', { exact: true });
  assert.ok(await fullName.isVisible(), 'the saved name is displayed in full, including a URL suffix');
  const rows = [fullName, documentation.getByText('docs.example.test/guide', { exact: true }), documentation.getByText('reader', { exact: true })];
  const [nameBox, siteBox, userBox] = await Promise.all(rows.map(row => row.boundingBox()));
  assert.ok(nameBox.y + nameBox.height <= siteBox.y && siteBox.y + siteBox.height <= userBox.y, 'the name, site, and username have separate rows in that order');
  const pageCount = context.pages().length;
  await fullName.click();
  assert.equal(popup.url(), popupUrl);
  assert.equal(context.pages().length, pageCount, 'clicking the saved name does not open a tab');
  const sameName = popup.locator('.login-card').filter({ hasText: 'operator' });
  const repeatedText = sameName.getByText('status.example.test', { exact: true });
  assert.equal(await repeatedText.count(), 2, 'even a name identical to its site is displayed above it');
  assert.equal(await sameName.getByRole('link').count(), 1);
  const repeated = await repeatedText.first().boundingBox();
  const action = await sameName.getByRole('link').boundingBox();
  assert.ok(repeated.y + repeated.height <= action.y, 'the link icon is below the name, on the site row');
  const namedHeight = (await sameName.boundingBox()).height;
  for (const [username, uri] of [['guest', 'guest.example.test'], ['auditor', 'audit.example.test']]) {
    const card = popup.locator('.login-card').filter({ has: popup.getByText(username, { exact: true }) });
    const bounds = await card.boundingBox();
    const firstSite = await card.getByText(uri, { exact: true }).boundingBox();
    assert.ok(namedHeight - bounds.height >= repeated.height, 'a missing or whitespace-only name consumes no row');
    assert.ok(firstSite.y - bounds.y < repeated.height, 'the website starts at the top of the card');
  }
  const native = popup.locator('.login-card').filter({ hasText: 'app-user' });
  for (const uri of items[3].uris) assert.ok(await native.getByText(uri, { exact: true }).isVisible());
  assert.equal(await native.getByRole('link').count(), 0, 'custom schemes, regular-expression match rules and relative paths are display-only');
  const team = popup.locator('.login-card').filter({ hasText: 'teammate' });
  assert.ok(await team.getByText('Engineering team vault', { exact: true }).isVisible());
  const offline = popup.locator('.login-card').filter({ hasText: 'Offline account' });
  assert.equal(await offline.getByRole('link').count(), 0);
  assert.ok(await offline.isVisible(), 'an entry with no website falls back to its saved name');
  const usernameOnly = popup.locator('.login-card').filter({ hasText: 'only-user' });
  const onlyUser = await usernameOnly.getByText('only-user', { exact: true }).boundingBox();
  assert.ok(onlyUser.y - (await usernameOnly.boundingBox()).y < onlyUser.height,
    'an entry without a name or website starts with its username');

  for (const theme of ['dark', 'light']) {
    if (theme === 'light') {
      const tabs = popup.getByRole('navigation', { name: 'Main navigation' });
      await tabs.getByRole('button', { name: 'Settings', exact: true }).click();
      await popup.locator('#appearance-settings').click();
      await popup.getByLabel('Theme', { exact: true }).selectOption('light');
      await tabs.getByRole('button', { name: 'Vault', exact: true }).click();
    }
    assert.equal(await popup.locator('html').evaluate(el => getComputedStyle(el).colorScheme), theme);
    assert.equal(await popup.evaluate(() => document.documentElement.scrollWidth), 380);
    const borders = await workspace.evaluate(card => {
      const outline = getComputedStyle(card);
      const accounts = [...card.querySelectorAll('.login-account')].map(row => getComputedStyle(row));
      return {
        outer: outline.borderWidth,
        rounded: parseFloat(outline.borderTopLeftRadius) > 0,
        rows: accounts.map(row => row.borderWidth),
        dividerMatchesOutline: accounts[1].borderTopColor === outline.borderTopColor,
      };
    });
    assert.deepEqual(borders, { outer: '1px', rounded: true, rows: ['0px', '1px 0px 0px'], dividerMatchesOutline: true },
      'a group has one rounded outline and a single divider between unboxed accounts');
    const uri = workspace.getByText(longUrl, { exact: true });
    assert.ok(await uri.evaluate(el => el.scrollWidth > el.clientWidth && getComputedStyle(el).textOverflow === 'ellipsis'),
      'long web addresses truncate at popup width');
    const open = await workspace.getByRole('link').first().boundingBox();
    assert.ok(open.width > 0 && open.x >= 0 && open.x + open.width <= 380);
    const teamLink = team.getByRole('link').first();
    // content-visibility can defer offscreen cards. Wait until the visible link can receive pointer input.
    await teamLink.hover({ trial: true });
    const { separated, singleLine } = await teamLink.evaluate(link => {
      const label = link.closest('.login-card').querySelector('.vault span');
      const icon = link.getBoundingClientRect(), text = label.getBoundingClientRect();
      return {
        separated: icon.right <= text.left || text.bottom <= icon.top,
        singleLine: text.height <= parseFloat(getComputedStyle(label).lineHeight) + 1,
      };
    });
    assert.ok(separated, 'a long vault label leaves the website action visible');
    assert.ok(singleLine, 'a long vault label stays on one line');
  }

  // Keep the destination local and exercise real browser navigation for both mouse and keyboard.
  await context.route('https://*.example.test/**', route => route.fulfill({ contentType: 'text/html', body: loginFormHtml }));
  for (const [index, expected] of [longUrl, otherUrl].entries()) {
    const link = workspace.getByRole('link').nth(index);
    const opened = context.waitForEvent('page');
    if (index === 0) await link.click();
    else await link.press('Enter');
    const destination = await opened;
    await destination.waitForURL(expected);
    assert.equal(popup.url(), popupUrl);
    assert.equal(await destination.evaluate(() => window.opener), null);
    await destination.close();
  }

  await popup.locator('#search').fill(items[0].username);
  // Capture clipboard writes inside the test popup, preserving the host clipboard.
  await popup.evaluate(() => { navigator.clipboard.writeText = async text => { window.copiedValue = text; }; });
  const actionPositions = () => workspace.locator('.actions button').evaluateAll(buttons =>
    buttons.map(button => button.getBoundingClientRect().x));
  const idle = await actionPositions();
  for (const [action, expected] of [['Copy username', items[0].username], ['Copy password', login.password]]) {
    await workspace.getByTitle(action, { exact: true }).click();
    await popup.waitForFunction(value => window.copiedValue === value, expected);
    assert.ok((await actionPositions()).every((x, i) => Math.abs(x - idle[i]) < 1), 'copy feedback keeps other actions in place');
  }
  await workspace.getByTitle('Edit', { exact: true }).click();
  assert.equal(await popup.getByLabel('Username', { exact: true }).inputValue(), items[0].username);
  assert.equal(await popup.locator('#save-url').inputValue(), longUrl);
  assert.equal(await popup.locator('#save-url-2').inputValue(), otherUrl);
  const bounds = await popup.locator('.review-password .inline, .editor-actions .inline').evaluateAll(rows =>
    rows.map(row => [...row.children].map(control => control.getBoundingClientRect().toJSON())));
  for (const row of bounds) {
    assert.ok(row.every(box => box.top === row[0].top && box.height === row[0].height), 'editor controls align along both borders');
    assert.equal(row.at(-1).right, bounds[0].at(-1).right, 'editor fields and footer share a right edge');
  }
  await popup.close();
}
