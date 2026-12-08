// Scores a footprint-like dent in a photo of the ground as a probability.
//
// Like every score in this app, this is a heuristic for play, not science. The
// reasons shown (a clear edge, a shadowed hollow, disturbed ground, the size)
// are real things a tracker looks at, so he picks up real observation skills.
import { flatten, smooth } from './image_enhance.ts';
import { combine, spokenResult, type RuleOut, type Trait } from './probability.ts';

export type Surface = 'dirt' | 'grass' | 'snow';

export interface Point {
  x: number;
  y: number;
}

/** A Canadian loonie is 26.5 mm across. It is the scale in the picture. */
export const COIN_MM = 26.5;

export interface TrackInput {
  /** Grayscale picture, 0-255, row by row. */
  gray: Float32Array;
  width: number;
  height: number;
  surface: Surface;
  /** Where he tapped the toes and the heel, in picture pixels. */
  toe: Point;
  heel: Point;
  /** Two taps on opposite edges of the coin. Without it the size is not measured. */
  coin?: { a: Point; b: Point };
  /** His own foot length, for "N of your feet". */
  footLengthCm: number;
  /** Optional photo sharpness number (Laplacian variance); a very soft photo lowers the score. */
  sharpness?: number;
}

export interface TrackResult {
  percent: number;
  reasons: string[];
  marks: ('+' | '?')[];
  /** Print length in centimetres, or null with no coin. */
  lengthCm: number | null;
  /** How many of his feet long the print is, or null with no coin. */
  feet: number | null;
  /** Things worth saying that are not part of the score (no coin, washed-out snow...). */
  notes: string[];
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));
const ramp = (v: number, from: number, to: number): number => clamp01((v - from) / (to - from));
const dist = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);

/** The print's length from the toe and heel taps, scaled by the coin. */
export function printLengthCm(toe: Point, heel: Point, coin?: { a: Point; b: Point }): number | null {
  if (!coin) return null;
  const coinPixels = dist(coin.a, coin.b);
  const printPixels = dist(toe, heel);
  if (!(coinPixels > 2) || !(printPixels > 0)) return null;
  return (printPixels * COIN_MM) / coinPixels / 10;
}

/** The weights for each clue, by ground. */
const WEIGHTS: Record<Surface, Record<string, number>> = {
  dirt: { edge: 2, outline: 2, contrast: 1, texture: 1, size: 2 },
  grass: { edge: 1, outline: 1, contrast: 2, texture: 2, size: 2 },
  snow: { edge: 2, outline: 2, contrast: 2, texture: 0.5, size: 2 },
};

const SIZE_SMALL_CM = 20;
const SIZE_BIG_CM = 40;

export interface Measures {
  edgeRatio: number;
  /** The same, but for the change in texture (flattened grass has a different texture inside). */
  textureEdgeRatio: number;
  normality: number;
  closed: number;
  contrastZ: number;
  textureLog: number;
  washedOut: number;
}

