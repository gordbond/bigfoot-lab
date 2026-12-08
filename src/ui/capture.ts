import {
  CaptureCoach,
  SpeedMeter,
  countdownAt,
  habitatMayShoot,
  type CoachOutput,
  type CoachSample,
} from '../core/capture_coach';
import { isPermissionError } from '../core/notes';
import { tiltBubble } from '../core/heading';
import { createBeeper, type Beeper } from '../platform/beep';
import { captureBest, currentBrightness, startCamera, type Camera, type Shot } from '../platform/camera';
import { requestOrientationAccess, watchOrientation } from '../platform/motion';
import type { Surface } from '../core/track_analysis';
import { dirtIcon, grassIcon, snowIcon } from './icons';
import { el } from './dom';
import type { App } from './screens';

export type CaptureMode = 'track' | 'habitat';

const METER_BLOCKS = 10;
const LUMA_EVERY_MS = 500;
/** If the phone stops sending readings for this long, the level sensor is treated as missing. */
const STALE_MS = 1000;

const TEXT = {
  track: { title: 'TRACK SCANNER', idle: 'HOLD IT FLAT OVER THE TRACK, THEN TAP SCAN', action: 'SCAN', bar: 'lab-bar-orange' },
  habitat: { title: 'HABITAT CAMERA', idle: 'POINT AT THE TREES, THEN TAP SHOOT', action: 'SHOOT', bar: 'lab-bar-green' },
} as const;

type Phase = 'start' | 'live' | 'coaching' | 'countdown' | 'shooting' | 'result' | 'custom';

export interface ShotContext {
  shot: Shot;
  /** The ground he picked, when the screen was asked to offer that choice. */
  surface: Surface | null;
  /** The whole screen, so the caller can put its own view in it. */
  host: HTMLElement;
  /** Goes back to the start (the caller must remove its own view first). */
  again(): void;
}

export interface CaptureHooks {
  /** Offer dirt / grass / snow instead of a plain START CAMERA button. */
  surfaces?: boolean;
  /** More buttons for the start panel. */
  extraStart?: HTMLElement[];
  /** Takes over once a photo is taken, instead of the plain "GOT IT" result. */
  onShot?: (context: ShotContext) => void | Promise<void>;
}

