// Opt-in live compatibility check. No site receives a login submission.
import { popupUrl as extensionPopupUrl } from '../platform/extension.js';
// Run: node test/test-autofill-live.mjs --live [--output=path.json] [site names...]
import { chromium } from 'playwright';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// User and password selectors were identified directly on the sites, independently of the extension classifier.
// The host override is the observed sign-in provider after the public entry point redirects.
const sites = [
  ['GitHub', 'https://github.com/login', '#login_field', '#password'],
  ['Slack', 'https://slack.com/signin', '#signup_email'],
  ['Dropbox', 'https://www.dropbox.com/login', '[name=susi_email]'],
  ['Google', 'https://accounts.google.com/', '#identifierId'],
  ['Microsoft', 'https://login.live.com/', '#usernameEntry'],
  ['Box', 'https://account.box.com/login', '#login-email'],
  ['Salesforce', 'https://login.salesforce.com/', 'input[name=identifier]'],
  ['Facebook', 'https://www.facebook.com/login/', 'input[name=email]', 'input[name=pass]'],
  ['Instagram', 'https://www.instagram.com/accounts/login/', 'input[name=email]', 'input[name=pass]'],
  ['LinkedIn', 'https://www.linkedin.com/login', 'input[autocomplete~=username]', 'input[type=password]'],
  ['Twitch', 'https://www.twitch.tv/login', '#login-username'],
  ['Spotify', 'https://accounts.spotify.com/en/login', '#username'],
  ['Netflix', 'https://www.netflix.com/login', 'input[name=userLoginId]', 'input[name=password]'],
  ['Discord', 'https://discord.com/login', 'input[name=email]', 'input[name=password]'],
  ['Hacker News', 'https://news.ycombinator.com/login', 'form:first-of-type [name=acct]', 'form:first-of-type [name=pw]'],
  ['Pinterest', 'https://www.pinterest.com/login/', '#email', '#password'],
  ['Stack Overflow', 'https://stackoverflow.com/users/login', '#email', '#password'],
  ['PyPI', 'https://pypi.org/account/login/', '#username', '#password'],
  ['Wikipedia', 'https://en.wikipedia.org/wiki/Special:UserLogin', '#wpName1', '#wpPassword1', 'auth.wikimedia.org'],
  ['Docker', 'https://app.docker.com/login', '#username', null, 'login.docker.com'],
  ['Proton', 'https://account.proton.me/login', '#username'],
  ['Amazon', 'https://www.amazon.com/gp/sign-in.html', '#ap_email_login'],
  ['Bitbucket', 'https://bitbucket.org/account/signin/', 'input[name=username]', null, 'id.atlassian.com'],
  ['Figma', 'https://www.figma.com/login', '#email', 'input[type=password]'],
  ['Vercel', 'https://vercel.com/login', 'input[name=email]'],
  ['Heroku', 'https://id.heroku.com/login', '#email', '#password'],
  ['OpenStreetMap', 'https://www.openstreetmap.org/login', '#username', '#password'],
  ['Notion', 'https://www.notion.so/login', 'input[type=email]', null, 'app.notion.com'],
  ['DigitalOcean', 'https://cloud.digitalocean.com/login', '#email', '#password'],
  ['Codeberg', 'https://codeberg.org/user/login', '#user_name', '#password'],
  ['Gitea', 'https://gitea.com/user/login', '#user_name', '#password'],
  ['RubyGems', 'https://rubygems.org/sign_in', '#session_who', '#session_password'],
  ['Packagist', 'https://packagist.org/login/', '#username', '#password'],
  ['WordPress.org', 'https://login.wordpress.org/', '#user_login', '#user_pass'],
  ['Gitee', 'https://gitee.com/login', '#user_login', '#user_password'],
  ['Steam', 'https://store.steampowered.com/login/', 'input[type=text]:not([name=term])', 'input[type=password]'],
  ['Bitwarden', 'https://vault.bitwarden.com/', '#email'],
  ['Internet Archive', 'https://archive.org/account/login', '#email-input', '#password-input'],
  ['Chess.com', 'https://www.chess.com/login', '#login-username', '#login-password'],
  ['AtCoder', 'https://atcoder.jp/login', '#username', '#password'],
  ['Bandcamp', 'https://bandcamp.com/login', '#username-field', '#password-field'],
  ['Ubuntu One', 'https://login.ubuntu.com/', '#id_email', '#id_password'],
  ['Overleaf', 'https://www.overleaf.com/login', '#email', '#password'],
  ['Roblox', 'https://www.roblox.com/login', '#login-username', '#login-password'],
  ['Duolingo', 'https://www.duolingo.com/log-in', 'input[placeholder="Email or username"]', 'input[placeholder="Password"]'],
  ['OpenAI Community', 'https://community.openai.com/login', '#login-account-name', '#login-account-password'],
  ['DEV Community', 'https://dev.to/enter', '#user_email', '#user_password'],
  ['Codecademy', 'https://www.codecademy.com/login', '#user_login', '#login__user_password'],
  ['Python.org', 'https://www.python.org/accounts/login/', '#id_login', '#id_password'],
  ['MyAnimeList', 'https://myanimelist.net/login.php', '#loginUserName', '#login-password'],
  ['AniList', 'https://anilist.co/login', 'input[placeholder="Email"]', 'input[placeholder="Password"]'],
  ['Scratch', 'https://scratch.mit.edu/accounts/login/', '#id_username', '#id_password'],
  ['Inoreader', 'https://www.inoreader.com/login', '#username', '#password'],
].map(([name, url, user, password, provider]) => ({ name, url, user, password, host: provider || new URL(url).host }));

