import * as THREE from 'three';
import { FLAVORS } from '../config.js';
import { BODY, PIECES, dress } from './look.js';
import { getFillingMaterial } from './pile.js';
import { FACE } from '../ooze.js';
import { LAYOUT } from '../layout.js';

// What a cut cake shows besides its painted face and the film running over it: loose pieces that
// stand out of the face and go along with the film, and strings of a stretchy filling that span the
// halves until they are pulled too far.

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const UP = new THREE.Vector3(0, 1, 0);
const B = LAYOUT.board, G = 9.81;
const MOST = 14;                    // of one kind on one face
const STAY = 0.65;                  // share of the pieces that stay on the face
const RUN = 0.008;                  // fastest a piece is carried over the board (m/s)

// Film thickness last read back from the GPU, `u`, `v` in 0 … 1.
const thick = (film, u, v) => film.buf[(clamp(Math.floor(v * film.ny), 0, film.ny - 1) * film.nx + clamp(Math.floor(u * film.nx), 0, film.nx - 1)) * 4];

// `halves` are the cut's two groups, `cut` what cutCake returned with its tangent.
class Rider {
  constructor(cut, root) {
    this.cut = cut; this.root = root;
    this.out = [cut.normal.clone().negate(), cut.normal.clone()];
    this._v = new THREE.Vector3();
  }
  // Board-space position of (u, y) on the face of half `side`, `z` in front of it.
  at(side, u, y, z, v = this._v) {
    const h = this.cut.halves[side];
    h.updateMatrix();
    return v.copy(this.cut.tangent).multiplyScalar(u).addScaledVector(UP, y).addScaledVector(this.out[side], z).applyMatrix4(h.matrix);
  }
}

export class Morsels extends Rider {
  constructor(cut, root, ooze, rheology) {
    super(cut, root);
    this.ooze = ooze; this.rheo = rheology;
    this.kinds = new Map();
    const o = new THREE.Object3D();
    for (const s of cut.slices) {
      const spec = PIECES[FLAVORS[s.f].id][s.kind], key = s.f * 8 + s.kind;
      if (!spec.tint || spec.proud === 0) continue;
      let k = this.kinds.get(key);
      if (!k) this.kinds.set(key, k = { spec, f: s.f, list: [] });
      if (k.list.length >= MOST * 2) continue;
      for (const side of [0, 1]) {
        o.rotation.set((Math.random() - 0.5) * 0.9, Math.random() * 6.28, (Math.random() - 0.5) * 0.9);
        const size = Math.min(...spec.size) * s.grow;
        k.list.push({ side, u: s.u, y: s.y, r: spec.size[0] * s.grow, size, grow: s.grow, q: o.quaternion.clone(), proud: spec.proud ?? 0.8, hold: lerp(0.2, 0.6, Math.random()), go: lerp(0.004, 0.02, Math.random()), wet: 0, give: Infinity, sunk: 0.35, p: null });
      }
    }
    for (const { list } of this.kinds.values()) for (const side of [0, 1]) this._anchor(list.filter((p) => p.side === side));
    this.meshes = [...this.kinds.values()].map((k) => {
      const n = k.list.length, g = dress(k.spec.low?.() ?? k.spec.geo(), k.f, k.spec);
      g.setAttribute('aFade', new THREE.InstancedBufferAttribute(new Float32Array(n).fill(1), 1));
      const m = new THREE.InstancedMesh(g, getFillingMaterial(), n);
      m.frustumCulled = false; m.castShadow = m.receiveShadow = true;
      m.userData.list = k.list; m.userData.size = k.spec.size;
      root.add(m);
      return m;
    });
    this.all = [...this.kinds.values()].flatMap((k) => k.list);
    this._o = o;
    this.update(0, 0);
  }

  // A piece sunk deep in the filling that stays behind the face is held by it and only gives a
  // little; one that the knife has laid bare goes with the film. The deep ones are picked one after
  // another, each as far as can be from those before it, so that they are spread over the face.
  _anchor(list) {
    const deep = [], far = (p) => (deep.length ? Math.min(...deep.map((q) => Math.hypot(q.u - p.u, q.y - p.y))) : -Math.abs(p.u));
    while (deep.length < list.length * STAY) {
      const p = list.filter((q) => !deep.includes(q)).reduce((a, b) => (far(b) > far(a) ? b : a));
      p.give = lerp(0.0004, 0.0025, Math.random()); if (p.size > 0.003) p.sunk = 0.5; deep.push(p);
    }
  }

