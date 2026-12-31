import assert from 'node:assert/strict';
import manifest from '../manifest.json' with { type: 'json' };
import * as bw from '../platform/bitwarden.js';

// Minimal Chrome storage/runtime harness for service-worker regressions; no browser or Docker is needed.
const changesListeners = [], runtimeListeners = [], commandListeners = [], tabUpdates = [], tabRemovals = [], iconFrames = [], sentTabs = [], createdWindows = [];

const windowFocusEvents = [];

async function expectReminderMotion(context) {
  const start = iconFrames.length;
  const deadline = Date.now() + 3500;
  const pulsed = () => {
    const frames = iconFrames.slice(start).map(frame => frame[16]);
    return frames.includes('/icons/save-small-16.png') && frames.includes('/icons/save-16.png');
  };
  while (!pulsed() && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 50));
  assert.ok(pulsed(), context);
}

const makeArea = (area) => {
  const data = new Map();
  const keyList = (keys) => keys === null ? [...data.keys()] : Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : Object.keys(keys || {});
  return {
    data,
    async get(keys) { const out = {}; for (const k of keyList(keys)) if (data.has(k)) out[k] = data.get(k); return out; },
    async set(values) { const changes = {}; for (const [k, v] of Object.entries(values)) { changes[k] = { oldValue: data.get(k), newValue: v }; data.set(k, v); } for (const fn of changesListeners) await fn(changes, area); },
    async remove(keys) { const changes = {}; for (const k of keyList(keys)) if (data.has(k)) { changes[k] = { oldValue: data.get(k) }; data.delete(k); } for (const fn of changesListeners) await fn(changes, area); },
    async clear() { return this.remove([...data.keys()]); },
  };
};

const localStore = makeArea('local'), sessionStore = makeArea('session');

globalThis.chrome = {
  storage: {
    local: localStore, session: sessionStore,
    onChanged: { addListener: (fn) => changesListeners.push(fn) },
  },
  action: { setIcon: async ({ path }) => iconFrames.push(path), setBadgeBackgroundColor: () => {}, setBadgeText: async () => {}, openPopup: async () => {} },
  commands: { onCommand: { addListener: fn => commandListeners.push(fn) } },
  tabs: {
    query: async () => [], get: async (id) => ({ id, url: 'https://two.example/home' }),
    sendMessage: async (...args) => sentTabs.push(args),
    onUpdated: { addListener: (fn) => tabUpdates.push(fn) }, onRemoved: { addListener: fn => tabRemovals.push(fn) },
  },
  windows: { create: async (o) => createdWindows.push(o), update: async () => {},
    WINDOW_ID_NONE: -1, getLastFocused: async () => ({ focused: false, state: 'normal' }),
    onFocusChanged: { addListener: fn => windowFocusEvents.push(fn) } },
  runtime: { id: 'fixture', getManifest: () => manifest, getURL: path => 'chrome-extension://fixture/' + path, onMessage: { addListener: (fn) => runtimeListeners.push(fn) } },
  scripting: { executeScript: async () => [] },
};

await import(`../background/index.js?offline=${Date.now()}`);

const sendRuntime = (message, sender = { tab: { id: 1 }, url: 'https://one.example/' }) => new Promise((resolve) => {
  for (const listener of runtimeListeners) {
    let answered = false;
    const reply = (value) => { answered = true; resolve(value); };
    const ret = listener(message, sender, reply);
    if (ret !== true && !answered) resolve(undefined);
  }
});

{
  const popup = { id: chrome.runtime.id, url: chrome.runtime.getURL(chrome.runtime.getManifest().action.default_popup) };
  const account = { id: 'history', protectedKey: 'fixture-wrapped-key' };
  const key = crypto.getRandomValues(new Uint8Array(64));
  const slot = 'history:generatorHistory';
  const history = (op, fields = {}, sender = popup) => sendRuntime({
    bwliteGeneratorHistory: { accountId: account.id, protectedKey: account.protectedKey, op, ...fields },
  }, sender);
  const entry = { id: 'event-1', value: 'fixture-password', mode: 'password', createdAt: 1 };
  await localStore.set({ accounts: [account, { id: 'without-wrapper' }] });
  await sessionStore.set({ 'history:key': bw.b64(key), 'without-wrapper:key': bw.b64(key), 'removed:key': bw.b64(key) });
  const web = { ...popup, tab: { id: 1 }, frameId: 0, url: 'https://one.example/' };
  for (const sender of [web, { ...popup, frameId: 3 }, { ...popup, id: 'other' },
    { ...popup, url: chrome.runtime.getURL('other.html') }, { ...popup, url: popup.url + '#save=abc' }]) {
    assert.equal(await sendRuntime({ bwliteCreateFolder: { accountId: account.id, name: 'Folder' } }, sender), undefined);
    assert.equal(await history('list', {}, sender), null, 'only the top-level generator popup may read history');
    assert.equal(await history('add', { entry }, sender), null);
  }
  assert.equal((await sendRuntime({ bwliteCreateFolder: { accountId: account.id, name: ' ' } }, popup)).error.messageId,
    'folderNameRequired', 'only the toolbar may submit folder requests');
  assert.equal(await history('list', { protectedKey: 'previous-wrapped-key' }), null);
  assert.equal(await history('list', { accountId: 'removed' }), null);
  assert.deepEqual(await history('list', { accountId: 'without-wrapper', protectedKey: undefined }), { ok: true, rows: [] });
  assert.equal(await history('add', { entry: { ...entry, value: 7 } }), null);
  assert.equal(await history('mark', { id: entry.id, status: 'unknown' }), null);
  assert.equal(await history('unknown'), null);
    await localStore.set({ 'history:c:changed': { id: 'changed', type: 1, revisionDate: '2', reprompt: 1 } });
    assert.equal(await history('add', { entry, source: { id: 'changed', rev: '2' } }), null,
      'an editor history write queued behind a policy change must not save a protected password');
  assert.equal(localStore.data.has(slot), false);
  const [added, marked, listed] = await Promise.all([
    history('add', { entry }), history('mark', { id: entry.id, status: true }),
    history('list', {}, { ...popup, frameId: 0, tab: { id: 1 } }),
  ]);
  assert.deepEqual(added, { ok: true });
  assert.deepEqual(marked, { ok: true });
  assert.deepEqual(listed, { ok: true, rows: [{ ...entry, copied: true }] }, 'read follows accepted writes in order');
  const cipher = localStore.data.get(slot);
  assert.match(cipher, /^2\./);
  assert.deepEqual(JSON.parse(new TextDecoder().decode(await bw.decrypt(cipher, key))), listed.rows);
  await sessionStore.remove('history:key');
  assert.equal(await history('clear'), null, 'a stale popup may not erase a locked vault’s history');
  await sessionStore.set({ 'history:key': 'not-a-vault-key' });
  assert.equal(await history('list'), null);
  assert.equal(localStore.data.get(slot), cipher);
  await sessionStore.set({ 'history:key': bw.b64(key) });
  await Promise.all([history('clear'), history('mark', { id: entry.id, status: null })]);
  assert.deepEqual(await history('list'), { ok: true, rows: [] });
  assert.equal(localStore.data.has(slot), false, 'late copy after clear does not recreate history');
  await sessionStore.remove(['history:key', 'without-wrapper:key', 'removed:key']);
}

export { commandListeners, createdWindows, expectReminderMotion, iconFrames, localStore, sendRuntime, sessionStore, tabRemovals, tabUpdates, windowFocusEvents };