const args = process.argv.slice(2);
if (!args.includes('--live')) {
  console.log('Run with --live to visit public login pages. Optional arguments: --output=path.json and quoted site names.');
  process.exit(0);
}
const names = args.filter(arg => !arg.startsWith('--'));
if (names.some(name => !sites.some(site => site.name === name))) throw new Error('Unknown site name: ' + names.filter(name => !sites.some(s => s.name === name)).join(', '));
const selected = sites.filter(site => !names.length || names.includes(site.name));
const output = args.find(arg => arg.startsWith('--output='))?.slice('--output='.length) || join(tmpdir(), 'bw-lite-autofill-live-' + Date.now() + '.json');
const extension = fileURLToPath(new URL('../', import.meta.url));

// Runs in the extension popup. Supply a real encrypted login through the normal cached-vault path.
async function seed({ host, name, username, password }) {
  const bw = await import('/platform/bitwarden.js');
  const key = crypto.getRandomValues(new Uint8Array(64));
  const account = 'website-audit', uri = 'https://' + host + '/';
  const encrypt = value => bw.encrypt(value, key);
  const checksum = bw.b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(uri)));
  const item = { id: 'fixture', type: 1, revisionDate: new Date().toISOString(), name: await encrypt(name),
    login: { username: await encrypt(username), password: await encrypt(password), uris: [{ uri: await encrypt(uri), uriChecksum: await encrypt(checksum) }] } };
  const profile = { requireUriChecksums: true };
  const list = JSON.stringify((await bw.listVault({ profile, ciphers: [item] }, key)).map(i => ({ ...i, a: account })));
  await chrome.storage.local.set({ accounts: [{ id: account, server: 'https://vault.example.invalid', email: username, lastSync: Date.now() }],
    autoFill: true, autoFillMatch: 'host', [account + ':profile']: profile, [account + ':ids']: [item.id],
    [account + ':c:fixture']: item, [account + ':index8']: await encrypt(list) });
  await chrome.storage.session.set({ [account + ':key']: bw.b64(key), [account + ':summary8']: list });
}

