import { makePopup, popupAccount, popupKey, popupList } from './harness.mjs';
import { encryptPopupField, findById, popupSummary } from './fixtures.mjs';
import assert from 'node:assert/strict';
import { accessFixture } from '../auth-fixtures.mjs';

// Logging in to a vault that is already added (master password changed elsewhere) updates it in place.
const loginCalls = [];

let expireTrust = false, revokeDuringLogin = false;

const reloginPopup = await makePopup('', { local: { accounts: [{ ...popupAccount('acct', 'Vault'), protectedKey: 'old-pk', twoFactorToken: 'legacy' }], deviceId: 'dev' } }, { bw: {
  login: async (...args) => {
    loginCalls.push(args);
    if (!args[4] && (!args[5] || expireTrust)) {
      expireTrust = false;
      throw Object.assign(new Error('Two-step login'), { methods: ['2fa'] });
    }
    if (args[5] && revokeDuringLogin) {
      const { accounts } = await reloginPopup.local.get('accounts');
      await reloginPopup.local.set({ accounts: accounts.map(a => ({ ...a, rememberedTwoFactorToken: null })) });
    }
    return { kdf: { kdf: 0, kdfIterations: 1 }, protectedKey: 'new-pk', userKey: new Uint8Array(64),
      tokens: { access: accessFixture(args[1]), refresh: 'r', expires: Date.now() + 3600e3 }, twoFactorToken: args[4] ? 'remember-me' : revokeDuringLogin ? 'rotated' : undefined };
  },
  api: async () => ({ ciphers: [], profile: {}, domains: {} }) } });

const relogin = async (optIn = false) => {
  reloginPopup.api.loginView();
  const form = reloginPopup.app.children[1];
  form.children[1].children[0].value = 'ACCT@example.com';
  form.children[2].children[0].value = 'new password';
  await form.listeners.submit({ preventDefault() {} });
  if (!findById(reloginPopup.app, 'search')) {
    assert.equal(findById(reloginPopup.app, 'remember-two-factor').checked, false);
    findById(reloginPopup.app, 'remember-two-factor').checked = optIn;
    const code = findById(reloginPopup.app, 'login-code');
    let submissions = 0;
    form.requestSubmit = () => submissions++;
    const paste = (isTrusted, text) => code.listeners.paste({ isTrusted, clipboardData: { getData: () => text }, preventDefault() {} });
    paste(false, '000123');
    paste(true, '  ');
    assert.equal(submissions, 0, 'ignore synthetic events and empty clipboard text');
    paste(true, '  0Ab12  ');
    assert.equal(submissions, 1, 'a real nonempty paste requests submission without enforcing a particular code shape');
    assert.equal(code.value, '0Ab12');
    code.value = '123456';
    await form.listeners.submit({ preventDefault() {} });
  }
  for (let i = 0; i < 50 && !findById(reloginPopup.app, 'search'); i++) await new Promise((r) => setTimeout(r, 5));
};

await reloginPopup.api.start();

await relogin();

assert.equal(loginCalls[0][5], undefined, 'legacy trust issued without consent is discarded');

assert.equal((await reloginPopup.local.get('accounts')).accounts[0].rememberedTwoFactorToken, undefined, 'an unsolicited token is discarded');

await relogin(true);

await relogin();

const [patched, ...added] = (await reloginPopup.local.get('accounts')).accounts;

assert.equal(added.length, 0, 'logging in to an added vault does not add it twice');

assert.deepEqual([patched.id, patched.label, patched.protectedKey, patched.rememberedTwoFactorToken], ['acct', 'Vault', 'new-pk', 'remember-me']);

assert.equal(loginCalls.at(-1)[5], 'remember-me', 'the next login uses the explicitly remembered device');

assert.equal(reloginPopup.session.data.get('acct:key'), popupKey, 'the vault opens with the new key');

expireTrust = true;

await relogin();

assert.equal(loginCalls.at(-1)[5], null, 'a repeated challenge retires the expired token before the next OTP attempt');

assert.equal((await reloginPopup.local.get('accounts')).accounts[0].rememberedTwoFactorToken, null);

await relogin(true);

revokeDuringLogin = true;

await relogin();

assert.equal((await reloginPopup.local.get('accounts')).accounts[0].rememberedTwoFactorToken, null, 'token rotation cannot reverse a concurrent local revocation');

