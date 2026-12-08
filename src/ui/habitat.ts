import { NO_ANSWERS, habitatSpeech, sceneStats, scoreHabitat, type Answers, type HabitatResult, type SceneStats } from '../core/habitat_analysis';
import { formatPercent, verdictText } from '../core/probability';
import { canSpeak, speak, stopSpeaking } from '../platform/speech';
import { captureScreen, type ShotContext } from './capture';
import { el } from './dom';
import { foodIcon, quietIcon, rocksIcon, treeIcon, waterIcon } from './icons';
import type { App } from './screens';

const ANALYSIS_SIDE = 320;
const TREES = 10;

const QUESTIONS: { key: keyof Answers; label: string; icon: () => SVGSVGElement }[] = [
  { key: 'water', label: 'WATER', icon: waterIcon },
  { key: 'food', label: 'FOOD', icon: foodIcon },
  { key: 'rocks', label: 'ROCKS', icon: rocksIcon },
  { key: 'quiet', label: 'QUIET', icon: quietIcon },
];

export function habitatScreen(app: App): HTMLElement {
  return captureScreen(app, 'habitat', { onShot: (context) => runHabitatFlow(app, context) });
}

function runHabitatFlow(app: App, ctx: ShotContext): void {
  const flow = el('div', 'lab-screen lab-plain lab-habitat');
  ctx.host.append(flow);
  app.onLeave(() => stopSpeaking());

  // A small copy of the photo for the analysis.
  const scale = Math.min(1, ANALYSIS_SIDE / Math.max(ctx.shot.canvas.width, ctx.shot.canvas.height));
  const width = Math.max(1, Math.round(ctx.shot.canvas.width * scale));
  const height = Math.max(1, Math.round(ctx.shot.canvas.height * scale));
  const small = document.createElement('canvas');
  small.width = width;
  small.height = height;
  const g = small.getContext('2d');
  g?.drawImage(ctx.shot.canvas, 0, 0, width, height);
  const pixels = g?.getImageData(0, 0, width, height);
  const stats: SceneStats | null = pixels ? sceneStats(pixels.data, width, height) : null;

  const close = el('button', 'lab-close', 'X');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close');
  close.addEventListener('click', () => app.go('home'));
  const bar = el('div', 'lab-bar lab-bar-green');
  bar.append(el('span', 'lab-bar-title', 'HABITAT CAMERA'), close);

  const photo = el('img', 'lab-cap-photo lab-habitat-photo');
  photo.alt = 'The scene just photographed';
  let photoUrl = '';
  small.toBlob((blob) => {
    if (!blob) return;
    photoUrl = URL.createObjectURL(blob);
    photo.src = photoUrl;
  }, 'image/jpeg', 0.8);
  app.onLeave(() => {
    if (photoUrl) URL.revokeObjectURL(photoUrl);
  });

  // The tree gauge: more trees grow the better the place.
  const gauge = el('div', 'lab-trees');
  const trees = Array.from({ length: TREES }, (_, i) => {
    const tree = el('span', 'lab-tree');
    tree.style.animationDelay = `${i * 70}ms`;
    tree.append(treeIcon());
    gauge.append(tree);
    return tree;
  });

  const percent = el('div', 'lab-track-percent');
  const verdict = el('div', 'lab-track-verdict');
  const reasons = el('ul', 'lab-reasons lab-track-reasons');
  const notes = el('p', 'lab-track-notes');

  const answers: Answers = { ...NO_ANSWERS };
  let result: HabitatResult = scoreHabitat(stats, answers);

  const render = (): void => {
    result = scoreHabitat(stats, answers);
    percent.textContent = formatPercent(result.percent);
    percent.classList.toggle('lab-hit', result.percent >= 45);
    verdict.textContent = verdictText(result.percent);
    reasons.replaceChildren(...result.reasons.map((reason, i) => el('li', result.marks[i] === '?' ? 'doubt' : undefined, reason)));
    notes.textContent = result.notes.join('. ');
    const lit = Math.round(result.percent / 10);
    trees.forEach((tree, i) => tree.classList.toggle('lit', i < lit));
  };

  const questions = el('div', 'lab-questions');
  for (const q of QUESTIONS) {
    const button = el('button', 'lab-question');
    button.type = 'button';
    button.setAttribute('aria-pressed', 'false');
    button.append(q.icon(), el('span', undefined, q.label));
    button.addEventListener('click', () => {
      answers[q.key] = !answers[q.key];
      button.classList.toggle('yes', answers[q.key]);
      button.setAttribute('aria-pressed', String(answers[q.key]));
      render();
    });
    questions.append(button);
  }

  const hear = el('button', 'lab-btn dim lab-small-btn', 'HEAR IT');
  hear.type = 'button';
  hear.hidden = !canSpeak();
  hear.addEventListener('click', () => speak(habitatSpeech(result)));
  const again = el('button', 'lab-btn green lab-small-btn', 'AGAIN');
  again.type = 'button';
  again.addEventListener('click', () => {
    stopSpeaking();
    flow.remove();
    ctx.again();
  });
  const back = el('button', 'lab-btn dim lab-small-btn', 'BACK');
  back.type = 'button';
  back.addEventListener('click', () => app.go('home'));
  const actions = el('div', 'lab-track-controls');
  actions.append(hear, again, back);

  flow.append(bar, photo, gauge, percent, verdict, reasons, notes, el('p', 'lab-small', 'TAP WHAT YOU CAN SEE OR HEAR'), questions, actions);
  render();
  // It may be blocked until he has tapped something, which is why there is a HEAR IT button.
  speak(habitatSpeech(result));
}
