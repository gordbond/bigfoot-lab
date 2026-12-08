// The Listening Device brain: finds sound events in a stream of frames and
// scores them as a percentage through the P1 engine.
//
// Like every score in this app, these are heuristics for play, not science.
// The reasons shown (steady note, quiet woods, sharp knocks...) are real
// acoustics, so he picks up real listening skills.
import { TONAL_MIN, type FrameFeatures } from './audio_features.ts';
import { combine, type RuleOut, type Trait } from './probability.ts';

const MIN_EVENT_MS = 150;
const MAX_EVENT_MS = 12000;
/** How long the sound must stay quiet before an event is over. */
const HANGOVER_MS = 1200;
const START_ABOVE_FLOOR_DB = 10;
const KEEP_ABOVE_FLOOR_DB = 6;
/** Never start an event on a sound quieter than this (dBFS). */
const ABSOLUTE_MIN_DB = -60;
const PRE_FRAMES = 3;

/** Readings at or above this are highlighted on screen. */
export const STRONG_PERCENT = 45;
/** Below this the reading is just noise, not worth a profile name. */
const NAMED_PERCENT = 20;

export type Profile = 'whoop' | 'knock' | 'none';

export interface EventScore {
  percent: number;
  reasons: string[];
  marks: ('+' | '?')[];
  /** Short name for the best-matching sound, like WHOOP-LIKE. */
  label: string;
  profile: Profile;
  durationMs: number;
}

export interface DetectedEvent {
  startMs: number;
  endMs: number;
  score: EventScore;
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));
const ramp = (v: number, from: number, to: number): number => clamp01((v - from) / (to - from));

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)))] as number;
}

function median(values: number[]): number {
  return percentile([...values].sort((a, b) => a - b), 0.5);
}

interface Measures {
  durationMs: number;
  tonalFraction: number;
  meanHz: number;
  rangeOctaves: number;
  riseOctaves: number;
  onsets: number[];
  /** Average drop in dB after a knock (bigger is sharper). */
  sharpness: number;
  regularFraction: number;
  syllablesPerSecond: number;
  lowShare: number;
  centroidHz: number;
}

function measure(frames: FrameFeatures[]): Measures {
  const first = frames[0] as FrameFeatures;
  const last = frames[frames.length - 1] as FrameFeatures;
  // Frame centres span the event; add one hop so a single frame still has a length.
  const hopMs = frames.length > 1 ? (last.timeMs - first.timeMs) / (frames.length - 1) : 0;
  const durationMs = last.timeMs - first.timeMs + hopMs;

  const tonal = frames.filter((f) => f.tonality >= TONAL_MIN);
  const tonalFraction = tonal.length / frames.length;

  // Pitch track over the tonal frames, smoothed with a median of three.
  const pitches = tonal.map((f) => f.peakHz).filter((hz) => hz > 0);
  const smooth = pitches.map((_, i) => median(pitches.slice(Math.max(0, i - 1), i + 2)));
  const sorted = [...smooth].sort((a, b) => a - b);
  const p10 = percentile(sorted, 0.1);
  const p90 = percentile(sorted, 0.9);
  const meanHz = median(smooth);
  const rangeOctaves = p10 > 0 ? Math.log2(p90 / p10) : 0;
  const third = Math.max(1, Math.floor(smooth.length / 3));
  const startHz = median(smooth.slice(0, third));
  const endHz = median(smooth.slice(-third));
  const riseOctaves = startHz > 0 && endHz > 0 ? Math.log2(endHz / startHz) : 0;

  // Knocks: a sudden jump in loudness that peaks at once and dies away fast (down 20 dB within
  // 400 ms). A sound that starts suddenly and stays up (a whoop, a held note) is not a knock.
  const onsets: number[] = [];
  const drops: number[] = [];
  let lastOnset = -1e9;
  for (let i = 1; i < frames.length; i += 1) {
    const f = frames[i] as FrameFeatures;
    const before = Math.min(...frames.slice(Math.max(0, i - 3), i).map((g) => g.db));
    if (f.db - before < 10 || f.timeMs - lastOnset < 120) continue;
    const span = frames.filter((g) => g.timeMs >= f.timeMs && g.timeMs <= f.timeMs + 400);
    const top = span.reduce((a, b) => (b.db > a.db ? b : a), f);
    if (top.timeMs - f.timeMs > 100) continue; // a slow build-up (a hoot, a whoop) is not a knock
    const later = span.filter((g) => g.timeMs > top.timeMs + 100).map((g) => g.db);
    if (later.length === 0) continue;
    const drop = top.db - Math.min(...later);
    if (drop >= 20) {
      onsets.push(f.timeMs);
      drops.push(drop);
      lastOnset = f.timeMs;
    }
  }
  const intervals = onsets.slice(1).map((t, i) => t - (onsets[i] as number));
  const regular = intervals.filter((ms) => ms >= 150 && ms <= 2500).length;

  // Syllables: loudness peaks per second (talking is roughly 3 to 6 a second).
  let peaks = 0;
  for (let i = 2; i < frames.length - 2; i += 1) {
    const db = (frames[i] as FrameFeatures).db;
    const around = [frames[i - 2], frames[i - 1], frames[i + 1], frames[i + 2]].map((g) => (g as FrameFeatures).db);
    if (db > Math.max(...around) && db - Math.min(...around) >= 4) peaks += 1;
  }

  const avg = (pick: (f: FrameFeatures) => number): number => frames.reduce((sum, f) => sum + pick(f), 0) / frames.length;

  return {
    durationMs,
    tonalFraction,
    meanHz,
    rangeOctaves,
    riseOctaves,
    onsets,
    sharpness: drops.length > 0 ? drops.reduce((a, b) => a + b, 0) / drops.length : 0,
    regularFraction: intervals.length > 0 ? regular / intervals.length : 0,
    syllablesPerSecond: durationMs > 0 ? peaks / (durationMs / 1000) : 0,
    lowShare: avg((f) => f.lowShare),
    centroidHz: avg((f) => f.centroidHz),
  };
}

