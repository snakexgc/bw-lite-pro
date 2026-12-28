// The toolbar can also inject this writer into a previously opened tab.
(() => {
  if (globalThis.bwliteFill) return;
  const forms = globalThis.bwliteForms;
  globalThis.bwliteFillDocument = crypto.getRandomValues(new Uint32Array(4)).join('-');
  const edited = new WeakSet();
  document.addEventListener('input', e => {
    if (e.isTrusted) edited.add(e.composedPath()[0]);
  }, true);
  const eligible = (group, automatic) => group?.fillTargets && (!automatic || group.autoFillable);
  const fillAnchor = ({ passwords, user, otp }) => passwords[0] || user || otp;
  globalThis.bwliteSafeAction = group => {
    const form = group.root; // analyze() groups form-owned controls under their native form, including OTP-only forms.
    if (!(form instanceof HTMLFormElement)) return true;
    try {
      // A control named "action" or "elements" shadows the corresponding property on its form.
      const native = HTMLFormElement.prototype;
      const action = Object.getOwnPropertyDescriptor(native, 'action').get.call(form);
      const controls = Object.getOwnPropertyDescriptor(native, 'elements').get.call(form);
      const safe = url => {
        const destination = new URL(url, document.baseURI);
        return destination.protocol === location.protocol && destination.origin === location.origin;
      };
      if (!safe(action) || !Array.from(controls).every(el => !el.hasAttribute('formaction') || safe(el.formAction))) return false;
      // Image submit buttons are excluded from HTMLFormControlsCollection, even when associated via form=.
      return Array.from(Node.prototype.getRootNode.call(form).querySelectorAll('input[type="image"][formaction]'))
        .every(el => el.form !== form || safe(el.formAction));
    } catch { return false; }
  };

  // Keep a DOM anchor in the isolated world. A second request supersedes it, and another document
  // cannot inherit it, including on browsers which only accept a frameId as an injection target.
  let prepared;
  globalThis.bwliteProbeFill = (user, pass, otp, custom, manualSelection = false, binding) => {
    prepared = null;
    if (globalThis.origin === 'null' || (manualSelection && (window !== top || document.hidden))) return null;
    if (binding) {
      if (!globalThis.bwliteFieldMap.valid(binding) || !(user && binding.username || pass && binding.password)) return null;
      const token = crypto.getRandomValues(new Uint32Array(4)).join('-');
      prepared = { token, binding };
      return { token, href: location.href, score: 0, focused: binding.focused, manualSelection,
        marked: { username: !!binding.username, password: !!binding.password } };
    }
    const compatibility = ({ fillTargets: f }) => Number(!!f.user && user) + Number(f.passwords.length > 0 && pass) + Number(!!f.otp && otp);
    const accept = g => eligible(g, false) && (compatibility(g) > 0 || (custom && g.kind === 'login' && !g.focusFallback && fillAnchor(g.fillTargets)))
      && globalThis.bwliteSafeAction(g);
    const group = forms.analyze(null, { loose: true, accept, focusFallback: true });
    if (!group) return null;
    const token = crypto.getRandomValues(new Uint32Array(4)).join('-');
    // Bind both field roles for the focus-based choice so a changed form cannot redirect the password.
    const anchor = group.focusFallback ? group.user : fillAnchor(group.fillTargets);
    prepared = { token, anchor: new WeakRef(anchor), root: new WeakRef(group.root), kind: group.kind, manualSelection,
      fallbackPassword: group.focusFallback ? new WeakRef(group.pw) : null };
    return { token, href: location.href, score: group.score + compatibility(group), focused: group.focused, manualSelection };
  };
  globalThis.bwliteFillPrepared = (token, username, password, code, fields) => {
    if (!prepared || token !== prepared.token) return false;
    if (prepared.binding) {
      const { binding } = prepared;
      prepared = null;
      return globalThis.bwliteFillMarked(binding, username, password).then(ok => ok && 'marked');
    }
    const { anchor, root, kind, manualSelection, fallbackPassword } = prepared;
    prepared = null;
    const target = anchor.deref(), formRoot = root.deref(), expectedFallbackPassword = fallbackPassword?.deref() ?? null;
    if (!target || !formRoot || (fallbackPassword && !expectedFallbackPassword)) return false;
    return globalThis.bwliteFill(username, password, code, target, { fields, root: formRoot, kind, manualSelection, expectedFallbackPassword }) ? kind : false;
  };

  function assignments(group, username, password, code, fields) {
    const values = new Map();
    const { user, passwords, otps } = group.fillTargets;
    if (user && username) values.set(user, username);
    if (password) for (const el of passwords) values.set(el, password);
    if (code && otps.length === 1 && (otps[0].maxLength < 0 || otps[0].maxLength >= code.length)) values.set(otps[0], code);
    if (code && otps.length > 1 && otps.length === code.length) otps.forEach((field, i) => values.set(field, code[i]));
    if (fields?.length) {
      for (const { element, value } of forms.customMatches(group, fields)) {
        if (!values.has(element)) values.set(element, value);
      }
    }
    return values;
  }
  function writeField(el, value) {
    const proto = el instanceof HTMLInputElement ? HTMLInputElement.prototype
      : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLTextAreaElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    el.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
  }

  // The page may replace a control or change the destination in an input handler.
  // Never resolve a replacement node midway through a write.
  globalThis.bwliteFillMarked = async (binding, username, password) => {
    const map = globalThis.bwliteFieldMap;
    if (!await map.current(binding)) return false;
    let filled = false;
    for (const [el, value] of [[binding.username, username], [binding.password, password]]) {
      if (!el || !value) continue;
      if (!map.valid(binding)) return false;
      writeField(el, value);
      filled = true;
    }
    return filled && map.valid(binding);
  };

  globalThis.bwliteFill = (username, password, code, target, { automatic = false, fields = [], root, kind, manualSelection = false, otpOnly = false, expectedFallbackPassword } = {}) => {
    if (globalThis.origin === 'null' || (target && !target.isConnected)) return false;
    const href = location.href;
    const group = forms.analyze(target, { loose: !automatic, focusFallback: !automatic && !otpOnly });
    if (!eligible(group, automatic) || (root && root !== group.root) || (kind && kind !== group.kind)) return false;
    if (expectedFallbackPassword !== undefined && expectedFallbackPassword !== (group.focusFallback ? group.pw : null)) return false;
    if (otpOnly && (!group.fillTargets.otps.includes(target) || document.hidden)) return false;
    const anchor = target || (group.focusFallback ? group.user : fillAnchor(group.fillTargets));
    const conflicted = g => automatic && (g.fixedUsers.some(el => el.value !== username)
      || (g.user && (edited.has(g.user) || (g.user.value && g.user.value !== username)))
      || (g.pw && (edited.has(g.pw) || (g.pw.value && g.pw.value !== password))));
    if (conflicted(group)) return false;
    if (automatic || group.kind === 'register') { code = null; fields = []; }
    const writes = assignments(group, username, password, code, fields);
    let filled = false;
    for (const [el, value] of writes) {
      if (href !== location.href || !anchor?.isConnected || !el.isConnected) break;
      // An input handler can synchronously reparent or reclassify the next control.
      if (filled) {
        const current = forms.analyze(anchor, { loose: !automatic, focusFallback: !automatic && !otpOnly });
        if (!eligible(current, automatic) || current.root !== group.root || current.kind !== group.kind || conflicted(current)) break;
        if (current.focusFallback !== group.focusFallback || (group.focusFallback && (current.user !== group.user || current.pw !== group.pw))) break;
        if (assignments(current, username, password, code, fields).get(el) !== value) continue;
      }
      if (manualSelection && (window !== top || document.hidden)) break;
      if (!globalThis.bwliteSafeAction(group)) return false;
      if (automatic && (edited.has(el) || el.value)) continue;
      writeField(el, value);
      filled = true;
    }
    if (filled && !globalThis.bwliteSafeAction(group)) return false;
    if (filled && !automatic && !otpOnly && code && href === location.href) navigator.clipboard?.writeText(code).catch(() => {});
    return filled;
  };
})();