// A failed identity check must happen before persisting credentials or starting
// a sync. Use only synthetic unsigned payloads for these local comparisons.
const fixtureJwt = sub => 'a.' + Buffer.from(JSON.stringify({ sub })).toString('base64url') + '.b';
for (const [server, previous, next, replacement] of [
  ['https://vault.bitwarden.com', null, 'opaque'],
  ['https://vault.bitwarden.eu', null, fixtureJwt('')],
  ['https://vault.bitwarden-gov.com', null, fixtureJwt(42)],
  ['https://vault.example', null, 'opaque'],
  ['https://vault.example', 'first', 'opaque'],
  ['https://vault.example', 'first', fixtureJwt('second')],
  ['https://vault.example', 'first', fixtureJwt('first'), 'second'],
]) {
  let reads = 0;
  const account = { ...popupAccount('subject'), server, protectedKey: 'first', tokens: { access: fixtureJwt(previous) } };
  const accounts = previous ? [account] : [];
  const newKey = new Uint8Array(64).fill(4);
  const ctx = await makePopup('', { local: { accounts, deviceId: 'fixture' } }, { bw: {
    login: async () => {
      if (replacement) await ctx.local.set({ accounts: [{ ...account, tokens: { access: fixtureJwt(replacement) } }] });
      return { userKey: newKey, tokens: { access: next }, protectedKey: 'replacement' };
    },
    api: async () => { reads++; return {}; },
  } });
  await ctx.api.start();
  ctx.api.loginView();
  const form = ctx.app.children[1];
  form.children[0].children[0].value = server;
  form.children[1].children[0].value = account.email;
  form.children[2].children[0].value = 'synthetic';
  await form.listeners.submit({ preventDefault() {} });
  assert.equal(reads, 0);
  assert.ok(newKey.every(byte => byte === 0));
  const stored = (await ctx.local.get('accounts')).accounts;
  assert.equal(stored.length, accounts.length);
  if (previous) {
    assert.ok(stored[0].tokens.access === fixtureJwt(replacement || previous));
    assert.equal(stored[0].protectedKey, 'first');
  }
  assert.equal(ctx.session.data.has('subject:key'), false);
}

{
  const account = { ...popupAccount('retained'), server: 'https://vault.bitwarden.com',
    protectedKey: 'first', tokens: { access: fixtureJwt('retained') } };
  const ctx = await makePopup('', { local: { accounts: [account] } });
  const refreshed = fixtureJwt('retained').replace(/\.b$/, '.c');
  await ctx.api.setKey(account, new Uint8Array(64), { protectedKey: 'next', tokens: { access: refreshed } });
  const [stored] = (await ctx.local.get('accounts')).accounts;
  assert.equal(stored.protectedKey, 'next');
  assert.ok(stored.tokens.access === refreshed);
}

// Re-prompt logins ask for the master password before the password is copied; a policy-hidden password has no copy button.
const buttonsOf = (node, text) => [...(node?.tagName === 'BUTTON' && node.textContent === text ? [node] : []), ...(node?.children || []).flatMap((c) => buttonsOf(c, text))];

const rpItems = [{ ...popupList('rp')[0], id: 'r', username: 'ruser', reprompt: true }, { ...popupList('rp')[0], id: 'v', username: 'vuser', viewPassword: false }];

const rpPopup = await makePopup('', { local: { accounts: [{ ...popupAccount('rp'), lastSync: Date.now() }],
  'rp:c:r': { type: 1, id: 'r', reprompt: 1, login: { password: await encryptPopupField('pass') } } },
  session: { 'rp:key': popupKey, 'rp:summary8': popupSummary(rpItems) } },
  { bw: { unlock: async (pw) => new Uint8Array(64).fill(pw === 'right' ? 0 : 1) } });

await rpPopup.api.start();

const copied = [];

rpPopup.context.navigator.clipboard.writeText = async (t) => { copied.push(t); };

const rpSearch = rpPopup.context.document.getElementById('search');

rpSearch.value = 'vuser';

rpSearch.listeners.input();

assert.equal(buttonsOf(rpPopup.app, 'pass').length, 0, 'viewPassword: false hides the copy button');

rpSearch.value = 'ruser';

rpSearch.listeners.input();

const passButtons = buttonsOf(rpPopup.app, 'pass');

assert.equal(passButtons.length, 1);

passButtons[0].onclick({ currentTarget: passButtons[0] });

const rpForm = rpPopup.app.children[1];

for (const pw of ['wrong', 'right']) {
  rpForm.children[0].children[0].value = pw;
  await rpForm.listeners.submit({ preventDefault() {} });
  assert.deepEqual(copied, pw === 'right' ? ['pass'] : [], `copies only after the right master password (${pw})`);
}

// A lock in a second popup revokes a password read already in flight.
let startedRead, finishRead;

const readingPassword = new Promise(resolve => { startedRead = resolve; });

const racePopup = await makePopup('', {
  local: { accounts: [{ ...popupAccount('race'), lastSync: Date.now() }] },
  session: { 'race:key': popupKey, 'race:summary8': popupSummary(popupList('race')) },
}, { readVaultItem: async (_local, _summary, _key, purpose) => {
  assert.equal(purpose, 'password');
  startedRead();
  return new Promise(resolve => { finishRead = resolve; });
} });

await racePopup.api.start();

const staleCopies = [];

racePopup.context.navigator.clipboard.writeText = async text => staleCopies.push(text);

const raceButton = buttonsOf(racePopup.app, 'pass')[0];

const copyingFromClosedVault = raceButton.onclick({ currentTarget: raceButton });

await readingPassword;

await racePopup.session.remove('race:key');

finishRead({ password: 'stale password' });

await copyingFromClosedVault;

assert.deepEqual(staleCopies, [], 'a late decrypt cannot write to clipboard after lock');

console.log('Popup module, storage, account and credential checks passed');
