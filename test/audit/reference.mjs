import { sdkPasswordPrelogin } from '../../platform/sdk.js';
// Supply the pinned clients checkout and the extracted, integrity-checked npm package.
// Only the selected TypeScript units are executed. Network, account state and host APIs
// are fixtures. Never resolve the installed SDK through clients/node_modules.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadSdk } from './sdk.mjs';
import { createRequire } from 'node:module';
import { isDeepStrictEqual } from 'node:util';
import { api, refresh, passwordGrant, passwordHash, makeMasterKey, deleteCipher } from '../../platform/bitwarden.js';
import { post, vaultFetch } from '../../platform/transport.js';
import { browserDevice, protocolVersion } from '../../platform/environment.js';

const [checkout, sdkDir, variant = 'simd'] = process.argv.slice(2);
if (!checkout || !sdkDir) throw Error('node test/audit/reference.mjs <clients> <sdk-package> [simd|mvp]');
const read = file => fs.readFileSync(path.resolve(checkout, file), 'utf8');
const version = JSON.parse(read('apps/browser/src/manifest.json')).version;
const locked = JSON.parse(read('package-lock.json')).packages['node_modules/@bitwarden/sdk-internal'];
assert.equal(JSON.parse(fs.readFileSync(path.resolve(sdkDir, 'package.json'))).version, locked.version);
assert.equal(version, protocolVersion);
const fromClients = createRequire(path.resolve(checkout, 'package.json'));
const ts = fromClients('typescript');
const { of, map, firstValueFrom } = fromClients('rxjs');
const server = 'https://example.test:8443/a%20b/%E5%BA%93';
const id = '00000000-0000-4000-8000-000000000001';
const device = '00000000-0000-4000-8000-000000000002';
const env = { getApiUrl: () => server + '/api', getIdentityUrl: () => server + '/identity' };
const environment = { getEnvironment$: () => of(env), environment$: of(env) };
const platform = { getAppId: async () => device };
const account = { activeAccount$: of({ id }) };
const log = { warning() {}, debug() {}, startMeasurement: () => ({ finish() {} }) };
const shared = { of, map, firstValueFrom, flagEnabled: () => false, CoreSyncService: class {},
  PerfTrackGroup: { Sync: 'sync' }, AuthenticationStatus: { LoggedOut: 0 } };
// Resolve only the imports used by the test scenarios. Importing the browser bundle
// directly would start the extension and use the wrong installed SDK.
function loadUnit(file) {
  const source = read(file + '.ts');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const imports = name => name === 'path' ? path.posix : name === 'url' ? fromClients('url') : shared;
  const unit = {};
  new Function('require', 'exports', outputText)(imports, unit);
  Object.assign(shared, unit);
}
const common = 'libs/common/src/';
for (const name of [
  'enums/device-type.enum', 'enums/http-status-code.enum', 'platform/misc/utils', 'platform/misc/user-agent-data',
  'platform/abstractions/sdk/sdk.service',
  'platform/misc/fetch-middleware', 'models/response/base.response', 'models/response/error.response',
  'models/response/problem-details-error.response', 'models/response/profile.response', 'models/response/domains.response',
  'platform/sync/sync.response', 'platform/sync/default-sync.service', 'platform/misc/range-with-default',
  'auth/utils/assert-non-nullish.util', 'auth/models/response/refresh-token.response',
  'auth/models/response/master-password-policy.response', 'auth/models/response/identity-token.response',
  'auth/models/response/identity-two-factor.response', 'auth/models/response/identity-device-verification.response',
  'auth/models/response/identity-sso-required.response',
  ...['device','token','token-two-factor','user-api-token','password-token'].map(n => 'auth/models/request/identity-token/' + n + '.request'),
  'services/api.service',
]) loadUnit(common + name);
for (const name of ['libs/client-type/src/index', 'libs/legacy-crypto/src/enums/kdf-type.enum',
  'libs/legacy-crypto/src/models/kdf-config', 'apps/browser/src/platform/services/platform-utils/browser-platform-utils.service',
  'libs/importer/src/services/import-api.service']) loadUnit(name);

