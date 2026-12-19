import { localStore, sendRuntime, sessionStore } from './worker-fixture.mjs';
import assert from 'node:assert/strict';
import * as bw from '../platform/bitwarden.js';
import { seedBackgroundItems, testSessionKey, testVaultKey } from './worker-cache.mjs';

const autoPage = { tab: { id: 1 }, frameId: 0, url: 'https://two.example/home', origin: 'https://two.example' };

const automatic = (sender, kind = 'login', passwordOnly = false) => sendRuntime({ bwliteAuto: { href: sender.url, kind, passwordOnly } }, sender);

assert.deepEqual(await automatic(autoPage), { username: 'b', password: 'p' });

assert.deepEqual(await automatic(autoPage, 'username'), { username: 'b', password: '' });

{
  const execute = chrome.scripting.executeScript;
  const href = autoPage.url;
  const sender = { ...autoPage, url: autoPage.origin + '/landing', documentId: 'live-document', tab: { id: 1, url: href } };
  const request = { bwliteAuto: { href, kind: 'login' } };
  try {
    chrome.scripting.executeScript = async () => [{ frameId: 0, documentId: sender.documentId, result: href }];
    assert.deepEqual(await sendRuntime(request, sender), { username: 'b', password: 'p' }, 'same-document history changes use the verified current location');
    chrome.scripting.executeScript = async () => [{ frameId: 0, documentId: 'replacement-document', result: href }];
    assert.equal(await sendRuntime(request, sender), null, 'a different document cannot attest the sender URL');
  } finally { chrome.scripting.executeScript = execute; }
}

{
  const slot = 'b:c:b1', raw = localStore.data.get(slot);
  await localStore.set({ [slot]: { ...raw, login: { ...raw.login, autofillOnPageLoad: false } } });
  assert.deepEqual(await automatic(autoPage), { username: 'b', password: 'p' });
  assert.deepEqual(await automatic(autoPage, 'username'), { username: 'b', password: '' });
  await localStore.set({ autoFill: false });
  assert.equal(await automatic(autoPage), null);
  assert.equal(await automatic(autoPage, 'username'), null);
  assert.ok((await sendRuntime({ bwliteMenu: true }, autoPage)).length, 'disabling page-load fill preserves manual login selection');
  await localStore.remove('autoFill');
  await localStore.set({ [slot]: raw });
}

{
  const json = sessionStore.data.get('b:summary8'), accounts = localStore.data.get('accounts');
  await localStore.set({ 'b:index8': await bw.encrypt(json, testVaultKey),
    accounts: accounts.map(a => a.id === 'b' ? { ...a, persistKey: testSessionKey } : a) });
  await sessionStore.remove(['b:summary8', 'b:key']);
  const set = sessionStore.set.bind(sessionStore);
  let refused = 0;
  sessionStore.set = async values => {
    if ('b:summary8' in values) { refused++; throw new Error('Session storage quota exceeded'); }
    return set(values);
  };
  try {
    assert.equal((await automatic(autoPage)).password, 'p', 'a large never-lock vault restores its key and can fill without a session list');
    assert.equal(sessionStore.data.get('b:key'), testSessionKey);
    assert.equal(sessionStore.data.has('b:summary8'), false);
    const attempts = refused;
    assert.ok(attempts > 0);
    assert.equal((await automatic(autoPage)).password, 'p');
    assert.equal(refused, attempts, 'the next fill reuses the worker summary when the session cache is full');
  } finally {
    sessionStore.set = set;
    await localStore.set({ accounts });
    await sessionStore.set({ 'b:summary8': json });
  }
}