/** Looks at the picture around the tapped print: the dent against the ground around it. */
export function trackMeasures(input: TrackInput): Measures | null {
  const { width, height, toe, heel } = input;
  const length = dist(toe, heel);
  if (!(length >= 8) || width < 16 || height < 16 || input.gray.length !== width * height) return null;

  const cx = (toe.x + heel.x) / 2;
  const cy = (toe.y + heel.y) / 2;
  const ux = (heel.x - toe.x) / length;
  const uy = (heel.y - toe.y) / length;
  const vx = -uy;
  const vy = ux;
  const A = length * 0.55;
  const B = length * 0.28;

  const flat = flatten(input.gray, width, height);
  const soft = smooth(flat, width, height, 1);
  const detail = new Float32Array(flat.length);
  const blurFine = smooth(flat, width, height, 3);
  for (let i = 0; i < detail.length; i += 1) detail[i] = (flat[i] as number) - (blurFine[i] as number);

  const energy = new Float32Array(flat.length);
  for (let i = 0; i < energy.length; i += 1) energy[i] = (detail[i] as number) ** 2;
  const energySmooth = smooth(energy, width, height, 2);
  const gx = new Float32Array(flat.length);
  const gy = new Float32Array(flat.length);
  const gt = new Float32Array(flat.length);
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const i = y * width + x;
      gx[i] = (soft[i + 1] as number) - (soft[i - 1] as number);
      gy[i] = (soft[i + width] as number) - (soft[i - width] as number);
      gt[i] = Math.hypot((energySmooth[i + 1] as number) - (energySmooth[i - 1] as number), (energySmooth[i + width] as number) - (energySmooth[i - width] as number));
    }
  }

  const half = Math.ceil(2.4 * Math.max(A, B));
  const x0 = Math.max(1, Math.floor(cx - half));
  const x1 = Math.min(width - 2, Math.ceil(cx + half));
  const y0 = Math.max(1, Math.floor(cy - half));
  const y1 = Math.min(height - 2, Math.ceil(cy + half));

  let inN = 0;
  let inSum = 0;
  let inDetail = 0;
  let ringN = 0;
  let ringSum = 0;
  let ringSq = 0;
  let ringDetail = 0;
  let ringGrad = 0;
  let ringTexGrad = 0;
  let edgeTexGrad = 0;
  let edgeN = 0;
  let edgeGrad = 0;
  let edgeNormal = 0;
  const SECTORS = 12;
  const sectorGrad = new Float64Array(SECTORS);
  const sectorN = new Float64Array(SECTORS);
  let bright = 0;
  let total = 0;

  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const i = y * width + x;
      const dx = x - cx;
      const dy = y - cy;
      const xu = dx * ux + dy * uy;
      const xv = dx * vx + dy * vy;
      const r = Math.sqrt((xu / A) ** 2 + (xv / B) ** 2);
      // Brightness is compared after smoothing, so blade-by-blade noise in grass does not hide a darker patch.
      const value = blurFine[i] as number;
      const grad = Math.hypot(gx[i] as number, gy[i] as number);
      total += 1;
      if ((input.gray[i] as number) >= 250) bright += 1;
      if (r <= 0.7) {
        inN += 1;
        inSum += value;
        inDetail += (detail[i] as number) ** 2;
      } else if (r >= 1.5 && r <= 2.3) {
        ringN += 1;
        ringSum += value;
        ringSq += value * value;
        ringDetail += (detail[i] as number) ** 2;
        ringGrad += grad;
        ringTexGrad += gt[i] as number;
      } else if (r >= 0.88 && r <= 1.12 && grad > 0) {
        edgeN += 1;
        edgeGrad += grad;
        edgeTexGrad += gt[i] as number;
        // Outward normal of the outline at this point, in picture coordinates.
        const nu = xu / (A * A);
        const nv = xv / (B * B);
        const nx = nu * ux + nv * vx;
        const ny = nu * uy + nv * vy;
        const nl = Math.hypot(nx, ny) || 1;
        edgeNormal += Math.abs(((gx[i] as number) * nx + (gy[i] as number) * ny) / nl);
        const sector = Math.min(SECTORS - 1, Math.floor(((Math.atan2(xv, xu) + Math.PI) / (2 * Math.PI)) * SECTORS));
        sectorGrad[sector] = (sectorGrad[sector] as number) + grad;
        sectorN[sector] = (sectorN[sector] as number) + 1;
      }
    }
  }
  if (inN < 20 || ringN < 40 || edgeN < 20) return null;

  const meanIn = inSum / inN;
  const meanRing = ringSum / ringN;
  const sdRing = Math.sqrt(Math.max(1, ringSq / ringN - meanRing * meanRing));
  const ringGradMean = ringGrad / ringN + 1e-6;
  const edgeMean = edgeGrad / edgeN;
  let strongSectors = 0;
  let usedSectors = 0;
  for (let s = 0; s < SECTORS; s += 1) {
    if ((sectorN[s] as number) > 0) {
      usedSectors += 1;
      if ((sectorGrad[s] as number) / (sectorN[s] as number) > ringGradMean * 1.3) strongSectors += 1;
    }
  }
  const inSd = Math.sqrt(inDetail / inN) + 1e-3;
  const ringSd = Math.sqrt(ringDetail / ringN) + 1e-3;

  return {
    edgeRatio: edgeMean / ringGradMean,
    textureEdgeRatio: edgeTexGrad / edgeN / (ringTexGrad / ringN + 1e-6),
    normality: edgeGrad > 0 ? edgeNormal / edgeGrad : 0,
    closed: usedSectors > 0 ? strongSectors / usedSectors : 0,
    contrastZ: Math.abs(meanIn - meanRing) / sdRing,
    textureLog: Math.abs(Math.log(inSd / ringSd)),
    washedOut: total > 0 ? bright / total : 0,
  };
}

