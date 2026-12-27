// Standalone DOM test, using the browser checkout's existing jsdom package.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const require = createRequire(resolve(process.env.CLIENTS_ROOT || '../clients', 'package.json'));
const { JSDOM } = require('jsdom');
const { window } = new JSDOM('<main id="app"></main>');
Object.assign(globalThis, { window, document: window.document, location: window.location,
  chrome: { storage: {}, i18n: { getMessage: key => key } },
  fetch: async () => { throw new Error('unexpected network'); } });
const { h } = await import('../../popup/dom.js');
const { createSendForm } = await import('../../send/form.js');
const { writePayload } = await import('../../send/payload.js');
const { encrypt } = await import('../../platform/crypto.js');
const now = Date.parse('2027-02-01T03:04:57.689Z');
Date.now = () => now;
const key = crypto.getRandomValues(new Uint8Array(64));
const when = hours => new Date(now + hours * 3600000).toISOString();
const second = hours => when(hours).replace('.689Z', '+00:00');
const record = { type: 'text', name: 'Fixture', text: 'Example', authType: 2, notes: '', hasNotes: true,
  deletionDate: when(24), expirationDate: when(24), wrappedKey: await encrypt(crypto.getRandomValues(new Uint8Array(16)), key) };
async function submit({ type = 'text', item, deletionHours, custom = false, view = false } = {}) {
  let draft;
  const capture = value => { draft = value; document.body.replaceChildren(); };
  const display = (...nodes) => document.body.replaceChildren(...nodes);
  const show = createSendForm({
    h, display, btn: label => h('button', { type: 'button' }, label), heading: label => h('h2', {}, label),
    row: (label, el) => h('label', {}, label, el),
    checked: name => h('label', {}, h('input', { type: 'checkbox', name })),
    alert: h('p'), status: h('p'), operations: { create: capture, edit: capture, link: async () => '' },
    copyLink: () => h('button'),
    policy: () => ({ types: ['text', 'file'], premium: true, deletionHours }),
  });
  show(type, item, view ? 'view' : item ? 'edit' : 'add');
  const form = document.querySelector('form');
  assert.equal(form.elements.expirationDate, undefined);
  if (view) {
    assert.equal(form.textContent.includes('sendNewLink'), item.disabled);
    assert.equal(draft, undefined);
    return;
  }
  const input = (name, value) => {
    form.elements[name].value = value;
    form.elements[name].dispatchEvent(new window.Event('input', { bubbles: true }));
  };
  input('name', 'Fixture');
  if (type === 'text') input('text', 'Example');
  else Object.defineProperty(form.elements.file, 'files', { value: [new File(['test'], 'test.txt')] });
  if (custom) input('deletionDate', '2027-02-03T06:10');
  if (item?.expirationDate !== item?.deletionDate) {
    assert.equal(form.elements.confirmExpiry.required, true);
    form.dispatchEvent(new window.Event('submit', { cancelable: true }));
    assert.equal(draft, undefined);
    form.elements.confirmExpiry.checked = true;
  }
  form.dispatchEvent(new window.Event('submit', { cancelable: true }));
  assert.ok(draft);
  const { request } = await writePayload(key, draft, item);
  return JSON.parse(JSON.stringify(request));
}
for (const type of ['text', 'file']) {
  for (const deletionHours of [undefined, 1, 72]) {
    const request = await submit({ type, deletionHours });
    assert.equal(request.deletionDate, second(deletionHours ?? 168));
    assert.equal(request.expirationDate, request.deletionDate);
    assert.equal(Object.hasOwn(request, 'notes'), false);
  }
  const custom = await submit({ type, custom: true });
  assert.equal(custom.expirationDate, custom.deletionDate);
}
const edited = await submit({ item: record });
assert.equal(edited.deletionDate, second(24));
assert.equal(edited.expirationDate, edited.deletionDate);
assert.equal(typeof edited.notes, 'string');
const early = await submit({ item: { ...record, expirationDate: when(1) } });
assert.equal(early.expirationDate, second(24));
assert.equal(early.deletionDate, second(24));
for (const disabled of [true, false]) await submit({ item: { ...record, disabled }, view: true });
key.fill(0);
window.close();
console.log('Send form presets, linked expiry, recovery controls and notes passed (12 cases).');
