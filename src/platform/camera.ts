// The back camera for the Track Scanner and Habitat Camera.
import { laplacianVariance, meanBrightness, sharpestIndex, toGray } from '../core/focus_score';

export interface Camera {
  /** Releases the camera. Safe to call more than once. */
  stop(): void;
}

export async function startCamera(video: HTMLVideoElement): Promise<Camera> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('This device has no camera');
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
    audio: false,
  });
  const stop = (): void => {
    stream.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
  };
  try {
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    await video.play();
  } catch (err) {
    stop();
    throw err;
  }
  return { stop };
}

function canvasOf(video: HTMLVideoElement, maxSide: number): HTMLCanvasElement {
  const scale = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
  // The browser turns the picture the right way up for how the phone is held.
  canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function grayOf(canvas: HTMLCanvasElement): Float32Array {
  const ctx = canvas.getContext('2d');
  if (!ctx) return new Float32Array(0);
  return toGray(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
}

/** Average brightness (0-255) of what the camera sees now, from a tiny copy of the picture. */
export function currentBrightness(video: HTMLVideoElement): number {
  if (video.videoWidth === 0) return 128;
  return meanBrightness(grayOf(canvasOf(video, 48)));
}

export interface Shot {
  canvas: HTMLCanvasElement;
  /** Laplacian-variance sharpness of the chosen frame (higher is sharper). */
  sharpness: number;
  /** Average brightness, 0-255. */
  brightness: number;
}

const SCORE_SIDE = 480;
const MAX_SIDE = 1600;
const FRAME_GAP_MS = 100;

/** Takes `frames` pictures a moment apart and keeps the sharpest. */
export async function captureBest(video: HTMLVideoElement, frames = 3): Promise<Shot> {
  const candidates: { canvas: HTMLCanvasElement; sharpness: number; brightness: number }[] = [];
  for (let i = 0; i < frames; i += 1) {
    if (i > 0) await new Promise((resolve) => setTimeout(resolve, FRAME_GAP_MS));
    const canvas = canvasOf(video, MAX_SIDE);
    const small = canvasOf(video, SCORE_SIDE);
    const gray = grayOf(small);
    candidates.push({ canvas, sharpness: laplacianVariance(gray, small.width, small.height), brightness: meanBrightness(gray) });
  }
  return candidates[sharpestIndex(candidates.map((c) => c.sharpness))] as Shot;
}
