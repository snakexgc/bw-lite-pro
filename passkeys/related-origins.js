import { relatedOrigin } from '../platform/domains.js';

// e.g. www.facebook.com signing in with rpId accounts.meta.com, allowed by https://accounts.meta.com/.well-known/webauthn
export async function relatedOrigins(rpId, origin) {
  let timeout;
  try {
    let signal;
    if (typeof AbortSignal.timeout === 'function') signal = AbortSignal.timeout(5000);
    else {
      const controller = new AbortController();
      timeout = setTimeout(() => controller.abort(), 5000);
      signal = controller.signal;
    }
    const r = await fetch(`https://${rpId}/.well-known/webauthn`, { credentials: 'omit', referrerPolicy: 'no-referrer',
      signal });
    return r.ok && r.headers.get('content-type')?.includes('application/json') === true && relatedOrigin(await r.json(), origin);
  } catch { return false; }
  finally { if (timeout !== undefined) clearTimeout(timeout); }
}
