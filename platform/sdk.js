// The MV3 service worker requires static imports. Only instantiate the selected
// WebAssembly module when needed. Its generated bindings are shared per realm,
// but the token provider and client state are scoped to a single operation.
import * as sdk from '../vendor/bitwarden-sdk/index.js';
import { browserDevice, protocolVersion, urls } from './environment.js';

export const sdkVersion = '0.2.0-main.1389';
const simdProbe = Uint8Array.of(
  0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0,
  10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11,
);

let ready;
async function initialize() {
  let suffix = '.mvp.wasm';
  try {
    new WebAssembly.Instance(new WebAssembly.Module(simdProbe));
    suffix = '.wasm';
  } catch { /* Engines without SIMD use the SDK's MVP build. */ }
  const asset = new URL('../vendor/bitwarden-sdk/bitwarden_wasm_internal_bg' + suffix, import.meta.url);
  let bytes;
  if (asset.protocol === 'file:' && globalThis.process?.getBuiltinModule) {
    bytes = await globalThis.process.getBuiltinModule('fs/promises').readFile(asset);
  } else {
    const response = await fetch(asset);
    if (!response.ok) throw new Error('Cannot load the packaged Bitwarden SDK');
    bytes = await response.arrayBuffer();
  }
  const module = await WebAssembly.compile(bytes);
  const instance = await WebAssembly.instantiate(module, { './bitwarden_wasm_internal_bg.js': sdk });
  sdk.init(instance.exports);
  return sdk;
}

export function loadBitwardenSdk() {
  return ready ??= initialize().catch(error => { ready = undefined; throw error; });
}

export async function withSdkClient(server, deviceIdentifier, getAccessToken, action) {
  const { api, identity } = urls(server);
  const browser = browserDevice();
  const settings = {
    apiUrl: api, identityUrl: identity, deviceIdentifier,
    deviceType: browser.type === '27' ? 'SDK' : browser.name + 'Extension',
    bitwardenClientVersion: protocolVersion, userAgent: globalThis.navigator?.userAgent,
  };
  await loadBitwardenSdk();
  const managed = new sdk.ManagedSettingsClient();
  let client;
  try {
    client = new sdk.PasswordManagerClient({ get_access_token: getAccessToken }, settings, managed);
    return await action(client);
  } finally {
    client?.free();
    managed.free();
  }
}

export async function sdkPasswordPrelogin(server, deviceId, email) {
  return withSdkClient(server, deviceId, async () => undefined, async client => {
    const auth = client.auth(), login = auth.login();
    try { return await login.get_password_prelogin(email); }
    finally { login.free(); auth.free(); }
  });
}

export async function sdkImportSshKey(pem, passphrase) {
  const { import_ssh_key } = await loadBitwardenSdk();
  try {
    const key = passphrase == null ? import_ssh_key(pem) : import_ssh_key(pem, passphrase);
    return { privateKey: key.privateKey, publicKey: key.publicKey, keyFingerprint: key.fingerprint };
  } catch (e) {
    const messageId = ({
      UnsupportedKeyType: 'vaultSshUnsupportedKey',
      PasswordRequired: 'vaultSshPassphraseRequired',
      WrongPassword: 'vaultSshWrongPassphrase',
    })[e?.variant] ?? 'vaultSshInvalidKey';
    throw Object.assign(new Error(messageId), { messageId });
  }
}
