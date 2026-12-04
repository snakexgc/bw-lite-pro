(() => {
  if (window !== top) return;
  const pending = chrome.runtime.sendMessage({ bwliteVerifyConnector: true }).catch(() => false);
  window.addEventListener('message', async event => {
    if (event.source !== window || event.origin !== location.origin) return;
    if (!await pending) return;
    const data = event.data;
    let result;
    if (location.pathname.endsWith('/webauthn-fallback-connector.html') && data?.command === 'webAuthnResult' &&
        typeof data.data === 'string' && data.data.length <= 65536) {
      result = { command: data.command, data: data.data, remember: data.remember === true };
    } else if (location.pathname.endsWith('/duo-redirect-connector.html') && data?.command === 'duoResult' &&
        typeof data.code === 'string' && typeof data.state === 'string' && data.code.length <= 4096 && data.state.length <= 4096) {
      result = { command: data.command, code: data.code, state: data.state };
    }
    if (result) chrome.runtime.sendMessage({ bwliteLoginResult: result }).catch(() => {});
  });
})();
