import { browserDevice, protocolVersion } from './environment.js';

const jsonType = 'application/json; charset=utf-8';

const formType = 'application/x-www-form-urlencoded; charset=utf-8';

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
function sdkFetch(deviceId, url, options) {
  // toSdkDevice in the pinned clients tree has no DuckDuckGoExtension case.
  // Its SDK fallback has no Bitwarden-Client-Name, unlike the TS transport.
  const type = browserDevice().type;
  return fetch(url, { ...options, headers: {
    'Device-Type': type === '27' ? '21' : type,
    ...(type !== '27' && { 'Bitwarden-Client-Name': 'browser' }),
    'Bitwarden-Client-Version': protocolVersion,
    ...(globalThis.navigator?.userAgent && { 'User-Agent': navigator.userAgent }),
    ...(deviceId && { 'Device-Identifier': deviceId }),
    ...options.headers,
  } });
}

async function post(url, body, deviceId, expectJson = true) {
  const form = body instanceof URLSearchParams;
  const headers = { 'Content-Type': form ? formType : jsonType };
  if (expectJson) headers.Accept = 'application/json';
  if (deviceId) headers['Device-Identifier'] = deviceId;
  const payload = form ? Array.from(body, ([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join('&')
    : JSON.stringify(body);
  const options = { method: 'POST', headers, body: payload };
  const r = await vaultFetch(url, options);
  const contentType = r.headers?.get('content-type') ?? '';
  // Identity uses two distinct readers. A successful refresh always decodes JSON,
  // whereas a password grant only inspects JSON and Problem Details responses.
  const jsonTypeHeader = contentType.includes('application/json');
  const jsonResponse = form ? (r.status === 200 && body.get('grant_type') === 'refresh_token') ||
      jsonTypeHeader || contentType.includes('application/problem+json')
    : (r.status === 200 || r.status === 201) && jsonTypeHeader;
  const json = expectJson && jsonResponse ? await r.json() : undefined;
  return { ok: r.ok, status: r.status, json };
}

// BaseResponse falls through only for a missing property. An explicit null
// takes precedence over any later spelling.
function responseValue(obj, name) {
  if (obj == null || obj[name] !== undefined) return obj?.[name];
  const initial = name[0], upper = initial.toUpperCase();
  const other = (initial === upper ? initial.toLowerCase() : upper) + name.slice(1);
  if (obj[other] !== undefined) return obj[other];
  const lower = name.toLowerCase();
  return obj[lower] === undefined ? obj[name.toUpperCase()] : obj[lower];
}

export { jsonType, post, responseValue, sdkFetch, vaultFetch };
