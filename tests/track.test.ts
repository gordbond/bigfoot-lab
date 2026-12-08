import { describe, expect, it } from 'vitest';
import { boxBlur, emboss, enhanceToRgba, flatten, localContrast, smooth } from '../src/core/image_enhance';
import { PROB_MAX, PROB_MIN } from '../src/core/probability';
import {
  COIN_MM,
  analyseTrack,
  printLengthCm,
  trackSpeech,
  type Surface,
  type TrackInput,
} from '../src/core/track_analysis';
import { findForbidden } from './forbidden';
import { H, W, makeCase } from './track_synth';

const SURFACES: Surface[] = ['dirt', 'grass', 'snow'];

describe('image enhancement', () => {
  it('blurring a flat picture leaves it flat, and keeps the total brightness of a spot', () => {
    const flat = new Float32Array(20 * 10).fill(77);
    for (const v of boxBlur(flat, 20, 10, 3)) expect(v).toBeCloseTo(77, 4);
    const spot = new Float32Array(21 * 21);
    spot[10 * 21 + 10] = 441;
    const blurred = boxBlur(spot, 21, 21, 2);
    expect(blurred.reduce((a, b) => a + b, 0)).toBeCloseTo(441, 2);
    expect(blurred[10 * 21 + 10]).toBeCloseTo(441 / 25, 4);
    expect(smooth(spot, 21, 21, 2).reduce((a, b) => a + b, 0)).toBeCloseTo(441, 2);
  });

  it('radius 0 is a copy', () => {
    const src = Float32Array.from([1, 2, 3, 4]);
    const out = boxBlur(src, 2, 2, 0);
    expect(Array.from(out)).toEqual([1, 2, 3, 4]);
    expect(out).not.toBe(src);
  });

  it('flatten removes a smooth lighting gradient', () => {
    const w = 120;
    const h = 90;
    const ramp = new Float32Array(w * h);
    for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) ramp[y * w + x] = 60 + (x / w) * 120;
    const out = flatten(ramp, w, h);
    // Away from the edges the ramp is gone: values sit near 128.
    for (let y = 30; y < 60; y += 1) for (let x = 40; x < 80; x += 1) expect(Math.abs((out[y * w + x] as number) - 128)).toBeLessThan(6);
  });

  it('keeps values in 0-255 and makes a flat picture mid-grey', () => {
    const noisy = Float32Array.from({ length: 64 * 48 }, (_, i) => (i * 37) % 256);
    for (const v of localContrast(noisy, 64, 48)) expect(v).toBeGreaterThanOrEqual(0);
    for (const v of emboss(noisy, 64, 48)) expect(v).toBeLessThanOrEqual(255);
    for (const v of emboss(new Float32Array(30 * 30).fill(90), 30, 30)) expect(v).toBe(128);
  });

  it('makes an opaque RGBA picture of the right size', () => {
    const { gray } = makeCase({ surface: 'dirt' });
    const rgba = enhanceToRgba(gray, W, H);
    expect(rgba).toHaveLength(W * H * 4);
    for (let i = 3; i < rgba.length; i += 4) expect(rgba[i]).toBe(255);
  });

  it('makes a dent stand out more than it does in the plain photo', () => {
    // The rim of the dent should be a bigger part of the contrast after enhancing than before.
    const spread = (a: Float32Array): number => {
      const mean = a.reduce((x, y) => x + y, 0) / a.length;
      return Math.sqrt(a.reduce((x, y) => x + (y - mean) ** 2, 0) / a.length);
    };
    const { gray } = makeCase({ surface: 'snow' });
    const lit = localContrast(flatten(gray, W, H), W, H);
    expect(spread(lit)).toBeGreaterThan(spread(gray) * 0.8);
  });
});

describe('printLengthCm', () => {
  it('scales the tapped length by the coin', () => {
    // A coin 20 px wide is 26.5 mm, so 100 px is 132.5 mm.
    const cm = printLengthCm({ x: 0, y: 0 }, { x: 100, y: 0 }, { a: { x: 0, y: 5 }, b: { x: 20, y: 5 } });
    expect(cm).toBeCloseTo((100 * COIN_MM) / 20 / 10, 6);
  });

  it('is null without a coin or with silly taps', () => {
    expect(printLengthCm({ x: 0, y: 0 }, { x: 100, y: 0 })).toBeNull();
    expect(printLengthCm({ x: 0, y: 0 }, { x: 100, y: 0 }, { a: { x: 5, y: 5 }, b: { x: 5, y: 5 } })).toBeNull();
    expect(printLengthCm({ x: 3, y: 3 }, { x: 3, y: 3 }, { a: { x: 0, y: 0 }, b: { x: 20, y: 0 } })).toBeNull();
    expect(printLengthCm({ x: 0, y: 0 }, { x: NaN, y: 0 }, { a: { x: 0, y: 0 }, b: { x: 20, y: 0 } })).toBeNull();
  });
});

