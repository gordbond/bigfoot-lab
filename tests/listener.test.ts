import { describe, expect, it } from 'vitest';
import { framesFromSamples } from '../src/core/audio_features';
import { EventDetector, STRONG_PERCENT, detectEvents, scoreEvent } from '../src/core/listener';
import type { FrameFeatures } from '../src/core/audio_features';
import { PROB_MAX, PROB_MIN } from '../src/core/probability';
import { SAMPLE_RATE, coyote, knocks, owl, silence, voice, whoop, wind } from './synth';

function best(samples: Float32Array) {
  const events = detectEvents(framesFromSamples(samples, SAMPLE_RATE));
  return { events, top: events.reduce((a, b) => (b.score.percent > a.score.percent ? b : a), events[0] as (typeof events)[number]) };
}

describe('the synthetic stand-ins (table for tuning)', () => {
  it('prints what each sound scores', () => {
    const rows = Object.entries({ whoop, knocks, wind, voice, owl, coyote, silence }).map(([name, make]) => {
      const { events, top } = best(make());
      return `${name.padEnd(8)} events=${events.length} ${top ? `${top.score.percent}% ${top.score.label} [${top.score.reasons.join(' | ')}]` : '-'}`;
    });
    console.log('\n' + rows.join('\n'));
    expect(rows).toHaveLength(7);
  });
});

describe('scoring order (stand-ins; real fixtures still to be tested)', () => {
  const score = (make: () => Float32Array): number => best(make()).top?.score.percent ?? 0;

  it('whoop-like and knock-like sounds score well', () => {
    expect(score(whoop)).toBeGreaterThanOrEqual(55);
    expect(score(knocks)).toBeGreaterThanOrEqual(55);
  });

  it('wind, talking, an owl and a coyote score clearly lower', () => {
    const lowest = Math.min(score(whoop), score(knocks));
    for (const make of [wind, voice, owl, coyote]) expect(score(make)).toBeLessThan(lowest - 15);
  });

  it('wind and talking stay under about 30', () => {
    expect(score(wind)).toBeLessThanOrEqual(30);
    expect(score(voice)).toBeLessThanOrEqual(30);
  });

  it('names the right kind of sound', () => {
    expect(best(whoop()).top?.score.label).toBe('WHOOP-LIKE');
    expect(best(knocks()).top?.score.label).toBe('KNOCK-LIKE');
  });

  it('gives reasons, all inside the 2-97 range', () => {
    for (const make of [whoop, knocks, wind, voice, owl, coyote]) {
      const { events } = best(make());
      for (const e of events) {
        expect(e.score.percent).toBeGreaterThanOrEqual(PROB_MIN);
        expect(e.score.percent).toBeLessThanOrEqual(PROB_MAX);
      }
    }
    expect(best(whoop()).top?.score.reasons.length).toBeGreaterThan(0);
  });

  it('only whoops and knocks reach the strong threshold', () => {
    expect(score(whoop)).toBeGreaterThanOrEqual(STRONG_PERCENT);
    expect(score(knocks)).toBeGreaterThanOrEqual(STRONG_PERCENT);
    for (const make of [wind, voice, owl, coyote]) expect(score(make)).toBeLessThan(STRONG_PERCENT);
  });
});

describe('event detection', () => {
  it('finds nothing in quiet background noise', () => {
    expect(detectEvents(framesFromSamples(silence(), SAMPLE_RATE))).toHaveLength(0);
  });

  it('finds one event for a whoop, in the right place', () => {
    const events = detectEvents(framesFromSamples(whoop(), SAMPLE_RATE));
    expect(events).toHaveLength(1);
    const e = events[0];
    expect(e?.startMs).toBeGreaterThan(1700);
    expect(e?.startMs).toBeLessThan(2300);
    expect(e?.endMs).toBeGreaterThan(4300);
    expect(e?.endMs).toBeLessThan(5200);
  });

  it('keeps a run of knocks together as one event', () => {
    expect(detectEvents(framesFromSamples(knocks(), SAMPLE_RATE))).toHaveLength(1);
  });

  it('reports a live score while an event is going on, and none when quiet', () => {
    const detector = new EventDetector();
    const frames = framesFromSamples(whoop(), SAMPLE_RATE);
    const live: (number | null)[] = [];
    for (const frame of frames) {
      detector.push(frame);
      live.push(detector.live()?.percent ?? null);
    }
    expect(live[5]).toBeNull();
    expect(live.some((p) => p !== null && p >= 40)).toBe(true);
    expect(detector.live()).toBeNull();
  });

  it('flush ends an event in progress', () => {
    const detector = new EventDetector();
    const frames = framesFromSamples(whoop(), SAMPLE_RATE).slice(0, 150);
    let finished = 0;
    for (const frame of frames) if (detector.push(frame)) finished += 1;
    expect(detector.inEvent).toBe(true);
    expect(detector.flush()).not.toBeNull();
    expect(detector.inEvent).toBe(false);
    expect(finished).toBe(0);
  });

  it('does not treat a steady loud sound as normal forever (floor rises only slowly)', () => {
    const detector = new EventDetector();
    const frames = framesFromSamples(whoop(), SAMPLE_RATE);
    for (const frame of frames) detector.push(frame);
    expect(detector.floorDb).toBeLessThan(-55);
  });

  it('a very long sound is cut into events no longer than about 12 s', () => {
    // One second of quiet, so the background level is known, then a held note for 30 s.
    const long = new Float32Array(SAMPLE_RATE * 31);
    for (let i = SAMPLE_RATE; i < long.length; i += 1) long[i] = 0.2 * Math.sin((2 * Math.PI * 300 * i) / SAMPLE_RATE);
    const events = detectEvents(framesFromSamples(long, SAMPLE_RATE));
    expect(events.length).toBeGreaterThanOrEqual(2);
    for (const e of events) expect(e.endMs - e.startMs).toBeLessThanOrEqual(12500);
  });
});

describe('scoreEvent on odd input', () => {
  it('gives the floor for no frames, one frame or a too-short event', () => {
    expect(scoreEvent([], -70).percent).toBe(PROB_MIN);
    const frame: FrameFeatures = { timeMs: 0, db: -20, peakHz: 300, tonality: 1, flatness: 0, centroidHz: 400, lowShare: 0.1 };
    expect(scoreEvent([frame], -70).percent).toBe(PROB_MIN);
    expect(scoreEvent([frame, { ...frame, timeMs: 20 }], -70).percent).toBe(PROB_MIN);
  });

  it('always gives a whole number from 2 to 97, even for nonsense frames', () => {
    let seed = 42;
    const rand = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const odd = [NaN, Infinity, -Infinity, 0, -1000, 1e9];
    const pick = (lo: number, hi: number): number => (rand() < 0.15 ? (odd[Math.floor(rand() * odd.length)] as number) : lo + rand() * (hi - lo));
    for (let run = 0; run < 300; run += 1) {
      const frames: FrameFeatures[] = Array.from({ length: 2 + Math.floor(rand() * 120) }, (_, i) => ({
        timeMs: i * 23,
        db: pick(-100, 0),
        peakHz: pick(0, 5000),
        tonality: pick(0, 1),
        flatness: pick(0, 1),
        centroidHz: pick(0, 6000),
        lowShare: pick(0, 1),
      }));
      const result = scoreEvent(frames, pick(-100, 0));
      expect(Number.isInteger(result.percent)).toBe(true);
      expect(result.percent).toBeGreaterThanOrEqual(PROB_MIN);
      expect(result.percent).toBeLessThanOrEqual(PROB_MAX);
    }
  });
});
