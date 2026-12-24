// Writes the half-size copies of the textures and the backdrop HDRI that phones load instead,
// into public/assets/small/. Needs `cwebp` on PATH.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FloatType } from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

const assets = join(dirname(fileURLToPath(import.meta.url)), '../public/assets'), small = join(assets, 'small');
const HDRI = 'cobblestone_street_night_2k.hdr';
const QUALITY = { color: 82, normal: 90 };

rmSync(small, { recursive: true, force: true });
let bytes = 0;

// Height maps are there for modelling only; the game never loads them.
for (const set of readdirSync(join(assets, 'textures'))) for (const file of readdirSync(join(assets, 'textures', set))) {
  const map = file.replace('.webp', '');
  if (map === file || map === 'height') continue;
  const from = join(assets, 'textures', set, file), to = join(small, 'textures', set, file);
  // Width of a lossy, lossless or extended WebP, from its header.
  const b = readFileSync(from), kind = b.toString('latin1', 12, 16);
  const width = kind === 'VP8 ' ? b.readUInt16LE(26) & 0x3fff : kind === 'VP8L' ? (b.readUInt32LE(21) & 0x3fff) + 1 : b.readUIntLE(24, 3) + 1;
  mkdirSync(dirname(to), { recursive: true });
  execFileSync('cwebp', ['-quiet', '-m', '6', '-sharp_yuv', '-q', String(QUALITY[map] ?? 85), '-resize', String(width / 2), '0', from, '-o', to]);
  bytes += statSync(to).size;
}

const src = readFileSync(join(assets, 'hdri', HDRI));
const { data, width: W, height: H } = new HDRLoader().setDataType(FloatType).parse(src.buffer.slice(src.byteOffset, src.byteOffset + src.length));
const w = W / 2, h = H / 2, out = [Buffer.from(`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${h} +X ${w}\n`)];
for (let y = 0; y < h; y++) {
  const line = [new Uint8Array(w), new Uint8Array(w), new Uint8Array(w), new Uint8Array(w)];
  for (let x = 0; x < w; x++) {
    const c = [0, 1, 2].map((k) => [0, 1].reduce((a, j) => a + [0, 1].reduce((s, i) => s + data[((2 * y + j) * W + 2 * x + i) * 4 + k], 0), 0) / 4), max = Math.max(...c);
    if (max < 1e-32) continue;
    const e = Math.floor(Math.log2(max)) + 1, scale = 256 / 2 ** e;
    for (let k = 0; k < 3; k++) line[k][x] = Math.min(255, Math.floor(c[k] * scale));
    line[3][x] = e + 128;
  }
  out.push(Buffer.from([2, 2, w >> 8, w & 255]));
  // Each channel of a line is packed by itself: runs of 4 or more as (128 + n, value), the rest as (n, values).
  for (const row of line) for (let x = 0; x < w;) {
    const run = (at) => { let n = 1; while (n < 127 && at + n < w && row[at + n] === row[at]) n++; return n; };
    const n = run(x);
    if (n >= 4) { out.push(Buffer.from([128 + n, row[x]])); x += n; continue; }
    let to = x + n;
    while (to < w && to - x < 124) { const m = run(to); if (m >= 4) break; to = Math.min(to + m, x + 128); }
    out.push(Buffer.from([to - x]), Buffer.from(row.subarray(x, to))); x = to;
  }
}
mkdirSync(join(small, 'hdri'), { recursive: true });
writeFileSync(join(small, 'hdri', HDRI), Buffer.concat(out));

// Read it back: the mean of the picture has to be the same.
const back = readFileSync(join(small, 'hdri', HDRI)), b = new HDRLoader().setDataType(FloatType).parse(back.buffer.slice(back.byteOffset, back.byteOffset + back.length));
const mean = (d) => { let s = 0; for (let i = 0; i < d.length; i++) if (i % 4 < 3) s += d[i]; return s / (d.length * 0.75); };
console.log(`textures ${(bytes / 1e6).toFixed(1)} MB, HDRI ${(back.length / 1e6).toFixed(1)} MB (${b.width}x${b.height}); mean light ${mean(data).toFixed(4)} -> ${mean(b.data).toFixed(4)}`);