// Installed before the page and extension run. Observe actual input events, including controls a SPA later removes.
// The audit reads values for equality only. Its report contains selectors and roles, never the test values.
function observe({ username, password, site, probe }) {
  const events = [], touched = new WeakSet();
  let submissions = 0;
  const visible = el => !el.disabled && !el.readOnly && el.tabIndex >= 0 && !el.closest('[hidden],[inert],[aria-hidden=true]') &&
    el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && el.getBoundingClientRect().width > 0;
  const describe = el => ({ tag: el.localName, type: el.type, id: el.id, name: el.name,
    hidden: el.hidden, readOnly: !!el.readOnly });
  const roots = () => {
    const result = [document];
    for (const root of result) for (const node of root.querySelectorAll('*')) if (node.shadowRoot) result.push(node.shadowRoot);
    return result;
  };
  const matches = (trees, selector) => trees.flatMap(root => [...root.querySelectorAll(selector)]);
  const targets = (trees = roots()) => ({
    user: matches(trees, site.user).filter(visible),
    password: site.password ? matches(trees, site.password).filter(visible) : [],
  });
  const destination = (el, value, targets) => value === username && targets.user.length === 1 && targets.user[0] === el ? 'username'
    : value === password && targets.password.length === 1 && targets.password[0] === el ? 'password' : 'other';
  document.addEventListener('submit', event => { submissions++; event.preventDefault(); }, true);
  document.addEventListener('input', event => {
    const el = event.composedPath()[0];
    if (el?.value !== username && el?.value !== password) return;
    touched.add(el);
    events.push({ ...describe(el), role: destination(el, el.value, targets()) });
  }, true);
  Object.defineProperty(window, probe, { value: () => {
    const trees = roots(), expected = targets(trees), mirrors = [], extra = [];
    const controls = matches(trees, 'input,textarea,select');
    for (const el of controls) {
      if (el.value !== username && el.value !== password || destination(el, el.value, expected) !== 'other') continue;
      // Slack mirrors its email into a hidden, readonly control of the same name without firing an input event there.
      const mirror = el.value === username && el.hidden && el.readOnly && el.name && expected.user.length === 1 &&
        el.name === expected.user[0].name && !touched.has(el);
      (mirror ? mirrors : extra).push(describe(el));
    }
    const blockedPasswords = controls.filter(el => el.type === 'password' && !visible(el));
    return { host: location.host, path: location.pathname, ready: expected.user.length === 1 && (!site.password || expected.password.length === 1),
      usernameMatches: expected.user.length === 1 && expected.user[0].value === username,
      passwordMatches: !site.password || expected.password.length === 1 && expected.password[0].value === password,
      livePasswordCount: controls.filter(el => el.type === 'password' && visible(el)).length,
      ineligiblePasswords: blockedPasswords.map(el => ({ ...describe(el), hasFixture: el.value === username || el.value === password })),
      events, extra, mirrors, submissions };
  } });
}

async function waitUntil(page, read, accept, timeout, consecutive = 1) {
  const end = Date.now() + timeout;
  let streak = 0, sample;
  do {
    sample = await read().catch(() => null);
    streak = sample && accept(sample) ? streak + 1 : 0;
    if (streak >= consecutive) return sample;
    await page.waitForTimeout(250);
  } while (Date.now() < end);
  return null;
}

