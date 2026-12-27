import { accessFixture } from './auth-fixtures.mjs';
import assert from 'node:assert/strict';
import * as bw from '../platform/bitwarden.js';
import { mutateAccounts } from '../auth/account-state.js';
import { fillTab, findFillSites, loginsBySite } from '../autofill/inject.js';
import { readSource } from './environment.mjs';

const item = (uris, m) => ({ uris, m });

const sameDomain = (login, url, equivalents) => bw.matches(login, url, equivalents, 'domain');
assert.ok(sameDomain(item(['https://accounts.google.com/login']), 'https://mail.google.com/'));

{
  const page = new URL('https://key.example.test/#/login');
  const addresses = ['key.example.test/', 'key.example.test/home', 'key.example.test:8443/', 'cert.example.test/'];
  for (const [mode, expected] of [
    [undefined, [true, true, false, false]], ['invalid', [true, true, false, false]],
    ['domain', [true, true, true, true]], ['hostname', [true, true, true, false]],
    ['host', [true, true, false, false]], ['hostPath', [true, false, false, false]],
  ]) {
    const entries = addresses.map(address => item(['https://' + address], [null]));
    assert.deepEqual(entries.map(entry => bw.matches(entry, page.href, null, mode)), expected);
    assert.deepEqual(entries.map(entry => bw.matchesAutoFill(entry, page, mode)), expected);
  }
  const mixed = item(['https://unrelated.test', 'https://cert.example.test'], [0, null]);
  assert.equal(bw.matches(mixed, page.href), false, 'a missing URI rule inherits host even in a mixed entry');
  const explicit = item(['https://cert.example.test'], [0]);
  assert.equal(bw.matches(explicit, page.href, null, 'host'), true, 'an explicit base-domain rule overrides the suggestion default');
  assert.equal(bw.matchesAutoFill(explicit, page, 'host'), false, 'an explicit rule cannot broaden unattended fill');
  assert.equal(bw.matches(item(['https://cert.example.test'], [1]), page.href, null, 'domain'), false);
  assert.equal(bw.matches(item([page.href], [5]), page.href, null, 'domain'), false);
}

const scriptPage = new URL('https://script.google.com/');

const googleLogin = item(['https://accounts.google.com/login']);

assert.equal(sameDomain(googleLogin, scriptPage.href), false);

assert.equal(bw.matchesAutoFill(googleLogin, scriptPage, 'domain'), false);

assert.equal(bw.matches(item([scriptPage.href], [1]), scriptPage.href), true);

assert.ok(bw.matches(item(['github.com']), 'https://github.com/login'));

assert.ok(!sameDomain(item(['https://a.co.uk']), 'https://b.co.uk/'));

assert.ok(!bw.matches(item(['http://192.168.1.10']), 'http://10.0.1.10/'));

assert.ok(!bw.matches(item(['androidapp://com.foo']), 'https://evil.com/'));

assert.equal(bw.baseDomain('login.github.io'), 'login.github.io');

assert.equal(bw.baseDomain('foo.pages.dev'), 'foo.pages.dev');

assert.equal(bw.baseDomain('a.co.uk'), 'a.co.uk');

assert.ok(bw.isPublicSuffix('github.io'));

assert.ok(!bw.isPublicSuffix('login.github.io'));

assert.ok(!sameDomain(item(['https://alice.github.io']), 'https://bob.github.io/'));

assert.ok(!sameDomain(item(['https://alice.pages.dev']), 'https://bob.pages.dev/'));

assert.equal(bw.baseDomain('city.kawasaki.jp'), 'city.kawasaki.jp');

// PSL exception
assert.equal(bw.baseDomain('a.b.ck'), 'a.b.ck');

// PSL wildcard
assert.equal(bw.baseDomain('BÜCHER.DE'), 'xn--bcher-kva.de');

// IDNA normalization
assert.ok(bw.matches(item(['https://BÜCHER.DE']), 'https://xn--bcher-kva.de/'));

assert.ok(bw.isPublicSuffix('公司.cn'), 'Unicode PSL rules are normalized to IDNA');

assert.equal(bw.baseDomain('alice.公司.cn'), 'alice.xn--55qx5d.cn');

assert.ok(!sameDomain(item(['https://alice.公司.cn']), 'https://bob.公司.cn/'));

const ror = { origins: ['https://facebook.com', 'https://www.facebook.com', 'not a url', 'https://github.io', 'https://a.messenger.com', 'https://instagram.com', 'https://meta.com', 'https://muse.ai', 'https://sixth.example', 'https://www.instagram.com'] };

