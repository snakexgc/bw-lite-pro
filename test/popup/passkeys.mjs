import { chinese, makePopup, popupAccount, popupKey, popupList } from './harness.mjs';
import { challenge, cipherCredential, encryptPopupField, findButton, passkeyAccount, passkeyItem, pkRequest, popupSummary, textOf } from './fixtures.mjs';
import assert from 'node:assert/strict';
import * as bw from '../../platform/bitwarden.js';

const listenerPopup = await makePopup('#pk=handoff', { session: { 'pk:handoff': pkRequest } });

await listenerPopup.api.start();

await listenerPopup.session.set({ 'unrelated:key': 'still-open' });

assert.equal(listenerPopup.closed, false, 'unrelated session writes do not cancel a passkey window');

assert.ok(listenerPopup.api.getPk(), 'passkey hand-off survives an unrelated storage event');

await listenerPopup.session.remove('pk:handoff');

assert.equal(listenerPopup.closed, true, 'deleting the passkey hand-off cancels the window');

assert.equal(listenerPopup.sent.at(-1)[1].bwliteRes, 'request');

let passkeyCalls = 0;

const passkeyPopup = await makePopup('#pk=use', {
  local: { accounts: [passkeyAccount], neverSave: ['example.com'],
    'acct:c:cipher': { id: 'cipher', type: 1, login: { fido2Credentials: [cipherCredential] } } },
  session: {
    'acct:key': popupKey, 'acct:summary8': popupSummary(passkeyItem), 'pk:use': { ...pkRequest, id: 'use-request' },
  },
}, { bw: { passkeyGet: async (credential, _options, _origin, verified) => {
  assert.equal(credential.keyValue, 'test-signing-material');
  assert.equal(verified, false, 'choosing an unlocked credential confirms presence only');
  passkeyCalls++;
  return { id: 'credential-result' };
} } });

await passkeyPopup.api.start();

const chinesePopup = await makePopup('', {}, { catalog: chinese });

await chinesePopup.api.start();

assert.equal(chinesePopup.context.document.documentElement.lang, 'zh-CN');

assert.ok(findButton(chinesePopup.app, '登录'));

assert.equal(chinesePopup.context.t('openWebsite', 'https://example.com/$1'), '在新标签页打开 https://example.com/$1');

await assert.rejects(bw.totp(''), e => chinesePopup.context.errorText(e) === 'TOTP 密钥无效');

assert.equal(chinesePopup.context.errorText(new Error('Server detail')), 'Server detail');

let searchFills = 0;

const imePopup = await makePopup('', {
  local: { accounts: [{ ...popupAccount('acct'), lastSync: Date.now() }],
    'acct:c:acct-item': { id: 'acct-item', type: 1, login: { password: await encryptPopupField('pass') } } },
  session: { 'acct:key': popupKey, 'acct:summary8': popupSummary(popupList('acct', { name: '邮箱' })) },
}, { catalog: chinese, fillTab: async (_, item) => { assert.equal(item.password, 'pass'); searchFills++; return false; } });

await imePopup.api.start();

const imeSearch = imePopup.context.document.getElementById('search');

imeSearch.value = '邮箱';

imeSearch.listeners.input();

await imeSearch.listeners.keydown({ key: 'Enter', isComposing: true });

assert.equal(searchFills, 0, 'confirming an IME candidate keeps the popup open without filling');

await imeSearch.listeners.keydown({ key: 'Enter', isComposing: false });

assert.equal(searchFills, 1, 'Enter after composition fills the selected match');

const useButton = findButton(passkeyPopup.app, 'Use');

assert.ok(useButton?.onclick, 'passkey view renders the real Use handler');

await useButton.onclick({ isTrusted: true });

assert.equal(passkeyCalls, 1, 'suppressing save prompts does not prevent signing with an existing passkey');

assert.equal(passkeyPopup.sent.at(-1)[1].bwliteRes, 'use-request', 'passkey Use answers the originating request');

assert.deepEqual(passkeyPopup.sent.at(-1)[1].result, { id: 'credential-result' });

