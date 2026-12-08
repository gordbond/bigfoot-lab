import { NAME_MAX, settingsFromForm, type Settings } from '../core/settings';
import { renderCapabilityApp } from '../capability/ui';
import { el } from './dom';
import { setFpsVisible } from './fps';
import { compassIcon, creatureArt, footprintIcon, listenIcon, micIcon, treeIcon } from './icons';

export type ScreenId = 'boot' | 'setup' | 'home' | 'gate' | 'settings' | 'soon' | 'check' | 'compass' | 'notes' | 'listen';

export interface App {
  settings: Settings;
  firstRun: boolean;
  fpsOn: boolean;
  go(screen: ScreenId, arg?: string): void;
  /** Runs when the current screen is replaced (stops timers). */
  onLeave(fn: () => void): void;
  save(settings: Settings): Promise<void>;
}

const HOLD_MS = 3000;
const BOOT_BLOCKS = 10;
const BOOT_STEP_MS = 280;

function bar(title: string | HTMLElement, right?: HTMLElement): HTMLElement {
  const node = el('div', 'lab-bar');
  node.append(typeof title === 'string' ? el('span', 'lab-bar-title', title) : title);
  if (right) node.append(right);
  return node;
}

function button(label: string, className: string, onClick: () => void): HTMLButtonElement {
  const node = el('button', `lab-btn ${className}`, label);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

export function bootScreen(app: App): HTMLElement {
  const screen = el('div', 'lab-screen lab-boot');
  const sky = el('div', 'lab-stars');
  for (let i = 0; i < 26; i += 1) {
    const star = el('i');
    star.style.left = `${(i * 97 + 13) % 100}%`;
    star.style.top = `${(i * 53 + 9) % 45}%`;
    star.style.animationDelay = `${(i % 7) * 0.4}s`;
    sky.append(star);
  }
  const title = el('div', 'lab-title');
  title.append('BIGFOOT', document.createElement('br'), 'LAB');
  const unit = el('div', 'lab-unit', `UNIT: ${app.settings.deviceName}`);
  const creature = el('div', 'lab-creature');
  creature.append(creatureArt());
  const fog1 = el('div', 'lab-fog lab-fog-1');
  const fog2 = el('div', 'lab-fog lab-fog-2');
  const forest = el('div', 'lab-forest');

  const progress = el('div', 'lab-progress');
  progress.append(el('div', 'lab-progress-label', 'STARTING UP'));
  const blocks = el('div', 'lab-blocks');
  const cells = Array.from({ length: BOOT_BLOCKS }, () => el('i', 'off'));
  blocks.append(...cells);
  progress.append(blocks);

  screen.append(sky, title, unit, creature, fog1, fog2, forest, progress);

  let filled = 0;
  const timer = window.setInterval(() => {
    cells[filled]?.classList.remove('off');
    filled += 1;
    if (filled >= BOOT_BLOCKS) {
      window.clearInterval(timer);
      window.setTimeout(() => app.go(app.firstRun ? 'setup' : 'home'), 400);
    }
  }, BOOT_STEP_MS);
  app.onLeave(() => window.clearInterval(timer));
  return screen;
}

function clockText(): string {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
}

function tile(label: string, colour: string, icon: SVGSVGElement, onClick: () => void): HTMLButtonElement {
  const node = el('button', `lab-tile ${colour}`);
  node.type = 'button';
  const text = el('span', 'lab-tile-label');
  label.split(' ').forEach((word, i) => {
    if (i > 0) text.append(document.createElement('br'));
    text.append(word);
  });
  node.append(icon, text);
  node.addEventListener('click', onClick);
  return node;
}

export function homeScreen(app: App): HTMLElement {
  const screen = el('div', 'lab-screen lab-home');
  // Tapping the name opens the grown-ups gate (it still needs a 3-second hold).
  const name = el('button', 'lab-name', app.settings.deviceName);
  name.type = 'button';
  name.addEventListener('click', () => app.go('gate'));
  const clock = el('span', 'lab-clock', clockText());
  const timer = window.setInterval(() => {
    clock.textContent = clockText();
  }, 30000);
  app.onLeave(() => window.clearInterval(timer));

  const grid = el('div', 'lab-grid');
  const soon = (title: string) => () => app.go('soon', title);
  grid.append(
    tile('TRACK SCANNER', 'orange', footprintIcon(), soon('TRACK SCANNER')),
    tile('LISTEN', 'cyan', listenIcon(), () => app.go('listen')),
    tile('HABITAT CAMERA', 'green', treeIcon(), soon('HABITAT CAMERA')),
    tile('COMPASS', 'red', compassIcon(), () => app.go('compass')),
  );
  const note = el('button', 'lab-note');
  note.type = 'button';
  note.append(micIcon(), el('span', undefined, 'NOTE'));
  note.addEventListener('click', () => app.go('notes'));

  screen.append(bar(name, clock), grid, note);
  return screen;
}

export function soonScreen(app: App, title = ''): HTMLElement {
  const screen = el('div', 'lab-screen lab-plain');
  screen.append(bar(title), el('p', 'lab-big', 'COMING SOON'), button('BACK', 'dim', () => app.go('home')));
  return screen;
}

function field(
  id: string,
  label: string,
  value: string,
  options: { decimal?: boolean; hint?: string },
): { node: HTMLElement; input: HTMLInputElement; error: HTMLElement } {
  const node = el('div', 'lab-field');
  const labelNode = el('label', undefined, label);
  labelNode.htmlFor = id;
  const input = el('input');
  input.id = id;
  input.type = 'text';
  input.value = value;
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.enterKeyHint = 'done';
  input.setAttribute('autocorrect', 'off');
  if (options.decimal) {
    input.inputMode = 'decimal';
    input.maxLength = 5;
  } else {
    input.maxLength = NAME_MAX;
    input.setAttribute('autocapitalize', 'words');
  }
  const error = el('div', 'lab-error');
  error.setAttribute('role', 'alert');
  node.append(labelNode, input);
  if (options.hint) node.append(el('div', 'lab-hint', options.hint));
  node.append(error);
  return { node, input, error };
}

/** The three fields and the submit button, shared by first-run setup and Settings. */
function settingsForm(app: App, submitLabel: string, onSaved: () => void): HTMLElement[] {
  const device = field('f-device', 'NAME OF THIS TOOL', app.settings.deviceName, {});
  const creature = field('f-creature', 'NAME OF THE CREATURE', app.settings.creatureName, {});
  const foot = field('f-foot', 'FOOT LENGTH (CM)', String(app.settings.footLengthCm), {
    decimal: true,
    hint: 'Used for "3 of your feet".',
  });
  const submit = button(submitLabel, 'green', () => {
    foot.error.textContent = '';
    const result = settingsFromForm({
      deviceName: device.input.value,
      creatureName: creature.input.value,
      footLength: foot.input.value,
    });
    if (!result.ok) {
      foot.error.textContent = result.footError;
      return;
    }
    submit.disabled = true;
    app
      .save(result.settings)
      .then(onSaved)
      .catch((err: unknown) => {
        submit.disabled = false;
        foot.error.textContent = `Could not save: ${err instanceof Error ? err.message : String(err)}`;
      });
  });
  return [device.node, creature.node, foot.node, submit];
}

export function setupScreen(app: App): HTMLElement {
  const screen = el('div', 'lab-screen lab-plain lab-form');
  screen.append(
    el('p', 'lab-big lab-orange', 'WELCOME!'),
    el('p', 'lab-small', 'Grown-ups: type these once. You can change them later in Settings.'),
    ...settingsForm(app, 'START', () => {
      app.firstRun = false;
      app.go('home');
    }),
  );
  return screen;
}

export function settingsScreen(app: App): HTMLElement {
  const screen = el('div', 'lab-screen lab-plain lab-form');
  const close = el('button', 'lab-close', 'X');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close');
  close.addEventListener('click', () => app.go('home'));
  const speed = button(app.fpsOn ? 'SPEED: ON' : 'SPEED: OFF', 'dim', () => {
    app.fpsOn = !app.fpsOn;
    setFpsVisible(app.fpsOn);
    speed.textContent = app.fpsOn ? 'SPEED: ON' : 'SPEED: OFF';
  });
  screen.append(
    bar('SETTINGS', close),
    ...settingsForm(app, 'SAVE', () => app.go('home')),
    button('EXPORT', 'dim', () => app.go('soon', 'EXPORT')),
    speed,
    button('DEVICE CHECK', 'dim', () => app.go('check')),
  );
  return screen;
}

export function gateScreen(app: App): HTMLElement {
  const screen = el('div', 'lab-screen lab-plain');
  const ring = el('div', 'lab-ring');
  const inner = el('span', undefined, 'HOLD');
  ring.append(inner);
  ring.setAttribute('role', 'button');
  ring.setAttribute('aria-label', 'Hold for three seconds');

  let started = 0;
  let frame = 0;
  const reset = (): void => {
    started = 0;
    cancelAnimationFrame(frame);
    ring.style.setProperty('--p', '0');
  };
  const step = (): void => {
    const progress = Math.min(1, (performance.now() - started) / HOLD_MS);
    ring.style.setProperty('--p', String(Math.round(progress * 100)));
    if (progress >= 1) {
      started = 0;
      app.go('settings');
    } else {
      frame = requestAnimationFrame(step);
    }
  };
  ring.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    if (started) return;
    started = performance.now();
    frame = requestAnimationFrame(step);
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) ring.addEventListener(type, reset);
  ring.addEventListener('contextmenu', (event) => event.preventDefault());
  app.onLeave(reset);

  screen.append(
    bar('GROWN-UPS'),
    el('p', 'lab-big', 'HOLD THE CIRCLE FOR 3 SECONDS'),
    ring,
    el('p', 'lab-small', 'Letting go early starts again. Tapping does nothing.'),
    button('BACK', 'dim', () => app.go('home')),
  );
  return screen;
}

export function checkScreen(app: App): HTMLElement {
  const screen = el('div', 'lab-screen lab-check');
  const holder = el('div');
  holder.id = 'app'; // the capability page's styles are written for #app
  renderCapabilityApp(holder);
  screen.append(bar('DEVICE CHECK'), holder, button('BACK', 'dim', () => app.go('settings')));
  return screen;
}
