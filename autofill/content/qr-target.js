// A right click records a target, never its pixels. Only the extension's native
// menu action can request an image, and it can consume that target only once.
(() => {
  if (globalThis.bwliteQrInstalled) return;
  globalThis.bwliteQrInstalled = true;
  let pending;
  addEventListener('contextmenu', e => {
    if (!e.isTrusted) return;
    const el = e.composedPath()[0];
    pending = el instanceof Element ? { el: new WeakRef(el.closest('img,canvas,svg') ?? el),
      x: e.clientX, y: e.clientY, at: performance.now(), href: location.href } : null;
  }, true);
  addEventListener('pagehide', () => { pending = null; });

  function read(click) {
    const el = click.el.deref();
    if (!el?.isConnected || click.href !== location.href || performance.now() - click.at > 60000 ||
        document.hidden || globalThis.origin === 'null') return null;
    const rect = el.getBoundingClientRect();
    if (click.x < rect.left || click.x > rect.right || click.y < rect.top || click.y > rect.bottom) return null;
    // Use the pixels already loaded by the page. Never request an image URL,
    // which may contain a setup key or require the user's login cookies.
    if (el instanceof HTMLImageElement || el instanceof HTMLCanvasElement) {
      const width = el.naturalWidth || el.width, height = el.naturalHeight || el.height;
      const scale = Math.min(1, 1536 / Math.max(width, height));
      try {
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(el, 0, 0, canvas.width, canvas.height);
        return { png: canvas.toDataURL('image/png') };
      } catch { /* Cross-origin images require a crop of the visible tab. */ }
    }
    if (window !== top || window.visualViewport?.scale !== 1) return null;
    const graphic = el.matches('img,canvas,svg') || (rect.width <= 640 && rect.height <= 640 && rect.width >= 80 && rect.height >= 80);
    const left = Math.max(0, graphic ? rect.left : click.x - 240);
    const topEdge = Math.max(0, graphic ? rect.top : click.y - 240);
    const right = Math.min(innerWidth, graphic ? rect.right : click.x + 240);
    const bottom = Math.min(innerHeight, graphic ? rect.bottom : click.y + 240);
    return { crop: [left / innerWidth, topEdge / innerHeight, (right - left) / innerWidth, (bottom - topEdge) / innerHeight] };
  }

  chrome.runtime.onMessage.addListener((m, _sender, reply) => {
    if (!m?.bwliteQrTarget || m.href !== location.href) return;
    const click = pending;
    pending = null;
    reply(click ? read(click) : null);
  });
})();
