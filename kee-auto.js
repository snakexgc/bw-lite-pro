// Automatic matching runs in the extension's isolated world. Each request belongs to one rendered form.
(() => {
  if (globalThis.bwliteAutoInstalled || window !== top || location.protocol !== 'https:' || globalThis.origin === 'null') return;
  globalThis.bwliteAutoInstalled = true;
  let timer, generation = 0, last;
  const controls = 'form,input,select,textarea,button,[role="form"],[role="dialog"]';
  const passwordOnly = group => !!group.pw && !group.user && !group.fixedUsers.length;
  async function scan() {
    timer = null;
    if (document.visibilityState !== 'visible') return;
    const group = bwliteForms.analyze(null, { accept: g => g.autoFillable && bwliteSafeAction(g) });
    const anchor = group?.pw || group?.user;
    if (!anchor) { last = null; return; }
    const href = location.href;
    const hasUser = !!group.user?.value, hasPassword = !!group.pw?.value;
    const fixedUsers = group.fixedUsers.map(el => el.value);
    if (last?.href === href && last.user === group.user && last.pw === group.pw && last.root === group.root
      && last.kind === group.kind && last.hasUser === hasUser && last.hasPassword === hasPassword
      && last.fixedUsers.length === fixedUsers.length && fixedUsers.every((v, i) => last.fixedUsers[i] === v)) return;
    const request = { href, user: group.user, pw: group.pw, root: group.root, kind: group.kind, hasUser, hasPassword, fixedUsers };
    last = request;
    const version = generation;
    const passwordStep = passwordOnly(group);
    const login = await chrome.runtime.sendMessage({ bwliteAuto: { href, documentToken: globalThis.bwliteFillDocument, kind: group.kind, passwordOnly: passwordStep } }).catch(() => null);
    if (!login || last !== request || version !== generation || href !== location.href || !anchor.isConnected
      || document.visibilityState !== 'visible') return;
    const current = bwliteForms.analyze(anchor);
    if (!current?.autoFillable || current.root !== group.root || current.user !== group.user || current.pw !== group.pw
      || passwordOnly(current) !== passwordStep || !bwliteSafeAction(current)) return;
    bwliteFill(login.username, login.password, null, anchor, { root: group.root, automatic: true });
    request.hasUser = !!group.user?.value;
    request.hasPassword = !!group.pw?.value;
  }
  function schedule(reset = false) {
    if (reset) { last = null; generation++; }
    if (timer == null) timer = setTimeout(scan, 80);
  }
  const observer = new MutationObserver(records => {
    if (records.some(r => r.type === 'attributes' ? (r.target.matches(controls) || !!r.target.querySelector(controls))
      : [...r.addedNodes, ...r.removedNodes].some(n => n.nodeType === 1 && (n.matches(controls) || n.querySelector(controls))))) schedule();
  });
  observer.observe(document, { subtree: true, childList: true, attributes: true,
    attributeFilter: ['type', 'name', 'id', 'value', 'autocomplete', 'action', 'formaction', 'form', 'open', 'hidden', 'disabled', 'readonly', 'class', 'style', 'aria-hidden'] });
  document.addEventListener('change', e => {
    if (e.composedPath()[0]?.matches?.('input[readonly], input:disabled')) schedule();
  }, true);
  chrome.runtime.onMessage.addListener(m => { if (m?.bwliteRecheck) schedule(true); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) schedule(true); });
  addEventListener('pageshow', () => schedule(true));
  addEventListener('popstate', () => schedule(true));
  schedule();
})();
