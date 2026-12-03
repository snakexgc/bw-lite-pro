import { post, responseValue, vaultFetch } from '../platform/transport.js';
import { urls } from '../platform/environment.js';
import { protocolError } from '../platform/crypto.js';

const kdfSalt = (kdf, email) => kdf.unlockSalt ?? email.trim().toLowerCase();

const preloginFlags = new Map();

const configCacheKey = (api, deviceId) => `prelogin-config:${encodeURIComponent(api)}:${deviceId ?? ''}`;

const configRefreshInterval = 3600e3;

async function sdkPasswordPrelogin(api, deviceId, storage) {
  const key = configCacheKey(api, deviceId);
  let state = preloginFlags.get(key);
  if (!state) preloginFlags.set(key, state = { expires: 0, sdk: false });
  if (Date.now() < state.expires) return state.sdk;
  state.pending ??= (async () => {
    const stored = storage ? (await storage.get(key).catch(() => ({})))[key] : null;
    if (typeof stored?.sdk === 'boolean' && Number.isFinite(stored.expires) && stored.expires > state.expires) {
      state.sdk = stored.sdk;
      state.expires = stored.expires;
      if (Date.now() < state.expires) return state.sdk;
    }
    const response = await vaultFetch(`${api}/config`, { method: 'GET', headers: {
      Accept: 'application/json', ...(deviceId && { 'Device-Identifier': deviceId }),
    } });
    if (response.status !== 200 || !response.headers.get('content-type')?.includes('application/json')) return state.sdk;
    const config = await response.json();
    state.sdk = responseValue(config, 'FeatureStates')?.['pm-27060-password-prelogin-from-sdk'] === true;
    state.expires = Date.now() + configRefreshInterval;
    if (storage) await storage.set({ [key]: { sdk: state.sdk, expires: state.expires } }).catch(() => {});
    return state.sdk;
  })().catch(() => state.sdk).finally(() => { state.pending = undefined; });
  // A slow config server does not hold up login. Keep the request in flight to refresh the cache.
  let timeout;
  const fallback = new Promise(resolve => { timeout = setTimeout(() => resolve(state.sdk), 800); });
  try { return await Promise.race([state.pending, fallback]); }
  finally { clearTimeout(timeout); }
}

function readKdf(response, settings, salt) {
  const kdf = {
    kdf: responseValue(settings, 'KdfType') ?? responseValue(response, 'Kdf'),
    kdfIterations: responseValue(settings, 'Iterations') ?? responseValue(response, 'KdfIterations'),
    kdfMemory: responseValue(settings, 'Memory') ?? responseValue(response, 'KdfMemory'),
    kdfParallelism: responseValue(settings, 'Parallelism') ?? responseValue(response, 'KdfParallelism'),
  };
  if (typeof salt === 'string') kdf.unlockSalt = salt;
  return kdf;
}

async function prelogin(server, email, deviceId, storage) {
  const { api, identity } = urls(server);
  const sdk = await sdkPasswordPrelogin(api, deviceId, storage);
  const request = { email: email.trim().toLowerCase() };
  const result = await post(`${identity}/accounts/prelogin/password`, request, deviceId, true, sdk);
  const failed = sdk ? result.status >= 400 : ![200, 201].includes(result.status);
  if (failed || !result.json) throw protocolError('preloginFailed', 'Could not reach the server (prelogin failed)');
  const { json } = result;
  const salt = sdk ? responseValue(json, 'Salt') : undefined;
  if (sdk && salt != null && typeof salt !== 'string') throw protocolError('preloginFailed', 'Invalid password derivation salt');
  const kdf = readKdf(json, responseValue(json, 'KdfSettings'), salt);
  const atLeast = (value, minimum) => Number.isSafeInteger(value) && value >= minimum;
  if (kdf.kdf !== 0 && kdf.kdf !== 1) throw protocolError('unsupportedKdf', `Unsupported KDF ${kdf.kdf}`, kdf.kdf);
  if (!atLeast(kdf.kdfIterations, kdf.kdf === 0 ? 5000 : 2) ||
      (kdf.kdf === 1 && (!atLeast(kdf.kdfMemory, 16) || !atLeast(kdf.kdfParallelism, 1)))) {
    throw protocolError('invalidPreloginKdf', 'The server returned weaker key derivation settings than Bitwarden allows');
  }
  return kdf;
}

export { kdfSalt, prelogin, readKdf };