const inlineRequest = { ...pkRequest, options: { ...pkRequest.options, userVerification: 'required' },
  contextId: 'document', frameId: 0, selection: { account: 'acct', cipher: 'cipher', credential: 'b64.AAEC', userPresent: true } };
const inlineVerification = await makePopup('#pk=inline', {
  local: { accounts: [passkeyAccount], 'acct:c:cipher': { id: 'cipher', type: 1, login: { fido2Credentials: [cipherCredential] } } },
  session: { 'acct:key': popupKey, 'acct:summary8': popupSummary(passkeyItem), 'pk:inline': inlineRequest },
});
await inlineVerification.api.start();
assert.ok(findButton(inlineVerification.app, 'Continue'), 'inline selection goes directly to user verification');
assert.equal(findButton(inlineVerification.app, 'Use'), null);
assert.ok(!inlineVerification.sent.some(([, message]) => message.result), 'selection alone cannot satisfy required user verification');

const expiryPk = await makePopup('#pk=expiry', { session: { 'pk:expiry': { ...pkRequest, id: 'expiry-request', expires: Date.now() + 20 } } });

await expiryPk.api.start();

await new Promise((resolve) => setTimeout(resolve, 40));

assert.equal(expiryPk.closed, true, 'a passkey window closes at its deadline');

assert.equal(expiryPk.sent.at(-1)[1].error.name, 'NotAllowedError', 'the page hears the timeout');

assert.equal(JSON.stringify(expiryPk.sent.at(-1)[2]), '{"frameId":0}','no documentId means no documentId option (Firefox < 153)');

// A create excluded by a bw lite+ passkey still offers the security key; a locked second vault offers unlock.
const excludePk = await makePopup('#pk=exclude', {
  local: { accounts: [passkeyAccount, popupAccount('locked')] },
  session: { 'acct:key': popupKey, 'acct:summary8': popupSummary(passkeyItem), 'pk:exclude': { ...pkRequest, kind: 'create',
    options: { challenge: 'c', rp: { name: 'x' }, user: { id: 'dQ', name: 'u', displayName: 'User' }, pubKeyCredParams: [],
      excludeCredentials: [{ id: bw.b64u(bw.credIdBytes('b64.AAEC')), type: 'public-key' }] } } },
});

await excludePk.api.start();

assert.ok(!excludePk.closed && findButton(excludePk.app, 'Use device or security key'), 'an excluded create is not auto-answered');

assert.equal(findButton(excludePk.app, 'Save as new login'), null, 'an excluded create offers no save');

assert.ok(findButton(excludePk.app, '1 locked'), 'a locked vault can be unlocked from the passkey window');

// The same site can have another passkey that the server did not allow for this account.
for (const scenario of ['different-id', 'revision-failed', 'sync-failed', 'locked-vault', 'stale-selection']) {
  const lastSync = Date.now(), accounts = [{ ...passkeyAccount, lastSync }];
  if (scenario === 'locked-vault') accounts.push(popupAccount('locked'));
  const request = { ...pkRequest, checkVaults: true, options: { ...pkRequest.options,
    allowCredentials: [{ type: 'public-key', id: 'AQID', transports: ['internal', 'hybrid'] }] } };
  if (scenario === 'stale-selection') request.selection = { account: 'acct', cipher: 'removed', credential: 'b64.AQID' };
  const target = await makePopup('#pk=miss', {
    local: { accounts, 'acct:ids': ['cipher'], 'acct:c:cipher': { id: 'cipher', type: 1, login: { fido2Credentials: [cipherCredential] } } },
    session: { 'acct:key': popupKey, 'acct:summary8': popupSummary(passkeyItem), 'pk:miss': request },
  }, { bw: { api: async (_, path) => {
    if (scenario === 'revision-failed' || path === '/sync') throw new Error('private server detail');
    return scenario === 'sync-failed' ? lastSync + 1 : lastSync;
  } } });
  await target.api.start();
  if (scenario === 'stale-selection') {
    assert.equal(target.sent.at(-1)[1].fallback, true, 'the pending browser autofill provider remains available');
    continue;
  }
  assert.equal(target.closed, false, scenario);
  assert.equal(target.sent.length, 0, 'the browser must wait for an explicit choice');
  assert.equal(findButton(target.app, 'Use'), null, 'a passkey outside allowCredentials cannot be used');
  assert.equal(!!findButton(target.app, '1 locked'), scenario === 'locked-vault');
  const message = textOf(target.app);
  assert.match(message, /example\.com/);
  assert.equal(message.includes('Vault sync failed'), scenario.endsWith('-failed'), scenario);
  assert.doesNotMatch(message, /private server detail/);
  const fallback = scenario === 'different-id';
  await findButton(target.app, fallback ? 'Use device or security key' : 'Cancel').onclick();
  assert.equal(target.closed, true);
  assert.equal(target.sent.length, 1);
  const reply = target.sent[0][1];
  assert.equal(reply.fallback === true, fallback);
  if (!fallback) assert.equal(reply.error.name, 'NotAllowedError');
}

