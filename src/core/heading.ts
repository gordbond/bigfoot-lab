// Compass maths. Angles are degrees; 0 is north and they grow clockwise.

/** Wraps any angle into [0, 360). Non-finite input gives 0. */
export function normalizeDegrees(degrees: number): number {
  if (!Number.isFinite(degrees)) return 0;
  return ((degrees % 360) + 360) % 360;
}

/** Shortest signed turn from one heading to another, in (-180, 180]. */
export function angleDiff(from: number, to: number): number {
  const diff = normalizeDegrees(to - from);
  return diff > 180 ? diff - 360 : diff;
}

/**
 * Moves `previous` part of the way (`alpha`, 0 to 1) towards `next` the short
 * way round, so 359 to 1 does not swing through 180.
 */
export function smoothHeading(previous: number, next: number, alpha: number): number {
  return normalizeDegrees(previous + angleDiff(previous, next) * alpha);
}

/**
 * Stops jitter when the phone is still: a new reading within `deadband`
 * degrees of the current target is treated as noise and the target stays put.
 * A real turn moves the target to the new reading.
 */
export function settleTarget(target: number, reading: number, deadband: number): number {
  return Math.abs(angleDiff(target, reading)) <= deadband ? target : reading;
}

/**
 * A rotation that never jumps: it follows `target` the short way from the
 * previous (unwrapped) rotation, so it can pass 360 and keep counting up.
 * Used for the CSS rotate, which would spin the long way round on a wrap.
 */
export function unwrapRotation(previous: number, target: number): number {
  return previous + angleDiff(normalizeDegrees(previous), target);
}

const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

export function compassPoint(heading: number): string {
  const index = Math.floor((normalizeDegrees(heading) + 22.5) / 45) % 8;
  return POINTS[index] ?? 'N';
}

/** Three digits with a degree sign, like 035°. */
export function formatHeading(heading: number): string {
  return `${String(Math.round(normalizeDegrees(heading)) % 360).padStart(3, '0')}°`;
}

const MAX_TILT = 30;
export const LEVEL_DEGREES = 5;

export interface Bubble {
  /** -1 (left) to 1 (right) on screen. */
  x: number;
  /** -1 (top) to 1 (bottom) on screen. */
  y: number;
  level: boolean;
}

/**
 * Spirit-level bubble from the device tilt: it drifts towards the raised side,
 * like a real bubble. `beta` is front-to-back tilt, `gamma` is left-to-right.
 */
export function tiltBubble(beta: number, gamma: number): Bubble {
  const b = Number.isFinite(beta) ? beta : 0;
  const g = Number.isFinite(gamma) ? gamma : 0;
  const clamp = (value: number): number => Math.max(-1, Math.min(1, value));
  return {
    x: clamp(-g / MAX_TILT),
    y: clamp(-b / MAX_TILT),
    level: Math.abs(b) <= LEVEL_DEGREES && Math.abs(g) <= LEVEL_DEGREES,
  };
}

/** iOS reports compass accuracy in degrees (negative when it has no reading). */
export const POOR_ACCURACY_DEGREES = 30;

export function needsCalibration(accuracy: number | undefined): boolean {
  if (accuracy === undefined || !Number.isFinite(accuracy)) return true;
  return accuracy < 0 || accuracy > POOR_ACCURACY_DEGREES;
}
