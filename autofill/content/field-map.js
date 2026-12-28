// Native menu clicks arrive later, potentially after focus or the DOM has changed.
// Only the isolated world holds the actual right-click target.
(() => {
  if (globalThis.bwliteFieldMap) return;
  const { visible } = globalThis.bwliteFormFields;
  const usernameTypes = new Set(['text', 'email', 'tel', 'number', 'search', 'url']);
  const blocked = Object.freeze({});
  const eligible = el => el instanceof HTMLInputElement && el.ownerDocument === document &&
    (usernameTypes.has(el.type) || el.type === 'password') && visible(el) &&
    (!el.form || globalThis.bwliteSafeAction?.({ root: el.form }));

  // A named control can move within a form. For anonymous controls require
  // the same structural position. Never use a value, label or placeholder.
  function signature(el) {
    if (!(el instanceof HTMLInputElement) || !(usernameTypes.has(el.type) || el.type === 'password')) return '';
    const attr = Element.prototype.getAttribute;
    const owner = el.form && [attr.call(el.form, 'name'), attr.call(el.form, 'id')];
    const key = [el.type, owner, el.autocomplete];
    if (el.id) key.push('id', el.id);
    else if (el.name) key.push('name', el.name);
    else {
      for (let node = el; node; node = node.parentElement || node.getRootNode().host) {
        if (node.id) { key.push('id', node.id); break; }
        let index = 0;
        for (let sibling = node.previousElementSibling; sibling; sibling = sibling.previousElementSibling) {
          if (sibling.localName === node.localName) index++;
        }
        key.push(node.localName, index);
      }
    }
    const text = JSON.stringify(key);
    return text.length <= 1024 ? text : '';
  }

  function inputs() {
    const fields = [], roots = [document];
    for (const root of roots) {
      for (const el of root.querySelectorAll('*')) {
        if (el.shadowRoot) roots.push(el.shadowRoot);
        if (el instanceof HTMLInputElement && (usernameTypes.has(el.type) || el.type === 'password')) {
          fields.push(el);
          if (fields.length > 256) return [];
        }
      }
    }
    return fields;
  }

  let pending, notice;
  document.addEventListener('contextmenu', event => {
    if (!event.isTrusted) return;
    const el = event.composedPath()[0];
    pending = { target: new WeakRef(el), href: location.href, at: performance.now(), field: signature(el) };
  }, true);
  addEventListener('pagehide', () => { pending = null; });

  function mark(role, href) {
    const choice = pending;
    pending = null;
    if (!choice || choice.href !== href || performance.now() - choice.at > 60000 || document.hidden ||
        globalThis.origin === 'null') return { error: 'fieldMarkInvalid' };
    if (role === 'clear') return { ok: true };
    const el = choice.target.deref();
    if (!eligible(el) || !choice.field || signature(el) !== choice.field) return { error: 'fieldMarkInvalid' };
    if (role === 'password' && el.type !== 'password') return { error: 'fieldMarkPasswordOnly' };
    if (role === 'username' && !usernameTypes.has(el.type)) return { error: 'fieldMarkUsernameOnly' };
    const matches = inputs().filter(input => signature(input) === choice.field);
    if (matches.length !== 1 || matches[0] !== el) return { error: 'fieldMarkAmbiguous' };
    return { field: choice.field };
  }

  function showNotice(key) {
    notice?.remove();
    const host = notice = document.createElement('div');
    host.style.cssText = 'all:initial;position:fixed;z-index:2147483647;bottom:20px;left:50%;transform:translateX(-50%);pointer-events:none';
    const label = host.attachShadow({ mode: 'closed' }).appendChild(document.createElement('div'));
    label.setAttribute('role', 'status');
    label.style.cssText = 'background:#222;color:white;font:14px/1.5 system-ui;padding:10px 16px;border-radius:10px;box-shadow:0 4px 16px #0003;width:max-content;max-width:min(80vw,420px)';
    label.textContent = chrome.i18n.getMessage(key);
    document.documentElement.append(host);
    setTimeout(() => host.remove(), 3500);
  }

  chrome.runtime.onMessage.addListener((m, _sender, reply) => {
    if (m?.href !== location.href) return;
    if (m.bwliteMarkField) reply(mark(m.bwliteMarkField, m.href));
    if (m.bwliteFieldNotice) {
      showNotice(m.bwliteFieldNotice);
      globalThis.bwliteRefreshPasskeys?.();
      reply(true);
    }
  });

  // null allows normal detection. An existing but stale rule must not fall
  // through to another form, even if the page contains a plausible decoy.
  async function resolve() {
    const href = location.href;
    const lookup = bwliteFields => chrome.runtime.sendMessage({ bwliteFields, href, documentToken: globalThis.bwliteFillDocument });
    try {
      const assigned = await lookup(true);
      if (href !== location.href) return blocked;
      if (!assigned) return null;
      const fields = inputs(), keys = fields.map(signature);
      const rule = await lookup(keys);
      if (!rule || href !== location.href) return blocked;
      const binding = { href };
      for (const role of ['username', 'password']) {
        if (!Object.hasOwn(rule, role)) continue;
        const index = rule[role], el = fields[index];
        if (!el || !keys[index] || (role === 'password') !== (el.type === 'password')) return blocked;
        binding[role] = el;
        binding[role + 'Key'] = keys[index];
        binding[role + 'Form'] = el.form;
      }
      if (!valid(binding)) return blocked;
      binding.focused = [binding.username, binding.password].some(el => el && el.getRootNode().activeElement === el);
      return binding;
    } catch { return blocked; }
  }

  function valid(binding) {
    if (!binding || binding.href !== location.href || document.hidden || globalThis.origin === 'null') return false;
    const { username, password } = binding;
    if (!username && !password) return false;
    if (username && password && username.form !== password.form) return false;
    for (const role of ['username', 'password']) {
      const el = binding[role];
      if (el && (!eligible(el) || el.form !== binding[role + 'Form'] || signature(el) !== binding[role + 'Key'])) return false;
    }
    return true;
  }

  async function current(binding) {
    const latest = await resolve();
    return valid(binding) && latest?.username === binding.username && latest?.password === binding.password;
  }

  globalThis.bwliteFieldMap = { resolve, valid, current };
})();
