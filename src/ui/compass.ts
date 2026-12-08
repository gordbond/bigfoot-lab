import {
  compassPoint,
  formatHeading,
  needsCalibration,
  normalizeDegrees,
  settleTarget,
  smoothHeading,
  tiltBubble,
  unwrapRotation,
} from '../core/heading';
import { el } from './dom';
import type { App } from './screens';

// iOS adds these to the orientation event; they are not in the standard types.
interface IosOrientationEvent extends Event {
  webkitCompassHeading?: number;
  webkitCompassAccuracy?: number;
  beta?: number | null;
  gamma?: number | null;
}

interface PermissionApi {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

const SMOOTHING = 0.15;
const DEADBAND_DEGREES = 1;
const NO_COMPASS_MS = 3000;

function button(label: string, className: string, onClick: () => void): HTMLButtonElement {
  const node = el('button', `lab-btn ${className}`, label);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

/** The dial: ticks, N/E/S/W and a two-colour needle. It all turns together. */
function buildDial(): HTMLElement {
  const dial = el('div', 'lab-dial-face');
  for (let i = 0; i < 36; i += 1) {
    const tick = el('div', i % 9 === 0 ? 'lab-tick lab-tick-big' : 'lab-tick');
    tick.style.transform = `rotate(${i * 10}deg)`;
    dial.append(tick);
  }
  ['N', 'E', 'S', 'W'].forEach((letter, i) => {
    const mark = el('div', 'lab-mark');
    mark.style.transform = `rotate(${i * 90}deg)`;
    mark.append(el('span', letter === 'N' ? 'lab-mark-n' : undefined, letter));
    dial.append(mark);
  });
  const needle = el('div', 'lab-needle');
  needle.append(el('i', 'lab-needle-n'), el('i', 'lab-needle-s'));
  dial.append(needle);
  return dial;
}

export function compassScreen(app: App): HTMLElement {
  const screen = el('div', 'lab-screen lab-plain lab-compass');
  const close = el('button', 'lab-close', 'X');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close');
  close.addEventListener('click', () => app.go('home'));
  const bar = el('div', 'lab-bar lab-bar-red');
  bar.append(el('span', 'lab-bar-title', 'COMPASS'), close);

  // Step 1: a tap is needed to ask iOS for motion access.
  const ask = el('div', 'lab-compass-ask');
  const askText = el('p', 'lab-big', 'TAP TO TURN ON THE COMPASS');
  const askButton = button('START', 'green', () => start());
  ask.append(askText, askButton);

  // Step 2: the live compass.
  const live = el('div', 'lab-compass-live');
  live.hidden = true;
  const marker = el('div', 'lab-marker');
  const dial = el('div', 'lab-dial');
  const face = buildDial();
  dial.append(face);
  const facing = el('div', 'lab-facing', 'FACING');
  const point = el('div', 'lab-point', '--');
  const degrees = el('div', 'lab-degrees', '---°');
  const levelText = el('div', 'lab-level-text', 'HOLD FLAT');
  const level = el('div', 'lab-level');
  const dot = el('i', 'lab-level-dot');
  level.append(dot);
  const calibrate = el('div', 'lab-calibrate');
  calibrate.hidden = true;
  const figure = el('div', 'lab-fig8');
  const figureX = el('div', 'lab-fig8-x');
  figureX.append(el('div', 'lab-fig8-y'));
  figure.append(figureX);
  calibrate.append(figure, el('p', 'lab-small', 'WAVE THE PHONE IN A FIGURE 8'));
  let calibrateByHand = false;
  const calibrateButton = button('CALIBRATE', 'dim', () => {
    calibrateByHand = !calibrateByHand;
    refreshCalibrate();
  });
  const readout = el('div', 'lab-readout');
  readout.append(facing, point, degrees, levelText, level, calibrate);
  const dialWrap = el('div', 'lab-dial-wrap');
  dialWrap.append(marker, dial);
  live.append(dialWrap, readout, calibrateButton);

  // Problem messages: denied, or no compass in this browser.
  const problem = el('div', 'lab-compass-ask');
  problem.hidden = true;
  const problemText = el('p', 'lab-big');
  const problemHelp = el('p', 'lab-small');
  const retry = button('TRY AGAIN', 'green', () => start());
  problem.append(problemText, problemHelp, retry);

  screen.append(bar, ask, live, problem);

  // ---- state ----
  let target: number | null = null;
  let smoothed = 0;
  let rotation = 0;
  let accuracy: number | undefined;
  let beta = 0;
  let gamma = 0;
  let frame = 0;
  let listening = false;
  let noCompassTimer = 0;

  function refreshCalibrate(): void {
    calibrate.hidden = !(calibrateByHand || needsCalibration(accuracy));
  }

  const onOrientation = (event: Event): void => {
    const e = event as IosOrientationEvent;
    if (typeof e.webkitCompassHeading === 'number' && Number.isFinite(e.webkitCompassHeading)) {
      window.clearTimeout(noCompassTimer);
      const reading = normalizeDegrees(e.webkitCompassHeading);
      if (target === null) smoothed = reading;
      target = target === null ? reading : settleTarget(target, reading, DEADBAND_DEGREES);
      accuracy = e.webkitCompassAccuracy;
    }
    beta = typeof e.beta === 'number' ? e.beta : 0;
    gamma = typeof e.gamma === 'number' ? e.gamma : 0;
  };

  const draw = (): void => {
    if (target !== null) {
      smoothed = smoothHeading(smoothed, target, SMOOTHING);
      rotation = unwrapRotation(rotation, -smoothed);
      face.style.transform = `rotate(${rotation}deg)`;
      point.textContent = compassPoint(smoothed);
      degrees.textContent = formatHeading(smoothed);
    }
    const bubble = tiltBubble(beta, gamma);
    dot.style.transform = `translate(${bubble.x * 100}%, ${bubble.y * 100}%)`;
    dot.classList.toggle('level', bubble.level);
    levelText.textContent = bubble.level ? 'LEVEL' : 'HOLD FLAT';
    refreshCalibrate();
    frame = requestAnimationFrame(draw);
  };

  function show(which: 'ask' | 'live' | 'problem'): void {
    ask.hidden = which !== 'ask';
    live.hidden = which !== 'live';
    problem.hidden = which !== 'problem';
  }

  function failed(message: string, help: string): void {
    problemText.textContent = message;
    problemHelp.textContent = help;
    show('problem');
  }

  function listen(): void {
    if (listening) return;
    listening = true;
    window.addEventListener('deviceorientation', onOrientation);
    show('live');
    frame = requestAnimationFrame(draw);
    noCompassTimer = window.setTimeout(
      () => failed('NO COMPASS FOUND', 'This device did not send a compass reading.'),
      NO_COMPASS_MS,
    );
  }

  function start(): void {
    // iOS only allows the permission request straight from a tap, so it is called here, synchronously.
    const request = (DeviceOrientationEvent as unknown as PermissionApi).requestPermission;
    if (typeof request !== 'function') {
      listen();
      return;
    }
    request
      .call(DeviceOrientationEvent)
      .then((state) => {
        if (state === 'granted') listen();
        else failed('COMPASS IS OFF', 'Grown-ups: close the app, open it again, and tap Allow.');
      })
      .catch(() => failed('COMPASS IS OFF', 'Grown-ups: close the app, open it again, and tap Allow.'));
  }

  app.onLeave(() => {
    window.removeEventListener('deviceorientation', onOrientation);
    window.clearTimeout(noCompassTimer);
    cancelAnimationFrame(frame);
    listening = false;
  });
  return screen;
}
