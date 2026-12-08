// Per-frame sound features used by the Listening Device.
import { powerSpectrum } from './fft.ts';

export const FRAME_SIZE = 2048;
export const HOP_SIZE = 1024;

/** Pitch is only looked for in this range (Hz). */
export const PITCH_MIN_HZ = 80;
export const PITCH_MAX_HZ = 4000;
/** A frame counts as "tonal" (a clear note, not noise) at or above this. */
export const TONAL_MIN = 0.4;

export interface FrameFeatures {
  /** Centre of the frame, in milliseconds from the start of the stream. */
  timeMs: number;
  /** Loudness in dB relative to full scale (0 is the loudest, about -100 is silence). */
  db: number;
  /** Strongest pitch in the frame (Hz). */
  peakHz: number;
  /** 0 (noise) to 1 (a pure note): power at the peak and its first harmonics, if the peak stands clear of its neighbours. */
  tonality: number;
  /** 0 (a note) to 1 (flat noise). */
  flatness: number;
  /** Where the sound's energy is centred (Hz). */
  centroidHz: number;
  /** Share of the energy below 250 Hz (a rumble). */
  lowShare: number;
}

const SILENT_DB = -100;

export function analyseFrame(samples: ArrayLike<number>, sampleRate: number, timeMs: number): FrameFeatures {
  const n = samples.length;
  let sum = 0;
  for (let i = 0; i < n; i += 1) sum += (samples[i] as number) ** 2;
  const rms = Math.sqrt(sum / n);
  const db = rms > 0 ? Math.max(SILENT_DB, 20 * Math.log10(rms)) : SILENT_DB;

  const power = powerSpectrum(samples);
  const binHz = sampleRate / n;
  const lo = Math.max(2, Math.ceil(PITCH_MIN_HZ / binHz));
  const hi = Math.min(power.length - 2, Math.floor(PITCH_MAX_HZ / binHz));
  const lowEnd = Math.floor(250 / binHz);

  let total = 0;
  let weighted = 0;
  let peakBin = lo;
  let logSum = 0;
  for (let k = lo; k <= hi; k += 1) {
    const p = power[k] as number;
    total += p;
    weighted += p * k * binHz;
    logSum += Math.log(p + 1e-20);
    if (p > (power[peakBin] as number)) peakBin = k;
  }
  let lowPower = 0;
  let allLow = 0;
  for (let k = 1; k <= hi; k += 1) {
    const p = power[k] as number;
    allLow += p;
    if (k <= lowEnd) lowPower += p;
  }

  if (total <= 0) {
    return { timeMs, db, peakHz: 0, tonality: 0, flatness: 1, centroidHz: 0, lowShare: 0 };
  }

  // Parabolic interpolation around the peak gives a pitch finer than one bin.
  const a = Math.log((power[peakBin - 1] as number) + 1e-20);
  const b = Math.log((power[peakBin] as number) + 1e-20);
  const c = Math.log((power[peakBin + 1] as number) + 1e-20);
  const denom = a - 2 * b + c;
  const offset = denom === 0 ? 0 : (0.5 * (a - c)) / denom;
  const peakHz = (peakBin + Math.max(-0.5, Math.min(0.5, offset))) * binHz;

  // How far the peak stands above the bins around it (not the whole band, which
  // a steeply falling rumble would fool): the median of the nearby bins.
  const near: number[] = [];
  for (let k = Math.max(1, peakBin - 16); k <= Math.min(power.length - 1, peakBin + 16); k += 1) {
    if (Math.abs(k - peakBin) > 3) near.push(power[k] as number);
  }
  near.sort((x, y) => x - y);
  const nearMedian = near.length > 0 ? (near[Math.floor(near.length / 2)] as number) : 0;
  const prominenceDb = 10 * Math.log10(((power[peakBin] as number) + 1e-20) / (nearMedian + 1e-20));
  // If more power sits just below the pitch range, the sound is a rumble that merely
  // reaches into the range (wind, handling noise), not a note.
  let belowRange = 0;
  for (let k = 1; k < lo; k += 1) belowRange = Math.max(belowRange, power[k] as number);
  const rumble = belowRange > (power[peakBin] as number);
  const standsOut = rumble ? 0 : Math.min(1, Math.max(0, (prominenceDb - 6) / 9));

  // Power at the peak and its 2nd and 3rd harmonics (+/- 3 bins each).
  let tonal = 0;
  for (const multiple of [1, 2, 3]) {
    const centre = Math.round(peakBin * multiple);
    for (let k = centre - 3; k <= centre + 3; k += 1) {
      if (k >= lo && k <= hi) tonal += power[k] as number;
    }
  }
  const bins = hi - lo + 1;
  const flatness = Math.exp(logSum / bins) / (total / bins);

  return {
    timeMs,
    db,
    peakHz,
    tonality: Math.min(1, tonal / total) * standsOut,
    flatness: Math.min(1, flatness),
    centroidHz: weighted / total,
    lowShare: allLow > 0 ? lowPower / allLow : 0,
  };
}

/** Splits a whole recording into overlapping frames (used by the tests and the fixture script). */
export function framesFromSamples(samples: Float32Array, sampleRate: number): FrameFeatures[] {
  const frames: FrameFeatures[] = [];
  for (let start = 0; start + FRAME_SIZE <= samples.length; start += HOP_SIZE) {
    const centreMs = ((start + FRAME_SIZE / 2) / sampleRate) * 1000;
    frames.push(analyseFrame(samples.subarray(start, start + FRAME_SIZE), sampleRate, centreMs));
  }
  return frames;
}
