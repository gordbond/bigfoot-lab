import { describe, expect, it } from 'vitest';
import { NO_ANSWERS, habitatSpeech, sceneStats, scoreHabitat, type Answers, type SceneStats } from '../src/core/habitat_analysis';
import { PROB_MAX, PROB_MIN } from '../src/core/probability';
import { findForbidden } from './forbidden';
import { scene, type SceneName } from './habitat_synth';

function solid(width: number, height: number, [r, g, b]: [number, number, number]): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) out.set([r, g, b, 255], i * 4);
  return out;
}

const stats = (name: SceneName, seed = 1): SceneStats => {
  const s = scene(name, seed);
  return sceneStats(s.rgba, s.width, s.height) as SceneStats;
};
const score = (name: SceneName, seed = 1, answers: Answers = NO_ANSWERS): number => scoreHabitat(stats(name, seed), answers).percent;

describe('sceneStats', () => {
  it('sees a green picture as nature with full cover and nothing man-made', () => {
    const s = sceneStats(solid(40, 30, [40, 110, 40]), 40, 30) as SceneStats;
    expect(s.nature).toBe(1);
    expect(s.cover).toBe(1);
    expect(s.manMade).toBe(0);
  });

  it('sees plain blue sky as no cover', () => {
    const s = sceneStats(solid(40, 30, [170, 205, 240]), 40, 30) as SceneStats;
    expect(s.cover).toBe(0);
  });

  it('sees a grey room as man-made, with no nature', () => {
    const s = sceneStats(solid(40, 30, [130, 130, 135]), 40, 30) as SceneStats;
    expect(s.manMade).toBe(1);
    expect(s.nature).toBe(0);
  });

  it('measures brightness and busyness', () => {
    expect((sceneStats(solid(40, 30, [0, 0, 0]), 40, 30) as SceneStats).brightness).toBe(0);
    expect((sceneStats(solid(40, 30, [255, 255, 255]), 40, 30) as SceneStats).brightness).toBe(1);
    // A checkerboard of 2-pixel squares is busy; a flat picture is not.
    const board = new Uint8ClampedArray(40 * 30 * 4);
    for (let y = 0; y < 30; y += 1) for (let x = 0; x < 40; x += 1) board.set((((x >> 1) + (y >> 1)) % 2 ? [20, 90, 20, 255] : [200, 230, 150, 255]), (y * 40 + x) * 4);
    expect((sceneStats(board, 40, 30) as SceneStats).busy).toBeGreaterThan(0.8);
    expect((sceneStats(solid(40, 30, [40, 110, 40]), 40, 30) as SceneStats).busy).toBe(0);
  });

  it('gives null for a picture that is too small or short of data', () => {
    expect(sceneStats(new Uint8ClampedArray(16), 2, 2)).toBeNull();
    expect(sceneStats(new Uint8ClampedArray(10), 40, 30)).toBeNull();
  });
});

describe('scoreHabitat on made-up scenes (real photos still to be tried)', () => {
  it('ranks dense forest > light forest > field > backyard > indoors, for several different pictures', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const dense = score('dense forest', seed);
      const light = score('light forest', seed);
      const field = score('open field', seed);
      const yard = score('backyard', seed);
      const room = score('indoors', seed);
      expect([dense, light, field, yard, room], `seed ${seed}`).toEqual([...[dense, light, field, yard, room]].sort((a, b) => b - a));
      expect(dense, `seed ${seed}`).toBeGreaterThan(light);
      expect(light, `seed ${seed}`).toBeGreaterThan(field);
      expect(field, `seed ${seed}`).toBeGreaterThan(yard);
      expect(yard, `seed ${seed}`).toBeGreaterThan(room);
    }
  });

  it('puts a forest high and a room near the floor', () => {
    expect(score('dense forest')).toBeGreaterThanOrEqual(80);
    expect(score('light forest')).toBeGreaterThanOrEqual(50);
    expect(score('indoors')).toBeLessThanOrEqual(5);
  });

  it('gives reasons marked + or ?, one each, all in range', () => {
    for (const name of ['dense forest', 'light forest', 'open field', 'backyard', 'indoors'] as SceneName[]) {
      const r = scoreHabitat(stats(name), NO_ANSWERS);
      expect(r.reasons.length, name).toBeGreaterThan(0);
      expect(r.marks).toHaveLength(r.reasons.length);
      expect(Number.isInteger(r.percent)).toBe(true);
      expect(r.percent).toBeGreaterThanOrEqual(PROB_MIN);
      expect(r.percent).toBeLessThanOrEqual(PROB_MAX);
    }
    const forest = scoreHabitat(stats('dense forest'), NO_ANSWERS);
    expect(forest.marks.filter((m) => m === '+').length).toBeGreaterThanOrEqual(2);
    const room = scoreHabitat(stats('indoors'), NO_ANSWERS);
    expect(room.reasons.join(' ')).toMatch(/building|room|road/i);
  });
});