// An actual encrypted create + update, including interrupted writes. A
// credential must never be returned until the second write is confirmed.
for (const scenario of ['success', 'lost-post', 'lost-put', 'locked', 'mismatched', 'never-save']) {
  const target = await makePopup('#pk=fresh', {
    local: { accounts: [passkeyAccount] },
    session: { 'acct:key': popupKey, 'acct:summary8': '[]', 'pk:fresh': { ...pkRequest, kind: 'create', loginUrl: 'https://example.com/join', options: {
      challenge, rp: { name: 'Example' }, user: { id: 'dQ', name: 'test', displayName: 'Test' },
      authenticatorSelection: { userVerification: 'discouraged' }, pubKeyCredParams: [{ alg: -7 }],
    } } },
  });
  await target.api.start();
  const realFetch = globalThis.fetch, calls = [];
  const id = crypto.randomUUID(), revisionDate = '2026-01-15T12:15:18.541Z';
  const create = findButton(target.app, 'Save as new login');
  try {
    globalThis.fetch = async (url, options) => {
      const body = JSON.parse(options.body);
      calls.push({ path: new URL(url).pathname, method: options.method, body });
      if (scenario === 'lost-post' || (scenario === 'lost-put' && calls.length === 2)) throw new TypeError('offline');
      if (scenario === 'locked') await target.session.remove('acct:key');
      if (scenario === 'mismatched') body.login.username = null;
      return Response.json({ ...body, id, creationDate: revisionDate, revisionDate, edit: true });
    };
    if (scenario === 'never-save') await target.local.set({ neverSave: ['example.com'] });
    await create.onclick();
    if (scenario === 'never-save') {
      assert.deepEqual(calls, [], 'a new save exclusion prevents creating a passkey');
      assert.equal(target.sent.at(-1)[1].error.name, 'NotAllowedError');
      continue;
    }
    const second = scenario === 'success' || scenario === 'lost-put';
    const expected = [['POST', '/api/ciphers']];
    if (second) expected.push(['PUT', '/api/ciphers/' + id]);
    assert.deepEqual(calls.map(c => [c.method, c.path]), expected, scenario);
    assert.equal(calls[0].body.login.fido2Credentials, undefined);
    if (second) {
      assert.equal(calls[1].body.login.fido2Credentials.length, 1);
      assert.equal(calls[1].body.lastKnownRevisionDate, '2026-01-15T12:15:18Z');
      const slot = 'acct:c:' + id;
      const saved = (await target.local.get(slot))[slot];
      assert.equal(!!saved?.login?.fido2Credentials?.length, scenario === 'success');
      const login = await bw.decryptLogin(saved, {}, bw.unb64(popupKey), 'review');
      assert.deepEqual(login.uris, ['https://example.com/join']);
    }
    assert.equal(!!target.sent.at(-1)?.[1].result, scenario === 'success');
    if (!target.closed) {
      await create.onclick();
      assert.equal(calls.length, expected.length, scenario + ' must not replay an ambiguous write');
      await target.session.remove('pk:fresh');
    }
  } finally { globalThis.fetch = realFetch; }
}

