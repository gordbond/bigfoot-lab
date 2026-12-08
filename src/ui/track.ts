import { toGray } from '../core/focus_score';
import { enhanceToRgba } from '../core/image_enhance';
import { clockFromIso, isQuotaError, stepIndex } from '../core/notes';
import { formatPercent, verdictText } from '../core/probability';
import { analyseTrack, trackSpeech, type Point, type TrackResult } from '../core/track_analysis';
import { getPrint, printKeys, savePrint, type StoredPrint } from '../platform/prints';
import { canSpeak, speak, stopSpeaking } from '../platform/speech';
import { captureScreen, type ShotContext } from './capture';
import { el } from './dom';
import { arrowIcon } from './icons';
import type { App } from './screens';

const ANALYSIS_SIDE = 640;
const SWEEP_MS = 2600;

type Step = 'toe' | 'heel' | 'coin1' | 'coin2';
const STEPS: Step[] = ['toe', 'heel', 'coin1', 'coin2'];
const PROMPT: Record<Step, string> = {
  toe: 'TAP THE TOES',
  heel: 'TAP THE HEEL',
  coin1: 'PUT A COIN BY THE PRINT. TAP ONE EDGE OF IT',
  coin2: 'TAP THE OTHER EDGE OF THE COIN',
};

export function trackScreen(app: App): HTMLElement {
  const printsButton = el('button', 'lab-btn dim', 'MY PRINTS');
  printsButton.type = 'button';
  printsButton.hidden = true;
  printsButton.addEventListener('click', () => app.go('prints'));
  const refreshPrintsButton = (): void => {
    printKeys()
      .then((keys) => {
        printsButton.textContent = `MY PRINTS (${keys.length})`;
        printsButton.hidden = keys.length === 0;
      })
      .catch((err: unknown) => console.error(err));
  };
  refreshPrintsButton();
  return captureScreen(app, 'track', { surfaces: true, extraStart: [printsButton], onShot: (context) => runTrackFlow(app, context, refreshPrintsButton) });
}

