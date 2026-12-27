import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { binaries } from './sdk.mjs';
import { sdkVersion, withSdkClient, loadBitwardenSdk } from '../../platform/sdk.js';
import { protocolVersion } from '../../platform/environment.js';

const base = new URL('../../vendor/bitwarden-sdk/', import.meta.url);
const read = name => readFileSync(new URL(name, base));
const meta = JSON.parse(read('sdk-package.json'));
assert.equal(meta.name, '@bitwarden/sdk-internal');
assert.equal(meta.version, sdkVersion);
const revision = read('VERSION').toString().trim();
assert.equal(revision, 'e5d44db24d3a9f49ada86a60b374036a38903b76');
const { js, simd, mvp } = binaries[meta.name];
for (const [name, digest] of Object.entries({
  'bitwarden_wasm_internal_bg.js': js,
  'bitwarden_wasm_internal_bg.wasm': simd,
  'bitwarden_wasm_internal_bg.mvp.wasm': mvp,
  'index.js': 'B97116717386BB3311641E56B9442380C373E3D072F6EFEE4B83A3656646C72F',
  'LICENSE': 'E8817B4F2D754463EB84D8746EEEBE9F69F4B10BEB12B2CB332FAE32EC3DCD5F',
  'sdk-package.json': 'E177E7474D9003BE53F111663471E79D5C5D26CB199A2E4928F290ABF256E5E6',
})) assert.equal(createHash('sha256').update(read(name)).digest('hex').toUpperCase(), digest, name);
assert.equal(loadBitwardenSdk(), loadBitwardenSdk());
const version = await withSdkClient('https://fixture.invalid', crypto.randomUUID(), async () => undefined, c => c.version());
assert.ok(version.includes(revision.slice(0, 7)));
assert.ok(readFileSync(new URL('../../package-files.txt', import.meta.url), 'utf8').split(/\r?\n/).includes('vendor/bitwarden-sdk'));
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url) && process.argv[2]) {
  const clients = resolve(process.argv[2]);
  const lock = JSON.parse(readFileSync(resolve(clients, 'package-lock.json'))).packages;
  assert.equal(JSON.parse(readFileSync(resolve(clients, 'apps/browser/package.json'))).version, protocolVersion);
  for (const name of Object.keys(binaries)) {
    const entry = lock['node_modules/' + name];
    assert.equal(entry.version, sdkVersion);
    if (name === meta.name) assert.ok(read('SOURCE').toString().includes(entry.integrity));
    if (process.argv[3]) {
      const archive = resolve(process.argv[3], name === meta.name ? 'sdk.tgz' : 'commercial/sdk.tgz');
      assert.equal('sha512-' + createHash('sha512').update(readFileSync(archive)).digest('base64'), entry.integrity);
    }
  }
  console.log('Browser version, both SDK locks and supplied archives match');
}
console.log('Packaged SDK integrity and runtime revision passed', sdkVersion);
