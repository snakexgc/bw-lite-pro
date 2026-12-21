import { createdWindows, expectReminderMotion, iconFrames, sendRuntime, sessionStore, tabRemovals, tabUpdates, windowFocusEvents } from './worker-fixture.mjs';
import { seedBackgroundItems } from './worker-cache.mjs';
import assert from 'node:assert/strict';
import { removePendingSave } from '../vault/pending-saves.js';
import { autoEntry, autoPage } from './worker-autofill.mjs';

const queue = () => sessionStore.data.get('saveQueue') || [];

const captureNew = async (data, sender, href) => {
  const existing = new Set(queue());
  await sendRuntime({ bwliteSubmit: data, href }, sender);
  return queue().find(id => !existing.has(id)) || null;
};

await captureNew({ username: 'alice', password: '' }, { tab: { id: 7 }, url: 'https://one.example/login' });

await seedBackgroundItems('b', [{ id: 'b1', name: 'B', username: 'bob', password: 'old', uris: ['https://two.example'] }]);

const offerKey = await captureNew({ username: '', password: 'secret', title: 'Member sign-in' },
  { tab: { id: 7 }, url: 'https://two.example/login?token=private#access' });

const offerRecord = sessionStore.data.get('save:' + offerKey);

assert.equal(offerRecord.username, 'bob', 'a previous origin username must not leak into the offer');

assert.equal(offerRecord.url, 'https://two.example/login', 'the login path survives without URL secrets');

const windowCount = createdWindows.length;

for (const fn of tabUpdates) await fn(7, { url: 'https://different.test/done' }, { id: 7, url: 'https://different.test/done' });

assert.ok(queue().includes(offerKey), 'cross-site navigation preserves the draft in the toolbar');

for (const fn of tabRemovals) await fn(7);

assert.ok(sessionStore.data.has('save:' + offerKey), 'closing the login tab preserves the toolbar review');

const untrusted = { tab: { id: 7 }, frameId: 0, url: 'https://two.example/home' };

assert.equal(await sendRuntime({ bwliteBarReady: true }, untrusted), undefined);

await sendRuntime({ bwliteSaveOpen: offerKey }, untrusted);

await sendRuntime({ bwliteBarDismiss: offerKey }, untrusted);

const edit = { name: 'Bad draft', username: '', password: 'replacement', url: 'https://other.example' };

await sendRuntime({ bwlitePendingDraft: { id: offerKey, draft: edit } }, untrusted);

assert.equal(await sendRuntime({ bwliteCommitPending: { id: offerKey, draft: edit } }, untrusted), undefined);

assert.ok(queue().includes(offerKey));

assert.equal(sessionStore.data.get('save:' + offerKey).draft, undefined, 'a page cannot edit a queued credential');

assert.equal(createdWindows.length, windowCount, 'saving a login opens no separate window');

await expectReminderMotion('a pending login keeps animating when a visible browser window reports no OS focus');

// Some platforms briefly report no focused browser window when switching windows.
// Losing or missing the subsequent notification must not freeze the alert on yellow.
for (const fn of windowFocusEvents) { fn(11); fn(-1); }

await expectReminderMotion('a missing follow-up focus event cannot stop the unread reminder');

for (const fn of windowFocusEvents) { fn(11); fn(-1); fn(22); }

await expectReminderMotion('the same unread login animates after switching browser windows');

const toolbarDocument = { id: chrome.runtime.id, frameId: 0, documentId: 'real-toolbar', url: chrome.runtime.getURL(chrome.runtime.getManifest().action.default_popup) };

chrome.runtime.getContexts = async ({ contextTypes, documentIds }) =>
  contextTypes.includes('POPUP') && documentIds.includes('real-toolbar') ? [{ contextType: 'POPUP' }] : [];

const openedReview = sender => sendRuntime({ bwliteReviewOpened: true }, sender);

assert.equal(await openedReview(untrusted), null);

assert.equal(await openedReview({ ...toolbarDocument, tab: { id: 4 } }), null);

assert.equal(await openedReview({ ...toolbarDocument, documentId: 'not-a-popup' }), null);

assert.equal(await openedReview({ ...toolbarDocument, url: toolbarDocument.url + '#pk=approval' }), null);

