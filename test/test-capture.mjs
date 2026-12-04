import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

// Exercise the production event listeners with the form analysis isolated. The fixtures
// distinguish the event's form from the focused form and record just the messages sent.
const script = await readFile(new URL('../autofill/content/kee-capture.js', import.meta.url), 'utf8');
const listeners = new Map(), groups = new Map(), messages = [];
const document = { addEventListener(type, fn) { listeners.set(type, fn); } };
const Element = class {
  getAttribute(key) { return this[key] ?? null; }
  matches(selector) { return selector === ':invalid' ? !!this.invalid : this.localName === 'button'; }
};
const location = { pathname: '/login' };
const context = vm.createContext({ document, location, navigator: { userActivation: { isActive: true } }, setTimeout,
  Element,
  bwliteForms: { analyze(target) { return groups.get(target); } },
  chrome: { runtime: { async sendMessage(message) { messages.push(structuredClone(message.bwliteSubmit)); } } },
});
vm.runInContext(script, context);
vm.runInContext(script, context); // the popup can re-inject the content scripts

const node = (localName, attributes = {}) => Object.assign(new Element(), {
  localName, isConnected: true, value: '', validity: { valid: true }, ...attributes,
  getRootNode: () => document,
});
const field = value => node('input', { value });
function group(kind, username, values, newIndices = [], ambiguousPasswords = false) {
  const root = node('form'), user = username === null ? null : field(username), passwords = values.map(field);
  const newPasswords = newIndices.map(i => passwords[i]);
  const form = { root, kind, user, all: [user, ...passwords].filter(Boolean), passwords, newPasswords,
    pw: passwords.find(p => !newPasswords.includes(p)), ambiguousPasswords };
  for (const el of [root, ...form.all]) groups.set(el, form);
  for (const el of form.all) el.form = root;
  return form;
}
function button(form, label, type = 'button') {
  const target = node('button', { type, textContent: label, form: form.root });
  groups.set(target, form);
  return target;
}
function fire(type, target, options = {}) {
  listeners.get(type)({ type, target, isTrusted: true, button: 0, composedPath: () => [target, document], ...options });
}
const drain = () => new Promise(resolve => setTimeout(resolve, 5));
const login = group('login', ' alice ', ['login-password']);
const submit = f => fire('submit', f.root);
const count = () => messages.length;
submit(login);
assert.deepEqual(messages.at(-1), { username: 'alice', password: 'login-password' });
const registered = group('register', 'bob', ['new', 'new'], [0, 1]);
submit(registered);
assert.deepEqual(messages.at(-1), { username: 'bob', password: 'new', registration: true });
const changed = group('change', null, ['old', 'new', 'new'], [1, 2]);
submit(changed);
assert.deepEqual(messages.at(-1), { username: '', password: 'new', previousPassword: 'old' });
const split = group('username', 'carol@example.test', []);
split.autoFillable = true;
submit(split);
assert.deepEqual(messages.at(-1), { username: 'carol@example.test', password: '' });
const signUpStep = group('register', 'new-account', []);
submit(signUpStep);
assert.deepEqual(messages.at(-1), { username: 'new-account', password: '', registration: true });
const pathStep = group('username', 'path@example.test', []);
pathStep.authPath = true;
fire('submit', pathStep.root, { submitter: button(pathStep, 'Continue', 'submit') });
assert.deepEqual(messages.at(-1), { username: 'path@example.test', password: '' });
const unlabelled = group('change', null, ['repeated', 'repeated', 'previous'], [1, 2], true);
submit(unlabelled);
assert.deepEqual(messages.at(-1), { username: '', password: 'repeated', previousPassword: 'previous' });

const before = count();
submit(group('register', 'bob', ['new', 'typo'], [0, 1]));
submit(group('change', null, ['old', 'new', ''], [1, 2]));
submit(group('otp', null, []));
const checkout = group('username', 'shopper@example.test', []);
fire('submit', checkout.root, { submitter: button(checkout, 'Continue', 'submit') });
fire('submit', group('login', 'bad', ['synthetic']).root, { isTrusted: false });
const unrelated = group('login', 'nobody', ['unused']);
fire('click', button(unrelated, 'Show password'));
fire('click', button(unrelated, 'Forgot password'));
fire('click', button(unrelated, 'Sign in with Google'));
fire('submit', unrelated.root, { submitter: button(unrelated, 'Cancel', 'submit') });
fire('keydown', node('input'), { key: 'Enter' });
await drain();
assert.equal(count(), before, 'unrelated actions, synthetic events, OTP and mismatching confirmations do not produce a save');

const custom = group('login', 'dave', ['spa-secret']);
const action = button(custom, 'Sign in');
custom.root.invalid = true;
fire('click', action);
assert.equal(count(), before, 'native constraints are checked for custom submissions');
custom.root.invalid = false;
fire('click', action);
submit(custom);
await drain();
assert.equal(count(), before + 1, 'one submit can produce both a click and a submit event');
assert.deepEqual(messages.at(-1), { username: 'dave', password: 'spa-secret' });
const customEnter = group('login', 'erin', ['original']);
document.title = 'Member sign-in';
fire('keydown', customEnter.pw, { key: 'Enter', defaultPrevented: true });
customEnter.pw.value = '';
document.title = 'Welcome';
location.pathname = '/account';
await drain();
assert.deepEqual(messages.at(-1), { username: 'erin', password: 'original', title: 'Member sign-in', loginPath: '/login' },
  'the title and credentials come from the submitted form, before a SPA replaces the view');
console.log('submission capture checks ok');
