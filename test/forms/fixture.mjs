import { after, before } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

export async function fixture(t, html, path = '/', automatic = false) {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.route('https://forms.example.test/**', route => route.fulfill({
    contentType: 'text/html; charset=utf-8', body: '<!doctype html><meta charset="utf-8">' + html,
  }));
  await page.goto('https://forms.example.test' + path);
  await page.evaluate(() => {
    window.captured = [];
    window.autoRequests = 0;
    window.chrome = { i18n: { getMessage: key => key }, runtime: {
      onMessage: { addListener() {} },
      async sendMessage(m) {
        if (m.bwliteSubmit) captured.push(m.bwliteSubmit);
        if (m.bwliteAuto) {
          autoRequests++;
          window.lastAutoRequest = m.bwliteAuto;
          return { username: 'Alice@example.test', password: 'saved-password' };
        }
        return null;
      },
    } };
    document.addEventListener('submit', e => e.preventDefault());
  });
  const scripts = ['autofill/content/form-fields.js', 'autofill/content/form-purpose.js', 'autofill/content/kee-forms.js',
    'autofill/content/field-map.js', 'autofill/content/kee-capture.js', 'autofill/content/inpage.js', 'autofill/content/field-menu.js'];
  if (automatic) scripts.push('autofill/content/kee-auto.js');
  for (const name of scripts) await page.addScriptTag({ path: fileURLToPath(new URL(`../../${name}`, import.meta.url)) });
  return page;
}

export const current = '<input id="password" type="password" autocomplete="current-password">';
export const username = '<input name="user" autocomplete="username" value="alice">';
export const autoFill = page => page.evaluate(() => bwliteFill('Alice@example.test', 'saved-password', null,
  document.querySelector('input[type=password]'), { automatic: true }));

// A registration page can group its controls with divs and a JavaScript button.
export const signup = '<h2>创建您的账户</h2><div class="login-form">' +
  '<div class="form-group"><label for="email">邮箱地址</label><input type="email" id="email" placeholder="请输入正确邮箱地址"></div>' +
  '<div class="form-group"><label for="password">密码</label><div class="password-wrap"><input type="password" id="password" placeholder="请输入密码">' +
  '<button class="toggle-pwd" type="button"></button></div></div>' +
  '<div class="form-group"><label for="invite_code">邀请码</label><input type="text" id="invite_code" placeholder="邀请码（选填）"></div>' +
  '<button class="login-btn">注册</button><div><input type="checkbox" id="agree" checked><label for="agree">我同意服务协议</label></div>' +
  '<p>已有账号？ <a href="/sign-in/">登录</a></p></div>';
