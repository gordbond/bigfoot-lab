// Turns the live sample stream into frames.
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