assert.ok(bw.relatedOrigin(ror, 'https://www.facebook.com'));

assert.ok(bw.relatedOrigin(ror, 'https://www.instagram.com'), 'a label already seen still counts after the limit');

assert.ok(!bw.relatedOrigin(ror, 'https://sixth.example'), 'only 5 distinct labels count');

assert.ok(!bw.relatedOrigin(ror, 'https://m.facebook.com'));

assert.ok(!bw.relatedOrigin({}, 'https://www.facebook.com'));

assert.ok(!bw.relatedOrigin({ origins: ['https://www.facebook.com/profile'] }, 'https://www.facebook.com'));

assert.ok(!bw.relatedOrigin({ origins: ['https://www.facebook.com', 2] }, 'https://www.facebook.com'));

assert.ok(!bw.matches({ uris: ['https://old.invalid'], d: ['example.com'] }, 'https://example.com/', null));

// per-URI match types: 1 host, 2 starts with, 3 exact, 4 regex, 5 never
assert.ok(bw.matches(item(['https://a.example.com'], [1]), 'https://a.example.com/x'));

assert.ok(!bw.matches(item(['https://a.example.com'], [1]), 'https://b.example.com/'));

assert.ok(!bw.matches(item(['https://a.example.com:8443'], [1]), 'https://a.example.com/'));

assert.ok(bw.matches(item(['https://example.com/app'], [2]), 'https://example.com/app/login'));

assert.ok(!bw.matches(item(['https://example.com/app'], [2]), 'https://example.com/other'));

assert.ok(bw.matches(item(['https://example.com/login'], [3]), 'https://example.com/login'));

assert.ok(!bw.matches(item(['https://example.com/login'], [3]), 'https://example.com/login?x'));

assert.ok(bw.matches(item(['^https://(www\\.)?example\\.com/'], [4]), 'https://www.example.com/a'));

assert.ok(!bw.matches(item(['(unclosed'], [4]), 'https://example.com/'));

assert.ok(!bw.matches(item(['https://example.com'], [5]), 'https://example.com/'));

assert.ok(bw.matches(item(['https://example.com', 'https://x.org'], [5, null]), 'https://x.org/'));

{
  const address = 'login.example.com:8443/account?next=http://example.com/#login';
  for (const [saved, current] of [['http', 'https'], ['https', 'http']]) {
    const uri = `${saved}://${address}`, page = new URL(`${current}://${address}`);
    for (const rule of [null, 0, 1, 2, 3]) {
      assert.ok(bw.matches(item([uri], [rule]), page.href, null, 'hostPath'));
      assert.equal(bw.matchesAutoFill(item([uri], [rule]), page, 'hostPath'), current === 'https');
    }
    assert.ok(!bw.matchesForSave(item([uri], [2]), page.href));
    assert.ok(!bw.matchesForSave(item([uri], [3]), page.href));
    assert.ok(bw.matches(item([uri], [2]), page.href + '/step'));
    assert.ok(!bw.matches(item([uri], [3]), page.href + '/step'));
    assert.ok(!bw.matches(item([uri], [3]), page.href.replace('next=http:', 'next=https:')));
    assert.ok(!bw.matches(item([uri], [2]), page.href.replace(':8443', ':8444')));
    assert.ok(!bw.matches(item([uri], [5]), page.href));
    assert.ok(!bw.matches(item([`^${saved}://`], [4]), page.href), 'explicit regexes see the original URL');
    const otherPath = `${current}://login.example.com:8443/other`;
    assert.deepEqual(bw.bestMatchingUri(item([otherPath, uri]), page), { uri, strength: 6 });
    assert.equal(bw.bestMatchingUri(item([uri]), new URL(page.origin + '/account'))?.strength, 5);
  }
  const page = new URL(`https://${address}`);
  for (const mode of ['domain', 'hostname', 'host', 'hostPath']) {
    assert.ok(bw.matchesAutoFill(item([`http://${address}`]), page, mode));
  }
  assert.ok(!bw.matchesAutoFill(item([`ftp://${address}`]), page, 'host'));
  assert.ok(!bw.matches(item([`ftp://${address}`], [3]), page.href));
}

// equivalent domains
const eq = bw.equivalents([['youtube.com', 'google.com', 'google.co.uk']]);