{
  const get = localStore.get.bind(localStore);
  const rawReads = [];
  localStore.get = async keys => {
    rawReads.push(...[keys].flat().filter(key => typeof key === 'string' && key.includes(':c:')));
    return get(keys);
  };
  try {
    await sendRuntime({ bwliteMenu: true }, autoPage);
    await automatic(autoPage, 'username');
    assert.deepEqual(rawReads, ['b:c:b1'], 'username delivery verifies only the selected encrypted item');
    assert.equal((await automatic(autoPage)).password, 'p');
    assert.deepEqual([...new Set(rawReads)], ['b:c:b1'], 'quick-fill opens only the selected encrypted login');
    localStore.get = async keys => {
      const result = await get(keys);
      if ([keys].flat().includes('b:c:b1')) await sessionStore.remove('b:key');
      return result;
    };
    assert.equal(await automatic(autoPage), null, 'locking while reading a cipher revokes the pending password');
    localStore.get = get;
    await seedBackgroundItems('b', [{ id: 'b1', name: 'B', username: 'b', password: 'p', uris: ['https://two.example'] }]);
    const accounts = localStore.data.get('accounts');
    try {
      localStore.get = async keys => {
        const result = await get(keys);
        if ([keys].flat().includes('b:c:b1')) localStore.data.set('accounts', accounts.filter(a => a.id !== 'b'));
        return result;
      };
      assert.equal(await automatic(autoPage), null, 'account removal revokes delivery before the storage notification arrives');
    } finally { localStore.data.set('accounts', accounts); }
  } finally {
    localStore.get = get;
    await seedBackgroundItems('b', [{ id: 'b1', name: 'B', username: 'b', password: 'p', uris: ['https://two.example'] }]);
  }
}

