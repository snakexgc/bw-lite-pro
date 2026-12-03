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
  const jsonResponse = sdk ? contentType.startsWith('application') && contentType.includes('json')
    : /application\/(?:problem\+)?json/i.test(contentType);
  const json = expectJson && jsonResponse ? await r.json() : undefined;
  return { ok: r.ok, status: r.status, json };
}

const responseValue = (obj, name) => obj?.[name[0].toLowerCase() + name.slice(1)] ?? obj?.[name];

export { jsonType, post, responseValue, sdkFetch, vaultFetch };