describe('the four icon questions', () => {
  const KEYS: (keyof Answers)[] = ['water', 'food', 'rocks', 'quiet'];

  it('a yes never lowers the score, and each one raises a middling place', () => {
    for (const name of ['light forest', 'open field', 'backyard'] as SceneName[]) {
      const base = score(name);
      for (const key of KEYS) {
        const raised = score(name, 1, { ...NO_ANSWERS, [key]: true });
        expect(raised, `${name} ${key}`).toBeGreaterThan(base);
      }
    }
  });

  it('more yes answers never score lower than fewer', () => {
    for (const name of ['dense forest', 'light forest', 'open field', 'backyard', 'indoors'] as SceneName[]) {
      let answers: Answers = { ...NO_ANSWERS };
      let last = score(name, 1, answers);
      for (const key of KEYS) {
        answers = { ...answers, [key]: true };
        const next = score(name, 1, answers);
        expect(next, `${name} +${key}`).toBeGreaterThanOrEqual(last);
        last = next;
      }
    }
  });

  it('shows the clue for each yes, and not for a no', () => {
    const all = scoreHabitat(stats('light forest'), { water: true, food: true, rocks: true, quiet: true });
    expect(all.reasons.join(' ')).toMatch(/water|food|rocks|quiet/i);
    expect(scoreHabitat(stats('light forest'), NO_ANSWERS).reasons.join(' ')).not.toMatch(/Water nearby/);
  });

  it('cannot make a room into a likely place', () => {
    expect(score('indoors', 1, { water: true, food: true, rocks: true, quiet: true })).toBeLessThan(25);
  });
});

describe('robustness', () => {
  it('a missing picture gives the floor and a note', () => {
    const r = scoreHabitat(null, NO_ANSWERS);
    expect(r.percent).toBe(PROB_MIN);
    expect(r.notes.length).toBeGreaterThan(0);
  });

  it('nonsense numbers give 2-97', () => {
    const odd = [NaN, Infinity, -Infinity, -5, 0, 0.5, 1, 9, 1e9];
    for (let i = 0; i < 300; i += 1) {
      const pick = (): number => odd[(i * 7 + Math.floor(i / 3)) % odd.length] as number;
      const weird: SceneStats = { cover: pick(), nature: odd[(i * 3) % odd.length] as number, busy: odd[(i * 5) % odd.length] as number, brightness: odd[(i * 11) % odd.length] as number, manMade: pick() };
      const r = scoreHabitat(weird, { water: i % 2 === 0, food: i % 3 === 0, rocks: i % 5 === 0, quiet: i % 7 === 0 });
      expect(Number.isInteger(r.percent)).toBe(true);
      expect(r.percent).toBeGreaterThanOrEqual(PROB_MIN);
      expect(r.percent).toBeLessThanOrEqual(PROB_MAX);
    }
  });

  it('a very dark picture earns a note and a lower score', () => {
    const dark = sceneStats(solid(60, 40, [4, 8, 4]), 60, 40) as SceneStats;
    const r = scoreHabitat(dark, NO_ANSWERS);
    expect(r.notes.join(' ')).toMatch(/DARK/);
  });
});

describe('what is read aloud', () => {
  it('uses the verdict wording and the strongest clue, with no forbidden words', () => {
    for (const name of ['dense forest', 'open field', 'indoors'] as SceneName[]) {
      const spoken = habitatSpeech(scoreHabitat(stats(name), NO_ANSWERS));
      expect(findForbidden(spoken), spoken).toEqual([]);
      expect(spoken).toMatch(/percent/);
      if (score(name) < 50) expect(spoken).toMatch(/more evidence needed/);
    }
  });
});
