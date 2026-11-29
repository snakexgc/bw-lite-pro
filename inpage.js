// Isolated-world login writer, field menu and save bar. fillTab can also inject this into an existing tab.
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
  let menu, menuFor;
  let menuRequest = 0;
  const closeMenu = () => { menuRequest++; menu?.remove(); menu = menuFor = null; };
  const el = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
  function showMenu(field, logins, expectedRoot, kind) {
    const r = field.getBoundingClientRect(), href = location.href;
    menuFor = field;
    menu = document.createElement('bwlite-menu');
    menu.lang = t('interfaceLanguage');
    menu.style.cssText = `all: initial; position: fixed; z-index: 2147483647; left: ${r.left}px; top: ${r.bottom + 2}px;`;
    const root = menu.attachShadow({ mode: 'closed' });
    root.append(el('style', `
      div { min-width: ${Math.max(r.width, 220)}px; max-width: 360px; background: #000; color: #fff; border: 1px solid #555;
        font: 12px/1.4 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
      @media (prefers-color-scheme: light) { div { background: #fff; color: #000; border-color: #bbb; } }
      button { all: unset; display: block; box-sizing: border-box; width: 100%; padding: 6px 9px; cursor: pointer; }
      button:hover { background: #8884; }
      b, small { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      small { opacity: .6; }`));
    const box = root.appendChild(document.createElement('div'));
    for (const l of logins) {
      const b = box.appendChild(document.createElement('button'));
      b.append(el('b', l.username || t('noUsername')), el('small', l.name));
      b.addEventListener('click', async (e) => {
        if (!e.isTrusted) return;
        // the page can focus the field itself, hide this menu and draw a decoy under it: fill only a click on the visible menu
        const cs = getComputedStyle(menu);
        if (cs.opacity !== '1' || cs.visibility !== 'visible' || document.elementFromPoint(e.clientX, e.clientY) !== menu) return closeMenu();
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
    document.documentElement.append(menu);
  }
  async function maybeShow(f) {
    if (f === menuFor) return;
    closeMenu();
    if (globalThis.origin === 'null' || !(f instanceof HTMLInputElement)) return;
    const group = forms.analyze(f);
    const targets = group?.fillTargets;
    if (!targets || !globalThis.bwliteSafeAction(group) || (f !== targets.user && !targets.passwords.includes(f) && f !== targets.otp)) return;
    const request = menuRequest, href = location.href;
    const logins = await chrome.runtime.sendMessage({ bwliteMenu: true }).catch(() => null);
    if (logins?.length && href === location.href && f.isConnected && f.getRootNode().activeElement === f
      && request === menuRequest) showMenu(f, logins, group.root, group.kind);
  }
  // A field with autofocus may already be focused when the content script starts.
  document.addEventListener('focusin', e => maybeShow(e.composedPath()[0]), true);
  document.addEventListener('click', e => {
    const f = e.composedPath()[0];
    if (e.isTrusted && f === f.getRootNode().activeElement) maybeShow(f);
  }, true);
  let focused = document.activeElement;
  while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
  if (focused) maybeShow(focused);
  document.addEventListener('focusout', closeMenu, true);
  document.addEventListener('keydown', (e) => e.key === 'Escape' && closeMenu(), true);
  addEventListener('scroll', closeMenu, true);
  addEventListener('resize', closeMenu);

  // --- the save bar, top frame only
  let bar, barKey, barTimer;
  const removeBar = () => { clearTimeout(barTimer); bar?.remove(); bar = barKey = null; };
  const button = (root, text, onclick) => {
    const b = document.createElement('button');
    b.textContent = text;
    b.addEventListener('click', onclick);
    root.append(b);
    return b;
  };
  const showSave = (key) => {
    if (typeof key !== 'string' || !/^[0-9a-f-]{20,100}$/.test(key) || window !== top || (key === barKey && bar?.isConnected)) return;
    removeBar();
    barKey = key;
    const dismiss = () => {
      removeBar();
      chrome.runtime.sendMessage({ bwliteBarDismiss: key }).catch(() => {});
    };
    barTimer = setTimeout(dismiss, 60e3);
    bar = document.createElement('bwlite-save');
    bar.lang = t('interfaceLanguage');
    bar.style.cssText = 'all: initial; position: fixed; top: 12px; right: 12px; z-index: 2147483647;';
    const root = bar.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = `
      :host { all: initial; }
      div { box-sizing: border-box; width: 382px; padding: 12px; background: #000; color: #fff;
        border: 1px solid #555; font: 13px/1.4 system-ui, sans-serif; }
      p { margin: 0 0 10px; } button { margin-right: 8px; padding: 5px 10px; cursor: pointer; }
      @media (prefers-color-scheme: light) { div { background: #fff; color: #000; border-color: #bbb; } }`;
    root.append(style);
    const box = document.createElement('div');
    const message = document.createElement('p');
    message.textContent = t('saveBar');
    box.append(message);
    const review = button(box, t('reviewSave'), async (e) => {
      if (!e.isTrusted) return;
      review.disabled = true;
      const result = await chrome.runtime.sendMessage({ bwliteSaveOpen: key }).catch(() => null);
      if (result?.opened && barKey === key) removeBar();
      else review.disabled = false;
    });
    button(box, '×', (e) => e.isTrusted && dismiss()).title = t('dismiss');
    root.append(box);
    document.documentElement.append(bar);
  };
  chrome.runtime.onMessage.addListener((m) => {
    if (m?.bwliteBar) showSave(m.bwliteBar);
    if (m?.bwliteBarClosed && m.bwliteBarClosed === barKey) removeBar();
  });
  if (window === top) chrome.runtime.sendMessage({ bwliteBarReady: true }).then(showSave).catch(() => {});
})();
