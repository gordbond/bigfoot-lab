// Makes a dent in the ground stand out: flatten the lighting, boost local
// contrast, then emboss so hollows look like hollows.

function clampIndex(i: number, n: number): number {
  return i < 0 ? 0 : i >= n ? n - 1 : i;
}

/** A box blur (average over a square of side 2*radius+1), with edges repeated. Fast for any radius. */
export function boxBlur(src: Float32Array, width: number, height: number, radius: number): Float32Array {
  const r = Math.max(0, Math.round(radius));
  if (r === 0) return src.slice();
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  const size = 2 * r + 1;
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    let sum = 0;
    for (let k = -r; k <= r; k += 1) sum += src[row + clampIndex(k, width)] as number;
    tmp[row] = sum / size;
    for (let x = 1; x < width; x += 1) {
      sum += (src[row + clampIndex(x + r, width)] as number) - (src[row + clampIndex(x - r - 1, width)] as number);
      tmp[row + x] = sum / size;
    }
  }
  for (let x = 0; x < width; x += 1) {
    let sum = 0;
    for (let k = -r; k <= r; k += 1) sum += tmp[clampIndex(k, height) * width + x] as number;
    out[x] = sum / size;
    for (let y = 1; y < height; y += 1) {
      sum += (tmp[clampIndex(y + r, height) * width + x] as number) - (tmp[clampIndex(y - r - 1, height) * width + x] as number);
      out[y * width + x] = sum / size;
    }
  }
  return out;
}

/** Roughly Gaussian: three box blurs in a row. */
export function smooth(src: Float32Array, width: number, height: number, radius: number): Float32Array {
  let out = src;
  for (let i = 0; i < 3; i += 1) out = boxBlur(out, width, height, radius);
  return out;
}

/** Removes uneven lighting (a bright side, a shadow across the picture) by subtracting a very blurry copy. */
export function flatten(gray: Float32Array, width: number, height: number): Float32Array {
  const blurry = smooth(gray, width, height, Math.max(2, Math.round(Math.max(width, height) / 14)));
  const out = new Float32Array(gray.length);
  for (let i = 0; i < out.length; i += 1) out[i] = (gray[i] as number) - (blurry[i] as number) + 128;
  return out;
}

/** Each pixel compared with its neighbourhood: (pixel - local average) / local spread, so faint dents show. */
export function localContrast(gray: Float32Array, width: number, height: number): Float32Array {
  const radius = Math.max(2, Math.round(Math.max(width, height) / 30));
  const mean = smooth(gray, width, height, radius);
  const squares = new Float32Array(gray.length);
  for (let i = 0; i < squares.length; i += 1) squares[i] = (gray[i] as number) ** 2;
  const meanSquares = smooth(squares, width, height, radius);
  const out = new Float32Array(gray.length);
  for (let i = 0; i < out.length; i += 1) {
    const m = mean[i] as number;
    const std = Math.sqrt(Math.max(1, (meanSquares[i] as number) - m * m));
    out[i] = Math.min(255, Math.max(0, 128 + (40 * ((gray[i] as number) - m)) / std));
  }
  return out;
}

/** A raking-light look: the difference between the pixel down-right and up-left of each one. */
export function emboss(gray: Float32Array, width: number, height: number): Float32Array {
  const out = new Float32Array(gray.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const a = gray[clampIndex(y + 1, height) * width + clampIndex(x + 1, width)] as number;
      const b = gray[clampIndex(y - 1, height) * width + clampIndex(x - 1, width)] as number;
      out[y * width + x] = Math.min(255, Math.max(0, 128 + (a - b) * 2));
    }
  }
  return out;
}

/** The picture for the screen: flattened, contrast-boosted and embossed, as RGBA with a cool tint. */
export function enhanceToRgba(gray: Float32Array, width: number, height: number): Uint8ClampedArray {
  const lit = localContrast(flatten(gray, width, height), width, height);
  const relief = emboss(smooth(lit, width, height, 1), width, height);
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    const v = 0.55 * (lit[i] as number) + 0.45 * (relief[i] as number);
    rgba[i * 4] = v * 0.8;
    rgba[i * 4 + 1] = v * 0.95;
    rgba[i * 4 + 2] = v;
    rgba[i * 4 + 3] = 255;
  }
  return rgba;
}
