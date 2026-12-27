import vm from 'node:vm';
import { readSource } from './environment.mjs';
import assert from 'node:assert/strict';

// The page bridge forwards an allowlist, never the page's arbitrary message object.
const bridgeListeners = {}, bridgePosts = [], bridgeRuntime = [];

const bridgeWindow = {};

const bridgeContext = {
  window: bridgeWindow, location: { origin: 'https://example.com' }, crypto,
  addEventListener: (name, fn) => (bridgeListeners[name] = fn),
  postMessage: (m, origin) => bridgePosts.push({ m, origin }),
  chrome: {
    runtime: {
      sendMessage: async (m) => (bridgeRuntime.push(m), { bwliteRes: m.bwliteReq, fallback: true, secret: 'discard' }),
      onMessage: { addListener: (fn) => (bridgeListeners.runtime = fn) },
    },
  },
};

vm.runInNewContext(await readSource('passkeys/bridge.js'), bridgeContext);

await bridgeListeners.message({ source: bridgeWindow, data: {
  bwliteReq: 'bridge-1', kind: 'get', options: { challenge: 'c', rpId: 'example.com', evil: 'discard' }, evil: 'discard',
  selection: { account: 'forged', cipher: 'forged', credential: 'forged', userPresent: true },
} });

const contextId = bridgeRuntime[0].contextId;

assert.ok(contextId);

assert.equal(JSON.stringify(bridgeRuntime), JSON.stringify([{ bwliteReq: 'bridge-1', kind: 'get', options: { challenge: 'c', rpId: 'example.com' }, contextId }]));

assert.equal(JSON.stringify(bridgePosts[0]), JSON.stringify({ m: { bwliteRes: 'bridge-1', fallback: true }, origin: 'https://example.com' }));

bridgeListeners.runtime({ bwliteRes: 'bridge-1', fallback: true, secret: 'discard' });

assert.equal(bridgePosts.at(-1).m.secret, undefined);

const originalBridgeSend = bridgeContext.chrome.runtime.sendMessage;

bridgeContext.chrome.runtime.sendMessage = async () => null;

await bridgeListeners.message({ source: bridgeWindow, data: { bwliteReq: 'pending-bridge', kind: 'get', options: { challenge: 'c' } } });

bridgeContext.chrome.runtime.sendMessage = originalBridgeSend;

bridgeListeners.runtime({ bwliteRes: 'pending-bridge', contextId, result: {
  id: 'id', rawId: 'raw', type: 'public-key', clientExtensionResults: { credProps: { rk: true }, secret: 'discard' },
  response: { signature: 's', secret: 'discard' },
} });

assert.equal(bridgePosts.at(-1).m.result.response.secret, undefined);

assert.equal(JSON.stringify(bridgePosts.at(-1).m.result.clientExtensionResults), JSON.stringify({ credProps: { rk: true } }));

await bridgeListeners.message({ source: bridgeWindow, data: {
  bwliteReq: 'bridge-2', kind: 'get', options: { challenge: 'c', allowCredentials: [{ id: 'ok' }, { noId: true }] },
} });

assert.deepEqual(bridgeRuntime.at(-1).options.allowCredentials, [{ id: 'ok' }, { noId: true }], 'bridge does not broaden malformed credential lists');

await bridgeListeners.message({ source: bridgeWindow, data: { bwliteReq: 'bridge-3', kind: 'get', options: null } });

assert.equal(JSON.stringify(bridgePosts.at(-1)), JSON.stringify({ m: { bwliteRes: 'bridge-3', fallback: true }, origin: 'https://example.com' }), 'malformed requests fall back immediately');

await bridgeListeners.message({ source: bridgeWindow, data: {
  bwliteReq: 'bridge-4', kind: 'create', options: { challenge: 'c', authenticatorSelection: { authenticatorAttachment: 'cross-platform' }, evil: 'discard' },
} });

assert.deepEqual(bridgeRuntime.at(-1).options.authenticatorSelection, { authenticatorAttachment: 'cross-platform' }, 'unsupported requirements reach the authoritative validator');

bridgeContext.chrome.runtime.sendMessage = async m => {
  bridgeRuntime.push(m);
  if (m.bwlitePasskeysEnabled) return true;
  return m.bwliteDiscover ? [{ account: 'a', cipher: 'c', credential: 'p' }] : null;
};
await bridgeListeners.message({ source: bridgeWindow, data: { bwliteReq: 'conditional', kind: 'get', conditional: true,
  options: { challenge: 'c' }, ceremonyId: 'page-controlled' } });
const [choice] = await bridgeContext.bwlitePasskeyChoices();
const discovery = bridgeRuntime.at(-1);
assert.ok(discovery.ceremonyId && discovery.ceremonyId !== 'page-controlled');
assert.equal(discovery.contextId, contextId);
bridgeContext.bwliteChoosePasskey(choice);
assert.equal(bridgeRuntime.at(-1).ceremonyId, discovery.ceremonyId);
assert.equal(bridgeRuntime.at(-1).bwliteReq, discovery.bwliteReq);
bridgeContext.chrome.runtime.sendMessage = () => { throw new Error('Extension context invalidated.'); };

// extension reloaded under the page
await bridgeListeners.message({ source: bridgeWindow, data: { bwliteReq: 'bridge-5', kind: 'get', options: { challenge: 'c' } } });

assert.equal(JSON.stringify(bridgePosts.at(-1).m), JSON.stringify({ bwliteRes: 'bridge-5', fallback: true }), 'a dead extension context hands the request to the browser');

console.log('bridge boundary checks ok');
