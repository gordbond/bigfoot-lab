// The one place that produces every percentage and verdict string.
//
// The scores are heuristic and for play, not science. The reasons shown are
// real ecology and acoustics, so he learns real observation skills. The
// numbers are clamped to [PROB_MIN, PROB_MAX] so the tool never confirms or
// debunks Bigfoot: never 0%, never 100%, and weak readings always say more
// evidence is needed.

export const PROB_MIN = 2;
export const PROB_MAX = 97;

export interface Trait {
  id: string;
  /** 0 (absent) to 1 (very strong). */
  value: number;
  /** Shown when the trait is strong. */
  high: string;
  /** Shown when the trait is weak. */
  low: string;
}

export interface RuleOut {
  id: string;
  /** 0 (not seen) to 1 (clearly seen). */
  strength: number;
  /** 0 to 1: the share of the score removed at full strength. */
  penalty: number;
  /** Shown when the strength is 0.5 or more. */
  reason: string;
}

export interface ProbabilityResult {
  percent: number;
  reasons: string[];
  /** For each reason: '+' if it counts for a print or sound, '?' if it counts against. */
  marks: ('+' | '?')[];
}

const REASON_HIGH = 0.65;
const REASON_LOW = 0.35;
const RULE_OUT_SHOWN = 0.5;
const MAX_REASONS = 4;

/** Rounds to an integer in [PROB_MIN, PROB_MAX]. NaN counts as the floor. */
export function clampProbability(value: number): number {
  if (Number.isNaN(value)) return PROB_MIN;
  return Math.min(PROB_MAX, Math.max(PROB_MIN, Math.round(value)));
}

function unit(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

/**
 * Weighted average of the traits (as a percentage), reduced by each rule-out,
 * then clamped. A trait without a weight counts as 1. A rule-out can lower the
 * score but never below PROB_MIN.
 */
export function combine(
  traits: Trait[],
  weights: Record<string, number>,
  ruleOuts: RuleOut[] = [],
): ProbabilityResult {
  let weighted = 0;
  let total = 0;
  const strongest: { weight: number; text: string; mark: '+' | '?' }[] = [];
  for (const trait of traits) {
    const raw = weights[trait.id] ?? 1;
    const weight = Number.isFinite(raw) && raw > 0 ? raw : 0;
    const value = unit(trait.value);
    weighted += value * weight;
    total += weight;
    if (value >= REASON_HIGH) strongest.push({ weight, text: trait.high, mark: '+' });
    else if (value <= REASON_LOW) strongest.push({ weight, text: trait.low, mark: '?' });
  }

  let score = total > 0 ? (weighted / total) * 100 : 0;
  const reasons: string[] = [];
  const marks: ('+' | '?')[] = [];
  for (const ruleOut of ruleOuts) {
    const strength = unit(ruleOut.strength);
    score *= 1 - unit(ruleOut.penalty) * strength;
    if (strength >= RULE_OUT_SHOWN) {
      reasons.push(ruleOut.reason);
      marks.push('?');
    }
  }
  // Heaviest-weighted traits first; the sort is stable, so ties keep input order.
  strongest.sort((a, b) => b.weight - a.weight);
  reasons.push(...strongest.map((entry) => entry.text));
  marks.push(...strongest.map((entry) => entry.mark));

  return { percent: clampProbability(score), reasons: reasons.slice(0, MAX_REASONS), marks: marks.slice(0, MAX_REASONS) };
}

/** Readings below this score end with "more evidence needed"; stronger ones don't. */
const EVIDENCE_BELOW = 50;

/**
 * Wording is neutral so it fits sound, camera and track readings alike. It is
 * never a confirmation, even at the top of the range.
 */
export function verdictText(percent: number): string {
  const p = clampProbability(percent);
  if (p <= 15) return 'Very faint. Keep looking, more evidence needed';
  if (p <= 35) return 'A small clue. Try another angle, more evidence needed';
  if (p < EVIDENCE_BELOW) return 'Interesting! Worth a closer look, more evidence needed';
  if (p <= 80) return 'Strong clues! Check the area carefully';
  return 'Very strong clues! Keep gathering evidence';
}

export function formatPercent(percent: number): string {
  return `${clampProbability(percent)}%`;
}

/** Text for read-aloud: the number in words, then the verdict. */
export function spokenResult(percent: number): string {
  const p = clampProbability(percent);
  return `${p} percent. ${verdictText(p)}`;
}