const NONE: EventScore = { percent: 2, reasons: [], marks: [], label: 'JUST NOISE', profile: 'none', durationMs: 0 };

/** Scores the frames of one sound event. `floorDb` is the background noise level around it. */
export function scoreEvent(frames: FrameFeatures[], floorDb: number): EventScore {
  if (frames.length < 2) return NONE;
  const m = measure(frames);
  if (m.durationMs < MIN_EVENT_MS) return { ...NONE, durationMs: m.durationMs };

  const seconds = m.durationMs / 1000;
  const duration = seconds < 0.4 ? 0 : seconds < 1.2 ? ramp(seconds, 0.4, 1.2) : seconds <= 6 ? 1 : Math.max(0.3, 1 - (seconds - 6) / 8);
  const quiet = 1 - ramp(floorDb, -60, -35);
  const pitchLow = 1 - ramp(Math.log2(Math.max(m.meanHz, 1) / 400), 0, Math.log2(1500 / 400));

  const whoopTraits: Trait[] = [
    { id: 'duration', value: duration, high: 'A long call', low: 'A short sound' },
    { id: 'tonal', value: ramp(m.tonalFraction, 0.2, 0.8), high: 'A clear, singing tone', low: 'Mostly noise, not a clear tone' },
    {
      id: 'glide',
      value: ramp(m.rangeOctaves, 0, 1),
      high: m.riseOctaves >= 0.25 ? 'A long rising call' : 'The pitch sweeps up and down',
      low: 'The pitch stays flat',
    },
    { id: 'pitchLow', value: pitchLow, high: 'A deep voice', low: 'A high-pitched sound' },
    { id: 'quiet', value: quiet, high: 'Quiet woods', low: 'Noisy around here' },
  ];
  const whoopWeights = { duration: 1, tonal: 2, glide: 2, pitchLow: 1, quiet: 1 };

  const count = m.onsets.length;
  const knockTraits: Trait[] = [
    { id: 'knocks', value: count === 0 ? 0 : count === 1 ? 0.25 : count === 2 ? 0.7 : 1, high: 'Several sharp knocks', low: 'No knocks heard' },
    { id: 'spacing', value: m.regularFraction, high: 'Knocks with a steady beat', low: 'No steady beat' },
    { id: 'sharp', value: ramp(m.sharpness, 20, 40), high: 'Short, sharp sounds', low: 'Sounds fade out slowly' },
    { id: 'wood', value: 1 - ramp(m.centroidHz, 1500, 4000), high: 'A hollow, woody sound', low: 'A high, thin sound' },
    { id: 'quiet', value: quiet, high: 'Quiet woods', low: 'Noisy around here' },
  ];
  const knockWeights = { knocks: 3, spacing: 2, sharp: 2, wood: 1, quiet: 1 };

  const steady = 1 - ramp(m.rangeOctaves, 0.1, 0.4);
  const owlPitch = m.meanHz >= 250 && m.meanHz <= 800 ? 1 : 0;
  const ruleOuts: RuleOut[] = [
    {
      id: 'owl',
      strength: m.tonalFraction >= 0.5 ? steady * owlPitch : 0,
      penalty: 0.6,
      reason: 'One steady note, like an owl',
    },
    {
      id: 'coyote',
      strength: m.tonalFraction >= 0.4 ? ramp(m.meanHz, 600, 900) : 0,
      penalty: 0.8,
      reason: 'High and wavering, like a coyote',
    },
    {
      id: 'wind',
      strength: count <= 1 ? ramp(0.5 - m.tonalFraction, 0, 0.3) * ramp(m.lowShare, 0.4, 0.7) : 0,
      penalty: 0.8,
      reason: 'Low and rumbly, like wind',
    },
    {
      id: 'voice',
      strength:
        m.tonalFraction >= 0.25 && m.meanHz >= 80 && m.meanHz <= 400 ? ramp(m.syllablesPerSecond, 2, 4) : 0,
      penalty: 0.8,
      reason: 'Sounds like someone talking',
    },
  ];

  const whoop = combine(whoopTraits, whoopWeights, ruleOuts);
  const knock = combine(knockTraits, knockWeights, ruleOuts);
  const best = knock.percent > whoop.percent ? { ...knock, profile: 'knock' as const, label: 'KNOCK-LIKE' } : { ...whoop, profile: 'whoop' as const, label: 'WHOOP-LIKE' };
  if (best.percent < NAMED_PERCENT) {
    return { percent: best.percent, reasons: best.reasons, marks: best.marks, label: 'JUST NOISE', profile: 'none', durationMs: m.durationMs };
  }
  return { percent: best.percent, reasons: best.reasons, marks: best.marks, label: best.label, profile: best.profile, durationMs: m.durationMs };
}

