import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

for (const suite of [
  './transport.mjs', './session.mjs', './cipher-requests.mjs', './matching.mjs', './passkey-protocol.mjs',
  './page-bridge.mjs', './worker-fixture.mjs', './worker-cache.mjs', './worker-autofill.mjs',
  './worker-passkeys.mjs', './worker-capture.mjs', './page-credentials.mjs',
]) await import(suite);

execFileSync(process.execPath, ['--experimental-vm-modules', '--disable-warning=ExperimentalWarning',
  fileURLToPath(new URL('./popup/scenarios.mjs', import.meta.url))], { stdio: 'inherit' });
await import('./test-capture.mjs');
execFileSync(process.execPath, [fileURLToPath(new URL('./test-field-menus.mjs', import.meta.url))], { stdio: 'inherit' });
await import('./test-passkey-policy.mjs');
await import('./test-sync-scheduler.mjs');
execFileSync(process.execPath, [fileURLToPath(new URL('./audit/active-sync.mjs', import.meta.url))], { stdio: 'inherit' });
await import('./audit/session.mjs');
await import('./audit/runtime-sdk.mjs');
await import('./totp.mjs');
await import('./website-icon.mjs');
await import('./totp-import.mjs');
await import('./qr.mjs');
await import('./test-totp-save.mjs');
await import('./test-folder-save.mjs');
await import('./test-cipher-blob.mjs');
await import('./test-pending-saves.mjs');
await import('./test-generator.mjs');
await import('./test-send.mjs');

await (await import('./test-vault-summary.mjs')).vaultSummaryChecks();
await import('./test-typed-items.mjs');
await import('./test-ssh-pkcs8.mjs');
await import('./test-vault-transfer.mjs');
if (process.argv.includes('--integration')) await import('./integration.mjs');
