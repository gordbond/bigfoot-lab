import { type FrameFeatures } from '../core/audio_features';
import { EventDetector, SAVE_PERCENT, type EventScore } from '../core/listener';
import { isPermissionError, isQuotaError } from '../core/notes';
import { formatPercent, verdictText } from '../core/probability';
import { FrameStream, SampleRing } from '../core/stream';
import { encodeWav16, resample } from '../core/wav';
import { pushLevel } from '../core/waveform';
import { saveClip } from '../platform/clips';
import { startListening, type Listening } from '../platform/listening';
import { el } from './dom';
import type { App } from './screens';

const RING_SECONDS = 20;
const PRE_ROLL_MS = 1000;
const POST_ROLL_MS = 300;
const MIN_SAVE_GAP_MS = 10000;
const HOLD_RESULT_MS = 15000;
const LIVE_EVERY_FRAMES = 20;
const CLIP_RATE = 16000;
const BAR_WIDTH = 5;
const BAR_GAP = 2;
const COLUMN_PX = 2;
const SPEC_ROWS = 40;

function barsFromDb(db: number): number {
  return Math.min(1, Math.max(0, (db + 70) / 60));
}

export function listenScreen(app: App): HTMLElement {
  const screen = el('div', 'lab-screen lab-plain lab-listen');
  const armed = el('span', 'lab-armed', 'ARMED');
  armed.hidden = true;
  const close = el('button', 'lab-close', 'X');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close');
  close.addEventListener('click', () => app.go('home'));
  const bar = el('div', 'lab-bar lab-bar-cyan');
  bar.append(el('span', 'lab-bar-title', 'LISTENING DEVICE'), armed, close);

  const spec = el('canvas', 'lab-spec');
  const wave = el('canvas', 'lab-wave2');

  const radar = el('div', 'lab-radar');
  radar.append(el('div', 'lab-sweep'));
  const percent = el('div', 'lab-dial-percent', '--');
  const label = el('div', 'lab-dial-label', 'READY');
  const verdict = el('div', 'lab-dial-verdict', '');
  const dial = el('div', 'lab-dial-text');
  dial.append(percent, label, verdict);
  const middle = el('div', 'lab-listen-mid');
  middle.append(radar, dial);

  const reasons = el('ul', 'lab-reasons');
  const chip = el('div', 'lab-clip-chip', 'CLIP SAVED');
  chip.hidden = true;
  const message = el('p', 'lab-listen-msg');
  message.setAttribute('role', 'alert');
  const toggle = el('button', 'lab-btn green lab-listen-btn', 'START LISTENING');
  toggle.type = 'button';

  screen.append(bar, spec, wave, middle, reasons, chip, message, toggle);

  // ---- state ----
  let listening: Listening | null = null;
  let starting = false;
  let ring: SampleRing | null = null;
  let stream: FrameStream | null = null;
  let detector = new EventDetector();
  let history: number[] = [];
  let frameCount = 0;
  let lastSaveAt = -1e9;
  let holdUntil = 0;
  let rafId = 0;
  let chipTimer = 0;
  let saving = false;

  const showScore = (score: EventScore, final: boolean): void => {
    percent.textContent = formatPercent(score.percent);
    label.textContent = score.label;
    verdict.textContent = verdictText(score.percent);
    reasons.replaceChildren(...score.reasons.slice(0, 4).map((reason) => el('li', undefined, reason)));
    screen.classList.toggle('lab-hit', score.percent >= SAVE_PERCENT);
    if (final) holdUntil = performance.now() + HOLD_RESULT_MS;
  };

  const showIdle = (text: string): void => {
    percent.textContent = '--';
    label.textContent = text;
    verdict.textContent = '';
    reasons.replaceChildren();
    screen.classList.remove('lab-hit');
  };

  const flashChip = (text: string): void => {
    chip.textContent = text;
    chip.hidden = false;
    window.clearTimeout(chipTimer);
    chipTimer = window.setTimeout(() => {
      chip.hidden = true;
    }, 5000);
  };

  // ---- drawing ----
  const sizeCanvas = (canvas: HTMLCanvasElement): CanvasRenderingContext2D | null => {
    const ratio = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
    const height = Math.max(1, Math.round(canvas.clientHeight * ratio));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    return canvas.getContext('2d');
  };

  const drawSpectrogram = (): void => {
    if (!listening) return;
    const ctx = sizeCanvas(spec);
    if (!ctx) return;
    const ratio = window.devicePixelRatio || 1;
    const column = COLUMN_PX * ratio;
    ctx.drawImage(spec, -column, 0);
    const bins = new Uint8Array(listening.analyser.frequencyBinCount);
    listening.analyser.getByteFrequencyData(bins);
    const binHz = listening.sampleRate / listening.analyser.fftSize;
    const rowHeight = spec.height / SPEC_ROWS;
    const low = Math.log(100);
    const high = Math.log(4000);
    for (let row = 0; row < SPEC_ROWS; row += 1) {
      // Row 0 is the top (high pitch); rows are spaced evenly on a log scale.
      const hz = Math.exp(high - ((high - low) * (row + 0.5)) / SPEC_ROWS);
      const strength = (bins[Math.min(bins.length - 1, Math.round(hz / binHz))] ?? 0) / 255;
      const shade = Math.pow(strength, 1.5);
      ctx.fillStyle = `rgb(${Math.round(shade * 240)}, ${Math.round(40 + shade * 190)}, ${Math.round(60 + shade * 170)})`;
      ctx.fillRect(spec.width - column, row * rowHeight, column, Math.ceil(rowHeight));
    }
  };

  const drawWave = (): void => {
    const ctx = sizeCanvas(wave);
    if (!ctx) return;
    const ratio = window.devicePixelRatio || 1;
    ctx.clearRect(0, 0, wave.width, wave.height);
    ctx.fillStyle = '#4fc3d9';
    const step = (BAR_WIDTH + BAR_GAP) * ratio;
    const middleY = wave.height / 2;
    history.forEach((level, i) => {
      const h = Math.max(ratio * 2, level * wave.height);
      ctx.fillRect(Math.round(i * step), Math.round(middleY - h / 2), BAR_WIDTH * ratio, Math.round(h));
    });
  };

  const tick = (): void => {
    if (!listening) return;
    drawSpectrogram();
    drawWave();
    if (holdUntil > 0 && performance.now() > holdUntil && !detector.inEvent) {
      holdUntil = 0;
      showIdle('LISTENING');
    }
    rafId = requestAnimationFrame(tick);
  };

  // ---- the listening pipeline ----
  const saveEventClip = async (startMs: number, endMs: number, score: EventScore): Promise<void> => {
    if (!ring || saving) return;
    const samples = ring.slice(startMs - PRE_ROLL_MS, endMs + POST_ROLL_MS);
    if (samples.length === 0 || !listening) return;
    saving = true;
    try {
      const wav = encodeWav16(resample(samples, listening.sampleRate, CLIP_RATE), CLIP_RATE);
      const saved = await saveClip(new Blob([wav], { type: 'audio/wav' }), score.percent, score.label, endMs - startMs);
      flashChip(saved ? 'CLIP SAVED' : 'CLIPS FULL');
    } catch (err) {
      message.textContent = isQuotaError(err) ? 'NO ROOM LEFT TO SAVE CLIPS.' : `COULD NOT SAVE A CLIP: ${err instanceof Error ? err.message : String(err)}`;
    } finally {
      saving = false;
    }
  };

  const onEvent = (event: { startMs: number; endMs: number; score: EventScore }): void => {
    showScore(event.score, true);
    const now = performance.now();
    if (event.score.percent >= SAVE_PERCENT && now - lastSaveAt >= MIN_SAVE_GAP_MS) {
      lastSaveAt = now;
      void saveEventClip(event.startMs, event.endMs, event.score);
    }
  };

  const onFrame = (frame: FrameFeatures): void => {
    history = pushLevel(history, barsFromDb(frame.db), Math.max(1, Math.floor(wave.clientWidth / (BAR_WIDTH + BAR_GAP))));
    const event = detector.push(frame);
    if (event) onEvent(event);
    frameCount += 1;
    if (!event && detector.inEvent && frameCount % LIVE_EVERY_FRAMES === 0) {
      const live = detector.live();
      if (live) showScore(live, false);
    }
  };

  const setListeningUi = (on: boolean): void => {
    armed.hidden = !on;
    radar.classList.toggle('on', on);
    toggle.textContent = on ? 'STOP' : 'START LISTENING';
    toggle.classList.toggle('green', !on);
    toggle.classList.toggle('red', on);
  };

  const stopListening = (note?: string): void => {
    if (!listening) return;
    const finished = detector.flush();
    if (finished) onEvent(finished);
    listening.stop();
    listening = null;
    cancelAnimationFrame(rafId);
    setListeningUi(false);
    if (note) message.textContent = note;
    if (!finished) showIdle('STOPPED');
  };

  const failMessage = (err: unknown): string => {
    if (isPermissionError(err)) return 'THE MIC IS OFF. GROWN-UPS: CLOSE THE APP, OPEN IT AGAIN AND TAP ALLOW.';
    return `COULD NOT START LISTENING: ${err instanceof Error ? err.message : String(err)}`;
  };

  const begin = async (): Promise<void> => {
    starting = true;
    message.textContent = '';
    toggle.disabled = true;
    toggle.textContent = 'STARTING...';
    try {
      detector = new EventDetector();
      history = [];
      frameCount = 0;
      holdUntil = 0;
      const created = await startListening(
        (samples) => {
          ring?.push(samples);
          stream?.push(samples);
        },
        (reason) => {
          if (listening) {
            stopListening(
              reason === 'interrupted'
                ? 'STOPPED. THE SOUND WAS INTERRUPTED. TAP TO LISTEN AGAIN.'
                : 'STOPPED. THE MIC WAS CLOSED. TAP TO LISTEN AGAIN.',
            );
          }
        },
      );
      ring = new SampleRing(created.sampleRate, RING_SECONDS);
      stream = new FrameStream(created.sampleRate, onFrame);
      listening = created;
      setListeningUi(true);
      showIdle('LISTENING');
      rafId = requestAnimationFrame(tick);
    } catch (err) {
      message.textContent = failMessage(err);
      setListeningUi(false);
    } finally {
      starting = false;
      toggle.disabled = false;
    }
  };

  toggle.addEventListener('click', () => {
    if (starting) return;
    if (listening) stopListening();
    else void begin();
  });

  // The phone sleeping or another app coming forward stops the microphone: say so clearly.
  const onHidden = (): void => {
    if (document.visibilityState === 'hidden' && listening) {
      stopListening('STOPPED. THE SCREEN WENT AWAY. TAP TO LISTEN AGAIN.');
    }
  };
  document.addEventListener('visibilitychange', onHidden);

  app.onLeave(() => {
    document.removeEventListener('visibilitychange', onHidden);
    window.clearTimeout(chipTimer);
    stopListening();
  });

  showIdle('READY');
  return screen;
}
