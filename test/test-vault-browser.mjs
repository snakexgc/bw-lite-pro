// Run independently with node test/test-vault-browser.mjs.
import { popupUrl as extensionPopupUrl } from '../platform/extension.js';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { checkVaultCards } from './vault-browser/cards.mjs';
import { checkVaultCategories } from './vault-browser/categories.mjs';
import { checkSiteAutofill } from './vault-browser/autofill.mjs';
import { checkFieldMenus } from './vault-browser/field-menus.mjs';
import { checkTotpScan } from './vault-browser/totp-scan.mjs';
import { checkLargeVault } from './vault-browser/large-vault.mjs';
import { checkCodes } from './vault-browser/codes.mjs';
import { checkCodeIcons } from './vault-browser/code-icons.mjs';
import { checkBlobEditor } from './vault-browser/blob-editor.mjs';
import { checkPopupResume } from './vault-browser/popup-resume.mjs';

const extension = import.meta.main && process.argv[2] ? resolve(process.argv[2]) : fileURLToPath(new URL('../', import.meta.url));
const context = await chromium.launchPersistentContext('', {
  channel: 'chromium', headless: true, locale: 'en-US', viewport: { width: 380, height: 580 },
  env: { ...process.env, LANGUAGE: 'en_US' },
  args: ['--lang=en-US', `--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
});
try {
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const popupUrl = await worker.evaluate(extensionPopupUrl);
  await checkVaultCards(context, popupUrl);
  await checkSiteAutofill(context, worker);
  await checkFieldMenus(context, worker);
  await checkTotpScan(context, worker, popupUrl);
  await checkLargeVault(context, popupUrl);
  await checkBlobEditor(context, popupUrl);
  await checkCodes(context, popupUrl);
  await checkCodeIcons(context, popupUrl);
  await checkPopupResume(context, worker, popupUrl);
  await checkVaultCategories(context, popupUrl);
} finally {
  await context.close();
}
console.log('Chromium vault categories, cards, verification codes and website navigation checks ok');
