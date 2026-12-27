import assert from 'node:assert/strict';
import { withSdkClient } from '../platform/sdk.js';
import { displayTotp } from '../platform/totp.js';

const seed = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const uri = 'otpauth://totp/Test?secret=' + seed;
const secrets = [seed, 'steam://' + seed];
for (const algorithm of ['SHA1', 'SHA256', 'SHA512']) {
  for (let digits = 1; digits <= 10; digits++) secrets.push(uri + '&period=7&digits=' + digits + '&algorithm=' + algorithm);
}

await withSdkClient('https://fixture.invalid', crypto.randomUUID(), async () => undefined, async client => {
  const vault = client.vault(), reference = vault.totp();
  try {
    for (const secret of secrets) {
      for (const now of [59_999, 60_000, 62_999, 63_000, 1111111109000]) {
        const { code, period } = reference.generate_totp(secret, now);
        const expires = (Math.floor(now / 1000 / period) + 1) * period;
        const next = reference.generate_totp(secret, expires * 1000).code;
        assert.deepEqual(await displayTotp(secret, now, true), { code, next, expires, period });
      }
    }
  } finally {
    reference.free();
    vault.free();
  }
});
assert.equal((await displayTotp(uri.replace('totp/', 'TOTP/'), 59_000, false)).code, '287082');
for (const invalid of ['!', 'steam://', uri.replace('totp/', 'hotp/'), uri + '&digits=0', uri + '&digits=11', uri + '&period=0']) {
  await assert.rejects(displayTotp(invalid, 59_000, true));
}
console.log('Current and next codes match the bundled SDK for numeric TOTP and Steam Guard');
