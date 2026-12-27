import assert from 'node:assert/strict';
import { checkWidth } from './fixtures.mjs';

export async function checkVerification(page, locale) {
  const server = 'https://vault.example.test';
  let logins = 0, emails = 0;
  await page.route(`${server}/api/config`, route => route.fulfill({ json: { featureStates: {} } }));
  await page.route(`${server}/identity/accounts/prelogin/password`, route => route.fulfill({ json: { kdfSettings: { kdfType: 0, iterations: 5000 } } }));
  await page.route(`${server}/identity/connect/token`, route => {
    logins++;
    return route.fulfill({ status: 400, json: { TwoFactorProviders2: { '0': null, '1': {}, '7': {} } } });
  });
  await page.route(`${server}/api/two-factor/send-email-login`, route => {
    emails++;
    return route.fulfill({ status: 204 });
  });
  const insecure = 'http://vault.example.test';
  let insecureRequests = 0;
  await page.route(insecure + '/**', route => { insecureRequests++; return route.abort(); });
  await page.getByLabel(locale.server, { exact: true }).fill(insecure);
  await page.getByLabel(locale.email, { exact: true }).fill('test@example.test');
  await page.getByLabel(locale.password, { exact: true }).fill('test password');
  await page.getByRole('button', { name: locale.login, exact: true }).click();
  await page.getByRole('alert').filter({ hasText: 'HTTPS' }).waitFor();
  assert.equal(insecureRequests, 0, 'the popup rejects remote HTTP before contacting the vault');
  await page.getByLabel(locale.server, { exact: true }).fill(server);
  await page.getByRole('button', { name: locale.login, exact: true }).click();
  const switchMethod = page.getByRole('button', { name: locale.switchMethod, exact: true });
  const resend = page.getByRole('button', { name: locale.resendCode, exact: true });
  const authenticator = page.getByLabel(locale.authenticatorCode, { exact: true });
  const emailCode = page.getByLabel(locale.emailCode, { exact: true });
  const checkButtonPosition = async () => {
    const label = await page.locator('label[for="login-code"]').boundingBox();
    const button = await switchMethod.boundingBox();
    assert.ok(button.x >= label.x + label.width && button.x - label.x - label.width <= 12);
    const center = box => box.y + box.height / 2;
    assert.ok(Math.abs(center(label) - center(button)) <= 1, 'verification actions stay centered on the label');
    if (await resend.isVisible()) {
      const next = await resend.boundingBox();
      assert.ok(next.x >= button.x + button.width && Math.abs(center(next) - center(button)) <= 1);
    }
    return button.x;
  };
  await authenticator.fill('012345');
  const rememberDevice = page.locator('#remember-two-factor');
  assert.equal(await rememberDevice.isChecked(), false);
  await rememberDevice.check();
  const authenticatorPosition = await checkButtonPosition();
  assert.equal(emails, 0);
  await switchMethod.click();
  await resend.waitFor();
  assert.equal(await emailCode.inputValue(), '', 'switching methods clears the previous code');
  assert.equal(await rememberDevice.isChecked(), false, 'switching providers requires a new remember choice');
  assert.ok(await checkButtonPosition() < authenticatorPosition, 'the button follows the width of the current label');
  await checkWidth(page);
  const originalSize = page.viewportSize();
  for (const width of [320, 260]) {
    await page.setViewportSize({ ...originalSize, width });
    await checkButtonPosition();
    await checkWidth(page);
  }
  await page.setViewportSize(originalSize);
  assert.equal(emails, 1);
  await switchMethod.click();
  await authenticator.waitFor();
  await switchMethod.click();
  await resend.waitFor();
  assert.equal(emails, 1, 'the sent code remains valid when switching back');
  assert.equal(logins, 1, 'the switch never submits the form');
  await page.getByLabel(locale.email, { exact: true }).fill('different@example.test');
  await switchMethod.waitFor({ state: 'hidden' });
  await emailCode.waitFor({ state: 'hidden' });
  assert.equal(await rememberDevice.isChecked(), false, 'changing accounts clears the trust choice');
  assert.equal(await emailCode.inputValue(), '', 'changing credentials clears the previous challenge');
}
