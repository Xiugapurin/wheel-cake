import * as THREE from 'three';
import { mulberry32 } from '../core/noise.js';

// Finishes of the stall's equipment beyond one plain colour. A finish is
// { kind, tones: 1-4 colours, metal, rough, bump, size, wear }: `size` is how large one dent, chip or
// crack cell is in metres, `wear` how far bare metal shows at the edges, `bump` how deep dents are, or
// how far the colours of a `shift` wander over a surface seen from one side.
const KINDS = ['plain', 'blend', 'flow', 'shift', 'dents', 'wood', 'marble', 'weave', 'specks', 'terrazzo', 'cracks', 'stars', 'plaid'];
export const FEEL = { metal: 0, rough: null, bump: 0, size: 0.01, wear: 1 };

// Cells that tile: red and green point from the middle of the nearest cell (so their length is the
// distance to it and also the slope of a round dent there), blue is the distance to the border,
// alpha a number of the cell's own.
const N = 512, CELLS = 16;
let cells = null;
export function cellTexture() {
  if (cells) return cells;
  const rnd = mulberry32(83), at = Float32Array.from({ length: CELLS * CELLS * 3 }, () => rnd()), d = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = (x + 0.5) / N * CELLS, v = (y + 0.5) / N * CELLS, i = Math.floor(u), j = Math.floor(v);
    let best = 9, next = 9, bx = 0, by = 0, id = 0;
    for (let q = j - 1; q <= j + 1; q++) for (let p = i - 1; p <= i + 1; p++) {
      const k = ((q + CELLS) % CELLS * CELLS + (p + CELLS) % CELLS) * 3, dx = u - p - 0.12 - at[k] * 0.76, dy = v - q - 0.12 - at[k + 1] * 0.76, l = Math.hypot(dx, dy);
      if (l < best) { next = best; best = l; bx = dx; by = dy; id = at[k + 2]; } else if (l < next) next = l;
    }
    d.set([bx * 0.5 + 0.5, by * 0.5 + 0.5, Math.min(1, next - best), id].map((c) => Math.round(Math.min(1, Math.max(0, c)) * 255)), (y * N + x) * 4);
  }
  cells = new THREE.DataTexture(d, N, N);
  cells.wrapS = cells.wrapT = THREE.RepeatWrapping; cells.generateMipmaps = true; cells.anisotropy = 4;
  cells.minFilter = THREE.LinearMipmapLinearFilter; cells.magFilter = THREE.LinearFilter; cells.needsUpdate = true;
  return cells;
}

// Seconds; the frame loop keeps it going, and every finish that moves reads it.
export const clock = { value: 0 };

export const finishUniforms = (noise) => ({
  uKind: { value: 0 }, uTone: { value: Array.from({ length: 4 }, () => new THREE.Color()) }, uFeel: { value: new THREE.Vector4() },
  uCells: { value: cellTexture() }, uCoatNoise: { value: noise }, uClock: clock,
});
export function setFinish(u, look) {
  u.uKind.value = KINDS.indexOf(look.kind ?? 'plain');
  // Fewer than four tones are stretched over the four, so a blend always runs its whole length.
  const t = (look.tones ?? [look.hex]).map((h) => new THREE.Color(h));
  u.uTone.value.forEach((c, i) => {
    if (look.kind !== 'blend' && look.kind !== 'shift' && look.kind !== 'stars') { c.copy(t[i % t.length]); return; }
    const at = i / 3 * (t.length - 1), k = Math.min(Math.floor(at), Math.max(0, t.length - 2));
    c.copy(t[k]).lerp(t[k + 1] ?? t[k], at - k);
  });
  const f = { ...FEEL, ...look };
  u.uFeel.value.set(f.metal, f.bump, 1 / (CELLS * f.size), f.wear);
}