{
  const slot = 'pending:1', credential = { username: 'b', password: 'p' };
  const step = { at: Date.now(), frameId: 0, origin: autoPage.origin, username: 'different', registration: false };
  await sessionStore.set({ [slot]: step });
  assert.equal(await automatic(autoPage, 'login', true), null, 'a password-only step must honor the account already submitted');
  assert.deepEqual(await automatic(autoPage), credential, 'a separate complete login form checks its own identity');
  for (const patch of [{ username: 'b' }, { at: Date.now() - 61000 }, { origin: 'https://one.example' }, { frameId: 3 }]) {
    await sessionStore.set({ [slot]: { ...step, ...patch } });
    assert.deepEqual(await automatic(autoPage, 'login', true), credential);
  }
  await sessionStore.set({ [slot]: { ...step, username: 'b', registration: true } });
  assert.equal(await automatic(autoPage, 'login', true), null, 'a password-only registration step must stay empty');
  await sessionStore.remove(slot);
  await sessionStore.set({ 'pending:3': step });
  assert.deepEqual(await automatic(autoPage, 'login', true), credential, 'another tab does not affect this password step');
  await sessionStore.remove('pending:3');

  const set = sessionStore.set.bind(sessionStore);
  let started, release;
  const writing = new Promise(resolve => { started = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  sessionStore.set = async values => {
    if (values[slot]) { started(); await gate; }
    return set(values);
  };
  try {
    const submitted = sendRuntime({ bwliteSubmit: { username: 'different', password: '' } }, autoPage);
    await writing;
    const next = automatic(autoPage, 'login', true);
    await new Promise(resolve => setImmediate(resolve));
    release();
    await submitted;
    assert.equal(await next, null, 'the password lookup waits for the preceding username step to be stored');
  } finally {
    release();
    sessionStore.set = set;
    await sessionStore.remove(slot);
  }
}

assert.equal(await automatic({ ...autoPage, frameId: 1 }), null);

assert.equal(await automatic({ ...autoPage, origin: 'null' }), undefined);

await localStore.set({ autoFill: false });

assert.equal(await automatic(autoPage), null);

await localStore.set({ autoFill: true });

const autoEntry = { id: 'one', username: 'u', password: 'p', uris: ['https://two.example'] };

for (const entries of [[{ ...autoEntry, reprompt: true }], [autoEntry, { ...autoEntry, id: 'two' }],
  [{ ...autoEntry, uris: ['https://login.two.example'] }], [{ ...autoEntry, m: [5] }]]) {
  await seedBackgroundItems('b', entries);
  assert.equal(await automatic(autoPage), null);
}

{
  const saved = 'https://login.example.co.uk:8443/sign-in';
  const entry = { ...autoEntry, uris: [saved] };
  const tabsGet = chrome.tabs.get;
  let url;
  chrome.tabs.get = async id => ({ id, url });
  const attempt = (href, kind) => {
    url = href;
    return automatic({ ...autoPage, url, origin: new URL(url).origin }, kind);
  };
  const samePath = saved + '?return=%2F#form';
  const otherPath = saved + '/other';
  const otherPort = saved.replace(':8443', '');
  const otherSubdomain = saved.replace('login.', 'accounts.');
  try {
    await seedBackgroundItems('b', [entry]);
    for (const [mode, allowed] of Object.entries({
      domain: [true, true, true, true], hostname: [true, true, true, false],
      host: [true, true, false, false], hostPath: [true, false, false, false], invalid: [true, true, false, false],
    })) {
      await localStore.set({ autoFillMatch: mode });
      for (const [i, target] of [samePath, otherPath, otherPort, otherSubdomain].entries()) {
        assert.equal((await attempt(target))?.password, allowed[i] ? 'p' : undefined, `${mode} on ${target}`);
      }
    }
    await localStore.set({ autoFillMatch: 'domain', 'b:eq': [['example.co.uk', 'example.com']] });
    assert.equal(await attempt(saved.replace('example.co.uk', 'unrelated.co.uk')), null);
    assert.equal(await attempt(saved.replace('example.co.uk', 'example.com')), null, 'equivalent domains only apply to manual fill');
    assert.equal(await attempt(saved.replace('https:', 'http:')), null);
    const httpEntry = { ...entry, uris: [saved.replace('https:', 'http:')], m: [3] };
    await seedBackgroundItems('b', [httpEntry]);
    assert.equal(await attempt(httpEntry.uris[0]), null, 'even an exact HTTP match requires user selection on page load');
    assert.equal((await attempt(saved))?.password, 'p', 'an HTTP address also matches the HTTPS login page');
    assert.equal(await attempt(samePath), null, 'Exact keeps the query and fragment significant');
    await seedBackgroundItems('b', [httpEntry, { ...entry, id: 'two' }]);
    assert.equal(await attempt(saved), null, 'matching HTTP and HTTPS accounts require a choice');
    await seedBackgroundItems('b', [{ ...entry, uris: [saved, otherSubdomain], m: [5, 3] }]);
    assert.equal(await attempt(saved), null, 'a different allowed URI does not override Never on the matched address');
    assert.equal(await attempt(otherSubdomain + '?q=1'), null, 'explicit Exact still checks the full URI');
    assert.equal((await attempt(otherSubdomain))?.password, 'p');
    await seedBackgroundItems('b', [entry, { ...entry, id: 'two', uris: [otherSubdomain] }]);
    assert.equal(await attempt(saved), null, 'base-domain mode declines to choose among several logins');
    await localStore.set({ autoFillMatch: 'host' });
    assert.equal((await attempt(saved))?.password, 'p', 'only actual matches count in Host mode');
    await seedBackgroundItems('b', [entry]);
    const get = localStore.get.bind(localStore);
    try {
      for (const kind of ['login', 'username']) {
        await localStore.set({ autoFillMatch: 'domain' });
        localStore.get = async keys => {
          const value = await get(keys);
          if ([keys].flat().includes('b:c:one')) localStore.data.set('autoFillMatch', 'host');
          return value;
        };
        assert.equal(await attempt(otherSubdomain, kind), null, `${kind} delivery respects a narrower preference before notification`);
      }
    } finally { localStore.get = get; }
    await localStore.set({ autoFillMatch: 'domain' });
    await seedBackgroundItems('b', [{ ...entry, uris: ['https://team-one.github.io/sign-in'] }]);
    assert.equal(await attempt('https://team-two.github.io/sign-in'), null, 'private public suffixes do not merge different tenants');
  } finally {
    chrome.tabs.get = tabsGet;
    await localStore.remove(['autoFillMatch', 'b:eq']);
    await seedBackgroundItems('b', [{ ...autoEntry, m: [5] }]);
  }
}

await Promise.all([
  sendRuntime({ bwliteUsed: { a: 'b', id: 'b1' } }, {}),
  sendRuntime({ bwliteUsed: { a: 'b', id: 'b2' } }, {}),
]);

assert.deepEqual(Object.keys((await localStore.get('used')).used).sort(), ['b:b1', 'b:b2']);

export { autoEntry, autoPage };
