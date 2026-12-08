import { describe, expect, it } from 'vitest';
import {
  BEEP_MAX_HZ,
  BEEP_MIN_HZ,
  CaptureCoach,
  HABITAT_WAIT_MS,
  LEVEL_DEGREES,
  STILL_DEG_PER_SEC,
  STILL_HOLD_MS,
  TIMEOUT_MS,
  beepRate,
  countdownAt,
  habitatMayShoot,
  tiltFromFlat,
  type CoachSample,
} from '../src/core/capture_coach';
import { laplacianVariance, meanBrightness, sharpestIndex, toGray } from '../src/core/focus_score';

const STEP = 20; // ms between readings (50 a second)

/** Runs a coach for `ms`, building each reading from `make(t)`. Returns the final output and whether it ever locked. */
function run(make: (t: number) => Omit<CoachSample, 'timeMs'>, ms: number, luma?: number) {
  const coach = new CaptureCoach();
  coach.arm(0);
  let out = coach.update({ timeMs: 0, ...make(0) }, luma);
  let lockedAt: number | null = null;
  for (let t = STEP; t <= ms; t += STEP) {
    out = coach.update({ timeMs: t, ...make(t) }, luma);
    if (out.state === 'locked' && lockedAt === null) lockedAt = t;
  }
  return { out, lockedAt, coach };
}

describe('tiltFromFlat', () => {
  it('is 0 when flat and grows with tilt in any direction', () => {
    expect(tiltFromFlat(0, 0)).toBeCloseTo(0, 6);
    expect(tiltFromFlat(10, 0)).toBeCloseTo(10, 4);
    expect(tiltFromFlat(0, -10)).toBeCloseTo(10, 4);
    expect(tiltFromFlat(90, 0)).toBeCloseTo(90, 4);
    expect(tiltFromFlat(10, 10)).toBeGreaterThan(10);
  });

  it('treats bad numbers as not level', () => {
    expect(tiltFromFlat(NaN, 0)).toBe(180);
    expect(tiltFromFlat(0, Infinity)).toBe(180);
  });
});

describe('beepRate', () => {
  it('is fastest when level, slowest when far, and never slower for a smaller error (monotonic)', () => {
    expect(beepRate(0)).toBe(BEEP_MAX_HZ);
    expect(beepRate(45)).toBe(BEEP_MIN_HZ);
    expect(beepRate(90)).toBe(BEEP_MIN_HZ);
    let last = Infinity;
    for (let tilt = 0; tilt <= 120; tilt += 0.5) {
      const rate = beepRate(tilt);
      expect(rate, `tilt ${tilt}`).toBeLessThanOrEqual(last);
      expect(rate).toBeGreaterThanOrEqual(BEEP_MIN_HZ);
      expect(rate).toBeLessThanOrEqual(BEEP_MAX_HZ);
      last = rate;
    }
  });

  it('copes with bad numbers', () => {
    expect(Number.isFinite(beepRate(NaN))).toBe(true);
  });
});

