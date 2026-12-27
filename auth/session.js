import { staleCipherResponse } from '../platform/http-errors.js';
import { jsonType, post, responseValue, sdkFetch, vaultFetch } from '../platform/transport.js';
import { urls } from '../platform/environment.js';
import { protocolError } from '../platform/crypto.js';
import { tokens } from './password-grant.js';
import { vaultResponse } from '../vault/sync-response.js';
import { withSdkClient } from '../platform/sdk.js';
import { accessTokenClaims } from './token-claims.js';

const tokenRefreshSeconds = 5 * 60;

async function refresh(server, refreshToken, accessToken) {
  const { client_id: clientId, sub } = accessTokenClaims(accessToken) ?? {};
  const body = new URLSearchParams({ grant_type: 'refresh_token', client_id: clientId, refresh_token: refreshToken });
  const r = await post(`${urls(server).identity}/connect/token`, body);
  if (r.status !== 200 || !responseValue(r.json, 'access_token')) {
    if (r.status === 400 && r.json?.error === 'invalid_grant') throw protocolError('sessionExpired', 'Session expired; log in again with Add vault using the same server and email');
    throw protocolError('refreshFailed', `Token refresh failed (${r.status})`, r.status);
  }
  const next = tokens(r.json);
  if (sub && accessTokenClaims(next.access)?.sub !== sub) {
    throw protocolError('invalidIdentityToken', 'The server returned an invalid identity token');
  }
  return { ...next, refresh: next.refresh || refreshToken };
}

async function prepareSession(s, authorize, refreshBefore = false) {
  const server = s.server;
  async function refreshSession() {
    if (!s.tokens.refresh) throw protocolError('sessionExpired', 'Session expired; log in again');
    if (authorize && !await authorize()) throw protocolError('vaultClosedDuringSave', 'Vault locked or removed before the save finished');
    const previous = s.tokens;
    const renew = token => refresh(server, token, previous.access);
    let tokens;
    try { tokens = s.refreshTokens ? await s.refreshTokens(previous, renew) : await renew(previous.refresh); }
    catch (error) {
      if (error.messageId === 'sessionExpired') await s.invalidate?.(previous);
      throw error;
    }
    if (authorize && !await authorize()) throw protocolError('vaultClosedDuringSave', 'Vault locked or removed before the save finished');
    if (!s.refreshTokens) await s.onTokens?.(tokens);
    s.tokens = tokens;
  }
  function tokenNeedsRefresh() {
    const claims = accessTokenClaims(s.tokens.access);
    if (!claims?.sub || typeof claims.sub !== 'string') {
      throw protocolError('invalidIdentityToken', 'The server returned an invalid identity token');
    }
    if (typeof claims.exp !== 'number') return true;
    const expirationTime = new Date(0).setUTCSeconds(claims.exp);
    return Math.round((expirationTime - Date.now()) / 1000) < tokenRefreshSeconds;
  }
  if (s.currentTokens) s.tokens = await s.currentTokens();
  const expiring = tokenNeedsRefresh();
  if (refreshBefore || expiring) await refreshSession();
  if (refreshBefore && tokenNeedsRefresh()) await refreshSession();
}

// Register only the repositories used by this operation. The caller persists
// confirmed results under its own account lock. Never retry an SDK error in JS.
export async function sdkOperation(s, authorize, action, method = 'SDK', path = '') {
  const deviceId = await s.getDeviceId?.();
  return withSdkClient(s.server, deviceId, async () => s.tokens.access, async client => {
    const platform = client.platform(), state = platform.state();
    try {
      const repo = () => {
        const rows = new Map();
        return { get: async id => rows.get(id) ?? null, set: async (id, row) => { rows.set(id, row); },
          remove: async id => { rows.delete(id); } };
      };
      state.register_client_managed_repositories({ cipher: repo(), send: repo() });
      await prepareSession(s, authorize);
      if (authorize && !await authorize(true)) throw protocolError('vaultClosedDuringSave', 'Vault locked or removed before the save finished');
      try { return await action(client); }
      catch (error) {
        if (error?.messageId) throw error;
        // The SDK error string can contain an entire server response. Keep only
        // the numeric HTTP status, never expose its payload or signed URLs.
        const status = Number(/^error in response: status code (\d{3})\b/.exec(error?.message)?.[1]) || 0;
        throw protocolError('apiFailed', `${method} ${path} failed (${status})`, method, path, status);
      }
    } finally { state.free(); platform.free(); }
  });
}