assert.equal(sessionStore.data.get('seenSaveIds'), undefined);

assert.equal((await openedReview(toolbarDocument)).ok, true);

assert.deepEqual(sessionStore.data.get('seenSaveIds'), [offerKey]);

assert.deepEqual(queue(), [offerKey], 'opening the toolbar acknowledges the alert while preserving the review');

assert.equal(iconFrames.at(-1)[16], '/icons/16.png');

const acknowledgedFrames = iconFrames.length;

for (const fn of windowFocusEvents) { fn(-1); fn(11); }

await new Promise(resolve => setTimeout(resolve, 1200));

assert.equal(iconFrames.length, acknowledgedFrames, 'focus changes cannot re-arm an acknowledged login');

await captureNew({ username: 'carol', password: '' }, { tab: { id: 7 }, url: 'https://login.two.example/' });

assert.equal(sessionStore.data.get('pending:7')?.username, 'carol', 'the username step outlives the service worker');

const subKey = await captureNew({ username: '', password: 'pw2', title: 'Carol’s website' },
  { tab: { id: 7 }, url: 'https://login.two.example/password' });

const splitOffer = sessionStore.data.get('save:' + subKey);

assert.deepEqual([splitOffer.name, splitOffer.username, splitOffer.origin], ['Carol’s website', 'carol', 'https://login.two.example']);

assert.deepEqual(queue(), [offerKey, subKey], 'unrelated submissions queue independently in capture order');

assert.equal(await captureNew({ username: 'carol', password: 'pw2' }, { tab: { id: 7 }, url: splitOffer.url }), null,
  'repeating an identical submission leaves the pending review intact');

assert.ok(iconFrames.some(frame => frame[16] === '/icons/save-16.png'), 'a captured login highlights the toolbar icon');

assert.equal(iconFrames.at(-1)[16], '/icons/save-16.png', 'a later submission re-arms a previously acknowledged alert');

const retryKey = await captureNew({ username: 'carol', password: 'corrected' }, { tab: { id: 8 }, url: splitOffer.url });
assert.deepEqual(queue(), [offerKey, retryKey], 'retrying a login replaces the previous password even across tabs');
assert.equal(sessionStore.data.has('save:' + subKey), false);
assert.equal(sessionStore.data.get('save:' + retryKey).password, 'corrected');

const retryUrl = 'https://login.two.example/retry';
const latestKey = await captureNew({ username: 'carol', password: 'latest', title: 'Retry' }, { tab: { id: 8 }, url: retryUrl });
assert.deepEqual(queue(), [offerKey, latestKey], 'different login paths on the same origin share one review');
const latest = sessionStore.data.get('save:' + latestKey);
assert.deepEqual([latest.name, latest.url, latest.password], ['Retry', retryUrl, 'latest']);

await removePendingSave(sessionStore, offerKey);

await removePendingSave(sessionStore, latestKey);

const changeUrl = 'https://two.example/settings/reset-password';

await seedBackgroundItems('b', [{ ...autoEntry, uris: [changeUrl], m: [3] }]);

const spaChange = await captureNew({ username: autoEntry.username, previousPassword: autoEntry.password, password: 'replacement' },
  autoPage, changeUrl);

assert.equal(sessionStore.data.get('save:' + spaChange)?.kind, 'update');

assert.equal(sessionStore.data.get('save:' + spaChange)?.url, changeUrl);

await removePendingSave(sessionStore, spaChange);

await seedBackgroundItems('b', [autoEntry, { ...autoEntry, id: 'two', username: 'second', password: 'old2' }]);

const saveSender = { ...autoPage, tab: { id: 10 } };

const submit = data => captureNew(data, saveSender);

const changeKey = await submit({ username: '', previousPassword: 'old2', password: 'replacement' });

assert.equal(sessionStore.data.get('save:' + changeKey).id, 'two', 'the old password disambiguates a change');

assert.equal(sessionStore.data.get('save:' + changeKey).previousPassword, undefined);

await submit({ username: 'second', password: 'old2' });
assert.ok(queue().includes(changeKey), 'a sign-in with the old password cannot dismiss a password change');

assert.equal(await removePendingSave(sessionStore, changeKey), true);