async function checkSite(context, control, worker, site) {
  const username = 'bw-audit-' + randomUUID() + '@example.invalid', password = 'TestOnly!' + randomUUID();
  const probe = 'bwAudit' + randomUUID().replaceAll('-', '');
  const result = { name: site.name, entry: site.url, host: site.host, usernameSelector: site.user, passwordSelector: site.password || null,
    stage: site.password ? 'username and password' : 'username', status: 'blocked', started: new Date().toISOString() };
  const page = await context.newPage();
  let latest;
  const read = async () => latest = await page.evaluate(key => window[key](), probe);
  const correct = sample => sample.ready && sample.host === site.host && sample.usernameMatches && sample.passwordMatches;
  try {
    await control.evaluate(seed, { host: site.host, name: site.name, username, password });
    await page.addInitScript(observe, { username, password, site, probe });
    // Do not send navigation POSTs or requests containing a fixture value, even if a site reacts to input.
    await page.route('**/*', route => {
      const request = route.request(), data = request.url() + ' ' + (request.postData() || '');
      if ((request.isNavigationRequest() && request.method() !== 'GET') || [username, password].some(v => data.includes(v) || data.includes(encodeURIComponent(v)))) {
        return route.abort('blockedbyclient');
      }
      return route.continue();
    });
    const response = await page.goto(site.url, { waitUntil: 'domcontentloaded', timeout: 35000 });
    result.http = response?.status();
    if (result.http >= 400) throw new Error('HTTP ' + result.http);
    if (!await waitUntil(page, read, s => s.ready && s.host === site.host, 22000)) throw new Error('Expected login fields unavailable on the configured host');
    // Give the real page time to hydrate before accepting a stable match.
    await page.waitForTimeout(1200);
    let stable = await waitUntil(page, read, correct, 11000, 8);
    if (stable) result.mode = 'automatic';
    else {
      if (!latest?.ready || latest.host !== site.host) throw new Error('Login form disappeared or changed host before selection');
      result.status = 'failed';
      await page.locator(site.user).filter({ visible: true }).first().click({ timeout: 5000 });
      const menu = page.locator('[data-bwlite-menu=login]');
      await menu.waitFor({ timeout: 3500 });
      await menu.click({ position: { x: 12, y: 12 }, timeout: 3500 });
      stable = await waitUntil(page, read, correct, 4000, 8);
      if (!stable) throw new Error('Expected values did not remain in the selected fields');
      result.mode = 'field menu';
    }
    result.status = 'failed';
    // Check every frame for unexpected values, including hidden controls. Positive matches must be in the main page.
    const writes = await worker.evaluate(async site => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const frames = await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true },
        args: [site.user, site.password || null], func: (user, password) => ({
          host: location.host, writes: globalThis.bwliteAuditWrites?.(user, password) ?? null,
        }) });
      return frames.map(({ frameId, result }) => ({ frameId, ...result }));
    }, site);
    result.extensionWrites = writes.filter(frame => frame.writes?.length);
    const main = writes.find(frame => frame.frameId === 0);
    if (main?.host !== site.host || !main.writes?.some(w => w.role === 'username') ||
        (site.password && !main.writes.some(w => w.role === 'password'))) throw new Error('Missing isolated-world evidence of the intended writes');
    if (writes.some(f => f.writes?.some(w => f.frameId !== 0 || !w.expected))) throw new Error('Extension wrote a fixture value outside the intended fields');
    const anomalies = [], mirrors = [];
    for (const frame of page.frames()) {
      const sample = await frame.evaluate(key => window[key]?.(), probe).catch(() => null);
      if (!sample) continue;
      const isTop = frame === page.mainFrame();
      const unexpected = sample.events.filter(e => !isTop || e.role === 'other');
      const observed = [...sample.mirrors, ...sample.extra];
      if (observed.length || unexpected.length) {
        const isolated = writes.filter(f => f.host === sample.host);
        if (!isolated.length || isolated.some(f => f.writes === null)) anomalies.push({ host: sample.host, reason: 'Unable to attribute extra values' });
        else mirrors.push({ host: sample.host, top: isTop, fields: observed, events: unexpected });
      }
      if (sample.submissions) anomalies.push({ host: sample.host, submissions: sample.submissions });
    }
    result.anomalies = anomalies;
    result.siteMirrors = mirrors;
    if (anomalies.length) throw new Error('Unexpected destination or form submission observed');
    latest = await read();
    if (!correct(latest) || !latest.events.some(e => e.role === 'username') ||
        (site.password && !latest.events.some(e => e.role === 'password'))) throw new Error('Expected input events or final values missing');
    if (!site.password && latest.livePasswordCount) throw new Error('Uncatalogued visible password field on username stage');
    if (site.name === 'Notion' && (!latest.ineligiblePasswords.length || latest.ineligiblePasswords.some(el => el.hasFixture)))
      throw new Error('Could not confirm the ineligible password field stayed untouched');
    result.status = 'passed';
  } catch (err) {
    result.reason = String(err.message).split('\n')[0].replace(/https?:\/\/\S+/g, '[URL]').slice(0, 180);
    if (!latest?.ready && result.status === 'blocked') result.pageTitle = (await page.title().catch(() => '')).slice(0, 100);
  } finally {
    if (latest) Object.assign(result, { finalHost: latest.host, finalPath: latest.path, events: latest.events, mirrors: latest.mirrors,
      extra: latest.extra, usernameMatches: latest.usernameMatches, passwordMatches: site.password ? latest.passwordMatches : null,
      ineligiblePasswords: latest.ineligiblePasswords, submissions: latest.submissions });
    await page.close().catch(() => {});
  }
  return result;
}

let next = 0;
const report = { started: new Date().toISOString(), sites: [] };
async function run() {
  const context = await chromium.launchPersistentContext('', { channel: 'chromium', headless: true, locale: 'en-US',
    args: ['--lang=en-US', '--disable-extensions-except=' + extension, '--load-extension=' + extension] });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    await worker.evaluate(() => chrome.scripting.registerContentScripts([{ id: 'live-audit-observer',
      matches: ['https://*/*'], js: ['test/autofill-live-observer.js'], allFrames: true, runAt: 'document_start', persistAcrossSessions: false }]));
    const control = await context.newPage();
    await control.goto(await worker.evaluate(extensionPopupUrl));
    await control.getByRole('button', { name: 'Log in', exact: true }).waitFor();
    report.browser = context.browser().version();
    while (next < selected.length) {
      const result = await checkSite(context, control, worker, selected[next++]);
      report.sites.push(result);
      console.log(result.status.padEnd(7), result.name, result.mode || '', result.reason || '');
    }
  } finally { await context.close(); }
}
try { await Promise.all(Array.from({ length: Math.min(3, selected.length) }, run)); }
finally {
  report.finished = new Date().toISOString();
  report.sites.sort((a, b) => a.name.localeCompare(b.name));
  await writeFile(output, JSON.stringify(report, null, 2) + '\n');
  console.log(output);
}
if (report.sites.some(site => site.status !== 'passed')) process.exitCode = 1;
