import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { generate, generatorDefaults } from '../generator/generate.js';
import { words } from '../vendor/eff-wordlist.js';

assert.equal(words.length, 7776);
assert.equal(new Set(words).size, 7776);
assert.deepEqual([words[0], words.at(-1)], ['abacus', 'zoom']);
// Reconstruct EFF's published tab-separated file, including dice rolls and final LF.
const originalList = words.map((word, i) => {
  const dice = Array.from(i.toString(6).padStart(5, '0'), digit => Number(digit) + 1).join('');
  return `${dice}\t${word}\n`;
}).join('');
assert.equal(createHash('sha256').update(originalList).digest('hex'),
  'addd35536511597a02fa0a9ff1e5284677b8883b83e986e43f15a3db996b903e');
assert.equal(generatorDefaults.password.length, 15);
for (let i = 0; i < 32; i++) {
  const password = generate('password');
  assert.equal(password.length, 15);
  for (const required of [/[A-Z]/, /[a-z]/, /[2-9]/, /[!@#$%^&*]/]) assert.match(password, required);
  assert.doesNotMatch(password, /[IOl01]/);
}
const onlyDigits = { uppercase: false, lowercase: false, special: false };
assert.match(generate('password', { ...onlyDigits, length: 128 }), /^[2-9]{128}$/);
const exact = generate('password', { length: 20, minDigits: 9, minSpecial: 9 });
assert.equal(exact.match(/[2-9]/g).length, 9);
assert.equal(exact.match(/[!@#$%^&*]/g).length, 9);
assert.throws(() => generate('password', { ...onlyDigits, digits: false }), { code: 'noCharacters' });
assert.throws(() => generate('password', { length: 5, minDigits: 5 }), { code: 'passwordTooShort' });
for (const length of [NaN, Infinity, 4, 129, 7.2]) {
  assert.throws(() => generate('password', { length }), { code: 'invalidOptions' });
}

const dictionary = new Set(words);
const phrase = generate('passphrase', { words: 20, separator: ' ', includeNumber: true, capitalize: true });
const parts = phrase.split(' ');
assert.equal(parts.length, 20);
assert.equal(parts.filter(word => /\d$/.test(word)).length, 1);
for (const part of parts) {
  assert.match(part, /^[A-Z]/);
  assert.ok(dictionary.has(part.toLowerCase().replace(/\d$/, '')));
}
assert.equal(generate('passphrase', { separator: '/' }).split('/').length, 6);
assert.doesNotMatch(generate('passphrase', { separator: '' }), /\s/);
assert.throws(() => generate('passphrase', { separator: '--' }), { code: 'invalidOptions' });
assert.throws(() => generate('passphrase', { words: 2 }), { code: 'invalidOptions' });
assert.ok(dictionary.has(generate('username')));
assert.match(generate('username', { capitalize: true, includeNumber: true }), /^[A-Z][a-z-]*\d{4}$/);
const plus = { type: 'plus', email: 'Person@example.com' };
assert.match(generate('username', plus), /^Person\+[a-z0-9]{8}@example\.com$/);
const website = { aliasType: 'website', website: 'https://accounts.example.org/sign-in?q=1#anchor' };
assert.equal(generate('username', { ...plus, ...website }), 'Person+accounts.example.org@example.com');
assert.equal(generate('username', { ...website, type: 'catchall', domain: '@mail.example' }), 'accounts.example.org@mail.example');
assert.match(generate('username', { type: 'catchall', domain: 'example.test' }), /^[a-z0-9]{8}@example\.test$/);
assert.throws(() => generate('username', { ...plus, email: 'x@@example.com' }), { code: 'invalidEmail' });
assert.throws(() => generate('username', { type: 'catchall', domain: 'example.test/path' }), { code: 'invalidDomain' });
assert.throws(() => generate('username', { ...plus, aliasType: 'website', website: '' }), { code: 'invalidWebsite' });
assert.throws(() => generate('invalid'), { code: 'invalidOptions' });

// 7776 is not a power of two. The out-of-range draw must be discarded, not reduced modulo 7776.
const originalRandom = Object.getOwnPropertyDescriptor(crypto, 'getRandomValues');
let draws = 0;
let fillRandom = bytes => bytes.fill(++draws === 1 ? 255 : 0);
Object.defineProperty(crypto, 'getRandomValues', {
  configurable: true, value: bytes => fillRandom(bytes),
});
try {
  assert.equal(generate('username'), 'abacus');
  assert.equal(draws, 2);

  // For ten digits only bytes 0..249 form whole, equally sized sets of residues.
  fillRandom = bytes => {
    bytes.fill(0);
    bytes.set([255, 250, 246, 249, 0, 1, 2]);
    return bytes;
  };
  assert.equal(generate('password', { ...onlyDigits, length: 5, avoidAmbiguous: false }), '69012');

  // The first candidate is all digits. The second satisfies both minima.
  const mixed = { uppercase: false, lowercase: false, length: 5, minDigits: 2, minSpecial: 2 };
  fillRandom = bytes => {
    bytes.fill(0);
    bytes.set([0, 0, 0, 0, 0, 0, 8, 1, 9, 2]);
    return bytes;
  };
  assert.equal(generate('password', mixed), '2!3@4');

  // Every direct candidate fails. The exact sampler must still produce a valid result.
  draws = 0;
  fillRandom = bytes => {
    assert.ok(++draws < 100, 'unbounded retries for a valid configuration');
    return bytes.fill(0);
  };
  const fallback = generate('password', mixed);
  assert.ok(fallback.match(/[2-9]/g).length >= 2);
  assert.ok(fallback.match(/[!@#$%^&*]/g).length >= 2);
} finally {
  if (originalRandom) Object.defineProperty(crypto, 'getRandomValues', originalRandom);
  else delete crypto.getRandomValues;
}

const policies = [
  { type: 2, enabled: true, data: { minLength: 31, useUpper: true, minNumbers: 3 } },
  { type: 2, enabled: true, data: { useLower: true, useSpecial: true, minSpecial: 2 } },
  { type: 2, enabled: false, data: { minLength: 90 } },
  { type: 0, enabled: true, data: { minLength: 80 } },
];
const managed = generate('password', { ...onlyDigits, length: 7, minDigits: 0, minSpecial: 0 }, policies);
assert.equal(managed.length, 31, 'apply the owning account’s active generator policies');
assert.match(managed, /[A-Z]/);
assert.match(managed, /[a-z]/);
assert.ok(managed.match(/[2-9]/g).length >= 3);
assert.ok(managed.match(/[!@#$%^&*]/g).length >= 2);
const densePolicy = [{ type: 2, enabled: true, data: { minNumbers: 9, minSpecial: 9 } }];
const dense = generate('password', { length: 5 }, densePolicy);
assert.equal(dense.length, 20, 'policy minima leave room for the user’s enabled upper- and lowercase classes');
assert.match(dense, /[A-Z]/);
assert.match(dense, /[a-z]/);
assert.equal(dense.match(/[2-9]/g).length, 9);
assert.equal(dense.match(/[!@#$%^&*]/g).length, 9);
const wordsOnly = [{ type: 2, enabled: true, data: {
  overridePasswordType: 'passphrase', minNumberWords: 8, includeNumber: true, capitalize: true,
} }];
assert.throws(() => generate('password', {}, wordsOnly), { code: 'generatorPolicy' });
const enforcedPhrase = generate('passphrase', { words: 3, separator: ' ' }, wordsOnly);
assert.equal(enforcedPhrase.split(' ').length, 8);
assert.ok(enforcedPhrase.split(' ').every(part => /^[A-Z]/.test(part)));
assert.match(enforcedPhrase, /\d/);
assert.ok(dictionary.has(generate('username', {}, wordsOnly)));
console.log('Offline generator checks passed');