  // Carries the pieces along with the film; `open` runs from 0 to 1 as the halves come apart.
  update(dt, open) {
    const { ooze, all } = this, { mu, tau, rho } = this.rheo;
    if (dt && ooze.active) for (const p of all) {
      if (p.p) { this._drift(p, dt); continue; }
      const h = thick(ooze.faces[p.side], 0.5 + p.u / FACE.w, p.y / FACE.h), yielded = h - tau / (rho * G);
      p.wet += (h - p.wet) * Math.min(1, dt * 5);
      if (h < p.hold * p.size * 0.8 || yielded <= 0 || p.give <= 0) continue;
      const step = Math.min(0.02, 4 * rho * G * yielded * yielded / (3 * mu), p.give / dt) * dt;
      const under = all.find((q) => q !== p && !q.p && q.side === p.side && q.y < p.y && Math.hypot(q.u - p.u, q.y - p.y) < (q.r + p.r) * 0.85);
      // It rolls down round one that is in its way.
      if (under) { if (p.give === Infinity) p.u += (p.u < under.u ? -1 : 1) * step * 0.7; continue; }
      p.y -= step; p.give -= step;
      if (p.y < p.size * 0.9) { p.p = this.at(p.side, p.u, 0, p.size * 0.9, new THREE.Vector3()); p.dir = this.out[p.side].clone().applyQuaternion(this.cut.halves[p.side].quaternion); }
    }
    const o = this._o;
    for (const m of this.meshes) {
      m.userData.list.forEach((p, i) => {
        const h = this.cut.halves[p.side], k = h.scale.x;
        if (p.p) o.position.copy(p.p).setY(Math.max(p.size * 0.78, p.wet - p.size * 0.5)); else o.position.copy(this.at(p.side, p.u, p.y, Math.max(p.size * (p.proud * open - 1), p.wet - p.size * p.sunk)));
        o.quaternion.copy(p.q);
        o.scale.fromArray(m.userData.size).multiplyScalar(p.grow * k);
        o.updateMatrix(); m.setMatrixAt(i, o.matrix);
      });
      m.instanceMatrix.needsUpdate = true;
    }
  }
  // On the board: outward with the puddle for as long as it is deep enough round the piece.
  _drift(p, dt) {
    const film = this.ooze.board, x = p.p.x + p.dir.x * p.r, z = p.p.z + p.dir.z * p.r;
    const h = thick(film, x / B.w + 0.5, z / B.d + 0.5);
    if (p.go > 0 && h > 0.0007) { const d = Math.min(p.go, RUN * Math.min(1, h / 0.0015) * dt); p.go -= d; p.p.addScaledVector(p.dir, d); }
    // A deep puddle carries it, half sunk, instead of closing over it.
    p.wet += (thick(film, p.p.x / B.w + 0.5, p.p.z / B.d + 0.5) - p.wet) * Math.min(1, dt * 5);
    for (const q of this.all) {
      if (q === p || !q.p) continue;
      const dx = p.p.x - q.p.x, dz = p.p.z - q.p.z, d = Math.hypot(dx, dz) || 1e-6, gap = (p.r + q.r) * 0.92 - d;
      if (gap > 0) { const k = Math.min(gap, 0.02 * dt) / d; p.p.x += dx * k; p.p.z += dz * k; }
    }
  }
  dispose() { for (const m of this.meshes) { m.removeFromParent(); m.geometry.dispose(); m.dispose(); } }
}