export function analyseTrack(input: TrackInput): TrackResult {
  const lengthCm = printLengthCm(input.toe, input.heel, input.coin);
  const feet = lengthCm !== null && input.footLengthCm > 0 ? Math.round((lengthCm / input.footLengthCm) * 10) / 10 : null;
  const notes: string[] = [];
  if (lengthCm === null) notes.push('NO COIN, SO THE SIZE WAS NOT MEASURED');

  const m = trackMeasures(input);
  if (!m) {
    notes.push('COULD NOT SEE THE PRINT WELL. TRY TAPPING TOES AND HEEL AGAIN');
    return { percent: combine([], {}, []).percent, reasons: [], marks: [], lengthCm, feet, notes };
  }

  const edge = Math.max(ramp(m.edgeRatio, 1.1, 2.2), ramp(m.textureEdgeRatio, 1.2, 2.4));
  // Under light from one side, a dent's rim only shows on two sides (about 40% of the outline), so that is enough.
  const outline = ramp(m.normality, 0.68, 0.9) * ramp(m.closed, 0.1, 0.4);
  const contrast = ramp(m.contrastZ, 0.4, 2);
  const texture = ramp(m.textureLog, 0.15, 0.8);
  const traits: Trait[] = [
    { id: 'edge', value: edge, high: 'A clear edge around the dent', low: 'The edge is soft and blurry' },
    { id: 'outline', value: outline, high: 'The edge goes right round, like a print', low: 'The edge does not make a print shape' },
    { id: 'contrast', value: contrast, high: 'The dent stands out from the ground', low: 'The dent hardly shows' },
    { id: 'texture', value: texture, high: 'The ground looks pressed or disturbed here', low: 'The ground looks the same all over' },
  ];
  if (lengthCm !== null) {
    // The size only matters if there is a dent to measure.
    const evidence = clamp01(((edge + outline + contrast) / 3) * 1.5);
    traits.push({
      id: 'size',
      value: ramp(lengthCm, SIZE_SMALL_CM, SIZE_BIG_CM) * (lengthCm > 90 ? 0.4 : 1) * evidence,
      high: feet !== null ? `A big print: ${feet.toFixed(1)} of your feet long` : 'A big print',
      low: evidence < 0.2 ? 'No clear print to measure' : 'A small print',
    });
  }

  const person = lengthCm !== null && input.footLengthCm > 0 ? ramp(1.3 - lengthCm / input.footLengthCm, 0, 0.3) * ramp(lengthCm / input.footLengthCm, 0.6, 0.8) : 0;
  const ruleOuts: RuleOut[] = [
    {
      id: 'small',
      strength: lengthCm !== null ? 1 - ramp(lengthCm, 10, 18) : 0,
      penalty: 0.8,
      reason: 'Small, like an animal paw',
    },
    {
      id: 'person',
      strength: person,
      penalty: 0.5,
      reason: 'About the size of a person’s foot',
    },
    {
      id: 'blurry',
      strength: input.sharpness !== undefined ? 1 - ramp(input.sharpness, 8, 20) : 0,
      penalty: 0.5,
      reason: 'The photo is blurry, so it is hard to tell',
    },
    {
      id: 'washed',
      strength: input.surface === 'snow' ? ramp(m.washedOut, 0.25, 0.6) : 0,
      penalty: 0.4,
      reason: 'Too bright: the snow is washed out',
    },
  ];
  if (input.surface === 'snow' && m.washedOut > 0.4) notes.push('THE SNOW IS VERY BRIGHT. TRY SOME SHADE');

  const result = combine(traits, WEIGHTS[input.surface], ruleOuts);
  return { percent: result.percent, reasons: result.reasons, marks: result.marks, lengthCm, feet, notes };
}

/** What is read aloud for a result: the percentage, the verdict, and the size if it was measured. */
export function trackSpeech(result: TrackResult): string {
  const size = result.feet !== null ? ` This print is ${result.feet.toFixed(1)} of your feet long.` : '';
  return `${spokenResult(result.percent)}.${size}`;
}
