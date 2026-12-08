import { describe, expect, it } from 'vitest';
import goldenJson from './golden/probability.json';
import { findForbidden } from './forbidden';
import {
  PROB_MAX,
  PROB_MIN,
  clampProbability,
  combine,
  formatPercent,
  spokenResult,
  verdictText,
  type RuleOut,
  type Trait,
} from '../src/core/probability';

interface GoldenCase {
  name: string;
  traits: Trait[];
  weights: Record<string, number>;
  ruleOuts: RuleOut[];
  percent: number;
  reasons: string[];
}
const golden = goldenJson as GoldenCase[];

const ODD = [NaN, Infinity, -Infinity, -1, 0, 0.5, 1, 2, 1e308, -1e308, Number.MAX_VALUE, Number.MIN_VALUE];

// Small seeded generator so a failing property case can be replayed.
function rng(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

describe('clampProbability', () => {
  it('rounds and clamps to [2, 97]', () => {
    expect(clampProbability(0)).toBe(2);
    expect(clampProbability(100)).toBe(97);
    expect(clampProbability(55.4)).toBe(55);
    expect(clampProbability(55.5)).toBe(56);
    expect(clampProbability(NaN)).toBe(2);
    expect(clampProbability(Infinity)).toBe(97);
    expect(clampProbability(-Infinity)).toBe(2);
  });
});

describe('combine', () => {
  it('always gives an integer in [2, 97] for 10,000 random and odd inputs', () => {
    const rand = rng(12345);
    const pick = (): number => (rand() < 0.5 ? (ODD[Math.floor(rand() * ODD.length)] as number) : rand() * 4 - 1);
    for (let i = 0; i < 10000; i += 1) {
      const traits: Trait[] = Array.from({ length: Math.floor(rand() * 5) }, (_, n) => ({
        id: `t${n}`,
        value: pick(),
        high: 'high',
        low: 'low',
      }));
      const weights: Record<string, number> = {};
      for (const trait of traits) if (rand() < 0.7) weights[trait.id] = pick();
      const ruleOuts: RuleOut[] = Array.from({ length: Math.floor(rand() * 3) }, (_, n) => ({
        id: `r${n}`,
        strength: pick(),
        penalty: pick(),
        reason: 'rule-out',
      }));
      const { percent } = combine(traits, weights, ruleOuts);
      expect(Number.isInteger(percent)).toBe(true);
      expect(percent).toBeGreaterThanOrEqual(PROB_MIN);
      expect(percent).toBeLessThanOrEqual(PROB_MAX);
    }
  });

  it('rule-outs lower the score but never below the floor', () => {
    const traits: Trait[] = [{ id: 'a', value: 0.9, high: 'h', low: 'l' }];
    const plain = combine(traits, {}).percent;
    const owl: RuleOut = { id: 'owl', strength: 1, penalty: 0.5, reason: 'owl' };
    expect(combine(traits, {}, [owl]).percent).toBeLessThan(plain);
    const heavy: RuleOut = { id: 'all', strength: 1, penalty: 1, reason: 'all' };
    expect(combine(traits, {}, [heavy, heavy, heavy]).percent).toBe(PROB_MIN);
  });

  it('returns the floor with no traits or no weight', () => {
    expect(combine([], {}).percent).toBe(PROB_MIN);
    expect(combine([{ id: 'a', value: 1, high: 'h', low: 'l' }], { a: 0 }).percent).toBe(PROB_MIN);
  });

  it('shows at most four reasons', () => {
    const traits: Trait[] = Array.from({ length: 8 }, (_, n) => ({ id: `t${n}`, value: 1, high: `high ${n}`, low: 'l' }));
    expect(combine(traits, {}).reasons).toHaveLength(4);
  });

  it('marks each reason + (for) or ? (against), matching the reasons one for one', () => {
    const traits: Trait[] = [
      { id: 'a', value: 0.9, high: 'strong a', low: 'weak a' },
      { id: 'b', value: 0.1, high: 'strong b', low: 'weak b' },
    ];
    const owl: RuleOut = { id: 'owl', strength: 1, penalty: 0.5, reason: 'owl' };
    const result = combine(traits, {}, [owl]);
    expect(result.reasons).toEqual(['owl', 'strong a', 'weak b']);
    expect(result.marks).toEqual(['?', '+', '?']);
    expect(result.marks).toHaveLength(result.reasons.length);
  });

  describe('golden cases', () => {
    for (const item of golden) {
      it(item.name, () => {
        const result = combine(item.traits, item.weights, item.ruleOuts);
        expect(result.percent).toBe(item.percent);
        expect(result.reasons).toEqual(item.reasons);
      });
    }
  });
});

describe('wording', () => {
  it('every verdict below 50 ends with "more evidence needed"; 50 and up do not need it', () => {
    for (let p = PROB_MIN; p <= PROB_MAX; p += 1) {
      const hedged = verdictText(p).endsWith('more evidence needed');
      expect(hedged, `${p}`).toBe(p < 50);
      expect(spokenResult(p).endsWith('more evidence needed'), `${p}`).toBe(p < 50);
    }
  });

  it('never uses the word "signal", so it suits camera and track readings', () => {
    for (let p = PROB_MIN; p <= PROB_MAX; p += 1) expect(verdictText(p)).not.toMatch(/signal/i);
  });

  it('verdicts, spoken text, percentages and golden reasons use no forbidden words', () => {
    const texts: string[] = [];
    for (let p = PROB_MIN; p <= PROB_MAX; p += 1) {
      texts.push(verdictText(p), spokenResult(p), formatPercent(p), `${formatPercent(p)} ${verdictText(p)}`);
    }
    for (const item of golden) {
      for (const trait of item.traits) texts.push(trait.high, trait.low);
      for (const ruleOut of item.ruleOuts) texts.push(ruleOut.reason);
    }
    for (const text of texts) expect(findForbidden(text), text).toEqual([]);
  });

  it('formatted out-of-range values never print 0% or 100%', () => {
    expect(formatPercent(0)).toBe('2%');
    expect(formatPercent(100)).toBe('97%');
    expect(spokenResult(-50)).toMatch(/^2 percent\./);
  });

  it('the lint itself catches the forbidden wording', () => {
    for (const bad of ['Bigfoot confirmed', 'It is a hoax', 'a fake print', 'No proof', 'debunked', 'now 100%', 'only 0%']) {
      expect(findForbidden(bad), bad).not.toEqual([]);
    }
    expect(findForbidden('60% and 10% and 97%')).toEqual([]);
  });
});
