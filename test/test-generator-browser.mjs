// Run independently with node test/test-generator-browser.mjs.
import { popupUrl as extensionPopupUrl } from '../platform/extension.js';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { button, nav, seedVault } from './generator-browser/fixtures.mjs';
import { checkHistoryAfterReopen } from './generator-browser/history.mjs';
import { checkGeneratorModes } from './generator-browser/modes.mjs';
import { checkNavHover, checkToolbarLayout } from './generator-browser/toolbar.mjs';
import { checkEditorOwner, checkGenerationDuringSync } from './generator-browser/vault.mjs';

const extension = fileURLToPath(new URL('../', import.meta.url));

const context = await chromium.launchPersistentContext('', {
  channel: 'chromium', headless: true, locale: 'en-US', viewport: null,
  env: { ...process.env, LANGUAGE: 'en_US' },
  args: ['--lang=en-US', '--screen-info={1280x960}', '--window-size=1024,900',
    '--disable-extensions-except=' + extension, '--load-extension=' + extension],
});
try {
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const popupUrl = await worker.evaluate(extensionPopupUrl);
  const popup = await context.newPage();
  await popup.goto(popupUrl);
  await button(popup, 'Log in').waitFor();
  await seedVault(popup);
  // Exercise the clipboard success and rejection paths without changing the host clipboard.
  await popup.evaluate(() => {
    navigator.clipboard.writeText = async value => {
      if (window.denyCopy) throw new DOMException('Clipboard denied', 'NotAllowedError');
      window.lastCopied = value;
    };
  });
  assert.deepEqual(await nav(popup).getByRole('button').allTextContents(), ['Vault', 'Codes', 'Generator', 'Send', 'Settings']);
  assert.equal(await button(nav(popup), 'Vault').getAttribute('aria-current'), 'page');
  const cardBox = await popup.getByText('fixture-member', { exact: true }).boundingBox();
  const navBox = await nav(popup).boundingBox();
  assert.ok(navBox.y >= cardBox.y + cardBox.height, 'navigation appears below the vault content');
  await checkNavHover(popup);
  const generated = await checkGeneratorModes(popup);
  const afterClear = await checkHistoryAfterReopen(context, popupUrl, generated);
  await checkToolbarLayout(afterClear);
  await checkGenerationDuringSync(context, afterClear, popupUrl);
  await checkEditorOwner(afterClear);
  console.log('ok: generator history, per-entry copy status, 50-entry limit, locking, clearing and toolbar layout');
} finally {
  await context.close();
}
