import { describe, expect, it } from 'vitest';
import { FRAME_SIZE, HOP_SIZE, TONAL_MIN, analyseFrame, framesFromSamples } from '../src/core/audio_features';
import { fft, hann, isPowerOfTwo, powerSpectrum } from '../src/core/fft';
import { FrameStream, SampleRing } from '../src/core/stream';
import { encodeWav16, resample } from '../src/core/wav';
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

describe('SampleRing', () => {
  it('returns the samples for a time span', () => {
    const ring = new SampleRing(1000, 10);
    ring.push(Float32Array.from({ length: 3000 }, (_, i) => i));
    const out = ring.slice(1000, 1010);
    expect(Array.from(out)).toEqual(Array.from({ length: 10 }, (_, i) => 1000 + i));
  });

  it('forgets old samples and never invents any', () => {
    const ring = new SampleRing(1000, 2); // keeps 2000 samples
    ring.push(Float32Array.from({ length: 5000 }, (_, i) => i));
    const out = ring.slice(0, 10000);
    expect(out).toHaveLength(2000);
    expect(out[0]).toBe(3000);
    expect(out[1999]).toBe(4999);
    expect(ring.slice(100, 200)).toHaveLength(0);
    expect(ring.slice(4000, 4000)).toHaveLength(0);
  });

  it('wraps around correctly when pushed in pieces', () => {
    const ring = new SampleRing(1000, 1);
    for (let i = 0; i < 7; i += 1) ring.push(Float32Array.from({ length: 300 }, (_, j) => i * 300 + j));
    const out = ring.slice(1100, 2100);
    expect(out[0]).toBe(1100);
    expect(out[out.length - 1]).toBe(2099);
  });
});

describe('wav', () => {
  it('writes a valid 16-bit mono header', () => {
    const wav = encodeWav16(new Float32Array(100), 16000);
    const view = new DataView(wav.buffer);
    const text = (o: number): string => String.fromCharCode(...wav.subarray(o, o + 4));
    expect(wav.length).toBe(44 + 200);
    expect(text(0)).toBe('RIFF');
    expect(text(8)).toBe('WAVE');
    expect(text(12)).toBe('fmt ');
    expect(text(36)).toBe('data');
    expect(view.getUint32(4, true)).toBe(wav.length - 8);
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(16000);
    expect(view.getUint32(28, true)).toBe(32000);
    expect(view.getUint16(34, true)).toBe(16);
    expect(view.getUint32(40, true)).toBe(200);
  });

  it('clips out-of-range and bad samples instead of wrapping', () => {
    const view = new DataView(encodeWav16(Float32Array.from([2, -2, NaN, 0.5, -0.5]), 8000).buffer);
    expect(view.getInt16(44, true)).toBe(32767);
    expect(view.getInt16(46, true)).toBe(-32768);
    expect(view.getInt16(48, true)).toBe(0);
    expect(view.getInt16(50, true)).toBe(16384);
    expect(view.getInt16(52, true)).toBe(-16384);
  });

  it('resamples to the right length and keeps a tone at the right pitch', () => {
    const out = resample(tone(440, 1), 44100, 16000);
    expect(out.length).toBe(16000);
    const f = analyseFrame(out.subarray(0, FRAME_SIZE), 16000, 0);
    expect(f.peakHz).toBeGreaterThan(430);
    expect(f.peakHz).toBeLessThan(450);
  });

  it('returns a copy when the rates match and copes with empty input', () => {
    const input = Float32Array.from([1, 2, 3]);
    const out = resample(input, 16000, 16000);
    expect(Array.from(out)).toEqual([1, 2, 3]);
    expect(out).not.toBe(input);
    expect(resample(new Float32Array(0), 48000, 16000)).toHaveLength(0);
  });
});
