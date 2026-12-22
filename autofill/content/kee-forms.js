(() => {
  if (globalThis.bwliteForms) return;
  const { actionText, customMatches, fieldInfo, fixedText, isAction, textTypes, visible } = globalThis.bwliteFormFields;
  const { accountAction, boundary, describe } = globalThis.bwliteFormPurpose;
  const controls = 'input, select, textarea, button, [role="button"]';
  const nativeElements = Object.getOwnPropertyDescriptor(HTMLFormElement.prototype, 'elements').get;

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
          if (!parents.has(node)) parents.set(node, { count: 0, digits: 0, text: false, passwords: 0 });
          const stats = parents.get(node);
          if (!action) {
            stats.count++;
            if (el.maxLength === 1) stats.digits++;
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
        if (el.matches('[type="submit"], [type="image"]') || accountAction(hint) ||
            /\b(?:continue|next|submit|verify|subscribe|search)\b|下一步|继续|繼續|提交|登录|登入/i.test(hint))
          anchors.add(nearest(el, (s) => s.count > 0));
      }
      // Give unanchored password panels an independent root. Without a containing
      // username, keep sibling passwords together (e.g. reset + confirmation).
      const anchored = (el) => nearest(el, (_, node) => anchors.has(node));
      const hasAnchor = (el) => anchors.has(anchored(el));
      const fallback = new Set();
      for (const el of elements) {
        if (el.maxLength === 1 && !hasAnchor(el)) {
          const group = nearest(el, stats => stats.count >= 6);
          const stats = parents.get(group);
          if (stats.digits === stats.count && [6, 8].includes(stats.count)) fallback.add(group);
        }
      }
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

  function analyze(target = null, { loose = false, accept = () => true, allForms = false, focusFallback = false } = {}) {
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    const focused = !target && active?.matches(controls) && analyze(active, { loose, accept, focusFallback });
    if (focused && !allForms) return focused;
    if (target && (!(target instanceof Element) || !target.isConnected)) return null;
    const owner = target instanceof HTMLFormElement ? target : target && ('form' in target ? target.form : target.closest('form'));
    const inspect = (root, items) => {
      const group = describe(root, items, active, loose, focusFallback && (!target || target === active));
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

  globalThis.bwliteForms = { analyze, customMatches };
})();
