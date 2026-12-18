import assert from 'node:assert/strict';
import { popupUrl as extensionPopupUrl } from '../platform/extension.js';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { cases, popupSize } from './locales-browser/fixtures.mjs';
import { checkFirstLoginAfterVerification, checkLogout, checkReloginAfterVerification } from './locales-browser/sessions.mjs';
import { checkChineseAccountCards, checkLocalizedVault, checkManualFill, checkPendingSave } from './locales-browser/vault.mjs';
import { checkVerification } from './locales-browser/verification.mjs';
import { checkAdvancedVaultSearch } from './locales-browser/search.mjs';
import { checkPasskeyLayout } from './locales-browser/passkeys.mjs';

const extension = fileURLToPath(new URL('../', import.meta.url));

for (const locale of cases) {
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true, locale: locale.browser, viewport: null,
    env: { ...process.env, LANGUAGE: locale.browser.replace('-', '_') }, // Chromium's UI locale on Linux
    args: [`--lang=${locale.browser}`, `--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const page = await context.newPage();
    await page.setViewportSize(popupSize);
    const url = await worker.evaluate(extensionPopupUrl);
    await page.goto(url);
    await page.getByRole('button', { name: locale.login, exact: true }).waitFor();
    assert.equal(await page.evaluate(() => chrome.i18n.getUILanguage()), locale.browser);
    assert.equal(await page.locator('html').getAttribute('lang'), locale.lang);
    const manifest = await page.evaluate(() => chrome.runtime.getManifest());
    assert.equal(manifest.name, 'bw lite+');
    assert.equal(await page.title(), manifest.name);
    assert.equal(await page.locator('h1 .brand').innerText(), manifest.name);
    assert.ok(manifest.description.startsWith(locale.description));
    assert.equal(manifest.commands.autofill.description, locale.command);
    await checkVerification(page, locale);
    if (locale.browser === 'en-US') {
      await checkFirstLoginAfterVerification(page, locale);
      await checkReloginAfterVerification(page, locale);
      await checkLogout(page, locale);
    }
    await checkLocalizedVault(page, locale, manifest);
    await checkManualFill(context, worker, locale);
    await checkPendingSave(context, worker, url, locale);
    if (locale.browser === 'zh-CN') {
      await checkChineseAccountCards(page);
      await checkAdvancedVaultSearch(page);
    }
    await checkPasskeyLayout(context, worker, url, locale);
  } finally {
    await context.close();
  }
}
console.log('Chromium Chinese, English and fallback locale checks ok');
