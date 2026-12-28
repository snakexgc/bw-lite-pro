import assert from 'node:assert/strict';
import { websiteIconUrl } from '../platform/website-icon.js';

const server = 'https://vault.example.org:8443/team/';
const login = { name: 'different.org', uris: ['https://Login.Example.COM:9443/path?secret=foo#bar'] };
for (const [vault, icons] of [
  ['https://vault.bitwarden.com', 'https://icons.bitwarden.net'],
  ['https://vault.bitwarden.eu/', 'https://icons.bitwarden.eu'],
  ['https://vault.bitwarden-gov.com', 'https://icons.bitwarden-gov.com'],
  [server, 'https://vault.example.org:8443/team/icons'],
  ['http://localhost:8080', 'http://localhost:8080/icons'],
]) assert.equal(websiteIconUrl(vault, login), icons + '/login.example.com/icon.png');

const url = (uris, name = 'Example account', m) => websiteIconUrl(server, { name, uris, m });
assert.equal(url(['androidapp://com.example', 'regex.example.com', 'bücher.de:9443/login'], undefined, [null, 4, null]),
  server + 'icons/xn--bcher-kva.de/icon.png');
assert.equal(url([], ' auth.openai.com '), server + 'icons/auth.openai.com/icon.png');
assert.equal(url(['http://github.com./signin']), server + 'icons/github.com/icon.png');
for (const value of ['localhost', 'name.local', 'vault.example.internal', '127.0.0.1', '[::1]', 'a.onion', 'a.i2p',
  'a.home.arpa', 'Work account', 'account@example.com', 'example..com', 'private_label.com', 'user.name.invalid']) {
  assert.equal(url([], value), undefined);
  assert.equal(url([value], 'other.com'), undefined);
}
for (const value of ['https://account:pass@site.com', 'iosapp://com.example.app', 'ftp://example.com',
  'https://hidden.onion/path', 'https://hidden.i2p:8443/path', 'https://192.168.1.1', '../file.com']) {
  assert.equal(url([value], 'other.com'), undefined);
}
for (const value of ['example.com/path', 'example.com:443', 'example.com?secret', 'https://example.com', 'Personal (github.com)']) {
  assert.equal(url([], value), undefined);
}
for (const vault of [undefined, 'http://insecure.com', 'https://bad@vault.example.com', 'https://vault.example.com/?secret']) {
  assert.equal(websiteIconUrl(vault, login), undefined);
}
