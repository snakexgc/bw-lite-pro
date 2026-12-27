import { english, makePopup, popupAccount, popupKey, popupList } from './harness.mjs';
import * as bw from '../../platform/bitwarden.js';
import { challenge, cipherCredential, encryptPopupField, findButton, findById, passkeyAccount, passkeyItem, pkRequest, popupSummary, textOf } from './fixtures.mjs';
import assert from 'node:assert/strict';
import { removePendingSave } from '../../vault/pending-saves.js';

const saveBase = {
  kind: 'add', name: 'Website title', username: 'user', password: 'new', origin: 'https://example.com',
  url: 'https://example.com/login', at: Date.now(), tabId: 9,
};

const protectedAccount = { ...popupAccount('protected', 'Work'), kdf: { kdf: 0, kdfIterations: 2 }, lastSync: Date.now() };

const verificationBytes = await bw.stretch(await bw.makeMasterKey('correct', protectedAccount.email, protectedAccount.kdf));

protectedAccount.protectedKey = await bw.encrypt(bw.unb64(popupKey), verificationBytes);

const protectedItem = popupList(protectedAccount.id, { name: 'Mailbox', reprompt: true, uris: [saveBase.url, 'https://mail.example.com'], rev: '1' })[0];

const protectedProfile = { privateKey: 'fixture', requireUriChecksums: false };

const protectedRaw = { id: protectedItem.id, type: 1, revisionDate: '1', reprompt: 1,
  login: { uris: await Promise.all(protectedItem.uris.map(async uri => ({ uri: await encryptPopupField(uri) }))) } };

protectedItem.uriStamp = await bw.uriSourceStamp(protectedRaw, protectedProfile);

const writes = [];

const offerId = 'protected-review';

const protectPopup = ({ derive = bw.makeMasterKey, offerStamp = protectedItem.uriStamp } = {}) => makePopup('', {
  local: { accounts: [protectedAccount], 'protected:profile': protectedProfile, [`protected:c:${protectedItem.id}`]: protectedRaw },
  session: { 'protected:key': popupKey, 'protected:summary8': popupSummary([protectedItem]), saveQueue: [offerId],
    ['save:' + offerId]: { ...saveBase, accountIds: [protectedAccount.id], kind: 'update',
      id: protectedItem.id, a: protectedAccount.id, rev: '1', uriStamp: offerStamp } },
}, { bw: { makeMasterKey: derive }, onRuntime: async ({ bwliteCommitPending: request }) => {
  if (!request) return {};
  assert.equal(request.id, offerId);
  assert.equal(request.server, protectedAccount.server);
  assert.equal(request.protectedKey, protectedAccount.protectedKey);
  assert.ok(!('masterPassword' in request) && !('verificationKey' in request.draft));
  if (request.verificationKey !== bw.b64(verificationBytes)) return { ok: false, error: { messageId: 'wrongMasterPassword' } };
  writes.push([request.draft.accountId, request.draft.name, request.draft.username, request.draft.password, request.draft.url]);
  return { ok: true };
} });

const reviewButtons = popup => findById(popup.app, 'pending-logins').children[1].children;

const selectPending = (popup, key) => reviewButtons(popup).find(button => button.dataset.key === key).onclick();

const openReview = async (popup, key = offerId) => {
  await popup.api.start();
  assert.ok(findById(popup.app, 'search') && !findById(popup.app, 'pending-login'));
  await selectPending(popup, key);
};

const protectedReview = await protectPopup();

await openReview(protectedReview);

const submitReview = popup => findById(popup.app, 'pending-login').listeners.submit({ preventDefault() {} });

assert.equal(findById(protectedReview.app, 'save-name').value, protectedItem.name);

assert.equal(findById(protectedReview.app, 'save-url').value, saveBase.url);

findById(protectedReview.app, 'save-url').value = 'invalid';

await submitReview(protectedReview);

assert.ok(textOf(protectedReview.app).includes(english.invalidLoginUrls.message), 'the captured website needs a valid address for a quick update');

findById(protectedReview.app, 'save-name').value = 'Edited name';

findById(protectedReview.app, 'save-username').value = 'edited user';

