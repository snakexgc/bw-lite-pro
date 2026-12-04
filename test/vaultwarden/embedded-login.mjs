import assert from 'node:assert/strict';

async function checkEmbeddedLogin(context, worker, loginOrigin, loginForm, username, password) {
  await context.route(loginOrigin + '/embedded', route => route.fulfill({ contentType: 'text/html', body: loginForm }));
  const page = await context.newPage();
  try {
    for (const portal of ['https://frame-host.example.test/', loginOrigin + '/challenge']) {
      await context.route(portal, route => route.fulfill({ contentType: 'text/html',
        body: '<form><input id="outer" autocomplete="one-time-code"></form><iframe src="' + loginOrigin + '/embedded"></iframe>' }));
      await page.goto(portal);
      await page.bringToFront();
      const frame = page.frameLocator('iframe');
      await frame.locator('#user').waitFor();
      await page.locator('#outer').focus();
      // A background extension page uses the same active-tab lookup as the toolbar popup.
      const opened = context.waitForEvent('page');
      await worker.evaluate(() => chrome.tabs.create({ active: false, url: chrome.runtime.getURL(chrome.runtime.getManifest().action.default_popup) }));
      const popup = await opened;
      try {
        await popup.getByRole('region', { name: 'Autofill suggestions', exact: true }).getByRole('button', { name: 'Fill', exact: true }).click();
        if (!popup.isClosed()) await popup.waitForEvent('close', { timeout: 10000 });
        assert.equal(await frame.locator('#pass').inputValue(), password);
        assert.equal(await frame.locator('#user').inputValue(), username);
        assert.equal(await page.locator('#outer').inputValue(), '');
      } finally {
        if (!popup.isClosed()) await popup.close();
      }
    }
  } finally {
    await page.close();
  }
}

export { checkEmbeddedLogin };