async function api(s, path, method = 'GET', body, authorize, { expectJson = true, refreshBefore = false, sdk = false, readError } = {}) {
  const server = s.server, base = new URL(urls(server).api);
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//') || /[\\#\u0000-\u001f\u007f]/u.test(path))
    throw protocolError('invalidVaultApiPath', 'Invalid vault API path');
  const prefix = base.pathname.replace(/\/$/, '');
  const target = new URL(base.origin + prefix + path);
  if (target.origin !== base.origin || !target.pathname.startsWith(prefix + '/'))
    throw protocolError('invalidVaultApiPath', 'Invalid vault API path');
  const trash = sdk && !expectJson && method === 'PUT' && !body && /^\/ciphers\/([^/]+)\/delete$/.exec(path);
  if (trash) return sdkOperation(s, authorize, async client => {
    const vault = client.vault(), ciphers = vault.ciphers();
    try { await ciphers.soft_delete(trash[1]); }
    finally { ciphers.free(); vault.free(); }
  }, method, path);
  await prepareSession(s, authorize, refreshBefore);
  const multipart = body instanceof FormData;
  const payload = multipart || body == null ? body : JSON.stringify(body);
  const deviceId = sdk ? await s.getDeviceId?.() : undefined;
  const send = async dispatch => {
    if (authorize && !await authorize(dispatch)) throw protocolError('vaultClosedDuringSave', 'Vault locked or removed before the save finished');
    const tokens = s.tokens;
    const headers = { Authorization: `Bearer ${tokens.access}` };
    if (expectJson && !sdk) headers.Accept = 'application/json';
    if (body != null && !multipart) headers['Content-Type'] = sdk ? 'application/json' : jsonType;
    const options = { method, body: payload, headers };
    const response = await (sdk ? sdkFetch(deviceId, target.href, options) : vaultFetch(target.href, options));
    return { response, tokens };
  };
  let result = await send(true);
  if (result.response.status === 401 && !sdk && expectJson) {
    await prepareSession(s, authorize);
    result = await send(false);
  }
  const r = result.response;
  if (!sdk && (r.status === 401 || r.status === 403)) await s.invalidate?.(result.tokens);
  const failed = sdk ? r.status >= 400 && r.status < 600 : ![200, 201, 204].includes(r.status);
  if (failed) {
    if (readError) throw await readError(r);
    const error = protocolError('apiFailed', `${method} ${path} failed (${r.status})`, method, path, r.status);
    if (r.status === 400 && method === 'PUT' && path.startsWith('/ciphers/')) {
      error.revisionConflict = await staleCipherResponse(r);
    }
    throw error;
  }
  if (!expectJson) return;
  const type = r.headers.get('content-type') ?? '';
  if (sdk) {
    if (!type.startsWith('application') || !type.includes('json')) {
      throw new Error(`${method} ${path}: expected a JSON response`);
    }
  } else if (r.status === 204) return;
  else if (!type.includes('application/json')) {
    if (type.includes('text/csv')) return r.text();
    if (type.includes('application/octet-stream')) {
      const match = r.headers.get('content-disposition')?.match(/filename[^;=\n]*=((['"]).*?\2|[^;\n]*)/);
      return { blob: await r.blob(), fileName: match ? match[1].replace(/['"]/g, '') : 'download' };
    }
    return;
  }
  const value = await r.json();
  return path === '/sync' || (!sdk && /^\/ciphers(?:\/|$)/.test(path)) ? vaultResponse(value) : value;
}

export { accessTokenClaims, api, refresh };