describe('CaptureCoach', () => {
  it('locks on after a steady, level hold of about 0.6 s', () => {
    const { lockedAt, out } = run(() => ({ beta: 2, gamma: -1, alpha: 100 }), 5000);
    expect(lockedAt).not.toBeNull();
    expect(lockedAt as number).toBeGreaterThanOrEqual(STILL_HOLD_MS);
    expect(lockedAt as number).toBeLessThan(STILL_HOLD_MS + 200);
    expect(out.state).toBe('locked');
    expect(out.progress).toBe(1);
  });

  it('tolerates small sensor noise while steady', () => {
    let seed = 3;
    const rand = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296 - 0.5;
    };
    const { lockedAt } = run(() => ({ beta: 1 + rand() * 0.2, gamma: rand() * 0.2, alpha: 50 + rand() * 0.2 }), 5000);
    expect(lockedAt).not.toBeNull();
  });

  it('never locks with a shaky hand, and gives up gently after 20 s', () => {
    // Wobbles of 3 degrees each way, 5 times a second: far above the stillness limit.
    const { lockedAt, out } = run((t) => ({ beta: 3 * Math.sin(t / 32), gamma: 3 * Math.cos(t / 32), alpha: 0 }), TIMEOUT_MS + 1000);
    expect(lockedAt).toBeNull();
    expect(out.state).toBe('timedout');
    expect(out.beepHz).toBe(0);
  });

  it('never locks when held steady but tilted', () => {
    const { lockedAt, out } = run(() => ({ beta: 25, gamma: 0, alpha: 0 }), TIMEOUT_MS + 1000);
    expect(lockedAt).toBeNull();
    expect(out.state).toBe('timedout');
  });

  it('says tilt first, then hold still, then nothing once steady', () => {
    const tilted = run(() => ({ beta: 25, gamma: 0, alpha: 0 }), 1000).out;
    expect(tilted.hint).toBe('tilt');
    const shaky = run((t) => ({ beta: 2 * Math.sin(t / 30), gamma: 0, alpha: 0 }), 1000).out;
    expect(shaky.hint).toBe('still');
  });

  it('needs the whole hold: a jolt part-way restarts it', () => {
    const coach = new CaptureCoach();
    coach.arm(0);
    let beta = 0;
    let lockedAt: number | null = null;
    for (let t = 0; t <= 3000; t += STEP) {
      if (t === 500) beta = 15; // a jolt out of level after 0.5 s
      if (t === 520) beta = 0;
      const out = coach.update({ timeMs: t, beta, gamma: 0, alpha: 0 });
      if (out.state === 'locked' && lockedAt === null) lockedAt = t;
    }
    expect(lockedAt).not.toBeNull();
    expect(lockedAt as number).toBeGreaterThan(500 + STILL_HOLD_MS - STEP);
  });

  it('shows progress while holding', () => {
    const coach = new CaptureCoach();
    coach.arm(0);
    let out = coach.update({ timeMs: 0, beta: 0, gamma: 0, alpha: 0 });
    for (let t = STEP; t <= 300; t += STEP) out = coach.update({ timeMs: t, beta: 0, gamma: 0, alpha: 0 });
    expect(out.progress).toBeGreaterThan(0.3);
    expect(out.progress).toBeLessThan(0.7);
  });

  it('ignores the compass wrapping from 359 to 0 (that is not movement)', () => {
    const coach = new CaptureCoach();
    coach.arm(0);
    let lockedAt: number | null = null;
    for (let t = 0; t <= 3000; t += STEP) {
      const alpha = t % 40 === 0 ? 359.98 : 0.02; // flips across the wrap but moves only 0.04 degrees (2 per second)
      const out = coach.update({ timeMs: t, beta: 0, gamma: 0, alpha });
      if (out.state === 'locked' && lockedAt === null) lockedAt = t;
    }
    expect(lockedAt).not.toBeNull();
  });

  it('beeps faster as the phone gets nearer level', () => {
    const far = run(() => ({ beta: 35, gamma: 0, alpha: 0 }), 500).out.beepHz;
    const near = run(() => ({ beta: 12, gamma: 0, alpha: 0 }), 500).out.beepHz;
    expect(near).toBeGreaterThan(far);
  });

  it('does not lock before it is armed, and stays locked once locked', () => {
    const coach = new CaptureCoach();
    expect(coach.update({ timeMs: 0, beta: 0, gamma: 0, alpha: 0 }).state).toBe('idle');
    const { coach: locked } = run(() => ({ beta: 0, gamma: 0, alpha: 0 }), 2000);
    expect(locked.current).toBe('locked');
    expect(locked.update({ timeMs: 9000, beta: 50, gamma: 0, alpha: 0 }).state).toBe('locked');
    locked.markCaptured();
    expect(locked.current).toBe('captured');
  });

  it('can be armed again after a timeout or a capture', () => {
    const coach = new CaptureCoach();
    coach.arm(0);
    coach.update({ timeMs: 0, beta: 30, gamma: 0, alpha: 0 });
    expect(coach.update({ timeMs: TIMEOUT_MS + 10, beta: 30, gamma: 0, alpha: 0 }).state).toBe('timedout');
    coach.arm(30000);
    expect(coach.update({ timeMs: 30000, beta: 0, gamma: 0, alpha: 0 }).state).toBe('coaching');
  });

  it('flags a dark picture as a tip without blocking the lock', () => {
    const { out, lockedAt } = run(() => ({ beta: 0, gamma: 0, alpha: 0 }), 2000, 20);
    expect(out.dark).toBe(true);
    expect(lockedAt).not.toBeNull();
    expect(run(() => ({ beta: 0, gamma: 0, alpha: 0 }), 500, 120).out.dark).toBe(false);
  });

  it('does not lock on nonsense readings', () => {
    const { lockedAt } = run(() => ({ beta: NaN, gamma: NaN, alpha: NaN }), TIMEOUT_MS + 1000);
    expect(lockedAt).toBeNull();
  });

  it('uses the documented limits', () => {
    expect(LEVEL_DEGREES).toBe(8);
    expect(STILL_DEG_PER_SEC).toBeGreaterThan(0);
  });
});