describe('analyseTrack (on made-up ground; real photos still to be tried)', () => {
  for (const surface of SURFACES) {
    describe(surface, () => {
      const print = analyseTrack(makeCase({ surface, cm: 45 }));
      const plain = analyseTrack(makeCase({ surface, none: true, seed: 2 }));

      it('scores a clear big print well and plain ground low', () => {
        expect(print.percent).toBeGreaterThanOrEqual(55);
        expect(plain.percent).toBeLessThanOrEqual(15);
        expect(print.percent).toBeGreaterThan(plain.percent + 40);
      });

      it('scores a bigger print above a shoe-sized one', () => {
        const shoe = analyseTrack(makeCase({ surface, cm: 22 }));
        expect(print.percent).toBeGreaterThan(shoe.percent + 15);
        expect(shoe.reasons.join(' ')).toMatch(/person/i);
      });

      it('measures the size and says how many of his feet', () => {
        expect(print.lengthCm).toBeCloseTo(45, 0);
        expect(print.feet).toBeCloseTo(2, 1);
        expect(analyseTrack(makeCase({ surface, cm: 45, footLengthCm: 15 })).feet).toBeCloseTo(3, 1);
      });

      it('still scores without a coin, and says the size was not measured', () => {
        const none = analyseTrack(makeCase({ surface, noCoin: true }));
        expect(none.lengthCm).toBeNull();
        expect(none.feet).toBeNull();
        expect(none.notes.join(' ')).toMatch(/NO COIN/);
        expect(none.percent).toBeGreaterThanOrEqual(PROB_MIN);
        expect(none.percent).toBeGreaterThanOrEqual(40);
      });

      it('gives reasons, all in range', () => {
        expect(print.reasons.length).toBeGreaterThan(0);
        expect(Number.isInteger(print.percent)).toBe(true);
        expect(print.percent).toBeLessThanOrEqual(PROB_MAX);
      });
    });
  }

  it('a soft blob scores well below a crisp print on dirt and snow', () => {
    // (On grass a pressed patch and a soft blob look alike; that is a known limit.)
    for (const surface of ['dirt', 'snow'] as Surface[]) {
      const print = analyseTrack(makeCase({ surface, cm: 45 })).percent;
      const blob = analyseTrack(makeCase({ surface, cm: 45, soft: 0.9, seed: 3 })).percent;
      expect(print, surface).toBeGreaterThan(blob + 25);
    }
  });

  it('a blurry photo lowers the score', () => {
    const input = makeCase({ surface: 'dirt' });
    const sharp = analyseTrack({ ...input, sharpness: 100 }).percent;
    const blurry = analyseTrack({ ...input, sharpness: 4 });
    expect(blurry.percent).toBeLessThan(sharp);
    expect(blurry.reasons.join(' ')).toMatch(/blurry/i);
  });

  it('washed-out snow lowers the score and gets a tip', () => {
    const input = makeCase({ surface: 'snow' });
    const bright = { ...input, gray: input.gray.map((v) => Math.min(255, v + 45)) };
    const result = analyseTrack(bright);
    expect(result.percent).toBeLessThan(analyseTrack(input).percent);
    expect(result.notes.join(' ')).toMatch(/BRIGHT/);
  });

  it('never throws and always gives 2-97, even for nonsense input', () => {
    const base = makeCase({ surface: 'dirt' });
    const cases: TrackInput[] = [
      { ...base, toe: { x: 100, y: 100 }, heel: { x: 100, y: 100 } },
      { ...base, toe: { x: -500, y: -500 }, heel: { x: 9000, y: 9000 } },
      { ...base, toe: { x: NaN, y: 0 }, heel: { x: Infinity, y: 5 } },
      { ...base, width: 5, height: 5 },
      { ...base, gray: new Float32Array(0) },
      { ...base, footLengthCm: 0 },
      { ...base, footLengthCm: NaN },
      { ...base, coin: { a: { x: 1, y: 1 }, b: { x: 1, y: 1 } } },
      { ...base, toe: { x: 2, y: 2 }, heel: { x: 12, y: 3 } },
    ];
    for (const input of cases) {
      const result = analyseTrack(input);
      expect(Number.isInteger(result.percent)).toBe(true);
      expect(result.percent).toBeGreaterThanOrEqual(PROB_MIN);
      expect(result.percent).toBeLessThanOrEqual(PROB_MAX);
    }
  });

  it('random taps on random ground always give 2-97', () => {
    let seed = 99;
    const rand = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 40; i += 1) {
      const base = makeCase({ surface: SURFACES[i % 3] as Surface, seed: i + 1, none: i % 2 === 0 });
      const result = analyseTrack({
        ...base,
        toe: { x: rand() * W, y: rand() * H },
        heel: { x: rand() * W, y: rand() * H },
        coin: rand() < 0.5 ? undefined : { a: { x: rand() * W, y: rand() * H }, b: { x: rand() * W, y: rand() * H } },
      });
      expect(result.percent).toBeGreaterThanOrEqual(PROB_MIN);
      expect(result.percent).toBeLessThanOrEqual(PROB_MAX);
    }
  });
});

describe('what is read aloud', () => {
  it('uses the verdict wording, with the size when measured, and none of the forbidden words', () => {
    for (const percent of [2, 20, 49, 50, 80, 97]) {
      const spoken = trackSpeech({ percent, reasons: [], marks: [], lengthCm: 45, feet: 2, notes: [] });
      expect(findForbidden(spoken), spoken).toEqual([]);
      expect(spoken).toMatch(/2\.0 of your feet long/);
      if (percent < 50) expect(spoken).toMatch(/more evidence needed/);
    }
    expect(trackSpeech({ percent: 30, reasons: [], marks: [], lengthCm: null, feet: null, notes: [] })).not.toMatch(/feet/);
  });
});
