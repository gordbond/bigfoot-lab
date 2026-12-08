// Made-up scenes for testing the Habitat Camera without photos. They are NOT a
// substitute for real photos: they prove the plumbing and the ordering only.
export const W = 320;
export const H = 240;

type Rgb = [number, number, number];

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

class Canvas {
  readonly data = new Uint8ClampedArray(W * H * 4);
  private readonly rand: () => number;

  constructor(rand: () => number) {
    this.rand = rand;
  }

  px(x: number, y: number, c: Rgb, noise = 0): void {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const n = (this.rand() - 0.5) * 2 * noise;
    const i = (y * W + x) * 4;
    this.data[i] = c[0] + n;
    this.data[i + 1] = c[1] + n;
    this.data[i + 2] = c[2] + n;
    this.data[i + 3] = 255;
  }

  rect(x0: number, y0: number, x1: number, y1: number, c: Rgb, noise = 0): void {
    for (let y = Math.max(0, y0); y < Math.min(H, y1); y += 1) for (let x = Math.max(0, x0); x < Math.min(W, x1); x += 1) this.px(x, y, c, noise);
  }

  /** Leafy clutter: many small blobs in the given colours. */
  leaves(x0: number, y0: number, x1: number, y1: number, colours: Rgb[], count: number, size: number): void {
    for (let i = 0; i < count; i += 1) {
      const cx = x0 + this.rand() * (x1 - x0);
      const cy = y0 + this.rand() * (y1 - y0);
      const c = colours[Math.floor(this.rand() * colours.length)] as Rgb;
      const s = 1 + Math.floor(this.rand() * size);
      this.rect(Math.round(cx), Math.round(cy), Math.round(cx) + s, Math.round(cy) + s, c, 10);
    }
  }
}

const DARK_GREENS: Rgb[] = [[20, 55, 25], [30, 75, 30], [15, 45, 20], [40, 90, 35]];
const MID_GREENS: Rgb[] = [[50, 120, 45], [70, 145, 55], [40, 100, 40], [95, 160, 70]];
const BARK: Rgb[] = [[60, 40, 25], [75, 50, 30], [50, 35, 22]];
const SKY: Rgb = [170, 205, 240];

export type SceneName = 'dense forest' | 'light forest' | 'open field' | 'backyard' | 'indoors';

export function scene(name: SceneName, seed = 1): { rgba: Uint8ClampedArray; width: number; height: number } {
  const rand = rng(seed);
  const c = new Canvas(rand);
  if (name === 'dense forest') {
    c.rect(0, 0, W, H, [22, 50, 26], 14);
    c.leaves(0, 0, W, H, DARK_GREENS, 5200, 5);
    for (let t = 0; t < 14; t += 1) {
      const x = Math.floor(rand() * W);
      c.rect(x, 0, x + 4 + Math.floor(rand() * 8), H, BARK[t % 3] as Rgb, 12);
    }
    c.leaves(0, 0, W, 70, DARK_GREENS, 1500, 6);
    c.leaves(0, 0, W, 200, [[110, 165, 70], [140, 185, 90]], 900, 3); // sunlit leaves
    c.rect(0, 190, W, H, [45, 38, 24], 16); // forest floor
    c.leaves(0, 190, W, H, [[60, 50, 30], [35, 70, 30]], 700, 3);
  } else if (name === 'light forest') {
    c.rect(0, 0, W, H, [60, 120, 55], 16);
    c.leaves(0, 0, W, H, MID_GREENS, 3800, 5);
    for (let t = 0; t < 6; t += 1) {
      const x = Math.floor(rand() * W);
      c.rect(x, 20, x + 5 + Math.floor(rand() * 6), H, BARK[t % 3] as Rgb, 14);
    }
    for (let g = 0; g < 7; g += 1) {
      const x = Math.floor(rand() * (W - 40));
      c.rect(x, 0, x + 20 + Math.floor(rand() * 30), 20 + Math.floor(rand() * 35), SKY, 6); // gaps showing sky
    }
    c.rect(0, 200, W, H, [90, 80, 45], 16);
  } else if (name === 'open field') {
    c.rect(0, 0, W, 110, SKY, 4);
    c.rect(0, 100, W, 112, [60, 100, 60], 8); // distant tree line
    c.rect(0, 112, W, H, [120, 150, 70], 7);
    c.rect(0, 112, W, 130, [140, 165, 80], 5);
  } else if (name === 'backyard') {
    c.rect(0, 0, W, 60, SKY, 5);
    c.rect(0, 60, W, H, [85, 140, 60], 12); // lawn
    c.leaves(0, 150, W, H, MID_GREENS, 1200, 3);
    c.rect(130, 20, W, 135, [205, 195, 175], 4); // house wall
    c.rect(150, 50, 190, 95, [90, 110, 130], 3); // window
    c.rect(0, 150, 130, 205, [160, 160, 160], 4); // patio
    for (let f = 0; f < 130; f += 14) c.rect(f, 85, f + 10, 150, [200, 170, 120], 6); // fence slats
    c.rect(40, 10, 90, 75, [50, 110, 45], 12); // a small tree
  } else {
    c.rect(0, 0, W, H, [215, 205, 190], 3); // beige wall
    c.rect(0, 0, W, 40, [235, 235, 235], 2); // ceiling
    c.rect(0, 175, W, H, [120, 120, 125], 4); // grey floor
    c.rect(230, 40, 300, 130, [225, 235, 245], 2); // window
    c.rect(40, 90, 130, 175, [150, 140, 130], 3); // furniture
    c.rect(150, 100, 200, 170, [95, 95, 100], 3);
  }
  return { rgba: c.data, width: W, height: H };
}
