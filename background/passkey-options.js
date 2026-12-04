import * as bw from '../platform/bitwarden.js';

// WebAuthn says to ignore unknown transports and descriptors of an unknown type (popup.js ids() skips those).
const validDescriptor = (d) => d && typeof d === 'object' && typeof d.id === 'string' && d.id.length > 0 && d.id.length < 1000
  && (d.transports === undefined || Array.isArray(d.transports) && d.transports.every((t) => typeof t === 'string'));

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function validUserHandle(handle) {
  if (typeof handle !== 'string' || !/^[\w-]{2,86}$/.test(handle)) return false;
  try {
    const bytes = bw.credIdBytes('b64.' + handle);
    return bytes.length <= 64 && bw.b64u(bytes) === handle;
  } catch { return false; }
}

const supportedPasskeyOptions = (kind, o) => {
  // The platform authenticator supports discoverable credentials and master-password verification.
  const preference = kind === 'get' ? o.userVerification : o.authenticatorSelection?.userVerification;
  if (preference !== undefined && !['required', 'preferred', 'discouraged'].includes(preference)) return false;
  if (o.authenticatorSelection?.authenticatorAttachment === 'cross-platform' || o.attestation === 'enterprise') return false;
  // A legacy U2F AppID may accompany ordinary RP-scoped credentials. We sign only for the RP ID and omit the extension output.
  const { appid, appidExclude, largeBlob, prf } = o.extensions ?? {};
  if ((kind === 'get' && appid !== undefined && typeof appid !== 'string') || appidExclude ||
      largeBlob?.support === 'required' || largeBlob?.write !== undefined || largeBlob?.read) return false;
  if (prf !== undefined) {
    // Empty assertion inputs request no PRF output. Creation and actual evaluations need a PRF-capable authenticator.
    const byCredential = prf?.evalByCredential;
    if (kind !== 'get' || !isRecord(prf) || prf.eval !== undefined ||
        (byCredential !== undefined && (!isRecord(byCredential) || Object.keys(byCredential).length))) return false;
  }
  if (kind === 'get' && Array.isArray(o.allowCredentials) && o.allowCredentials.length &&
      o.allowCredentials.every(d => Array.isArray(d?.transports) && d.transports.length && !d.transports.includes('internal'))) return false;
  return kind === 'get' || kind === 'create';
};

const validPasskeyOptions = (kind, o) => {
  if (!o || typeof o !== 'object' || typeof o.challenge !== 'string' || !o.challenge.length || o.challenge.length > 16384) return false; // Google sends ~1.7k chars
  if (!supportedPasskeyOptions(kind, o)) return false;
  if (kind === 'create') return o.rp && typeof o.rp === 'object' && typeof o.rp.name === 'string' && o.rp.name.length < 1000
    && (o.rp.id === undefined || (typeof o.rp.id === 'string' && o.rp.id.length > 0))
    && o.user && typeof o.user === 'object' && validUserHandle(o.user.id) && typeof o.user.name === 'string' && typeof o.user.displayName === 'string'
    // an empty list means ES256 and RS256; params of an unknown type are ignored
    && Array.isArray(o.pubKeyCredParams) && o.pubKeyCredParams.every((p) => p && typeof p === 'object' && Number.isInteger(p.alg))
    && (!o.pubKeyCredParams.length || o.pubKeyCredParams.some((p) => p.alg === -7 && (p.type ?? 'public-key') === 'public-key'))
    && (!o.excludeCredentials || (Array.isArray(o.excludeCredentials) && o.excludeCredentials.every(validDescriptor)));
  return kind === 'get' && (o.rpId === undefined || (typeof o.rpId === 'string' && o.rpId.length > 0))
    && (!o.allowCredentials || (Array.isArray(o.allowCredentials) && o.allowCredentials.every(validDescriptor)));
};

export { validPasskeyOptions };