globalThis.chrome = { runtime: { getManifest: () => ({ version }) } };
const utils = new shared.BrowserPlatformUtilsService(null, globalThis);
const devices = [];
for (const [ua, brand] of [['Firefox/120'], ['Chrome/120 Edg/120', 'DuckDuckGo'], ['Chrome/120 OPR/77'],
  ['Chrome/120 Edg/120'], ['Chrome/120 Vivaldi/3'], ['Safari/10'], ['Chrome/120 Safari/537']]) {
  Object.defineProperty(globalThis, 'navigator', { configurable: true,
    value: { userAgent: 'Fixture ' + ua, userAgentData: { brands: brand ? [{ brand }] : [] } } });
  shared.BrowserPlatformUtilsService.deviceCache = null;
  assert.equal(String(utils.getDevice()), browserDevice().type);
  assert.equal(await utils.packageType(), browserDevice().name + ' Extension');
  devices.push({ navigator, deviceType: shared.toSdkDevice(utils.getDevice()) });
}
const mockAccess = 'a.' + Buffer.from(JSON.stringify({ sub: id, client_id: 'browser', exp: 4102444800 })).toString('base64url') + '.b';
const tokenService = {
  getAccessToken: async () => mockAccess, tokenNeedsRefresh: async () => false,
  getRefreshToken: async () => 'r +/&=', decodeAccessToken: async () => ({ client_id: 'browser', sub: id }),
  setTokens: async accessToken => ({ accessToken }),
};
const timeouts = { getVaultTimeoutByUserId$: () => of(10), getVaultTimeoutActionByUserId$: () => of(0) };
let loggedOut = 0;
const logout = async () => { loggedOut++; };
const tsApi = new shared.ApiService(tokenService, utils, environment, platform, null, log, logout,
  timeouts, account, { createRequest: (url, init) => new Request(url, init) });
const session = { server, tokens: { access: mockAccess }, getDeviceId: platform.getAppId, invalidate: logout };
let requests = [], reply;
globalThis.fetch = async (input, init) => {
  const request = new Request(input, init);
  const { method, url, headers, cache, mode, credentials, redirect, referrer, referrerPolicy } = request;
  assert.equal(new URL(url).hostname, 'example.test');
  requests.push({ method, url, headers: [...headers], cache, mode, credentials, redirect, referrer, referrerPolicy,
    body: await request.text() });
  const response = reply(requests.length, request);
  Object.defineProperty(response, 'url', { value: url });
  return response;
};
const glue = await loadSdk(sdkDir, variant);
const sdk = new glue.PasswordManagerClient({ get_access_token: tokenService.getAccessToken },
  { identityUrl: env.getIdentityUrl(), apiUrl: env.getApiUrl(), deviceType: 'ChromeExtension',
    deviceIdentifier: device, bitwardenClientVersion: version, userAgent: navigator.userAgent },
  new glue.ManagedSettingsClient());
