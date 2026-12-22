(() => {
  if (globalThis.bwliteFormPurpose) return;
  const { actionText, attr, confirmWords, fieldInfo, fixedText, isAction, otherWords, otherSecretWords, otpTargets,
    passwordWords, signupPasswordTargets, visible, words } = globalThis.bwliteFormFields;
  const boundary = 'fieldset, [role="form"], dialog, [role="dialog"], section, article, header, footer, nav, aside, main, [role="search"]';
  const loginWords = /log\s*(?:in|on)|sign\s*in|authenticat|登录|登入|登錄/i;
  const registerWords = /sign\s*up|regist(?:er|ration)|create\s*(?:an?\s*)?account|注册|註冊|(?:创建|建立|創建)[帐账帳][号戶户號]/i;
  const changeWords = /(?:change|reset|update|set)\s*(?:your\s*)?password|修改密码|重置密[码碼]/i;
  const newWords = /\b(?:new|confirm(?:ation)?|repeat|retype|verify|again)\b|新密[码碼]|确认|確認|再次/i;
  const currentWords = /\b(?:current|old|existing)\b|[旧舊原]密[码碼]/i;
  const stepWords = /\b(?:continue|next)\b|下一步|继续|繼續/i;

  function describe(root, elements, active, loose, focusFallback) {
    if (elements.length > 2000) return null;
    const all = [], actions = [], fixedUsers = [];
    for (const el of elements) {
      if (isAction(el)) { if (visible(el, true)) actions.push(el); continue; }
      if (fixedText(el)) {
        if (el.value.trim() && visible(el, true) && fieldInfo(el).userScore > 0) fixedUsers.push(el);
        continue;
      }
      if ((el.localName === 'textarea' || el.type === 'select-one' || ['text', 'email', 'tel', 'number', 'password'].includes(el.type)) && visible(el)) all.push(el);
    }
    if (!all.length || all.length > 64) return null;
    const fields = all.map(fieldInfo);
    const localHint = (node) => {
      if (!node) return '';
      const heading = Element.prototype.querySelector.call(node, ':scope > :is(h1,h2,h3,legend,[role="heading"])');
      return [attr(node, 'id'), attr(node, 'class'), attr(node, 'name'), attr(node, 'aria-label'), heading?.textContent].map(words).join(' ');
    };
    const identity = [localHint(root), words(attr(root, 'action').split(/[?#]/)[0])].join(' ');
    const parent = root.parentElement;
    const panel = parent?.closest(boundary);
    const surrounding = [parent, panel].filter((el, i, list) => el && list.indexOf(el) === i &&
      !el.matches('body, html, main') && el.querySelectorAll('form').length <= 1).map(localHint).join(' ');
    // Native submits describe what the form does. Buttons which navigate to another
    // account flow (or sign in through a provider) can sit next to the real submit.
    const relevantActions = actions.map(el => ({ el, hint: actionText(el) }))
      .filter(({ hint }) => !/\b(?:already have|have an account|instead|forgot|show|hide|resend)\b|第三方/i.test(hint) &&
        (!/\b(?:with|using|via)\b|使用.{0,20}登录/i.test(hint) || /\b(?:with|using) (?:your )?e ?mail\b|使用(?:电子)?邮[件箱]登录/i.test(hint)));
    const submits = relevantActions.filter(({ el }) => el.type === 'submit' || el.type === 'image');
    const actionHints = (submits.length ? submits : relevantActions).map(({ hint }) => hint).join(' ');
    const context = [identity, surrounding, actionHints].join(' ');
    const otps = otpTargets(fields, [context, words(location.pathname)].join(' '));
    const otp = otps[0] || null;
    const intent = (hint) => registerWords.test(hint) ? 'register' : changeWords.test(hint) ? 'change' : loginWords.test(hint) ? 'login' : null;
    const purpose = (submits.length && intent(actionHints)) || intent(identity) || intent(surrounding) || intent(actionHints);
    const loginPath = /(?:^|\/)(?:log[-_]?in|sign[-_]?in|log[-_]?on|authenticate)(?:[/.\-_]|$)/i.test(location.pathname);
    const registerPath = /(?:^|\/)(?:sign[-_]?up|register|registration)(?:[/.\-_]|$)/i.test(location.pathname);
    const pathWords = words(location.pathname);
    const changePath = changeWords.test(pathWords) || /\bpassword (?:change|reset|update|set)\b/i.test(pathWords);
    const authContext = purpose || ((loginPath || registerPath) && (!actions.length || stepWords.test(actionHints)));
    const pws = fields.filter(f => !otps.includes(f.el) && (f.password === 'confirmed' || (f.password === 'inferred' && authContext)));
    const passwords = pws.map(f => f.el);
    const register = purpose === 'register' || (!purpose && registerPath && (passwords.length > 0 ||
      fields.some(f => f.ac.includes('username') || (f.userScore && stepWords.test(actionHints)))));
    const login = purpose === 'login';
    const change = purpose === 'change' || (!purpose && changePath && passwords.length > 0);
    if (otherWords.test(identity) || (!purpose && otherWords.test(context)) || attr(root, 'role') === 'search') return null;
    // Explicit hints outweigh physical order. For unlabelled pairs, registration and
    // change forms conventionally place the confirmation after the new password.
    const current = pws.find((f) => f.ac.includes('current-password')) || pws.find((f) => !f.ac.includes('new-password') && currentWords.test(f.hint));
    const markedNew = pws.filter((f) => f !== current && (f.ac.includes('new-password') || newWords.test(f.hint)));
    const ambiguousPasswords = passwords.length > 1 && !current && !markedNew.length;
    const multiSecretLogin = login && pws.length > 1 && !markedNew.length;
    // This is only a hint for capture: the background must match the submitted old
    // value against the vault. Never write into an unmarked old/new pair by position.
    const changeContext = context + ' ' + pathWords;
    const oldAndNew = change && /(?:change|update)\s*(?:your\s*)?password|password (?:change|update)|修改密[码碼]/i.test(changeContext) &&
      !/reset|重置/i.test(changeContext);
    const changePair = oldAndNew && ambiguousPasswords && pws.length === 2;
    let pw = register && !change ? null : current?.el || null;
    let newPasswords = [];
    if (multiSecretLogin) {
      // Only select a positively identified account password among the remaining masked controls.
      const primary = pws.filter(f => passwordWords.test(f.hint));
      if (!pw && primary.length === 1) pw = primary[0].el;
    } else if (pws.length && (pws.length > 1 || markedNew.length || register || change)) {
      if (!pw && pws.length === 3 && !markedNew.includes(pws[0]) && !register) pw = passwords[0];
      if (!pw && oldAndNew && pws.length === 2 && markedNew.length === 1 && !confirmWords.test(markedNew[0].hint)) {
        pw = pws.find((f) => !markedNew.includes(f)).el;
      }
      newPasswords = passwords.filter((el) => el !== pw);
    } else if (pws.length) pw = passwords[0];

    const beforePassword = pws.length ? fields.slice(0, fields.indexOf(pws[0])) : fields;
    const ranked = fields.filter((f) => f.userScore > 0).sort((a, b) => b.userScore - a.userScore);
    let user = ranked[0]?.el || null;
    if (!user && passwords.length) user = beforePassword.filter((f) => f.text && !otps.includes(f.el)).at(-1)?.el || null;
    if (!user && loose && (login || (loginPath && stepWords.test(actionHints))) && all.length === 1 && fields[0].text) user = all[0];
    if (!user && !pw && !newPasswords.length && !otp) return null;
    let kind = register ? 'register' : change || (pw && newPasswords.length) ? 'change' : newPasswords.length ? 'register' :
      pw || multiSecretLogin ? 'login' : otp ? 'otp' : 'username';
    // Some login pages mark even the username as new-password to suppress browser autofill.
    // For an explicit fill, let the focused field identify the username when those hints prevent
    // recognizing a complete login pair. Do not infer roles on signup or password-change forms.
    const useFallback = focusFallback && login && !registerPath && !changePath && !registerWords.test(context) && !changeWords.test(context)
      && (kind !== 'login' || !user || !pw) && all.length === 2 && all.includes(active) && !fixedUsers.length && !otp
      && fields.some(f => f.ac.includes('new-password')) && fields.some(f => f.password)
      && fields.every(f => f.el instanceof HTMLInputElement && ['text', 'email', 'tel', 'password'].includes(f.el.type)
        && !f.otp && !f.card && !f.pin && !f.recovery && !otherWords.test(f.hint) && !otherSecretWords.test(f.hint)
        && !newWords.test(f.hint) && (f.text || f.password || f.ac.includes('new-password')));
    if (useFallback) {
      user = active;
      pw = all.find(el => el !== active);
      newPasswords = [];
      kind = 'login';
    }
    const explicitUser = fields.some((f) => f.el === user && f.ac.includes('username'));
    // The password step of a split login may only have one field and a Continue button.
    // A document URL on its own cannot identify the purpose of an email-only widget.
    const authPath = loginPath || registerPath;
    let fillTargets = { user, passwords: pw ? [pw] : [], otp, otps };
    if (kind === 'register') {
      // Capture also calls ambiguous new-password groups registrations. Writing a saved
      // password needs a positive signup signal and identifiable account fields.
      fillTargets = null;
      if (register && !changePath && !current) {
        const signupUser = ranked[0]?.el;
        const signupPasswords = signupPasswordTargets(pws);
        if (signupUser || signupPasswords.length) fillTargets = { user: signupUser, passwords: signupPasswords, otp: null, otps: [] };
      }
    }
    // A lone password on a neutral page can finish the preceding login or registration.
    const ambiguousPasswordStep = kind === 'login' && all.length === 1 && !fixedUsers.length && !purpose && !current && !authPath && !changePath;
    // Filling a visible password is an explicit choice in the popup, shortcut or field menu.
    const emailStep = loginPath && fields.some(f => f.el === user && (f.el.type === 'email' || f.ac.includes('email'))) &&
      relevantActions.some(({ hint }) => /\b(?:continue|sign in|log in) (?:with|using) (?:your )?e ?mail\b/i.test(hint));
    const autoFillable = !useFallback && (kind === 'login' ? Boolean(pw?.type === 'password' && (user || current || login || (all.length === 1 && loginPath))) : kind === 'username' && (explicitUser || login || emailStep));
    const base = { login: 100, change: 65, username: 55, otp: 40, register: 10 }[kind];
    const score = base + (user && pw ? 15 : 0) + (login ? 8 : 0) + (explicitUser ? 6 : 0) + (current ? 5 : 0);
    return { root, all, actions, fixedUsers, user, pw, passwords: useFallback ? [pw] : passwords, newPasswords, otp, kind, fillTargets, changePair, ambiguousPasswords, ambiguousPasswordStep, autoFillable, authPath, score, focusFallback: useFallback,
      focused: all.includes(active) || actions.includes(active) };
  }

  const accountAction = hint => loginWords.test(hint) || registerWords.test(hint) || changeWords.test(hint);
  globalThis.bwliteFormPurpose = Object.freeze({ boundary, accountAction, describe });
})();