assert.equal(sessionStore.data.has('save:' + changeKey), false);

assert.equal(await submit({ username: '', password: 'unknown', previousPassword: 'unrecognized' }), null);

const mistyped = await submit({ username: 'u', password: 'mistyped' });
assert.equal(sessionStore.data.get('save:' + mistyped)?.kind, 'update');
assert.equal(await submit({ username: 'u', password: 'p' }), null, 'unchanged logins produce no offer');
assert.ok(!queue().includes(mistyped) && !sessionStore.data.has('save:' + mistyped),
  'retrying with the saved password clears the obsolete update');

const reset = await submit({ username: 'u', password: 'reset' });
assert.equal(await submit({ username: 'u', password: 'reset', passwordReset: true }), null,
  'a reset using the same password and page keeps one review');
await submit({ username: 'u', password: 'p' });
assert.equal(await removePendingSave(sessionStore, reset), true, 'a sign-in with the old password cannot dismiss a reset');

const newKey = await submit({ username: '', password: 'registered', registration: true });

assert.equal(sessionStore.data.get('save:' + newKey).kind, 'add');

await submit({ username: 'second', password: '' });

const separate = await submit({ username: '', password: 'other-registration', registration: true });

assert.equal(sessionStore.data.get('save:' + separate).username, '', 'a login step cannot supply a registration username');

const samePasswordAsOther = await submit({ username: '', previousPassword: 'old2', password: 'p' });

assert.equal(sessionStore.data.get('save:' + samePasswordAsOther).id, 'two');

await seedBackgroundItems('b', [{ ...autoEntry, viewPassword: false }]);

for (const password of ['existing-or-new', autoEntry.password]) {
  assert.equal(await submit({ username: autoEntry.username, password, registration: true }), null,
    'a registration matching a hidden credential must not reveal whether its password differs');
}

await seedBackgroundItems('b', [{ ...autoEntry, name: 'Mailbox', uris: ['https://mail.two.example'] }]);

const registrationKey = await submit({ username: 'u', password: 'registered', registration: true });

assert.equal(sessionStore.data.get('save:' + registrationKey)?.kind, 'add', 'registering on a sibling origin preserves the existing account');

{
  const slot = 'pending:10';
  await submit({ username: 'new-user', password: '', registration: true });
  const step = sessionStore.data.get(slot);
  const passwordOnly = { username: '', password: 'new-password', ambiguousPasswordStep: true };
  for (const [prior, submission, kind, user] of [
    [step, passwordOnly, 'add', 'new-user'],
    [step, { username: '', password: 'new-password' }, 'update', 'u'],
    [step, { ...passwordOnly, username: 'u' }, 'update', 'u'],
    [step, { ...passwordOnly, previousPassword: 'p' }, 'update', 'u'],
    [{ ...step, frameId: 2 }, passwordOnly, 'update', 'u'],
    [{ ...step, origin: 'https://mail.two.example' }, passwordOnly, 'update', 'u'],
    [{ ...step, at: Date.now() - 61e3 }, passwordOnly, 'update', 'u'],
  ]) {
    await sessionStore.set({ [slot]: prior });
    const key = await submit(submission);
    const offer = sessionStore.data.get('save:' + key);
    assert.deepEqual([offer?.kind, offer?.username], [kind, user], 'only a scoped ambiguous continuation may inherit a registration');
    await removePendingSave(sessionStore, key);
  }
}

assert.ok(await submit({ username: 'u', password: 'p', registration: true }),
  'even identical credentials on another origin can belong to a separate registration');

await seedBackgroundItems('b', [autoEntry]);

assert.equal(await submit({ username: 'u', password: 'p', registration: true }), null, 'an identical registration on the saved origin is already stored');

assert.ok(!queue().includes(registrationKey), 'a newer login for the same site and username supersedes the registration');
assert.ok(queue().includes(samePasswordAsOther), 'later captures cannot discard another username on the same site');

for (const key of [...queue()]) await removePendingSave(sessionStore, key);

assert.equal(iconFrames.at(-1)[16], '/icons/16.png', 'the last dismissal restores the regular toolbar icon');

console.log('background cache, write, RP, and save-scope checks ok');