findById(protectedReview.app, 'save-password').value = 'edited password';

findById(protectedReview.app, 'save-url').value = 'https://example.com/chosen';

await submitReview(protectedReview);

assert.equal(writes.length, 0, 'a protected update requires the master password before writing');

assert.ok(findButton(protectedReview.app, 'Continue'), 'update displays the master-password challenge');

const verifyMaster = async (popup, value) => {
  const form = popup.app.children[1];
  form.children[0].children[0].value = value;
  await form.listeners.submit({ preventDefault() {} });
};

// Both ceremonies bind user verification to the account selected in the passkey window.
for (const [kind, preference, reprompt] of [['get', 'required', false], ['get', 'discouraged', true],
  ['create', undefined, false], ['create', 'discouraged', true]]) {
  const row = { ...passkeyItem[0], reprompt, passkeys: kind === 'get' ? passkeyItem[0].passkeys : undefined };
  const options = kind === 'get' ? { ...pkRequest.options, userVerification: preference }
    : { challenge, rp: { name: 'Example' }, user: { name: 'user', id: 'dXNlcg' }, authenticatorSelection: { userVerification: preference } };
  const raw = { id: row.id, type: 1, reprompt: reprompt ? 1 : 0, login: { fido2Credentials: kind === 'get' ? [cipherCredential] : [] } };
  const calls = [];
  const request = { ...pkRequest, kind, options };
  let failFirst = kind === 'get' && preference === 'required';
  const newPrompt = () => makePopup('#pk=verified', {
    local: { accounts: [passkeyAccount], 'acct:c:cipher': raw },
    session: { 'acct:key': popupKey, 'acct:summary8': popupSummary([row]), 'pk:verified': request },
  }, { bw: {
    unlock: async value => value === 'correct' ? new Uint8Array(64) : null,
    passkeyGet: async (_p, _o, _origin, verified) => {
      if (failFirst) { failFirst = false; throw new Error('Signing service unavailable'); }
      calls.push(verified);
      return { id: 'verified' };
    },
    passkeyCreate: async (_o, _origin, _rpId, verified) => { calls.push(verified); return { passkey: {}, result: { id: 'verified' } }; },
    saveCipher: async (_server, _key, item) => item ? item.raw : { ...raw, id: 'new-cipher', revisionDate: 'synthetic' },
  } });
  if (kind === 'get' && reprompt) for (const stop of ['cancel', 'lock']) {
    const revoked = await newPrompt();
    await revoked.api.start();
    await findButton(revoked.app, 'Use').onclick();
    if (stop === 'cancel') await findButton(revoked.app, 'Cancel').onclick();
    else await revoked.session.remove('acct:key');
    assert.equal(revoked.closed, true);
    assert.equal(revoked.sent.at(-1)[1].error.name, 'NotAllowedError');
    assert.deepEqual(calls, [], 'cancel or lock before verification never signs');
  }
  const prompt = await newPrompt();
  await prompt.api.start();
  await findButton(prompt.app, kind === 'get' ? 'Use' : reprompt ? 'Save here' : 'Save as new login').onclick();
  await verifyMaster(prompt, 'wrong');
  assert.deepEqual(calls, [], 'a failed password check never authorizes ' + kind);
  if (failFirst) {
    await verifyMaster(prompt, 'correct');
    assert.ok(textOf(prompt.app).includes('Signing service unavailable'), 'continuation errors are visible on the password form');
  }
  await verifyMaster(prompt, 'correct');
  assert.deepEqual(calls, [true], 'the selected ceremony receives actual verification for ' + kind);
  assert.equal(prompt.sent.at(-1)?.[1].result?.id, 'verified');
}

await verifyMaster(protectedReview, 'wrong');

assert.equal(writes.length, 0, 'an incorrect master password cannot update a protected entry');

assert.ok(textOf(protectedReview.app).includes(english.wrongMasterPassword.message));

await verifyMaster(protectedReview, 'correct');

assert.deepEqual(writes, [[protectedAccount.id, 'Edited name', 'edited user', 'edited password', 'https://example.com/chosen']]);

const changedReview = await protectPopup();

await openReview(changedReview);

