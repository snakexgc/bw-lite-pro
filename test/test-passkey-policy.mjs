import assert from 'node:assert/strict';
import { topLevelPasskeyPolicy } from '../passkeys/policy.js';

let observe, close;
const read = topLevelPasskeyPolicy({
  webRequest: { onHeadersReceived: { addListener(fn) { observe = fn; } } },
  tabs: { onRemoved: { addListener(fn) { close = fn; } } },
});
const sender = { tab: { id: 13 }, frameId: 0, url: 'https://account.example.test/login#signin' };
const response = (timeStamp, value, statusCode = 200) => observe({ tabId: 13, timeStamp, statusCode,
  url: sender.url.split('#')[0], responseHeaders: value ? [{ name: 'Permissions-Policy', value }] : [] });
assert.equal(read(sender, 100), null);
response(110);
assert.deepEqual(read(sender, 100), { get: true, create: true });
response(210, 'camera=(), publickey-credentials-get=(), publickey-credentials-create=(self)');
assert.deepEqual(read(sender, 200), { get: false, create: true });
response(310, 'publickey-credentials-get=("https://other.example.test"), publickey-credentials-create=*');
assert.deepEqual(read(sender, 300), { get: false, create: true });
response(410, 'publickey-credentials-get=("https://account.example.test")');
assert.deepEqual(read(sender, 400), { get: true, create: true });
assert.deepEqual(read(sender, 300), { get: false, create: true });
assert.equal(read({ ...sender, frameId: 2 }, 400), null);
assert.equal(read({ ...sender, url: 'https://other.example.test/login' }, 400), null);
response(510, null, 304);
assert.deepEqual(read(sender, 500), { get: false, create: false });
close(13);
assert.equal(read(sender, 400), null);
