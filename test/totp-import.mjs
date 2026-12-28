import assert from 'node:assert/strict';
import { withSdkClient } from '../platform/sdk.js';
import { displayTotp } from '../platform/totp.js';
import { parseTotpInput } from '../platform/totp-import.js';

const seed = 'JBSWY3DPEHPK3PXP';
const uri = 'otpauth://totp/Example:alice?secret=' + seed;
const qr = { qr: true };
assert.deepEqual(parseTotpInput('  jbsw y3dp-ehpk 3pxp\n'), { totp: seed, name: '', username: '' });
assert.deepEqual(parseTotpInput('STEAM://jbswy3dp-ehpk3pxp'), { totp: 'steam://' + seed, name: 'Steam', username: '' });
for (const key of ['MY======', 'MZXQ====', 'MZXW6===', 'MZXW6YQ=', 'MZXW6YTB', 'MZXW6YTBOI======']) {
  const bare = key.replace(/=+$/, '');
  assert.equal(parseTotpInput(key).totp, bare);
  assert.equal(parseTotpInput(bare).totp, bare);
}
assert.deepEqual(parseTotpInput(uri), { totp: seed, name: 'Example', username: 'alice' });
assert.deepEqual(parseTotpInput('otpauth://totp/Example?secret=' + seed, qr), { totp: seed, name: 'Example', username: '' });
assert.deepEqual(parseTotpInput('otpauth://totp/alice?secret=' + seed + '&issuer=Example+Co', qr),
  { totp: seed, name: 'Example Co', username: 'alice' });
assert.deepEqual(parseTotpInput('OTPAUTH://TOTP/%E7%A4%BA%E4%BE%8B%3A%20a+b%40example.test?secret=' +
  seed.toLowerCase() + '&issuer=示例&algorithm=SHA-1&digits=6&period=30&image=https%3A%2F%2Fexample.test&tracking=private', qr),
  { totp: seed, name: '示例', username: 'a+b@example.test' });
assert.deepEqual(parseTotpInput(uri + '&algorithm=sha-256&period=45&digits=8&icon=secret-tracker', qr),
  { totp: 'otpauth://totp/TOTP?secret=' + seed + '&algorithm=SHA256&digits=8&period=45', name: 'Example', username: 'alice' });

const invalid = value => {
  for (const options of [{}, qr]) assert.throws(() => parseTotpInput(value, options), error =>
    error instanceof Error && error.messageId === 'invalidTotpSecret' && error.message === 'Bad TOTP secret' &&
    !('input' in error) && !('cause' in error));
};
for (const value of [
  null, false, 123, {}, '', ' ', 'A', 'AAA', 'AAAAAA', 'AB', 'AB======', 'MY=', 'MY=======', 'M=Y', 'MY--MY',
  'M0AAAAAA', 'ß', '!', '='.repeat(8), 'A'.repeat(8193), 'steam://', 'steam://bad!', 'steam://' + seed + '?issuer=x',
  'https://example.test/?secret=' + seed, 'otpauth-migration://offline?data=' + seed, uri.replace('totp/', 'hotp/'),
  uri.replace('totp/', 'user@totp/'), uri.replace('totp/', 'totp:80/'), uri.replace('Example', '%00'), uri.replace('alice', '%ff'),
  'otpauth://totp/Example', 'otpauth://totp/Example?issuer=Example', uri.replace(seed, ''), uri.replace(seed, '%ZZ'),
  uri.replace(seed, seed + '+'), uri.replace(seed, '123456'), uri + '#fragment',
]) invalid(value);
for (const param of [
  'secret=' + seed, 'Secr%65t=' + seed, 'issuer=a&issuer=b', 'digits=6&digits=8', 'algorithm=SHA1&ALGORITHM=SHA256',
  'period=1&period=5', 'digits=', 'digits=0', 'digits=11', 'digits=6.0', 'period=0', 'period=86401', 'period=-1',
  'period=1e2', 'period=', 'algorithm=', 'algorithm=md5', 'counter=1', 'type=hotp', 'encoder=steam', 't0=1', 'issuer=%0A',
]) invalid(uri + '&' + param);
for (const value of [seed, 'steam://' + seed]) assert.throws(() => parseTotpInput(value, qr));

// Compare with the SDK's canonical URI to catch silent defaults after normalization.
await withSdkClient('https://fixture.invalid', crypto.randomUUID(), async () => undefined, async client => {
  const vault = client.vault(), reference = vault.totp();
  try {
    for (const suffix of ['', '&digits=1&period=1', '&algorithm=SHA256&digits=7&period=45', '&algorithm=SHA512&digits=10&period=86400']) {
      const imported = parseTotpInput(uri + suffix.replace('SHA', 'sha-'), qr);
      for (const now of [59_999, 86_400_000]) {
        const { code, period } = reference.generate_totp(uri + suffix, now);
        const displayed = await displayTotp(imported.totp, now, true);
        assert.equal(displayed.code, code);
        assert.equal(displayed.period, period);
        assert.equal(displayed.next, reference.generate_totp(uri + suffix, now + period * 1000).code);
      }
    }
  } finally {
    reference.free();
    vault.free();
  }
});
console.log('Manual and QR TOTP setup keys validate and preserve SDK codes');
