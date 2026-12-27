import { h, field } from './dom.js';
import { t } from '../i18n/messages.js';

function importKey(pem, passphrase) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../vault/ssh-import-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      worker.terminate();
      if (data.error) reject(new Error(data.error));
      else resolve(data.value);
    };
    worker.onerror = () => { worker.terminate(); reject(new Error('vaultSshInvalidKey')); };
    worker.postMessage({ pem, passphrase });
  });
}

export function sshImportControls({ rows, live, featureEnabled, save, remember }) {
  const source = h('textarea', { id: 'ssh-import-private', rows: 3, spellcheck: false, autocomplete: 'off' });
  source.style.webkitTextSecurity = 'disc';
  const password = h('input', { id: 'ssh-import-password', type: 'password', autocomplete: 'off' });
  const ask = field(t('vaultSshKeyPassphrase'), password);
  ask.hidden = true;
  const error = h('p', { className: 'err', role: 'status' });
  const execute = h('button', { type: 'button', onclick: parse }, t('vaultSshImport'));
  const cancel = h('button', { type: 'button', onclick: close }, t('cancel'));
  const panel = h('div', { className: 'review-fields', hidden: true }, field(t('sshPrivateKey'), source), ask, error,
    h('div', { className: 'inline' }, execute, cancel));
  const open = h('button', { type: 'button', className: 'link', onclick: async () => {
    open.hidden = true;
    panel.hidden = false;
    save.disabled = true;
    source.focus();
    // Only the explicit import action reads the clipboard. Browsers without
    // clipboard read access can paste into the same private-key input.
    let text;
    try { text = await navigator.clipboard.readText(); } catch {}
    if (!panel.isConnected || panel.hidden || source.value || !await live()) return;
    if (text?.trim().startsWith('-----BEGIN ')) { source.value = text.trim(); await parse(); }
  } }, t('vaultSshImport'));
  let parsing = false;
  function close() {
    panel.hidden = true;
    open.hidden = false;
    ask.hidden = true;
    source.value = password.value = error.textContent = '';
    save.disabled = false;
  }
  async function parse() {
    if (parsing || !source.value.trim()) return;
    const pem = source.value.trim(), passphrase = password.value;
    password.value = '';
    parsing = true;
    execute.disabled = cancel.disabled = true;
    source.readOnly = true;
    error.textContent = '';
    try {
      if (!await live() || !panel.isConnected) return;
      const key = await importKey(pem, passphrase);
      if (!panel.isConnected || !await live()) return;
      const algorithm = key.publicKey.split(' ', 1)[0];
      const flag = ['ecdsa-sha2-nistp256', 'ecdsa-sha2-nistp384', 'ecdsa-sha2-nistp521'].includes(algorithm)
        ? 'ssh-ecdsa' : ['ssh-mldsa44-ed25519', 'ssh-mldsa87-p384'].includes(algorithm)
          ? 'post-quantum-ssh-keys' : undefined;
      if (flag && !await featureEnabled(flag)) throw new Error('vaultSshUnsupportedKey');
      if (!panel.isConnected || !await live()) return;
      for (const row of rows) row.control.value = key[row.name];
      close();
      remember();
    } catch (e) {
      if (!panel.isConnected) return;
      if (e.message === 'vaultSshPassphraseRequired' || e.message === 'vaultSshWrongPassphrase') {
        ask.hidden = false;
        password.focus();
      }
      error.textContent = t(e.message) || t('vaultSshInvalidKey');
    } finally { parsing = false; execute.disabled = cancel.disabled = false; source.readOnly = false; }
  }
  password.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); void parse(); } });
  return h('div', { className: 'review-list' }, open, panel);
}