function runTrackFlow(app: App, ctx: ShotContext, refreshPrints: () => void): void {
  const surface = ctx.surface ?? 'dirt';
  const flow = el('div', 'lab-screen lab-plain lab-track');
  ctx.host.append(flow);
  app.onLeave(() => stopSpeaking());

  // The photo, scaled down for the analysis, and the enhanced version for the screen.
  const scale = Math.min(1, ANALYSIS_SIDE / Math.max(ctx.shot.canvas.width, ctx.shot.canvas.height));
  const width = Math.max(1, Math.round(ctx.shot.canvas.width * scale));
  const height = Math.max(1, Math.round(ctx.shot.canvas.height * scale));
  const small = document.createElement('canvas');
  small.width = width;
  small.height = height;
  const smallCtx = small.getContext('2d');
  smallCtx?.drawImage(ctx.shot.canvas, 0, 0, width, height);
  const pixels = smallCtx?.getImageData(0, 0, width, height);
  const gray = pixels ? toGray(pixels.data, width, height) : new Float32Array(width * height);
  const enhanced = document.createElement('canvas');
  enhanced.width = width;
  enhanced.height = height;
  if (pixels) {
    const rgba = enhanceToRgba(gray, width, height);
    enhanced.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
  }

  const close = el('button', 'lab-close', 'X');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close');
  close.addEventListener('click', () => app.go('home'));
  const bar = el('div', 'lab-bar lab-bar-orange');
  bar.append(el('span', 'lab-bar-title', `${surface.toUpperCase()} TRACK`), close);
  flow.append(bar);

  const taps: Point[] = [];
  let coinSkipped = false;
  let showEnhanced = true;

  // ---- marking view ----
  const marking = el('div', 'lab-track-mark');
  const prompt = el('div', 'lab-track-prompt');
  const wrap = el('div', 'lab-track-board');
  const board = el('canvas', 'lab-track-canvas');
  board.width = width;
  board.height = height;
  const sweep = el('div', 'lab-track-sweep');
  sweep.hidden = true;
  wrap.append(board, sweep);
  const controls = el('div', 'lab-track-controls');
  const undo = el('button', 'lab-btn dim lab-small-btn', 'UNDO');
  const noCoin = el('button', 'lab-btn dim lab-small-btn', 'NO COIN');
  const view = el('button', 'lab-btn dim lab-small-btn', 'SHOW PHOTO');
  for (const b of [undo, noCoin, view]) b.type = 'button';
  controls.append(undo, noCoin, view);
  marking.append(prompt, wrap, controls);
  flow.append(marking);

  const stepNow = (): Step | null => {
    if (taps.length >= 4 || (coinSkipped && taps.length >= 2)) return null;
    return STEPS[taps.length] ?? null;
  };

  const draw = (): void => {
    const g = board.getContext('2d');
    if (!g) return;
    g.drawImage(showEnhanced ? enhanced : small, 0, 0);
    const r = Math.max(7, width / 55);
    g.lineWidth = Math.max(2, width / 220);
    const dot = (p: Point, colour: string, label: string): void => {
      g.strokeStyle = colour;
      g.beginPath();
      g.arc(p.x, p.y, r, 0, Math.PI * 2);
      g.moveTo(p.x - r * 1.6, p.y);
      g.lineTo(p.x + r * 1.6, p.y);
      g.moveTo(p.x, p.y - r * 1.6);
      g.lineTo(p.x, p.y + r * 1.6);
      g.stroke();
      g.fillStyle = colour;
      g.font = `${Math.round(r * 1.8)}px monospace`;
      g.fillText(label, p.x + r * 1.2, p.y - r * 1.2);
    };
    const line = (a: Point, b: Point, colour: string): void => {
      g.strokeStyle = colour;
      g.beginPath();
      g.moveTo(a.x, a.y);
      g.lineTo(b.x, b.y);
      g.stroke();
    };
    const [toe, heel, c1, c2] = taps;
    if (toe && heel) line(toe, heel, '#f5a623');
    if (c1 && c2) line(c1, c2, '#4fc3d9');
    if (toe) dot(toe, '#f5a623', 'T');
    if (heel) dot(heel, '#f5a623', 'H');
    if (c1) dot(c1, '#4fc3d9', 'C');
    if (c2) dot(c2, '#4fc3d9', 'C');
  };

  const refresh = (): void => {
    const step = stepNow();
    prompt.textContent = step ? PROMPT[step] : 'SCANNING...';
    undo.disabled = taps.length === 0 && !coinSkipped;
    noCoin.hidden = step !== 'coin1';
    view.textContent = showEnhanced ? 'SHOW PHOTO' : 'SHOW ENHANCED';
    draw();
  };

  board.addEventListener('pointerup', (event) => {
    if (!stepNow()) return;
    const rect = board.getBoundingClientRect();
    taps.push({ x: ((event.clientX - rect.left) * width) / rect.width, y: ((event.clientY - rect.top) * height) / rect.height });
    refresh();
    if (!stepNow()) void scan();
  });
  undo.addEventListener('click', () => {
    if (coinSkipped) coinSkipped = false;
    else taps.pop();
    refresh();
  });
  noCoin.addEventListener('click', () => {
    coinSkipped = true;
    refresh();
    void scan();
  });
  view.addEventListener('click', () => {
    showEnhanced = !showEnhanced;
    refresh();
  });

  // ---- scanning and the result ----
  const scan = async (): Promise<void> => {
    const [toe, heel, c1, c2] = taps;
    if (!toe || !heel) return;
    const coin = !coinSkipped && c1 && c2 ? { a: c1, b: c2 } : undefined;
    const result = analyseTrack({
      gray,
      width,
      height,
      surface,
      toe,
      heel,
      coin,
      footLengthCm: app.settings.footLengthCm,
      sharpness: ctx.shot.sharpness,
    });
    undo.disabled = true;
    noCoin.hidden = true;
    sweep.hidden = false;
    await new Promise((resolve) => setTimeout(resolve, SWEEP_MS));
    sweep.hidden = true;
    showResult(result);
  };

  const showResult = (result: TrackResult): void => {
    marking.hidden = true;
    const out = el('div', 'lab-track-result');
    const percent = el('div', 'lab-track-percent', formatPercent(result.percent));
    if (result.percent >= 45) percent.classList.add('lab-hit');
    const verdict = el('div', 'lab-track-verdict', verdictText(result.percent));
    const size = el('div', 'lab-track-size', result.feet !== null ? `${result.feet.toFixed(1)} OF YOUR FEET LONG` : '');
    const reasons = el('ul', 'lab-reasons lab-track-reasons');
    reasons.append(...result.reasons.map((reason, i) => el('li', result.marks[i] === '?' ? 'doubt' : undefined, reason)));
    const notes = el('p', 'lab-track-notes', result.notes.join('. '));
    const message = el('p', 'lab-cap-msg');
    message.setAttribute('role', 'alert');

    const hear = el('button', 'lab-btn dim', 'HEAR IT');
    hear.type = 'button';
    hear.hidden = !canSpeak();
    hear.addEventListener('click', () => speak(trackSpeech(result)));
    const save = el('button', 'lab-btn green', 'SAVE PHOTO');
    save.type = 'button';
    save.addEventListener('click', () => {
      save.disabled = true;
      ctx.shot.canvas.toBlob((blob) => {
        if (!blob) {
          message.textContent = 'COULD NOT MAKE THE PHOTO TO SAVE.';
          save.disabled = false;
          return;
        }
        savePrint(blob, { surface, percent: result.percent, lengthCm: result.lengthCm })
          .then((id) => {
            message.textContent = id ? '' : 'THE PRINT BOX IS FULL.';
            save.textContent = id ? 'SAVED!' : 'BOX FULL';
            refreshPrints();
          })
          .catch((err: unknown) => {
            save.disabled = false;
            message.textContent = isQuotaError(err) ? 'NO ROOM LEFT TO SAVE.' : `COULD NOT SAVE: ${err instanceof Error ? err.message : String(err)}`;
          });
      }, 'image/jpeg', 0.9);
    });
    const again = el('button', 'lab-btn dim', 'SCAN AGAIN');
    again.type = 'button';
    again.addEventListener('click', () => {
      stopSpeaking();
      flow.remove();
      ctx.again();
    });
    const back = el('button', 'lab-btn dim', 'BACK');
    back.type = 'button';
    back.addEventListener('click', () => app.go('home'));
    out.append(percent, verdict, size, reasons, notes, message, hear, save, again, back);
    flow.append(out);
    // It may be blocked until he has tapped something, which is why there is a HEAR IT button.
    speak(trackSpeech(result));
  };

  refresh();
}

