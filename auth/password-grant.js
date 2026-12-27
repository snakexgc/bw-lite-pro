import { clearKey, decrypt, makeMasterKey, passwordHash, protocolError, stretch } from '../platform/crypto.js';
import { post, responseValue } from '../platform/transport.js';
import { browserDevice, urls } from '../platform/environment.js';
import { kdfSalt, prelogin, readKdf } from './prelogin.js';
import { availableLoginMethods, providerId } from './login-verification.js';
import { isVaultKey } from '../platform/cose.js';
import { requiresUriChecksums } from '../vault/profile.js';
import { requiresPasswordChange } from './master-password-policy.js';
import { accessTokenClaims } from './token-claims.js';

function tokens(j) {
  const access = responseValue(j, 'access_token'), refresh = responseValue(j, 'refresh_token');
  const expires = responseValue(j, 'expires_in');
  if (typeof access !== 'string' || !access || typeof responseValue(j, 'token_type') !== 'string') {
    throw protocolError('invalidIdentityToken', 'The server returned an invalid identity token');
  }
  return { access, refresh: typeof refresh === 'string' ? refresh : undefined,
    expires: Number.isFinite(expires) ? Date.now() + expires * 1000 : undefined };
}

async function sendLoginEmail(server, path, body, deviceId) {
  const r = await post(`${urls(server).api}${path}`, body, deviceId, false);
  if (![200, 201, 204].includes(r.status)) throw protocolError('sendEmailCodeFailed', 'Could not send the email verification code');
}

const expiredChallenge = () => protocolError('loginChallengeExpired', 'Login verification expired');
const invalidIdentity = () => protocolError('invalidIdentityToken', 'The server returned an invalid identity token');

function passwordUnlock(j) {
  const type = responseValue(j, 'Kdf');
  if ((type !== 0 && type !== 1) || responseValue(j, 'KdfIterations') == null ||
      (type === 1 && (responseValue(j, 'KdfMemory') == null || responseValue(j, 'KdfParallelism') == null))) throw invalidIdentity();
  const key = responseValue(j, 'Key');
  if (!key) throw protocolError('loginIncomplete', 'The server did not return a wrapped vault key');
  const master = responseValue(responseValue(j, 'UserDecryptionOptions'), 'MasterPasswordUnlock');
  if (master == null || typeof master !== 'object') throw invalidIdentity();
  const wrapped = responseValue(master, 'MasterKeyEncryptedUserKey');
  const settings = responseValue(master, 'Kdf'), salt = responseValue(master, 'Salt');
  if (typeof wrapped !== 'string' || typeof salt !== 'string' || settings == null) throw invalidIdentity();
  const unlockKdf = readKdf(settings, salt);
  const positive = n => Number.isSafeInteger(n) && n > 0;
  if (![0, 1].includes(unlockKdf.kdf) || !positive(unlockKdf.kdfIterations) ||
      (unlockKdf.kdf === 1 && (!positive(unlockKdf.kdfMemory) || !positive(unlockKdf.kdfParallelism)))) {
    throw invalidIdentity();
  }
  return { protectedKey: wrapped, unlockKdf };
}

// code: {kind, value} on the second attempt, using a kind from the challenge's .methods.
// remember: the twoFactorToken an earlier 2FA login returned, tried before asking for a code.
async function login(server, email, password, deviceId, code, remember, storage) {
  // Only prelogin and email-based key derivation normalize the case.
  email = email.trim();
  const kdf = await prelogin(server, email, deviceId, storage);
  return passwordGrant(server, email, password, deviceId, code, remember, kdf);
}

