import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { decodeQr } from '../platform/qr.js';

// This synthetic PNG has 8-bit grayscale rows, filter 0 and a single IDAT.
// Read only that layout so the offline suite needs no image library.
const png = readFileSync(new URL('./fixtures/totp-qr.png', import.meta.url));
const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
assert.equal(png.readUInt16BE(24), 0x0800);
assert.equal(png.toString('ascii', 37, 41), 'IDAT');
const rows = inflateSync(png.subarray(41, 41 + png.readUInt32BE(33)));
assert.equal(rows.length, (width + 1) * height);
const data = new Uint8ClampedArray(width * height * 4).fill(255);
for (let y = 0; y < height; y++) {
  const offset = y * (width + 1);
  assert.equal(rows[offset], 0);
  for (let x = 0; x < width; x++) {
    const index = (y * width + x) * 4;
    data.fill(rows[offset + 1 + x], index, index + 3);
  }
}

const uri = 'otpauth://totp/Example:alice?secret=JBSWY3DPEHPK3PXP&issuer=Example';
assert.equal(decodeQr({ width, height, data }), uri);
const negative = data.map((v, i) => i % 4 === 3 ? v : 255 - v);
assert.equal(decodeQr({ width, height, data: negative }), uri);
assert.equal(decodeQr({ width, height, data: data.fill(255) }), null);
assert.equal(decodeQr({ width, height, data: data.subarray(4) }), null);
assert.equal(decodeQr({ width: 8192, height: 8192, data }), null);
assert.equal(decodeQr(null), null);
console.log('Offline QR decoding passed for normal, inverted, blank and invalid images');