// A positive counter on a different candidate also requires a revision check,
// before asking the user which credential to use. Never put counters in the list.
for (const scenario of ['zero', 'mixed', 'selected-zero', 'selected-count', 'missing', 'stale-create', 'recent-create']) {
  const create = scenario.endsWith('create');
  const lastSync = Date.now() - (scenario === 'stale-create' ? 31 * 60e3 : 1000);
  const items = scenario === 'missing' ? [] : [...passkeyItem, { ...passkeyItem[0], id: 'another' }];
  const local = { accounts: [{ ...passkeyAccount, lastSync }], 'acct:ids': items.map(i => i.id) };
  for (const { id } of items) {
    const counter = await encryptPopupField(['mixed', 'selected-zero', 'selected-count'].includes(scenario) && id === 'another' ? '7' : '0');
    local['acct:c:' + id] = { id, type: 1, login: { fido2Credentials: [{ ...cipherCredential, counter }] } };
  }
  const calls = [];
  const target = await makePopup('#pk=precheck', { local, session: {
    'acct:key': popupKey, 'acct:summary8': popupSummary(items), 'pk:precheck': { ...pkRequest, checkVaults: true,
      ...(scenario.startsWith('selected-') && { selection: { account: 'acct', cipher: scenario === 'selected-zero' ? 'cipher' : 'another', credential: 'b64.AAEC' } }),
      ...(create && { kind: 'create', options: { challenge, rp: { name: 'Example' }, user: { name: 'user' } } }) },
  } }, { bw: { api: async (_, path) => { calls.push(path); return lastSync; } } });
  await target.api.start();
  assert.deepEqual(calls, ['zero', 'selected-zero', 'recent-create'].includes(scenario) ? [] : ['/accounts/revision-date'], scenario);
  if (scenario === 'mixed') assert.ok(target.api.getPk()?.checkedAccounts?.has('acct'));
  if (scenario === 'missing') {
    assert.equal(target.sent.length, 0);
    assert.ok(findButton(target.app, 'Use device or security key'));
    assert.match(textOf(target.app), /No passkey matches this sign-in request from example\.com/);
  }
  await target.session.remove('pk:precheck');
}

// The vault PUT must succeed before a positive-counter credential can sign.
for (const fail of [false, true]) {
  const id = crypto.randomUUID(), date = '2026-01-01T00:00:00Z', calls = [], lastSync = Date.now();
  const item = { ...passkeyItem[0], id, rev: date };
  const credential = { ...cipherCredential, counter: await encryptPopupField('7'), keyType: await encryptPopupField('public-key'),
    keyAlgorithm: await encryptPopupField('ECDSA'), keyCurve: await encryptPopupField('P-256'), creationDate: date };
  const raw = { id, type: 1, revisionDate: date, creationDate: date, name: await encryptPopupField('Login'),
    login: { username: await encryptPopupField('user'), fido2Credentials: [credential] } };
  const target = await makePopup('#pk=count', {
    local: { accounts: [{ ...passkeyAccount, lastSync }], 'acct:ids': [id], ['acct:c:' + id]: raw },
    session: { 'acct:key': popupKey, 'acct:summary8': popupSummary([item]), 'pk:count': { ...pkRequest, checkVaults: true } },
  }, { bw: { api: async (_, path) => { calls.push(path); return lastSync; },
    passkeyGet: async selected => { calls.push('sign'); assert.equal(selected.counter, '8'); return { id: 'signed' }; } } });
  const previous = globalThis.fetch;
  try {
    globalThis.fetch = async (url, options) => {
      assert.equal(new URL(url).pathname, '/api/ciphers/' + id);
      calls.push(options.method);
      if (fail) return new Response(null, { status: 403 });
      return Response.json({ ...raw, ...JSON.parse(options.body), edit: true });
    };
    await target.api.start();
    await findButton(target.app, 'Use').onclick();
    assert.deepEqual(calls, ['/accounts/revision-date', 'PUT', ...(fail ? [] : ['sign'])]);
    assert.equal(!!target.sent.at(-1)?.[1].result, !fail);
    await target.session.remove('pk:count');
  } finally { globalThis.fetch = previous; }
}
