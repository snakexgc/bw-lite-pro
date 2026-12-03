// Registered by the opt-in live audit in the extension's isolated world at document_start.
// Record the destinations of synthetic credential writes without retaining the values.
(() => {
  if (typeof HTMLInputElement === 'undefined') return;
  const writes = [];
  const eligible = el => !el.readOnly && !el.disabled && el.tabIndex >= 0 && !el.closest('[hidden],[inert],[aria-hidden=true]') &&
    el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && el.getBoundingClientRect().width > 0;
  for (const proto of [HTMLInputElement.prototype, HTMLTextAreaElement.prototype, HTMLSelectElement.prototype]) {
    const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
    Object.defineProperty(proto, 'value', { ...descriptor, set(value) {
      descriptor.set.call(this, value);
      const role = typeof value === 'string' && (/^bw-audit-[\da-f-]+@example\.invalid$/.test(value) ? 'username'
        : /^TestOnly![\da-f-]{36}$/.test(value) ? 'password' : null);
      if (role) writes.push({ element: this, role, visible: eligible(this) });
    } });
  }
  globalThis.bwliteAuditWrites = (user, password) => writes.map(({ element, role, visible }) => ({
    role, expected: visible && (!element.isConnected || eligible(element)) &&
      !!(role === 'username' ? user : password) && element.matches(role === 'username' ? user : password),
    type: element.type, id: element.id, name: element.name,
  }));
})();
