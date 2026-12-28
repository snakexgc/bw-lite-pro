import jsQR from '../vendor/jsqr.js';

// Accept the RGBA pixels from either a canvas or an OffscreenCanvas. Limit
// the working set before jsQR allocates grayscale and inverted pixel maps.
export function decodeQr(imageData) {
  const { data, width, height } = imageData ?? {};
  if (!Number.isInteger(width) || !Number.isInteger(height) ||
      width < 21 || height < 21 || width > 4096 || height > 4096 || width * height > 4_194_304 ||
      !(data instanceof Uint8ClampedArray) || data.length !== width * height * 4) return null;
  try {
    return jsQR(data, width, height)?.data || null;
  } catch {
    return null;
  }
}
