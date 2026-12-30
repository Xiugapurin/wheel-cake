import * as THREE from 'three';
import { FLAVORS } from '../config.js';
import { BODY, CHAR, LUM, MIXES, NF, newMix, noise3, pieceMesh } from './look.js';
import { mulberry32 } from '../core/noise.js';

// Draws one continuous skin around a set of portions. Each portion adds a soft bump to a
// scalar field; the skin is the level set that encloses exactly the volume the portions hold,
// so twice the filling is always twice as big on screen however the portions happen to pack.

export const SUPPORT = 2;           // a portion's bump reaches this many radii out
const SOFT = FLAVORS.map((f) => 1 + 0.18 * BODY[f.id].slump);   // … and further in a filling that runs together
const CRAG = FLAVORS.map((f) => BODY[f.id].crag), FOLD = FLAVORS.map((f) => BODY[f.id].fold);
const MARBLE = 0.0035;              // how far noise drags the border between two flavours (m)


// Buffers are big and rebuilt constantly, so each caller lane keeps its own and grows them.
class Scratch {
  constructor() { this.field = new Float32Array(0); this.cells = new Int32Array(0); this.pos = new Float32Array(3 * 4096); this.nor = new Float32Array(3 * 4096); this.idx = new Uint32Array(6 * 8192); }
  grid(n) {
    if (this.field.length < n) { this.field = new Float32Array(Math.ceil(n * 1.3)); this.cells = new Int32Array(this.field.length); } else this.field.fill(0, 0, n);
    return this.field;
  }
}
const lanes = { live: new Scratch(), fine: new Scratch() };

// Uniform bins over the portions, for "which portions are near this point".
export class Bins {
  constructor(parts, rx, q) {
    this.parts = parts; this.q = q;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity, big = 0;
    for (const p of parts) {
      x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z);
      big = Math.max(big, p.r);
    }
    this.k = rx;                                  // horizontal radius per unit of p.r
    const s = this.size = Math.max(1e-4, big * rx * SUPPORT);
    Object.assign(this, { x0: x0 - s, y0: y0 - s, z0: z0 - s });
    const nx = this.nx = Math.ceil((x1 - x0) / s) + 3, ny = this.ny = Math.ceil((y1 - y0) / s) + 3, nz = this.nz = Math.ceil((z1 - z0) / s) + 3;
    const start = this.start = new Int32Array(nx * ny * nz + 1), at = parts.map((p) => this._bin(p.x, p.y, p.z));
    for (const b of at) start[b + 1]++;
    for (let i = 1; i < start.length; i++) start[i] += start[i - 1];
    const fill = start.slice(), list = this.list = new Int32Array(parts.length);
    at.forEach((b, i) => { list[fill[b]++] = i; });
  }
  _bin(x, y, z) {
    const s = this.size;
    return (Math.floor((z - this.z0) / s) * this.ny + Math.floor((y - this.y0) / s)) * this.nx + Math.floor((x - this.x0) / s);
  }
  // Share of each flavour at a point, into `out`; returns the index of the closest portion.
  mix(x, y, z, out) {
    out.fill(0);
    const { parts, size: s, nx, ny, nz, start, list, k, q } = this;
    const i0 = Math.floor((x - this.x0) / s), j0 = Math.floor((y - this.y0) / s), l0 = Math.floor((z - this.z0) / s);
    let near = -1, best = Infinity, sum = 0;
    for (let l = Math.max(0, l0 - 1); l <= Math.min(nz - 1, l0 + 1); l++) for (let j = Math.max(0, j0 - 1); j <= Math.min(ny - 1, j0 + 1); j++) for (let i = Math.max(0, i0 - 1); i <= Math.min(nx - 1, i0 + 1); i++) {
      const b = (l * ny + j) * nx + i;
      for (let n = start[b]; n < start[b + 1]; n++) {
        const p = parts[list[n]], h = 1 / (p.r * k * 1.7), dx = (x - p.x) * h, dy = (y - p.y) * h / q, dz = (z - p.z) * h, d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < best) { best = d2; near = list[n]; }
        if (d2 >= 1) continue;
        const w = (1 - d2) ** 4;
        out[p.f] += w; sum += w;
      }
    }
    if (sum > 1e-9) for (let f = 0; f < NF; f++) out[f] /= sum;
    else if (near >= 0) out[parts[near].f] = 1;
    return near;
  }
  // The same, looked up a little off to the side, so borders between flavours wander.
  marbled(x, y, z, out) {
    const a = 85, m = MARBLE;
    return this.mix(x + noise3(x * a, y * a, z * a) * m, y + noise3(x * a + 9.2, y * a + 3.1, z * a) * m, z + noise3(x * a, y * a + 5.7, z * a + 7.7) * m, out);
  }
}

