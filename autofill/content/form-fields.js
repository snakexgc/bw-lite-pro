(() => {
  if (globalThis.bwliteFormFields) return;
  const textTypes = new Set(['text', 'email', 'tel']);
  const otherWords = /newsletter|subscri(?:be|ption)|mailing\s*list|\bsearch\b|checkout|payment|contact\s*us|订阅|訂閱|搜索|搜尋/i;
  const otpWords = /\b(?:t?otp|otc|[2m]fa)(?:\s*(?:code|confirmation))?\d*\b|one\s*time|(?:two|second|multi)\s*factor|two\s*step|twofa|(?:verification|authenticat(?:ion|or)|security|approvals?)\s*code|验证码|驗證碼|[两兩二]步[验驗][证證]/i;
  const recoveryWords = /\b(?:backup|back\s*up|recovery|captcha)\b|[备備][用份][码碼]|恢[复復][码碼]|图形验证码|圖形驗證碼/i;
  const pinWords = /\b(?:pin(?:\s*(?:code|number))?|personal\s+identification\s+number)\b|支付密[码碼]|交易密[码碼]/i;
  const cardWords = /\b(?:cvv\d?|cvc\d?|csc)\b|card\s*(?:number|security|verification)|credit\s*card|银行卡|信用卡/i;
  const usernameWords = /\b(?:user(?:\s*(?:name|id))?|e?\s*mail(?:address)?|login(?:\s*(?:name|id))?|account(?:\s*(?:id|name|number))?|identifier|openid|uid|wpname|customer\s*(?:number|id))\b|用户名|用戶名|账号|帐号|帳號|邮箱|郵箱|电子邮件|電郵/i;
  const profileWords = /\b(?:(?:first|last|full|given|family|display|real|middle)\s*name|company|organization|street|postal|coupon|captcha|promo|search|message|nickname|subject|password|passphrase)\b|姓[名氏]|昵称|暱稱/i;
  const passwordWords = /\b(?:password|passwd|pwd|passphrase)\b|密[码碼]/i;
  const passwordRole = /^(?:(?:(?:account|user|login|current|old|new|confirm) )?(?:password|passwd|pwd|passphrase)|(?:登[录錄]|[当當]前|[旧舊新]|[确確][认認])?密[码碼])$/i;
  const confirmWords = /\b(?:confirm(?:ation)?|repeat|retype|again)\b|确认|確認|再次/i;
  const otherSecretWords = /\b(?:invit(?:e|ation)|referral|trading|transaction|withdraw(?:al)?|payment|funds?|recovery|api\s*key)\b|邀[请請]|推[荐薦][码碼]|交易|支付|提[现現]|[资資][金产產]/i;
  const fixedText = el => textTypes.has(el.type) && el.matches(':disabled, [readonly]');
  const words = (s) => String(s || '').slice(0, 300).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const norm = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
  const attr = (el, key) => Element.prototype.getAttribute.call(el, key) || '';
  const isAction = (el) => el.matches('button, input[type="submit"], input[type="button"], input[type="image"], [role="button"]');
  const actionText = (el) => words([...labels(el), el.localName === 'input' ? el.value : el.textContent,
    attr(el, 'alt'), attr(el, 'title'), el.id, el.name, attr(el, 'formaction').split(/[?#]/)[0]].join(' '));
  const maskedPasswords = new WeakMap();

  function visible(el, allowNoneditable = false) {
    if (!el.isConnected || (!allowNoneditable && (el.matches(':disabled, [readonly]') || el.tabIndex < 0)) ||
        el.closest('[inert], [hidden], [aria-hidden="true"]')) return false;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0 || r.right + scrollX <= 0 || r.bottom + scrollY <= 0) return false;
    // In scrolled documents the viewport can be far from a legitimate login.
    if (el.checkVisibility && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
    return getComputedStyle(el).visibility === 'visible';
  }

  function labels(el) {
    const values = Array.from(el.labels || [], (label) => label.textContent.trim());
    const tree = el.getRootNode();
    for (const id of attr(el, 'aria-labelledby').trim().split(/\s+/).slice(0, 8)) {
      if (id) values.push(tree.getElementById(id)?.textContent.trim());
    }
    values.push(attr(el, 'aria-label'), attr(el, 'placeholder'));
    return values.filter(Boolean);
  }

  function passwordEvidence(el, ac, names, hint) {
    const owner = el.form || el.parentElement;
    if (el.type === 'password') {
      maskedPasswords.set(el, { owner, hint });
      return 'confirmed';
    }
    if (el.type !== 'text') return null;
    if (ac.length) return ac.length === 1 && ['current-password', 'new-password'].includes(ac[0]) ? 'confirmed' : null;

    // A visibility toggle often changes only the type of the existing input.
    const masked = maskedPasswords.get(el);
    if (masked && masked.owner === owner && masked.hint === hint) return 'confirmed';
    // When first seen in plain text, require matching metadata and check the form's purpose below.
    const matchesRole = [el.name, el.id].some(s => passwordRole.test(words(s))) && names.some(label =>
      passwordRole.test(words(label).replace(/^(?:(?:please )?enter (?:your )?|[请請]?[输輸]入(?:您的?|你的?)?)/i, '')));
    return matchesRole ? 'inferred' : null;
  }

  function fieldInfo(el) {
    const ac = norm(attr(el, 'autocomplete')).split(' ').filter((t) => t && !t.startsWith('section-') && !['on', 'off', 'none', 'webauthn', 'shipping', 'billing', 'home', 'work', 'mobile'].includes(t));
    const names = labels(el);
    const hint = [el.name, el.id, ...names].map(words).join(' ');
    const card = ac.some((token) => token.startsWith('cc-')) || cardWords.test(hint);
    const recovery = recoveryWords.test(hint);
    const otpType = ['text', 'tel', 'number', 'password'].includes(el.type);
    const otp = !card && !recovery && (ac.includes('one-time-code') || otpWords.test(hint)) && otpType;
    const pin = !otp && pinWords.test(hint);
    const password = !card && !otp && !pin && !recovery && passwordEvidence(el, ac, names, hint);
    const unrelated = profileWords.test(hint) || (/\baddress\b/i.test(hint) && !/\be\s*mail\b/i.test(hint));
    const text = textTypes.has(el.type) && !password && !otp && !card && !pin && !recovery && (ac.includes('username') || !unrelated) && !otherWords.test(hint) &&
      ac.every((token) => ['username', 'email', 'tel', 'tel-national'].includes(token));
    let userScore = 0;
    if (text) {
      if (ac.includes('username')) userScore = 100;
      else if (usernameWords.test(hint)) userScore = 70;
      else if (el.type === 'email' || ac.includes('email')) userScore = 55;
      else if (ac.includes('tel') || ac.includes('tel-national')) userScore = 25;
    }
    const otpCandidate = otpType && !card && !pin && !recovery && !userScore && !unrelated &&
      ac.every(token => token === 'one-time-code') && (!password || el.maxLength === 1 || /\bcode\b/i.test(hint));
    return { el, hint, ac, otp, otpCandidate, card, pin, recovery, password, text, userScore };
  }

  // Only infer unnamed digit boxes when they form one contiguous, positively identified challenge.
  function otpTargets(fields, context) {
    const groups = [];
    let digits = [];
    const inChallenge = otpWords.test(context) && !recoveryWords.test(context);
    const finish = () => {
      if ([6, 8].includes(digits.length)) {
        const container = digits[0].el.closest('fieldset,[role="group"]');
        const hint = container && [attr(container, 'aria-label'), ...labels(container),
          container.querySelector(':scope > legend')?.textContent].map(words).join(' ');
        if (!recoveryWords.test(hint) && (inChallenge || digits.some(f => f.otp) || otpWords.test(hint))) groups.push(digits.map(f => f.el));
      }
      digits = [];
    };
    for (const f of fields) {
      if (f.el.maxLength === 1 && (f.otp || f.otpCandidate)) { digits.push(f); continue; }
      finish();
      if ((f.otp || (f.otpCandidate && inChallenge && /\bcode\b/i.test(f.hint))) &&
          (f.el.maxLength < 0 || f.el.maxLength >= 6)) groups.push([f.el]);
    }
    finish();
    return groups.length === 1 ? groups[0] : [];
  }

  function signupPasswordTargets(pws) {
    const accountFields = pws.filter(f => !otherSecretWords.test(f.hint) && (
      f.ac.includes('new-password') || passwordWords.test(f.hint) || (pws.length === 1 && !f.hint.trim())));
    const main = accountFields.filter(f => !confirmWords.test(f.hint));
    if (main.length === 1) {
      const confirmation = accountFields.filter(f => confirmWords.test(f.hint));
      return confirmation.length === 1 ? [main[0].el, confirmation[0].el] : [main[0].el];
    }
    // Some sites mark both inputs new-password without labelling the confirmation separately.
    return main.length === 2 && main.every(f => f.ac.includes('new-password')) ? main.map(f => f.el) : [];
  }

  function customMatches(group, savedFields = []) {
    if (!group || group.kind !== 'login' || !Array.isArray(savedFields)) return [];
    const candidates = group.all.filter((el) => el !== group.user && !group.passwords.includes(el) && !group.fillTargets?.otps.includes(el) &&
      (textTypes.has(el.type) || el.type === 'select-one' || el.type === 'textarea')).map((el) => ({
        el, info: fieldInfo(el), id: norm(el.id), name: norm(el.name), labels: labels(el).map(norm),
      })).filter(({ info }) => !info.otp && !info.pin && !info.card && !info.ac.some((t) => ['username', 'current-password', 'new-password'].includes(t)));
    const pairs = [];
    for (const field of savedFields) {
      if (!field || ![0, 1].includes(field.type) || typeof field.value !== 'string' || !field.value) continue;
      const key = norm(field.name);
      if (!key) continue;
      const ranked = candidates.map((c) => ({ element: c.el, score: (c.id === key ? 50 : 0) + (c.name === key ? 40 : 0) + (c.labels.includes(key) ? 20 : 0) }))
        .filter((c) => c.score).sort((a, b) => b.score - a.score);
      if (ranked.length && ranked[0].score !== ranked[1]?.score) pairs.push({ ...ranked[0], value: field.value });
    }
    // Two vault fields naming the same control are ambiguous; neither value should be exposed.
    return pairs.filter((p) => pairs.filter((other) => other.element === p.element).length === 1)
      .map(({ element, value }) => ({ element, value }));
  }

  globalThis.bwliteFormFields = Object.freeze({
    actionText, attr, confirmWords, customMatches, fieldInfo, fixedText, isAction, otherWords, otherSecretWords,
    otpTargets, passwordWords, signupPasswordTargets, textTypes, visible, words,
  });
})();
