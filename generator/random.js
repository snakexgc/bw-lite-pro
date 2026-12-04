// Rejection sampling gives every integer below limit the same probability, even when
// counting possible 128-character passwords requires an integer larger than 2^53.
export function randomBelow(limit) {
  if (limit === 1n) return 0n;
  const bits = (limit - 1n).toString(2).length;
  const bytes = new Uint8Array(Math.ceil(bits / 8));
  const mask = 255 >>> (bytes.length * 8 - bits);
  let value;
  do {
    crypto.getRandomValues(bytes);
    bytes[0] &= mask;
    value = 0n;
    for (const byte of bytes) value = (value << 8n) | BigInt(byte);
  } while (value >= limit);
  return value;
}

export const index = length => Number(randomBelow(BigInt(length)));
export const pick = values => values[index(values.length)];