assert.ok(sameDomain(item(['https://accounts.google.com']), 'https://www.youtube.com/', eq));
assert.ok(!bw.matches(item(['https://accounts.google.com']), 'https://www.youtube.com/', eq, 'host'));

assert.ok(sameDomain(item(['https://google.co.uk']), 'https://accounts.google.com/', eq));

assert.ok(!sameDomain(item(['https://accounts.google.com']), 'https://www.youtube.com/'));

const transitive = bw.equivalents([['one.example', 'two.example'], ['two.example', 'three.example']]);

assert.ok(sameDomain(item(['https://one.example']), 'https://three.example/', transitive));

assert.ok(!bw.matches({ bad: true }, 'https://example.com/'));

// best first: last used, then vault order
const logins = [{ a: 'v2', id: '1', uris: ['x.com'] }, { a: 'v1', id: '2', uris: ['x.com'] }, { a: 'v1', id: '3', uris: ['y.com'] }];

const rank = (a) => ['v1', 'v2'].indexOf(a);

assert.deepEqual(bw.forSite(logins, 'https://x.com/', null, rank).map((i) => i.id), ['2', '1']);

assert.deepEqual(bw.forSite(logins, 'https://x.com/', null, rank, { 'v2:1': 5 }).map((i) => i.id), ['1', '2']);

const perVaultEq = new Map([
  ['v1', bw.equivalents([['one.example', 'shared.example']])],
  ['v2', bw.equivalents([['two.example', 'other.example']])],
]);

const grouped = [{ a: 'v1', id: 'one', uris: ['https://one.example'] }, { a: 'v2', id: 'two', uris: ['https://two.example'] }];

assert.deepEqual(bw.forSite(grouped, 'https://shared.example/', i => perVaultEq.get(i.a), rank, {}, 'domain').map(i => i.id), ['one']);

{ // an edited URL keeps the match type of the URL in its place
  const k = crypto.getRandomValues(new Uint8Array(64)), realFetch = globalThis.fetch;
  let body;
  globalThis.fetch = async (_, options) => {
    body = JSON.parse(options.body);
    const date = '2026-12-01T01:15:00Z';
    return Response.json({ ...body, id: old.id, creationDate: date, revisionDate: date });
  };
  const s = { server: 'https://vault.example', tokens: { access: accessFixture('test@example.test', 'u'), expires: Infinity } };
  const id = crypto.randomUUID();
  const old = { id, key: k, uris: ['https://old.example'], raw: { id, revisionDate: '2026-12-01T01:15:00Z', type: 1, login: { uris: [{ uri: '2.x', match: 3 }] } } };
  await bw.saveCipher(s, k, old, { name: 'n', uris: ['https://new.example'] }).finally(() => (globalThis.fetch = realFetch));
  assert.equal(body.login.uris[0].match, 3);
}

// Two popup-like contexts must merge account patches while one is suspended;
// the second writer must never replace the first writer's latest list.
let accountRows = [{ id: 'a', label: 'A' }];

const accountStorage = {
  async get() { return { accounts: structuredClone(accountRows) }; },
  async set({ accounts }) { await new Promise((resolve) => setTimeout(resolve, 0)); accountRows = structuredClone(accounts); },
};

const oldLocks = globalThis.navigator?.locks;

Object.defineProperty(globalThis.navigator, 'locks', { configurable: true, value: {
  queue: Promise.resolve(),
  request(_name, _options, fn) { const job = this.queue.catch(() => {}).then(fn); this.queue = job.catch(() => {}); return job; },
} });

await Promise.all([
  mutateAccounts(accountStorage, async (rows) => { await new Promise((resolve) => setTimeout(resolve, 2)); return rows.map((a) => ({ ...a, label: 'renamed' })); }),
  mutateAccounts(accountStorage, (rows) => [...rows, { id: 'b', label: 'B' }]),
]);

assert.deepEqual(accountRows, [{ id: 'a', label: 'renamed' }, { id: 'b', label: 'B' }]);

await mutateAccounts(accountStorage, (rows) => rows.filter((a) => a.id !== 'a'));

await mutateAccounts(accountStorage, (rows) => rows.map((a) => a.id === 'a' ? { ...a, persistKey: 'stale' } : a));

assert.ok(!accountRows.some((a) => a.id === 'a'), 'a removed account cannot be resurrected by a stale patch');

if (oldLocks) Object.defineProperty(globalThis.navigator, 'locks', { configurable: true, value: oldLocks });
else delete globalThis.navigator.locks;

const oldChrome = globalThis.chrome;

