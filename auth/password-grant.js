import { clearKey, decrypt, makeMasterKey, passwordHash, protocolError, stretch } from '../platform/crypto.js';
import { post, responseValue } from '../platform/transport.js';
import { browserDevice, urls } from '../platform/environment.js';
import { kdfSalt, prelogin, readKdf } from './prelogin.js';
import { availableLoginMethods, providerId } from './login-verification.js';
import { isVaultKey } from '../platform/cose.js';
import { requiresUriChecksums } from '../vault/profile.js';
import { requiresPasswordChange } from './master-password-policy.js';

function tokens(j) {
  if (typeof j?.access_token !== 'string' || !j.access_token || typeof j.token_type !== 'string') {
    throw protocolError('invalidIdentityToken', 'The server returned an invalid identity token');
  }
  return { access: j.access_token, refresh: typeof j.refresh_token === 'string' ? j.refresh_token : undefined,
    expires: Number.isFinite(j.expires_in) ? Date.now() + j.expires_in * 1000 : undefined };
}

async function sendLoginEmail(server, path, body, deviceId) {
  const r = await post(`${urls(server).api}${path}`, body, deviceId, false);
  if (![200, 201, 204].includes(r.status)) throw protocolError('sendEmailCodeFailed', 'Could not send the email verification code');
}

// code: {kind, value} on the second attempt, using a kind from the challenge's .methods.
// remember: the twoFactorToken an earlier 2FA login returned, tried before asking for a code.
async function login(server, email, password, deviceId, code, remember, storage) {
  email = email.trim().toLowerCase();
  const kdf = await prelogin(server, email, deviceId, storage);
  return passwordGrant(server, email, password, deviceId, code, remember, kdf);
}

async function passwordGrant(server, email, password, deviceId, code, remember, kdf, weakPassword = false) {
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
        passwordGrant(server, email, masterPassword, deviceId, nextCode, rememberedToken, kdf, weakPassword);
      const details = responseValue(j, 'TwoFactorProviders2');
      const providers = responseValue(j, 'TwoFactorProviders');
      const ids = details && Object.keys(details).length ? Object.keys(details) : Array.isArray(providers) ? providers.map(String) : [];
      const methods = availableLoginMethods(details, providers);
      if (r.status === 400 && ids.length) {
        if (!methods.length) throw protocolError('unsupportedTwoFactor', 'The server did not return a usable two-step verification method');
        weakPassword ||= await requiresPasswordChange(password, email, j);
        const challenge = Object.assign(new Error('Two-step login required'), { methods, details, kdf, weakPassword, continueLogin });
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
      if (r.status === 400 && responseValue(j, 'SsoOrganizationIdentifier')) {
        throw protocolError('ssoLoginRequired', 'Your organization requires single sign-on. Open your web vault to sign in.');
      }
      if (detail) throw new Error(detail);
      throw protocolError('loginFailed', `Login failed (${r.status})`, r.status);
    }
    const sessionTokens = tokens(j);
    if (responseValue(j, 'ForcePasswordReset') === true || weakPassword || await requiresPasswordChange(password, email, j)) {
      throw protocolError('passwordResetRequired', 'Sign in to the web vault to complete the required master password change');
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
    return { kdf: sameDerivation ? kdf : unlockKdf, protectedKey, userKey, tokens: sessionTokens,
      requireUriChecksums: requiresUriChecksums(j),
      twoFactorToken: trusted ? j.TwoFactorToken || j.twoFactorToken : undefined };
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
