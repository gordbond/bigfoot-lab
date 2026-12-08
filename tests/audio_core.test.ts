import { describe, expect, it } from 'vitest';
import { FRAME_SIZE, HOP_SIZE, TONAL_MIN, analyseFrame, framesFromSamples } from '../src/core/audio_features';
import { fft, hann, isPowerOfTwo, powerSpectrum } from '../src/core/fft';
import { FrameStream } from '../src/core/stream';
import { SAMPLE_RATE, bed, rng } from './synth';

function tone(hz: number, seconds: number, amp = 0.3, rate = SAMPLE_RATE): Float32Array {
  const out = new Float32Array(Math.round(seconds * rate));
  for (let i = 0; i < out.length; i += 1) out[i] = amp * Math.sin((2 * Math.PI * hz * i) / rate);
  return out;
}

describe('fft', () => {
  it('knows powers of two', () => {
    expect(isPowerOfTwo(2048)).toBe(true);
    expect(isPowerOfTwo(1000)).toBe(false);
    expect(isPowerOfTwo(1)).toBe(false);
    expect(isPowerOfTwo(0)).toBe(false);
  });

  it('puts a sine in the right bin', () => {
    const n = 2048;
    const bin = 100;
    const frame = new Float32Array(n);
    for (let i = 0; i < n; i += 1) frame[i] = Math.sin((2 * Math.PI * bin * i) / n);
    const power = powerSpectrum(frame);
    const peak = power.indexOf(Math.max(...power));
    expect(peak).toBe(bin);
  });

  it('spreads an impulse evenly over all bins', () => {
    const re = new Float64Array(256);
    const im = new Float64Array(256);
    re[0] = 1;
    fft(re, im);
    for (let k = 0; k < 256; k += 1) {
      expect(re[k]).toBeCloseTo(1, 9);
      expect(im[k]).toBeCloseTo(0, 9);
    }
  });

  it('matches a slow direct DFT', () => {
    const n = 64;
    const rand = rng(5);
    const input = Array.from({ length: n }, () => rand() - 0.5);
    const re = Float64Array.from(input);
    const im = new Float64Array(n);
    fft(re, im);
    for (const k of [0, 1, 7, 20, 32, 63]) {
      let dr = 0;
      let di = 0;
      for (let t = 0; t < n; t += 1) {
        dr += (input[t] as number) * Math.cos((2 * Math.PI * k * t) / n);
        di -= (input[t] as number) * Math.sin((2 * Math.PI * k * t) / n);
      }
      expect(re[k]).toBeCloseTo(dr, 8);
      expect(im[k]).toBeCloseTo(di, 8);
    }
  });

  it('refuses a length that is not a power of two', () => {
    expect(() => fft(new Float64Array(100), new Float64Array(100))).toThrow();
  });

  it('has a Hann window that is zero at the ends and one in the middle', () => {
    const w = hann(1024);
    expect(w[0]).toBeCloseTo(0, 9);
    expect(w[512]).toBeCloseTo(1, 2);
  });
});

describe('analyseFrame', () => {
  it('finds the pitch and calls a pure tone tonal', () => {
    const f = analyseFrame(tone(440, 0.1).subarray(0, FRAME_SIZE), SAMPLE_RATE, 0);
    expect(f.peakHz).toBeGreaterThan(435);
    expect(f.peakHz).toBeLessThan(445);
    expect(f.tonality).toBeGreaterThan(0.8);
    expect(f.flatness).toBeLessThan(0.1);
  });

  it('calls noise not tonal and flat', () => {
    const f = analyseFrame(bed(0.1, 0.1, 3).subarray(0, FRAME_SIZE), SAMPLE_RATE, 0);
    expect(f.tonality).toBeLessThan(TONAL_MIN);
    expect(f.flatness).toBeGreaterThan(0.3);
  });

  it('measures loudness in dBFS, and silence as very low', () => {
    expect(analyseFrame(tone(440, 0.1, 1).subarray(0, FRAME_SIZE), SAMPLE_RATE, 0).db).toBeCloseTo(-3, 0);
    expect(analyseFrame(new Float32Array(FRAME_SIZE), SAMPLE_RATE, 0).db).toBe(-100);
  });

  it('gives a rumble a high low-share and a whistle a low one', () => {
    expect(analyseFrame(tone(60, 0.1).subarray(0, FRAME_SIZE), SAMPLE_RATE, 0).lowShare).toBeGreaterThan(0.8);
    expect(analyseFrame(tone(1500, 0.1).subarray(0, FRAME_SIZE), SAMPLE_RATE, 0).lowShare).toBeLessThan(0.1);
  });

  it('copes with all zeros', () => {
    const f = analyseFrame(new Float32Array(FRAME_SIZE), SAMPLE_RATE, 5);
    expect(f.tonality).toBe(0);
    expect(f.timeMs).toBe(5);
  });
});

describe('framesFromSamples and FrameStream', () => {
  it('makes one frame per hop and times them at their centres', () => {
    const samples = tone(440, 1);
    const frames = framesFromSamples(samples, SAMPLE_RATE);
    expect(frames).toHaveLength(Math.floor((samples.length - FRAME_SIZE) / HOP_SIZE) + 1);
    expect(frames[0]?.timeMs).toBeCloseTo(((FRAME_SIZE / 2) / SAMPLE_RATE) * 1000, 6);
    expect((frames[1]?.timeMs ?? 0) - (frames[0]?.timeMs ?? 0)).toBeCloseTo((HOP_SIZE / SAMPLE_RATE) * 1000, 6);
  });

  it('the live stream gives the same frames however the samples are chunked', () => {
    const samples = tone(300, 1);
    const reference = framesFromSamples(samples, SAMPLE_RATE);
    for (const chunk of [128, 1000, 2048, 5000]) {
      const got: number[] = [];
      const stream = new FrameStream(SAMPLE_RATE, (f) => got.push(f.peakHz));
      for (let i = 0; i < samples.length; i += chunk) stream.push(samples.subarray(i, i + chunk));
      expect(got.length, `chunk ${chunk}`).toBe(reference.length);
      got.forEach((hz, i) => expect(hz).toBeCloseTo(reference[i]?.peakHz ?? -1, 6));
    }
  });
});