async function capture(fn) {
  requests = [];
  loggedOut = 0;
  let outcome, value;
  try { value = await fn(); outcome = 'ok'; }
  catch (err) {
    if (err instanceof ReferenceError || err instanceof assert.AssertionError ||
        (err instanceof TypeError && err.message !== 'offline')) throw err;
    outcome = 'error';
  }
  return { requests, outcome, loggedOut, value };
}
let comparisons = 0;
async function compare(name, responder, official, lite, project = r => r.outcome) {
  reply = responder;
  const a = await capture(official), b = await capture(lite);
  // Deliberately omit bodies, headers and the response objects from diagnostics.
  assert.ok(a.requests.length && isDeepStrictEqual(a.requests, b.requests), name + ' final request mismatch');
  assert.ok(isDeepStrictEqual(project(a), project(b)), name + ' different result');
  assert.equal(a.loggedOut, b.loggedOut, name + ' invalidation');
  comparisons++;
  return a;
}
const json = (value, status = 200) => () => Response.json(value, { status });
const statuses = [200,201,202,204,301,302,303,307,308,400,401,403,404,409,412,413,415,422,429,500,502,503,504];
const responses = payload => [
  ...statuses.map(code => [code, () => new Response(code === 204 ? null : JSON.stringify(payload),
    { status: code, headers: { 'content-type': 'application/json', 'retry-after': '1' } })]),
  ...['text/plain','application/problem+json','application/example+json','Application/JSON','text/csv',
    'application/octet-stream'].map(mime => [mime, () => new Response(JSON.stringify(payload),
      { headers: { 'content-type': mime, 'content-disposition': 'attachment; filename="sample.csv"' } })]),
  ...['','{'].map(body => ['bad JSON', () => new Response(body, { headers: { 'content-type': 'application/json' } })]),
  ['no MIME', () => new Response(new Uint8Array([49]))], ['network', () => { throw new TypeError('offline'); }],
];
const readResult = ({ outcome, value }) => [outcome, value?.blob ? [value.fileName, value.blob.size] : value];
const pre = { kdfSettings: { kdfType: 0, iterations: 600000 }, salt: null };
const email = 'tést+foo@example.test';
const upload = { ciphers: [], folders: [], folderRelationships: [] };
for (const { navigator: simulated, deviceType } of devices) {
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: simulated });
  shared.BrowserPlatformUtilsService.deviceCache = null;
  const other = new glue.PasswordManagerClient({ get_access_token: tokenService.getAccessToken },
    { identityUrl: env.getIdentityUrl(), apiUrl: env.getApiUrl(), deviceType,
      deviceIdentifier: device, bitwardenClientVersion: version, userAgent: simulated.userAgent },
    new glue.ManagedSettingsClient());
  await compare('device ' + deviceType, json(pre), () => other.auth().login().get_password_prelogin(email),
    () => sdkPasswordPrelogin(server, device, email));
  other.free();
}
for (const [kind, mock] of responses(123)) {
  const result = await compare('revision ' + kind, mock, () => tsApi.getAccountRevisionDate(id),
    () => api(session, '/accounts/revision-date'), readResult);
  assert.equal(result.requests.length, kind === 401 ? 2 : 1);
  await compare('import ' + kind, mock, () => new shared.ImportApiService(tsApi).postImportCiphers(upload),
    () => api(session, '/ciphers/import', 'POST', upload, undefined, { expectJson: false }));
  const del = await compare('soft delete ' + kind, mock, () => sdk.vault().ciphers().soft_delete(id),
    () => deleteCipher(session, id));
  assert.equal(del.requests.length, 1);
  assert.equal(del.outcome, kind === 'network' || kind >= 400 ? 'error' : 'ok');
}
for (const [kind, mock] of responses(pre)) {
  const result = await compare('prelogin ' + kind, mock,
    () => sdk.auth().login().get_password_prelogin(email),
    () => sdkPasswordPrelogin(server, device, email));
  if (kind === 200) assert.equal(result.outcome, 'ok');
}
for (const [kind, mock] of responses({ access_token: mockAccess, token_type: 'Bearer', expires_in: 3600 })) {
  const result = await compare('refresh ' + kind, mock, () => tsApi.refreshAccessToken(id),
    () => refresh(server, 'r +/&=', mockAccess));
  if (kind === 200 || kind === 'text/plain') assert.equal(result.outcome, 'ok');
}
await compare('401 then 200', n => Response.json(44, { status: n === 1 ? 401 : 200 }),
  () => tsApi.getAccountRevisionDate(id), () => api(session, '/accounts/revision-date'), readResult);
await compare('invalid grant', json({ error: 'invalid_grant' }, 400), () => tsApi.refreshAccessToken(id),
  () => api({ ...session, tokens: { access: mockAccess, refresh: 'r +/&=', expires: 0 } }, '/sync', 'GET', undefined, undefined, { refreshBefore: true }));
