// Bitwarden protocol: key derivation, EncString crypto, API calls, TOTP. No chrome.* here so it runs in Node tests too.
import { PUBLIC_SUFFIX_LIST } from './vendor/public_suffix_list.js';
const subtle = crypto.subtle, te = new TextEncoder(), td = new TextDecoder();
const CLIENT = { 'Device-Type': '2', 'Bitwarden-Client-Name': 'browser', 'Bitwarden-Client-Version': '2025.10.0' };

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

export function urls(server) {
  const base = vaultServerUrl(server).href.replace(/\/$/, '');
  const cloud = base.match(/^https:\/\/vault\.bitwarden\.(com|eu)$/);
  if (cloud) return { api: `https://api.bitwarden.${cloud[1]}`, identity: `https://identity.bitwarden.${cloud[1]}` };
  return { api: `${base}/api`, identity: `${base}/identity` };
}

// --- keys ---------------------------------------------------------------

export async function makeMasterKey(password, email, kdf) {
  const salt = te.encode(email.trim().toLowerCase());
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
  if (type !== '2') throw protocolError('unsupportedEncryption', `Unsupported EncString type ${type}`, type);
  const [iv, ct, mac] = rest.split('|').map(unb64);
  const [aes, hmacKey] = await cryptoKeys(key);
  if (!(await subtle.verify('HMAC', hmacKey, mac, concat(iv, ct)))) throw protocolError('macMismatch', 'MAC mismatch');
  return new Uint8Array(await subtle.decrypt({ name: 'AES-CBC', iv }, aes, ct));
}
async function decStr(s, key) {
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
  const { iv, ct, mac } = await encryptParts(data, key);
  return `2.${b64(iv)}|${b64(ct)}|${b64(mac)}`;
}

// Bitwarden's binary EncArrayBuffer stores the MAC before the ciphertext.
export async function encryptFile(data, key) {
  const { iv, ct, mac } = await encryptParts(data, key);
  return new Blob([Uint8Array.of(2), iv, mac, ct], { type: 'application/octet-stream' });
}

// --- API ----------------------------------------------------------------

