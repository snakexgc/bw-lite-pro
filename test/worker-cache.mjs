import { commandListeners, localStore, sendRuntime, sessionStore } from './worker-fixture.mjs';
import * as bw from '../platform/bitwarden.js';
import assert from 'node:assert/strict';

const accountA = { id: 'a', label: 'A' }, accountB = { id: 'b', label: 'B' };

await localStore.set({ accounts: [accountA, accountB] });

const testVaultKey = new Uint8Array(64), testSessionKey = bw.b64(testVaultKey);

async function seedBackgroundItems(id, entries) {
  const profile = { organizations: [], requireUriChecksums: false };
  const enc = value => value ? bw.encrypt(value, testVaultKey) : null;
  const ciphers = await Promise.all(entries.map(async entry => ({
    id: entry.id, revisionDate: '2026-01-01T00:00:00Z', type: 1, name: await enc(entry.name || entry.id),
    reprompt: entry.reprompt ? 1 : 0, viewPassword: entry.viewPassword, login: { username: await enc(entry.username), password: await enc(entry.password),
      totp: await enc(entry.totp), uris: await Promise.all(entry.uris.map(async (uri, n) => ({ uri: await enc(uri), match: entry.m?.[n] }))) },
  })));
  await localStore.set({ [`${id}:profile`]: profile, [`${id}:ids`]: ciphers.map(c => c.id),
    ...Object.fromEntries(ciphers.map(c => [`${id}:c:${c.id}`, c])) });
  const list = (await bw.listVault({ profile, ciphers }, testVaultKey)).map(i => ({ ...i, a: id }));
  await sessionStore.set({ [`${id}:key`]: testSessionKey, [`${id}:summary8`]: JSON.stringify(list) });
}

await sessionStore.set({ 'a:key': testSessionKey, 'a:summary8': '{bad' });

await seedBackgroundItems('b', [{ id: 'b1', name: 'B', username: 'u', password: 'p', uris: ['https://two.example'] }]);

const menu = await sendRuntime({ bwliteMenu: true }, { tab: { id: 1 }, url: 'https://two.example/login' });

assert.equal(menu[0].username, 'u', 'one corrupt account must not hide another account');

{
  const origin = 'https://login.two.example';
  const savedUri = origin + '/portal/login';
  const target = { tab: { id: 1 }, url: savedUri };
  const entry = { password: 'fixture-password', uris: [savedUri] };
  const recent = { ...entry, id: 'recent', username: 'recent-user' };
  const exact = { ...entry, id: 'wanted', username: 'wanted-user', uris: ['https://unrelated.example/portal', origin + '/portal', savedUri] };
  const suggestions = username => sendRuntime({ bwliteMenu: true, username }, target);
  const choices = async username => (await suggestions(username)).map(i => i.username);
  try {
    const otherLogins = Array.from({ length: 8 }, (_, i) => ({ ...recent, id: `recent-${i}`, username: `other-${i}` }));
    await seedBackgroundItems('b', [recent, ...otherLogins, exact]);
    await localStore.set({ used: { 'b:recent': 100 } });
    assert.equal((await choices())[0], recent.username);
    for (const typed of ['wanted-user', 'WANTED-USER', 'wanted-']) {
      assert.equal((await choices(typed))[0], exact.username, 'the username is ranked before truncating the menu');
    }
    const addresses = [
      { id: 'sibling', uris: ['https://accounts.two.example/portal/login'] },
      { id: 'never', uris: [savedUri, 'https://accounts.two.example'], m: [5, null] },
      { id: 'hostname', uris: ['https://login.two.example:8443/portal/login'] },
      { id: 'origin', uris: [origin + '/port'] },
      { id: 'prefix', uris: [origin + '/portal'] },
      { id: 'path', uris: [savedUri + '?tenant=one'] },
      { id: 'regex', uris: ['^https://login\\.two\\.example/portal/login$'], m: [4] },
    ];
    await seedBackgroundItems('b', [...addresses.map(a => ({ ...entry, ...a, username: a.id })), exact]);
    await localStore.set({ autoFillMatch: 'hostPath', used: { 'b:sibling': 10, 'b:origin': 9 } });
    assert.deepEqual(await choices(), ['wanted-user', 'path', 'regex']);
    await localStore.set({ autoFillMatch: 'host' });
    assert.deepEqual(await choices(), ['wanted-user', 'path', 'prefix', 'origin', 'regex']);
    assert.equal(await sendRuntime({ bwliteFillKey: 'b:sibling' }, target), null, 'a sibling cannot be filled from a stale menu');
    await localStore.set({ autoFillMatch: 'hostname' });
    assert.deepEqual(await choices(), ['wanted-user', 'path', 'prefix', 'origin', 'hostname', 'regex']);
    await localStore.set({ autoFillMatch: 'domain' });
    assert.deepEqual(await choices(), ['wanted-user', 'path', 'prefix', 'origin', 'hostname', 'sibling', 'never', 'regex']);
    const byUsername = new Map((await suggestions()).map(({ username, uri }) => [username, uri]));
    assert.equal(byUsername.get('wanted-user'), savedUri);
    assert.equal(byUsername.get('path'), savedUri + '?tenant=one');
    assert.equal(byUsername.get('never'), 'https://accounts.two.example');
    assert.equal(byUsername.get('regex'), addresses.at(-1).uris[0]);
  } finally {
    await localStore.remove(['used', 'autoFillMatch']);
    await seedBackgroundItems('b', [{ id: 'b1', name: 'B', username: 'u', password: 'p', uris: ['https://two.example'] }]);
  }
}