/** Saved prints, one at a time, with older/newer arrows. */
export function printsScreen(app: App): HTMLElement {
  const screen = el('div', 'lab-screen lab-plain lab-prints');
  const close = el('button', 'lab-close', 'X');
  close.type = 'button';
  close.setAttribute('aria-label', 'Back');
  close.addEventListener('click', () => app.go('track'));
  const count = el('span', 'lab-notes-count', '');
  const bar = el('div', 'lab-bar lab-bar-orange');
  bar.append(el('span', 'lab-bar-title', 'MY PRINTS'), count, close);
  const photo = el('img', 'lab-cap-photo lab-prints-photo');
  photo.alt = 'A saved print';
  const info = el('div', 'lab-track-size');
  const older = el('button', 'lab-step');
  older.type = 'button';
  older.setAttribute('aria-label', 'Older print');
  older.append(arrowIcon('left'));
  const newer = el('button', 'lab-step');
  newer.type = 'button';
  newer.setAttribute('aria-label', 'Newer print');
  newer.append(arrowIcon('right'));
  const controls = el('div', 'lab-last-controls');
  controls.append(older, newer);
  const message = el('p', 'lab-cap-msg');
  screen.append(bar, photo, info, controls, message);

  let keys: string[] = [];
  let index = 0;
  let url = '';

  const show = async (): Promise<void> => {
    count.textContent = `${keys.length} ${keys.length === 1 ? 'PRINT' : 'PRINTS'}`;
    older.disabled = index <= 0;
    newer.disabled = index >= keys.length - 1;
    const found: StoredPrint | null = keys.length > 0 ? await getPrint(keys[index] ?? '') : null;
    if (url) URL.revokeObjectURL(url);
    url = '';
    if (!found) {
      photo.removeAttribute('src');
      info.textContent = 'NO SAVED PRINTS YET';
      return;
    }
    url = URL.createObjectURL(found.blob);
    photo.src = url;
    info.textContent = `${clockFromIso(found.createdAt)} · ${found.surface.toUpperCase()} · ${found.percent}%${found.lengthCm !== null ? ` · ${Math.round(found.lengthCm)} CM` : ''}`;
  };
  const step = (delta: number): void => {
    const next = stepIndex(index, delta, keys.length);
    if (next === index) return;
    index = next;
    show().catch((err: unknown) => {
      message.textContent = String(err);
    });
  };
  older.addEventListener('click', () => step(-1));
  newer.addEventListener('click', () => step(1));
  app.onLeave(() => {
    if (url) URL.revokeObjectURL(url);
  });

  printKeys()
    .then((found) => {
      keys = found;
      index = Math.max(0, keys.length - 1);
      return show();
    })
    .catch((err: unknown) => {
      message.textContent = `COULD NOT OPEN YOUR PRINTS: ${err instanceof Error ? err.message : String(err)}`;
    });
  return screen;
}