describe('habitat shooting and countdown', () => {
  it('shoots when still, or after waiting a second anyway', () => {
    expect(habitatMayShoot(2, 0)).toBe(true);
    expect(habitatMayShoot(50, 200)).toBe(false);
    expect(habitatMayShoot(50, HABITAT_WAIT_MS)).toBe(true);
    expect(habitatMayShoot(NaN, 100)).toBe(false);
    expect(habitatMayShoot(NaN, HABITAT_WAIT_MS)).toBe(true);
  });

  it('counts 3, 2, 1, then go', () => {
    expect(countdownAt(0)).toEqual({ number: 3, step: 0 });
    expect(countdownAt(999).number).toBe(3);
    expect(countdownAt(1000).number).toBe(2);
    expect(countdownAt(2500).number).toBe(1);
    expect(countdownAt(3000).number).toBe(0);
    expect(countdownAt(-5).number).toBe(3);
  });
});

// ---- focus score ----
const W = 64;
const H = 64;

function checker(): Float32Array {
  const g = new Float32Array(W * H);
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) g[y * W + x] = (Math.floor(x / 4) + Math.floor(y / 4)) % 2 ? 220 : 30;
  return g;
}

function boxBlur(src: Float32Array, radius: number): Float32Array {
  const out = new Float32Array(src.length);
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      let sum = 0;
      let n = 0;
      for (let dy = -radius; dy <= radius; dy += 1) {
        for (let dx = -radius; dx <= radius; dx += 1) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx >= 0 && xx < W && yy >= 0 && yy < H) {
            sum += src[yy * W + xx] as number;
            n += 1;
          }
        }
      }
      out[y * W + x] = sum / n;
    }
  }
  return out;
}

describe('focus score', () => {
  it('scores a sharp picture above a blurred one, and more blur lower still', () => {
    const sharp = checker();
    const soft = boxBlur(sharp, 1);
    const softer = boxBlur(sharp, 3);
    const a = laplacianVariance(sharp, W, H);
    const b = laplacianVariance(soft, W, H);
    const c = laplacianVariance(softer, W, H);
    expect(a).toBeGreaterThan(b);
    expect(b).toBeGreaterThan(c);
  });

  it('picks the sharp frame out of three', () => {
    const sharp = checker();
    const frames = [boxBlur(sharp, 2), sharp, boxBlur(sharp, 1)];
    expect(sharpestIndex(frames.map((f) => laplacianVariance(f, W, H)))).toBe(1);
  });

  it('gives a flat picture 0 and copes with tiny ones', () => {
    expect(laplacianVariance(new Float32Array(W * H).fill(128), W, H)).toBe(0);
    expect(laplacianVariance(new Float32Array(4), 2, 2)).toBe(0);
  });

  it('breaks ties towards the earlier frame', () => {
    expect(sharpestIndex([5, 5, 5])).toBe(0);
    expect(sharpestIndex([1, 9, 9])).toBe(1);
  });

  it('turns RGBA into grayscale and measures brightness', () => {
    const rgba = Uint8ClampedArray.from([255, 255, 255, 255, 0, 0, 0, 255, 255, 0, 0, 255]);
    const gray = toGray(rgba, 3, 1);
    expect(gray[0]).toBeCloseTo(255, 3);
    expect(gray[1]).toBe(0);
    expect(gray[2]).toBeCloseTo(76.245, 2);
    expect(meanBrightness(new Float32Array([0, 100, 200]))).toBeCloseTo(100, 6);
    expect(meanBrightness(new Float32Array(0))).toBe(0);
  });
});