function vaultFetch(url, options) {
  return fetch(url, { ...options, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store' });
}

async function post(url, body, headers = {}) {
  const r = await vaultFetch(url, { method: 'POST', headers: { ...CLIENT, ...headers }, body });
  return { ok: r.ok, status: r.status, json: await r.json().catch(() => ({})) };
}

export async function prelogin(server, email) {
  const { identity, api } = urls(server);
  for (const base of [identity, api]) {
    const r = await post(`${base}/accounts/prelogin`, JSON.stringify({ email }), { 'Content-Type': 'application/json' });
    if (r.ok) return { kdf: r.json.kdf, kdfIterations: r.json.kdfIterations, kdfMemory: r.json.kdfMemory, kdfParallelism: r.json.kdfParallelism };
  }
  throw protocolError('preloginFailed', 'Could not reach the server (prelogin failed)');
}

const tokens = (j) => ({ access: j.access_token, refresh: j.refresh_token, expires: Date.now() + j.expires_in * 1000 });
const twoFactorProviders = new Map([['2fa', '0'], ['email', '1']]);

async function sendLoginEmail(server, email, masterPasswordHash, deviceId) {
  const r = await post(`${urls(server).api}/two-factor/send-email-login`,
    JSON.stringify({ email, masterPasswordHash, deviceIdentifier: deviceId }),
    { 'Content-Type': 'application/json', 'Device-Identifier': deviceId });
  if (!r.ok) throw protocolError('sendEmailCodeFailed', 'Could not send the email verification code');
}

// code: {kind, value} on the second attempt, using a kind from the challenge's .methods.
// remember: the twoFactorToken an earlier 2FA login returned, tried before asking for a code.
export async function login(server, email, password, deviceId, code, remember) {
  const kdf = await prelogin(server, email);
  const mk = await makeMasterKey(password, email, kdf);
  const masterPasswordHash = await passwordHash(mk, password);
  const body = new URLSearchParams({
    grant_type: 'password', username: email, password: masterPasswordHash, scope: 'api offline_access',
    client_id: 'browser', deviceType: '2', deviceIdentifier: deviceId, deviceName: 'bw lite+',
  });
  const provider = twoFactorProviders.get(code?.kind);
  if (provider) {
    body.set('twoFactorToken', code.value);
    body.set('twoFactorProvider', provider);
    if (code.remember === true) body.set('twoFactorRemember', '1');
  } else if (remember) {
    body.set('twoFactorToken', remember);
    body.set('twoFactorProvider', '5');
  }
  if (code?.kind === 'device') body.append('newDeviceOtp', code.value);
  const authEmail = btoa(email).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const r = await post(`${urls(server).identity}/connect/token`, body, { 'Content-Type': 'application/x-www-form-urlencoded', 'Auth-Email': authEmail });
  const j = r.json;
  if (!r.ok) {
    const details = j.TwoFactorProviders2 ?? j.twoFactorProviders2;
    const providers = j.TwoFactorProviders ?? j.twoFactorProviders;
    if (details || Array.isArray(providers)) {
      const ids = details ? Object.keys(details) : providers.map(String);
      const methods = [...twoFactorProviders].filter(([, id]) => ids.includes(id)).map(([method]) => method);
      if (!methods.length) throw protocolError('unsupportedTwoFactor', 'Use an authenticator app or email for two-step login');
      const challenge = Object.assign(new Error('Two-step login required'), { methods });
      if (methods.includes('email')) challenge.sendEmail = () => sendLoginEmail(server, email, masterPasswordHash, deviceId);
      throw challenge;
    }
    if (/new device/i.test(JSON.stringify(j))) throw Object.assign(new Error('New device verification required'), { methods: ['device'] });
    const detail = j.ErrorModel?.Message || j.errorModel?.message || j.message || j.error_description;
    if (detail) throw new Error(detail);
    throw protocolError('loginFailed', `Login failed (${r.status})`, r.status);
  }
  const protectedKey = j.Key || j.key;
  const trusted = (provider && code.remember === true) || (!provider && remember);
  return { kdf, protectedKey, userKey: await decrypt(protectedKey, await stretch(mk)), tokens: tokens(j),
    requireUriChecksums: requiresUriChecksums(j),
    twoFactorToken: trusted ? j.TwoFactorToken || j.twoFactorToken : undefined };
}

export async function unlock(password, email, kdf, protectedKey) {
  try {
    return await decrypt(protectedKey, await stretch(await makeMasterKey(password, email, kdf)));
  } catch (e) {
    if (e.messageId === 'macMismatch') throw protocolError('wrongMasterPassword', 'Wrong master password');
    throw e;
  }
}

export async function refresh(server, refreshToken) {
  const body = new URLSearchParams({ grant_type: 'refresh_token', client_id: 'browser', refresh_token: refreshToken });
  const r = await post(`${urls(server).identity}/connect/token`, body, { 'Content-Type': 'application/x-www-form-urlencoded' });
  if (!r.ok) {
    if (r.status === 400 || r.status === 401) throw protocolError('sessionExpired', 'Session expired; log in again with Add vault using the same server and email');
    throw protocolError('refreshFailed', `Token refresh failed (${r.status})`, r.status);
  }
  return { ...tokens(r.json), refresh: r.json.refresh_token || refreshToken };
}

// s: {server, tokens, onTokens(tokens)}. An access-only session cannot refresh.
export async function api(s, path, method = 'GET', body, authorize) {
  const server = s.server, base = new URL(urls(server).api);
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//') || /[\\#\u0000-\u001f\u007f]/u.test(path))
    throw protocolError('invalidVaultApiPath', 'Invalid vault API path');
  const target = new URL(base.href + path);
  if (target.origin !== base.origin || !target.pathname.startsWith(base.pathname + '/'))
    throw protocolError('invalidVaultApiPath', 'Invalid vault API path');
  if (s.tokens.refresh && Date.now() > s.tokens.expires - 60e3) {
    if (authorize && !await authorize()) throw protocolError('vaultClosedDuringSave', 'Vault locked or removed before the save finished');
    const tokens = await refresh(server, s.tokens.refresh);
    if (authorize && !await authorize()) throw protocolError('vaultClosedDuringSave', 'Vault locked or removed before the save finished');
    s.tokens = tokens;
    await s.onTokens?.(s.tokens);
  }
  // A pending login uses this final check to record dispatch before sending.
  if (authorize && !await authorize(true)) throw protocolError('vaultClosedDuringSave', 'Vault locked or removed before the save finished');
  const multipart = body instanceof FormData;
  const r = await vaultFetch(target.href, {
    method, body: multipart ? body : body && JSON.stringify(body),
    headers: { ...CLIENT, Authorization: `Bearer ${s.tokens.access}`, ...(body && !multipart && { 'Content-Type': 'application/json' }) },
  });
  if (!r.ok) {
    const detail = (await r.text()).slice(0, 200);
    throw protocolError('apiFailed', `${method} ${path} failed (${r.status}): ${detail}`, method, path, r.status, detail);
  }
  const text = await r.text(); // some calls (delete) answer with an empty body
  return text && JSON.parse(text);
}

// --- vault --------------------------------------------------------------

const collator = new Intl.Collator();
const PUBLIC_PASSKEY_FIELDS = ['credentialId', 'rpId', 'userName'];
const summaryFlags = ['note', 'hasPassword', 'hasTotp', 'hasFields', 'reprompt', 'viewPassword'];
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

function readPasskeys(login, key, fields) {
  if (!login.fido2Credentials?.length) return undefined;
  return Promise.all(login.fido2Credentials.map(async f =>
    Object.fromEntries(await Promise.all(fields.map(async k => [k, await decStr(f[k], key)])))));
}

const fillable = f => f && (f.type === 0 || f.type === 1);
function readFields(c, key) {
  if (!c.fields?.length) return undefined;
  return Promise.all(c.fields.filter(fillable).map(async f => {
    const [name, value] = await Promise.all([decStr(f.name, key), decStr(f.value, key)]);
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
  return b64(await sha256(JSON.stringify([!!c.key || requiresUriChecksums(profile), c.key ?? null,
    c.organizationId ?? null, uris])));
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
  return { uris: valid.map(u => u.uri), m: valid.some(u => u.match != null) ? valid.map(u => u.match) : undefined };
}

async function readLogin(c, key, purpose, profile, stamp) {
  const l = c.login || {};
  const base = { id: c.id, rev: c.revisionDate, reprompt: c.reprompt === 1 || undefined,
    viewPassword: c.viewPassword === false ? false : undefined };
  if (purpose === 'password' || purpose === 'totp') return { ...base, [purpose]: await decStr(l[purpose], key) };
  if (purpose === 'passkey') return { ...base, passkeys: await readPasskeys(l, key, PASSKEY_FIELDS) };
  if (purpose === 'fill') {
    const [username, password, totp, fields] = await Promise.all([
      decStr(l.username, key), decStr(l.password, key), decStr(l.totp, key), readFields(c, key),
    ]);
    return { ...base, username, password, totp, fields };
  }
  const review = purpose === 'review', editing = purpose === 'edit' || review;
  if (!editing && purpose !== 'summary' && purpose !== 'full') throw new Error('Unknown login operation');
  const [name, username, uris, passkeys] = await Promise.all([
    decStr(c.name, key), decStr(l.username, key), verifiedLoginUris(c, key, profile),
    editing ? undefined : readPasskeys(l, key, purpose === 'summary' ? PUBLIC_PASSKEY_FIELDS : PASSKEY_FIELDS),
  ]);
  const display = { ...base, name, username, ...uris, passkeys, uriStamp: stamp ?? await uriSourceStamp(c, profile) };
  if (purpose === 'summary') {
    const summary = { ...display, note: !!c.notes || undefined, hasPassword: !!l.password || undefined,
      hasTotp: !!l.totp || undefined, hasFields: c.fields?.some(fillable) || undefined };
    if (!isSummary(summary)) throw protocolError('invalidVaultCache', 'Invalid vault cache');
    return summary;
  }
  const hidden = editing && c.viewPassword === false;
  const [notes, password, totp, fields] = await Promise.all([
    decStr(c.notes, key), hidden ? undefined : decStr(l.password, key),
    hidden ? undefined : decStr(l.totp, key), editing ? undefined : readFields(c, key),
  ]);
  if (!review) return { ...display, raw: c, key, notes, password, totp, fields };
  const created = l.fido2Credentials?.[0]?.creationDate;
  const passkeyCreatedAt = typeof created === 'string' && Number.isFinite(Date.parse(created))
    ? new Date(created).toISOString() : undefined;
  const custom = await Promise.all((c.fields || []).map(async f => ({
    type: f.type, name: await decStr(f.name, key), linkedId: f.linkedId ?? null,
    value: f.type === 3 ? null : (f.type === 1 && hidden ? '' : await decStr(f.value, key)),
  })));
  return { ...display, raw: c, key, notes, password, totp, fields: custom, reprompt: c.reprompt === 1,
    organizationId: c.organizationId ?? null, collectionIds: c.collectionIds || [], folderId: c.folderId ?? null,
    favorite: !!c.favorite, autofillOnPageLoad: l.autofillOnPageLoad ?? null,
    httpAuthenticationEnabled: l.httpAuthenticationEnabled === true, hasPasskey: !!l.fido2Credentials?.length, passkeyCreatedAt };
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
  if (typeof value === 'string' && value.startsWith('2.') && value.includes('|')) {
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
export async function saveCipher(s, userKey, item, v, authorize) {
  if (item?.raw?.edit === false) throw protocolError('readOnlyLogin', 'This login is read-only');
  if (item && (!item.raw || typeof item.raw !== 'object' || !item.id)) throw protocolError('loginIncomplete', 'Login data is incomplete; sync and try again');
  if (!v || !Array.isArray(v.uris)) throw protocolError('invalidLoginUrls', 'Login URLs are invalid');
  const c = item ? structuredClone(item.raw) : { type: 1, organizationId: null, folderId: null, favorite: false, reprompt: 0, login: {} };
  const org = v.review?.organizationId, changeOwner = !!org && !c.organizationId;
  if (org && c.organizationId && c.organizationId !== org) throw protocolError('invalidLoginLocation', 'The selected owner is unavailable');
  let key = item?.key || userKey, generated;
  try {
    if (changeOwner) {
      if (!c.key && c.attachments?.some(a => !a.key)) throw protocolError('legacyAttachmentShare', 'This attachment must be migrated before sharing');
      const ownerKey = await loginOrganizationKey(v.profile, userKey, org);
      try {
        if (!c.key) {
          generated = crypto.getRandomValues(new Uint8Array(64));
          if (item) await rotateCipher(c, key, generated);
          key = generated;
        }
        c.key = await encrypt(key, ownerKey);
        c.organizationId = org;
      } finally { clearKey(ownerKey); }
    }
    return await writeLoginCipher(s, key, item, v, c, authorize, changeOwner);
  } finally { clearKey(generated); }
}

async function writeLoginCipher(s, key, item, v, c, authorize, changeOwner) {
  const e = x => x ? encrypt(x, key) : null;
  const review = v.review || {};
  c.login ||= {};
  const now = new Date().toISOString();
  const hidden = item?.raw?.viewPassword === false;
  if (!hidden && item?.password && item.password !== v.password) {
    c.passwordHistory = [{ password: c.login.password, lastUsedDate: now }, ...(c.passwordHistory || [])].slice(0, 5);
    c.login.passwordRevisionDate = now;
  }
  c.name = await e(v.name);
  c.notes = await e(v.notes);
  if (Object.hasOwn(review, 'folderId')) c.folderId = review.folderId;
  if (Object.hasOwn(review, 'favorite')) c.favorite = review.favorite;
  if (Object.hasOwn(review, 'reprompt')) c.reprompt = review.reprompt ? 1 : 0;
  if (Object.hasOwn(review, 'autofillOnPageLoad')) c.login.autofillOnPageLoad = review.autofillOnPageLoad;
  if (Object.hasOwn(review, 'httpAuthenticationEnabled')) c.login.httpAuthenticationEnabled = review.httpAuthenticationEnabled;
  if (review.removePasskey) c.login.fido2Credentials = [];
  if (review.fields) c.fields = await Promise.all(review.fields.map(async f => ({
    type: f.type, name: await e(f.name), value: f.type === 3 ? null : await e(f.value), linkedId: f.type === 3 ? f.linkedId : null,
  })));
  c.login.username = await e(v.username);
  if (!hidden) {
    c.login.password = await e(v.password);
    c.login.totp = await e(v.totp);
  }
  // Keep encrypted URLs omitted from an older offline profile's verified view
  // when a user is saving an unrelated field. Never sign an omitted URL.
  const sameUris = item && !(changeOwner && !item.raw.key) && item.uris.length === v.uris.length && item.uris.every((uri, n) =>
    uri === v.uris[n] && (!review.uris || (review.uris[n].match ?? null) === (item.m?.[n] ?? null)));
  if (!sameUris) c.login.uris = await Promise.all(v.uris.map(async (u, n) => {
    const i = item?.uris.indexOf(u) ?? -1; // an edited URL keeps the match type of the one in its place
    return {
      uri: await encrypt(u, key),
      uriChecksum: await encrypt(b64(await sha256(u)), key), // official clients drop a URI whose checksum doesn't match
      match: review.uris ? review.uris[n].match ?? null : item?.uriStamp ? item.m?.[i >= 0 ? i : n] ?? null : item?.raw.login?.uris?.[i >= 0 ? i : n]?.match ?? null,
    };
  }));
  // one passkey per login, as in the official clients: saving one replaces the old
  if (v.passkey) c.login.fido2Credentials = [{
    ...Object.fromEntries(await Promise.all(PASSKEY_FIELDS.map(async (k) => [k, await e(v.passkey[k])]))), creationDate: v.passkey.creationDate }];
  delete c.login.uri; // legacy single-URI field; the server would append it to uris
  if (c.attachments) c.attachments2 = Object.fromEntries(c.attachments.map((a) => [a.id, { fileName: a.fileName, key: a.key }]));
  delete c.attachments;
  c.encryptedFor = JSON.parse(atob(s.tokens.access.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).sub; // user id from the JWT
  if (changeOwner) {
    if (item) c.lastKnownRevisionDate = c.revisionDate;
    return api(s, item ? `/ciphers/${item.id}/share` : '/ciphers/create', item ? 'PUT' : 'POST',
      { cipher: c, collectionIds: review.collectionIds }, authorize);
  }
  if (!item) return api(s, '/ciphers', 'POST', c, authorize);
  c.lastKnownRevisionDate = c.revisionDate;
  return api(s, `/ciphers/${item.id}`, 'PUT', c, authorize);
}

// Moves an item to the trash, as the official clients' Delete does (restorable there for 30 days).
export const deleteCipher = (s, id) => api(s, `/ciphers/${id}/delete`, 'PUT');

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
  const seen = new Set();
  for (const o of Array.isArray(json?.origins) ? json.origins : []) {
    let u;
    try { u = new URL(o); } catch { continue; }
    const host = normalizeHost(u.hostname);
    if (!host || ipHost(host) || isPublicSuffix(host)) continue;
    const label = baseDomain(host).split('.')[0];
    if (seen.size >= 5 && !seen.has(label)) continue;
    if (u.origin === origin) return true;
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
