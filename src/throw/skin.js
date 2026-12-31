import * as THREE from 'three';
import { FLAVORS } from '../config.js';
import { MIXES, LUM, newMix, noise3 } from '../filling/look.js';
import { getFillingMaterial } from '../filling/pile.js';

const { clamp, lerp } = THREE.MathUtils;
const NX = 44, NY = 60;              // cells of the sheet that filling on a skin is drawn with
const UNDER = -0.004;                // where the sheet shows nothing it lies this far under the skin (m)
const BORDER = 0.022;                // towards its edge the sheet thins out, or a big splat would end in a straight line (m)
const PINNED = 0.5;                  // the look of a filling is drawn at twice its size out there
const _d = new THREE.Vector3(), _p = new THREE.Vector3(), _n = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _q = new THREE.Vector3();

// The skin of a head or a torso, looked up by direction from its middle (see `skins` in
// src/customers/animals.js). Everything is in the space of its mesh.
export class Skin {
  constructor({ mesh, middle, nu, nv }) {
    this.mesh = mesh; this.nu = nu; this.nv = nv; this.middle = new THREE.Vector3(...middle);
    this.pos = mesh.geometry.attributes.position.array; this.nor = mesh.geometry.attributes.normal.array;
  }
  // The point the skin has in direction `d` (unit length), and its normal.
  along(d, p, n) {
    const { nu, nv, pos, nor } = this, u = (Math.atan2(d.x, d.z) / (Math.PI * 2) + 0.5) * nu, v = Math.acos(clamp(d.y, -1, 1)) / Math.PI * nv;
    const i = Math.min(nu - 1, Math.floor(u)), j = Math.min(nv - 1, Math.floor(v)), a = u - i, b = v - j, k = (j * (nu + 1) + i) * 3, m = k + (nu + 1) * 3;
    const w0 = (1 - a) * (1 - b), w1 = a * (1 - b), w2 = (1 - a) * b, w3 = a * b, at = (s, c) => s[k + c] * w0 + s[k + 3 + c] * w1 + s[m + c] * w2 + s[m + 3 + c] * w3;
    p.set(at(pos, 0), at(pos, 1), at(pos, 2));
    n?.set(at(nor, 0), at(nor, 1), at(nor, 2)).normalize();
    return p;
  }
  // How far its furthest point is from its middle.
  get far() { return this._far ??= Math.max(...Array.from({ length: this.pos.length / 3 }, (_, i) => _p.fromArray(this.pos, i * 3).distanceTo(this.middle))); }
  // How deep a point is inside; negative outside.
  depth(q) { const l = _d.subVectors(q, this.middle).length(); return this.along(_d.divideScalar(l || 1), _p, null).distanceTo(this.middle) - l; }
  // Where a ray from `o` along `d` comes through the skin, or null.
  meet(o, d, p, n) {
    const mid = _q.subVectors(this.middle, o).dot(d), from = mid - 0.3, step = 0.012; let was = from;
    for (let t = from; t < mid + 0.3; was = t, t += step) {
      if (t < 0 || this.depth(p.copy(o).addScaledVector(d, t)) < 0) continue;
      let a = was, b = t; for (let i = 0; i < 10; i++) { const m = (a + b) / 2; if (this.depth(p.copy(o).addScaledVector(d, m)) < 0) a = m; else b = m; }
      return this.along(_d.subVectors(p, this.middle).normalize(), p, n);
    }
    return null;
  }
}

