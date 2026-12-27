import { post, responseValue } from '../platform/transport.js';
import { urls } from '../platform/environment.js';
import { protocolError } from '../platform/crypto.js';
import { anonymousConfig, sdkPreloginFlag } from '../platform/config-cache.js';
import { sdkPasswordPrelogin } from '../platform/sdk.js';

const kdfSalt = (kdf, email) => kdf.unlockSalt ?? email.trim().toLowerCase();
const pendingPrelogins = new Map();
const failed = () => protocolError('preloginFailed', 'Could not reach the server (prelogin failed)');

function readKdf(settings, salt) {
  const kdf = {
    kdf: responseValue(settings, 'KdfType'),
    kdfIterations: responseValue(settings, 'Iterations'),
  };
  if (kdf.kdf === 1) {
    kdf.kdfMemory = responseValue(settings, 'Memory');
    kdf.kdfParallelism = responseValue(settings, 'Parallelism');
  }
  // Apply the same normalization when deriving the unlock and login keys.
  if (typeof salt === 'string') kdf.unlockSalt = salt.trim().toLowerCase();
  return kdf;
}

async function prelogin(server, email, deviceId, storage) {
  // A login form can retain its resolved prefetch until password submission.
  // Other callers share only the concurrent lookup for that server and device.
  const normalized = email.trim().toLowerCase();
  const key = JSON.stringify([urls(server).identity, deviceId, normalized]);
  if (!pendingPrelogins.has(key)) {
    pendingPrelogins.set(key, fetchPrelogin(server, normalized, deviceId, storage)
      .finally(() => pendingPrelogins.delete(key)));
  }
  return pendingPrelogins.get(key);
}

async function fetchPrelogin(server, email, deviceId, storage) {
  const config = await anonymousConfig(server, deviceId, storage);
  const sdk = config?.features[sdkPreloginFlag] === true;
  let kdf;
  if (sdk) {
    let model;
    try { model = await sdkPasswordPrelogin(server, deviceId, email); }
    catch { throw failed(); }
    const { pBKDF2, argon2id } = model.kdf;
    if ((!pBKDF2 && !argon2id) || typeof model.salt !== 'string') throw failed();
    kdf = readKdf({ ...(pBKDF2 ?? argon2id), kdfType: pBKDF2 ? 0 : 1 }, model.salt);
  } else {
    const result = await post(`${urls(server).identity}/accounts/prelogin/password`, { email }, deviceId);
    const settings = responseValue(result.json, 'KdfSettings');
    if (![200, 201].includes(result.status) || !settings) throw failed();
    kdf = readKdf(settings);
  }
  // The pinned Rust model casts signed i32 fields to u32. Reject an overflowing
  // result before running any KDF, including a negative field reinterpreted as u32.
  const atLeast = (value, minimum) => Number.isSafeInteger(value) && value >= minimum && (!sdk || value <= 0x7fffffff);
  if (kdf.kdf !== 0 && kdf.kdf !== 1) throw protocolError('unsupportedKdf', `Unsupported KDF ${kdf.kdf}`, kdf.kdf);
  if (!atLeast(kdf.kdfIterations, kdf.kdf === 0 ? 5000 : 2) ||
      (kdf.kdf === 1 && (!atLeast(kdf.kdfMemory, 16) || !atLeast(kdf.kdfParallelism, 1)))) {
    throw protocolError('invalidPreloginKdf', 'The server returned invalid password derivation parameters');
  }
  return kdf;
}

export { kdfSalt, prelogin, readKdf };
