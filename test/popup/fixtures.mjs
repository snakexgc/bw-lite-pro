import { accessFixture } from '../auth-fixtures.mjs';
import * as bw from '../../platform/bitwarden.js';
import { popupAccount, popupKey, popupList } from './harness.mjs';

const challenge=bw.b64u(crypto.getRandomValues(new Uint8Array(32)));

const pkRequest = { id: 'request', kind: 'get', options: { challenge: 'c', rpId: 'example.com', userVerification: 'discouraged' },
  origin: 'https://example.com', rpId: 'example.com', tabId: 9, expires: Date.now() + 60e3 };

const popupSummary = items => JSON.stringify(items.map(bw.toVaultSummary));

const encryptPopupField = value => bw.encrypt(value, bw.unb64(popupKey));

const passkeyAccount = { ...popupAccount('acct', 'Vault'), tokens: { access: accessFixture('acct@example.test', 'acct') } };

const passkeyItem = popupList('acct', { id: 'cipher', passkeys: [{ rpId: 'example.com', credentialId: 'b64.AAEC', userName: 'user', discoverable: 'true' }] });

const cipherCredential = Object.fromEntries(await Promise.all(Object.entries({ ...passkeyItem[0].passkeys[0], keyValue: 'test-signing-material' })
  .map(async ([name, value]) => [name, await encryptPopupField(value)])));

const findButton = (node, text) => {
  if (node?.tagName === 'BUTTON' && node.textContent === text) return node;
  for (const child of node?.children || []) { const found = findButton(child, text); if (found) return found; }
  return null;
};

// Opening the popup syncs a vault last synced six hours ago in the background; a recent one is left alone.
const textOf = (node) => `${node?.textContent || ''} ${(node?.children || []).map(textOf).join(' ')}`;

const findById = (node, id) => node?.id === id ? node : (node?.children || []).reduce((f, c) => f || findById(c, id), null);

export { challenge, cipherCredential, encryptPopupField, findButton, findById, passkeyAccount, passkeyItem, pkRequest, popupSummary, textOf };
