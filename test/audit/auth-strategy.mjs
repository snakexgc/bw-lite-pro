// Execute selected clients TS units in isolation. No installed Bitwarden SDK,
// extension profile, user data, or network connection is needed.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { prelogin } from '../../auth/prelogin.js';
import { passwordGrant } from '../../auth/password-grant.js';
import { verificationConnector } from '../../auth/login-verification.js';
import { accessFixture } from '../auth-fixtures.mjs';
import { encrypt, makeMasterKey, passwordHash, stretch } from '../../platform/crypto.js';

const checkout = process.argv[2];
if (!checkout) throw Error('node test/audit/auth-strategy.mjs <clients>');
const from = createRequire(path.resolve(checkout, 'package.json'));
const ts = from('typescript');
const shared = { ...from('rxjs'), ClientType: { Web: 'web' }, devFlagEnabled: () => false,
  UserKeyDefinition: class {}, KeyDefinition: { record: () => ({}) } };
const { of, firstValueFrom, BehaviorSubject } = shared;
function load(file) {
  const source = readFileSync(path.resolve(checkout, file + '.ts'), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const unit = {};
  new Function('require', 'exports', outputText)(() => shared, unit);
  Object.assign(shared, unit);
}
for (const file of ['platform/misc/range-with-default', 'models/response/base.response', 'auth/utils/assert-non-nullish.util',
  'models/response/error.response', 'enums/feature-flag.enum', 'auth/models/domain/auth-result',
  'auth/models/response/master-password-policy.response', 'auth/models/response/identity-two-factor.response',
  'auth/models/response/identity-device-verification.response', 'auth/models/response/identity-token.response',
  'auth/models/response/identity-sso-required.response', 'key-management/models/response/kdf-config.response',
  'platform/services/config/default-config.service', 'services/api.service', 'auth/webauthn-iframe',
  ...['token', 'token-two-factor', 'user-api-token', 'password-token'].map(n =>
    'auth/models/request/identity-token/' + n + '.request'),
  ...['password-prelogin-api.service', 'password-prelogin.request', 'password-prelogin.response',
    'password-prelogin.model', 'default-password-prelogin.service'].map(n => 'auth/password-prelogin/' + n),
]) load('libs/common/src/' + file);
for (const file of ['libs/legacy-crypto/src/enums/kdf-type.enum', 'libs/legacy-crypto/src/models/kdf-config',
  'libs/auth/src/common/login-strategies/login.strategy',
  'libs/auth/src/common/login-strategies/password-login.strategy',
  'libs/auth/src/common/services/login-strategies/login-strategy.service',
  'apps/browser/src/auth/services/extension-two-factor-auth-duo-component.service']) load(file);

const host = 'https://vault.bitwarden.eu';
const identity = 'https://identity.bitwarden.eu';
const env = { environment$: of({ getIdentityUrl: () => identity, getWebVaultUrl: () => host }) };
const mail = 'Case+test@Example.test', password = 'offline input';
const device = '00000000-0000-4000-8000-000000000044';
const kdf = { kdf: 0, kdfIterations: 5000 };
const settings = { kdfType: 0, iterations: 5000 };
const flag = shared.FeatureFlag.PM27060_PasswordPreloginFromSdk;
assert.equal(flag, 'pm-27060-password-prelogin-from-sdk');
const originalFetch = globalThis.fetch;
let answer, requests = [];
try {
  globalThis.fetch = async (url, options) => {
    const request = new Request(url, options);
    requests.push(request);
    return answer(request);
  };
  const api = Object.assign(Object.create(shared.ApiService.prototype), {
    environmentService: env, platformUtilsService: { getClientType: () => 'browser' }, deviceType: '2',
    httpOperations: { createRequest: (url, init) => new Request(url, init) }, fetch: globalThis.fetch,
  });
  let raw, hits = 0;
  const preApi = new shared.PasswordPreloginApiService({
    send: async (method, url, body, auth, json, base) => {
      assert.deepEqual([method, url, JSON.stringify(body), auth, json, base],
        ['POST', '/accounts/prelogin/password', JSON.stringify({ email: mail.toLowerCase() }), false, true, identity]);
      hits++;
      return raw;
    },
  }, env);
  const pre = new shared.DefaultPasswordPreloginService(preApi, null, {
    getFeatureFlag: key => shared.getFeatureFlagValue(null, key),
  }, { emailToSalt: value => value });
  const pairs = [[{ kdfSettings: settings, salt: 'discard' }, true],
    [{ KDFSETTINGS: { KDFTYPE: 0, ITERATIONS: 5000, MEMORY: 16 } }, true],
    [{ kdfSettings: { ...settings, iterations: 4999 } }, false],
    [{ kdfSettings: { kdfType: 1, iterations: 2, memory: 16, parallelism: 1 } }, true],
    [{ kdfSettings: { kdfType: 1, iterations: 2, memory: 16 } }, false],
    [{ kdfSettings: { kdfType: 0, iterations: 5000.5 } }, true, false],
    [{ KdfSettings: null, kdfSettings: settings }, false], [kdf, false]];
  for (const [data, expected, liteExpected = expected] of pairs) {
    raw = data;
    hits = 0;
    pre.clearCache();
    requests = [];
    answer = req => Response.json(req.url.endsWith('/config') ? {} : raw);
    const result = await Promise.allSettled([mail, mail.toLowerCase()].flatMap(email => [
      firstValueFrom(pre.getPreloginData$(email)), prelogin(host, email, device),
    ]));
    assert.equal(hits, 1);
    assert.equal(requests.filter(r => r.url.endsWith('/prelogin/password')).length, 1);
    for (const [i, value] of result.entries()) {
      assert.equal(value.status === 'fulfilled', i % 2 ? liteExpected : expected);
    }
    if (expected && liteExpected) {
      const { kdfConfig: config, salt } = result[0].value;
      const lite = result[1].value;
      assert.equal(salt, mail.toLowerCase());
      assert.equal(lite.unlockSalt, undefined);
      assert.deepEqual([lite.kdfIterations, lite.kdfMemory, lite.kdfParallelism],
        [config.iterations, config.memory, config.parallelism]);
    }
  }

  const hash = await passwordHash(await makeMasterKey(password, mail, kdf), password);
  const factor = { TwoFactorProviders2: { 1: {} } };
  const otp = { ErrorModel: { Message: 'new device verification required' } };
  const invalidCode = { ErrorModel: { Message: 'fixture' } };
  const plans = [
    [otp, factor, false], [factor, otp, false], [otp, otp, true], [factor, factor, true],
    [factor, invalidCode, true], [otp, invalidCode, true], [factor, 'offline', false],
    [otp, 'malformed', false], [factor, 'expired', false],
    [otp, 'plain', true], [factor, 'null', true], [factor, 'empty', true], [otp, 'invalid-token', false],
  ];
  for (const [first, next, reusable] of plans) {
    const tokenRequest = new shared.PasswordTokenRequest(mail, hash, undefined,
      { type: '2', name: 'chrome', identifier: device });
    const cache = new BehaviorSubject({ tokenRequest, userEnteredEmail: mail });
    const strategy = Object.assign(Object.create(shared.PasswordLoginStrategy.prototype), {
      apiService: api, cache, tokenService: { clearTwoFactorToken() {} },
      twoFactorService: { clearSelectedProvider() {}, setProviders() {} },
    });
    const service = Object.assign(Object.create(shared.LoginStrategyService.prototype), {
      loginStrategy$: of(strategy), i18nService: { t: id => id },
      loginStrategySessionTimeoutService: { async cancelSessionTimeout() {} },
      loginStrategyCacheService: { cacheData$: cache, clearCache: () => cache.next(null),
        cacheExpiration$: of(next === 'expired' ? new Date(0) : null) },
    });
    requests = [];
    answer = () => Response.json(first, { status: 400 });
    const [official] = await strategy.startLogIn();
    const lite = await passwordGrant(host, mail, password, device, null, null, kdf).catch(e => e);
    assert.equal(official.requiresTwoFactor, first === factor);
    assert.equal(lite.methods[0], first === factor ? 'email' : 'device');
    assert.ok(await requests[0].text() === await requests[1].text(), 'initial forms');
    requests = [];
    answer = () => {
      if (next === 'offline') throw new TypeError('offline');
      if (next === 'malformed') return new Response('{', { status: 400, headers: { 'Content-Type': 'application/json' } });
      if (next === 'plain') return new Response('fixture', { headers: { 'Content-Type': 'text/plain' } });
      if (next === 'null') return Response.json(null);
      if (next === 'empty') return new Response(null, { status: 204 });
      if (next === 'invalid-token') return Response.json({});
      return Response.json(next, { status: 400 });
    };
    const originalNow = Date.now;
    if (next === 'expired') Date.now = () => lite.deadline + 1;
    try {
      const kind = first === factor ? 'email' : 'device';
      const code = '000321';
      const tsResult = await (first === otp ? service.logInNewDeviceVerification(code) :
        service.logInTwoFactor(new shared.TokenTwoFactorRequest(1, code, false))).catch(e => e);
      const liteResult = await lite.continueLogin(password, { kind, value: code }).catch(e => e);
      if (next === 'expired') {
        assert.equal(tsResult.message, 'sessionTimeout');
        assert.equal(liteResult.messageId, 'loginChallengeExpired');
        assert.equal(requests.length, 0);
      } else {
        assert.equal(requests.length, 2);
        assert.ok(await requests[0].text() === await requests[1].text(), 'verification forms');
      }
      assert.equal(cache.value != null, reusable);
      assert.equal(Boolean(liteResult.continueLogin || liteResult.retryChallenge), reusable);
      if (!reusable) {
        const before = requests.length;
        await assert.rejects(service.logInTwoFactor(new shared.TokenTwoFactorRequest(1, code)), /sessionTimeout/);
        await assert.rejects(lite.continueLogin(password, { kind, value: code }), { messageId: 'loginChallengeExpired' });
        assert.equal(requests.length, before);
      }
    } finally { Date.now = originalNow; }
  }

  let opened;
  const parent = 'chrome-extension://test/?parent=雪';
  const platform = { launchUri: url => { opened = url; } };
  const input = { challenge: 'fixture', allowCredentials: [], displayName: '雪 +/' };
  const i18n = { translationLocale: 'zh-CN', t: () => '雪 +/' };
  const win = { document: { location: { href: parent }, createElement: () => ({}) } };
  new shared.WebAuthnIFrame(win, host, true, platform, i18n).init(input);
  assert.ok(opened === verificationConnector(host, 'webauthn', input, parent, i18n.translationLocale, i18n.t).href);
  const duo = new shared.ExtensionTwoFactorAuthDuoComponentService(null, env, i18n, platform, null);
  for (const method of ['duo', 'organizationDuo']) {
    const AuthUrl = 'https://api-fixture.duosecurity.com/oauth/v1/authorize?param=%2B%2F';
    await duo.launchDuoFrameless(AuthUrl);
    assert.ok(opened === verificationConnector(host, method, { AuthUrl }, parent, i18n.translationLocale, i18n.t).href);
  }
  load('libs/legacy-crypto/src/enums/encryption-type.enum');
  load('libs/legacy-crypto/src/models/enc-string');
  load('libs/common/src/key-management/master-password/models/response/master-password-unlock.response');
  load('libs/common/src/auth/models/response/user-decryption-options/user-decryption-options.response');
  load('libs/auth/src/common/models/domain/user-decryption-options');
  const key = await encrypt(new Uint8Array(64), await stretch(await makeMasterKey(password, mail, kdf)));
  const master = { Salt: mail, Kdf: settings, MasterKeyEncryptedUserKey: key };
  const standard = { Kdf: 0, KdfIterations: 5000, Key: key, access_token: accessFixture(mail), token_type: 'Bearer',
    UserDecryptionOptions: { MasterPasswordUnlock: master } };
  const withMaster = patch => ({ UserDecryptionOptions: { MasterPasswordUnlock: { ...master, ...patch } } });
  const models = [[{}, true], [{ UserDecryptionOptions: null }, false], [{ Kdf: null }, false], [{ Kdf: '0' }, false],
    [{ KdfIterations: null }, false], [{ Kdf: 1, KdfMemory: 16 }, false], [withMaster({ Salt: null }), false],
    [withMaster({ Kdf: { kdfType: 0 } }), false],
    [withMaster({ MasterKeyEncryptedUserKey: null, MasterKeyWrappedUserKey: key }), false]];
  for (const [patch, accepted] of models) {
    const json = { ...standard, ...patch };
    answer = () => Response.json(json);
    const [official, lite] = await Promise.allSettled([
      api.postIdentityToken(new shared.PasswordTokenRequest(mail, hash)).then(model => {
        shared.UserDecryptionOptions.fromIdentityTokenResponse(model);
        return model;
      }),
      passwordGrant(host, mail, password, device, null, null, kdf),
    ]);
    assert.equal(official.status === 'fulfilled', accepted);
    assert.equal(lite.status === 'fulfilled', accepted);
    if (accepted) assert.ok(official.value.key.toSdk() === lite.value.protectedKey);
  }
  shared.KeyDefinition = class {};
  load('libs/common/src/platform/services/translation.service');
  load('libs/common/src/platform/services/i18n.service');
  load('apps/browser/src/platform/services/i18n.service');
  const state = { get: () => ({ state$: of(null) }) };
  const locales = [...new shared.default('en', state).supportedTranslationLocales,
    'en-US', 'fr-CA', 'zh-HK', 'zh_CN', 'xx', 'fil-PH', 'pt'];
  for (const locale of locales) {
    const official = new shared.default(locale, state);
    await official.init();
    const url = verificationConnector(host, 'webauthn', input, parent, locale, i18n.t);
    assert.equal(url.searchParams.get('locale'), official.translationLocale, locale);
  }
  console.log('Auth TS comparisons:', pairs.length, 'prelogin pairs (one expected fractional-input difference),',
    plans.length, 'strategy sequences, 3 connector URLs,', models.length, 'identity model pairs and', locales.length, 'locales passed');
} finally { globalThis.fetch = originalFetch; }
