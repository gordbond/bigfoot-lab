// Scores habitat photos with the same code the Habitat Camera uses.
//
//   npm run score-habitat -- --synth               the built-in stand-in scenes
//   npm run score-habitat -- <folder-or-photo>     real photos (JPEG, PNG or HEIC)
//
// Real photos go in pwa/fixtures/habitat/ (never committed). Name them or put
// them in folders that say what they are (dense-forest, light-forest, field,
// backyard, indoors) so the order can be checked: the table is sorted by score.
import { readdirSync, statSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { NO_ANSWERS, sceneStats, scoreHabitat } from '../src/core/habitat_analysis.ts';
import { readPhoto } from './image-io.mts';

const MAX_SIDE = 320;

interface Row {
  name: string;
  line: string;
  percent: number;
}

function describe(name: string, rgba: Uint8ClampedArray, width: number, height: number): Row {
  const stats = sceneStats(rgba, width, height);
  const result = scoreHabitat(stats, NO_ANSWERS);
  const numbers = stats ? `cover ${stats.cover.toFixed(2)}  nature ${stats.nature.toFixed(2)}  busy ${stats.busy.toFixed(2)}  light ${stats.brightness.toFixed(2)}  manmade ${stats.manMade.toFixed(2)}` : 'could not read';
  return { name, percent: result.percent, line: `${name.padEnd(30)} ${String(result.percent).padStart(3)}%  ${numbers}  | ${result.reasons.slice(0, 3).join(' | ')}` };
}

const args = process.argv.slice(2);
const rows: Row[] = [];

if (args.includes('--synth') || args.length === 0) {
  const { scene } = await import('../tests/habitat_synth.ts');
  for (const name of ['dense forest', 'light forest', 'open field', 'backyard', 'indoors'] as const) {
    const s = scene(name);
    rows.push(describe(`synth: ${name}`, s.rgba, s.width, s.height));
  }
}

function photosIn(path: string): string[] {
  if (!statSync(path).isDirectory()) return [path];
  return readdirSync(path)
    .sort()
    .flatMap((entry) => {
      const full = join(path, entry);
      return statSync(full).isDirectory() ? photosIn(full) : /\.(jpe?g|png|heic)$/i.test(entry) ? [full] : [];
    });
}

for (const arg of args.filter((a) => !a.startsWith('--'))) {
  for (const file of photosIn(arg)) {
    const label = join(basename(join(file, '..')), basename(file, extname(file)));
    try {
      const { rgba, width, height } = readPhoto(file, MAX_SIDE);
      rows.push(describe(label, rgba, width, height));
    } catch (err) {
      rows.push({ name: label, percent: -1, line: `${label.padEnd(30)} skipped: ${err instanceof Error ? err.message : String(err)}` });
    }
  }
}

console.log('(highest first)');
console.log(rows.sort((a, b) => b.percent - a.percent).map((r) => r.line).join('\n'));