async function passwordGrant(server, email, password, deviceId, code, remember, kdf, weakPassword = false, deadline) {
  const mk = await makeMasterKey(password, email, kdf);
  const provider = providerId(code?.kind);
  let derived, wrapping;
  try {
    const masterPasswordHash = await passwordHash(mk, password);
    const device = browserDevice();
    const body = new URLSearchParams({
      scope: 'api offline_access',
      client_id: 'browser', deviceType: device.type, deviceIdentifier: deviceId, deviceName: device.name.toLowerCase(),
    });
    const secondFactor = provider ? code.value : remember;
    if (secondFactor) {
      body.set('twoFactorToken', secondFactor);
      body.set('twoFactorProvider', provider ?? '5');
      body.set('twoFactorRemember', provider && code.remember === true ? '1' : '0');
    }
    body.set('grant_type', 'password');
    body.set('username', email);
    body.set('password', masterPasswordHash);
    if (code?.kind === 'device' && code.value) body.set('newDeviceOtp', code.value);
    const r = await post(`${urls(server).identity}/connect/token`, body);
    const j = r.json ?? {};
    if (r.status !== 200) {
      // LoginStrategyService keeps a single deadline and clears its cached
      // strategy when the challenge changes between device and two-factor.
      deadline ??= Date.now() + 5 * 60e3;
      let active = true;
      function checkActive() {
        if (!active || Date.now() > deadline) throw expiredChallenge();
      }
      const continueLogin = async (masterPassword, nextCode, rememberedToken) => {
        checkActive();
        active = false;
        // Never attach a newly issued token to a different device challenge.
        if (nextCode?.kind === 'device' && (rememberedToken || null) !== (remember || null)) throw expiredChallenge();
        try {
          return await passwordGrant(server, email, masterPassword, deviceId, nextCode, rememberedToken, kdf, weakPassword, deadline);
        } catch (error) {
          if (error.retryChallenge) active = true;
          throw error;
        }
      };
      const send = (path, data) => {
        checkActive();
        return sendLoginEmail(server, path, data, deviceId);
      };
      const details = j.TwoFactorProviders2;
      if (r.status === 400 && details && Object.keys(details).length) {
        const methods = availableLoginMethods(details);
        if (code?.kind === 'device') throw Object.assign(expiredChallenge(), { clearRememberedToken: true });
        if (!methods.length) throw protocolError('unsupportedTwoFactor', 'The server did not return a usable two-step verification method');
        weakPassword ||= await requiresPasswordChange(password, email, j);
        const challenge = Object.assign(new Error('Two-step login required'), { methods, details, kdf, weakPassword, continueLogin, deadline });
        if (methods.includes('email')) challenge.sendEmail = () => send(
          '/two-factor/send-email-login', { email, masterPasswordHash, deviceIdentifier: deviceId,
            ssoEmail2FaSessionToken: '', authRequestAccessCode: '', authRequestId: '' });
        throw challenge;
      }
      if (r.status === 400 && j.ErrorModel?.Message === 'new device verification required') {
        if (provider) throw expiredChallenge();
        throw Object.assign(new Error('New device verification required'), { methods: ['device'], continueLogin, deadline,
          resendDevice: () => send('/accounts/resend-new-device-otp', { email, masterPasswordHash }) });
      }
      if (r.status === 400 && j.SsoOrganizationIdentifier) {
        throw protocolError('ssoLoginRequired', 'Your organization requires single sign-on. Open your web vault to sign in.');
      }
      const model = responseValue(j, 'ErrorModel') || j;
      const detail = r.status === 429 ? 'Rate limit exceeded. Try again later.' : responseValue(model, 'Message');
      const error = detail ? new Error(detail) : protocolError('loginFailed', `Login failed (${r.status})`, r.status);
      throw Object.assign(error, { retryChallenge: true });
    }
    // Identity classifies a missing JSON model as an HTTP error even on a
    // 200. The verification session survives this, unlike a JSON parse error.
    if (r.json == null) throw Object.assign(invalidIdentity(), { retryChallenge: true });
    const sessionTokens = tokens(j);
    if (responseValue(j, 'ForcePasswordReset') === true || weakPassword || await requiresPasswordChange(password, email, j)) {
      throw protocolError('passwordResetRequired', 'Sign in to the web vault to complete the required master password change');
    }
    const { protectedKey, unlockKdf } = passwordUnlock(j);
    const claims = accessTokenClaims(sessionTokens.access);
    if (!claims?.sub || typeof claims.sub !== 'string') throw invalidIdentity();
    const twoFactorToken = responseValue(j, 'TwoFactorToken');
    if (twoFactorToken != null && typeof claims.email !== 'string') throw invalidIdentity();
    const sameDerivation = kdfSalt(unlockKdf, email) === kdfSalt(kdf, email) &&
      ['kdf', 'kdfIterations', 'kdfMemory', 'kdfParallelism'].every(field => (kdf[field] ?? null) === (unlockKdf[field] ?? null));
    const trusted = provider ? code.remember === true : remember;
    derived = sameDerivation ? mk : await makeMasterKey(password, email, unlockKdf);
    wrapping = await stretch(derived);
    const userKey = await decrypt(protectedKey, wrapping);
    if (!isVaultKey(userKey)) {
      clearKey(userKey);
      throw protocolError('invalidVaultCache', 'Invalid vault key');
    }
    return { kdf: sameDerivation ? kdf : unlockKdf, protectedKey, userKey, tokens: sessionTokens,
      requireUriChecksums: requiresUriChecksums(j),
      twoFactorToken: trusted ? twoFactorToken : undefined };
  } finally {
    clearKey(wrapping);
    if (derived !== mk) clearKey(derived);
    clearKey(mk);
  }
}

async function unlock(password, email, kdf, protectedKey) {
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

export { login, passwordGrant, tokens, unlock };
