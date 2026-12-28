import { decodeQr } from './qr.js';
import { parseTotpInput } from './totp-import.js';

// Decode locally in the extension context. The web page never receives the
// decoded contents, and arbitrary QR links are never opened.
export async function readTotpImage(blob, crop = [0, 0, 1, 1]) {
  if (!blob || blob.size > 24 * 1024 * 1024 || !['image/png', 'image/jpeg', 'image/webp'].includes(blob.type)) return null;
  if (!Array.isArray(crop) || crop.length !== 4 || !crop.every(v => Number.isFinite(v) && v >= 0 && v <= 1)) return null;
  const bitmap = await createImageBitmap(blob);
  try {
    const [x, y, w, h] = crop.map((v, i) => v * (i % 2 ? bitmap.height : bitmap.width));
    if (w < 21 || h < 21) return null;
    const scale = Math.min(1, 1536 / Math.max(w, h));
    const width = Math.round(w * scale), height = Math.round(h * scale);
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, x, y, w, h, 0, 0, width, height);
    const text = decodeQr(ctx.getImageData(0, 0, width, height));
    if (!text) return null;
    return parseTotpInput(text, { qr: true });
  } finally { bitmap.close(); }
}