export function captureScreen(app: App, mode: CaptureMode, hooks: CaptureHooks = {}): HTMLElement {
  const words = TEXT[mode];
  const screen = el('div', 'lab-screen lab-plain lab-capture');
  const close = el('button', 'lab-close', 'X');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close');
  close.addEventListener('click', () => app.go('home'));
  const bar = el('div', `lab-bar ${words.bar}`);
  bar.append(el('span', 'lab-bar-title', words.title), close);

  // ---- start panel (the tap that opens the camera) ----
  const startPanel = el('div', 'lab-cap-start');
  const startPrompt = hooks.surfaces ? 'WHAT IS THE GROUND?' : 'TAP TO TURN ON THE CAMERA';
  const startText = el('p', 'lab-big', startPrompt);
  const startButton = el('button', 'lab-btn green', 'START CAMERA');
  startButton.type = 'button';
  let surface: Surface | null = null;
  const surfaceButtons: HTMLButtonElement[] = [];
  if (hooks.surfaces) {
    const row = el('div', 'lab-surfaces');
    for (const [name, icon] of [['dirt', dirtIcon], ['grass', grassIcon], ['snow', snowIcon]] as const) {
      const button = el('button', `lab-surface lab-surface-${name}`);
      button.type = 'button';
      button.append(icon(), el('span', undefined, name.toUpperCase()));
      button.addEventListener('click', () => {
        surface = name;
        void begin();
      });
      surfaceButtons.push(button);
      row.append(button);
    }
    startPanel.append(startText, row, ...(hooks.extraStart ?? []));
  } else {
    startPanel.append(startText, startButton);
  }

  // ---- live view ----
  const live = el('div', 'lab-cap-live');
  live.hidden = true;
  const view = el('div', 'lab-cam');
  const video = el('video', 'lab-video');
  video.setAttribute('playsinline', '');
  video.muted = true;
  const over = el('div', 'lab-cap-over');
  const hint = el('div', 'lab-cap-hint', words.idle);
  const tip = el('div', 'lab-cap-tip', 'NEED MORE LIGHT');
  tip.hidden = true;
  const count = el('div', 'lab-cap-count');
  count.hidden = true;
  const level = el('div', 'lab-cap-level');
  const dot = el('i', 'lab-level-dot');
  level.append(dot);
  level.hidden = mode !== 'track';
  const meter = el('div', 'lab-cap-meter');
  const blocks = Array.from({ length: METER_BLOCKS }, () => el('i'));
  meter.append(...blocks);
  meter.hidden = mode !== 'track';
  over.append(hint, tip, count, level, meter);
  view.append(video, over);
  const action = el('button', 'lab-btn green', words.action);
  action.type = 'button';
  live.append(view, action);

  // ---- result ----
  const result = el('div', 'lab-cap-result');
  result.hidden = true;
  const photo = el('img', 'lab-cap-photo');
  photo.alt = 'The photo just taken';
  const gotIt = el('div', 'lab-cap-got', 'GOT IT!');
  const stats = el('div', 'lab-cap-stats');
  const retake = el('button', 'lab-btn green', 'RETAKE');
  retake.type = 'button';
  const back = el('button', 'lab-btn dim', 'BACK');
  back.type = 'button';
  back.addEventListener('click', () => app.go('home'));
  result.append(gotIt, photo, stats, retake, back);

  const message = el('p', 'lab-cap-msg');
  message.setAttribute('role', 'alert');
  screen.append(bar, startPanel, live, result, message);

  // ---- state ----
  let phase: Phase = 'start';
  let camera: Camera | null = null;
  let beeper: Beeper | null = null;
  let stopWatching: (() => void) | null = null;
  let frame = 0;
  let photoUrl = '';
  const coach = new CaptureCoach();
  const speedMeter = new SpeedMeter();
  let latest: (CoachSample & { at: number }) | null = null;
  let lastLumaAt = 0;
  let luma: number | undefined;
  let nextBeepAt = 0;
  let countdownStart = 0;
  let lastCountStep = -1;
  let lastOutput: CoachOutput | null = null;
  let orientationAllowed = true;

  const sensorFresh = (now: number): boolean => latest !== null && now - latest.at < STALE_MS;

  const setPhase = (next: Phase): void => {
    phase = next;
    startPanel.hidden = next !== 'start';
    live.hidden = !(next === 'live' || next === 'coaching' || next === 'countdown' || next === 'shooting');
    result.hidden = next !== 'result';
    bar.hidden = next === 'custom';
    action.textContent = next === 'coaching' || next === 'countdown' ? 'CANCEL' : words.action;
    action.classList.toggle('red', next === 'coaching' || next === 'countdown');
    action.classList.toggle('green', !(next === 'coaching' || next === 'countdown'));
    action.disabled = next === 'shooting';
    count.hidden = !(mode === 'habitat' && next === 'countdown');
  };

  const releaseCamera = (): void => {
    stopWatching?.();
    stopWatching = null;
    camera?.stop();
    camera = null;
    beeper?.close();
    beeper = null;
    cancelAnimationFrame(frame);
    latest = null;
  };

  const lightBlocks = (progress: number): void => {
    const lit = Math.round(progress * METER_BLOCKS);
    blocks.forEach((block, i) => block.classList.toggle('on', i < lit));
  };

  // ---- the shot ----
  const shoot = async (): Promise<void> => {
    if (!camera) return;
    setPhase('shooting');
    hint.textContent = 'HOLD ON...';
    try {
      const shot = await captureBest(video, 3);
      coach.markCaptured();
      beeper?.melody([880, 1320]);
      await showResult(shot);
    } catch (err) {
      message.textContent = `COULD NOT TAKE THE PHOTO: ${err instanceof Error ? err.message : String(err)}`;
      setPhase('live');
    }
  };

  const showResult = async (shot: Shot): Promise<void> => {
    if (hooks.onShot) {
      releaseCamera();
      setPhase('custom');
      await hooks.onShot({
        shot,
        surface,
        host: screen,
        again: () => {
          message.textContent = '';
          setPhase('start');
        },
      });
      return;
    }
    const blob = await new Promise<Blob | null>((resolve) => shot.canvas.toBlob(resolve, 'image/jpeg', 0.9));
    if (!blob) throw new Error('the picture could not be made');
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    photoUrl = URL.createObjectURL(blob);
    photo.src = photoUrl;
    stats.replaceChildren(
      el('div', undefined, `SHARPNESS ${Math.round(shot.sharpness)}`),
      el('div', undefined, `LIGHT ${Math.round(shot.brightness)} OF 255`),
    );
    releaseCamera();
    setPhase('result');
  };

  // ---- the loop: coaching, countdown, level bubble ----
  const tick = (): void => {
    const now = performance.now();
    if (camera && now - lastLumaAt >= LUMA_EVERY_MS) {
      lastLumaAt = now;
      luma = currentBrightness(video);
      tip.hidden = !(luma < 40);
    }
    if (latest && mode === 'track') {
      const bubble = tiltBubble(latest.beta, latest.gamma);
      dot.style.transform = `translate(${bubble.x * 100}%, ${bubble.y * 100}%)`;
      dot.classList.toggle('level', bubble.level);
    }

    if (phase === 'coaching') {
      if (!sensorFresh(now)) {
        // No readings (or they stopped): coaching cannot work, so offer a plain photo.
        coach.reset();
        message.textContent = 'NO LEVEL SENSOR. TAP TAKE PHOTO.';
        setPhase('live');
        action.textContent = 'TAKE PHOTO';
      } else {
        // With no new reading for a moment, still check the clock so the timeout can fire.
        if (latest && now - latest.at > 200) lastOutput = coach.update({ ...latest, timeMs: now }, luma);
        const out = lastOutput;
        if (out) {
          lightBlocks(out.progress);
          hint.textContent = out.hint === 'tilt' ? 'KEEP IT FLAT' : out.hint === 'still' ? 'HOLD STILL' : out.progress > 0 ? 'STEADY...' : words.idle;
          if (out.state === 'coaching' && now >= nextBeepAt && out.beepHz > 0) {
            beeper?.beep(out.hint === 'none' ? 1040 : 660, 55);
            nextBeepAt = now + 1000 / out.beepHz;
          }
          if (out.state === 'locked') {
            beeper?.melody([660, 880, 1320], 90);
            lightBlocks(1);
            void shoot();
          } else if (out.state === 'timedout') {
            beeper?.melody([440, 330], 160);
            message.textContent = 'NO LOCK THIS TIME. TRY AGAIN.';
            lightBlocks(0);
            hint.textContent = words.idle;
            setPhase('live');
          }
        }
      }
    } else if (phase === 'countdown') {
      const elapsed = now - countdownStart;
      const c = countdownAt(elapsed);
      if (c.step !== lastCountStep && c.step <= 3) {
        lastCountStep = c.step;
        if (c.number > 0) beeper?.beep(c.number === 1 ? 880 : 440, 120);
      }
      count.textContent = c.number > 0 ? String(c.number) : 'HOLD STILL';
      if (c.number === 0) {
        const speed = latest && sensorFresh(now) ? speedMeter.speed : 0;
        if (habitatMayShoot(speed, elapsed - 3000)) void shoot();
      }
    }
    if (phase !== 'start' && phase !== 'result') frame = requestAnimationFrame(tick);
  };

  const onReading = (reading: { beta: number; gamma: number; alpha: number }): void => {
    // Some browsers send one empty event when listening starts; that is not a working sensor.
    if (!Number.isFinite(reading.beta) || !Number.isFinite(reading.gamma)) return;
    const now = performance.now();
    latest = { timeMs: now, at: now, ...reading };
    speedMeter.update({ timeMs: now, ...reading });
    if (phase === 'coaching') lastOutput = coach.update({ timeMs: now, ...reading }, luma);
  };

  // ---- buttons ----
  const begin = async (): Promise<void> => {
    message.textContent = '';
    startButton.disabled = true;
    retake.disabled = true;
    surfaceButtons.forEach((b) => (b.disabled = true));
    startText.textContent = 'STARTING...';
    // The permission questions must start straight from this tap, so they are asked first.
    const access = requestOrientationAccess();
    try {
      beeper = createBeeper();
      const started = await startCamera(video);
      camera = started;
      orientationAllowed = await access;
      latest = null;
      speedMeter.reset();
      stopWatching = watchOrientation(onReading);
      lastLumaAt = 0;
      setPhase('live');
      hint.textContent = words.idle;
      lightBlocks(0);
      frame = requestAnimationFrame(tick);
    } catch (err) {
      releaseCamera();
      startText.textContent = startPrompt;
      setPhase('start');
      message.textContent = isPermissionError(err)
        ? 'THE CAMERA IS OFF. GROWN-UPS: CLOSE THE APP, OPEN IT AGAIN AND TAP ALLOW.'
        : `COULD NOT START THE CAMERA: ${err instanceof Error ? err.message : String(err)}`;
    } finally {
      startButton.disabled = false;
      retake.disabled = false;
      surfaceButtons.forEach((b) => (b.disabled = false));
      if (phase === 'start') startText.textContent = startPrompt;
    }
  };

  startButton.addEventListener('click', () => void begin());
  retake.addEventListener('click', () => void begin());

  action.addEventListener('click', () => {
    const now = performance.now();
    message.textContent = '';
    if (phase === 'coaching' || phase === 'countdown') {
      coach.reset();
      lightBlocks(0);
      hint.textContent = words.idle;
      setPhase('live');
      return;
    }
    if (phase !== 'live') return;
    if (mode === 'track') {
      if (orientationAllowed && sensorFresh(now)) {
        coach.arm(now);
        lastOutput = null;
        nextBeepAt = 0;
        setPhase('coaching');
      } else {
        void shoot(); // no level sensor: just take the photo
      }
    } else {
      countdownStart = now;
      lastCountStep = -1;
      setPhase('countdown');
    }
    frame = requestAnimationFrame(tick);
  });

  // The phone sleeping or another app coming forward stops the camera.
  const onHidden = (): void => {
    if (document.visibilityState === 'hidden' && camera) {
      releaseCamera();
      coach.reset();
      lightBlocks(0);
      setPhase('start');
      message.textContent = 'THE CAMERA STOPPED WHEN THE SCREEN WENT AWAY. TAP TO START AGAIN.';
    }
  };
  document.addEventListener('visibilitychange', onHidden);

  app.onLeave(() => {
    document.removeEventListener('visibilitychange', onHidden);
    releaseCamera();
    if (photoUrl) URL.revokeObjectURL(photoUrl);
  });

  setPhase('start');
  return screen;
}

