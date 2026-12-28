import { websiteIconUrl } from '../platform/website-icon.js';
import { acct } from './accounts.js';
import { h } from './dom.js';
import { popup } from './state.js';

// Share requests across duplicate logins and searches only while the unlocked list exists.
const caches = new WeakMap();
const pending = new WeakMap();
const maxIconBytes = 256 * 1024;
let observer;

async function loadIcon(url) {
  const response = await fetch(url, {
    credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', cache: 'no-store',
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok || Number(response.headers.get('content-length')) > maxIconBytes) return;
  const blob = await response.blob();
  // Some self-hosted servers use application/octet-stream. Verify by decoding as an image.
  if (blob.size && blob.size <= maxIconBytes) return blob;
}

async function showIcon(icon, item) {
  const url = websiteIconUrl(acct(item.a)?.server, item);
  if (!url) return;
  let cache = caches.get(popup.vault);
  if (!cache) caches.set(popup.vault, cache = new Map());
  if (!cache.has(url)) {
    if (cache.size >= 128) cache.delete(cache.keys().next().value);
    cache.set(url, loadIcon(url).catch(() => null));
  }
  const blob = await cache.get(url);
  if (!blob || !icon.isConnected) return;
  const src = URL.createObjectURL(blob);
  try {
    const image = h('img', { alt: '', src });
    await image.decode();
    if (icon.isConnected) icon.replaceChildren(image);
  } catch { /* Keep the local globe if the response cannot be decoded. */ }
  finally { URL.revokeObjectURL(src); }
}

export function codeIcon(item) {
  const icon = h('span', { className: 'code-icon', ariaHidden: 'true' }, h('img', { alt: '', src: '../icons/globe.svg' }));
  if (popup.settings.showCodeIcons === false) return icon;
  pending.set(icon, item);
  observer ??= new IntersectionObserver((entries, source) => {
    if (source !== observer) return;
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting || !target.isConnected || !pending.has(target)) continue;
      source.unobserve(target);
      void showIcon(target, pending.get(target));
      pending.delete(target);
    }
  });
  observer.observe(icon);
  return icon;
}

export function clearCodeIcons() {
  observer?.disconnect();
  observer = undefined;
}
