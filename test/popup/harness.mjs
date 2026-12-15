import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import * as bw from '../../platform/bitwarden.js';
import * as cache from '../../vault/cache.js';
import * as coordination from '../../auth/account-state.js';
import * as autofill from '../../autofill/inject.js';
import { loadPopupModules } from './module-loader.mjs';

const readSource = file => readFileSync(new URL('../../'+file, import.meta.url), 'utf8');
const manifest=JSON.parse(readSource('manifest.json'));
export const PASSWORD='correct horse battery staple';
const english = JSON.parse(await readSource('_locales/en/messages.json'));
const chinese = JSON.parse(await readSource('_locales/zh_CN/messages.json'));
assert.equal(manifest.default_locale, 'en');
assert.deepEqual(Object.keys(chinese).sort(), Object.keys(english).sort());
for (const [key, entry] of Object.entries(english)) {
  assert.deepEqual(chinese[key].placeholders, entry.placeholders, key);
  for (const translation of [entry, chinese[key]]) {
    const names = [...translation.message.matchAll(/\$(\w+)\$/g)].map(m => m[1].toLowerCase());
    assert.deepEqual([...new Set(names)].sort(), Object.keys(entry.placeholders || {}).sort(), key);
  }
}
function mockI18n(catalog) {
  return { getMessage(key, values = []) {
    const entry = catalog[key];
    assert.ok(entry, `missing translation: ${key}`);
    return entry.message.replace(/\$(\w+)\$/g, (_, name) => {
      const index = entry.placeholders[name.toLowerCase()].content.slice(1);
      return values[Number(index) - 1];
    });
  } };
}

function popupStorage(name, initial, notify) {
  const data = new Map(Object.entries(initial || {}));
  const keys = (input) => input === null ? [...data.keys()]
    : Array.isArray(input) ? input : typeof input === 'string' ? [input] : Object.keys(input || {});
  return {
    data,
    async get(input) {
      const out = {};
      for (const key of keys(input)) if (data.has(key)) out[key] = data.get(key);
      return out;
    },
    async set(values) {
      const changes = {};
      for (const [key, value] of Object.entries(values)) {
        changes[key] = { oldValue: data.get(key), newValue: value };
        data.set(key, value);
      }
      await notify(changes, name);
    },
    async remove(input) {
      const changes = {};
      for (const key of keys(input)) if (data.has(key)) {
        changes[key] = { oldValue: data.get(key) };
        data.delete(key);
      }
      if (Object.keys(changes).length) await notify(changes, name);
    },
    async clear() { await this.remove([...data.keys()]); },
  };
}

function popupElement(tag) {
  return new class {
    constructor() {
      this.tagName = String(tag).toUpperCase(); this.children = []; this.listeners = {};
      this.style = {}; this.dataset = {}; this.textContent = ''; this.disabled = false;
      this.hidden = false; this.value = ''; this.checked = false; this.removed = false;
    }
    append(...children) {
      for (const child of children) {
        if (typeof child === 'string') this.textContent += child;
        else if (child) this.children.push(child);
      }
    }
    replaceChildren(...children) { this.children = []; this.textContent = ''; this.append(...children); }
    addEventListener(type, fn) { this.listeners[type] = fn; if (type === 'click') this.onclick = fn; }
    remove() { this.removed = true; }
    focus() { this.focused = true; }
    setAttribute(name, value) { this[name] = String(value); }
    get firstChild() { return this.children[0]; }
  }();
}

const popupKey = bw.b64(new Uint8Array(64));
const popupAccount = (id, label = id) => ({ id, server: 'https://vault.example', email: `${id}@example.com`, label, syncSchema: 1, tokens: { access: 'test-access-token' } });
const popupList = (id, extra = {}) => [{ id: `${id}-item`, name: 'Login', username: 'user', password: 'pass', uris: ['https://example.com'], a: id, ...extra }];

async function makePopup(hash, initial = {}, options = {}) {
  const listeners = [];
  const notify = async (changes, area) => { for (const fn of [...listeners]) await fn(changes, area); };
  const local = popupStorage('local', initial.local, notify), session = popupStorage('session', initial.session, notify);
  const sent = [], runtimeMessages = [], parentMessages = [];
  const state = { closed: false };
  const app = popupElement('main');
  const document = {
    activeElement: null,
    body: { scrollHeight: 0 },
    documentElement: { dataset: {}, append(...children) { this.children ||= []; this.children.push(...children); } },
    createElement: (tag) => popupElement(tag),
    addEventListener: () => {},
    querySelectorAll: () => [],
    getElementById(id) {
      const walk = (node) => {
        if (!node) return null;
        if (node.id === id) return node;
        for (const child of node.children || []) { const found = walk(child); if (found) return found; }
        return null;
      };
      return id === 'app' ? app : walk(app);
    },
  };
  const window = {
    close: () => { state.closed = true; },
    postMessage: (message, origin) => parentMessages.push({ message, origin }),
  };
  window.top = options.framed ? {} : window;
  window.parent = window;
  const bwHarness = { ...bw, ...(options.bw || {}) };
  const chrome = {
    i18n: mockI18n(options.catalog || english),
    storage: { local, session, onChanged: { addListener: (fn) => listeners.push(fn) } },
    tabs: {
      query: async () => (options.tabs || [{ id: 9, url: 'https://example.com/login' }]).map(tab => ({ active: true, windowId: 1, ...tab })),
      sendMessage: async (...args) => { if (args[1].bwlitePasskeyActive) return true; sent.push(args); },
      get: async (id) => ({ id, windowId: 1 }),
    },
    runtime: {
      getManifest: () => manifest,
      getURL: path => 'chrome-extension://fixture/' + path,
      sendMessage: async (message) => {
        runtimeMessages.push(message);
        return options.onRuntime ? options.onRuntime(message) : {};
      },
    },
    windows: { update: async () => {} },
  };
  const context = {
    window, top: window.top, parent: window.parent, location: { hash }, document, chrome,
    TextEncoder, URLSearchParams, atob, btoa, Uint8Array, ArrayBuffer, FormData, Blob, Response, Headers,
    navigator: { clipboard: { writeText: async () => {} } }, localStorage: {},
    crypto: globalThis.crypto, TextDecoder, URL, Intl, structuredClone,
    console, setTimeout: (fn, ms) => { const timer = setTimeout(fn, ms); return ms > 5000 ? timer.unref() : timer; }, clearTimeout, setInterval: () => 0, clearInterval: () => {},
    addEventListener: () => {},
  };
  const api = await loadPopupModules(vm.createContext(context), {
    'platform/bitwarden.js': bwHarness, 'auth/account-state.js': coordination,
    'vault/cache.js': { ...cache, readVaultItem: options.readVaultItem ?? cache.readVaultItem },
    'autofill/inject.js': { ...autofill, fillTab: options.fillTab ?? (async () => false), prepareManualFill: async () => null,
      fillManualSelection: async () => false, findFillSites: options.findFillSites ?? (async tab => [{ href: tab.url, focused: false }]) },
  });
  return { local, session, sent, runtimeMessages, parentMessages, app, context, api,
    get closed() { return state.closed; } };
}


export { makePopup, popupKey, popupAccount, popupList, english, chinese };
