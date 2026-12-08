// Made-up stand-ins for real recordings, so the Listening Device logic can be
// tested without audio files. They are NOT a substitute for real fixtures:
// the numbers they produce only prove the plumbing and the ordering.

export const SAMPLE_RATE = 44100;

/** Small seeded noise source so every run gives the same sound. */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function gauss(rand: () => number): number {
  return Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());
}

/** Quiet background noise (default about -66 dBFS) for `seconds`. */
export function bed(seconds: number, level = 0.0005, seed = 1): Float32Array {
  const rand = rng(seed);
  const out = new Float32Array(Math.round(seconds * SAMPLE_RATE));
  for (let i = 0; i < out.length; i += 1) out[i] = gauss(rand) * level;
  return out;
}

export function mix(base: Float32Array, sound: Float32Array, atSeconds: number): void {
  const offset = Math.round(atSeconds * SAMPLE_RATE);
  for (let i = 0; i < sound.length && offset + i < base.length; i += 1) {
    base[offset + i] = (base[offset + i] as number) + (sound[i] as number);
  }
}

/** A note whose pitch follows `hz(t)` with a few harmonics and a soft in/out. */
function glide(seconds: number, hz: (t: number) => number, amp: number, harmonics = [1, 0.5, 0.25]): Float32Array {
  const n = Math.round(seconds * SAMPLE_RATE);
  const out = new Float32Array(n);
  let phase = 0;
  for (let i = 0; i < n; i += 1) {
    const t = i / SAMPLE_RATE;
    phase += (2 * Math.PI * hz(t)) / SAMPLE_RATE;
    const fade = Math.min(1, t / 0.15, (seconds - t) / 0.25);
    let v = 0;
    harmonics.forEach((h, idx) => {
      v += h * Math.sin(phase * (idx + 1));
    });
    out[i] = v * amp * Math.max(0, fade);
  }
  return out;
}

/** A long rising-then-falling call, low pitched: the "whoop". */
export function whoop(): Float32Array {
  const total = bed(7, 0.0005, 11);
  const seconds = 2.8;
  // 220 Hz up to 620 Hz and back down to 330 Hz.
  const call = glide(seconds, (t) => (t < 1.5 ? 220 * (620 / 220) ** (t / 1.5) : 620 * (330 / 620) ** ((t - 1.5) / 1.3)), 0.12);
  mix(total, call, 2);
  return total;
}

/** Three wooden knocks about 0.6 s apart: a short noise burst plus a damped low tone. */
export function knocks(): Float32Array {
  const total = bed(7, 0.0005, 12);
  const rand = rng(99);
  for (const at of [2, 2.65, 3.2]) {
    const n = Math.round(0.18 * SAMPLE_RATE);
    const knock = new Float32Array(n);
    for (let i = 0; i < n; i += 1) {
      const t = i / SAMPLE_RATE;
      const decay = Math.exp(-t * 28);
      knock[i] = (Math.sin(2 * Math.PI * 520 * t) * 0.5 + gauss(rand) * 0.25) * decay * 0.5;
    }
    mix(total, knock, at);
  }
  return total;
}

/** A swell of low rumbly noise, like gusting wind. */
export function wind(): Float32Array {
  const total = bed(8, 0.0005, 13);
  const rand = rng(77);
  const n = Math.round(4.5 * SAMPLE_RATE);
  const gust = new Float32Array(n);
  let low = 0;
  for (let i = 0; i < n; i += 1) {
    low += (gauss(rand) - low) * 0.012; // lowpass: mostly under 100 Hz
    const t = i / SAMPLE_RATE;
    const swell = Math.sin((Math.PI * t) / 4.5) ** 2;
    gust[i] = low * swell * 0.9;
  }
  mix(total, gust, 1.5);
  return total;
}

/** Talking: a 130 Hz voice with a wandering pitch and about 4 syllables a second. */
export function voice(): Float32Array {
  const total = bed(7, 0.0005, 14);
  const seconds = 3;
  const wander = (t: number): number => 130 + 25 * Math.sin(2 * Math.PI * 0.9 * t) + 12 * Math.sin(2 * Math.PI * 2.3 * t);
  const talk = glide(seconds, wander, 0.15, [1, 0.8, 0.6, 0.5, 0.35, 0.25]);
  for (let i = 0; i < talk.length; i += 1) {
    const t = i / SAMPLE_RATE;
    talk[i] = (talk[i] as number) * (0.25 + 0.75 * Math.max(0, Math.sin(2 * Math.PI * 4 * t)) ** 1.5);
  }
  mix(total, talk, 2);
  return total;
}

/** Steady "hoo" notes near 450 Hz: three short hoots. */
export function owl(): Float32Array {
  const total = bed(7, 0.0005, 15);
  for (const at of [2, 2.9, 3.8]) mix(total, glide(0.5, () => 450, 0.14, [1, 0.3]), at);
  return total;
}

/** High, quickly wavering yips around 900 to 1300 Hz. */
export function coyote(): Float32Array {
  const total = bed(7, 0.0005, 16);
  const yips = glide(2, (t) => 1000 + 300 * Math.sin(2 * Math.PI * 3 * t) + 120 * t, 0.12, [1, 0.4]);
  mix(total, yips, 2);
  return total;
}

export function silence(): Float32Array {
  return bed(7, 0.0005, 17);
}
