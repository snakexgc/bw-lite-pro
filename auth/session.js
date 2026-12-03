import { staleCipherResponse } from '../platform/http-errors.js';
import { jsonType, post, sdkFetch, vaultFetch } from '../platform/transport.js';
import { urls } from '../platform/environment.js';
import { protocolError } from '../platform/crypto.js';
import { tokens } from './password-grant.js';
import { vaultResponse } from '../vault/sync-response.js';

const tokenRefreshWindow = 5 * 60e3;

function accessTokenClaims(accessToken) {
  try { return JSON.parse(atob(accessToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); }
  catch { return {}; }
}

async function refresh(server, refreshToken, accessToken) {
  const clientId = accessTokenClaims(accessToken)?.client_id ?? 'browser';
  const body = new URLSearchParams({ grant_type: 'refresh_token', client_id: clientId, refresh_token: refreshToken });
  const r = await post(`${urls(server).identity}/connect/token`, body);
  if (r.status !== 200 || !r.json?.access_token) {
    if (r.status === 400 && r.json?.error === 'invalid_grant') throw protocolError('sessionExpired', 'Session expired; log in again with Add vault using the same server and email');
    throw protocolError('refreshFailed', `Token refresh failed (${r.status})`, r.status);
  }
  const next = tokens(r.json);
  return { ...next, refresh: next.refresh || refreshToken };
}

// s: {server, tokens, onTokens(tokens)}. An access-only session cannot refresh.
async function api(s, path, method = 'GET', body, authorize, { expectJson = true, refreshBefore = false, sdk = false, readError } = {}) {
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
    if (tokenNeedsRefresh()) await refreshSession();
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
  } else if (r.status === 204 || !type.includes('application/json')) return;
  const value = await r.json();
  return path === '/sync' || /^\/ciphers(?:\/|$)/.test(path) ? vaultResponse(value) : value;
}

export { accessTokenClaims, api, refresh };
