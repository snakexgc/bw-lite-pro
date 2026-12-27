import { sdkImportSshKey } from '../platform/sdk.js';

self.onmessage = async ({ data: { pem, passphrase } }) => {
  try {
    const value = await sdkImportSshKey(pem, passphrase);
    self.postMessage({ value });
  } catch (error) { self.postMessage({ error: error.messageId ?? 'vaultSshInvalidKey' }); }
};
