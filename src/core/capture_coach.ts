// Coaches a steady, level hold for a photo of the ground (Track Scanner), and
// decides when the Habitat Camera may shoot. No hardware here: the screen feeds
// in orientation readings and plays whatever sounds the coach asks for.
//
// All the tuning numbers are the constants below, in one place.

/** Within this many degrees of flat counts as level. */
export const LEVEL_DEGREES = 8;
/** Turning slower than this (degrees per second) counts as still. */
export const STILL_DEG_PER_SEC = 8;
/** Level and still for this long locks on. */
export const STILL_HOLD_MS = 600;
/** No lock after this long gives up gently. */
export const TIMEOUT_MS = 20000;
/** Frame brightness below this (0-255) earns a "need more light" tip. */
export const DARK_LUMA = 40;
/** Beeps per second: slow when far from level, fast when level. */
export const BEEP_MIN_HZ = 1;
export const BEEP_MAX_HZ = 8;
/** A tilt this far or more gets the slowest beeps. */
export const TILT_FAR_DEGREES = 45;
/** The Habitat Camera waits this long for a steady hand, then shoots anyway. */
export const HABITAT_WAIT_MS = 1000;
export const COUNTDOWN_STEP_MS = 1000;

export type CoachState = 'idle' | 'armed' | 'coaching' | 'locked' | 'captured' | 'timedout';
export type Hint = 'none' | 'tilt' | 'still';

/** Orientation readings in degrees (beta: front-back tilt, gamma: left-right, alpha: compass turn). */
export interface CoachSample {
  timeMs: number;
  beta: number;
  gamma: number;
  alpha: number;
}

export interface CoachOutput {
  state: CoachState;
  hint: Hint;
  /** Beep rate in beats per second; 0 when not coaching. */
  beepHz: number;
  /** Angle away from flat, in degrees. */
  tiltDegrees: number;
  /** Turning speed in degrees per second (smoothed). */
  speed: number;
  /** 0 to 1: how far through the steady hold. */
  progress: number;
  /** True when the picture is dark. This is a tip, never a blocker. */
  dark: boolean;
}

const RAD = Math.PI / 180;
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const finite = (v: number): number => (Number.isFinite(v) ? v : 0);

/** The angle between the phone's screen and flat, from beta and gamma. */
export function tiltFromFlat(beta: number, gamma: number): number {
  if (!Number.isFinite(beta) || !Number.isFinite(gamma)) return 180;
  const c = Math.cos(beta * RAD) * Math.cos(gamma * RAD);
  return Math.acos(Math.min(1, Math.max(-1, c))) / RAD;
}

/** Beeps per second for a tilt: the closer to level, the faster. Never slower for a smaller tilt error. */
export function beepRate(tiltDegrees: number): number {
  return BEEP_MIN_HZ + (BEEP_MAX_HZ - BEEP_MIN_HZ) * (1 - clamp01(finite(tiltDegrees) / TILT_FAR_DEGREES));
}

/** Shortest turn between two compass angles, in degrees. */
function turn(from: number, to: number): number {
  const d = (((to - from) % 360) + 540) % 360 - 180;
  return d;
}

/** How fast the phone is turning (degrees per second), smoothed so one noisy reading cannot decide it. */
export class SpeedMeter {
  private last: CoachSample | null = null;
  private smoothed = 0;

  reset(): void {
    this.last = null;
    this.smoothed = 0;
  }

  get speed(): number {
    return this.smoothed;
  }

  update(sample: CoachSample): number {
    const previous = this.last;
    this.last = sample;
    if (previous) {
      const dt = (sample.timeMs - previous.timeMs) / 1000;
      if (dt > 0) {
        const raw =
          Math.hypot(
            finite(sample.beta - previous.beta),
            finite(sample.gamma - previous.gamma),
            finite(turn(finite(previous.alpha), finite(sample.alpha))),
          ) / dt;
        this.smoothed = this.smoothed * 0.5 + raw * 0.5;
      }
    }
    return this.smoothed;
  }
}

export class CaptureCoach {
  private state: CoachState = 'idle';
  private armedAt = 0;
  private heldMs = 0;
  private readonly meter = new SpeedMeter();
  private lastTime: number | null = null;
  private speed = 0;
  private tilt = 180;
  private dark = false;

  arm(nowMs: number): void {
    this.state = 'armed';
    this.armedAt = nowMs;
    this.heldMs = 0;
    this.meter.reset();
    this.lastTime = null;
    this.speed = 0;
    this.tilt = 180;
  }

  reset(): void {
    this.state = 'idle';
    this.heldMs = 0;
    this.meter.reset();
    this.lastTime = null;
  }

  /** Call once the photo has been taken. */
  markCaptured(): void {
    if (this.state === 'locked') this.state = 'captured';
  }

  get current(): CoachState {
    return this.state;
  }

  /** Feed one reading (about 30-60 a second) and the picture's brightness if known. */
  update(sample: CoachSample, luma?: number): CoachOutput {
    if (luma !== undefined && Number.isFinite(luma)) this.dark = luma < DARK_LUMA;
    if (this.state === 'armed' || this.state === 'coaching') {
      if (sample.timeMs - this.armedAt >= TIMEOUT_MS) {
        this.state = 'timedout';
      } else {
        this.state = 'coaching';
        this.step(sample);
      }
    }
    return this.output();
  }

  private step(sample: CoachSample): void {
    this.tilt = tiltFromFlat(sample.beta, sample.gamma);
    const before = this.lastTime;
    this.lastTime = sample.timeMs;
    this.speed = this.meter.update(sample);
    if (before === null) return; // the first reading only sets the starting point
    const dt = (sample.timeMs - before) / 1000;
    if (dt <= 0) return;
    const level = this.tilt <= LEVEL_DEGREES;
    const still = this.speed <= STILL_DEG_PER_SEC;
    this.heldMs = level && still ? this.heldMs + dt * 1000 : 0;
    if (this.heldMs >= STILL_HOLD_MS) this.state = 'locked';
  }

  private output(): CoachOutput {
    const coaching = this.state === 'coaching' || this.state === 'armed';
    const level = this.tilt <= LEVEL_DEGREES;
    const still = this.speed <= STILL_DEG_PER_SEC;
    return {
      state: this.state,
      hint: !coaching ? 'none' : !level ? 'tilt' : !still ? 'still' : 'none',
      beepHz: coaching ? beepRate(this.tilt) : 0,
      tiltDegrees: this.tilt,
      speed: this.speed,
      progress: this.state === 'locked' || this.state === 'captured' ? 1 : clamp01(this.heldMs / STILL_HOLD_MS),
      dark: this.dark,
    };
  }
}

/** The Habitat Camera shoots once the phone is still, or after waiting HABITAT_WAIT_MS anyway. */
export function habitatMayShoot(speedDegPerSec: number, waitedMs: number): boolean {
  return waitedMs >= HABITAT_WAIT_MS || (Number.isFinite(speedDegPerSec) && speedDegPerSec <= STILL_DEG_PER_SEC);
}

/** The 3-2-1 countdown: which number to show and whether to beep at this moment. */
export function countdownAt(elapsedMs: number): { number: 3 | 2 | 1 | 0; step: number } {
  const step = Math.max(0, Math.floor(finite(elapsedMs) / COUNTDOWN_STEP_MS));
  return { number: step >= 3 ? 0 : ((3 - step) as 3 | 2 | 1), step };
}