/** Watches the frames go by, tracks the background level and reports each finished event. */
export class EventDetector {
  private floor: number | null = null;
  private active: FrameFeatures[] = [];
  private recent: FrameFeatures[] = [];
  private lastLoudMs = 0;
  private loudRun = 0;

  /** Background noise level (dBFS), or null before the first frame. */
  get floorDb(): number | null {
    return this.floor;
  }

  get inEvent(): boolean {
    return this.active.length > 0;
  }

  /** The score of the event so far, or null when there is none (or it is too short to judge). */
  live(): EventScore | null {
    if (this.active.length < 6) return null;
    return scoreEvent(this.active, this.floor ?? -70);
  }

  push(frame: FrameFeatures): DetectedEvent | null {
    if (this.floor === null) this.floor = frame.db;
    const floor = this.floor;

    if (this.active.length === 0) {
      // The floor follows quiet quickly and rises only slowly, so a long sound does not become "normal".
      this.floor = frame.db < floor ? floor + (frame.db - floor) * 0.3 : floor + (frame.db - floor) * 0.01;
      const loud = frame.db > Math.max(floor + START_ABOVE_FLOOR_DB, ABSOLUTE_MIN_DB);
      this.loudRun = loud ? this.loudRun + 1 : 0;
      this.recent.push(frame);
      if (this.recent.length > PRE_FRAMES + 1) this.recent.shift();
      if (this.loudRun >= 2) {
        this.active = [...this.recent];
        this.lastLoudMs = frame.timeMs;
        this.recent = [];
        this.loudRun = 0;
      }
      return null;
    }

    this.active.push(frame);
    if (frame.db > floor + KEEP_ABOVE_FLOOR_DB) this.lastLoudMs = frame.timeMs;
    const startMs = (this.active[0] as FrameFeatures).timeMs;
    const quietFor = frame.timeMs - this.lastLoudMs;
    if (quietFor >= HANGOVER_MS || frame.timeMs - startMs >= MAX_EVENT_MS) return this.finish();
    return null;
  }

  /** Ends any event in progress (when listening stops). */
  flush(): DetectedEvent | null {
    return this.active.length > 0 ? this.finish() : null;
  }

  private finish(): DetectedEvent {
    const floor = this.floor ?? -70;
    // Drop the quiet tail so it does not water down the measurements.
    let end = this.active.length;
    while (end > 2 && (this.active[end - 1] as FrameFeatures).timeMs > this.lastLoudMs) end -= 1;
    const frames = this.active.slice(0, end);
    this.active = [];
    this.recent = [];
    this.loudRun = 0;
    return {
      startMs: (frames[0] as FrameFeatures).timeMs,
      endMs: (frames[frames.length - 1] as FrameFeatures).timeMs,
      score: scoreEvent(frames, floor),
    };
  }
}

/** Runs a whole recording through the detector (for tests and the fixture script). */
export function detectEvents(frames: FrameFeatures[]): DetectedEvent[] {
  const detector = new EventDetector();
  const events: DetectedEvent[] = [];
  for (const frame of frames) {
    const event = detector.push(frame);
    if (event) events.push(event);
  }
  const last = detector.flush();
  if (last) events.push(last);
  return events;
}
