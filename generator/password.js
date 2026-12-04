import { integer, invalid } from './options.js';
import { index, pick, randomBelow } from './random.js';

const sum = values => values.reduce((total, value) => total + value, 0n);

// Weight each possible count of this character class by how many valid passwords it
// represents. For k characters there are C(length, k) choices of positions and size^k
// choices of characters, multiplied by the valid completions from the other classes.
function countWeights(length, group, completions) {
  const size = BigInt(group.chars.length);
  let arrangements = 1n;
  const weights = [];
  for (let k = 0; k <= length; k++) {
    weights.push(k < group.min ? 0n : arrangements * completions[length - k]);
    arrangements = arrangements * BigInt(length - k) * size / BigInt(k + 1);
  }
  return weights;
}

// Draw uniformly from the whole alphabet. Keeping only candidates that satisfy the
// minima leaves every valid string equally likely. Limit full-string retries so
// rare combinations still finish promptly using the exact counting sampler below.
function sampleCandidate(length, groups) {
  const alphabet = groups.map(group => group.chars).join('');
  const classAt = groups.flatMap((group, i) => Array(group.chars.length).fill(i));
  const cutoff = 256 - 256 % alphabet.length;
  const bytes = new Uint8Array(length + 16);
  let offset = bytes.length;
  for (let attempt = 0; attempt < 4; attempt++) {
    const counts = Array(groups.length).fill(0);
    let value = '';
    while (value.length < length) {
      if (offset === bytes.length) {
        crypto.getRandomValues(bytes);
        offset = 0;
      }
      const byte = bytes[offset++];
      if (byte >= cutoff) continue;
      const position = byte % alphabet.length;
      counts[classAt[position]]++;
      value += alphabet[position];
    }
    if (groups.every((group, i) => counts[i] >= group.min)) return value;
  }
  return null;
}

export function password(o) {
  const length = integer(o.length, 5, 128);
  const lower = 'abcdefghijklmnopqrstuvwxyz';
  const groups = [];
  if (o.uppercase) groups.push({ chars: o.avoidAmbiguous ? 'ABCDEFGHJKLMNPQRSTUVWXYZ' : lower.toUpperCase(), min: 1 });
  if (o.lowercase) groups.push({ chars: o.avoidAmbiguous ? lower.replace('l', '') : lower, min: 1 });
  if (o.digits) groups.push({ chars: o.avoidAmbiguous ? '23456789' : '0123456789', min: integer(o.minDigits, 0, 9) });
  if (o.special) groups.push({ chars: '!@#$%^&*', min: integer(o.minSpecial, 0, 9) });
  if (!groups.length) invalid('noCharacters');
  if (groups.reduce((n, group) => n + group.min, 0) > length) invalid('passwordTooShort');

  const candidate = sampleCandidate(length, groups);
  if (candidate !== null) return candidate;

  // completions[i][n] counts valid n-character strings using only groups i onward.
  const completions = [];
  completions[groups.length] = [1n, ...Array(length).fill(0n)];
  for (let i = groups.length - 1; i > 0; i--) {
    completions[i] = Array.from({ length: length + 1 },
      (_, n) => sum(countWeights(n, groups[i], completions[i + 1])));
  }
  const result = [];
  for (const [i, group] of groups.entries()) {
    const weights = countWeights(length - result.length, group, completions[i + 1]);
    let ticket = randomBelow(sum(weights));
    let count = 0;
    while (ticket >= weights[count]) {
      ticket -= weights[count];
      count++;
    }
    for (let n = 0; n < count; n++) result.push(pick(group.chars));
  }
  for (let i = result.length - 1; i > 0; i--) {
    const other = index(i + 1);
    [result[i], result[other]] = [result[other], result[i]];
  }
  return result.join('');
}
