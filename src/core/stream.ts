// Turns the live sample stream into frames, and remembers the last few seconds
// of sound so a clip can be cut out afterwards.
import { analyseFrame, FRAME_SIZE, HOP_SIZE, type FrameFeatures } from './audio_features.ts';

/** Collects samples and emits a frame every HOP_SIZE samples once FRAME_SIZE are available. */
export class FrameStream {
  private readonly window = new Float32Array(FRAME_SIZE);
  private filled = 0;
  private consumed = 0;

  constructor(
    private readonly sampleRate: number,
    private readonly onFrame: (frame: FrameFeatures) => void,
  ) {}

  push(samples: Float32Array): void {
    for (let i = 0; i < samples.length; i += 1) {
      this.window[this.filled] = samples[i] as number;
      this.filled += 1;
      if (this.filled === FRAME_SIZE) {
        const centreMs = ((this.consumed + FRAME_SIZE / 2) / this.sampleRate) * 1000;
        this.onFrame(analyseFrame(this.window, this.sampleRate, centreMs));
        this.window.copyWithin(0, HOP_SIZE);
        this.filled = FRAME_SIZE - HOP_SIZE;
        this.consumed += HOP_SIZE;
      }
    }
  }
}

/** The most recent `seconds` of samples, addressable by stream time in milliseconds. */
export class SampleRing {
  private readonly buffer: Float32Array;
  private total = 0;

  constructor(
    private readonly sampleRate: number,
    seconds: number,
  ) {
    this.buffer = new Float32Array(Math.ceil(sampleRate * seconds));
  }

  push(samples: Float32Array): void {
    const size = this.buffer.length;
    for (let i = 0; i < samples.length; i += 1) {
      this.buffer[(this.total + i) % size] = samples[i] as number;
    }
    this.total += samples.length;
  }

  /** Samples from `startMs` to `endMs`, cut down to what is still remembered. */
  slice(startMs: number, endMs: number): Float32Array {
    const oldest = Math.max(0, this.total - this.buffer.length);
    const from = Math.max(oldest, Math.floor((startMs / 1000) * this.sampleRate));
    const to = Math.min(this.total, Math.ceil((endMs / 1000) * this.sampleRate));
    if (to <= from) return new Float32Array(0);
    const out = new Float32Array(to - from);
    for (let i = 0; i < out.length; i += 1) out[i] = this.buffer[(from + i) % this.buffer.length] as number;
    return out;
  }
}
