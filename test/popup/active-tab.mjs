import assert from 'node:assert/strict';
import { makePopup, popupAccount, popupKey, popupList } from './harness.mjs';
import { popupSummary, textOf } from './fixtures.mjs';

const original = { id: 1, windowId: 10, active: true, url: 'https://first.test/' };
const next = { ...original, id: 2, url: 'https://second.test/' };
const otherWindow = { ...original, id: 3, windowId: 11 };
const entries = [original, next].flatMap(tab =>
  popupList('acct', { id: String(tab.id), username: `user-${tab.id}`, uris: [tab.url] }));
const started = Promise.withResolvers(), release = Promise.withResolvers();
const probes = [];
const { api, context, app } = await makePopup('', {
  local: { accounts: [{ ...popupAccount('acct'), lastSync: Date.now() }] },
  session: { 'acct:key': popupKey, 'acct:summary8': popupSummary(entries) },
}, { findFillSites: async tab => {
  probes.push(tab.id);
  if (tab.id === original.id) {
    started.resolve();
    await release.promise;
  }
  return [{ frameId: 0, href: tab.url }];
} });

const { tabs, windows } = context.chrome;
let current = original, activate, update;
windows.getCurrent = async () => ({ id: original.windowId });
tabs.query = async () => [otherWindow, current];
tabs.onActivated = { addListener: fn => { activate = fn; } };
tabs.onUpdated = { addListener: fn => { update = fn; } };
const suggestions = () => app.children.flatMap(node => node.children).find(node => node.ariaLabel === 'Autofill suggestions');
const opening = api.start();
await started.promise;
current = next;
activate({ tabId: next.id, windowId: next.windowId });
await opening;
assert.match(textOf(suggestions()), /user-2/);
release.resolve();
await new Promise(resolve => setImmediate(resolve));
assert.match(textOf(suggestions()), /user-2/, 'a late frame probe cannot replace the active tab’s suggestions');
update(original.id, { status: 'complete' }, { ...original, active: false });
update(otherWindow.id, { status: 'complete' }, otherWindow);
await new Promise(resolve => setImmediate(resolve));
assert.deepEqual(probes, [original.id, next.id], 'ignore inactive tabs and other windows');
current = { ...next, pendingUrl: 'https://third.test/' };
update(current.id, { status: 'loading' }, current);
await new Promise(resolve => setImmediate(resolve));
assert.equal(suggestions(), undefined, 'a pending navigation retires the previous site');