assert.ok(textOf(changedReview.app).includes('Mailbox') && textOf(changedReview.app).includes('https://mail.example.com'),
  'the user sees the actual vault item and its saved URL before confirming an update');

await submitReview(changedReview);

await changedReview.local.set({ [`protected:c:${protectedItem.id}`]: { ...protectedRaw, revisionDate: '2' } });

await verifyMaster(changedReview, 'correct');

assert.equal(writes.length, 1, 'a revision change during re-verification cancels the pending update');

for (const restriction of [{ viewPassword: false }, { login: { uris: [] } }]) {
  const slot = `protected:c:${protectedItem.id}`;
  const review = await protectPopup({ derive: async (...args) => {
    await review.local.set({ [slot]: { ...protectedRaw, ...restriction } });
    return bw.makeMasterKey(...args);
  } });
  await openReview(review);
  await submitReview(review);
  await verifyMaster(review, 'correct');
  assert.equal(writes.length, 1, 'a collection or URL change with the same revision cancels a write just before dispatch');
}

const staleOffer = await protectPopup({ offerStamp: 'previous-URI-state' });

await openReview(staleOffer);

assert.ok(!findById(staleOffer.app, 'pending-login') && findButton(staleOffer.app, 'Discard'),
  'a stale URL binding cannot be edited or saved and may be discarded');

const readOnlyReview = await protectPopup();

await readOnlyReview.local.set({ [`protected:c:${protectedItem.id}`]: { ...protectedRaw, edit: false } });

await openReview(readOnlyReview);

assert.ok(!findById(readOnlyReview.app, 'pending-login') && textOf(readOnlyReview.app).includes('read-only'));

const lockedReview = await protectPopup();

await openReview(lockedReview);

await submitReview(lockedReview);

const lockedForm = lockedReview.app.children[1];

await lockedReview.session.remove('protected:key');

lockedForm.children[0].children[0].value = 'correct';

await lockedForm.listeners.submit({ preventDefault() {} });

assert.equal(writes.length, 1, 'locking a vault cancels an in-progress master-password check');

const cancelReview = await protectPopup();

await openReview(cancelReview);

await submitReview(cancelReview);

await findButton(cancelReview.app, 'Cancel').onclick();

assert.ok(findById(cancelReview.app, 'pending-login') && writes.length === 1, 'cancelling the challenge returns to review');

let finishUnlock;

const unlockPending = new Promise(resolve => { finishUnlock = resolve; });

const removedReview = await protectPopup({ derive: () => unlockPending });

await openReview(removedReview);

await submitReview(removedReview);

const removedVerification = verifyMaster(removedReview, 'correct');

await removePendingSave(removedReview.session, offerId);

finishUnlock(new Uint8Array(64));

await removedVerification;

assert.ok(!findById(removedReview.app, 'pending-login') && writes.length === 1, 'an offer discarded during verification cannot be written');

const listenerSave = await makePopup('', {
  local: { accounts: [{ ...popupAccount('save'), lastSync: Date.now() }] },
  session: { saveQueue: ['listener', 'next'], 'save:listener': { ...saveBase, accountIds: ['save'], at: Date.now() - 3600e3 },
    'save:next': { ...saveBase, name: 'Second sign-in', accountIds: ['save'] }, 'save:key': popupKey,
    'save:summary8': popupSummary(popupList('save')) },
}, { tabs: [{ id: 99, url: 'https://after-redirect.example/other' }] });

await listenerSave.api.start();

await listenerSave.session.set({ 'unrelated:key': 'still-open' });

assert.ok(findById(listenerSave.app, 'search') && !findById(listenerSave.app, 'pending-login'));

assert.deepEqual(Array.from(reviewButtons(listenerSave), b => b.dataset.key), ['listener', 'next']);

await selectPending(listenerSave, 'next');

assert.equal(findById(listenerSave.app, 'save-name').value, 'Second sign-in', 'any pending login can be selected first');

await findButton(listenerSave.app, 'Back').onclick();

await selectPending(listenerSave, 'listener');

assert.equal(findById(listenerSave.app, 'save-name').value, saveBase.name);