const httpForm = { tab: { id: 1 }, url: 'http://two.example/login' };

const httpChoices = await sendRuntime({ bwliteMenu: true }, httpForm);
assert.deepEqual(httpChoices.map(row => row.k), ['b:b1']);
assert.ok(!Object.hasOwn(httpChoices[0], 'password'));

assert.equal((await sendRuntime({ bwliteFillKey: 'b:b1' }, httpForm)).password, 'p');
assert.equal(await sendRuntime({ bwliteFillKey: 'b:b1', href: 'https://two.example/login' }, httpForm), null,
  'scheme-independent matching does not let a sender claim another origin');
await localStore.remove('used');

assert.equal(bw.allowsFillTransport({ uris: ['http://two.example'] }, httpForm.url), true);

assert.equal(bw.allowsFillTransport({ uris: ['https://TWO.example/path'], m: [3] }, httpForm.url), false);

assert.equal(bw.allowsFillTransport({ uris: ['https://two.example'], m: [5] }, httpForm.url), true);

assert.equal(bw.allowsFillTransport({ uris: ['https://other.example'] }, httpForm.url,
  bw.equivalents([['two.example', 'other.example']])), false);

await localStore.set({ accounts: [accountA, accountB, { id: 'c', label: 'C' }] });

await sessionStore.set({ 'c:summary8': JSON.stringify([{ a: 'c', id: 'c1', name: 'C', username: 'leak', uris: ['https://two.example'] }]) });

const noStaleList = await sendRuntime({ bwliteMenu: true }, { tab: { id: 1 }, url: 'https://two.example/login' });

assert.ok(!noStaleList.some((i) => i.username === 'leak'), 'a list without its session key is never exposed');

await localStore.set({
  'a:eq': [['one.example', 'shared.example']], 'b:eq': [['two.example', 'other.example']],
});

await seedBackgroundItems('a', [{ id: 'a1', name: 'A', username: 'a', password: 'p', uris: ['https://one.example'] }]);

await seedBackgroundItems('b', [{ id: 'b1', name: 'B', username: 'b', password: 'p', uris: ['https://two.example'] }]);

const perAccountMenu = () => sendRuntime({ bwliteMenu: true }, { tab: { id: 1 }, url: 'https://shared.example/login' });
assert.deepEqual(await perAccountMenu(), [], 'equivalent domains do not broaden the default Host rule');
await localStore.set({ autoFillMatch: 'domain' });
assert.deepEqual((await perAccountMenu()).map(i => i.username), ['a'], 'equivalent domains stay scoped to their account');
await localStore.remove('autoFillMatch');

