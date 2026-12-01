// Isolated-world login writer and field menu. fillTab can also inject this into an existing tab.
(() => {
  if (globalThis.bwliteFill) return;
  const t = key => chrome.i18n.getMessage(key);
  const forms = globalThis.bwliteForms;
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
  globalThis.bwliteProbeFill = (user, pass, otp, custom, manualSelection = false) => {
    prepared = null;
    if (globalThis.origin === 'null' || (manualSelection && (window !== top || document.hidden))) return null;
    const compatibility = ({ fillTargets: f }) => Number(!!f.user && user) + Number(f.passwords.length > 0 && pass) + Number(!!f.otp && otp);
    const accept = g => eligible(g, false) && (compatibility(g) > 0 || (custom && g.kind === 'login' && fillAnchor(g.fillTargets)))
      && globalThis.bwliteSafeAction(g);
    const group = forms.analyze(null, { loose: true, accept });
    if (!group) return null;
    const token = crypto.getRandomValues(new Uint32Array(4)).join('-');
    prepared = { token, anchor: new WeakRef(fillAnchor(group.fillTargets)), root: new WeakRef(group.root), kind: group.kind, manualSelection };
    return { token, href: location.href, score: group.score + compatibility(group), focused: group.focused, manualSelection };
  };
  globalThis.bwliteFillPrepared = (token, username, password, code, fields) => {
    if (!prepared || token !== prepared.token) return false;
    const { anchor, root, kind, manualSelection } = prepared;
    prepared = null;
    const target = anchor.deref(), formRoot = root.deref();
    if (!target || !formRoot) return false;
    return globalThis.bwliteFill(username, password, code, target, { fields, root: formRoot, kind, manualSelection }) ? kind : false;
  };

  function assignments(group, username, password, code, fields) {
    const values = new Map();
    const { user, passwords, otp } = group.fillTargets;
    if (user && username) values.set(user, username);
    if (password) for (const el of passwords) values.set(el, password);
    if (otp && code) values.set(otp, code);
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

  globalThis.bwliteFill = (username, password, code, target, { automatic = false, fields = [], root, kind, manualSelection = false } = {}) => {
    if (globalThis.origin === 'null' || (target && !target.isConnected)) return false;
    const href = location.href;
    const group = forms.analyze(target, { loose: !automatic });
    if (!eligible(group, automatic) || (root && root !== group.root) || (kind && kind !== group.kind)) return false;
    const anchor = target || fillAnchor(group.fillTargets);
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
        const current = forms.analyze(anchor, { loose: !automatic });
        if (!eligible(current, automatic) || current.root !== group.root || current.kind !== group.kind || conflicted(current)) break;
        if (assignments(current, username, password, code, fields).get(el) !== value) continue;
      }
      if (manualSelection && (window !== top || document.hidden)) break;
      if (!globalThis.bwliteSafeAction(group)) return false;
      if (automatic && (edited.has(el) || el.value)) continue;
      writeField(el, value);
      filled = true;
    }
    if (filled && !globalThis.bwliteSafeAction(group)) return false;
    if (filled && !automatic && code && href === location.href) navigator.clipboard?.writeText(code).catch(() => {});
    return filled;
  };

  // --- menu under a login field: logins for this frame's site, from background.js. A closed shadow root keeps the
  // usernames out of the page's reach; only a real click fills.
  let menu, menuFor, menuInputTimer;
  let menuRequest = 0;
  const closeMenu = () => {
    clearTimeout(menuInputTimer);
    menuRequest++;
    menu?.remove();
    menu = menuFor = null;
  };
  const el = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
  function showMenu(field, logins, expectedRoot, kind) {
    const r = field.getBoundingClientRect(), href = location.href;
    const width = Math.min(Math.max(r.width, 220), window.innerWidth - 8);
    const left = Math.max(4, Math.min(r.left, window.innerWidth - width - 4));
    const below = window.innerHeight - r.bottom - 6, above = r.top - 6;
    const placeAbove = below < 140 && above > below;
    const position = placeAbove ? `bottom: ${window.innerHeight - r.top + 2}px` : `top: ${r.bottom + 2}px`;
    const height = Math.max(0, Math.min(340, placeAbove ? above : below));
    menuFor = field;
    const host = menu = document.createElement('bwlite-menu');
    host.lang = t('interfaceLanguage');
    host.style.cssText = `all: initial; position: fixed; z-index: 2147483647; left: ${left}px; ${position};`;
    const root = host.attachShadow({ mode: 'closed' });
    root.append(el('style', `
      div { display: grid; box-sizing: border-box; width: ${width}px; max-height: ${height}px;
        overflow: auto; overscroll-behavior: contain; scrollbar-width: thin; color-scheme: dark;
        --bg: #000; --fg: #fff; --muted: #8c8c8c; --line: #333;
        color: var(--fg); font: 12px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
      @media (prefers-color-scheme: light) {
        div { color-scheme: light; --bg: #fff; --fg: #000; --muted: #6b6b6b; --line: #d0d0d0; }
      }
      button { all: unset; box-sizing: border-box; display: block; padding: 7px 10px; cursor: pointer;
        background: var(--bg); border: 1px solid var(--line); border-radius: 8px; text-align: start; }
      button:hover { border-color: var(--muted); }
      button:focus-visible { outline: 1px solid var(--fg); outline-offset: -2px; }
      b, small { display: block; overflow-wrap: anywhere; }
      small { color: var(--muted); font-size: 11px; }`));
    const box = root.appendChild(document.createElement('div'));
    for (const l of logins) {
      const b = box.appendChild(document.createElement('button'));
      const name = el('b', l.username || t('noUsername'));
      name.title = l.name || '';
      b.append(name, el('small', l.uri || l.name));
      b.addEventListener('click', async (e) => {
        if (!e.isTrusted || menu !== host) return;
        // the page can focus the field itself, hide this menu and draw a decoy under it: fill only a click on the visible menu
        const cs = getComputedStyle(host);
        if (cs.opacity !== '1' || cs.visibility !== 'visible' || document.elementFromPoint(e.clientX, e.clientY) !== host) return closeMenu();
        closeMenu();
        const group = forms.analyze(field);
        if (href !== location.href || group?.root !== expectedRoot || group.kind !== kind || !globalThis.bwliteSafeAction(group)) return;
        const c = await chrome.runtime.sendMessage({ bwliteFillKey: l.k }).catch(() => null);
        if (c && href === location.href && field.isConnected) {
          bwliteFill(c.username, c.password, c.code, field, { fields: c.fields, root: expectedRoot, kind });
        }
      });
    }
    root.addEventListener('mousedown', (e) => e.preventDefault()); // keep focus in the field so the click lands
    document.documentElement.append(host);
  }
  async function maybeShow(f, refresh = false) {
    if (!refresh && f === menuFor) return;
    if (f !== menuFor) closeMenu();
    if (globalThis.origin === 'null' || !(f instanceof HTMLInputElement)) return;
    const group = forms.analyze(f);
    const targets = group?.fillTargets;
    if (!targets || !globalThis.bwliteSafeAction(group) || (f !== targets.user && !targets.passwords.includes(f) && f !== targets.otp)) return closeMenu();
    const username = targets.user?.value || (group.fixedUsers.length === 1 ? group.fixedUsers[0].value : '');
    const request = ++menuRequest, href = location.href;
    const logins = await chrome.runtime.sendMessage({ bwliteMenu: true, username: username.slice(0, 512) }).catch(() => null);
    if (href !== location.href || !f.isConnected || f.getRootNode().activeElement !== f || request !== menuRequest) return;
    if (!logins?.length) return closeMenu();
    menu?.remove();
    showMenu(f, logins, group.root, group.kind);
  }
  // A field with autofocus may already be focused when the content script starts.
  document.addEventListener('focusin', e => maybeShow(e.composedPath()[0]), true);
  document.addEventListener('click', e => {
    const f = e.composedPath()[0];
    if (e.isTrusted && f === f.getRootNode().activeElement) maybeShow(f);
  }, true);
  document.addEventListener('input', e => {
    const f = e.composedPath()[0];
    if (!e.isTrusted || e.isComposing || !(f instanceof HTMLInputElement) || f.type === 'password'
      || f.getRootNode().activeElement !== f || forms.analyze(f)?.fillTargets?.user !== f) return;
    clearTimeout(menuInputTimer);
    menuRequest++;
    menuInputTimer = setTimeout(() => maybeShow(f, true), 80);
  }, true);
  let focused = document.activeElement;
  while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
  if (focused) maybeShow(focused);
  document.addEventListener('focusout', closeMenu, true);
  document.addEventListener('keydown', (e) => e.key === 'Escape' && closeMenu(), true);
  addEventListener('scroll', closeMenu, true);
  addEventListener('resize', closeMenu);
})();
