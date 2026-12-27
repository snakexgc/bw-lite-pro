import { brand, field, h, run, status, title } from './dom.js';
import { local, mode, popup } from './state.js';
import { errorText, t } from '../i18n/messages.js';
import { accountsView, showAccountState } from './account-views.js';
import { externalVerification, moveLoginToTab, providerId, verifyInTab } from '../auth/login-verification.js';
import * as bw from '../platform/bitwarden.js';
import { accountTask, adoptAccounts, newId, setKey, updateAccounts } from './accounts.js';
import { ensureDeviceId } from '../auth/account-state.js';
import { loadAccount, merge, syncAccount } from './vault-sync.js';
import { openUnlockedView, showView } from './navigation.js';

function loginView(draft) {
  const server = h('input', { value: popup.accounts.at(-1)?.server || 'https://vault.bitwarden.com', required: true, oninput: resetVerification });
  const email = h('input', { type: 'email', required: true, oninput: resetVerification, onkeydown: continueToPassword });
  const pw = h('input', { type: 'password', required: true, oninput: resetVerification });
  const label = h('input', { placeholder: t('defaultLabel') });
  const code = h('input', { id: 'login-code', autocomplete: 'one-time-code', inputMode: 'numeric',
    onpaste: event => {
      if (!['2fa', 'email', 'device'].includes(method)) return;
      const text = event.clipboardData?.getData('text')?.trim();
      if (!text) return;
      event.preventDefault();
      code.value = text;
      // Submit a user paste just as the corresponding verification pages do.
      if (event.isTrusted) form.requestSubmit();
    } });
  const remember = h('input', { type: 'checkbox', id: 'remember-two-factor' });
  const rememberField = h('label', { className: 'check' }, remember, t('rememberTwoFactor'));
  const codeLabel = h('label', { htmlFor: code.id });
  const codeLabels = { '2fa': 'authenticatorCode', email: 'emailCode', device: 'deviceCode', yubikey: 'yubikeyOtp',
    duo: 'verifyWithDuo', organizationDuo: 'verifyWithOrgDuo', webauthn: 'readSecurityKey' };
  const destination = h('p', { className: 'muted', hidden: true });
  const webVault = h('a', { target: '_blank', rel: 'noreferrer', hidden: true }, t('openWebVault'));
  const recovery = h('a', { target: '_blank', rel: 'noreferrer', hidden: true }, t('useRecoveryCode'));
  const switchButton = h('button', { type: 'button', className: 'link', onclick: () => runVerification(async () => {
    showMethod(challenge.methods[(challenge.methods.indexOf(method) + 1) % challenge.methods.length]);
    if (method === 'email' && !emailSent) await sendEmail();
  }) }, t('switchVerificationMethod'));
  const emailButton = h('button', { type: 'button', className: 'link', onclick: () => runVerification(async () => {
    if (method === 'device') {
      await challenge.resendDevice();
      code.value = '';
    } else await sendEmail();
  }) });
  const codeField = h('div', { className: 'login-code', hidden: true },
    h('div', { className: 'inline' }, codeLabel, switchButton, emailButton), code, destination, rememberField, recovery);
  const btn = h('button', { className: 'primary' }, t('logIn'));
  const cancel = h('button', { type: 'button', onclick: accountsView }, t('cancel'));
  const err = h('p', { className: 'err', role: 'alert' });
  let challenge, method, expires, timeout, prefetched, emailSent = false;

  // Enter on a validated address is the explicit transition to password
  // entry. Typing and blurring the address alone never submit it.
  function continueToPassword(event) {
    if (event.key !== 'Enter' || event.isComposing || pw.value || !email.checkValidity()) return;
    event.preventDefault();
    let srv;
    try { srv = bw.vaultServerUrl(server.value).href.replace(/\/$/, ''); }
    catch (error) { err.textContent = errorText(error); return; }
    pw.focus();
    const address = email.value.trim().toLowerCase();
    if (prefetched?.server === srv && prefetched.email === address) return;
    const entry = { server: srv, email: address };
    prefetched = entry;
    entry.pending = (async () => {
      entry.device = popup.settings.deviceId || await ensureDeviceId(local);
      return bw.prelogin(srv, address, entry.device, local);
    })();
    entry.pending.catch(() => { if (prefetched === entry) prefetched = undefined; });
  }

  function showMethod(next) {
    if (method !== next) {
      code.value = '';
      remember.checked = false;
    }
    method = next;
    codeField.hidden = !method;
    rememberField.hidden = !method || method === 'device' || method === 'webauthn';
    if (rememberField.hidden) remember.checked = false;
    code.hidden = externalVerification(method);
    code.required = Boolean(method) && !code.hidden;
    code.type = method === 'yubikey' ? 'password' : 'text';
    code.inputMode = method === 'yubikey' ? 'text' : 'numeric';
    destination.hidden = method !== 'email' || !challenge?.details?.[1]?.Email;
    destination.textContent = destination.hidden ? '' : challenge.details[1].Email;
    recovery.hidden = !method || method === 'device';
    if (!recovery.hidden) recovery.href = bw.vaultServerUrl(server.value).href.replace(/\/$/, '') + '/#/recover-2fa';
    btn.textContent = t(code.hidden ? codeLabels[method] : 'logIn');
    if (!method) return;
    codeLabel.textContent = t(codeLabels[method]);
    switchButton.hidden = challenge.methods.length < 2;
    emailButton.hidden = method !== 'email' && (method !== 'device' || !challenge.resendDevice);
    emailButton.textContent = t(method === 'device' || emailSent ? 'resendEmailCode' : 'sendEmailCode');
  }

  function resetVerification(event) {
    if (event?.target === server || event?.target === email) prefetched = undefined;
    clearTimeout(timeout);
    challenge = undefined;
    expires = undefined;
    webVault.hidden = true;
    emailSent = false;
    showMethod();
    err.textContent = '';
  }

  function expireAt(deadline) {
    expires = deadline;
    clearTimeout(timeout);
    timeout = setTimeout(expireVerification, Math.max(0, expires - Date.now()));
    timeout?.unref?.();
  }

  function expireVerification() {
    resetVerification();
    pw.value = '';
    err.textContent = t('loginChallengeExpired');
  }

  async function sendEmail() {
    await challenge.sendEmail();
    code.value = '';
    emailSent = true;
    emailButton.textContent = t('resendEmailCode');
  }

  function runVerification(action) {
    if (btn.disabled) return;
    if (expires && Date.now() >= expires) return expireVerification();
    return run(btn, err, async () => {
      const controls = [server, email, pw, code, remember, switchButton, emailButton, cancel];
      for (const control of controls) control.disabled = true;
      try { await action(); }
      finally {
        for (const control of controls) control.disabled = false;
        if (method) (code.hidden ? btn : code).focus();
      }
    });
  }

  const form = h('form', { id: 'login-form',
    onsubmit: (e) => {
      e.preventDefault();
      const signingIn = popup.viewVersion;
      let verification = method && { kind: method, value: method === 'device' ? code.value : code.value.trim(),
        remember: !rememberField.hidden && remember.checked === true };
      if (verification && !externalVerification(method) && !verification.value) return code.focus();
      return runVerification(async () => {
        const pending = challenge;
        const endpoint = bw.vaultServerUrl(server.value);
        const srv = endpoint.href.replace(/\/$/, ''), mail = email.value.trim();
        const sameVault = a => {
          if (a.email.toLowerCase() !== mail.toLowerCase()) return false;
          try { return bw.vaultServerUrl(a.server).href === endpoint.href; } catch { return false; }
        };
        adoptAccounts((await local.get('accounts')).accounts);
        // the same vault again (after a master password or KDF change elsewhere) is logged in again in place
        const old = popup.accounts.find(sameVault);
        const expectedWrapper = old?.protectedKey;
        // TokenService indexes remembered factors by the exact JWT email.
        // Keep our additional server/account boundary when resolving that key.
        const rememberedEmail = old && (bw.accessTokenClaims(old.tokens?.access)?.email ?? old.email);
        const trusted = rememberedEmail === mail ? old?.rememberedTwoFactorToken : undefined;
        if (!popup.settings.deviceId) {
          // Share the installation ID with SDK calls from already signed-in accounts.
          popup.settings.deviceId = await ensureDeviceId(local);
        }
        if (verification && (pending !== challenge || Date.now() >= expires)) return expireVerification();
        if (externalVerification(method)) {
          const data = challenge.details[providerId(method)];
          if (!mode && chrome.extension?.getViews?.({ type: 'popup' })?.includes(window)) {
            await moveLoginToTab({ server: srv, email: mail, password: pw.value, label: label.value, kdf: challenge.kdf,
              method, data, weakPassword: challenge.weakPassword, remember: verification.remember, expires });
            return;
          }
          const current = challenge;
          verification = await verifyInTab(srv, method, data, verification.remember, expires, t);
          if (current !== challenge || popup.viewVersion !== signingIn || Date.now() >= expires) throw new Error(t('loginChallengeExpired'));
        }
        let r;
        try {
          const entry = prefetched;
          prefetched = undefined;
          if (verification && challenge?.continueLogin) {
            r = await challenge.continueLogin(pw.value, verification, trusted);
          } else if (entry?.server === srv && entry.email === mail.toLowerCase() && entry.device === popup.settings.deviceId) {
            r = await bw.passwordGrant(srv, mail, pw.value, entry.device, verification, trusted, await entry.pending);
          } else {
            r = await bw.login(srv, mail, pw.value, popup.settings.deviceId, verification, trusted, local);
          }
        } catch (e) {
          if (['ssoLoginRequired', 'passwordResetRequired'].includes(e.messageId)) {
            resetVerification();
            pw.value = '';
            webVault.href = srv + '/';
            webVault.hidden = false;
            throw e;
          }
          if (trusted && (e.clearRememberedToken || e.methods?.some(m => m !== 'device') || e.messageId === 'unsupportedTwoFactor')) {
            await updateAccounts(list => list.map(a => a.id === old.id && a.rememberedTwoFactorToken === trusted
              ? { ...a, rememberedTwoFactorToken: null } : a));
          }
          if (!e.methods) {
            if (e.messageId === 'unsupportedTwoFactor' || (verification && !e.retryChallenge)) resetVerification();
            if (e.messageId === 'loginChallengeExpired') pw.value = '';
            throw e;
          }
          if (verification && (pending !== challenge || Date.now() >= expires)) return expireVerification();
          const retrying = e.methods.includes(method);
          if (!expires) expireAt(e.deadline ?? Date.now() + 5 * 60e3);
          challenge = e;
          if (!e.methods.includes('email')) emailSent = false;
          showMethod(retrying ? method : e.methods[0]);
          if (method === 'email' && !emailSent) await sendEmail();
          if (retrying) err.textContent = t('invalidVerificationCode');
          return;
        }
        clearTimeout(timeout);
        pw.value = '';
        code.value = '';
        btn.textContent = t('openingVault');
        const fields = { kdf: r.kdf, protectedKey: r.protectedKey, tokens: r.tokens, securityStampHash: null };
        if (r.requireUriChecksums) fields.requireUriChecksums = true;
        if (verification?.remember) fields.rememberedTwoFactorToken = r.twoFactorToken || null;
        const draft = old || { id: newId(), server: srv, email: mail, label: label.value.trim() || mail };
        try {
          const a = await setKey(draft, r.userKey, fields, expectedWrapper, old ? undefined : sameVault);
          if (!verification?.remember && trusted && r.twoFactorToken && r.twoFactorToken !== trusted) {
            await updateAccounts(list => list.map(x => x.id === a.id && x.rememberedTwoFactorToken === trusted
              ? { ...x, rememberedTwoFactorToken: r.twoFactorToken } : x));
          }
          let syncError;
          try { await syncAccount(a, { skipTokenRefresh: true }); }
          catch (error) {
            syncError = errorText(error);
            await accountTask(a, () => loadAccount(a)).catch(() => {});
          }
          if (popup.viewVersion !== signingIn) return;
          if (!popup.keys[a.id]) return showAccountState();
          merge();
          await openUnlockedView();
          if (syncError) status(syncError);
        } finally {
          if (popup.viewVersion === signingIn) {
            btn.textContent = t('logIn');
            resetVerification();
          }
        }
      });
    },
  },
    field(t('server'), server), field(t('email'), email), field(t('masterPassword'), pw), field(t('vaultLabel'), label), codeField,
    h('div', { className: 'inline' }, btn, popup.accounts.length && cancel), err, webVault);
  showView(title(popup.accounts.length ? t('addVault') : brand()), form);
  if (draft?.method && externalVerification(draft.method) && draft.expires > Date.now()) {
    server.value = draft.server;
    email.value = draft.email;
    label.value = draft.label;
    pw.value = draft.password;
    draft.password = '';
    challenge = { methods: [draft.method], details: { [providerId(draft.method)]: draft.data }, kdf: draft.kdf,
      continueLogin: (password, code, trusted) => bw.passwordGrant(draft.server, draft.email.trim(),
        password, popup.settings.deviceId, code, trusted, draft.kdf, draft.weakPassword === true, draft.expires) };
    expireAt(draft.expires);
    showMethod(draft.method);
    remember.checked = draft.remember;
    form.requestSubmit();
    return;
  }
  email.focus();
}

export { loginView };
