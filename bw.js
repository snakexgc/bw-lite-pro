// Bitwarden protocol: key derivation, EncString crypto, API calls, TOTP. No chrome.* here so it runs in Node tests too.
import { PUBLIC_SUFFIX_LIST } from './vendor/public_suffix_list.js';
import { cipherBlob, decryptCoseValue, encryptCoseValue, isVaultKey, openCipherBlob, sealCipherBlob, vaultKeyId, verifySecurityState } from './cipher-blob.js';
const subtle = crypto.subtle, te = new TextEncoder(), td = new TextDecoder();
const protocolVersion = '2026.11.0';
const tokenRefreshWindow = 5 * 60e3;
const jsonType = 'application/json; charset=utf-8';
const formType = 'application/x-www-form-urlencoded; charset=utf-8';

function browserDevice() {
  const ua = globalThis.navigator?.userAgent ?? '';
  const brands = globalThis.navigator?.userAgentData?.brands ?? [];
  if (/ (?:Firefox|Gecko)\//.test(ua)) return { type: '3', name: 'Firefox' };
  if (brands.some(({ brand }) => brand === 'DuckDuckGo')) return { type: '27', name: 'DuckDuckGo' };
  if (/ OPR\//.test(ua)) return { type: '4', name: 'Opera' };
  if (/ Edg\//.test(ua)) return { type: '5', name: 'Edge' };
  if (/ Vivaldi\//.test(ua)) return { type: '19', name: 'Vivaldi' };
  if (/ Chrome\//.test(ua) || !/ Safari\//.test(ua)) return { type: '2', name: 'Chrome' };
  return { type: '20', name: 'Safari' };
}

function protocolError(messageId, message, ...messageArgs) {
  return Object.assign(new Error(message), { messageId, messageArgs });
}

export const b64 = (buf) => {
  const a = new Uint8Array(buf);
  if (a.toBase64) return a.toBase64();
  let s = '';
  for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode(...a.subarray(i, i + 0x8000));
  return btoa(s);
};
export const unb64 = (s) => {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(s);
  const bin = atob(s), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
const concat = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
const sha256 = async (data) => new Uint8Array(await subtle.digest('SHA-256', typeof data === 'string' ? te.encode(data) : data));
const hmac = async (key, data, hash = 'SHA-256') =>
  new Uint8Array(await subtle.sign('HMAC', await subtle.importKey('raw', key, { name: 'HMAC', hash }, false, ['sign']), data));

export function vaultServerUrl(server) {
  const invalid = () => protocolError('invalidVaultServer', 'Enter a server URL without credentials, a query or a fragment');
  if (typeof server !== 'string' || !/^https?:\/\/[^/?#\\\s]/i.test(server.trim())
    || /[?#\\\u0000-\u001f\u007f]/u.test(server.trim())) throw invalid();
  let url;
  try { url = new URL(server.trim()); } catch { throw invalid(); }
  if (url.username || url.password) throw invalid();
  // URL canonicalizes IPv4 and IPv6 before the loopback test. DNS suffixes do not qualify.
  const host = url.hostname;
  const loopback = host === 'localhost' || host === 'localhost.' || host === '[::1]' || /^127(?:\.\d{1,3}){3}$/.test(host)
    || /^\[::ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4}\]$/.test(host);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback))
    throw protocolError('vaultRequiresHttps', 'Use HTTPS for a remote vault server');
  url.pathname = url.pathname.replace(/\/+$/, '');
  return url;
}

const cloudVaultDomain = base => /^https:\/\/vault\.(bitwarden\.(?:com|eu)|bitwarden-gov\.com)\/?$/.exec(base)?.[1];

export function urls(server) {
  const base = vaultServerUrl(server).href.replace(/\/$/, '');
  const domain = cloudVaultDomain(base);
  if (domain) return { api: `https://api.${domain}`, identity: `https://identity.${domain}` };
  return { api: `${base}/api`, identity: `${base}/identity` };
}

// --- keys ---------------------------------------------------------------

export async function makeMasterKey(password, email, kdf) {
  const salt = te.encode(kdfSalt(kdf, email));
  if (kdf.kdf === 0) {
    const k = await subtle.importKey('raw', te.encode(password), 'PBKDF2', false, ['deriveBits']);
    return new Uint8Array(await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: kdf.kdfIterations }, k, 256));
  }
  if (kdf.kdf === 1) {
    if (!globalThis.hashwasm) { // loaded on demand so PBKDF2 accounts never pay for it
      await new Promise((resolve, reject) =>
        document.head.append(Object.assign(document.createElement('script'), { src: 'vendor/argon2.umd.min.js', onload: resolve, onerror: reject })));
    }
    return globalThis.hashwasm.argon2id({
      password, salt: await sha256(salt), iterations: kdf.kdfIterations, memorySize: kdf.kdfMemory * 1024,
      parallelism: kdf.kdfParallelism, hashLength: 32, outputType: 'binary',
    });
  }
  throw protocolError('unsupportedKdf', `Unsupported KDF ${kdf.kdf}`, kdf.kdf);
}

export async function passwordHash(masterKey, password) {
  const k = await subtle.importKey('raw', masterKey, 'PBKDF2', false, ['deriveBits']);
  return b64(await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: te.encode(password), iterations: 1 }, k, 256));
}

// HKDF-Expand only (Bitwarden skips the extract step), one 32-byte block each for enc and mac.
export const stretch = async (mk) => concat(await hmac(mk, concat(te.encode('enc'), [1])), await hmac(mk, concat(te.encode('mac'), [1])));

// --- EncString (type 2: AES-256-CBC + HMAC-SHA256; type 4: RSA-OAEP-SHA1) ---

// Imported CryptoKeys per key object: a vault decrypt reuses the same few keys thousands of times.
const keyCache = new WeakMap();
function cryptoKeys(key) {
  if (!keyCache.has(key)) {
    const bytes = key instanceof Uint8Array ? key : new Uint8Array(key);
    keyCache.set(key, Promise.all([
      subtle.importKey('raw', bytes.subarray(0, 32), 'AES-CBC', false, ['encrypt', 'decrypt']),
      subtle.importKey('raw', bytes.subarray(32), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']),
    ]));
  }
  return keyCache.get(key);
}

// The caller owns this buffer and has finished using it (for example, a locked account).
export function clearKey(key) {
  if (!key) return;
  keyCache.delete(key);
  key.fill(0);
}

export async function decrypt(s, key) {
  const [type, rest] = [s.slice(0, s.indexOf('.')), s.slice(s.indexOf('.') + 1)];
  if (type === '7') {
    try { return await decryptCoseValue(unb64(rest), key); }
    catch { throw protocolError('macMismatch', 'Authentication failed for the encrypted value'); }
  }
  if (type !== '2') throw protocolError('unsupportedEncryption', `Unsupported EncString type ${type}`, type);
  const [iv, ct, mac] = rest.split('|').map(unb64);
  const [aes, hmacKey] = await cryptoKeys(key);
  if (!(await subtle.verify('HMAC', hmacKey, mac, concat(iv, ct)))) throw protocolError('macMismatch', 'MAC mismatch');
  return new Uint8Array(await subtle.decrypt({ name: 'AES-CBC', iv }, aes, ct));
}
export async function decStr(s, key) {
  if (!s) return '';
  const bytes = await decrypt(s, key);
  try { return td.decode(bytes); }
  finally { bytes.fill(0); }
}

async function encryptParts(data, key) {
  if (typeof data === 'string') data = te.encode(data);
  const iv = crypto.getRandomValues(new Uint8Array(16));
  const [aes, hmacKey] = await cryptoKeys(key);
  const ct = new Uint8Array(await subtle.encrypt({ name: 'AES-CBC', iv }, aes, data));
  return { iv, ct, mac: await subtle.sign('HMAC', hmacKey, concat(iv, ct)) };
}

export async function encrypt(data, key) {
  if (key.length !== 64) return '7.' + b64(await encryptCoseValue(data, key));
  const { iv, ct, mac } = await encryptParts(data, key);
  return `2.${b64(iv)}|${b64(ct)}|${b64(mac)}`;
}

export const wrapVaultKey = async (value, key) => key.length === 64 ? encrypt(value, key) : '7.' + b64(await encryptCoseValue(value, key, true));

export function vaultKeyBytes(encoded) {
  if (typeof encoded !== 'string') return null;
  try {
    const key = unb64(encoded);
    if (isVaultKey(key)) return key;
    key.fill(0);
  } catch { /* An invalid session key is locked. */ }
  return null;
}

// Bitwarden's binary EncArrayBuffer stores the MAC before the ciphertext.
export async function encryptFile(data, key) {
  const { iv, ct, mac } = await encryptParts(data, key);
  return new Blob([Uint8Array.of(2), iv, mac, ct], { type: 'application/octet-stream' });
}

// --- API ----------------------------------------------------------------

function vaultFetch(url, options) {
  const device = browserDevice();
  const headers = {
    'Device-Type': device.type, 'Bitwarden-Client-Name': 'browser',
    'Bitwarden-Client-Version': protocolVersion, 'Bitwarden-Package-Type': `${device.name} Extension`,
    ...(options.method === 'GET' && { 'Cache-Control': 'no-store', Pragma: 'no-cache' }),
    ...options.headers,
  };
  return fetch(url, { ...options, headers, credentials: 'include', cache: 'no-store' });
}

// The browser SDK uses client-managed bearer tokens and the WASM Fetch defaults.
export function sdkFetch(deviceId, url, options) {
  return fetch(url, { ...options, headers: {
    'Device-Type': browserDevice().type,
    'Bitwarden-Client-Name': 'browser',
    'Bitwarden-Client-Version': protocolVersion,
    ...(deviceId && { 'Device-Identifier': deviceId }),
    ...options.headers,
  } });
}

async function post(url, body, deviceId, expectJson = true, sdk = false) {
  const form = body instanceof URLSearchParams;
  const headers = { 'Content-Type': form ? formType : sdk ? 'application/json' : jsonType };
  if (!sdk && expectJson) headers.Accept = 'application/json';
  if (!sdk && deviceId) headers['Device-Identifier'] = deviceId;
  const payload = form ? Array.from(body, ([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join('&')
    : JSON.stringify(body);
  const options = { method: 'POST', headers, body: payload };
  const r = await (sdk ? sdkFetch(deviceId, url, options) : vaultFetch(url, options));
  const contentType = r.headers?.get('content-type') ?? '';
  const json = expectJson && /application\/(?:problem\+)?json/i.test(contentType) ? await r.json() : undefined;
  return { ok: r.ok, status: r.status, json };
}

const kdfSalt = (kdf, email) => kdf.unlockSalt ?? email.trim().toLowerCase();
const responseValue = (obj, name) => obj?.[name[0].toLowerCase() + name.slice(1)] ?? obj?.[name];
export const cipherCollectionIds = raw => responseValue(raw, 'SharedFolderIds') ?? responseValue(raw, 'CollectionIds');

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
    if (storage) await storage.set({ [key]: { sdk: state.sdk, expires: state.expires,
      gitHash: responseValue(config, 'GitHash') } }).catch(() => {});
    return state.sdk;
  })().catch(() => state.sdk).finally(() => { state.pending = undefined; });
  // A slow config server does not hold up login. Keep the request in flight to refresh the cache.
  let timeout;
  const fallback = new Promise(resolve => { timeout = setTimeout(() => resolve(state.sdk), 800); });
  try { return await Promise.race([state.pending, fallback]); }
  finally { clearTimeout(timeout); }
}

export async function usesReleasedCollectionApi(session, storage, authorize) {
  const { server } = session;
  const cloud = cloudVaultDomain(vaultServerUrl(server).href);
  const releasedBuild = '594bc2ee25617001ac0c0420060f8fc5cc723b29';
  const key = configCacheKey(urls(server).api, await session.getDeviceId?.());
  const buildKey = key + ':collection-build';
  const cached = await storage.get([key, buildKey]).catch(() => ({}));
  const now = Date.now();
  const known = [cached[key], cached[buildKey]].filter(entry =>
    typeof entry?.gitHash === 'string' && Number.isFinite(entry.expires) && now < entry.expires)
    .sort((a, b) => b.expires - a.expires)[0];
  let gitHash = known?.gitHash;
  if (!gitHash && (cloud || cached[key]?.gitHash === releasedBuild || cached[buildKey]?.gitHash === releasedBuild)) {
    const config = await api(session, '/config', 'GET', undefined, authorize);
    gitHash = responseValue(config, 'GitHash');
    if (typeof gitHash === 'string') {
      await storage.set({ [buildKey]: { gitHash, expires: Date.now() + configRefreshInterval } }).catch(() => {});
    }
  }
  // Cloud v2026.11.1 and Chrome v2026.11.0 still use the collections terminology on the wire.
  return gitHash === releasedBuild;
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

export async function prelogin(server, email, deviceId, storage) {
  const { api, identity } = urls(server);
  const sdk = await sdkPasswordPrelogin(api, deviceId, storage);
  const request = { email: email.trim().toLowerCase() };
  const result = await post(`${identity}/accounts/prelogin/password`, request, deviceId, true, sdk);
  if (result.status !== 200 || !result.json) throw protocolError('preloginFailed', 'Could not reach the server (prelogin failed)');
  const { json } = result;
  const kdf = readKdf(json, responseValue(json, 'KdfSettings'), sdk ? responseValue(json, 'Salt') : undefined);
  const atLeast = (value, minimum) => Number.isSafeInteger(value) && value >= minimum;
  if (kdf.kdf !== 0 && kdf.kdf !== 1) throw protocolError('unsupportedKdf', `Unsupported KDF ${kdf.kdf}`, kdf.kdf);
  if (!atLeast(kdf.kdfIterations, kdf.kdf === 0 ? 5000 : 2) ||
      (kdf.kdf === 1 && (!atLeast(kdf.kdfMemory, 16) || !atLeast(kdf.kdfParallelism, 1)))) {
    throw protocolError('invalidPreloginKdf', 'The server returned weaker key derivation settings than Bitwarden allows');
  }
  return kdf;
}

const tokens = (j) => ({ access: j.access_token, refresh: j.refresh_token, expires: Date.now() + j.expires_in * 1000 });
const twoFactorProviders = new Map([['2fa', '0'], ['email', '1']]);

async function sendLoginEmail(server, path, body, deviceId) {
  const r = await post(`${urls(server).api}${path}`, body, deviceId, false);
  if (!r.ok) throw protocolError('sendEmailCodeFailed', 'Could not send the email verification code');
}

// code: {kind, value} on the second attempt, using a kind from the challenge's .methods.
// remember: the twoFactorToken an earlier 2FA login returned, tried before asking for a code.
export async function login(server, email, password, deviceId, code, remember, storage) {
  email = email.trim().toLowerCase();
  const kdf = await prelogin(server, email, deviceId, storage);
  return passwordGrant(server, email, password, deviceId, code, remember, kdf);
}

async function passwordGrant(server, email, password, deviceId, code, remember, kdf) {
  const mk = await makeMasterKey(password, email, kdf);
  const provider = twoFactorProviders.get(code?.kind);
  let derived, wrapping;
  try {
    const masterPasswordHash = await passwordHash(mk, password);
    const device = browserDevice();
    const body = new URLSearchParams({
      scope: 'api offline_access',
      client_id: 'browser', deviceType: device.type, deviceIdentifier: deviceId, deviceName: device.name.toLowerCase(),
    });
    if (provider || remember) {
      body.set('twoFactorToken', provider ? code.value : remember);
      body.set('twoFactorProvider', provider ?? '5');
      body.set('twoFactorRemember', provider && code.remember === true ? '1' : '0');
    }
    body.set('grant_type', 'password');
    body.set('username', email);
    body.set('password', masterPasswordHash);
    if (code?.kind === 'device') body.set('newDeviceOtp', code.value);
    const r = await post(`${urls(server).identity}/connect/token`, body);
    const j = r.json ?? {};
    if (r.status !== 200) {
      const continueLogin = (masterPassword, nextCode, rememberedToken) =>
        passwordGrant(server, email, masterPassword, deviceId, nextCode, rememberedToken, kdf);
      const details = responseValue(j, 'TwoFactorProviders2');
      const providers = responseValue(j, 'TwoFactorProviders');
      const ids = details && Object.keys(details).length ? Object.keys(details) : Array.isArray(providers) ? providers.map(String) : [];
      const methods = [...twoFactorProviders].filter(([, id]) => ids.includes(id)).map(([method]) => method);
      if (r.status === 400 && ids.length) {
        if (!methods.length) throw protocolError('unsupportedTwoFactor', 'Use an authenticator app or email for two-step login');
        const challenge = Object.assign(new Error('Two-step login required'), { methods, continueLogin });
        if (methods.includes('email')) challenge.sendEmail = () => sendLoginEmail(server,
          '/two-factor/send-email-login', { email, masterPasswordHash, deviceIdentifier: deviceId,
            ssoEmail2FaSessionToken: '', authRequestAccessCode: '', authRequestId: '' }, deviceId);
        throw challenge;
      }
      const detail = responseValue(responseValue(j, 'ErrorModel'), 'Message') ?? j.error_description ?? j.message;
      if (r.status === 400 && typeof detail === 'string' && /^new device verification required\.?$/i.test(detail.trim())) {
        throw Object.assign(new Error('New device verification required'), { methods: ['device'], continueLogin,
          resendDevice: () => sendLoginEmail(server, '/accounts/resend-new-device-otp', { email, masterPasswordHash }, deviceId) });
      }
      if (detail) throw new Error(detail);
      throw protocolError('loginFailed', `Login failed (${r.status})`, r.status);
    }
    const master = responseValue(responseValue(j, 'UserDecryptionOptions'), 'MasterPasswordUnlock');
    const wrapped = responseValue(master, 'MasterKeyWrappedUserKey') ?? responseValue(master, 'MasterKeyEncryptedUserKey');
    const protectedKey = wrapped || responseValue(j, 'Key');
    const unlockKdf = wrapped ? readKdf(kdf, responseValue(master, 'Kdf'), responseValue(master, 'Salt') ?? kdf.unlockSalt) : kdf;
    const sameDerivation = kdfSalt(unlockKdf, email) === kdfSalt(kdf, email) &&
      ['kdf', 'kdfIterations', 'kdfMemory', 'kdfParallelism'].every(field => (kdf[field] ?? null) === (unlockKdf[field] ?? null));
    const trusted = provider ? code.remember === true : remember;
    if (!protectedKey) throw protocolError('loginIncomplete', 'The server did not return a wrapped vault key');
    derived = sameDerivation ? mk : await makeMasterKey(password, email, unlockKdf);
    wrapping = await stretch(derived);
    const userKey = await decrypt(protectedKey, wrapping);
    if (!isVaultKey(userKey)) {
      clearKey(userKey);
      throw protocolError('invalidVaultCache', 'Invalid vault key');
    }
    return { kdf: sameDerivation ? kdf : unlockKdf, protectedKey, userKey, tokens: tokens(j),
      requireUriChecksums: requiresUriChecksums(j),
      twoFactorToken: trusted ? j.TwoFactorToken || j.twoFactorToken : undefined };
  } finally {
    clearKey(wrapping);
    if (derived !== mk) clearKey(derived);
    clearKey(mk);
  }
}

export async function unlock(password, email, kdf, protectedKey) {
  let master, wrapping;
  try {
    master = await makeMasterKey(password, email, kdf);
    wrapping = await stretch(master);
    return await decrypt(protectedKey, wrapping);
  } catch (e) {
    if (e.messageId === 'macMismatch') throw protocolError('wrongMasterPassword', 'Wrong master password');
    throw e;
  } finally {
    clearKey(wrapping);
    clearKey(master);
  }
}

function accessTokenClaims(accessToken) {
  try { return JSON.parse(atob(accessToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); }
  catch { return {}; }
}

export async function refresh(server, refreshToken, accessToken) {
  const clientId = accessTokenClaims(accessToken)?.client_id ?? 'browser';
  const body = new URLSearchParams({ grant_type: 'refresh_token', client_id: clientId, refresh_token: refreshToken });
  const r = await post(`${urls(server).identity}/connect/token`, body);
  if (r.status !== 200 || !r.json?.access_token) {
    if (r.status === 400 && r.json?.error === 'invalid_grant') throw protocolError('sessionExpired', 'Session expired; log in again with Add vault using the same server and email');
    throw protocolError('refreshFailed', `Token refresh failed (${r.status})`, r.status);
  }
  return { ...tokens(r.json), refresh: r.json.refresh_token || refreshToken };
}

// s: {server, tokens, onTokens(tokens)}. An access-only session cannot refresh.
export async function api(s, path, method = 'GET', body, authorize, { expectJson = true, refreshBefore = false, sdk = false } = {}) {
  const server = s.server, base = new URL(urls(server).api);
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//') || /[\\#\u0000-\u001f\u007f]/u.test(path))
    throw protocolError('invalidVaultApiPath', 'Invalid vault API path');
  const prefix = base.pathname.replace(/\/$/, '');
  const target = new URL(base.origin + prefix + path);
  if (target.origin !== base.origin || !target.pathname.startsWith(prefix + '/'))
    throw protocolError('invalidVaultApiPath', 'Invalid vault API path');
  async function refreshSession() {
    if (authorize && !await authorize()) throw protocolError('vaultClosedDuringSave', 'Vault locked or removed before the save finished');
    const previous = s.tokens;
    const renew = token => refresh(server, token, previous.access);
    const tokens = s.refreshTokens ? await s.refreshTokens(previous, renew) : await renew(previous.refresh);
    if (authorize && !await authorize()) throw protocolError('vaultClosedDuringSave', 'Vault locked or removed before the save finished');
    if (!s.refreshTokens) await s.onTokens?.(tokens);
    s.tokens = tokens;
  }
  function tokenNeedsRefresh() {
    const exp = accessTokenClaims(s.tokens.access)?.exp;
    const expirationTime = Number.isFinite(exp) ? exp * 1000 : s.tokens.expires;
    return s.tokens.refresh && Date.now() > expirationTime - tokenRefreshWindow;
  }
  if (s.tokens.refresh && (refreshBefore || tokenNeedsRefresh())) await refreshSession();
  const multipart = body instanceof FormData;
  const payload = multipart || body == null ? body : JSON.stringify(body);
  const deviceId = sdk ? await s.getDeviceId?.() : undefined;
  const send = async dispatch => {
    if (authorize && !await authorize(dispatch)) throw protocolError('vaultClosedDuringSave', 'Vault locked or removed before the save finished');
    const headers = { Authorization: `Bearer ${s.tokens.access}` };
    if (expectJson && !sdk) headers.Accept = 'application/json';
    if (body != null && !multipart) headers['Content-Type'] = sdk ? 'application/json' : jsonType;
    const options = { method, body: payload, headers };
    return sdk ? sdkFetch(deviceId, target.href, options) : vaultFetch(target.href, options);
  };
  let r = await send(true);
  if (r.status === 401 && !sdk && expectJson) {
    if (tokenNeedsRefresh()) await refreshSession();
    r = await send(false);
  }
  const failed = sdk ? r.status >= 400 && r.status < 600 : ![200, 201, 204].includes(r.status);
  if (failed) {
    const detail = (await r.text()).slice(0, 200);
    throw protocolError('apiFailed', `${method} ${path} failed (${r.status}): ${detail}`, method, path, r.status, detail);
  }
  if (!expectJson) return;
  const type = r.headers.get('content-type') ?? '';
  if (sdk) {
    if (!type.startsWith('application') || !type.includes('json')) {
      throw new Error(`${method} ${path}: expected a JSON response`);
    }
  } else if (r.status === 204 || !type.includes('application/json')) return;
  return r.json();
}

// --- vault --------------------------------------------------------------

export async function checkSyncKey(sync, key) {
  const serverKeyId = responseValue(responseValue(sync, 'UserDecryption'), 'UserKeyId');
  if (typeof serverKeyId === 'string' && serverKeyId && serverKeyId.toLowerCase() !== await vaultKeyId(key)) {
    throw protocolError('vaultKeyChanged', 'The vault encryption key changed. Sign in again to sync it.');
  }
}

export async function syncSecurityVersion(profile, key) {
  if (key.length === 64) return 1;
  const keys = responseValue(profile, 'AccountKeys');
  const signingKey = responseValue(responseValue(keys, 'SignatureKeyPair'), 'WrappedSigningKey');
  const signedState = responseValue(responseValue(keys, 'SecurityState'), 'SecurityState');
  const signedPublicKey = responseValue(responseValue(keys, 'PublicKeyEncryptionKeyPair'), 'SignedPublicKey');
  try {
    if (![signingKey, signedState, signedPublicKey].every(value => typeof value === 'string' && value)) throw new Error();
    return await verifySecurityState({ signingKey, signedState, signedPublicKey }, key, decrypt, unb64);
  } catch {
    throw protocolError('vaultKeyChanged', 'The signed account security state could not be verified');
  }
}

const collator = new Intl.Collator();
const PUBLIC_PASSKEY_FIELDS = ['credentialId', 'rpId', 'userName'];
const summaryFlags = ['note', 'hasPassword', 'hasTotp', 'hasFields', 'reprompt', 'viewPassword', 'autofillDisabled'];
const summaryFields = new Set(['id', 'rev', 'a', 'name', 'username', 'uris', 'm', 'uriStamp', 'passkeys', ...summaryFlags]);
const isString = value => typeof value === 'string';
const optionalString = value => value == null || isString(value);

function isSummary(item) {
  return !!item && Object.keys(item).every(key => summaryFields.has(key)) && isString(item.id) && !!item.id
    && optionalString(item.rev) && optionalString(item.a) && optionalString(item.uriStamp) && isString(item.name) && isString(item.username)
    && Array.isArray(item.uris) && item.uris.every(isString)
    && (item.m == null || (Array.isArray(item.m) && item.m.length === item.uris.length && item.m.every(v => v == null || Number.isSafeInteger(v))))
    && summaryFlags.every(k => item[k] == null || typeof item[k] === 'boolean')
    && (item.passkeys == null || (Array.isArray(item.passkeys) && item.passkeys.every(p => p
      && Object.keys(p).every(k => PUBLIC_PASSKEY_FIELDS.includes(k)) && PUBLIC_PASSKEY_FIELDS.every(k => isString(p[k])))));
}
export const isVaultList = items => Array.isArray(items) && items.every(isSummary);

// Project legacy rows explicitly. Never spread a full login into list or session state.
export function toVaultSummary(item) {
  const result = {
    id: item.id, rev: item.rev, name: item.name ?? '', username: item.username ?? '', uris: item.uris,
    m: item.m, note: !!(item.notes || item.note) || undefined, hasPassword: !!(item.password || item.hasPassword) || undefined,
    hasTotp: !!(item.totp || item.hasTotp) || undefined, hasFields: !!(item.fields?.length || item.hasFields) || undefined,
    reprompt: item.reprompt || undefined, viewPassword: item.viewPassword === false ? false : undefined,
    autofillDisabled: (item.autofillDisabled || item.autofillOnPageLoad === false) || undefined,
    passkeys: item.passkeys?.map(p => Object.fromEntries(PUBLIC_PASSKEY_FIELDS.map(k => [k, p[k] ?? '']))),
  };
  if (item.a != null) result.a = item.a;
  if (item.uriStamp != null) result.uriStamp = item.uriStamp;
  if (!isSummary(result)) throw protocolError('invalidVaultCache', 'Invalid vault cache');
  return result;
}

// These keys are shared only within the current operation. Most individual fills
// use a personal login, which needs neither the profile RSA key nor any organization key.
function cipherKeyResolver(profile, userKey) {
  let privateKey;
  const orgKeys = new Map();
  async function orgKey(id) {
    const wrapped = profile?.organizations?.find(o => o.id === id)?.key;
    if (!wrapped?.startsWith('4.')) throw protocolError('unsupportedOrgKey', 'Missing or unsupported org key', wrapped?.[0] ?? '');
    privateKey ??= decrypt(profile.privateKey, userKey).then(async bytes => {
      try { return await subtle.importKey('pkcs8', bytes, { name: 'RSA-OAEP', hash: 'SHA-1' }, false, ['decrypt']); }
      finally { bytes.fill(0); }
    });
    return new Uint8Array(await subtle.decrypt({ name: 'RSA-OAEP' }, await privateKey, unb64(wrapped.slice(2))));
  }
  return async c => {
    let key = userKey;
    if (c.organizationId) {
      if (!orgKeys.has(c.organizationId)) orgKeys.set(c.organizationId, orgKey(c.organizationId));
      key = await orgKeys.get(c.organizationId);
    }
    return c.key ? decrypt(c.key, key) : key;
  };
}

export const loginOrganizationKey = (profile, userKey, organizationId) => cipherKeyResolver(profile, userKey)({ organizationId });

function readPasskeys(login, decode, fields) {
  if (!login.fido2Credentials?.length) return undefined;
  return Promise.all(login.fido2Credentials.map(async f =>
    Object.fromEntries(await Promise.all(fields.map(async k => [k, await decode(f[k])])))));
}

const fillable = f => f && (f.type === 0 || f.type === 1);
function readFields(c, decode) {
  if (!c.fields?.length) return undefined;
  return Promise.all(c.fields.filter(fillable).map(async f => {
    const [name, value] = await Promise.all([decode(f.name), decode(f.value)]);
    return { type: f.type, name, value };
  }));
}

// Crypto V2 profiles include a signed security state. Persist only the enforcement
// decision alongside the encrypted ciphers, including once the account has upgraded.
export function requiresUriChecksums(profile) {
  const keys = profile?.accountKeys ?? profile?.AccountKeys;
  return profile?.requireUriChecksums === true || keys?.securityState != null || keys?.SecurityState != null
    || keys?.signatureKeyPair != null || keys?.SignatureKeyPair != null;
}

export async function uriSourceStamp(c, profile) {
  const rows = Array.isArray(c.login?.uris) ? c.login.uris : [];
  const uris = rows.map(u => [u?.uri ?? null, u?.uriChecksum ?? null, u?.match ?? null]);
  const source = [!!c.key || requiresUriChecksums(profile), c.key ?? null, c.organizationId ?? null, uris];
  // A sealed blob authenticates its own URIs. For a structured response,
  // its Data mirror must not substitute for the actual Login URI list.
  if (typeof c.data === 'string' && c.data) source.push(c.data);
  return b64(await sha256(JSON.stringify(source)));
}

async function verifiedLoginUris(c, key, profile) {
  const required = !!c.key || requiresUriChecksums(profile);
  const source = Array.isArray(c.login?.uris) ? c.login.uris : [];
  const rows = await Promise.all(source.map(async u => {
    try {
      if (!u?.uri || (required && !u.uriChecksum)) return null;
      const uri = await decStr(u.uri, key);
      if (!uri || (u.uriChecksum && (await decStr(u.uriChecksum, key)) !== b64(await sha256(uri)))) return null;
      return { uri, match: u.match };
    } catch { return null; } // A damaged URI does not make the other login fields unavailable.
  }));
  const valid = rows.filter(Boolean);
  return { uris: valid.map(u => u.uri), m: valid.some(u => u.match != null) ? valid.map(u => u.match ?? null) : undefined };
}

async function readLogin(c, key, purpose, profile, stamp) {
  const sealed = cipherBlob(c);
  const blob = sealed && await openCipherBlob(sealed, key, decrypt, unb64, 'login');
  const source = blob || c, l = blob?.typeData ?? c.login ?? {};
  const decode = blob ? value => value == null ? '' : String(value) : encrypted => decStr(encrypted, key);
  const base = { id: c.id, rev: c.revisionDate, reprompt: c.reprompt === 1 || undefined,
    viewPassword: c.viewPassword === false ? false : undefined };
  if (purpose === 'password' || purpose === 'totp') return { ...base, [purpose]: await decode(l[purpose]) };
  if (purpose === 'passkey') return { ...base, passkeys: await readPasskeys(l, decode, PASSKEY_FIELDS) };
  if (purpose === 'fill') {
    const [username, password, totp, fields] = await Promise.all([
      decode(l.username), decode(l.password), decode(l.totp), readFields(source, decode),
    ]);
    return { ...base, username, password, totp, fields };
  }
  const review = purpose === 'review', editing = purpose === 'edit' || review;
  if (!editing && purpose !== 'summary' && purpose !== 'full') throw new Error('Unknown login operation');
  const [name, username, uris, passkeys] = await Promise.all([
    decode(source.name), decode(l.username), blob ? blobLoginUris(l) : verifiedLoginUris(c, key, profile),
    editing ? undefined : readPasskeys(l, decode, purpose === 'summary' ? PUBLIC_PASSKEY_FIELDS : PASSKEY_FIELDS),
  ]);
  const display = { ...base, name, username, ...uris, passkeys, uriStamp: stamp ?? await uriSourceStamp(c, profile) };
  if (purpose === 'summary') {
    const summary = { ...display, note: !!source.notes || undefined, hasPassword: !!l.password || undefined,
      hasTotp: !!l.totp || undefined, hasFields: source.fields?.some(fillable) || undefined,
      autofillDisabled: l.autofillOnPageLoad === false || undefined };
    if (!isSummary(summary)) throw protocolError('invalidVaultCache', 'Invalid vault cache');
    return summary;
  }
  const hidden = editing && c.viewPassword === false;
  const [notes, password, totp, fields] = await Promise.all([
    decode(source.notes), hidden ? undefined : decode(l.password),
    hidden ? undefined : decode(l.totp), editing ? undefined : readFields(source, decode),
  ]);
  if (!review) return { ...display, raw: c, key, notes, password, totp, fields };
  const created = l.fido2Credentials?.[0]?.creationDate;
  const passkeyCreatedAt = typeof created === 'string' && Number.isFinite(Date.parse(created))
    ? new Date(created).toISOString() : undefined;
  const custom = await Promise.all((source.fields || []).map(async f => ({
    type: f.type, name: await decode(f.name), linkedId: f.linkedId ?? null,
    value: f.type === 3 ? null : (f.type === 1 && hidden ? '' : await decode(f.value)),
  })));
  return { ...display, raw: c, key, notes, password, totp, fields: custom, reprompt: c.reprompt === 1,
    organizationId: c.organizationId ?? null, collectionIds: cipherCollectionIds(c) || [], folderId: c.folderId ?? null,
    favorite: !!c.favorite, autofillOnPageLoad: l.autofillOnPageLoad ?? null,
    httpAuthenticationEnabled: l.httpAuthenticationEnabled === true, hasPasskey: !!l.fido2Credentials?.length, passkeyCreatedAt };
}

function blobLoginUris(login) {
  const rows = (login.uris || []).filter(row => typeof row.uri === 'string' && row.uri);
  return { uris: rows.map(row => row.uri), m: rows.some(row => row.match != null) ? rows.map(row => row.match ?? null) : undefined };
}

export async function decryptLogin(raw, profile, userKey, purpose = 'full') {
  if (!raw || raw.type !== 1 || raw.deletedDate) throw protocolError('loginIncomplete', 'Login is missing or deleted');
  const key = await cipherKeyResolver(profile, userKey)(raw);
  try { return await readLogin(raw, key, purpose, profile); }
  finally { if (!['full', 'edit', 'review'].includes(purpose) && key !== userKey) clearKey(key); }
}

async function readVault(sync, userKey, prev, purpose) {
  const resolveKey = cipherKeyResolver(sync.profile, userKey);
  async function read(c) {
    const cached = prev?.get(c.id);
    const stamp = await uriSourceStamp(c, sync.profile);
    if (cached && cached.id === c.id && cached.rev != null && cached.rev === c.revisionDate
      && cached.uriStamp === stamp && !!cached.reprompt === (c.reprompt === 1) && (cached.viewPassword === false) === (c.viewPassword === false)) {
      if (purpose === 'summary' ? isSummary(cached) : cached.raw && cached.key && (!c.fields?.length || Array.isArray(cached.fields))) return cached;
    }
    let key;
    try {
      key = await resolveKey(c);
      return await readLogin(c, key, purpose, sync.profile, stamp);
    } catch (e) {
      console.warn('Skipping undecryptable item', c.id, e);
    } finally {
      if (purpose === 'summary' && c.key) clearKey(key);
    }
  }
  const logins = sync.ciphers.filter(c => c && c.type === 1 && !c.deletedDate);
  const out = [];
  // Avoid queuing thousands of native crypto operations and temporary buffers in a single UI turn.
  for (let offset = 0; offset < logins.length; offset += 64) {
    out.push(...await Promise.all(logins.slice(offset, offset + 64).map(read)));
  }
  return out.filter(Boolean).sort((a, b) => collator.compare(a.name, b.name) || collator.compare(a.username, b.username));
}

export const listVault = (sync, userKey, prev) => readVault(sync, userKey, prev, 'summary');
export const decryptVault = (sync, userKey, prev) => readVault(sync, userKey, prev, 'full');

// A keyless personal item used its owner's vault key. Rotate each EncString
// into a fresh item key before sharing. Never wrap the personal vault key for
// the organization. This also rotates history, passkey and attachment metadata.
async function rotateCipher(value, from, to) {
  if (typeof value === 'string' && ((value.startsWith('2.') && value.includes('|')) || /^7\.[A-Za-z0-9+/]+=*$/.test(value))) {
    const bytes = await decrypt(value, from);
    try { return await encrypt(bytes, to); } finally { bytes.fill(0); }
  }
  if (value && typeof value === 'object') {
    for (const field of Object.keys(value)) value[field] = await rotateCipher(value[field], from, to);
  }
  return value;
}

// item: a decryptVault() entry to edit, or null to create. Starts from the synced (still encrypted) cipher so
// fields this client doesn't show (custom fields, passkeys, attachments, history) are sent back untouched.
export async function saveCipher(s, userKey, item, v, authorize, confirm) {
  if (item?.raw?.edit === false) throw protocolError('readOnlyLogin', 'This login is read-only');
  if (item && (!item.raw || typeof item.raw !== 'object' || !item.id)) throw protocolError('loginIncomplete', 'Login data is incomplete; sync and try again');
  const sealed = cipherBlob(item?.raw);
  if (item?.raw.viewPassword === false && v?.review?.removePasskey) {
    throw protocolError('readOnlyLogin', 'This login is read-only');
  }
  if (!v || !Array.isArray(v.uris)) throw protocolError('invalidLoginUrls', 'Login URLs are invalid');
  const c = item ? structuredClone(item.raw) : { type: 1, organizationId: null, folderId: null, favorite: false, reprompt: 0, login: {} };
  const org = v.review?.organizationId, changeOwner = !!org && !c.organizationId;
  if (org && c.organizationId && c.organizationId !== org) throw protocolError('invalidLoginLocation', 'The selected owner is unavailable');
  let key = item?.key || userKey, generated, ownerKey;
  try {
    const blob = sealed && await openCipherBlob(sealed, key, decrypt, unb64, 'login');
    const organizationId = org || c.organizationId;
    if (changeOwner && c.attachments?.some(a => !a.key)) throw protocolError('legacyAttachmentShare', 'This attachment must be migrated before sharing');
    if (organizationId) ownerKey = await loginOrganizationKey(v.profile, userKey, organizationId);
    let securityVersion = v.profile?.securityVersion;
    if (!organizationId && userKey.length !== 64 && !Number.isSafeInteger(securityVersion)) {
      const sync = await api(s, '/sync', 'GET', undefined, authorize && (() => authorize(false)));
      await checkSyncKey(sync, userKey);
      securityVersion = await syncSecurityVersion(sync.profile, userKey);
    }
    const useBlob = !organizationId && userKey.length !== 64 && securityVersion >= 2;
    if (!c.key) {
      generated = crypto.getRandomValues(new Uint8Array(64));
      if (item) await rotateCipher(c, key, generated);
      key = generated;
    }
    if (generated || changeOwner) c.key = await wrapVaultKey(key, ownerKey ?? userKey);
    c.organizationId = organizationId;
    c.encryptedByKeyId = await vaultKeyId(ownerKey ?? userKey);

    if (blob) updateLoginBlob(blob, c, item, v);
    else await writeLoginFields(key, item, v, c, !!generated);
    delete c.data; // Cloud can echo a serialized legacy mirror in the response.
    if (useBlob) {
      const content = blob || await loginFieldsToBlob(c, key, item, v);
      c.data = await sealCipherBlob(content, key, wrapVaultKey, b64);
      for (const field of ['name', 'notes', 'login', 'fields', 'passwordHistory']) delete c[field];
    } else if (blob) await writeLegacyBlobFields(c, blob, key);
    return await submitLoginCipher(s, item, v, c, authorize, changeOwner, confirm);
  } finally { clearKey(generated); clearKey(ownerKey); }
}

async function mapSecretFields(value, names, transform) {
  return Object.fromEntries(await Promise.all(names.map(async field => [field,
    value[field] == null ? null : await transform(value[field])])));
}

async function loginFieldsToBlob(c, key, item, value) {
  const decode = field => decStr(field, key);
  const login = c.login;
  const typeData = { type: 'login', ...await mapSecretFields(login, ['username', 'password', 'totp'], decode),
    passwordRevisionDate: login.passwordRevisionDate ?? null,
    autofillOnPageLoad: login.autofillOnPageLoad ?? null, httpAuthenticationEnabled: !!login.httpAuthenticationEnabled,
    uris: value.uris.map((uri, index) => ({ uri, match: loginUriMatch(item, value.review || {}, uri, index) })) };
  if (login.fido2Credentials?.length) typeData.fido2Credentials = await Promise.all(login.fido2Credentials.map(async credential => {
    const plain = await mapSecretFields(credential, PASSKEY_FIELDS, decode);
    return { ...plain, counter: Number(plain.counter), discoverable: plain.discoverable === 'true', creationDate: credential.creationDate };
  }));
  return {
    ...await mapSecretFields(c, ['name', 'notes'], decode), typeData,
    fields: await Promise.all((c.fields || []).map(async f => ({ ...f, ...await mapSecretFields(f, ['name', 'value'], decode) }))),
    passwordHistory: await Promise.all((c.passwordHistory || []).map(async h => ({ ...h, password: await decode(h.password) }))),
  };
}

async function writeLegacyBlobFields(c, blob, key) {
  const encode = value => encrypt(value, key), { type, ...login } = blob.typeData;
  Object.assign(c, await mapSecretFields(blob, ['name', 'notes'], encode));
  c.login = { ...login, ...await mapSecretFields(login, ['username', 'password', 'totp'], encode) };
  if (login.uris) c.login.uris = await Promise.all(login.uris.map(async row => ({ ...row,
    uri: row.uri == null ? null : await encode(row.uri),
    uriChecksum: row.uri == null ? null : await encode(b64(await sha256(row.uri))),
  })));
  if (login.fido2Credentials) c.login.fido2Credentials = await Promise.all(login.fido2Credentials.map(async credential => ({
    ...await mapSecretFields({ ...credential, counter: String(credential.counter), discoverable: String(credential.discoverable) }, PASSKEY_FIELDS, encode),
    creationDate: credential.creationDate,
  })));
  if (blob.fields) c.fields = await Promise.all(blob.fields.map(async f => ({ ...f, ...await mapSecretFields(f, ['name', 'value'], encode) })));
  if (blob.passwordHistory) c.passwordHistory = await Promise.all(blob.passwordHistory.map(async h => ({ ...h, password: await encode(h.password) })));
}

function copyLoginSettings(c, review) {
  if (Object.hasOwn(review, 'folderId')) c.folderId = review.folderId;
  if (Object.hasOwn(review, 'favorite')) c.favorite = review.favorite;
  if (Object.hasOwn(review, 'reprompt')) c.reprompt = review.reprompt ? 1 : 0;
}

function copyLoginOptions(login, review) {
  if (Object.hasOwn(review, 'autofillOnPageLoad')) login.autofillOnPageLoad = review.autofillOnPageLoad;
  if (Object.hasOwn(review, 'httpAuthenticationEnabled')) login.httpAuthenticationEnabled = review.httpAuthenticationEnabled;
  if (review.removePasskey) login.fido2Credentials = [];
}

function loginUriMatch(item, review, uri, index) {
  if (review.uris) return review.uris[index].match ?? null;
  const previous = item?.uris.indexOf(uri) ?? -1;
  const slot = previous >= 0 ? previous : index;
  return item?.uriStamp ? item.m?.[slot] ?? null : item?.raw.login?.uris?.[slot]?.match ?? null;
}

function updateLoginBlob(blob, c, item, value) {
  const review = value.review || {}, login = blob.typeData;
  const hidden = item?.raw.viewPassword === false;
  blob.name = value.name;
  blob.notes = value.notes || null;
  login.username = value.username || null;
  if (!hidden) {
    if (login.password && login.password !== value.password) {
      const now = new Date().toISOString();
      blob.passwordHistory = [{ password: login.password, lastUsedDate: now }, ...(blob.passwordHistory || [])].slice(0, 5);
      login.passwordRevisionDate = now;
    }
    login.password = value.password || null;
    login.totp = value.totp || null;
  }
  copyLoginSettings(c, review);
  copyLoginOptions(login, review);
  if (review.fields) {
    const concealed = hidden ? (blob.fields || []).filter(field => field.type === 1) : [];
    let index = 0;
    blob.fields = review.fields.map(field => {
      if (hidden && field.type === 1) {
        const original = concealed[index++];
        if (!original || field.value || field.name !== (original.name ?? '')) throw protocolError('readOnlyLogin', 'This login is read-only');
        return original;
      }
      return { name: field.name || null, type: field.type, value: field.type === 3 ? null : field.value || null,
        linkedId: field.type === 3 ? field.linkedId : null };
    });
    if (index !== concealed.length) throw protocolError('readOnlyLogin', 'This login is read-only');
  }
  if (!item || review.uris || value.uris.some((uri, i) => uri !== item.uris[i]) || value.uris.length !== item.uris.length) {
    login.uris = value.uris.map((uri, i) => ({ uri, match: loginUriMatch(item, review, uri, i) }));
  }
  if (value.passkey) {
    const { counter, discoverable, ...passkey } = value.passkey;
    login.fido2Credentials = [{ ...passkey, counter: Number(counter), discoverable: discoverable === 'true' }];
  }
}

async function writeLoginFields(key, item, v, c, newCipherKey) {
  const e = x => x ? encrypt(x, key) : null;
  const review = v.review || {};
  c.login ||= {};
  const now = new Date().toISOString();
  const hidden = item?.raw?.viewPassword === false;
  if (!hidden && item?.password && item.password !== v.password) {
    c.passwordHistory = [{ password: c.login.password, lastUsedDate: now }, ...(c.passwordHistory || [])].slice(0, 5);
    c.login.passwordRevisionDate = now;
  }
  // Retain unchanged ciphertext, especially on servers that update only
  // folder or favorite metadata for a restricted organization item.
  const changed = (value, original, encrypted) => item && value === original ? encrypted : e(value);
  c.name = await changed(v.name, item?.name, c.name);
  c.notes = await changed(v.notes, item?.notes, c.notes);
  copyLoginSettings(c, review);
  copyLoginOptions(c.login, review);
  if (review.fields) {
    // Users with concealed passwords can edit visible fields. Keep each
    // concealed row's ciphertext, in order, even when visible rows move.
    const concealed = hidden ? (c.fields || []).filter(f => f.type === 1) : [];
    let index = 0;
    const invalid = () => protocolError('readOnlyLogin', 'This login is read-only');
    c.fields = await Promise.all(review.fields.map(async f => {
      if (hidden && f.type === 1) {
        const original = concealed[index++];
        if (!original || f.value || f.name !== await decStr(original.name, key)) throw invalid();
        return original;
      }
      return { type: f.type, name: await e(f.name), value: f.type === 3 ? null : await e(f.value), linkedId: f.type === 3 ? f.linkedId : null };
    }));
    if (index !== concealed.length) throw invalid();
  }
  c.login.username = await changed(v.username, item?.username, c.login.username);
  if (!hidden) {
    c.login.password = await changed(v.password, item?.password, c.login.password);
    c.login.totp = await changed(v.totp, item?.totp, c.login.totp);
  }
  // Keep encrypted URLs omitted from an older offline profile's verified view
  // when a user is saving an unrelated field. Never sign an omitted URL.
  const sameUris = item && !newCipherKey && item.uris.length === v.uris.length && item.uris.every((uri, n) =>
    uri === v.uris[n] && (!review.uris || (review.uris[n].match ?? null) === (item.m?.[n] ?? null)));
  if (!sameUris) c.login.uris = await Promise.all(v.uris.map(async (u, n) => {
    return {
      uri: await encrypt(u, key),
      uriChecksum: await encrypt(b64(await sha256(u)), key), // official clients drop a URI whose checksum doesn't match
      match: loginUriMatch(item, review, u, n),
    };
  }));
  // one passkey per login, as in the official clients: saving one replaces the old
  if (v.passkey) c.login.fido2Credentials = [{
    ...Object.fromEntries(await Promise.all(PASSKEY_FIELDS.map(async (k) => [k, await e(v.passkey[k])]))), creationDate: v.passkey.creationDate }];
  delete c.login.uri; // legacy single-URI field; the server would append it to uris
}

function submitLoginCipher(s, item, v, c, authorize, changeOwner, confirm) {
  const review = v.review || {};
  const sharing = !!item && changeOwner;
  const omitNull = object => Object.fromEntries(Object.entries(object).filter(([, value]) => value != null));
  const revisionDate = item ? c.revisionDate : new Date().toISOString();
  const dated = typeof revisionDate === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(revisionDate) && Number.isFinite(Date.parse(revisionDate));
  const iso = dated ? new Date(revisionDate).toISOString() : revisionDate;
  const login = c.login && omitNull({ ...c.login,
    uris: c.login.uris?.map(omitNull), fido2Credentials: c.login.fido2Credentials?.map(omitNull),
  });
  const attachments = c.attachments ?? (sharing ? [] : undefined);
  const request = omitNull({
    type: c.type, organizationId: c.organizationId, folderId: c.folderId, favorite: c.favorite,
    reprompt: c.reprompt, key: c.key, archivedDate: c.archivedDate, name: c.name, notes: c.notes,
    login, fields: c.fields?.map(omitNull) ?? (sharing ? [] : undefined),
    passwordHistory: c.passwordHistory?.map(omitNull) ?? (sharing ? [] : undefined), data: c.data,
    encryptedByKeyId: c.encryptedByKeyId,
    encryptedFor: accessTokenClaims(s.tokens.access)?.sub,
    lastKnownRevisionDate: dated && !sharing ? iso.replace(/\.\d{3}Z$/, 'Z') : iso,
    attachments2: attachments && Object.fromEntries(attachments.map(a => [a.id, omitNull({ fileName: a.fileName, key: a.key })])),
  });
  const path = item ? '/ciphers/' + encodeURIComponent(item.id) + (changeOwner ? '/share' : '') : changeOwner ? '/ciphers/create' : '/ciphers';
  const payload = changeOwner ? { cipher: request, collectionIds: review.collectionIds } : request;
  return api(s, path, item ? 'PUT' : 'POST', payload, authorize, { sdk: true }).then(response => {
    const collectionIds = changeOwner ? review.collectionIds : cipherCollectionIds(item?.raw);
    if (response?.id && collectionIds) {
      delete response.sharedFolderIds;
      response.collectionIds = collectionIds;
    }
    return confirm ? confirm(response, request) : response;
  });
}

// Moves an item to the trash, as the official clients' Delete does (restorable there for 30 days).
export const deleteCipher = (s, id) => api(s, `/ciphers/${encodeURIComponent(id)}/delete`, 'PUT', undefined, undefined, { expectJson: false, sdk: true });

// The list includes ICANN and private suffixes (for example github.io and pages.dev).
const psl = (() => {
  const exact = new Set(), wildcard = new Set(), exception = new Set();
  const idna = (rule) => {
    const prefix = rule.startsWith('!') ? '!' : rule.startsWith('*.') ? '*.' : '';
    const body = rule.slice(prefix === '!' ? 1 : prefix === '*.' ? 2 : 0);
    try { return `${prefix}${new URL(`https://${body}`).hostname.toLowerCase().replace(/\.$/, '')}`; } catch { return rule.toLowerCase(); }
  };
  for (const raw of PUBLIC_SUFFIX_LIST.split(/\s+/)) {
    if (!raw || raw.startsWith('//')) continue;
    const rule = idna(raw);
    if (rule[0] === '!') exception.add(rule.slice(1));
    else if (rule.startsWith('*.')) wildcard.add(rule.slice(2));
    else exact.add(rule);
  }
  return { exact, wildcard, exception };
})();

const normalizeHost = (host) => {
  let value = String(host || '').trim();
  try {
    // URL.hostname applies IDNA (for example bücher.de -> xn--bcher-kva.de)
    // consistently for both saved URIs and page origins.
    if (value && !value.includes('/') && !value.startsWith('[')) value = new URL(`https://${value}`).hostname;
  } catch {}
  return value.toLowerCase().replace(/\.$/, '');
};
const ipHost = (host) => /^[\d.]+$/.test(host) || host.includes(':');
const suffixLength = (host) => {
  const labels = normalizeHost(host).split('.');
  let best = 1;
  for (let i = 0; i < labels.length; i++) {
    const rule = labels.slice(i).join('.');
    if (psl.exception.has(rule)) return labels.length - i - 1;
    if (psl.exact.has(rule)) best = Math.max(best, labels.length - i);
    if (i > 0 && psl.wildcard.has(labels.slice(i).join('.'))) best = Math.max(best, labels.length - i + 1);
  }
  return best;
};

export function isPublicSuffix(host) {
  host = normalizeHost(host);
  return !!host && !ipHost(host) && host.split('.').length === suffixLength(host);
}

// WebAuthn related origins (L3 5.11.1): may `origin` use an rpId whose /.well-known/webauthn returned `json`?
// Like Chrome, only the first 5 distinct registrable-domain labels in the list count.
export function relatedOrigin(json, origin) {
  if (!Array.isArray(json?.origins) || !json.origins.every(candidate => typeof candidate === 'string')) return false;
  const seen = new Set();
  for (const o of json.origins) {
    let u;
    try { u = new URL(o); } catch { continue; }
    const host = normalizeHost(u.hostname);
    if (!host || ipHost(host) || isPublicSuffix(host)) continue;
    const label = baseDomain(host).split('.')[0];
    if (seen.size >= 5 && !seen.has(label)) continue;
    if (o === origin) return true;
    seen.add(label);
  }
  return false;
}

export function baseDomain(host) {
  host = normalizeHost(host);
  if (!host || ipHost(host)) return host;
  const p = host.split('.'), suffix = suffixLength(host);
  return p.length <= suffix ? host : p.slice(-(suffix + 1)).join('.');
}

const toURL = (u) => new URL(/^[a-z][\w+.-]*:\/\//i.test(u) ? u : `https://${u}`);

export function domainOf(u) {
  try {
    return baseDomain(toURL(u).hostname);
  } catch {
    return null;
  }
}

// groups: lists of domains the server treats as one site (sync.domains). Returns domain -> every domain it equals.
export function equivalents(groups) {
  const parent = new Map();
  const find = (x) => {
    if (!parent.has(x)) parent.set(x, x);
    while (parent.get(x) !== x) {
      parent.set(x, parent.get(parent.get(x)));
      x = parent.get(x);
    }
    return x;
  };
  const union = (a, b) => {
    a = find(a); b = find(b);
    if (a !== b) parent.set(b, a);
  };
  for (const group of groups || []) {
    if (!Array.isArray(group)) continue;
    const domains = group.map(domainOf).filter(Boolean);
    for (const d of domains) find(d);
    for (const d of domains.slice(1)) union(domains[0], d);
  }
  const components = new Map();
  for (const d of parent.keys()) {
    const root = find(d), set = components.get(root) || new Set();
    set.add(d); components.set(root, set);
  }
  const out = new Map();
  for (const set of components.values()) for (const d of set) out.set(d, set);
  return out;
}

// Per saved URI, its match type as in Bitwarden: null/0 base domain (or an equivalent one), 1 host (with port),
// 2 starts with, 3 exact, 4 regular expression, 5 never.
export function matches(item, url, equiv) {
  if (!item || !Array.isArray(item.uris)) return false;
  let page;
  try { page = new URL(url); } catch { return false; }
  const site = baseDomain(page.hostname);
  return item.uris.some((u, n) => {
    try {
      switch (item.m?.[n] ?? 0) {
        case 0: { const d = domainOf(u); return !!d && (d === site || !!equiv?.get(site)?.has(d)); }
        case 1: return toURL(u).host === page.host;
        case 2: return url.startsWith(u);
        case 3: return url === u;
        case 4: return new RegExp(u, 'i').test(url);
        default: return false;
      }
    } catch {
      return false;
    }
  });
}

// Return the saved address that best explains why the field menu matched.
export function bestMatchingUri(item, page, equiv) {
  const domain = baseDomain(page.hostname);
  let best;
  for (const [index, uri] of item.uris.entries()) {
    const strategy = item.m?.[index];
    if (!matches({ uris: [uri], m: [strategy] }, page.href, equiv)) continue;
    best ??= { uri, strength: 0 };
    if (strategy === 4) continue;
    let saved;
    try { saved = toURL(uri); } catch { continue; }
    if (!/^https?:$/.test(saved.protocol)) continue;
    if (saved.href === page.href) return { uri, strength: 6 };
    let strength = 0;
    if (saved.origin === page.origin) {
      const path = saved.pathname;
      const prefix = path !== '/' && page.pathname.startsWith(path.endsWith('/') ? path : `${path}/`);
      strength = path === page.pathname ? 5 : prefix ? 4 : 3;
    } else if (saved.hostname === page.hostname) {
      strength = 2;
    } else if (baseDomain(saved.hostname) === domain) {
      strength = 1;
    }
    if (strength > best.strength) best = { uri, strength };
  }
  return best;
}

const autoFillMatchModes = ['domain', 'hostname', 'host', 'hostPath'];
export const normalizeAutoFillMatch = value => autoFillMatchModes.includes(value) ? value : 'host';

// Page-load autofill requires a concrete saved HTTPS address. The global
// setting defines its scope, and an explicit per-URI rule can narrow it further.
export function matchesAutoFill(item, page, mode) {
  if (page.protocol !== 'https:' || !Array.isArray(item?.uris)) return false;
  const domain = mode === 'domain' && baseDomain(page.hostname);
  return item.uris.some((uri, index) => {
    const strategy = item.m?.[index];
    if (strategy === 5) return false;
    let saved;
    try { saved = toURL(uri); } catch { return false; }
    if (saved.protocol !== 'https:') return false;
    if (domain ? baseDomain(saved.hostname) !== domain : saved.hostname !== page.hostname) return false;
    if (!domain && mode !== 'hostname' && saved.port !== page.port) return false;
    if (mode === 'hostPath' && saved.pathname !== page.pathname) return false;
    return strategy == null || matches({ uris: [uri], m: [strategy] }, page.href);
  });
}

// A domain or host match may cover HTTP even when the entry was saved for HTTPS.
export function allowsFillTransport(item, href, equiv) {
  let page;
  try { page = new URL(href); } catch { return false; }
  if (page.protocol !== 'http:') return page.protocol === 'https:';
  page.protocol = 'https:';
  return !item.uris.some((uri, index) => {
    const strategy = item.m?.[index];
    if (strategy === 5) return false;
    try {
      const saved = toURL(uri);
      return saved.protocol === 'https:' && (saved.hostname === page.hostname || matches({ uris: [uri], m: [strategy] }, page.href, equiv));
    } catch { return false; }
  });
}

// The logins for a page, best first: last used (used: {'account:cipher': time}), then vault order (rank).
export const forSite = (items, url, equiv, rank, used = {}) => (Array.isArray(items) ? items : []).filter((i) => matches(i, url, typeof equiv === 'function' ? equiv(i) : equiv))
  .sort((x, y) => (used[`${y.a}:${y.id}`] || 0) - (used[`${x.a}:${x.id}`] || 0) || rank(x.a) - rank(y.a));

// --- passkeys (WebAuthn, ES256 only) --------------------------------------
// Stored as the official clients store them (login.fido2Credentials, every field an EncString), so a passkey made here
// works there and back. Requests and results use the WebAuthn JSON shapes: binary values are base64url strings.

const PASSKEY_FIELDS = ['credentialId', 'keyType', 'keyAlgorithm', 'keyCurve', 'keyValue', 'rpId', 'rpName', 'userHandle',
  'userName', 'userDisplayName', 'counter', 'discoverable'];
export const b64u = (buf) => b64(buf).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => unb64(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '='));
// Official clients give passkeys they create a GUID id and imported ones 'b64.' + base64url.
export const credIdBytes = (id) =>
  id.startsWith('b64.') ? unb64u(id.slice(4)) : Uint8Array.from(id.replace(/-/g, '').match(/../g), (x) => parseInt(x, 16));
const cborBytes = (b) => concat(b.length < 24 ? [0x40 + b.length] : b.length < 256 ? [0x58, b.length] : [0x59, b.length >> 8, b.length & 255], b);
const cborText = (s) => concat([0x60 + s.length], te.encode(s)); // short ASCII keys only
const toJSON = (r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v instanceof ArrayBuffer || ArrayBuffer.isView(v) ? b64u(v) : v]));
const clientData = (type, o, origin) => te.encode(JSON.stringify({ type, challenge: o.challenge, origin, crossOrigin: false }));
// The signature counter stays 0 (allowed by WebAuthn), so signing in never writes to the vault.
const authData = async (rpId, flags, extra = []) => concat(await sha256(rpId), [flags, 0, 0, 0, 0], extra);
const UP_BE_BS = 0x19, UV = 0x04, AT = 0x40; // user present, synced backup, user verification, attested data
function passkeyFlags(preference, verified) {
  if (preference === 'required' && verified !== true) throw new Error('User verification required');
  return UP_BE_BS | (verified === true ? UV : 0);
}

// WebCrypto signs ECDSA as r|s; WebAuthn wants DER.
function der(sig) {
  const int = (b) => {
    let i = 0;
    while (i < b.length - 1 && !b[i]) i++;
    b = b.slice(i);
    return concat([2, b.length + (b[0] >> 7)], b[0] >> 7 ? [0] : [], b);
  };
  const body = concat(int(sig.slice(0, 32)), int(sig.slice(32)));
  return concat([0x30, body.length], body);
}

// o: PublicKeyCredentialCreationOptions as JSON. Returns the passkey to store and the result for the page.
export async function passkeyCreate(o, origin, rpId, verified = false) {
  const flags = passkeyFlags(o.authenticatorSelection?.userVerification, verified);
  const kp = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
  const id = crypto.randomUUID(), rawId = credIdBytes(id);
  const pub = new Uint8Array(await subtle.exportKey('raw', kp.publicKey)); // 04 | x | y
  const cose = concat([0xa5, 1, 2, 3, 0x26, 0x20, 1, 0x21, 0x58, 32], pub.slice(1, 33), [0x22, 0x58, 32], pub.slice(33)); // EC2, ES256, P-256
  const auth = await authData(rpId, flags | AT, concat(new Uint8Array(16), [0, rawId.length], rawId, cose)); // zero AAGUID
  const att = concat([0xa3], cborText('fmt'), cborText('none'), cborText('attStmt'), [0xa0], cborText('authData'), cborBytes(auth));
  const passkey = {
    credentialId: id, keyType: 'public-key', keyAlgorithm: 'ECDSA', keyCurve: 'P-256', keyValue: b64u(await subtle.exportKey('pkcs8', kp.privateKey)),
    rpId, rpName: o.rp.name, userHandle: o.user.id, userName: o.user.name, userDisplayName: o.user.displayName,
    counter: '0', discoverable: 'true', creationDate: new Date().toISOString(),
  };
  const response = toJSON({
    clientDataJSON: clientData('webauthn.create', o, origin), attestationObject: att, authenticatorData: auth,
    publicKey: await subtle.exportKey('spki', kp.publicKey), publicKeyAlgorithm: -7, transports: ['internal', 'hybrid'],
  });
  const ext = o.extensions?.credProps ? { credProps: { rk: true } } : {};
  return { passkey, result: { id: b64u(rawId), rawId: b64u(rawId), type: 'public-key', authenticatorAttachment: 'platform', clientExtensionResults: ext, response } };
}

// p: a decrypted passkey; o: PublicKeyCredentialRequestOptions as JSON.
export async function passkeyGet(p, o, origin, verified = false) {
  const auth = await authData(p.rpId, passkeyFlags(o.userVerification, verified));
  const cd = clientData('webauthn.get', o, origin);
  const key = await subtle.importKey('pkcs8', unb64u(p.keyValue), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = new Uint8Array(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, concat(auth, await sha256(cd))));
  const id = b64u(credIdBytes(p.credentialId));
  const response = toJSON({ clientDataJSON: cd, authenticatorData: auth, signature: der(sig), userHandle: p.userHandle ? unb64u(p.userHandle) : null });
  return { id, rawId: id, type: 'public-key', authenticatorAttachment: 'platform', clientExtensionResults: {}, response };
}

// --- TOTP (RFC 6238) ------------------------------------------------------

function base32(s) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const ch of s.toUpperCase().replace(/[\s=-]/g, '')) {
    const v = A.indexOf(ch);
    if (v < 0) throw protocolError('invalidTotpSecret', 'Bad TOTP secret');
    bits += v.toString(2).padStart(5, '0');
  }
  return Uint8Array.from(bits.match(/.{8}/g) || [], (b) => parseInt(b, 2));
}

export async function totp(secret, now = Date.now()) {
  if (typeof secret !== 'string' || !secret.trim()) throw protocolError('invalidTotpSecret', 'Bad TOTP secret');
  let algo = 'SHA-1', digits = 6, period = 30;
  if (/^otpauth:/i.test(secret)) {
    const q = new URL(secret).searchParams;
    secret = q.get('secret') || '';
    const algorithm = q.get('algorithm')?.toUpperCase() || 'SHA1';
    algo = { SHA1: 'SHA-1', 'SHA-1': 'SHA-1', SHA256: 'SHA-256', 'SHA-256': 'SHA-256', SHA512: 'SHA-512', 'SHA-512': 'SHA-512' }[algorithm];
    if (!algo) throw protocolError('unsupportedTotpAlgorithm', 'Unsupported TOTP algorithm');
    digits = q.has('digits') ? Number(q.get('digits')) : 6;
    period = q.has('period') ? Number(q.get('period')) : 30;
  }
  if (![6, 8].includes(digits)) throw protocolError('unsupportedTotpDigits', 'Unsupported TOTP digits');
  if (!Number.isSafeInteger(period) || period <= 0 || period > 86400) throw protocolError('invalidTotpPeriod', 'Bad TOTP period');
  const key = base32(secret);
  if (!key.length) throw protocolError('invalidTotpSecret', 'Bad TOTP secret');
  const counter = new Uint8Array(8);
  for (let t = Math.floor(now / 1000 / period), i = 7; i >= 0; i--, t = Math.floor(t / 256)) counter[i] = t & 0xff;
  const h = await hmac(key, counter, algo);
  const o = h[h.length - 1] & 0xf;
  const n = (((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 10 ** digits;
  return { code: String(n).padStart(digits, '0'), remaining: period - (Math.floor(now / 1000) % period) };
}
