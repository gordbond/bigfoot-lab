// Shared by the fixture scripts: read a photo (any format the Mac's `sips`
// understands) and write a PNG.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';

function crc32(buf: Buffer): number {
  let c = ~0;
  for (const byte of buf) {
    c ^= byte;
    for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

export function png(rgba: Uint8ClampedArray, width: number, height: number): Buffer {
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

export interface Photo {
  rgba: Uint8ClampedArray;
  gray: Float32Array;
  width: number;
  height: number;
}

/** Converts a photo with `sips` (scaled so its longest side is at most `maxSide`) and reads it. */
export function readPhoto(file: string, maxSide: number): Photo {
  const bmpPath = join(mkdtempSync(join(tmpdir(), 'bigfoot-bmp-')), 'photo.bmp');
  execFileSync('sips', ['-s', 'format', 'bmp', '--resampleHeightWidthMax', String(maxSide), file, '--out', bmpPath], { stdio: 'ignore' });
  const b = readFileSync(bmpPath);
  const offset = b.readUInt32LE(10);
  const width = b.readInt32LE(18);
  const rawHeight = b.readInt32LE(22);
  const height = Math.abs(rawHeight);
  const bits = b.readUInt16LE(28);
  if (bits !== 24 && bits !== 32) throw new Error(`unsupported BMP (${bits}-bit)`);
  const bytes = bits / 8;
  const stride = Math.ceil((width * bytes) / 4) * 4;
  const rgba = new Uint8ClampedArray(width * height * 4);
  const gray = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const row = rawHeight > 0 ? height - 1 - y : y;
    for (let x = 0; x < width; x += 1) {
      const o = offset + row * stride + x * bytes;
      const i = y * width + x;
      const [r, g, bl] = [b[o + 2] as number, b[o + 1] as number, b[o] as number];
      rgba.set([r, g, bl, 255], i * 4);
      gray[i] = 0.299 * r + 0.587 * g + 0.114 * bl;
    }
  }
  return { rgba, gray, width, height };
}
