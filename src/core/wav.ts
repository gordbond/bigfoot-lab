// 16-bit mono WAV files for saved listening clips, and the resampling to get there.

/** Averages down (or linearly interpolates up) to `toRate`. */
export function resample(samples: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate || samples.length === 0) return samples.slice();
  const ratio = fromRate / toRate;
  const length = Math.max(1, Math.floor(samples.length / ratio));
  const out = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    const start = i * ratio;
    const end = Math.min(samples.length, start + ratio);
    if (ratio > 1) {
      // Box filter over the source samples this output sample covers.
      let sum = 0;
      let count = 0;
      for (let j = Math.floor(start); j < end; j += 1) {
        sum += samples[j] as number;
        count += 1;
      }
      out[i] = count > 0 ? sum / count : 0;
    } else {
      const j = Math.floor(start);
      const t = start - j;
      const a = samples[j] as number;
      const b = (samples[Math.min(j + 1, samples.length - 1)] as number) ?? a;
      out[i] = a + (b - a) * t;
    }
  }
  return out;
}

/** A complete .wav file: 44-byte header and 16-bit little-endian samples, clipped to [-1, 1]. */
export function encodeWav16(samples: Float32Array, sampleRate: number): Uint8Array<ArrayBuffer> {
  const dataBytes = samples.length * 2;
  const out = new Uint8Array(new ArrayBuffer(44 + dataBytes));
  const view = new DataView(out.buffer);
  const text = (offset: number, value: string): void => {
    for (let i = 0; i < value.length; i += 1) view.setUint8(offset + i, value.charCodeAt(i));
  };
  text(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, dataBytes, true);
  for (let i = 0; i < samples.length; i += 1) {
    const value = Number.isFinite(samples[i] as number) ? Math.max(-1, Math.min(1, samples[i] as number)) : 0;
    view.setInt16(44 + i * 2, Math.round(value < 0 ? value * 0x8000 : value * 0x7fff), true);
  }
  return out;
}
