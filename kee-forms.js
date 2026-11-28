// Shared by the isolated-world fill and submission scripts. Re-scan at the point of use:
// a SPA can replace the form, change its purpose, or move an input to another form owner.
(() => {
  if (globalThis.bwliteForms) return;
  const controls = 'input, select, textarea, button, [role="button"]';
  const boundary = 'fieldset, [role="form"], dialog, [role="dialog"], section, article, header, footer, nav, aside, main, [role="search"]';
  const textTypes = new Set(['text', 'email', 'tel']);
  const loginWords = /log\s*(?:in|on)|sign\s*in|authenticat|登录|登入|登錄/i;
  const registerWords = /sign\s*up|regist(?:er|ration)|create\s*(?:an?\s*)?account|注册|註冊|(?:创建|建立|創建)[帐账帳][号戶户號]/i;
  const changeWords = /(?:change|reset|update|set)\s*(?:your\s*)?password|修改密码|重置密[码碼]/i;
  const otherWords = /newsletter|subscri(?:be|ption)|mailing\s*list|\bsearch\b|checkout|payment|contact\s*us|订阅|訂閱|搜索|搜尋/i;
  const otpWords = /\botp\b|\btotp\b|\b[2m]fa\b|one\s*time|verification\s*code|authenticat(?:ion|or)\s*code|验证码|驗證碼/i;
  const pinWords = /\b(?:pin(?:\s*(?:code|number))?|personal\s+identification\s+number)\b|支付密[码碼]|交易密[码碼]/i;
  const cardWords = /\b(?:cvv\d?|cvc\d?|csc)\b|card\s*(?:number|security|verification)|credit\s*card|银行卡|信用卡/i;
  const usernameWords = /\b(?:user(?:\s*(?:name|id))?|e?\s*mail(?:address)?|login(?:\s*(?:name|id))?|account(?:\s*(?:id|name|number))?|identifier|openid|uid|wpname|customer\s*(?:number|id))\b|用户名|用戶名|账号|帐号|帳號|邮箱|郵箱|电子邮件|電郵/i;
  const profileWords = /\b(?:(?:first|last|full|given|family|display|real|middle)\s*name|company|organization|street|postal|coupon|captcha|promo|search|message|nickname|subject|password|passphrase)\b|姓[名氏]|昵称|暱稱/i;
  const newWords = /\b(?:new|confirm(?:ation)?|repeat|retype|verify|again)\b|新密[码碼]|确认|確認|再次/i;
  const currentWords = /\b(?:current|old|existing)\b|[旧舊原]密[码碼]/i;
  const passwordWords = /\b(?:password|passwd|pwd|passphrase)\b|密[码碼]/i;
  const passwordRole = /^(?:(?:(?:account|user|login|current|old|new|confirm) )?(?:password|passwd|pwd|passphrase)|(?:登[录錄]|[当當]前|[旧舊新]|[确確][认認])?密[码碼])$/i;
  const confirmWords = /\b(?:confirm(?:ation)?|repeat|retype|again)\b|确认|確認|再次/i;
  const otherSecretWords = /\b(?:invit(?:e|ation)|referral|trading|transaction|withdraw(?:al)?|payment|funds?|recovery|api\s*key)\b|邀[请請]|推[荐薦][码碼]|交易|支付|提[现現]|[资資][金产產]/i;
  const stepWords = /\b(?:continue|next)\b|下一步|继续|繼續/i;
  const fixedText = el => textTypes.has(el.type) && el.matches(':disabled, [readonly]');
  const words = (s) => String(s || '').slice(0, 300).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const norm = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
  const attr = (el, key) => Element.prototype.getAttribute.call(el, key) || '';
  const isAction = (el) => el.matches('button, input[type="submit"], input[type="button"], input[type="image"], [role="button"]');
  const actionText = (el) => words([...labels(el), el.localName === 'input' ? el.value : el.textContent,
    attr(el, 'alt'), attr(el, 'title'), el.id, el.name, attr(el, 'formaction').split(/[?#]/)[0]].join(' '));
  const nativeElements = Object.getOwnPropertyDescriptor(HTMLFormElement.prototype, 'elements').get;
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
    const ac = norm(attr(el, 'autocomplete')).split(' ').filter((t) => t && !t.startsWith('section-') && !['on', 'off', 'webauthn', 'shipping', 'billing', 'home', 'work', 'mobile'].includes(t));
    const names = labels(el);
    const hint = [el.name, el.id, ...names].map(words).join(' ');
    const card = ac.some((token) => token.startsWith('cc-')) || cardWords.test(hint);
    const otp = !card && (ac.includes('one-time-code') || otpWords.test(hint)) && ['text', 'tel', 'number', 'password'].includes(el.type);
    const pin = !otp && pinWords.test(hint);
    const password = !card && !otp && !pin && passwordEvidence(el, ac, names, hint);
    const unrelated = profileWords.test(hint) || (/\baddress\b/i.test(hint) && !/\be\s*mail\b/i.test(hint));
    const text = textTypes.has(el.type) && !password && !otp && !card && !pin && (ac.includes('username') || !unrelated) && !otherWords.test(hint) &&
      ac.every((token) => ['username', 'email', 'tel', 'tel-national'].includes(token));
    let userScore = 0;
    if (text) {
      if (ac.includes('username')) userScore = 100;
      else if (usernameWords.test(hint)) userScore = 70;
      else if (el.type === 'email' || ac.includes('email')) userScore = 55;
      else if (ac.includes('tel') || ac.includes('tel-national')) userScore = 25;
    }
    return { el, hint, ac, otp, card, pin, password, text, userScore };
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

  function describe(root, elements, active, loose) {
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
    const otpFields = fields.filter((f) => f.otp);
    const singleOtp = otpFields.length === 1 ? otpFields[0].el : null;
    const otp = singleOtp && (singleOtp.maxLength < 0 || singleOtp.maxLength >= 4) ? singleOtp : null;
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
      .filter(({ hint }) => !/\b(?:with|using|via|instead|forgot|show|hide|resend)\b|第三方|使用.{0,20}登录/i.test(hint));
    const submits = relevantActions.filter(({ el }) => el.type === 'submit' || el.type === 'image');
    const actionHints = (submits.length ? submits : relevantActions).map(({ hint }) => hint).join(' ');
    const context = [identity, surrounding, actionHints].join(' ');
    const intent = (hint) => registerWords.test(hint) ? 'register' : changeWords.test(hint) ? 'change' : loginWords.test(hint) ? 'login' : null;
    const purpose = (submits.length && intent(actionHints)) || intent(identity) || intent(surrounding) || intent(actionHints);
    const loginPath = /(?:^|\/)(?:log[-_]?in|sign[-_]?in|log[-_]?on|authenticate)(?:[/.\-_]|$)/i.test(location.pathname);
    const registerPath = /(?:^|\/)(?:sign[-_]?up|register|registration)(?:[/.\-_]|$)/i.test(location.pathname);
    const authContext = purpose || ((loginPath || registerPath) && (!actions.length || stepWords.test(actionHints)));
    const pws = fields.filter(f => f.password === 'confirmed' || (f.password === 'inferred' && authContext));
    const passwords = pws.map(f => f.el);
    const register = purpose === 'register' || (!purpose && registerPath && (passwords.length > 0 ||
      fields.some(f => f.ac.includes('username') || (f.userScore && stepWords.test(actionHints)))));
    const login = purpose === 'login';
    const change = purpose === 'change';
    if (otherWords.test(identity) || (!purpose && otherWords.test(context)) || attr(root, 'role') === 'search') return null;
    // Explicit hints outweigh physical order. For unlabelled pairs, registration and
    // change forms conventionally place the confirmation after the new password.
    const current = pws.find((f) => f.ac.includes('current-password')) || pws.find((f) => !f.ac.includes('new-password') && currentWords.test(f.hint));
    const markedNew = pws.filter((f) => f !== current && (f.ac.includes('new-password') || newWords.test(f.hint)));
    const ambiguousPasswords = passwords.length > 1 && !current && !markedNew.length;
    const multiSecretLogin = login && pws.length > 1 && !markedNew.length;
    // This is only a hint for capture: the background must match the submitted old
    // value against the vault. Never write into an unmarked old/new pair by position.
    const changePair = change && ambiguousPasswords && pws.length === 2 &&
      /(?:change|update)\s*(?:your\s*)?password|修改密[码碼]/i.test(context) && !/reset|重置/i.test(context);
    let pw = register && !change ? null : current?.el || null;
    let newPasswords = [];
    if (multiSecretLogin) {
      // Only select a positively identified account password among the remaining masked controls.
      const primary = pws.filter(f => passwordWords.test(f.hint));
      if (!pw && primary.length === 1) pw = primary[0].el;
    } else if (pws.length && (pws.length > 1 || markedNew.length || register || change)) {
      if (!pw && pws.length === 3 && !markedNew.includes(pws[0]) && !register) pw = passwords[0];
      if (!pw && change && pws.length === 2 && markedNew.length === 1) pw = pws.find((f) => !markedNew.includes(f)).el;
      newPasswords = passwords.filter((el) => el !== pw);
    } else if (pws.length) pw = passwords[0];

    const beforePassword = pws.length ? fields.slice(0, fields.indexOf(pws[0])) : fields;
    const ranked = fields.filter((f) => f.userScore > 0).sort((a, b) => b.userScore - a.userScore);
    let user = ranked[0]?.el || null;
    if (!user && passwords.length) user = beforePassword.filter((f) => f.text).at(-1)?.el || null;
    if (!user && loose && (login || (loginPath && stepWords.test(actionHints))) && all.length === 1 && fields[0].text) user = all[0];
    if (!user && !pw && !newPasswords.length && !otp) return null;
    const kind = register ? 'register' : change || (pw && newPasswords.length) ? 'change' : newPasswords.length ? 'register' :
      pw || multiSecretLogin ? 'login' : otp ? 'otp' : 'username';
    const explicitUser = fields.some((f) => f.el === user && f.ac.includes('username'));
    // The password step of a split login may only have one field and a Continue button.
    // A document URL on its own cannot identify the purpose of an email-only widget.
    const authPath = loginPath || registerPath;
    const pathWords = words(location.pathname);
    const changePath = changeWords.test(pathWords) || /\bpassword (?:change|reset|update|set)\b/i.test(pathWords);
    let fillTargets = { user, passwords: pw ? [pw] : [], otp };
    if (kind === 'register') {
      // Capture also calls ambiguous new-password groups registrations. Writing a saved
      // password needs a positive signup signal and identifiable account fields.
      fillTargets = null;
      if (register && !changePath && !current) {
        const signupUser = ranked[0]?.el;
        const signupPasswords = signupPasswordTargets(pws);
        if (signupUser || signupPasswords.length) fillTargets = { user: signupUser, passwords: signupPasswords, otp: null };
      }
    }
    // A lone password on a neutral page can finish the preceding login or registration.
    const ambiguousPasswordStep = kind === 'login' && all.length === 1 && !fixedUsers.length && !purpose && !current && !authPath && !changePath;
    // Filling a visible password is an explicit choice in the popup, shortcut or field menu.
    const autoFillable = kind === 'login' ? Boolean(pw?.type === 'password' && (user || current || login || (all.length === 1 && loginPath))) : kind === 'username' && (explicitUser || login);
    const base = { login: 100, change: 65, username: 55, otp: 40, register: 10 }[kind];
    const score = base + (user && pw ? 15 : 0) + (login ? 8 : 0) + (explicitUser ? 6 : 0) + (current ? 5 : 0);
    return { root, all, actions, fixedUsers, user, pw, passwords, newPasswords, otp, kind, fillTargets, changePair, ambiguousPasswords, ambiguousPasswordStep, autoFillable, authPath, score,
      focused: all.includes(active) || actions.includes(active) };
  }

  // Partition controls without form owners. A submit action anchors its own panel;
  // where there is no action, use the smallest common container for the login fields.
  // Never combine orphan controls across semantic containers or with a native form.
  function orphanGroups(tree) {
    const scopes = new Map();
    const nodes = tree.querySelectorAll(controls);
    if (nodes.length > 2000) return [];
    for (const el of nodes) {
      if (el.form || !visible(el, isAction(el) || fixedText(el))) continue;
      const scope = el.closest(boundary) || (tree.body ?? tree.host);
      if (!scope) continue;
      if (!scopes.has(scope)) scopes.set(scope, []);
      scopes.get(scope).push(el);
    }
    const groups = [];
    for (const [scope, elements] of scopes) {
      const parents = new Map();
      const passwordInputs = new Set(elements.filter(el => el.type === 'password' || (el.type === 'text' && fieldInfo(el).password)));
      for (const el of elements) {
        let node = el.parentElement || scope;
        const action = isAction(el);
        while (node) {
          if (!parents.has(node)) parents.set(node, { count: 0, text: false, passwords: 0 });
          const stats = parents.get(node);
          if (!action) {
            stats.count++;
            stats.text ||= textTypes.has(el.type) && !passwordInputs.has(el);
            if (passwordInputs.has(el)) stats.passwords++;
          }
          if (node === scope) break;
          node = node.parentElement || scope;
        }
      }
      const anchors = new Set();
      function nearest(el, accept) {
        let node = el.parentElement || scope;
        while (!accept(parents.get(node), node) && node !== scope) node = node.parentElement || scope;
        return node;
      }
      for (const el of elements.filter(isAction)) {
        const hint = actionText(el);
        if (el.matches('[type="submit"], [type="image"]') || loginWords.test(hint) || registerWords.test(hint) || changeWords.test(hint) ||
            /\b(?:continue|next|submit|verify|subscribe|search)\b|下一步|继续|繼續|提交|登录|登入/i.test(hint))
          anchors.add(nearest(el, (s) => s.count > 0));
      }
      // Give unanchored password panels an independent root. Without a containing
      // username, keep sibling passwords together (e.g. reset + confirmation).
      const anchored = (el) => nearest(el, (_, node) => anchors.has(node));
      const hasAnchor = (el) => anchors.has(anchored(el));
      const fallback = new Set();
      for (const el of passwordInputs) {
        if (hasAnchor(el)) continue;
        const root = nearest(el, (s) => s.passwords && s.text);
        if (parents.get(root).text && ![...anchors].some((a) => root.contains(a))) fallback.add(root);
        else {
          const pair = nearest(el, (s) => s.passwords > 1);
          fallback.add(parents.get(pair).passwords > 1 && ![...anchors].some((a) => pair.contains(a)) ? pair : el.parentElement || scope);
        }
      }
      const byRoot = new Map();
      for (const el of elements) {
        const root = hasAnchor(el) ? anchored(el) : nearest(el, (_, node) => fallback.has(node));
        // Standalone username/OTP fields should stay local when multiple widgets share a page.
        const local = anchors.has(root) || fallback.has(root) ? root : el.parentElement || scope;
        if (!byRoot.has(local)) byRoot.set(local, []);
        byRoot.get(local).push(el);
      }
      for (const [root, items] of byRoot) groups.push({ root, items });
    }
    return groups;
  }

  function analyze(target = null, { loose = false, accept = () => true, allForms = false } = {}) {
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    const focused = !target && active?.matches(controls) && analyze(active, { loose, accept });
    if (focused && !allForms) return focused;
    if (target && (!(target instanceof Element) || !target.isConnected)) return null;
    const owner = target instanceof HTMLFormElement ? target : target && ('form' in target ? target.form : target.closest('form'));
    const inspect = (root, items) => {
      const group = describe(root, items, active, loose);
      return group && accept(group) ? group : null;
    };
    const inspectForm = (form) => {
      const elements = nativeElements.call(form);
      const roleButtons = Element.prototype.querySelectorAll.call(form, '[role="button"]:not(input,button)');
      return inspect(form, roleButtons.length ? [...elements, ...roleButtons] : elements);
    };
    if (owner instanceof HTMLFormElement) return inspectForm(owner);
    const tree = target?.getRootNode() || document;
    const groups = orphanGroups(tree);
    if (target) {
      const group = groups.find((g) => g.items.includes(target) || g.root === target) ||
        groups.find((g) => g.items.some((el) => isAction(el) && el.contains(target)));
      return group ? inspect(group.root, group.items) : null;
    }
    const candidates = [...tree.querySelectorAll('form')].map(inspectForm);
    for (const { root, items } of groups) candidates.push(inspect(root, items));
    const ranked = candidates.filter(Boolean).sort((a, b) => b.score - a.score);
    if (allForms) return focused ? [focused, ...ranked.filter(g => g.root !== focused.root)] : ranked;
    return ranked[0] || null;
  }

  function customMatches(group, savedFields = []) {
    if (!group || group.kind !== 'login' || !Array.isArray(savedFields)) return [];
    const candidates = group.all.filter((el) => el !== group.user && !group.passwords.includes(el) && el !== group.otp &&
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

  globalThis.bwliteForms = { analyze, customMatches };
})();
