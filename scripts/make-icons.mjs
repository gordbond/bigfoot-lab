// Generates the placeholder app icons (a pixel-art footprint) as PNG files
// using only Node built-ins. Run with: node scripts/make-icons.mjs
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

const BG = [11, 20, 16, 255];
const FOOT = [245, 166, 35, 255];
const GRID = 32;

function inEllipse(x, y, cx, cy, rx, ry) {
  return ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
}

// Decide each cell of a 32x32 pixel-art grid.
function cell(gx, gy) {
  const x = (gx + 0.5) / GRID;
  const y = (gy + 0.5) / GRID;
  const sole = inEllipse(x, y, 0.5, 0.64, 0.17, 0.22);
  const heel = inEllipse(x, y, 0.5, 0.8, 0.12, 0.1);
  const toes = [
    [0.38, 0.3, 0.075, 0.075],
    [0.5, 0.25, 0.055, 0.06],
    [0.6, 0.27, 0.05, 0.055],
    [0.68, 0.33, 0.045, 0.05],
    [0.73, 0.41, 0.04, 0.045],
  ].some(([cx, cy, rx, ry]) => inEllipse(x, y, cx, cy, rx, ry));
  return sole || heel || toes ? FOOT : BG;
}

const crcTable = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function png(size) {
  const row = size * 4 + 1;
  const raw = Buffer.alloc(row * size);
  for (let y = 0; y < size; y += 1) {
    raw[y * row] = 0; // filter: none
    for (let x = 0; x < size; x += 1) {
      const [r, g, b, a] = cell(Math.floor((x * GRID) / size), Math.floor((y * GRID) / size));
      raw.set([r, g, b, a], y * row + 1 + x * 4);
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 6, 0, 0, 0], 8); // 8-bit RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync('public', { recursive: true });
writeFileSync('public/apple-touch-icon.png', png(180));
writeFileSync('public/icon-192.png', png(192));
writeFileSync('public/icon-512.png', png(512));
console.log('icons written');