let fillCalls = 0;

const fillTargets = [];

const requestedFiles = [];

const targetTab = { id: 1, windowId: 2, active: true, url: 'https://example.com/login' };
let foreground = targetTab;
const tabs = { query: async ({ active, lastFocusedWindow }) => active && lastFocusedWindow ? [foreground] : [] };
globalThis.chrome = { tabs, scripting: { executeScript: async ({ target, files, func }) => {
  fillCalls++;
  fillTargets.push(target);
  if (files) { requestedFiles.push(...files); return []; }
  if (target.allFrames) return [
    { frameId: 2, result: { href: 'https://other.example/', score: 200, focused: true, token: 'foreign' } },
    { frameId: 0, result: { href: 'https://example.com/login', score: 20, focused: false, token: 'top' } },
    { frameId: 1, documentId: 'winner', result: { href: 'https://example.com/login', score: 30, focused: true, token: 'frame' } },
  ];
  return [{ result: 'login' }];
} } };

let authorized = false;

assert.equal(await fillTab(targetTab, { uris: ['https://example.com'] }, null, null, async () => authorized), false);

assert.equal(fillCalls, 0, 'fill does not inject before the authorization guard');

authorized = true;

assert.equal(await fillTab(targetTab, { uris: ['https://example.com'] }, null, null, async () => authorized), 'login');

assert.deepEqual(fillTargets, [{ tabId: 1, allFrames: true }, { tabId: 1, allFrames: true }, { tabId: 1, documentIds: ['winner'] }],
  'fill checks every frame and gives the selected matching document the credentials');

const manifest = JSON.parse(await readSource('manifest.json'));

assert.deepEqual(requestedFiles, manifest.content_scripts.find(s => s.all_frames && s.js.includes('autofill/content/inpage.js')).js);

assert.equal(await fillTab(targetTab, { uris: ['https://example.com'] }, null, null, async () => true,
  { frameId: 0, href: 'https://example.com/login' }), 'login');

assert.deepEqual(fillTargets.at(-1), { tabId: 1, frameIds: [0] },
  'manual fill stays in the chosen document even if another matching frame now has focus');

for (const change of [{ id: 2 }, { windowId: 3 }, { active: false }, { url: 'https://example.com/other' }, { pendingUrl: 'https://other.test/' }]) {
  foreground = targetTab;
  const before = fillCalls;
  const result = await fillTab(targetTab, { uris: ['https://example.com'] }, null, null, async () => {
    if (fillCalls === before + 2) foreground = { ...targetTab, ...change };
    return true;
  });
  assert.equal(result, false, 'a switch or navigation after probing cancels the fill');
  assert.equal(fillCalls, before + 2, 'only the scripts and form probe may reach the previous tab');
}
foreground = targetTab;

globalThis.chrome.scripting.executeScript = async ({ files, target }) => {
  if (files) return [];
  assert.equal(target.allFrames, true, 'a downgraded document must never receive the write');
  return [{ frameId: 0, result: { href: 'http://example.com/login', score: 10, focused: true, token: 'form' } }];
};

assert.equal(await fillTab(targetTab, { uris: ['https://example.com'] }, null), false);

globalThis.chrome.scripting.executeScript = async ({ files }) => files ? [] : [{ frameId: 0, documentId: 'top-document', result: null }];

const [topFallback] = await findFillSites({ id: 1, url: 'https://example.com/login' });

assert.equal(topFallback.frameId, 0, 'a top-site entry listed before any form appears stays bound to the top frame');

assert.equal(topFallback.documentId, 'top-document');

const passwordEntry = { uris: ['https://example.com'], username: 'user', password: 'pass' };

const sameUrl = 'https://example.com/login';

const eligibleFrames = [
  { frameId: 0, href: sameUrl, fields: { otp: true } },
  { frameId: 1, href: sameUrl, fields: { password: true } },
];

assert.equal(loginsBySite([passwordEntry], eligibleFrames, null, () => 0).get(passwordEntry)?.frameId, 1,
  'a top-page OTP form must not mask a matching password form in another frame at the same URL');

const httpPage = { frameId: 0, href: 'http://example.com/login' };
const suggestions = loginsBySite([passwordEntry], [httpPage], null, () => 0);
assert.equal(suggestions.get(passwordEntry), httpPage, 'the popup can select an HTTPS login on an HTTP page');

if (oldChrome) globalThis.chrome = oldChrome;
else delete globalThis.chrome;

console.log('offline checks ok');
