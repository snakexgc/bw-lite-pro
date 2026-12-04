import { chinese, makePopup, popupAccount, popupKey, popupList } from './harness.mjs';
import { cipherCredential, encryptPopupField, findButton, passkeyAccount, passkeyItem, pkRequest, popupSummary } from './fixtures.mjs';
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
  local: { accounts: [passkeyAccount], 'acct:c:cipher': { id: 'cipher', type: 1, login: { fido2Credentials: [cipherCredential] } } },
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

assert.equal(passkeyCalls, 1, 'Use invokes passkey signing');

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
