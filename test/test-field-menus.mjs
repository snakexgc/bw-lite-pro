import assert from 'node:assert/strict';

const pageUrl = 'https://portal.example.test/entry';
const frameUrl = 'https://login.example.test/sign-in?ticket=private-query#private-fragment';
const tab = { id: 42, active: true, url: pageUrl };
const frame = { editable: true, pageUrl, frameUrl, frameId: 7, selectionText: 'private-selection' };
const user = 'input#private-account', pass = 'input#private-password';
const menus = new Map(), messages = [];
let clicked, installed, reply, rejectWrite = false, data = {};
const sync = {
  async get(key) {
    return structuredClone(key == null ? data : Object.fromEntries([key].flat().filter(k => k in data).map(k => [k, data[k]])));
  },
  async set(values) {
    if (rejectWrite) throw Error('Sync storage quota exceeded');
    Object.assign(data, structuredClone(values));
  },
  async remove(keys) { for (const key of [keys].flat()) delete data[key]; },
};

async function mark(role, response, notice, info = frame) {
  reply = response;
  const href = info.frameUrl ?? info.pageUrl;
  const menuItemId = 'fieldMark' + role[0].toUpperCase() + role.slice(1);
  await clicked({ ...info, menuItemId }, tab);
  assert.deepEqual(messages.splice(0), [
    [tab.id, { bwliteMarkField: role, href }, { frameId: info.frameId }],
    [tab.id, { bwliteFieldNotice: notice, href }, { frameId: info.frameId }],
  ]);
}

const previous = globalThis.chrome;
try {
  globalThis.chrome = {
    storage: { sync },
    i18n: { getMessage: key => key },
    contextMenus: {
      onClicked: { addListener: fn => { clicked = fn; } },
      removeAll(done) { menus.clear(); done(); },
      create(item) { assert.ok(!menus.has(item.id)); menus.set(item.id, item); return item.id; },
    },
    runtime: { onInstalled: { addListener: fn => { installed = fn; } }, onStartup: { addListener() {} } },
    tabs: { async sendMessage(...args) { messages.push(args); return reply; } },
  };
  const { registerFieldMenus, getFieldRule } = await import('../background/field-menus.js?fixture');
  registerFieldMenus();
  await installed({ reason: 'install' });
  await installed({ reason: 'update' });
  assert.deepEqual([...menus.keys()].sort(), ['fieldMarkClear', 'fieldMarkPassword', 'fieldMarkUsername', 'scanTotpQr']);
  for (const item of menus.values()) {
    assert.deepEqual(item.contexts, item.id === 'scanTotpQr' ? ['image', 'page', 'frame', 'link'] : ['editable']);
    assert.deepEqual(item.documentUrlPatterns.sort(), ['http://*/*', 'https://*/*']);
  }
  const click = { ...frame, menuItemId: 'fieldMarkUsername' };
  await clicked({ ...frame, menuItemId: 'unrelated' }, tab);
  await clicked({ ...click, editable: false }, tab);
  await clicked({ ...click, frameUrl: undefined }, tab);
  await clicked(click, { ...tab, url: pageUrl + '/redirect' });
  await clicked(click, { ...tab, pendingUrl: pageUrl + '/redirect' });
  assert.deepEqual(messages, []);

  assert.equal(await getFieldRule(frameUrl, true), null);
  await mark('username', { field: user }, 'fieldMarkedUsername');
  await mark('password', { field: pass }, 'fieldMarkedPassword');
  assert.equal(Object.keys(data).length, 1);
  assert.match(Object.keys(data)[0], /^fieldRule:[\w-]{22}$/);
  const [rule] = Object.values(data);
  for (const role of ['username', 'password']) assert.match(rule[role], /^[\w-]{43}$/);
  assert.doesNotMatch(JSON.stringify(data), /example|private|sign-in|ticket/);

  // A second worker should recover both roles from the synced snapshot alone.
  data = structuredClone(data);
  const { getFieldRule: lookup } = await import('../background/field-menus.js?restored');
  const same = 'https://login.example.test/sign-in?ticket=changed';
  assert.equal(await lookup(same, true), true);
  assert.deepEqual(await lookup(same, [pass, 'other', user]), { username: 2, password: 0 });
  assert.deepEqual(await lookup(same, [user, user]), { username: -1, password: -1 });
  for (const other of [pageUrl, same.replace('login.', 'other.'), same.replace('sign-in', 'reset'),
    same.replace('https:', 'http:'), same.replace('.test/', '.test:8443/')]) {
    assert.equal(await lookup(other, [user, pass]), null);
  }

  await mark('password', { error: 'fieldMarkInvalid' }, 'fieldMarkInvalid');
  rejectWrite = true;
  await mark('username', { field: 'replacement' }, 'fieldMarkFailed');
  rejectWrite = false;
  assert.deepEqual(await lookup(same, [user, pass]), { username: 0, password: 1 });

  await mark('username', { field: user }, 'fieldMarkedUsername', { editable: true, pageUrl, frameId: 0 });
  assert.notEqual(Object.values(data).find(item => !item.password).username, rule.username,
    'the same input has unrelated identifiers on different pages');
  await mark('clear', { ok: true }, 'fieldMarksCleared');
  assert.equal(await lookup(same, true), null);
  assert.deepEqual(await lookup(pageUrl, [user]), { username: 0 });

  const route = { ...frame, frameUrl: pageUrl + '#/login?return=secret' };
  await mark('password', { field: pass }, 'fieldMarkedPassword', route);
  assert.deepEqual(await lookup(pageUrl + '#/login', [pass]), { password: 0 });
  assert.equal(await lookup(pageUrl + '#/reset', true), null);
  assert.doesNotMatch(JSON.stringify(data), /secret|login/);
} finally {
  if (previous === undefined) delete globalThis.chrome;
  else globalThis.chrome = previous;
}
console.log('Native editable menus, frame routing and synchronized field rules passed');
