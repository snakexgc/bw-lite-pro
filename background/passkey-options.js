import * as bw from '../platform/bitwarden.js';
import { supportsPasskeyDescriptor } from '../platform/passkey.js';

// WebAuthn credential IDs are at most 1023 bytes, or 1364 unpadded base64url characters.
const validDescriptor = (d) => d && typeof d === 'object' && typeof d.id === 'string' && d.id.length > 0 && d.id.length <= 1364
  && (d.transports === undefined || Array.isArray(d.transports) && d.transports.every((t) => typeof t === 'string'));

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function validBase64url(value) {
  if (typeof value !== 'string') return false;
  try { return value === '' || bw.b64u(bw.credIdBytes('b64.' + value)) === value; }
  catch { return false; }
}

// A nonempty user handle can contain up to 64 bytes.
const validUserHandle = handle => typeof handle === 'string' && handle.length > 0 && handle.length <= 86 && validBase64url(handle);

const validPrfInput = input => isRecord(input) && validBase64url(input.first) &&
  (input.second === undefined || validBase64url(input.second));

function validPrfMap(inputs, allowed) {
  if (!isRecord(inputs)) return false;
  const ids = new Set(allowed.map(d => d.id));
  return Object.entries(inputs).every(([id, input]) => id && ids.has(id) && validBase64url(id) && validPrfInput(input));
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
  if (kind === 'create') return prf === undefined;
  const { allowCredentials: allowed = [] } = o;
  if (kind !== 'get' || !Array.isArray(allowed) || !allowed.every(validDescriptor)) return false;
  // PRF is optional during assertion. A valid input can accompany a regular signature.
  if (prf !== undefined && (!isRecord(prf) || (prf.eval !== undefined && !validPrfInput(prf.eval)) ||
      (prf.evalByCredential !== undefined && !validPrfMap(prf.evalByCredential, allowed)))) return false;
  return !allowed.length || allowed.some(supportsPasskeyDescriptor);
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
  return kind === 'get' && (o.rpId === undefined || (typeof o.rpId === 'string' && o.rpId.length > 0));
};

export { validPasskeyOptions };
