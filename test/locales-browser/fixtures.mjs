import assert from 'node:assert/strict';

const english = { lang: 'en', login: 'Log in', save: 'Save', settings: 'Settings', manage: 'Manage vaults',
  addVault: 'Add vault', security: 'Account security', autofill: 'Autofill', vaultOptions: 'Vault options',
  neverLock: 'Never lock', autoFill: 'Automatically fill a single matching login on HTTPS pages',
  defaultManager: 'Make bw lite+ your default password manager', manageBrowser: 'Manage browser settings',
  matchDetection: 'Default URI match detection', matchModes: ['Base domain', 'Hostname', 'Host', 'Host and path'],
  forgetDevice: 'Forget device', remove: 'Remove',
  server: 'Server', email: 'Email', password: 'Master password', authenticatorCode: 'Authenticator code',
  emailCode: 'Email code', switchMethod: 'Switch method', resendCode: 'Resend code',
  suggestions: 'Autofill suggestions', all: 'All items', noFolder: 'No folder', results: 'Search results',
  fill: 'Fill', fillOnce: 'Fill once', cancel: 'Cancel',
  back: 'Back', discard: 'Discard',
  description: 'Minimal unofficial', command: 'Fill the top login for this site' };
export const cases = [
  { browser: 'zh-CN', lang: 'zh-CN', login: '登录', save: '保存', settings: '设置', manage: '管理密码库',
    addVault: '添加密码库', security: '账号安全', autofill: '自动填充', vaultOptions: '密码库选项',
    neverLock: '永不锁定', autoFill: '在 HTTPS 页面上仅有一个匹配登录项时自动填充',
    defaultManager: '将 bw lite+ 设置为默认密码管理器', manageBrowser: '管理浏览器设置',
    matchDetection: '默认 URI 匹配检测', matchModes: ['基础域名', '主机名', '主机', '主机和路径'],
    forgetDevice: '忘记设备', remove: '移除',
    server: '服务器', email: '邮箱', password: '主密码', authenticatorCode: '身份验证器验证码',
    emailCode: '邮箱验证码', switchMethod: '切换方式', resendCode: '重发验证码',
    suggestions: '自动填充建议', all: '所有项目', noFolder: '无文件夹', results: '搜索结果',
    fill: '填充', fillOnce: '填充一次', cancel: '取消',
    back: '返回', discard: '丢弃',
    description: '轻量级非官方', command: '填充此网站的首选登录项' },
  { browser: 'en-US', ...english },
  { browser: 'fr', ...english },
];

export const popupSize = { width: 380, height: 580 };

export async function checkWidth(page) {
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    content: document.documentElement.scrollWidth,
    overflowingButtons: [...document.querySelectorAll('button')].filter(button => {
      const rect = button.getBoundingClientRect();
      return rect.left < 0 || rect.right > document.documentElement.clientWidth;
    }).map(button => button.textContent),
  }));
  const { width } = page.viewportSize();
  assert.deepEqual(dimensions, { viewport: width, content: width, overflowingButtons: [] });
}