// Loose pieces of a portion, each in a fixed direction from its middle. A portion that is still
// growing gets them one after the other, and each grows in turn: `grown` is how far it has.
function piecesOf(p, kinds) {
  const full = p.full ?? p.v;
  if (!p.pieces) {
    const rnd = mulberry32(p.seed * 7919 + 13);
    p.pieces = kinds.flatMap((mesh) => Array.from({ length: Math.floor(mesh.spec.perPortion * Math.cbrt(full / 2.5) ** 2 + rnd()) }, () => {
      const u = rnd() * 2 - 1, a = rnd() * Math.PI * 2, s = Math.sqrt(1 - u * u);
      return { x: s * Math.cos(a), y: u, z: s * Math.sin(a), yaw: rnd() * Math.PI * 2, lean: (rnd() - 0.5) * 0.9, tip: (rnd() - 0.5) * 0.9, mesh, k: 1 + (rnd() - 0.5) * mesh.spec.vary, lum: 0.72 + rnd() * 0.62, grown: 1 };
    }));
  }
  const reached = p.v / full * (p.pieces.length + 1);
  p.pieces.forEach((c, i) => { c.grown = Math.min(1, Math.max(0, reached - i)); });
  return p.pieces;
}

let builds = 0;

// Generator: yields between slices of work and returns { geometry, owner, top, reach } where
// `owner` names the portion each vertex belongs to.
//   cell    grid spacing (m)          q       height / width of a portion's bump
//   floor   nothing below this height counts as visible volume
//   mould   (v: {x, y, z}) => void, pushes a point out of the surroundings
//   buried  (x, y, z, size) => true where a loose piece would not be seen or would stick through something
//   base    (x, z) => how low a loose piece may reach there: it is pressed flat against what it lies on
//   walls   planes { n, d } that loose pieces are pressed flat against
export function* extractSurface(parts, { cell, q = 1, floor = -Infinity, mould = null, buried = null, base = null, walls = null, lane = 'fine' }) {
  const S = lanes[lane], rx = Math.cbrt(1 / q);     // keeps a flattened portion's volume
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity, ml = 0;
  for (const p of parts) {
    const h = p.r * rx * SUPPORT * SOFT[p.f], v = h * q;
    x0 = Math.min(x0, p.x - h); x1 = Math.max(x1, p.x + h); y0 = Math.min(y0, p.y - v); y1 = Math.max(y1, p.y + v); z0 = Math.min(z0, p.z - h); z1 = Math.max(z1, p.z + h);
    ml += p.v;
  }
  x0 -= cell; y0 -= cell; z0 -= cell;
  const nx = Math.ceil((x1 - x0) / cell) + 2, ny = Math.ceil((y1 - y0) / cell) + 2, nz = Math.ceil((z1 - z0) / cell) + 2, sxy = nx * ny, N = sxy * nz;
  const F = S.grid(N), C = S.cells;
  let budget = 0;
  for (const p of parts) {
    const h = p.r * rx * SUPPORT * SOFT[p.f], v = h * q, ih = cell / h, iv = cell / v;
    const cx = (p.x - x0) / cell, cy = (p.y - y0) / cell, cz = (p.z - z0) / cell;
    const i0 = Math.ceil(cx - 1 / ih), i1 = Math.floor(cx + 1 / ih), j0 = Math.ceil(cy - 1 / iv), j1 = Math.floor(cy + 1 / iv), k0 = Math.ceil(cz - 1 / ih), k1 = Math.floor(cz + 1 / ih);
    for (let k = k0; k <= k1; k++) {
      const dz = (k - cz) * ih, z2 = dz * dz;
      for (let j = j0; j <= j1; j++) {
        const dy = (j - cy) * iv, yz = z2 + dy * dy;
        if (yz >= 1) continue;
        const row = k * sxy + j * nx;
        for (let i = i0; i <= i1; i++) {
          const dx = (i - cx) * ih, t = 1 - yz - dx * dx;
          if (t > 0) F[row + i] += t * t * t;
        }
      }
    }
    budget += (i1 - i0) * (j1 - j0) * (k1 - k0);
    if (budget > 400000) { budget = 0; yield; }
  }

  // The level that encloses the right volume, from a histogram of the field.
  const BINS = 1024, FMAX = 2.5, hist = new Int32Array(BINS), jf = Math.max(0, Math.ceil((floor - y0) / cell));
  for (let k = 0; k < nz; k++) for (let j = jf; j < ny; j++) { const row = k * sxy + j * nx; for (let i = 0; i < nx; i++) { const f = F[row + i]; if (f > 0) hist[f >= FMAX ? BINS - 1 : (f / FMAX * BINS) | 0]++; } }
  const want = ml * 1e-6 / (cell * cell * cell);
  let have = 0, b = BINS - 1;
  for (; b > 0; b--) { if (have + hist[b] >= want) break; have += hist[b]; }
  const iso = Math.max(0.03, (b + 1 - Math.min(1, (want - have) / Math.max(1, hist[b]))) / BINS * FMAX);
  yield;

  // Naive surface nets: one vertex per cell the level passes through, one quad per crossed edge.
  let nv = 0, ni = 0, P = S.pos, I = S.idx;
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) {
    const row = k * sxy + j * nx;
    if (P.length < (nv + nx) * 3) { const g = new Float32Array(P.length * 2); g.set(P); P = S.pos = g; S.nor = new Float32Array(g.length); }
    if (I.length < ni + nx * 18) { const g = new Uint32Array(I.length * 2); g.set(I); I = S.idx = g; }
    let a0 = F[row] > iso, a1 = F[row + nx] > iso, a2 = F[row + sxy] > iso, a3 = F[row + sxy + nx] > iso;
    for (let i = 0; i < nx - 1; i++) {
      const c = row + i, b0 = F[c + 1] > iso, b1 = F[c + 1 + nx] > iso, b2 = F[c + 1 + sxy] > iso, b3 = F[c + 1 + sxy + nx] > iso;
      const n = a0 + a1 + a2 + a3 + b0 + b1 + b2 + b3;
      if (n !== 0 && n !== 8) {
        const f0 = F[c], f1 = F[c + 1], f2 = F[c + nx], f3 = F[c + nx + 1], f4 = F[c + sxy], f5 = F[c + sxy + 1], f6 = F[c + sxy + nx], f7 = F[c + sxy + nx + 1];
        let sx = 0, sy = 0, sz = 0, m = 0, t;
        if (a0 !== b0) { sx += (iso - f0) / (f1 - f0); m++; }
        if (a1 !== b1) { sx += (iso - f2) / (f3 - f2); sy++; m++; }
        if (a2 !== b2) { sx += (iso - f4) / (f5 - f4); sz++; m++; }
        if (a3 !== b3) { sx += (iso - f6) / (f7 - f6); sy++; sz++; m++; }
        if (a0 !== a1) { sy += (iso - f0) / (f2 - f0); m++; }
        if (b0 !== b1) { sy += (iso - f1) / (f3 - f1); sx++; m++; }
        if (a2 !== a3) { sy += (iso - f4) / (f6 - f4); sz++; m++; }
        if (b2 !== b3) { sy += (iso - f5) / (f7 - f5); sx++; sz++; m++; }
        if (a0 !== a2) { sz += (iso - f0) / (f4 - f0); m++; }
        if (b0 !== b2) { sz += (iso - f1) / (f5 - f1); sx++; m++; }
        if (a1 !== a3) { sz += (iso - f2) / (f6 - f2); sy++; m++; }
        if (b1 !== b3) { sz += (iso - f3) / (f7 - f3); sx++; sy++; m++; }
        t = 1 / m;
        P[nv * 3] = x0 + (i + sx * t) * cell; P[nv * 3 + 1] = y0 + (j + sy * t) * cell; P[nv * 3 + 2] = z0 + (k + sz * t) * cell;
        C[c] = nv++;
        // Quads for the three edges that leave this cell's low corner; the other cells round
        // each edge have already been visited.
        if (a0 !== b0 && j > 0 && k > 0) { const p = C[c], q1 = C[c - nx], r = C[c - nx - sxy], s = C[c - sxy]; if (a0) { I[ni++] = p; I[ni++] = q1; I[ni++] = r; I[ni++] = p; I[ni++] = r; I[ni++] = s; } else { I[ni++] = p; I[ni++] = r; I[ni++] = q1; I[ni++] = p; I[ni++] = s; I[ni++] = r; } }
        if (a0 !== a1 && i > 0 && k > 0) { const p = C[c], q1 = C[c - sxy], r = C[c - sxy - 1], s = C[c - 1]; if (a0) { I[ni++] = p; I[ni++] = q1; I[ni++] = r; I[ni++] = p; I[ni++] = r; I[ni++] = s; } else { I[ni++] = p; I[ni++] = r; I[ni++] = q1; I[ni++] = p; I[ni++] = s; I[ni++] = r; } }
        if (a0 !== a2 && i > 0 && j > 0) { const p = C[c], q1 = C[c - 1], r = C[c - 1 - nx], s = C[c - nx]; if (a0) { I[ni++] = p; I[ni++] = q1; I[ni++] = r; I[ni++] = p; I[ni++] = r; I[ni++] = s; } else { I[ni++] = p; I[ni++] = r; I[ni++] = q1; I[ni++] = p; I[ni++] = s; I[ni++] = r; } }
      }
      a0 = b0; a1 = b1; a2 = b2; a3 = b3;
    }
  }
  yield;

  const bins = new Bins(parts, rx, q), mix = new Float32Array(NF);
  const plain = parts.every((p) => p.f === parts[0].f), near = new Uint16Array(nv);
  const share = new Float32Array(plain ? 0 : nv * NF);
  for (let v = 0; v < nv; v++) {
    near[v] = Math.max(0, bins.marbled(P[v * 3], P[v * 3 + 1], P[v * 3 + 2], mix));
    if (!plain) share.set(mix, v * NF);
    if ((v & 2047) === 2047) yield;
  }
  const nor = S.nor;
  normals(P, nor, I, nv, ni);
  // Relief: crags on a paste, soft folds where a spoon turned a cream over.
  const f0 = parts[0].f;
  for (let v = 0; v < nv; v++) {
    const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    let crag = 0, fold = 0;
    if (plain) { crag = CRAG[f0]; fold = FOLD[f0]; } else for (let f = 0; f < NF; f++) { const w = share[v * NF + f]; crag += CRAG[f] * w; fold += FOLD[f] * w; }
    let d = crag * (noise3(x * 130, y * 130, z * 130) + 0.55 * noise3(x * 310 + 4, y * 310, z * 310 + 9));
    if (fold > 1e-6) d += fold * Math.sin((x * 0.8 + z * 0.6 + y * 0.5) * 420 + noise3(x * 45, y * 45, z * 45) * 5);
    P[v * 3] = x + nor[v * 3] * d; P[v * 3 + 1] = y + nor[v * 3 + 1] * d; P[v * 3 + 2] = z + nor[v * 3 + 2] * d;
  }
  if (mould) { const p = { x: 0, y: 0, z: 0 }; for (let v = 0; v < nv; v++) { p.x = P[v * 3]; p.y = P[v * 3 + 1]; p.z = P[v * 3 + 2]; mould(p); P[v * 3] = p.x; P[v * 3 + 1] = p.y; P[v * 3 + 2] = p.z; } }
  normals(P, nor, I, nv, ni);
  yield;

  // Loose pieces ride on their portion and show where its own direction meets the skin.
  const at = (x, y, z) => {
    const fx = (x - x0) / cell, fy = (y - y0) / cell, fz = (z - z0) / cell, i = Math.floor(fx), j = Math.floor(fy), k = Math.floor(fz);
    if (i < 0 || j < 0 || k < 0 || i > nx - 2 || j > ny - 2 || k > nz - 2) return 0;
    const u = fx - i, v = fy - j, w = fz - k, c = k * sxy + j * nx + i;
    const a = (F[c] * (1 - u) + F[c + 1] * u) * (1 - v) + (F[c + nx] * (1 - u) + F[c + nx + 1] * u) * v;
    const e = c + sxy, g = (F[e] * (1 - u) + F[e + 1] * u) * (1 - v) + (F[e + nx] * (1 - u) + F[e + nx + 1] * u) * v;
    return a * (1 - w) + g * w;
  };
  const placed = [];
  let pv = 0, pi = 0;
  for (let n = 0; n < parts.length; n++) {
    const p = parts[n], kinds = pieceMesh(p.f);
    if (!kinds.length) continue;
    for (const c of piecesOf(p, kinds)) {
      const { mesh } = c;
      if (c.grown < 0.3) continue;
      const ax = c.x * p.r * rx, ay = c.y * p.r * rx * q, az = c.z * p.r * rx;
      let s0 = 0.35, f = at(p.x + ax * s0, p.y + ay * s0, p.z + az * s0), s = 0;
      if (f <= iso) continue;
      for (let s1 = 0.5; s1 < 1.75; s1 += 0.15) { const g = at(p.x + ax * s1, p.y + ay * s1, p.z + az * s1); if (g <= iso) { s = s0 + (s1 - s0) * (f - iso) / (f - g); break; } s0 = s1; f = g; }
      if (!s) continue;
      const x = p.x + ax * s, y = p.y + ay * s, z = p.z + az * s;
      if (buried?.(x, y, z, Math.max(...mesh.spec.size) * c.k)) continue;
      const e = cell, gx = at(x - e, y, z) - at(x + e, y, z), gy = at(x, y - e, z) - at(x, y + e, z), gz = at(x, y, z - e) - at(x, y, z + e), l = Math.hypot(gx, gy, gz) || 1;
      placed.push({ c, n, x, y, z, nx: gx / l, ny: gy / l, nz: gz / l });
      pv += mesh.pos.length / 3; pi += mesh.idx.length;
    }
  }
  yield;

  const total = nv + pv, pos = new Float32Array(total * 3), nr = new Float32Array(total * 3), rn = new Int8Array(total * 4), idx = new Uint32Array(ni + pi), owner = new Uint16Array(total);
  const m = newMix(total), last = m[MIXES - 1], tint = placed.some(({ c }) => c.mesh.tint) ? new Uint8Array(total * 4).fill(255) : null;
  pos.set(P.subarray(0, nv * 3)); nr.set(nor.subarray(0, nv * 3)); idx.set(I.subarray(0, ni)); owner.set(near);
  for (let v = 0; v < nv; v++) {
    if (plain) m[f0 >> 2][v * 4 + (f0 & 3)] = 255;
    else for (let f = 0; f < NF; f++) m[f >> 2][v * 4 + (f & 3)] = share[v * NF + f] * 255;
    last[v * 4 + LUM] = 127; last[v * 4 + CHAR] = parts[near[v]].char * 255;
  }
  let v0 = nv, i0 = ni;
  const T = new THREE.Vector3(), B = new THREE.Vector3(), U = new THREE.Vector3(), up = new THREE.Vector3();
  for (const { c, n, x, y, z, nx: ux, ny: uy, nz: uz } of placed) {
    // A frame standing on the skin, turned and tipped a little so no two lie alike.
    up.set(ux, uy, uz); T.set(Math.cos(c.yaw), 0.3, Math.sin(c.yaw)); B.crossVectors(T, up).normalize(); T.crossVectors(up, B);
    U.copy(up).addScaledVector(T, c.lean).addScaledVector(B, c.tip).normalize(); B.crossVectors(T, U).normalize(); T.crossVectors(U, B);
    const { mesh } = c, [sx, sy, sz] = mesh.spec.size, k = c.k * c.grown, a = sx * k, b2 = sy * k, d = sz * k, lift = b2 * (1 - 2 * Math.min(0.9, mesh.spec.sink + 0.28 + 0.2 * (c.k - 1))), f = parts[n].f, vn = mesh.pos.length / 3;
    const by = walls?.filter(({ n: w, d: at }) => x * w.x + y * w.y + z * w.z - at < 2 * Math.max(a, b2, d));
    for (let v = 0; v < vn; v++) {
      const px = mesh.pos[v * 3] * a, py = mesh.pos[v * 3 + 1] * b2 + lift, pz = mesh.pos[v * 3 + 2] * d, o = v0 + v;
      let qx = mesh.nor[v * 3] / a, qy = mesh.nor[v * 3 + 1] / b2, qz = mesh.nor[v * 3 + 2] / d; const l = 1 / Math.hypot(qx, qy, qz); qx *= l; qy *= l; qz *= l;
      pos[o * 3] = x + T.x * px + U.x * py + B.x * pz; pos[o * 3 + 1] = y + T.y * px + U.y * py + B.y * pz; pos[o * 3 + 2] = z + T.z * px + U.z * py + B.z * pz;
      if (base) pos[o * 3 + 1] = Math.max(pos[o * 3 + 1], base(pos[o * 3], pos[o * 3 + 2]));
      if (by?.length) for (const { n: w, d: at } of by) {
        const gap = pos[o * 3] * w.x + pos[o * 3 + 1] * w.y + pos[o * 3 + 2] * w.z - at;
        if (gap < 0) { pos[o * 3] -= w.x * gap; pos[o * 3 + 1] -= w.y * gap; pos[o * 3 + 2] -= w.z * gap; }
      }
      nr[o * 3] = T.x * qx + U.x * qy + B.x * qz; nr[o * 3 + 1] = T.y * qx + U.y * qy + B.y * qz; nr[o * 3 + 2] = T.z * qx + U.z * qy + B.z * qz;
      m[f >> 2][o * 4 + (f & 3)] = 255;
      last[o * 4 + LUM] = c.lum * 127; last[o * 4 + CHAR] = parts[n].char * 255; owner[o] = n;
    }
    if (mesh.tint) tint.set(mesh.tint, v0 * 4);
    for (const t of mesh.idx) idx[i0++] = t + v0;
    v0 += vn;
  }
  let top = -Infinity, reach = 0, low = Infinity;
  for (let v = 0; v < total; v++) {
    const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2], r = x * x + z * z;
    if (y > top) top = y; if (y < low) low = y; if (r > reach) reach = r;
    rn[v * 4] = nr[v * 3] * 127; rn[v * 4 + 1] = nr[v * 3 + 1] * 127; rn[v * 4 + 2] = nr[v * 3 + 2] * 127;
  }
  const g = new THREE.BufferGeometry(), attr = (a, n, norm) => new THREE.BufferAttribute(a, n, norm);
  g.setAttribute('position', attr(pos, 3)); g.setAttribute('normal', attr(nr, 3));
  g.setAttribute('aRest', attr(pos.slice(), 3)); g.setAttribute('aRestN', attr(rn, 4, true));
  m.forEach((a, k) => g.setAttribute('aMix' + k, attr(a, 4, true)));
  if (tint) g.setAttribute('aTint', attr(tint, 4, true));
  g.setIndex(attr(idx, 1));
  // Counts up across rebuilds: the renderer tells a changed shadow caster by this number.
  g.attributes.position.version = ++builds;
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, (top + low) / 2, 0), Math.hypot(Math.sqrt(reach), (top - low) / 2) + 1e-4);
  return { geometry: g, owner, top, reach: Math.sqrt(reach) };
}

function normals(P, N, I, nv, ni) {
  N.fill(0, 0, nv * 3);
  for (let t = 0; t < ni; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    N[a] += x; N[a + 1] += y; N[a + 2] += z; N[b] += x; N[b + 1] += y; N[b + 2] += z; N[c] += x; N[c + 1] += y; N[c + 2] += z;
  }
  for (let v = 0; v < nv * 3; v += 3) { const l = 1 / (Math.hypot(N[v], N[v + 1], N[v + 2]) || 1); N[v] *= l; N[v + 1] *= l; N[v + 2] *= l; }
}