// finish(p, n, grade, facing) gives the colour at `p`; `n` is the surface's direction in the same
// frame, `grade` runs 0..1 along the thing, `facing` is 1 where it is seen straight on. It leaves the
// slope of dents in gDent and how much rougher the spot is than the rest in gRougher.
export const FINISH_GLSL = /* glsl */`
uniform int uKind; uniform vec3 uTone[4]; uniform vec4 uFeel; uniform float uClock;
uniform sampler2D uCells, uCoatNoise;
vec3 gDent; float gRougher;
vec3 toneRun(float t) { t = clamp(t, 0.0, 1.0) * 3.0; return mix(mix(mix(uTone[0], uTone[1], clamp(t, 0.0, 1.0)), uTone[2], clamp(t - 1.0, 0.0, 1.0)), uTone[3], clamp(t - 2.0, 0.0, 1.0)); }
vec3 toneRing(float t) { t = fract(t) * 4.0; vec3 c = mix(uTone[0], uTone[1], smoothstep(0.0, 1.0, t)); c = mix(c, uTone[2], smoothstep(1.0, 2.0, t)); c = mix(c, uTone[3], smoothstep(2.0, 3.0, t)); return mix(c, uTone[0], smoothstep(3.0, 4.0, t)); }
vec3 finish(vec3 p, vec3 n, float grade, float facing) {
  gDent = vec3(0.0); gRougher = 0.0;
  if (uKind == 0) return uTone[0];
  if (uKind == 1) return toneRun(grade);
  // Everything flat is laid on from the three sides and blended, so round and square things both take it.
  vec3 w = pow(abs(n) + 1e-4, vec3(8.0)); w /= w.x + w.y + w.z;
  if (uKind == 2) return toneRing(grade * 0.7 - uClock * 0.07);
  if (uKind == 3) {
    float f = 1.0 - facing;
    float drift = texture2D(uCoatNoise, vec2(p.x + p.z * 0.8, p.y * 0.8 + p.z * 0.3) * 1.3).r - 0.5;
    return toneRun(f * 0.95 + (grade - 0.5) * 0.45 + drift * uFeel.y + 0.15) * (0.9 + 0.2 * texture2D(uCoatNoise, (p.xy + p.zz) * 90.0).r);
  }
  if (uKind == 5) {
    // Solid wood: rings round a line along x that wanders, and fibres drawn out along it.
    float bend = texture2D(uCoatNoise, vec2(p.x * 0.55, 0.37 + p.z * 0.2)).r - 0.5, wave = texture2D(uCoatNoise, vec2(p.x * 1.4 + 0.2, (p.y + p.z) * 2.0)).r - 0.5;
    float r = length(vec2(p.y * 1.15 + bend * 0.07 + 0.031, p.z * 0.55 + bend * 0.11 + 0.017)) * 105.0 + wave * 2.6;
    float ring = fract(r), late = smoothstep(0.25, 0.95, ring) * (1.0 - smoothstep(0.95, 1.0, ring));
    float fibre = texture2D(uCoatNoise, vec2(p.x * 1.6, (p.y + p.z * 0.83) * 26.0)).r;
    float seen = 1.0 - clamp(fwidth(r) * 0.8, 0.0, 1.0);
    gRougher = 0.12 * (fibre - 0.5);
    return mix(uTone[0], uTone[1], clamp(mix(0.42, late, seen) * 0.62 + (fibre - 0.5) * 1.7 + 0.14, 0.0, 1.0));
  }
  if (uKind == 6) {
    vec3 c = vec3(0.0);
    for (int i = 0; i < 3; i++) {
      float k = w[i];
      vec2 q = i == 0 ? p.zy : i == 1 ? p.xz : p.xy;
      float a = texture2D(uCoatNoise, q * 1.7 + 0.13).r, b = texture2D(uCoatNoise, q * vec2(2.6, 3.4) + a * 0.35 + 0.5).r, e = texture2D(uCoatNoise, q * 5.1 + b * 0.22).r;
      float broad = 1.0 - smoothstep(0.0, 0.05, abs(b - 0.5)), fine = 1.0 - smoothstep(0.0, 0.016, abs(e - 0.53)), gold = (1.0 - smoothstep(0.003, 0.011, abs(b - 0.5))) * smoothstep(0.42, 0.56, a);
      vec3 m = mix(uTone[0], uTone[1], clamp(broad * 0.1 + fine * 0.75 * smoothstep(0.38, 0.6, b) + (a - 0.5) * 0.12, 0.0, 1.0));
      c += k * mix(m, uTone[2], gold);
    }
    return c;
  }
  if (uKind == 7) {
    vec2 q = (w.x > 0.5 ? p.zy : w.y > 0.5 ? p.xz : p.xy) * uFeel.z * ${CELLS}.0, cell = floor(q), f = fract(q) - 0.5;
    float over = step(1.5, mod(cell.x + cell.y, 4.0)), near = 1.0 - smoothstep(0.35, 1.0, max(fwidth(q.x), fwidth(q.y)));
    vec2 bow = over > 0.5 ? vec2(f.x, f.y * 0.35) : vec2(f.x * 0.35, f.y);
    vec2 s = bow * near * 1.6;
    gDent = w.x > 0.5 ? vec3(0.0, s.y, s.x) : w.y > 0.5 ? vec3(s.x, 0.0, s.y) : vec3(s, 0.0);
    float thread = 0.5 + 0.5 * sin((over > 0.5 ? f.y : f.x) * 40.0);
    float side = over > 0.5 ? abs(f.x) : abs(f.y);
    return mix(uTone[0], uTone[1], mix(0.5, over * 0.8 + 0.12 * thread, near)) * mix(1.0, 1.0 - 0.6 * smoothstep(0.3, 0.5, side), near);
  }
  vec4 cx = texture2D(uCells, p.zy * uFeel.z), cy = texture2D(uCells, p.xz * uFeel.z + 0.37), cz = texture2D(uCells, p.xy * uFeel.z + 0.71);
  vec2 sx = cx.xy * 2.0 - 1.0, sy = cy.xy * 2.0 - 1.0, sz = cz.xy * 2.0 - 1.0;
  if (uKind == 4) {
    gDent = w.x * vec3(0.0, sx.y, sx.x) + w.y * vec3(sy.x, 0.0, sy.y) + w.z * vec3(sz, 0.0);
    float edge = dot(w, vec3(cx.z, cy.z, cz.z)), tarnish = texture2D(uCoatNoise, (p.xy + p.zx * 0.6) * 5.0).r;
    gRougher = 0.2 * (tarnish - 0.45);
    return mix(uTone[1], uTone[0], clamp(0.6 + 3.0 * edge + (0.5 - tarnish) * 1.1, 0.0, 1.0));
  }
  // The nearest side alone: chips and cracks blended from two sides would show twice.
  vec4 c = w.x > w.y && w.x > w.z ? cx : w.y > w.z ? cy : cz;
  float mid = length(c.xy * 2.0 - 1.0), own = c.w, soft = clamp(fwidth(mid) * 1.2, 0.02, 0.4);
  // Filtering across a border passes through zero, which would read as the middle of a cell.
  float inside = smoothstep(0.06, 0.14, c.z);
  if (uKind == 8) {
    float r = own * own * 0.34; gRougher = 0.0;
    return mix(uTone[0], own > 0.8 ? uTone[2] : uTone[1], (1.0 - smoothstep(r - soft, r + soft, mid)) * step(0.3, own) * inside);
  }
  if (uKind == 9) {
    float chip = smoothstep(0.1, 0.17, c.z) * smoothstep(0.28, 0.32, own) * (1.0 - smoothstep(0.42, 0.5, mid));
    vec3 k = own > 0.78 ? uTone[3] : own > 0.55 ? uTone[2] : uTone[1];
    return mix(uTone[0] * (0.92 + 0.16 * texture2D(uCoatNoise, (p.xy + p.zx) * 40.0).r), k, chip);
  }
  if (uKind == 10) {
    vec2 q = (w.x > w.y && w.x > w.z ? p.zy : w.y > w.z ? p.xz : p.xy) * uFeel.z * 1.9 + 0.23; float fineEdge = texture2D(uCells, q).z, w1 = clamp(fwidth(c.z), 0.0, 0.2);
    float crack = max(1.0 - smoothstep(0.012 + w1 * 0.2, 0.05 + w1, c.z), 0.45 * (1.0 - smoothstep(0.015 + w1 * 0.4, 0.06 + w1 * 1.9, fineEdge))), pool = texture2D(uCoatNoise, (p.xy + p.zx) * 6.0).r;
    return mix(mix(uTone[0], uTone[1], smoothstep(0.35, 0.7, pool) * 0.7 + 0.2 * own), uTone[2], crack * 0.75);
  }
  if (uKind == 11) {
    float big = fract(own * 17.0), r = 0.06 + 0.2 * big * big, star = (1.0 - smoothstep(r - soft, r + soft, mid)) * step(0.58, own) * inside;
    float twinkle = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(uClock * (0.8 + 2.0 * fract(own * 31.0)) + own * 90.0 + facing * 25.0), 2.0);
    return toneRun(grade) + star * twinkle * vec3(1.0, 0.93, 0.75);
  }
  return uTone[0];
}`;
