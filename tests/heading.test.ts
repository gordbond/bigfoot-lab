import { describe, expect, it } from 'vitest';
import {
  LEVEL_DEGREES,
  angleDiff,
  compassPoint,
  formatHeading,
  needsCalibration,
  normalizeDegrees,
  settleTarget,
  smoothHeading,
  tiltBubble,
  unwrapRotation,
} from '../src/core/heading';

describe('normalizeDegrees', () => {
  it('wraps into [0, 360)', () => {
    expect(normalizeDegrees(0)).toBe(0);
    expect(normalizeDegrees(360)).toBe(0);
    expect(normalizeDegrees(-10)).toBe(350);
    expect(normalizeDegrees(725)).toBe(5);
    expect(normalizeDegrees(-725)).toBe(355);
  });

  it('turns non-finite values into 0', () => {
    for (const bad of [NaN, Infinity, -Infinity]) expect(normalizeDegrees(bad)).toBe(0);
  });
});

describe('angleDiff', () => {
  it('takes the short way round the wrap', () => {
    expect(angleDiff(350, 10)).toBe(20);
    expect(angleDiff(10, 350)).toBe(-20);
    expect(angleDiff(359, 1)).toBe(2);
    expect(angleDiff(0, 180)).toBe(180);
    expect(angleDiff(90, 270)).toBe(180);
    expect(angleDiff(90, 90)).toBe(0);
  });
});

describe('smoothHeading', () => {
  it('moves part of the way towards the target', () => {
    expect(smoothHeading(0, 10, 0.5)).toBe(5);
  });

  it('crosses 360 to 0 without swinging the long way', () => {
    let heading = 350;
    const seen: number[] = [];
    for (let i = 0; i < 40; i += 1) {
      heading = smoothHeading(heading, 10, 0.3);
      seen.push(heading);
    }
    // Never visits the middle of the dial, and ends at the target.
    expect(seen.every((h) => h >= 350 || h <= 10.5)).toBe(true);
    expect(angleDiff(heading, 10)).toBeCloseTo(0, 1);
  });
});

describe('settleTarget', () => {
  it('keeps the target for readings inside the deadband, wrapping correctly', () => {
    expect(settleTarget(90, 90.8, 1)).toBe(90);
    expect(settleTarget(90, 89.2, 1)).toBe(90);
    expect(settleTarget(359.5, 0.4, 1)).toBe(359.5);
  });

  it('follows a real turn', () => {
    expect(settleTarget(90, 92, 1)).toBe(92);
    expect(settleTarget(359, 3, 1)).toBe(3);
  });

  it('gives a still, exact heading with noisy readings (no jitter)', () => {
    let target = 90;
    let heading = 90;
    const noise = [0.6, -0.8, 0.4, -0.9, 0.7, -0.5, 0.9, -0.3];
    const seen = new Set<number>();
    for (let i = 0; i < 400; i += 1) {
      target = settleTarget(target, 90 + (noise[i % noise.length] ?? 0), 1);
      heading = smoothHeading(heading, target, 0.2);
      if (i > 100) seen.add(Math.round(heading * 1000));
    }
    expect(seen.size).toBe(1);
    expect(heading).toBeCloseTo(90, 6);
  });

  it('settles exactly on the target after a turn', () => {
    let target = 90;
    let heading = 90;
    for (let i = 0; i < 200; i += 1) {
      target = settleTarget(target, 180, 1);
      heading = smoothHeading(heading, target, 0.2);
    }
    expect(heading).toBeCloseTo(180, 6);
  });
});

describe('unwrapRotation', () => {
  it('keeps counting past 360 with no jump', () => {
    let rotation = 350;
    const steps: number[] = [];
    for (const target of [352, 355, 358, 1, 4, 7]) {
      const next = unwrapRotation(rotation, target);
      steps.push(next - rotation);
      rotation = next;
    }
    expect(steps.every((s) => s > 0 && s < 10)).toBe(true);
    expect(rotation).toBeCloseTo(367, 5);
  });

  it('never jumps by more than 180 for any target (random)', () => {
    let rotation = 0;
    let seed = 7;
    for (let i = 0; i < 5000; i += 1) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const next = unwrapRotation(rotation, (seed / 4294967296) * 360);
      expect(Math.abs(next - rotation)).toBeLessThanOrEqual(180);
      rotation = next;
    }
  });
});

describe('compassPoint and formatHeading', () => {
  it('names the eight points', () => {
    const cases: [number, string][] = [
      [0, 'N'], [22, 'N'], [23, 'NE'], [45, 'NE'], [90, 'E'], [135, 'SE'], [180, 'S'],
      [225, 'SW'], [270, 'W'], [315, 'NW'], [337, 'NW'], [338, 'N'], [359.9, 'N'], [-90, 'W'],
    ];
    for (const [heading, name] of cases) expect(compassPoint(heading), String(heading)).toBe(name);
  });

  it('formats three digits and never prints 360', () => {
    expect(formatHeading(35)).toBe('035°');
    expect(formatHeading(0)).toBe('000°');
    expect(formatHeading(359.6)).toBe('000°');
    expect(formatHeading(-1)).toBe('359°');
  });
});

describe('tiltBubble', () => {
  it('is level and centred when flat', () => {
    expect(tiltBubble(0, 0)).toEqual({ x: -0, y: -0, level: true });
  });

  it('is level up to the limit and not beyond', () => {
    expect(tiltBubble(LEVEL_DEGREES, -LEVEL_DEGREES).level).toBe(true);
    expect(tiltBubble(LEVEL_DEGREES + 1, 0).level).toBe(false);
    expect(tiltBubble(0, -(LEVEL_DEGREES + 1)).level).toBe(false);
  });

  it('runs towards the raised side and clamps', () => {
    // Top edge raised (beta > 0): bubble goes up the screen (negative y).
    expect(tiltBubble(15, 0).y).toBeLessThan(0);
    // Right edge lowered (gamma > 0): bubble goes to the left.
    expect(tiltBubble(0, 15).x).toBeLessThan(0);
    expect(tiltBubble(500, -500)).toMatchObject({ x: 1, y: -1 });
  });

  it('copes with bad numbers', () => {
    expect(tiltBubble(NaN, Infinity).level).toBe(true);
  });
});

describe('needsCalibration', () => {
  it('flags missing, negative and poor accuracy', () => {
    expect(needsCalibration(undefined)).toBe(true);
    expect(needsCalibration(NaN)).toBe(true);
    expect(needsCalibration(-1)).toBe(true);
    expect(needsCalibration(41)).toBe(true);
    expect(needsCalibration(124)).toBe(true);
  });

  it('accepts good accuracy (the iPhone reported 25)', () => {
    expect(needsCalibration(0)).toBe(false);
    expect(needsCalibration(10)).toBe(false);
    expect(needsCalibration(25)).toBe(false);
  });
});