const RING = 6, STEPS = 9;          // of the tube from one face to the middle of a string
export class Strings extends Rider {
  constructor(cut, root) {
    super(cut, root);
    this.sets = [];
    for (const f of new Set(cut.strings.map((s) => s.f))) {
      const { color, rough } = BODY[FLAVORS[f].id].stretch, list = cut.strings.filter((s) => s.f === f).map((s) => ({ ...s, snap: lerp(0.016, 0.044, Math.random()), fat: lerp(0.0009, 0.002, Math.random()), sag: 0, loose: 0, stub: Math.random() < 0.45 ? 1 : 0, hang: lerp(0.002, 0.007, Math.random()) }));
      const n = list.length * 2 * (STEPS + 1) * RING, idx = [];
      for (let t = 0; t < list.length * 2; t++) for (let i = 0; i < STEPS; i++) for (let j = 0; j < RING; j++) {
        const a = (t * (STEPS + 1) + i) * RING, b = a + RING, k = (j + 1) % RING;
        idx.push(a + j, a + k, b + j, a + k, b + k, b + j);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => (i % 3 === 1 ? 1 : 0)), 3));
      g.setIndex(idx);
      dress(g, f, { tint: color, rough });
      const mesh = new THREE.Mesh(g, getFillingMaterial());
      mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true;
      root.add(mesh);
      this.sets.push({ mesh, list });
    }
    this.age = 0;
    this.path = Array.from({ length: STEPS + 1 }, () => new THREE.Vector3());
    this._a = new THREE.Vector3(); this._b = new THREE.Vector3(); this._m = new THREE.Vector3(); this._t = new THREE.Vector3(); this._n = new THREE.Vector3(); this._c = new THREE.Vector3();
  }
  update(dt, open) {
    if (open >= 1) this.age += dt;
    if (dt && this.age > 6) return;
    const { path, _a: a, _b: b, _m: m } = this, k = this.cut.halves[0].scale.x;
    for (const { mesh, list } of this.sets) {
      const g = mesh.geometry.attributes;
      list.forEach((s, i) => {
        this.at(0, s.u, s.y, -0.0006, a); this.at(1, s.u, s.y, -0.0006, b);
        const len = a.distanceTo(b);
        if (len > s.snap) s.loose += dt;
        s.sag += (Math.min(a.y - 0.0012, len * (0.16 + 0.2 * smoothstep(this.age, 0, 4))) - s.sag) * Math.min(1, dt * 6);
        const back = 1 - Math.exp(-s.loose * 9), mid = lerp(s.fat / (1 + len / 0.009), s.fat * 0.75, back);
        [a, b].forEach((from, side) => {
          const far = side ? a : b;
          m.copy(this.out[side]).applyQuaternion(this.cut.halves[side].quaternion);
          for (let q = 0; q <= STEPS; q++) {
            const t = q / STEPS, p = path[q].lerpVectors(from, far, t / 2);
            p.y -= s.sag * 2 * t * (1 - t / 2);
            if (!back) continue;
            // Snapped: it shrinks back and droops down the face it hangs from.
            const off = (0.0006 + 0.2 * s.hang) * Math.sin(t * 2.4), x = from.x + m.x * off, z = from.z + m.z * off, y = Math.max(0.0008, from.y - s.hang * t * t);
            p.set(lerp(p.x, x, back), lerp(p.y, y, back), lerp(p.z, z, back));
          }
          this._tube(g, (i * 2 + side) * (STEPS + 1) * RING, (t) => k * (mid + (s.fat * 1.7 - mid) * (1 - t) ** 3 + back * s.fat * 0.55 * smoothstep(t, 0.3, 0.8) * (t < 0.99 ? 1 : 0.2)) * (1 - back * (1 - s.stub)));
        });
      });
      g.position.needsUpdate = g.normal.needsUpdate = true;
    }
  }
  _tube(g, o, radius) {
    const { path, _t: t, _n: n, _c: c } = this;
    for (let q = 0; q <= STEPS; q++) {
      t.subVectors(path[Math.min(STEPS, q + 1)], path[Math.max(0, q - 1)]).normalize();
      n.set(-t.z, 0, t.x);
      if (n.lengthSq() < 1e-6) n.set(1, 0, 0);
      n.normalize(); c.crossVectors(t, n);
      const r = radius(q / STEPS), p = path[q];
      for (let j = 0; j < RING; j++) {
        const w = j / RING * 2 * Math.PI, x = Math.cos(w), y = Math.sin(w), v = o + q * RING + j, nx = n.x * x + c.x * y, ny = n.y * x + c.y * y, nz = n.z * x + c.z * y;
        g.normal.setXYZ(v, nx, ny, nz); g.position.setXYZ(v, p.x + nx * r, p.y + ny * r, p.z + nz * r);
      }
    }
  }
  dispose() { for (const { mesh } of this.sets) { mesh.removeFromParent(); mesh.geometry.dispose(); } }
}
