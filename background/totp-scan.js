import { http } from './platform.js';
import { popupUrl } from '../platform/extension.js';
import { readTotpImage } from '../platform/qr-image.js';

// Deliver a scan to one extension window. No image, URL or secret goes into
// extension storage. The opaque ticket expires even if the window never loads.
const scans = new Map();
const scanUrl = ticket => popupUrl() + '?totpScan=' + ticket;

export function deliverTotpScan(message, sender, reply) {
  const ticket = message?.bwliteTakeTotpScan;
  if (!ticket || sender.id !== chrome.runtime.id || sender.frameId > 0 || !scans.has(ticket) || sender.url !== scanUrl(ticket)) return;
  const scan = scans.get(ticket);
  scans.delete(ticket);
  reply(scan.until > Date.now() ? scan.result : null);
}

async function scan(info, tab) {
  const frameId = info.frameId ?? 0;
  const href = frameId === 0 ? tab.url : info.frameUrl;
  if (!Number.isInteger(frameId) || frameId < 0 || !http(href)) return null;
  const current = async () => {
    const now = await chrome.tabs.get(tab.id);
    return now.active && now.windowId === tab.windowId && !now.pendingUrl && now.url === tab.url;
  };
  const target = await chrome.tabs.sendMessage(tab.id, { bwliteQrTarget: true, href }, { frameId });
  if (!target || !await current()) return null;
  let png = target.png;
  if (!png && frameId === 0 && target.crop) {
    png = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
    if (!await current()) return null;
  }
  if (typeof png !== 'string' || !png.startsWith('data:image/png;base64,') || png.length > 32 * 1024 * 1024) return null;
  return readTotpImage(await (await fetch(png)).blob(), target.crop);
}

export async function handleQrMenu(info, tab) {
  if (info.menuItemId !== 'scanTotpQr' || !Number.isInteger(tab?.id) || !tab.active || tab.pendingUrl ||
      !http(tab.url) || tab.url !== info.pageUrl) return;
  const result = await scan(info, tab).catch(() => null);
  const ticket = crypto.randomUUID();
  // Match the browser's page, never a URL or issuer supplied by the QR code.
  // A third-party frame must not preselect a login for its embedding site.
  const pageUrl = !info.frameId || (http(info.frameUrl) && new URL(info.frameUrl).origin === new URL(tab.url).origin)
    ? tab.url : null;
  const draft = { ...(result || { error: 'codesQrFailed' }), pageUrl };
  scans.set(ticket, { until: Date.now() + 30000, result: draft });
  setTimeout(() => scans.delete(ticket), 30000);
  const url = scanUrl(ticket);
  try {
    if (chrome.windows?.create) await chrome.windows.create({ type: 'popup', width: 465, height: 650, url });
    else await chrome.tabs.create({ url });
  } catch { scans.delete(ticket); }
}
