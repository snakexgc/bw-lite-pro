// The toolbar and keyboard shortcut share the same frame and form selection.
import { allowsFillTransport, forSite, matches } from '../platform/bitwarden.js';
import { withStateLock } from '../auth/account-state.js';
import { activeTab } from '../platform/extension.js';

const formScripts = [
  'autofill/content/form-fields.js', 'autofill/content/form-purpose.js', 'autofill/content/kee-forms.js',
  'autofill/content/field-map.js', 'autofill/content/qr-target.js',
];
const fillScripts = ['autofill/content/inpage.js', 'autofill/content/field-menu.js'];

// The popup and shortcut can discover an embedded identity provider before choosing a vault entry.
// This pass only reads form metadata. fillTab rechecks the selected entry against the live document.
export async function findFillSites(tab) {
  if (tab?.pendingUrl || !/^https?:\/\//i.test(tab?.url)) return [];
  const top = { frameId: 0, href: tab.url, focused: false };
  const target = { tabId: tab.id, allFrames: true };
  try {
    await chrome.scripting.executeScript({ target, files: [...formScripts, 'autofill/content/inpage.js'] });
    const frames = await chrome.scripting.executeScript({ target, func: async () => {
      if (globalThis.origin === 'null' || !/^https?:$/.test(location.protocol)) return null;
      const marked = await globalThis.bwliteFieldMap.resolve();
      if (marked) {
        return [{ href: location.href, marked: true, focused: !!marked.focused && document.hasFocus(), score: 0,
          fields: { username: !!marked.username, password: !!marked.password } }];
      }
      const groups = globalThis.bwliteForms.analyze(null, { loose: true, allForms: true, focusFallback: true, accept: g => !!g.fillTargets });
      return groups.map(({ focused, score, kind, focusFallback, fillTargets: { user, passwords, otp } }) => ({
        href: location.href, focused: focused && document.hasFocus(), score,
        fields: { username: !!user, password: passwords.length > 0, otp: !!otp, custom: kind === 'login' && !focusFallback && !!(user || passwords.length) },
      }));
    } });
    top.documentId = frames.find(f => f.frameId === 0)?.documentId;
    const ordered = frames.flatMap(f => (f.result || []).map(g => ({ ...g, frameId: f.frameId, documentId: f.documentId })))
      .sort((a, b) => Number(b.focused) - Number(a.focused) || Number(b.frameId === 0) - Number(a.frameId === 0)
        || b.score - a.score || a.frameId - b.frameId);
    return [...ordered, top];
  } catch {
    // Restricted pages and navigating tabs can reject a frame probe.
    return [top];
  }
}

export function loginsBySite(items, sites, equiv, rank, used, mode) {
  const found = new Map(), byUrl = new Map();
  for (const site of sites) {
    if (!byUrl.has(site.href)) byUrl.set(site.href, forSite(items, site.href, equiv, rank, used, mode));
    const fields = site.fields;
    for (const item of byUrl.get(site.href)) {
      const compatible = !fields || (fields.username && item.username) || (fields.password && (item.hasPassword || item.password))
        || (fields.otp && (item.hasTotp || item.totp)) || (fields.custom && (item.hasFields || item.fields?.length));
      if (compatible && !found.has(item)) found.set(item, site);
    }
  }
  return found;
}

// Probing sends availability flags only. Values and custom field names go to the chosen document.
const probeFill = (target, item, hasOtp, manualSelection = false) => chrome.scripting.executeScript({
  target,
  args: [!!item.username, !!(item.hasPassword || item.password), !!hasOtp, !!(item.hasFields || item.fields?.length), manualSelection],
  func: async (...flags) => globalThis.bwliteProbeFill(...flags, await globalThis.bwliteFieldMap.resolve()),
});

function writePrepared({ tabId, frameId, documentId, href, token, marked }, item, code) {
  // Where document IDs aren't available, the token belongs only to this document's isolated world.
  const target = documentId ? { tabId, documentIds: [documentId] } : { tabId, frameIds: [frameId] };
  return chrome.scripting.executeScript({
    target,
    args: [href, token, marked && !marked.username ? '' : item.username || '',
      marked && !marked.password ? '' : item.password || '', marked ? null : code, marked ? [] : item.fields || []],
    func: (href, token, user, pass, otp, fields) => location.href === href
      && globalThis.bwliteFillPrepared(token, user, pass, otp, fields),
  }).then(results => results[0]?.result || false, () => false); // The filled form's kind, or false if it changed.
}

async function isActivePage(tabId, windowId, url) {
  const current = await activeTab({ lastFocusedWindow: true });
  return current && current.id === tabId && current.windowId === windowId && current.url === url && !current.pendingUrl;
}

// Dispatch under the same lock as a policy change or vault lock, then release
// it before awaiting the tab. An unresponsive page must never hold a vault open.
async function writeCurrent(selection, item, code, guard) {
  // The selected frame can belong to a different origin from the active page.
  const { tabId, windowId, topUrl } = selection;
  let delivery;
  await withStateLock(async () => {
    if (await guard() && await isActivePage(tabId, windowId, topUrl)) delivery = writePrepared(selection, item, code);
  });
  return delivery ?? false;
}

export async function fillTab(tab, item, equiv, code = null, guard = async () => true, site, mode) {
  const { id: tabId, windowId, url: topUrl } = tab;
  const all = { tabId, allFrames: true };
  if (!await guard() || !await isActivePage(tabId, windowId, topUrl)) return false;
  // Tabs opened before the extension was loaded need the same isolated-world scripts as new tabs.
  await chrome.scripting.executeScript({ target: all,
    files: [...formScripts, 'autofill/content/kee-capture.js', ...fillScripts, 'autofill/content/kee-auto.js'] });
  if (!await guard()) return false;
  const results = await probeFill(all, item, code);
  const [best] = results.filter(({ result: r, frameId, documentId }) => r && /^https?:/.test(r.href)
    && (!site?.marked || r.marked)
    && (frameId !== 0 || r.href === topUrl)
    && (site?.frameId == null ? allowsFillTransport(item, r.href, equiv)
      : frameId === site.frameId && r.href === site.href && (!site.documentId || documentId === site.documentId))
    && matches(item, r.href, equiv, mode))
    .sort((a, b) => Number(b.result.focused) - Number(a.result.focused) || b.result.score - a.result.score
      || a.frameId - b.frameId);
  if (!best) return false;
  const { frameId, documentId, result: { href, token, marked } } = best;
  return writeCurrent({ tabId, windowId, topUrl, frameId, documentId, href, token, marked }, item, code, guard);
}

// A popup owns its in-memory selections. Each confirmation can authorize one item and one prepared form.
const manualSelections = new WeakSet();

export async function prepareManualFill(tab, site, item) {
  if (!Number.isInteger(tab?.id) || !Number.isInteger(tab.windowId) || !/^https:\/\//i.test(tab.url)
    || site?.frameId !== 0 || site.href !== tab.url || !item?.a || !item.id || item.viewPassword === false) return null;
  const { id: tabId, windowId, url: href } = tab;
  if (!await isActivePage(tabId, windowId, href)) return null;
  const target = { tabId, frameIds: [0] };
  try {
    await chrome.scripting.executeScript({ target, files: [...formScripts, ...fillScripts] });
    const [frame] = await probeFill(target, item, item.hasTotp || item.totp, true);
    if (frame?.frameId !== 0 || frame.result?.manualSelection !== true || frame.result.href !== href || !frame.result.token
      || (site.documentId && frame.documentId !== site.documentId) || (tab.documentId && frame.documentId !== tab.documentId)) return null;
    const selection = Object.freeze({ tabId, windowId, topUrl: href, frameId: 0, href, documentId: frame.documentId, token: frame.result.token,
      marked: frame.result.marked, accountId: item.a, itemId: item.id });
    manualSelections.add(selection);
    return selection;
  } catch { return null; } // Restricted pages and navigating tabs can reject injection.
}

export async function fillManualSelection(selection, item, code, guard) {
  if (!manualSelections.delete(selection) || selection.accountId !== item?.a || selection.itemId !== item.id
    || item.viewPassword === false || typeof guard !== 'function' || !await guard()) return false;
  return writeCurrent(selection, item, code, guard);
}
