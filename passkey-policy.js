// Firefox can enforce a Permissions-Policy header without exposing document.featurePolicy.
// Only its package requests webRequest, and only top-level document responses are observed.
// A content script binds the resulting two booleans at document_start. Frame trees without
// a browser-provided effective policy continue to use the native WebAuthn client.
function headerAllows(headers, feature, origin) {
  for (const { name, value } of headers) {
    const key = name.toLowerCase();
    if (key !== 'permissions-policy' && key !== 'feature-policy') continue;
    if (typeof value !== 'string') return false;
    for (const part of value.toLowerCase().split(key === 'permissions-policy' ? ',' : ';')) {
      const directive = part.trim();
      if (!directive.startsWith(feature)) continue;
      const rule = directive.slice(feature.length).trim();
      if (key === 'feature-policy') {
        if (!rule.split(/\s+/).some(token => token === '*' || token === "'self'" || token === origin)) return false;
      } else {
        if (rule === '=*' || /^=\s*\*$/.test(rule)) continue;
        const list = /^=\s*\(([^()]*)\)$/.exec(rule);
        if (!list || !list[1].trim().split(/\s+/).some(token => token === '*' || token === 'self' ||
            token === '"' + origin + '"')) return false;
      }
    }
  }
  return true;
}

export function topLevelPasskeyPolicy(api) {
  const tabs = new Map();
  api.webRequest?.onHeadersReceived.addListener(event => {
    const { tabId, url, timeStamp, statusCode, responseHeaders } = event;
    if (tabId < 0 || (statusCode >= 300 && statusCode < 400 && statusCode !== 304)) return;
    const records = tabs.get(tabId) || { entries: [], evicted: 0 };
    const origin = new URL(url).origin;
    const allowed = kind => statusCode !== 304 && Array.isArray(responseHeaders) &&
      headerAllows(responseHeaders, 'publickey-credentials-' + kind, origin);
    records.entries.push({ url: url.split('#')[0], time: timeStamp, create: allowed('create'), get: allowed('get') });
    if (records.entries.length > 8) records.evicted = Math.max(records.evicted, records.entries.shift().time);
    tabs.set(tabId, records);
  }, { urls: ['https://*/*', 'http://localhost/*'], types: ['main_frame'] }, ['responseHeaders']);
  api.tabs.onRemoved.addListener(id => tabs.delete(id));
  return (sender, started) => {
    const records = tabs.get(sender.tab?.id);
    if (sender.frameId !== 0 || !records || !Number.isFinite(started) || started <= records.evicted) return null;
    // If two same-URL navigations overlap, apply the intersection. A later response
    // must never grant a permission denied to the document which made this request.
    const possible = records.entries.filter(r => r.url === sender.url.split('#')[0] && r.time >= started - 2);
    return possible.length ? { get: possible.every(r => r.get), create: possible.every(r => r.create) } : null;
  };
}
