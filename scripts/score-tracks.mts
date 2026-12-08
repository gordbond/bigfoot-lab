// Scores track photos with the same code the Track Scanner uses, and writes the
// enhanced pictures so you can check that the dents stand out.
//
//   npm run score-tracks -- --synth                      the built-in stand-in grounds
//   npm run score-tracks -- <folder>                     photos (JPEG, PNG or HEIC), sorted into dirt/ grass/ snow/ folders
//
// Photos go in pwa/fixtures/tracks/<dirt|grass|snow>/ (never committed). Next to
// each photo, an optional <name>.json says where the taps were, in pixels of the
// photo: { "toe": [x, y], "heel": [x, y], "coin": [[x, y], [x, y]] }. Without it,
// a guess down the middle of the picture is used and the result is marked "guess".
// Photos are converted with the Mac's built-in `sips`.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, extname, join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { enhanceToRgba } from '../src/core/image_enhance.ts';
import { analyseTrack, type Surface, type TrackInput } from '../src/core/track_analysis.ts';

const MAX_SIDE = 640;

function crc32(buf: Buffer): number {
  let c = ~0;
  for (const byte of buf) {
    c ^= byte;
    for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function png(rgba: Uint8ClampedArray, width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, 'ascii');
    data.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (width * 4 + 1)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * width * 4, width * 4).copy(raw, y * (width * 4 + 1) + 1);
  }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** Reads a BMP made by `sips` (24 or 32 bit) as grayscale. */
function readBmp(path: string): { gray: Float32Array; width: number; height: number } {
  const b = readFileSync(path);
  const offset = b.readUInt32LE(10);
  const width = b.readInt32LE(18);
  const rawHeight = b.readInt32LE(22);
  const height = Math.abs(rawHeight);
  const bits = b.readUInt16LE(28);
  if (bits !== 24 && bits !== 32) throw new Error(`unsupported BMP (${bits}-bit)`);
  const bytes = bits / 8;
  const stride = Math.ceil((width * bytes) / 4) * 4;
  const gray = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const row = rawHeight > 0 ? height - 1 - y : y;
    for (let x = 0; x < width; x += 1) {
      const o = offset + row * stride + x * bytes;
      gray[y * width + x] = 0.114 * (b[o] as number) + 0.587 * (b[o + 1] as number) + 0.299 * (b[o + 2] as number);
    }
  }
  return { gray, width, height };
}

function describe(name: string, input: TrackInput, outDir: string, note = ''): string {
  const result = analyseTrack(input);
  writeFileSync(join(outDir, `${name}.png`), png(enhanceToRgba(input.gray, input.width, input.height), input.width, input.height));
  const size = result.lengthCm !== null ? `${result.lengthCm.toFixed(0)} cm (${result.feet} feet)` : 'no coin';
  return `${name.padEnd(30)} ${String(result.percent).padStart(3)}%  ${size.padEnd(18)} ${note}${result.reasons.join(' | ')}`;
}

const args = process.argv.slice(2);
const outDir = mkdtempSync(join(tmpdir(), 'bigfoot-tracks-'));
const lines: string[] = [];

if (args.includes('--synth') || args.length === 0) {
  const { makeCase } = await import('../tests/track_synth.ts');
  for (const surface of ['dirt', 'grass', 'snow'] as Surface[]) {
    lines.push(describe(`${surface}: print 45cm`, makeCase({ surface, cm: 45 }), outDir));
    lines.push(describe(`${surface}: print 60cm`, makeCase({ surface, cm: 60, seed: 4 }), outDir));
    lines.push(describe(`${surface}: print 22cm (shoe)`, makeCase({ surface, cm: 22, seed: 5 }), outDir));
    lines.push(describe(`${surface}: print, no coin`, makeCase({ surface, noCoin: true, seed: 6 }), outDir));
    lines.push(describe(`${surface}: soft blob 45cm`, makeCase({ surface, cm: 45, soft: 0.9, seed: 3 }), outDir));
    lines.push(describe(`${surface}: plain ground`, makeCase({ surface, none: true, seed: 2 }), outDir));
  }
}

for (const arg of args.filter((a) => !a.startsWith('--'))) {
  const folders = statSync(arg).isDirectory() ? readdirSync(arg).filter((f) => statSync(join(arg, f)).isDirectory()) : [];
  const jobs = folders.length > 0
    ? folders.flatMap((f) => readdirSync(join(arg, f)).filter((n) => /\.(jpe?g|png|heic)$/i.test(n)).map((n) => ({ surface: f, file: join(arg, f, n) })))
    : [{ surface: basename(join(arg, '..')), file: arg }];
  for (const { surface, file } of jobs) {
    if (!['dirt', 'grass', 'snow'].includes(surface)) {
      lines.push(`${basename(file).padEnd(30)} skipped: put it in a dirt/, grass/ or snow/ folder`);
      continue;
    }
    try {
      const bmp = join(mkdtempSync(join(tmpdir(), 'bigfoot-bmp-')), 'photo.bmp');
      execFileSync('sips', ['-s', 'format', 'bmp', '--resampleHeightWidthMax', String(MAX_SIDE), file, '--out', bmp], { stdio: 'ignore' });
      const { gray, width, height } = readBmp(bmp);
      const sidecar = file.replace(extname(file), '.json');
      let toe = { x: width * 0.5, y: height * 0.3 };
      let heel = { x: width * 0.5, y: height * 0.7 };
      let coin: TrackInput['coin'];
      let note = '(guess) ';
      if (existsSync(sidecar)) {
        const t = JSON.parse(readFileSync(sidecar, 'utf8')) as { toe: number[]; heel: number[]; coin?: number[][]; width?: number };
        const scale = width / (t.width ?? width);
        toe = { x: (t.toe[0] as number) * scale, y: (t.toe[1] as number) * scale };
        heel = { x: (t.heel[0] as number) * scale, y: (t.heel[1] as number) * scale };
        if (t.coin) coin = { a: { x: (t.coin[0]?.[0] as number) * scale, y: (t.coin[0]?.[1] as number) * scale }, b: { x: (t.coin[1]?.[0] as number) * scale, y: (t.coin[1]?.[1] as number) * scale } };
        note = '';
      }
      const dir = join(outDir, surface);
      mkdirSync(dir, { recursive: true });
      lines.push(describe(basename(file, extname(file)), { gray, width, height, surface: surface as Surface, toe, heel, coin, footLengthCm: 22 }, dir, note));
    } catch (err) {
      lines.push(`${basename(file).padEnd(30)} skipped: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

console.log(lines.join('\n'));
console.log(`\nenhanced pictures: ${outDir}`);
