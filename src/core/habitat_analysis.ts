// Scores how well a scene suits a Bigfoot, from a photo and four yes/no
// questions, as a probability through the P1 engine.
//
// Like every score in this app, this is a heuristic for play, not science. The
// reasons shown (thick cover, shade, water nearby, a quiet spot) are the things
// real naturalists look at, so he picks up real observation skills.
import { combine, spokenResult, type RuleOut, type Trait } from './probability.ts';

/** What the photo shows, as shares of the picture (0 to 1). */
export interface SceneStats {
  /** How much of the top third is covered (not open sky): thick canopy is high. */
  cover: number;
  /** Share of leafy green and earthy brown pixels. */
  nature: number;
  /** Share of strongly busy (edgy) pixels: leaves and branches are busy, open fields are not. */
  busy: number;
  /** Average brightness. */
  brightness: number;
  /** Share of grey, white and beige in the lower two thirds: floors, walls, roads. */
  manMade: number;
}

export interface Answers {
  water: boolean;
  food: boolean;
  rocks: boolean;
  quiet: boolean;
}

export const NO_ANSWERS: Answers = { water: false, food: false, rocks: false, quiet: false };

export interface HabitatResult {
  percent: number;
  reasons: string[];
  marks: ('+' | '?')[];
  notes: string[];
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));
const ramp = (v: number, from: number, to: number): number => clamp01((v - from) / (to - from));

/** The photo's colours and edges, summarised. Null when the picture is too small to judge. */
export function sceneStats(rgba: ArrayLike<number>, width: number, height: number): SceneStats | null {
  if (width < 8 || height < 8 || rgba.length < width * height * 4) return null;
  const topEnd = Math.floor(height / 3);
  const lowStart = Math.floor(height / 3);
  let topCount = 0;
  let topCovered = 0;
  let natureCount = 0;
  let lowCount = 0;
  let neutralLow = 0;
  let sum = 0;
  const gray = new Float32Array(width * height);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x;
      const r = (rgba[i * 4] as number) / 255;
      const g = (rgba[i * 4 + 1] as number) / 255;
      const b = (rgba[i * 4 + 2] as number) / 255;
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const s = max > 0 ? (max - min) / max : 0;
      gray[i] = 0.299 * r * 255 + 0.587 * g * 255 + 0.114 * b * 255;
      sum += max;

      const sky = max > 0.72 && (s < 0.25 || (b >= g && b >= r && s < 0.6));
      const green = g >= r * 1.02 && g >= b * 1.05 && s > 0.18 && max > 0.06;
      const earth = r >= g && g >= b && s > 0.2 && s < 0.8 && max < 0.7 && max > 0.06;
      if (green || earth) natureCount += 1;
      if (y < topEnd) {
        topCount += 1;
        if (!sky) topCovered += 1;
      }
      if (y >= lowStart) {
        lowCount += 1;
        if (s < 0.18 && max > 0.1 && max < 0.97) neutralLow += 1;
      }
    }
  }

  let busyCount = 0;
  let edgeTotal = 0;
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const i = y * width + x;
      const gx = (gray[i + 1] as number) - (gray[i - 1] as number);
      const gy = (gray[i + width] as number) - (gray[i - width] as number);
      edgeTotal += 1;
      if (Math.hypot(gx, gy) > 36) busyCount += 1;
    }
  }

  return {
    cover: topCount > 0 ? topCovered / topCount : 0,
    nature: natureCount / (width * height),
    busy: edgeTotal > 0 ? busyCount / edgeTotal : 0,
    brightness: sum / (width * height),
    manMade: lowCount > 0 ? neutralLow / lowCount : 0,
  };
}

export function scoreHabitat(stats: SceneStats | null, answers: Answers): HabitatResult {
  const notes: string[] = [];
  if (!stats) {
    notes.push('COULD NOT SEE THE PICTURE WELL. TRY AGAIN');
    return { ...combine([], {}, []), notes };
  }

  const traits: Trait[] = [
    { id: 'cover', value: ramp(stats.cover, 0.35, 0.95), high: 'Thick trees overhead for cover', low: 'Open sky: nowhere to hide' },
    { id: 'nature', value: ramp(stats.nature, 0.25, 0.8), high: 'Lots of green and tree trunks', low: 'Not much forest in sight' },
    { id: 'busy', value: ramp(stats.busy, 0.05, 0.22), high: 'Busy with leaves and branches', low: 'Smooth and open' },
    { id: 'shade', value: ramp(0.7 - stats.brightness, 0.05, 0.4), high: 'Shady and dim, good for hiding', low: 'Bright and open' },
  ];
  const weights: Record<string, number> = { cover: 2, nature: 2, busy: 1, shade: 1 };
  // A yes adds a clue in favour. Not ticking one never counts against the place.
  const questions: [keyof Answers, number, string][] = [
    ['water', 1.5, 'Water nearby to drink'],
    ['food', 1, 'Food around: berries, fish or nuts'],
    ['rocks', 1, 'Rocks or caves to hide in'],
    ['quiet', 1, 'A quiet spot, far from people'],
  ];
  for (const [id, weight, text] of questions) {
    if (answers[id]) {
      traits.push({ id, value: 1, high: text, low: text });
      weights[id] = weight;
    }
  }

  const ruleOuts: RuleOut[] = [
    { id: 'manmade', strength: ramp(stats.manMade, 0.2, 0.65), penalty: 0.75, reason: 'Looks like a building, a room or a road' },
    { id: 'open', strength: ramp(0.45 - stats.cover, 0, 0.3), penalty: 0.4, reason: 'Wide open, nowhere to hide' },
    { id: 'dark', strength: ramp(0.08 - stats.brightness, 0, 0.08), penalty: 0.3, reason: 'The picture is too dark to tell' },
  ];
  if (stats.brightness < 0.1) notes.push('IT IS VERY DARK. TRY MORE LIGHT');

  const result = combine(traits, weights, ruleOuts);
  return { percent: result.percent, reasons: result.reasons, marks: result.marks, notes };
}

/** What is read aloud: the percentage, the verdict, and the strongest clue. */
export function habitatSpeech(result: HabitatResult): string {
  const clue = result.reasons[0] ? ` ${result.reasons[0]}.` : '';
  return `${spokenResult(result.percent)}.${clue}`;
}
