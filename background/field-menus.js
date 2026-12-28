import { b64u, sha256 } from '../platform/crypto.js';
import { http } from './platform.js';
import { handleQrMenu } from './totp-scan.js';

const menus = { fieldMarkUsername: 'username', fieldMarkPassword: 'password', fieldMarkClear: 'clear' };
const saved = { username: 'fieldMarkedUsername', password: 'fieldMarkedPassword', clear: 'fieldMarksCleared' };
const fieldErrors = ['fieldMarkInvalid', 'fieldMarkPasswordOnly', 'fieldMarkUsernameOnly', 'fieldMarkAmbiguous'];
const storage = chrome.storage.sync ?? chrome.storage.local;
let writes = Promise.resolve();

async function ruleKey(href) {
  const { origin, pathname, hash } = new URL(href);
  const route = hash.match(/^#!?\/[^?#]*/)?.[0] || '';
  return 'fieldRule:' + b64u((await sha256(origin + pathname + route)).subarray(0, 16));
}

const fieldHash = async (key, field) => b64u(await sha256(key + '\n' + field));
const signature = field => typeof field === 'string' && field.length > 0 && field.length <= 1024;
const validRule = rule => rule && typeof rule === 'object' && !Array.isArray(rule) && rule.username !== rule.password &&
  Object.entries(rule).every(([role, value]) => (role === 'username' || role === 'password') &&
    typeof value === 'string' && /^[\w-]{43}$/.test(value));

// Return only positions in this document. A missing or ambiguous marked field must never
// turn into permission to pick another field using the normal heuristics.
export async function getFieldRule(href, fields) {
  if (typeof href !== 'string' || !http(href)) return null;
  try {
    const key = await ruleKey(href);
    const stored = await storage.get(key);
    if (!Object.hasOwn(stored, key)) return null;
    if (fields === true) return true;
    const rule = stored[key];
    if (!validRule(rule) || !Array.isArray(fields) || fields.length > 256 ||
        !fields.every(field => field === '' || signature(field))) return { username: -1 };
    const hashes = await Promise.all(fields.map(field => field && fieldHash(key, field)));
    const result = {};
    for (const [role, hash] of Object.entries(rule)) {
      const index = hashes.indexOf(hash);
      result[role] = index === hashes.lastIndexOf(hash) ? index : -1;
    }
    return result;
  } catch { return { username: -1 }; }
}

async function saveRule(href, role, field) {
  const key = await ruleKey(href);
  if (role === 'clear') return storage.remove(key);
  const existing = (await storage.get(key))[key];
  const rule = validRule(existing) ? { ...existing } : {};
  rule[role] = await fieldHash(key, field);
  if (rule.username === rule.password) delete rule[role === 'username' ? 'password' : 'username'];
  await storage.set({ [key]: rule });
}

// The native click is the only write entry point. Ask the frame that opened the menu
// for its captured target, never the field that happens to be focused after the click.
export async function handleFieldMenu(info, tab) {
  if (!Object.hasOwn(menus, info.menuItemId) || !info.editable || !Number.isInteger(tab?.id) || tab.id < 0 ||
      tab.pendingUrl || !http(info.pageUrl) || (tab.url && tab.url !== info.pageUrl)) return;
  const frameId = info.frameId ?? 0;
  const href = frameId === 0 ? info.pageUrl : info.frameUrl;
  if (!Number.isInteger(frameId) || frameId < 0 || !http(href)) return;
  const role = menus[info.menuItemId];
  const send = message => chrome.tabs.sendMessage(tab.id, { ...message, href }, { frameId });
  let notice = 'fieldMarkInvalid';
  try {
    const result = await send({ bwliteMarkField: role });
    if (fieldErrors.includes(result?.error)) notice = result.error;
    else if (role === 'clear' ? result?.ok === true : signature(result?.field)) {
      // Serialize read-modify-write across all tabs sharing the page.
      const job = writes.then(() => saveRule(href, role, result.field));
      writes = job.catch(() => {});
      await job;
      notice = saved[role];
    }
  } catch { notice = 'fieldMarkFailed'; }
  await send({ bwliteFieldNotice: notice }).catch(() => {});
}

export function registerFieldMenus() {
  if (!chrome.contextMenus) return;
  let installing = false;
  function install() {
    if (installing) return;
    installing = true;
    chrome.contextMenus.removeAll(() => {
      installing = false;
      if (chrome.runtime.lastError) return;
      for (const id of Object.keys(menus)) chrome.contextMenus.create({
        id, title: chrome.i18n.getMessage(id), contexts: ['editable'], documentUrlPatterns: ['https://*/*', 'http://*/*'],
      });
      chrome.contextMenus.create({ id: 'scanTotpQr', title: chrome.i18n.getMessage('scanTotpQr'),
        contexts: ['image', 'page', 'frame', 'link'], documentUrlPatterns: ['https://*/*', 'http://*/*'] });
    });
  }
  chrome.contextMenus.onClicked.addListener((info, tab) =>
    info.menuItemId === 'scanTotpQr' ? handleQrMenu(info, tab) : handleFieldMenu(info, tab));
  chrome.runtime.onInstalled.addListener(install);
  chrome.runtime.onStartup.addListener(install);
}
