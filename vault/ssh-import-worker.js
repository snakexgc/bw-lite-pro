import { decodeOpenSsh } from './ssh-openssh.js';

self.onmessage = async ({ data: { pem, passphrase } }) => {
  try {
    const value = pem.startsWith('-----BEGIN OPENSSH PRIVATE KEY-----') ? await decodeOpenSsh(pem, passphrase)
      : await (await import('./ssh-pkcs8.js')).importPkcs8SshKey(pem, passphrase);
    self.postMessage({ value });
  } catch (error) { self.postMessage({ error: error.messageId ?? 'vaultSshInvalidKey' }); }
};
