import { loadBitwardenSdk } from '../platform/sdk.js';

export async function generateVaultSshKey() {
  const { generate_ssh_key } = await loadBitwardenSdk();
  const { privateKey, publicKey, fingerprint } = generate_ssh_key('Ed25519');
  return { privateKey, publicKey, keyFingerprint: fingerprint };
}
