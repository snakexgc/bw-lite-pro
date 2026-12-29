(() => {
  if (globalThis.bwliteRefreshPasskeys) return;
  const t = (key, substitutions) => chrome.i18n.getMessage(key, substitutions);
  const forms = globalThis.bwliteForms;
  const radius = '8px';

  let menu, menuFor, menuInputTimer, menuClock, menuKeys;
  let menuRequest = 0;
  const closeMenu = () => {
    clearTimeout(menuInputTimer);
    clearTimeout(menuClock);
    menuKeys?.abort();
    menuRequest++;
    menu?.remove();
    menu = menuFor = null;
  };
  const el = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
  function showMenu(field, logins, expectedRoot, kind, otp, expectedFallbackPassword, binding) {
    const r = field.getBoundingClientRect(), href = location.href;
    const viewport = window.visualViewport;
    const viewLeft = viewport?.offsetLeft ?? 0, viewTop = viewport?.offsetTop ?? 0;
    const viewWidth = viewport?.width ?? window.innerWidth, viewHeight = viewport?.height ?? window.innerHeight;
    const width = Math.max(0, Math.min(Math.max(r.width, 220), viewWidth - 8));
    const left = Math.max(viewLeft + 4, Math.min(r.left, viewLeft + viewWidth - width - 4));
    const below = viewTop + viewHeight - r.bottom - 6, above = r.top - viewTop - 6;
    const placeAbove = below < 140 && above > below;
    const position = placeAbove ? `bottom: ${window.innerHeight - r.top + 2}px` : `top: ${r.bottom + 2}px`;
    const height = Math.max(0, Math.min(340, placeAbove ? above : below));
    menuFor = field;
    // A standard div cannot be upgraded by a site's custom element registry.
    const host = menu = document.createElement('div');
    host.setAttribute('data-bwlite-menu', otp ? 'otp' : 'login');
    host.lang = t('interfaceLanguage');
    host.style.cssText = `all: initial; position: fixed; z-index: 2147483647; left: ${left}px; ${position};`;
    const hasPasskeys = logins.some(row => row.credential);
    // Reserve the same countdown width in every row, including across digit changes.
    const clockDigits = otp ? Math.max(...logins.map(row => String(row.period).length)) : 0;
    // The page can inspect the host. Give all menus for its conditional request the same presentation.
    const conditional = !otp && globalThis.bwliteHasPendingPasskey?.();
    if (conditional) host.popover = 'manual';
    const root = host.attachShadow({ mode: 'closed' });
    root.append(el('style', `
      ${conditional ? `:host { all: initial !important; position: fixed !important; margin: 0 !important;
        inset: auto !important; left: ${left}px !important; ${position} !important; direction: ltr !important;
        animation: none !important; transition: none !important; }
        :host::backdrop { display: none !important; }` : ''}
      div { display: grid; direction: ltr; box-sizing: border-box; width: ${width}px; max-height: ${height}px;
        overflow: auto; overscroll-behavior: contain; scrollbar-width: thin; color-scheme: dark;
        --bg: #000; --fg: #fff; --muted: #8c8c8c; --line: #333;
        color: var(--fg); font: 12px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas,
          "Liberation Mono", "Microsoft YaHei UI", "PingFang SC", "Noto Sans CJK SC", monospace; }
      @media (prefers-color-scheme: light) {
        div { color-scheme: light; --bg: #fff; --fg: #000; --muted: #6b6b6b; --line: #d0d0d0; }
      }
      button { all: unset; box-sizing: border-box; display: block; min-width: 0; padding: 7px 10px; cursor: pointer;
        background: var(--bg); border: 1px solid var(--line); border-radius: ${radius}; text-align: start; }
      button:hover { border-color: var(--muted); }
      button:focus-visible, button[aria-selected="true"] { outline: 1px solid var(--fg); outline-offset: -2px; }
      b, small { display: block; overflow-wrap: anywhere; }
      .otp { display: flex; align-items: center; justify-content: space-between; gap: 4px; margin-top: 4px; }
      [data-code]::before { content: attr(data-code); font-size: clamp(12px, 9vw, 16px); font-weight: 600; }
      time { display: inline-grid; place-items: center; box-sizing: border-box; height: 28px;
        flex: none; width: max(28px, calc(${clockDigits}ch + 8px)); padding: 0 2px;
        border: 2px solid transparent; border-radius: ${clockDigits > 2 ? radius : '50%'}; font-variant-numeric: tabular-nums;
        background: linear-gradient(var(--bg),var(--bg)) padding-box, conic-gradient(var(--fg) var(--left),var(--line) 0) border-box; }
      small { color: var(--muted); font-size: 11px; line-height: 16px; }
      [role="status"] { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
      @media (forced-colors: active) {
        button[aria-selected="true"] { outline: 2px solid Highlight; outline-offset: -3px; }
      }`));
    const box = root.appendChild(document.createElement('div'));
    const clocks = [], choices = [];
    const navigable = otp || hasPasskeys;
    if (navigable) { box.setAttribute('role', 'listbox'); box.setAttribute('aria-label', t(otp ? 'authenticatorCode' : 'signInWithPasskey')); }
    for (const l of logins) {
      const b = box.appendChild(document.createElement('button'));
      if (navigable) {
        b.setAttribute('role', 'option');
        b.setAttribute('aria-selected', 'false');
      }
      if (otp) {
        b.append(el('b', l.name || l.username || t('noUsername')));
        if (l.username) b.append(el('small', l.username));
        const uri = l.uri && el('small', l.uri);
        if (uri) b.append(uri);
        const line = el('span', ''), digits = el('span', ''), clock = el('time', '');
        line.className = 'otp';
        const code = l.code ? l.code.slice(0, l.code.length / 2) + ' ' + l.code.slice(l.code.length / 2) : '••••••';
        // Keep the code out of page-wide text searches and selections across shadow boundaries.
        digits.setAttribute('data-code', code);
        digits.setAttribute('aria-label', code);
        line.append(digits, clock);
        b.append(line);
        if (uri && height < 140) uri.before(line);
        clocks.push({ clock, expires: l.expires, period: l.period });
      } else {
        const name = el('b', l.username || t('noUsername'));
        name.title = l.name || '';
        b.append(name, el('small', l.credential ? t('signInWithPasskey') : l.uri || l.name));
      }
      const choose = async (x, y) => {
        if (menu !== host) return;
        // the page can focus the field itself, hide this menu and draw a decoy under it: fill only a click on the visible menu
        const cs = getComputedStyle(host);
        if (cs.opacity !== '1' || cs.visibility !== 'visible' || document.elementFromPoint(x, y) !== host) return closeMenu();
        if (l.credential) {
          // The top layer and the closed shadow's important host styles keep the actual choice at its displayed position.
          const visibleChoice = host.parentNode === document.documentElement && host.matches(':popover-open') &&
            !document.hidden && document.hasFocus() && b.contains(root.elementFromPoint(x, y));
          closeMenu();
          if (visibleChoice && href === location.href && field.isConnected) globalThis.bwliteChoosePasskey?.(l);
          return;
        }
        closeMenu();
        if (binding) {
          if (href !== location.href || !await globalThis.bwliteFieldMap.current(binding)) return;
          const marked = { username: !!binding.username, password: !!binding.password };
          const c = await chrome.runtime.sendMessage({ bwliteFillKey: l.k, marked, href, documentToken: globalThis.bwliteFillDocument }).catch(() => null);
          if (c) await globalThis.bwliteFillMarked(binding, c.username, c.password);
          return;
        }
        const group = forms.analyze(field, { focusFallback: true });
        if (href !== location.href || group?.root !== expectedRoot || group.kind !== kind || !globalThis.bwliteSafeAction(group)) return;
        if (expectedFallbackPassword !== (group.focusFallback ? group.pw : null)) return;
        if (otp && !group.fillTargets?.otps.includes(field)) return;
        const c = await chrome.runtime.sendMessage({ bwliteFillKey: l.k, otp, href, documentToken: globalThis.bwliteFillDocument }).catch(() => null);
        if (c && href === location.href && field.isConnected) {
          if (otp) {
            if (c.code && field.getRootNode().activeElement === field) bwliteFill('', '', c.code, field, { root: expectedRoot, kind, otpOnly: true });
          } else bwliteFill(c.username, c.password, c.code, field, { fields: c.fields, root: expectedRoot, kind, expectedFallbackPassword });
        }
      };
      b.addEventListener('click', e => { if (e.isTrusted) void choose(e.clientX, e.clientY); });
      choices.push({ b, choose });
    }
    root.addEventListener('mousedown', (e) => e.preventDefault()); // keep focus in the field so the click lands
    document.documentElement.append(host);
    if (conditional) host.showPopover();
    if (!navigable) return;
    const announcement = root.appendChild(document.createElement('span'));
    announcement.setAttribute('role', 'status');
    let index = -1;
    menuKeys = new AbortController();
    field.addEventListener('keydown', e => {
      if (!e.isTrusted || e.defaultPrevented || e.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || menu !== host) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        index = e.key === 'ArrowDown' ? (index + 1) % choices.length : (index <= 0 ? choices.length - 1 : index - 1);
        choices.forEach(({ b }, i) => b.setAttribute('aria-selected', String(i === index)));
        const choice = choices[index], row = choice.b.getBoundingClientRect(), list = box.getBoundingClientRect();
        if (row.top < list.top || row.height > list.height) box.scrollTop += row.top - list.top;
        else if (row.bottom > list.bottom) box.scrollTop += row.bottom - list.bottom;
        announcement.textContent = [logins[index].name, logins[index].username,
          logins[index].credential ? t('signInWithPasskey') : logins[index].uri].filter(Boolean).join(', ');
      } else if (e.key === 'Enter' && index >= 0) {
        e.preventDefault();
        const { b, choose } = choices[index], row = b.getBoundingClientRect(), list = box.getBoundingClientRect();
        const top = Math.max(row.top, list.top), bottom = Math.min(row.bottom, list.bottom);
        if (bottom > top) void choose(row.left + row.width / 2, (top + bottom) / 2);
      }
    }, { signal: menuKeys.signal });
    if (!otp) return;
    const tick = () => {
      if (menu !== host || !host.isConnected) return;
      if (document.hidden || href !== location.href || !field.isConnected) return closeMenu();
      const now = Math.floor(Date.now() / 1000);
      if (clocks.some(c => c.expires <= now)) {
        closeMenu();
        if (field.getRootNode().activeElement === field) void maybeShow(field);
        return;
      }
      for (const { clock, expires, period } of clocks) {
        const seconds = expires - now;
        clock.textContent = String(seconds);
        clock.style.setProperty('--left', (seconds / period * 100) + '%');
        clock.setAttribute('aria-label', t('totpSecondsLeft', String(seconds)));
      }
      menuClock = setTimeout(tick, 1000 - Date.now() % 1000);
    };
    tick();
  }
  async function maybeShow(f, refresh = false) {
    if (!refresh && f === menuFor) return;
    if (f !== menuFor) closeMenu();
    if (globalThis.origin === 'null' || !(f instanceof HTMLInputElement)) return;
    const request = ++menuRequest, href = location.href;
    const mapping = await globalThis.bwliteFieldMap.resolve();
    if (request !== menuRequest || href !== location.href || !f.isConnected || f.getRootNode().activeElement !== f) return;
    const binding = mapping && (f === mapping.username || f === mapping.password) ? mapping : null;
    const group = forms.analyze(f, { focusFallback: true });
    const targets = group?.fillTargets;
    const isOtp = !binding && targets?.otps.includes(f);
    if (isOtp && document.hidden) return closeMenu();
    const otp = isOtp && (targets.otps.length > 1 ? targets.otps.length : f.maxLength >= 6 && f.maxLength < 8 ? 6 : true);
    const passwords = binding || (targets && globalThis.bwliteSafeAction(group) &&
      (isOtp || (!mapping && (f === targets.user || targets.passwords.includes(f)))));
    const passkeyHint = f.autocomplete?.toLowerCase().trim().split(/\s+/).at(-1) === 'webauthn';
    const loginField = binding || (passwords && (group.kind === 'login' || (group.kind === 'username' && group.autoFillable)));
    const webauthn = !isOtp && (passkeyHint || loginField) && globalThis.bwlitePasskeyChoices;
    if (!passwords && !webauthn) return closeMenu();
    const username = binding ? binding.username?.value || '' : group?.focusFallback ? '' :
      targets?.user?.value || (group?.fixedUsers.length === 1 ? group.fixedUsers[0].value : '');
    const [passkeys, logins] = await Promise.all([webauthn ? webauthn().catch(() => []) : [],
      passwords ? chrome.runtime.sendMessage({ bwliteMenu: true, otp, href, documentToken: globalThis.bwliteFillDocument, username: username.slice(0, 512) }).catch(() => []) : []]);
    if (href !== location.href || !f.isConnected || f.getRootNode().activeElement !== f || request !== menuRequest) return;
    const rows = [...passkeys, ...(logins || [])];
    if (!rows.length) return closeMenu();
    closeMenu();
    showMenu(f, rows, group?.root, group?.kind, otp, group?.focusFallback ? group.pw : null, binding);
  }
  globalThis.bwliteRefreshPasskeys = () => {
    let f = document.activeElement;
    while (f?.shadowRoot?.activeElement) f = f.shadowRoot.activeElement;
    if (f) void maybeShow(f, true);
  };
  // A field with autofocus may already be focused when the content script starts.
  document.addEventListener('focusin', e => maybeShow(e.composedPath()[0]), true);
  document.addEventListener('click', e => {
    const f = e.composedPath()[0];
    if (e.isTrusted && f === f.getRootNode().activeElement) maybeShow(f);
  }, true);
  document.addEventListener('input', e => {
    const f = e.composedPath()[0];
    if (!e.isTrusted || e.isComposing || !(f instanceof HTMLInputElement) || f.type === 'password'
      || f.getRootNode().activeElement !== f || forms.analyze(f, { focusFallback: true })?.fillTargets?.user !== f) return;
    clearTimeout(menuInputTimer);
    menuRequest++;
    menuInputTimer = setTimeout(() => maybeShow(f, true), 80);
  }, true);
  let focused = document.activeElement;
  while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
  if (focused) maybeShow(focused);
  document.addEventListener('focusout', closeMenu, true);
  document.addEventListener('visibilitychange', () => { if (document.hidden) closeMenu(); });
  chrome.runtime.onMessage?.addListener(m => {
    if (!m?.bwliteRecheck) return;
    if (!menu && !globalThis.bwliteHasPendingPasskey?.()) return;
    closeMenu();
    globalThis.bwliteRefreshPasskeys();
  });
  document.addEventListener('keydown', (e) => e.key === 'Escape' && closeMenu(), true);
  addEventListener('scroll', closeMenu, true);
  addEventListener('resize', closeMenu);
  window.visualViewport?.addEventListener('resize', closeMenu);
  window.visualViewport?.addEventListener('scroll', closeMenu);
})();