await compare('anonymous config', json({ featureStates: {} }), () => tsApi.send('GET', '/config', null, false, true),
  () => vaultFetch(env.getApiUrl() + '/config', { method: 'GET', headers: { Accept: 'application/json', 'Device-Identifier': device } }));
await compare('user config', json({ featureStates: {} }), () => tsApi.send('GET', '/config', null, id, true),
  () => api(session, '/config'), readResult);
await compare('prelogin TS', json(pre), () => tsApi.send('POST', '/accounts/prelogin/password', { email }, false, true, env.getIdentityUrl()),
  () => post(env.getIdentityUrl() + '/accounts/prelogin/password', { email }, device));
for (const [url, data] of [['/two-factor/send-email-login', { email, masterPasswordHash: 'test', deviceIdentifier: device,
  ssoEmail2FaSessionToken: '', authRequestAccessCode: '', authRequestId: '' }],
  ['/accounts/resend-new-device-otp', { email, masterPasswordHash: 'test' }]]) {
  await compare('email ' + url, () => new Response(null, { status: 204 }), () => tsApi.send('POST', url, data, false, false),
    () => post(env.getApiUrl() + url, data, device, false));
}
const kdf = { kdf: 0, kdfIterations: 5000 };
const sample = 'synthetic input';
const login = 'Tést+foo@Example.test';
const hash = await passwordHash(await makeMasterKey(sample, login, kdf), sample);
for (const [kind, num] of [['plain'], ['device'], ['2fa',0], ['email',1], ['duo',2], ['yubikey',3],
  ['remember',5], ['organizationDuo',6], ['webauthn',7]]) {
  const value = 'a +/=&雪';
  const factor = num == null ? undefined : new shared.TokenTwoFactorRequest(num, value, num !== 5);
  const req = new shared.PasswordTokenRequest(login, hash, factor, new shared.DeviceRequest(device, utils), kind === 'device' ? value : undefined);
  const auth = kind === 'plain' || kind === 'remember' ? undefined : { kind, value, remember: true };
  const r = await compare('password grant ' + kind, json({ Message: 'fixture' }, 400),
    () => tsApi.postIdentityToken(req),
    () => passwordGrant(server, login, sample, device, auth, kind === 'remember' ? value : undefined, kdf));
  assert.equal(r.outcome, 'error');
}
const profile = { Id: id, SecurityStamp: 'test', Organizations: [] };
const snapshot = { Ciphers: [], Profile: profile, Sends: [], Domains: {} };
const sync = await compare('sync', json(snapshot), () => tsApi.getSync(id), () => api(session, '/sync'),
  r => [r.value.profile.id, r.value.profile.securityStamp, r.value.ciphers.length, r.value.sends.length]);
assert.equal(sync.requests[0].url, server + '/api/sync');
const svc = Object.assign(Object.create(shared.DefaultSyncService.prototype), {
  apiService: tsApi, accountService: account, authService: { authStatusFor$: () => of(2) }, logService: log,
  syncStarted() {}, syncCompleted: ok => ok, setLastSync: async () => {}, lastSync$: () => of(new Date(100)),
  inFlightApiCalls: new Map(), processSyncResponse: async r => assert.equal(r.profile.id, id),
});
for (const [force, skipTokenRefresh, revision, expected] of [
  [true, true, 0, ['sync']], [true, false, 0, ['token','sync']],
  [false, false, 100, ['revision-date']], [false, false, 101, ['revision-date','token','sync']],
]) {
  reply = (_, r) => Response.json(r.url.endsWith('token') ? { access_token: mockAccess, token_type: 'Bearer' } :
    r.url.endsWith('sync') ? snapshot : revision);
  const observed = await capture(() => svc.fullSync(force, { skipTokenRefresh, allowThrowOnError: true }));
  assert.equal(observed.outcome, 'ok');
  assert.deepEqual(observed.requests.map(r => r.url.split('/').pop()), expected);
}
console.log('Reference differential:', comparisons, 'paired cases and 4 reference sync flows passed,', variant, locked.version);
