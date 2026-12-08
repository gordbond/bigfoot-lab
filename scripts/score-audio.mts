// Scores audio files with the same code the Listening Device uses.
//
//   npm run score-audio -- path/to/folder-or-file.wav ...   (16/24-bit PCM or 32-bit float WAV)
//   npm run score-audio -- --synth                          (the built-in stand-in sounds)
//
// Real recordings belong in pwa/fixtures/audio/ (never committed). Convert a
// phone note first, for example:  afconvert -f WAVE -d LEI16 note.m4a note.wav
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { framesFromSamples } from '../src/core/audio_features.ts';
import { detectEvents } from '../src/core/listener.ts';

function readWav(path: string): { samples: Float32Array; sampleRate: number } {
  const buf = readFileSync(path);
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') throw new Error('not a WAV file');
  let format = 0;
  let channels = 1;
  let sampleRate = 44100;
  let bits = 16;
  let dataStart = -1;
  let dataLength = 0;
  for (let at = 12; at + 8 <= buf.length; ) {
    const id = buf.toString('ascii', at, at + 4);
    const size = view.getUint32(at + 4, true);
    if (id === 'fmt ') {
      format = view.getUint16(at + 8, true);
      channels = view.getUint16(at + 10, true);
      sampleRate = view.getUint32(at + 12, true);
      bits = view.getUint16(at + 22, true);
    } else if (id === 'data') {
      dataStart = at + 8;
      dataLength = Math.min(size, buf.length - dataStart);
      break;
    }
    at += 8 + size + (size % 2);
  }
  if (dataStart < 0) throw new Error('no audio data');
  const bytes = bits / 8;
  const frames = Math.floor(dataLength / (bytes * channels));
  const samples = new Float32Array(frames);
  for (let i = 0; i < frames; i += 1) {
    let sum = 0;
    for (let c = 0; c < channels; c += 1) {
      const o = dataStart + (i * channels + c) * bytes;
      if (format === 3 && bits === 32) sum += view.getFloat32(o, true);
      else if (bits === 16) sum += view.getInt16(o, true) / 32768;
      else if (bits === 24) sum += ((view.getUint8(o) | (view.getUint8(o + 1) << 8) | (view.getInt8(o + 2) << 16)) as number) / 8388608;
      else throw new Error(`unsupported WAV format (${bits}-bit)`);
    }
    samples[i] = sum / channels;
  }
  return { samples, sampleRate };
}

function describe(name: string, samples: Float32Array, sampleRate: number): string {
  const events = detectEvents(framesFromSamples(samples, sampleRate));
  if (events.length === 0) return `${name.padEnd(28)} no events`;
  const top = events.reduce((a, b) => (b.score.percent > a.score.percent ? b : a));
  const at = `${(top.startMs / 1000).toFixed(1)}-${(top.endMs / 1000).toFixed(1)}s`;
  return `${name.padEnd(28)} ${String(top.score.percent).padStart(3)}%  ${top.score.label.padEnd(11)} ${at.padEnd(11)} events=${events.length}  ${top.score.reasons.join(' | ')}`;
}

const args = process.argv.slice(2);
const lines: string[] = [];
if (args.includes('--synth') || args.length === 0) {
  const synth = await import('../tests/synth.ts');
  for (const [name, make] of Object.entries({
    whoop: synth.whoop,
    knocks: synth.knocks,
    wind: synth.wind,
    voice: synth.voice,
    owl: synth.owl,
    coyote: synth.coyote,
    silence: synth.silence,
  })) {
    lines.push(describe(`synth:${name}`, make(), synth.SAMPLE_RATE));
  }
}
for (const arg of args.filter((a) => !a.startsWith('--'))) {
  const files = statSync(arg).isDirectory()
    ? readdirSync(arg)
        .filter((f) => extname(f).toLowerCase() === '.wav')
        .sort()
        .map((f) => join(arg, f))
    : [arg];
  for (const file of files) {
    try {
      const { samples, sampleRate } = readWav(file);
      lines.push(describe(basename(file), samples, sampleRate));
    } catch (err) {
      lines.push(`${basename(file).padEnd(28)} skipped: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
console.log(lines.join('\n'));
