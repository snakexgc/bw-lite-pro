// The toolbar and keyboard shortcut share the same frame and form selection.
import { forSite, matches } from './bw.js';

// The popup and shortcut can discover an embedded identity provider before choosing a vault entry.
// This pass only reads form metadata. fillTab rechecks the selected entry against the live document.
export async function findFillSites(tab) {
  if (!/^https?:\/\//i.test(tab?.url)) return [];
  const top = { frameId: 0, href: tab.url, focused: false };
  const target = { tabId: tab.id, allFrames: true };
  try {
    await chrome.scripting.executeScript({ target, files: ['kee-forms.js'] });
    const frames = await chrome.scripting.executeScript({ target, func: () => {
      if (globalThis.origin === 'null' || !/^https?:$/.test(location.protocol)) return null;
      const groups = globalThis.bwliteForms.analyze(null, { loose: true, allForms: true,
        accept: g => ['login', 'username', 'change', 'otp'].includes(g.kind) });
      return groups.map(g => ({ href: location.href, focused: g.focused && document.hasFocus(), score: g.score,
        fields: { username: !!g.user, password: !!g.pw, otp: !!g.otp, custom: g.kind === 'login' && !!(g.user || g.pw) } }));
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

export function loginsBySite(items, sites, equiv, rank, used) {
  const found = new Map(), byUrl = new Map();
  for (const site of sites) {
    if (!byUrl.has(site.href)) byUrl.set(site.href, forSite(items, site.href, equiv, rank, used));
    const fields = site.fields;
    for (const item of byUrl.get(site.href)) {
      const compatible = !fields || (fields.username && item.username) || (fields.password && item.password)
        || (fields.otp && item.totp) || (fields.custom && item.fields?.length);
      if (compatible && !found.has(item)) found.set(item, site);
    }
  }
  return found;
}

export async function fillTab(tabId, item, equiv, code = null, guard = async () => true, site) {
  const all = { tabId, allFrames: true };
  if (!await guard()) return false;
  // Tabs opened before the extension was loaded need the same isolated-world scripts as new tabs.
  await chrome.scripting.executeScript({ target: all, files: ['kee-forms.js', 'kee-capture.js', 'inpage.js', 'kee-auto.js'] });
  if (!await guard()) return false;
  // Only availability flags reach the probe. Values and custom field names go to the winning document.
  const results = await chrome.scripting.executeScript({
    target: all,
    args: [!!item.username, !!item.password, !!code, !!item.fields?.length],
    func: (user, pass, otp, custom) => globalThis.bwliteProbeFill(user, pass, otp, custom),
  });
  const [best] = results.filter(({ result: r, frameId, documentId }) => r && /^https?:/.test(r.href)
    && (site?.frameId == null || (frameId === site.frameId && r.href === site.href && (!site.documentId || documentId === site.documentId)))
    && matches(item, r.href, equiv))
    .sort((a, b) => Number(b.result.focused) - Number(a.result.focused) || b.result.score - a.result.score
      || a.frameId - b.frameId);
  if (!best || !await guard()) return false;
  const target = best.documentId ? { tabId, documentIds: [best.documentId] } : { tabId, frameIds: [best.frameId] };
  const res = await chrome.scripting.executeScript({
    target,
    args: [best.result.href, best.result.token, item.username || '', item.password || '', code, item.fields || []],
    func: (href, token, user, pass, otp, fields) => location.href === href
      && globalThis.bwliteFillPrepared(token, user, pass, otp, fields),
  }).catch(() => []); // The selected frame may have navigated away while the vault guard ran.
  return res.some(r => r.result === true);
}