{
  let frameUrl = 'https://one.example/signin';
  const scripted = chrome.scripting.executeScript;
  const query = chrome.tabs.query;
  const openPopup = chrome.action.openPopup;
  let opened = 0;
  chrome.action.openPopup = async () => { opened++; };
  const tab = { id: 7, windowId: 1, active: true, url: 'https://portal.example/' };
  chrome.tabs.query = async () => [tab];
  const targetFrames = [];
  chrome.scripting.executeScript = async ({ target, files, args }) => {
    if (files) return [];
    if (!args) return [{ frameId: 2, documentId: 'embedded', result: [
      { href: frameUrl, focused: true, score: 120, fields: { username: true, password: true } },
    ] }];
    if (target.allFrames) return [{ frameId: 2, documentId: 'embedded', result:
      { href: frameUrl, focused: true, score: 120, token: 'idp-form' } }];
    targetFrames.push({ documentId: target.documentIds?.[0], username: args[2] });
    return [{ result: true }];
  };
  try {
    await commandListeners[0]('autofill', tab);
    assert.deepEqual(targetFrames, [{ documentId: 'embedded', username: 'a' }],
      'the keyboard command discovers a login that matches only the identity-provider frame');
    frameUrl = 'http://one.example/signin';
    await commandListeners[0]('autofill', tab);
    assert.equal(opened, 1, 'the shortcut asks the user to choose before filling HTTPS credentials on HTTP');
    assert.equal(targetFrames.length, 1);
    frameUrl = 'https://another.one.example/signin';
    await commandListeners[0]('autofill', tab);
    assert.equal(targetFrames.length, 1, 'the shortcut refuses sibling hosts by default');
    await localStore.set({ autoFillMatch: 'domain' });
    await commandListeners[0]('autofill', tab);
    assert.equal(targetFrames.length, 2, 'the shortcut uses the selected mode for both discovery and writing');
  } finally {
    chrome.action.openPopup = openPopup;
    chrome.tabs.query = query;
    chrome.scripting.executeScript = scripted;
    await localStore.remove(['used', 'autoFillMatch']);
  }
}

await seedBackgroundItems('b', [{ id: 'b1', name: 'B', username: 'b', password: 'p', totp: 'otpauth://totp/x?secret=JBSWY3DPEHPK3PXP&digits=7', uris: ['https://two.example'] }]);

const badTotpFill = await sendRuntime({ bwliteFillKey: 'b:b1' }, { tab: { id: 1 }, url: 'https://two.example/login' });

assert.equal(badTotpFill.password, 'p', 'bad TOTP does not suppress password fill');

assert.equal(badTotpFill.code, null, 'bad TOTP is omitted from the clipboard payload');

{
  const target = { tab: { id: 1 }, url: 'https://two.example/login' };
  const priorUse = (await localStore.get('used')).used;
  assert.deepEqual(await sendRuntime({ bwliteMenu: true, otp: true }, target), []);
  assert.equal(await sendRuntime({ bwliteFillKey: 'b:b1', otp: true }, target), null);
  const secret = 'JBSWY3DPEHPK3PXP';
  const login = { username: 'alice', password: 'password', totp: secret, uris: [target.url] };
  await seedBackgroundItems('b', [{ ...login, id: 'one' }, { ...login, id: 'limited', viewPassword: false },
    { ...login, id: 'protected', reprompt: true }, { ...login, id: 'other', uris: ['https://unrelated.example'] }]);
  const rows = await sendRuntime({ bwliteMenu: true, otp: true }, target);
  assert.deepEqual(rows.map(r => r.k).sort(), ['b:limited', 'b:one']);
  assert.match(rows.find(r => r.k === 'b:one').code, /^\d{6}$/);
  assert.equal(rows.find(r => r.k === 'b:limited').code, null);
  for (const row of rows) assert.ok(!Object.hasOwn(row, 'password') && !Object.hasOwn(row, 'totp'));
  const selected = await sendRuntime({ bwliteFillKey: 'b:one', otp: true }, target);
  assert.deepEqual(Object.keys(selected), ['code']);
  assert.match(selected.code, /^\d{6}$/);
  const httpRows = await sendRuntime({ bwliteMenu: true, otp: true }, httpForm);
  assert.deepEqual(httpRows.map(row => row.k).sort(), ['b:limited', 'b:one']);
  assert.ok(httpRows.every(row => row.code === null), 'an HTTP page gets no HTTPS code preview on focus');
  assert.match((await sendRuntime({ bwliteFillKey: 'b:one', otp: true }, httpForm)).code, /^\d{6}$/);
  for (const id of ['other', 'protected']) assert.equal(await sendRuntime({ bwliteFillKey: 'b:' + id, otp: true }, target), null);
  await sessionStore.remove('b:key');
  assert.equal(await sendRuntime({ bwliteFillKey: 'b:one', otp: true }, target), null);
  await seedBackgroundItems('b', [{ id: 'b1', name: 'B', username: 'b', password: 'p', uris: ['https://two.example'] }]);
  if (priorUse) await localStore.set({ used: priorUse });
  else await localStore.remove('used');
}

export { seedBackgroundItems, testSessionKey, testVaultKey };
