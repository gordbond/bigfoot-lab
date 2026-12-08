// Made-up ground and footprints for testing the Track Scanner without photos.
// They are NOT a substitute for real photos: they prove the plumbing and the
// ordering, not that real prints score well.
import { smooth } from '../src/core/image_enhance.ts';
import type { Point, Surface, TrackInput } from '../src/core/track_analysis.ts';
import { COIN_MM } from '../src/core/track_analysis.ts';

export const W = 480;
export const H = 360;

function noise(w: number, h: number, seed: number): Float32Array {
  let s = seed >>> 0;
  const out = new Float32Array(w * h);
  for (let i = 0; i < out.length; i += 1) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const a = s / 4294967296;
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const b = s / 4294967296;
    out[i] = Math.sqrt(-2 * Math.log(a + 1e-12)) * Math.cos(2 * Math.PI * b);
  }
  return out;
}

const PROFILE: Record<Surface, { base: number; low: number; fine: number; fineBlur: number; depth: number; shade: number; pressed: number }> = {
  dirt: { base: 115, low: 16, fine: 14, fineBlur: 1, depth: 34, shade: 1.5, pressed: 0 },
  grass: { base: 95, low: 12, fine: 30, fineBlur: 0, depth: 26, shade: 1.2, pressed: 0.75 },
  snow: { base: 225, low: 5, fine: 3, fineBlur: 1, depth: 16, shade: 1.0, pressed: 0 },
};

/** Plain ground with texture and a gentle change in lighting across it. */
export function ground(surface: Surface, seed = 1): Float32Array {
  const p = PROFILE[surface];
  const low = smooth(noise(W, H, seed), W, H, 14);
  const fine = p.fineBlur > 0 ? smooth(noise(W, H, seed + 7), W, H, p.fineBlur) : noise(W, H, seed + 7);
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const i = y * W + x;
      const light = (x / W - 0.5) * 14 + (y / H - 0.5) * 8;
      out[i] = Math.min(255, Math.max(0, p.base + light + (low[i] as number) * p.low * 5 + (fine[i] as number) * p.fine));
    }
  }
  return out;
}

export interface DentOptions {
  cx: number;
  cy: number;
  /** Length in pixels. */
  length: number;
  angle: number;
  /** How sharp the outline is: small is a crisp edge, large is soft. */
  soft: number;
}

/** Presses a footprint-shaped dent into `img`, lit from the upper left. Returns the toe and heel taps. */
export function dent(img: Float32Array, surface: Surface, o: DentOptions): { toe: Point; heel: Point } {
  const p = PROFILE[surface];
  const ux = Math.cos(o.angle);
  const uy = Math.sin(o.angle);
  const vx = -uy;
  const vy = ux;
  const A = o.length / 2;
  const B = o.length * 0.21;
  const height = new Float32Array(W * H);
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const dx = x - o.cx;
      const dy = y - o.cy;
      const xu = dx * ux + dy * uy;
      const xv = dx * vx + dy * vy;
      // Wider at the ball of the foot (toe end) than at the heel.
      const taper = 1 + 0.18 * (xu / A);
      const r = Math.hypot(xu / A, xv / (B * Math.max(0.5, 1 - 0.18 * (xu / A))) / (taper > 0 ? 1 : 1));
      const edge = Math.min(1, Math.max(0, (1 - r) / (o.soft + 1e-6) + 0.5));
      height[y * W + x] = p.depth * edge * edge * (3 - 2 * edge);
    }
  }
  // Pressed grass: the blades lie flat, so the dent is smoother and a little darker than the grass around it.
  const flat = p.pressed > 0 ? smooth(img, W, H, 3) : null;
  for (let y = 1; y < H - 1; y += 1) {
    for (let x = 1; x < W - 1; x += 1) {
      const i = y * W + x;
      if (flat) {
        const inside = (height[i] as number) / p.depth;
        img[i] = (img[i] as number) * (1 - p.pressed * inside) + ((flat[i] as number) - 14) * p.pressed * inside;
      }
      const slope = (height[i - 1 - W] as number) - (height[i + 1 + W] as number); // lit from the upper left
      img[i] = Math.min(255, Math.max(0, (img[i] as number) - (height[i] as number) * 0.5 + slope * p.shade * 3));
    }
  }
  return {
    toe: { x: o.cx - ux * A, y: o.cy - uy * A },
    heel: { x: o.cx + ux * A, y: o.cy + uy * A },
  };
}

export interface CaseOptions {
  surface: Surface;
  /** The print's true length in cm (sets the coin size too). */
  cm?: number;
  /** soft outline = a puddle-like blob rather than a print */
  soft?: number;
  /** no dent at all: plain ground with taps where a print might be */
  none?: boolean;
  noCoin?: boolean;
  seed?: number;
  footLengthCm?: number;
}

/** A complete input for analyseTrack. */
export function makeCase(o: CaseOptions): TrackInput {
  const img = ground(o.surface, o.seed ?? 1);
  const length = 260;
  const cx = 240;
  const cy = 180;
  const angle = 0.35;
  const taps = o.none
    ? { toe: { x: cx - (Math.cos(angle) * length) / 2, y: cy - (Math.sin(angle) * length) / 2 }, heel: { x: cx + (Math.cos(angle) * length) / 2, y: cy + (Math.sin(angle) * length) / 2 } }
    : dent(img, o.surface, { cx, cy, length, angle, soft: o.soft ?? 0.07 });
  const cm = o.cm ?? 45;
  const coinPixels = (length * COIN_MM) / (cm * 10);
  return {
    gray: img,
    width: W,
    height: H,
    surface: o.surface,
    toe: taps.toe,
    heel: taps.heel,
    coin: o.noCoin ? undefined : { a: { x: 40, y: 40 }, b: { x: 40 + coinPixels, y: 40 } },
    footLengthCm: o.footLengthCm ?? 22,
  };
}