// Filling that sticks to a skin: a sheet laid over it whose thickness is a field of round lobes and
// of runs trickling down. Where the field is empty the sheet dips under the skin and is not seen,
// so the filling can take any shape and change it from frame to frame.
//   lobes [{ x, y, r, w?, f }]   metres from the middle of the sheet, y down; `w` weight, `f` flavour
//   runs  [{ x, y, w, len, f }]  a trickle `w` wide from (x, y) downward
export class Splat {
  constructor(skin, at, { lobes = [], runs = [], thick = 0.008, rag = 0.35, grain = 0.02, wide = 0.12, up = 0.1, down = 0.2, tint = null, eyes = [], seed = Math.random() * 90 }) {
    Object.assign(this, { skin, lobes, runs, thick, slide: 0, gone: 0, open: 1 });
    const n = (NX + 1) * (NY + 1), mid = skin.middle, d0 = new THREE.Vector3().subVectors(at, mid), R = d0.length(), across = new THREE.Vector3(), down1 = new THREE.Vector3(0, -1, 0);
    d0.normalize();
    if (Math.abs(d0.y) > 0.97) down1.set(0, 0, 1);
    down1.addScaledVector(d0, -down1.dot(d0)).normalize(); across.crossVectors(d0, down1).normalize();
    this.cells = new Float32Array(n * 2); this.foot = new Float32Array(n * 3); this.out = new Float32Array(n * 3); this.rough = new Float32Array(n); this.h = new Float32Array(n);
    const g = this.geometry = new THREE.BufferGeometry(), pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), rest = new Float32Array(n * 3), restN = new Int8Array(n * 4), mix = newMix(n), idx = [];
    for (let j = 0, k = 0; j <= NY; j++) for (let i = 0; i <= NX; i++, k++) {
      const x = lerp(-wide, wide, i / NX), y = lerp(-up, down, j / NY), l = Math.hypot(x, y) || 1e-6, a = l / R, s = Math.sin(a) / l;
      _q.copy(d0).multiplyScalar(Math.cos(a)).addScaledVector(across, x * s).addScaledVector(down1, y * s).normalize();
      skin.along(_q, _p, _n);
      this.cells[k * 2] = x; this.cells[k * 2 + 1] = y; _p.toArray(this.foot, k * 3); _n.toArray(this.out, k * 3);
      // Never over an eye: they have to go on blinking out of it.
      let eye = 0; for (const e of eyes) eye = Math.max(eye, 1.15 - Math.hypot((_p.x - e.x) / e.r[0], (_p.y - e.y) / e.r[1], (_p.z - e.z) / 0.06));
      this.rough[k] = rag * (0.6 * noise3(x * 45 + seed, y * 45, seed) + 0.4 * noise3(x * 110, y * 110 + seed, seed)) + grain * noise3(x * 300, y * 300, seed) - 6 * Math.max(0, eye) - 3 * Math.max(0, 1 - Math.min(wide - Math.abs(x), up + y, down - y) / BORDER);
      rest[k * 3] = x * PINNED + seed * 0.013; rest[k * 3 + 1] = y * PINNED; rest[k * 3 + 2] = seed * 0.007; restN[k * 4 + 2] = 127;
      for (let c = 0; c < 4; c++) mix[MIXES - 1][k * 4 + c] = c === LUM ? 127 : 0;
      if (i < NX && j < NY) { const b = k + NX + 1; idx.push(k, b, k + 1, k + 1, b, b + 1); }
    }
    Object.assign(this, { rest, mix });
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('aRest', new THREE.BufferAttribute(rest, 3)); g.setAttribute('aRestN', new THREE.BufferAttribute(restN, 4, true));
    mix.forEach((a, k) => g.setAttribute('aMix' + k, new THREE.BufferAttribute(a, 4, true)));
    if (tint) {
      const c = new THREE.Color(tint.color), t = new Uint8Array(n * 4);
      for (let i = 0; i < n; i++) t.set([Math.sqrt(c.r) * 255, Math.sqrt(c.g) * 255, Math.sqrt(c.b) * 255, tint.rough * 255], i * 4);
      g.setAttribute('aTint', new THREE.BufferAttribute(t, 4, true));
    }
    g.setIndex(idx);
    this._dye();
    this.mesh = new THREE.Mesh(g, getFillingMaterial()); this.mesh.name = 'splat';
    this.mesh.matrixAutoUpdate = false; this.mesh.frustumCulled = false; this.mesh.receiveShadow = true;
    this.shape();
  }
  // Which flavour lies where; the shader marbles them where two meet.
  _dye() {
    const all = [...this.lobes, ...this.runs], n = this.h.length, share = new Float32Array(FLAVORS.length);
    for (let k = 0; k < n; k++) {
      const x = this.cells[k * 2], y = this.cells[k * 2 + 1]; share.fill(0); let sum = 1e-9;
      for (const l of all) { const dy = l.len === undefined ? y - l.y : Math.max(0, l.y - y), w = 1 / (1e-5 + ((x - l.x) ** 2 + dy * dy) / (l.r ?? l.w) ** 2) ** 2; share[l.f] += w; sum += w; }
      for (let f = 0; f < share.length; f++) this.mix[f >> 2][k * 4 + (f & 3)] = share[f] / sum * 255;
    }
  }
  // Works the sheet out again; call it after changing lobes, runs, `slide` (m the whole has gone
  // down), `open` (0…1, how far it has spread) or `gone` (0…1, how far it has worn off).
  shape() {
    const { cells, foot, out, rough, h, lobes, runs, thick, slide, open } = this, n = h.length, W = NX + 1, P = this.geometry.attributes.position, N = this.geometry.attributes.normal, pos = P.array, nor = N.array, worn = this.gone * 1.6;
    for (let k = 0; k < n; k++) {
      const x = cells[k * 2], y = cells[k * 2 + 1] - slide;
      let s = 0;
      for (const l of lobes) { const r = l.r * open, dx = x - l.x * open, dy = y - l.y * open, q = 1 - (dx * dx + dy * dy) / (r * r); if (q > 0) s += q * q * (l.w ?? 1); }
      for (const l of runs) {
        if (l.len <= 0) continue;
        const dx = x - l.x - 0.12 * l.w * Math.sin(y * 60 + l.x * 90), t = clamp((y - l.y) / l.len, 0, 1), dy = y - l.y - t * l.len, r = l.w * (1.15 - 0.45 * t + 0.55 * Math.max(0, 1 - Math.abs(1 - t) * l.len / (l.w * 1.4))), q = 1 - (dx * dx + dy * dy) / (r * r);
        if (q > 0) s = Math.max(s, s * 0.5 + q * 0.9);
      }
      const e = s > 0 || rough[k] < 0 ? s + rough[k] * Math.min(1, s * 3) - 0.16 - worn : -1;
      h[k] = e <= 0 ? Math.max(UNDER, e * 0.05) : thick * Math.tanh(e * 2.6);
      const o = k * 3; for (let c = 0; c < 3; c++) pos[o + c] = foot[o + c] + out[o + c] * h[k];
    }
    for (let j = 0, k = 0; j <= NY; j++) for (let i = 0; i <= NX; i++, k++) {
      const l = k - (i ? 1 : 0), r = k + (i < NX ? 1 : 0), u = k - (j ? W : 0), d = k + (j < NY ? W : 0);
      _a.set(pos[r * 3] - pos[l * 3], pos[r * 3 + 1] - pos[l * 3 + 1], pos[r * 3 + 2] - pos[l * 3 + 2]); _b.set(pos[d * 3] - pos[u * 3], pos[d * 3 + 1] - pos[u * 3 + 1], pos[d * 3 + 2] - pos[u * 3 + 2]);
      _n.crossVectors(_b, _a).normalize().toArray(nor, k * 3);
    }
    P.needsUpdate = N.needsUpdate = true;
  }
  // On top of what sticks there, in the space of the skin.
  top(x, y, out) { const i = Math.round(clamp((x - this.cells[0]) / (this.cells[2] - this.cells[0]), 0, NX)), j = Math.round(clamp((y - this.cells[1]) / (this.cells[(NX + 1) * 2 + 1] - this.cells[1]), 0, NY)); return out.fromArray(this.geometry.attributes.position.array, (j * (NX + 1) + i) * 3); }
  follow() { this.mesh.matrix.copy(this.skin.mesh.matrixWorld); this.mesh.matrixWorldNeedsUpdate = true; }
  dispose() { this.mesh.removeFromParent(); this.geometry.dispose(); }
}

// Level ground at `p` for a splat to lie on.
export function floorSkin(p) {
  const o = new THREE.Object3D(), R = 0.4;
  o.position.copy(p); o.updateMatrixWorld();
  return { mesh: o, middle: new THREE.Vector3(0, -R, 0), along: (d, q, n) => { n?.set(0, 1, 0); const k = R / Math.max(0.2, d.y); return q.set(d.x * k, 0, d.z * k); } };
}
