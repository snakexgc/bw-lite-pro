import assert from 'node:assert/strict';
import { button, historyRows, legacy, master, nav, openGenerator, output, unknown } from './fixtures.mjs';

export async function checkRows(page, expected) {
  const rows = await historyRows(page).evaluateAll(items => items.map(item => ({
    value: item.querySelector('.generator-history-value').textContent,
    status: item.querySelector('.generator-history-copy [role="img"]')?.getAttribute('aria-label'),
  })));
  assert.deepEqual(rows, expected);
}

export async function checkHistory(page, expected) {
  await button(page, 'Generator history').click();
  await page.getByText('Loading history…', { exact: true }).waitFor({ state: 'hidden' });
  await checkRows(page, expected);
}

export async function copyPreview(page) {
  const value = await output(page).textContent();
  await button(page, 'Copy').click();
  await page.locator('[role=status]').filter({ hasText: /copied/i }).waitFor();
  assert.equal(await page.evaluate(() => window.lastCopied), value);
  return value;
}

export async function rejectCopy(page, from) {
  await page.evaluate(() => { window.denyCopy = true; window.lastCopied = 'untouched clipboard'; });
  await button(from, 'Copy').click();
  await page.getByRole('alert').filter({ hasText: /copy/i }).waitFor();
  assert.equal(await page.evaluate(() => window.lastCopied), 'untouched clipboard');
  await page.evaluate(() => { window.denyCopy = false; });
}

export async function checkStatusIcons(page) {
  for (const [name, asset] of [['Not copied', 'cross'], ['Copied', 'check'], [unknown, 'question-circle']]) {
    const icon = historyRows(page).getByRole('img', { name, exact: true }).first();
    const { title, mask, color, beforeCopy } = await icon.evaluate(el => {
      const style = getComputedStyle(el), copy = el.parentElement.querySelector('button');
      return { title: el.title, mask: style.maskImage, color: style.color.match(/\d+/g).map(Number),
        beforeCopy: el.getBoundingClientRect().right <= copy.getBoundingClientRect().left };
    });
    assert.equal(title, name);
    assert.ok(mask.includes('/icons/' + asset + '.svg'), name + ' uses the corresponding symbol');
    assert.ok(beforeCopy, 'the status icon is directly to the left of Copy');
    const [red, green, blue] = color;
    if (name === unknown) assert.ok(red === green && red === blue, 'unknown uses a neutral gray');
    else if (name === 'Copied') assert.ok(green > red && green > blue, 'copied uses green');
    else assert.ok(red > green && red > blue, 'not copied uses red');
  }
}

export async function checkHistoryAfterReopen(context, popupUrl, { expected, record, initial, alias, phrase }) {
  const reopened = await context.newPage();
  await reopened.goto(popupUrl);
  await openGenerator(reopened);
  await record(reopened);
  assert.equal(await reopened.getByLabel('Minimum special characters', { exact: true }).inputValue(), '2');
  await checkHistory(reopened, expected);
  await reopened.setViewportSize({ width: 320, height: 600 });
  await button(reopened, 'Clear history').click();
  const cancel = await button(reopened, 'Cancel').boundingBox();
  const clear = await button(reopened, 'Clear').boundingBox();
  assert.deepEqual([clear.y, clear.height], [cancel.y, cancel.height], 'clear and cancel stay on one line in a narrow popup');
  await button(reopened, 'Cancel').click();
  await checkRows(reopened, expected);
  const locker = await context.newPage();
  await locker.goto(popupUrl);
  await button(locker, 'lock').click();
  await button(reopened, 'Unlock').waitFor();
  assert.equal(await historyRows(reopened).count(), 0);
  const lockedSnapshot = await reopened.evaluate(async () => JSON.stringify({
    text: document.body.textContent, local: await chrome.storage.local.get(null), session: await chrome.storage.session.get(null),
  }));
  for (const value of [legacy, initial.value, alias.value, phrase.value]) {
    assert.ok(!lockedSnapshot.includes(value), 'locking removes plaintext from the popup and extension storage');
  }
  await button(reopened, 'Settings').click();
  await button(reopened, 'Vault options').click();
  await button(reopened, 'Manage vaults').click();
  assert.equal(await nav(reopened).count(), 0, 'locked settings do not expose the unlocked tabs');
  assert.equal(await button(reopened, 'Sync now').count(), 0);
  await button(reopened, 'Back').click();
  await button(reopened, 'Back').click();
  await button(reopened, 'Back').click();
  await reopened.getByLabel('Master password', { exact: true }).fill(master);
  await button(reopened, 'Unlock').click();
  await openGenerator(reopened);
  await record(reopened);
  await checkHistory(reopened, expected);
  await button(reopened, 'Clear history').click();
  await button(reopened, 'Clear').click();
  await reopened.getByText('No history yet.', { exact: true }).waitFor();
  await checkRows(reopened, []);
  expected.length = 0;
  await button(reopened, 'Back').click();
  await record(reopened);
  await button(nav(reopened), 'Vault').click();
  await reopened.locator('#search').fill('fixture-member');
  await reopened.getByText('fixture-member', { exact: true }).waitFor();
  await reopened.close();
  const afterClear = await context.newPage();
  await afterClear.goto(popupUrl);
  await openGenerator(afterClear);
  await record(afterClear);
  await checkHistory(afterClear, expected);
  return afterClear;
}
