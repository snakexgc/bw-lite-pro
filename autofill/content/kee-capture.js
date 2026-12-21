// Observe the form the user submitted, including JS login controls that never fire submit.
// Only the isolated-world background script receives these values and offers them for review.
(() => {
  if (globalThis.bwliteCaptureInstalled) return;
  globalThis.bwliteCaptureInstalled = true;
  const forms = globalThis.bwliteForms;
  const buttonSelector = 'button, input[type=submit i], input[type=image i], input[type=button i], [role=button]';
  const signInAction = /\b(?:sign\s*(?:in|up)|log\s*in|register|create\s*(?:an?\s*)?account)\b|登[录陸陆入錄]|[注註]冊|注册|(?:创建|建立|創建)[帐账帳][号戶户號]/i;
  const stepAction = /\b(?:continue|next)\b|下一步|继[续續]|繼續/i;
  const saveAction = /\b(?:enter|submit|save|update|(?:change|reset)\s*password)\b|提交|保存|儲存|(?:修改|重置)密[码碼]/i;
  const otherAction = /\b(?:cancel|abort|undo|back|forget|forgot|dismiss|clear|delete|remove|show|hide|reveal|toggle|generate|copy|search|passkey|otp|captcha|sso|help|resend|sign\s*out|log\s*out)\b|\b(?:continue|sign\s*(?:in|up)|log\s*in)\s+(?:with|using|via|as)\b|取消|返回|忘[记記]|[显顯]示|[隐隱]藏|[验驗][证證][码碼]|第三方|[扫掃][码碼]|其他方式|使用.{0,20}登[录陸陆入錄]/i;
  const shadowRoots = new WeakSet(), recent = new WeakMap();

  function actionLabel(button) {
    if (!button) return '';
    const root = button.getRootNode();
    const labels = (button.getAttribute('aria-labelledby') || '').trim().split(/\s+/).slice(0, 8).filter(Boolean);
    return [button.getAttribute('aria-label'), ...labels.map(id => root.getElementById(id)?.textContent),
      button.textContent, button.value, button.title, button.getAttribute('alt'), button.name, button.id]
      .filter(value => typeof value === 'string').map(value => value.slice(0, 300)).join(' ')
      .replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]/g, ' ');
  }
  function allowsAction(form, button, label) {
    if (button?.disabled || button?.getAttribute('aria-disabled') === 'true' || button?.type === 'reset'
      || otherAction.test(label) || (/\breset\b|重置/i.test(label) && !form.newPasswords.length)) return false;
    const method = button?.getAttribute('formmethod') || Element.prototype.getAttribute.call(form.root, 'method');
    return method?.toLowerCase() !== 'dialog';
  }
  function credentials(form, label) {
    const username = form.user?.value.trim() || (form.fixedUsers?.length === 1 ? form.fixedUsers[0].value.trim() : '');
    if (!form.passwords.length && (form.kind === 'username' || form.kind === 'register')) {
      return username && (form.autoFillable || form.kind === 'register' || signInAction.test(label) || (form.authPath && stepAction.test(label)))
        ? (form.kind === 'register' ? { username, password: '', registration: true } : { username, password: '' }) : null;
    }
    if (form.kind === 'login') {
      if (!form.pw?.value) return null;
      const result = { username, password: form.pw.value };
      if (form.ambiguousPasswordStep && !signInAction.test(label)) result.ambiguousPasswordStep = true;
      return result;
    }
    if (form.kind !== 'change' && form.kind !== 'register') return null;

    let fresh = form.newPasswords, current = form.pw;
    if (form.changePair) {
      const [first, second] = form.passwords;
      if (first.value && second.value && first.value !== second.value) {
        return { username, previousPassword: first.value, password: second.value };
      }
    }
    // Without field-role hints, Kee recognizes a change by the repeated new password.
    // Explicit old/new labels take precedence even when a mistyped confirmation equals the old one.
    if (form.ambiguousPasswords && form.passwords.length > 3) return null;
    if (form.ambiguousPasswords && form.passwords.length === 3) {
      const pair = form.passwords.find(p => p.value && form.passwords.filter(q => q.value === p.value).length === 2);
      if (!pair) return null;
      fresh = form.passwords.filter(p => p.value === pair.value);
      current = form.passwords.find(p => p.value !== pair.value);
    }
    const password = fresh[0]?.value;
    if (!password || fresh.some(p => p.value !== password) || (form.kind === 'change' && current && !current.value)) return null;
    const result = { username, password };
    if (form.kind === 'register') result.registration = true;
    if (form.kind === 'change') {
      if (current?.value) result.previousPassword = current.value;
      else result.passwordReset = true;
    }
    return result;
  }

  function send(root, payload, title = document.title, href = location.href) {
    // A custom click handler may also request a native submit. Keep the comparison
    // briefly so a second event for the gesture cannot open a second review.
    const last = recent.get(root);
    if (last && last.username === payload.username && last.password === payload.password && last.registration === payload.registration
      && last.previousPassword === payload.previousPassword && last.passwordReset === payload.passwordReset
      && last.ambiguousPasswordStep === payload.ambiguousPasswordStep) return;
    recent.set(root, payload);
    setTimeout(() => { if (recent.get(root) === payload) recent.delete(root); }, 500);
    if (payload.password && title) payload.title = title.slice(0, 512);
    chrome.runtime.sendMessage({ bwliteSubmit: payload, href }).catch(() => {});
  }
  function onSubmit(event) {
    if (!event.isTrusted || navigator.userActivation?.isActive === false) return;
    const form = forms.analyze(event.target);
    const label = actionLabel(event.submitter);
    if (!form || !allowsAction(form, event.submitter, label)) return;
    const payload = credentials(form, label);
    if (payload) send(form.root, payload);
  }
  // Submit events stay inside shadow DOM. A composed user gesture reaches the
  // document before the browser dispatches the inner form's submit event.
  function observeRoot(target) {
    const root = target.getRootNode();
    if (root.host && !shadowRoots.has(root)) {
      root.addEventListener('submit', onSubmit, true);
      shadowRoots.add(root);
    }
  }
  function customSubmit(event, target, form, button, label = '') {
    if (!(form.root.noValidate === true || button?.formNoValidate === true)
      && (Element.prototype.matches.call(form.root, ':invalid') || form.all.some(p => p.willValidate && !p.validity.valid))) return;
    const payload = credentials(form, label);
    if (!payload) return;
    if (button && (!button.form || !['submit', 'image'].includes(button.type))) {
      send(form.root, payload);
      return;
    }
    // A native submit will handle ordinary clicks and Enter. For JS flows that
    // intercept the event, take the values before the page clears the fields.
    const title = document.title;
    const path = location.pathname;
    const href = location.href;
    setTimeout(() => {
      if (payload.password && path !== location.pathname) payload.loginPath = path;
      if (event.defaultPrevented || !target.isConnected) send(form.root, payload, title, href);
    }, 0);
  }
  document.addEventListener('submit', onSubmit, true);
  document.addEventListener('click', event => {
    if (!event.isTrusted || event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    const button = event.composedPath().find(node => node.matches?.(buttonSelector));
    if (!button) return;
    observeRoot(button);
    const label = actionLabel(button);
    const form = forms.analyze(button);
    if (!form || !allowsAction(form, button, label)) return;
    if (!signInAction.test(label) && !stepAction.test(label) && !saveAction.test(label)) {
      // Native submits already have an event. For an unfamiliar JS action, require
      // a single local button and a recognized sign-in with both identity and password.
      if ((button.form && ['submit', 'image'].includes(button.type)) || form.kind !== 'login' || !form.pw ||
        !(form.user || form.fixedUsers?.length) || form.actions?.length !== 1 || form.actions[0] !== button ||
        button.matches('[href], [aria-pressed], [aria-expanded], [aria-haspopup], [popovertarget], [commandfor]')) return;
    }
    customSubmit(event, button, form, button, label);
  }, true);
  document.addEventListener('keydown', event => {
    if (!event.isTrusted || event.key !== 'Enter' || event.repeat || event.isComposing
      || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
    const target = event.composedPath()[0];
    if (target?.localName !== 'input') return;
    observeRoot(target);
    const form = forms.analyze(target);
    if (!form || (form.user !== target && !form.passwords.includes(target))) return;
    if (allowsAction(form, null, '')) customSubmit(event, target, form);
  }, true);
})();