assert.equal(findById(listenerSave.app, 'save-username').value, saveBase.username);

assert.equal(findById(listenerSave.app, 'save-password').type, 'password');

assert.equal(findById(listenerSave.app, 'save-password').value, saveBase.password);

assert.equal(findById(listenerSave.app, 'save-url').value, saveBase.url, 'a prior tab and a later origin leave the sign-in URL intact');

await findButton(listenerSave.app, 'Back').onclick();

assert.ok(findById(listenerSave.app, 'search'), 'pending logins still allow normal vault access');

await selectPending(listenerSave, 'listener');

await findButton(listenerSave.app, 'Discard').onclick();

assert.ok(findById(listenerSave.app, 'search') && !findById(listenerSave.app, 'pending-login'), 'discard returns to the vault');

assert.deepEqual(Array.from(reviewButtons(listenerSave), b => b.dataset.key), ['next']);

await selectPending(listenerSave, 'next');

assert.equal(findById(listenerSave.app, 'save-name').value, 'Second sign-in');

await findButton(listenerSave.app, 'Discard').onclick();

assert.deepEqual(listenerSave.session.data.get('saveQueue'), []);

assert.ok(findById(listenerSave.app, 'search'), 'discarding the last offer returns to the vault');

assert.ok(findById(listenerSave.app, 'pending-logins').hidden, 'the pending bar vanishes when the queue is empty');

const arriving = { ...saveBase, accountIds: ['save'], name: 'New while open' };

await listenerSave.session.set({ 'save:arriving': arriving, saveQueue: ['arriving'] });

assert.ok(!findById(listenerSave.app, 'pending-logins').hidden && findById(listenerSave.app, 'search'));

assert.ok(reviewButtons(listenerSave)[0].ariaLabel.includes(arriving.name), 'a new submission appears without taking the user out of search');

await removePendingSave(listenerSave.session, 'arriving');

assert.equal(listenerSave.parentMessages.length, 0, 'popup reviews keep credentials out of page messages');

// Reopening the toolbar while the previous popup's save is being sent cannot re-edit that request.
const acceptedDraft = { name: 'Reviewed', username: 'user', password: 'new', url: saveBase.url, accountId: 'save' };

const readyOffer = { ...saveBase, accountIds: ['save'], draft: acceptedDraft };

const acceptedOffer = { ...readyOffer, commit: { accountId: 'save' } };

const waitingSave = await makePopup('', { local: { accounts: [{ ...popupAccount('save'), lastSync: Date.now() }] },
  session: { saveQueue: ['submitted'], 'save:submitted': acceptedOffer, 'save:key': popupKey, 'save:summary8': '[]' } },
{ onRuntime: async () => ({ ok: true }) });

await openReview(waitingSave, 'submitted');

assert.ok(!findById(waitingSave.app, 'pending-login') && textOf(waitingSave.app).includes(english.pendingSaveUnconfirmed.message));

assert.ok(!findButton(waitingSave.app, 'Update local vault'), 'an uncertain network result cannot be resubmitted');

await waitingSave.session.set({ 'save:submitted': readyOffer });

await new Promise(resolve => setImmediate(resolve));

assert.equal(findById(waitingSave.app, 'save-name').value, 'Reviewed', 'a definite server rejection restores the submitted fields');

await waitingSave.session.set({ 'save:submitted': { ...readyOffer, commit: { accountId: 'save', raw: { id: 'receipt' } } } });

await new Promise(resolve => setImmediate(resolve));

assert.ok(!findById(waitingSave.app, 'pending-login'));

await findButton(waitingSave.app, 'Update local vault').onclick();

assert.deepEqual(waitingSave.runtimeMessages.at(-1).bwliteCommitPending.draft, acceptedDraft);

await removePendingSave(waitingSave.session, 'submitted');

assert.ok(findById(waitingSave.app, 'search'), 'worker cleanup closes the accepted-state view');

const framedSave = await makePopup('', {}, { framed: true });

await framedSave.api.start();

assert.equal(framedSave.closed, true, 'a web frame cannot render the toolbar');

assert.equal(framedSave.app.children.length, 0);

assert.equal(framedSave.parentMessages.length, 0);
