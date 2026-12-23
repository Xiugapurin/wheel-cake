import * as THREE from 'three';
import { FLAVORS, GRILL } from '../config.js';
import { extractSurface } from './surface.js';
import { Pile, CAKE_R, getFillingMaterial, makePart, relax } from './pile.js';
import { runThrough } from '../core/jobs.js';

const SHAPES = 3;                   // per flavour
const MAX = 60;                     // blobs of one shape alive at once
const KEEP = 14, FADE = 2.5;        // seconds a blob lies on the counter, then how long it takes to go
const FLAT = 0.52;                  // height of a landed blob relative to its width
const BURN = 38;                    // seconds on the hot plate from fresh to charcoal
const DOWN = new THREE.Vector3(0, -9.81, 0);

// Blobs of filling that fell: in the air and wherever they landed off the grill.
export class Drops {
  constructor(scene) {
    this.items = [];
    // A few shapes per flavour, each a couple of portions run together.
    this.meshes = FLAVORS.flatMap((f, i) => Array.from({ length: SHAPES }, (_, k) => {
      const a = 2.1 * k + i, off = 0.0035 + 0.0012 * k, bits = [[1.25, 0, 0, 0], [0.75, Math.cos(a) * off, 0.001 * k, Math.sin(a) * off], [0.5, Math.cos(a + 2.2) * off * 1.3, 0.0015, Math.sin(a + 2.2) * off * 1.3]];
      const g = runThrough(extractSurface(bits.map(([v, x, y, z], j) => Object.assign(makePart(i, v, x, y, z), { seed: 40 + i * 9 + k * 3 + j })), { cell: 0.0013 })).geometry;
      const m = new THREE.InstancedMesh(g, getFillingMaterial(), MAX);
      g.setAttribute('aFade', new THREE.InstancedBufferAttribute(new Float32Array(MAX).fill(1), 1));
      m.count = 0; m.visible = false; m.frustumCulled = false; m.castShadow = m.receiveShadow = true; m.name = 'drops';
      scene.add(m);
      return m;
    }));
    this.fallen = 0; this.gone = 0;      // ml that ever fell, and ml that has since faded or left the stall
    this._o = new THREE.Object3D();
  }
  // Drops portion `p` from a world position. `land(item)` is asked where it comes down: it
  // returns a height to come to rest at, or null when it has taken the portion in itself.
  add(p, pos, vel, land) {
    this.fallen += p.v;
    const mesh = p.f * SHAPES + Math.floor(Math.random() * SHAPES), same = this.items.filter((d) => d.mesh === mesh);
    if (same.length >= MAX) { this.gone += same[0].p.v; this.items.splice(this.items.indexOf(same[0]), 1); }
    this.items.push({ p, mesh, pos: pos.clone(), vel: vel.clone(), land, yaw: Math.random() * 6.28, lean: (Math.random() - 0.5) * 0.7, k: Math.cbrt(p.v / 2.5), down: -1, y: 0 });
  }
  get count() { return this.items.length; }

  update(dt) {
    if (!this.items.length) return;
    let moving = false;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const d = this.items[i];
      if (d.down >= 0) {
        if (d.down < 0.2 || d.down > KEEP) moving = true;
        d.down += dt;
        if (d.down > KEEP + FADE) { this.gone += d.p.v; this.items.splice(i, 1); }
        continue;
      }
      moving = true;
      d.was = d.pos.y;
      d.vel.y -= 9.81 * dt; d.pos.addScaledVector(d.vel, dt);
      const y = d.land(d);
      if (y === null || d.pos.y < 0.02) { if (y !== null) this.gone += d.p.v; this.items.splice(i, 1); continue; }
      if (d.pos.y - d.p.r * 0.4 <= y) { d.down = 0; d.y = y; }
    }
    if (!moving) return;
    const o = this._o, n = new Array(this.meshes.length).fill(0);
    for (const d of this.items) {
      const m = this.meshes[d.mesh], i = n[d.mesh]++;
      if (d.down < 0) {
        const s = 1 + Math.min(0.45, Math.abs(d.vel.y) * 0.22);
        o.scale.set(d.k / Math.sqrt(s), d.k * s, d.k / Math.sqrt(s)); o.position.copy(d.pos); o.rotation.set(d.lean, d.yaw, 0);
      } else {
        const t = Math.min(1, d.down / 0.16), f = THREE.MathUtils.lerp(1.2, FLAT, 1 - (1 - t) ** 3), w = 1 / Math.sqrt(f);
        o.scale.set(d.k * w, d.k * f, d.k * w); o.position.set(d.pos.x, d.y + d.p.r * f * 0.72, d.pos.z); o.rotation.set(0, d.yaw, 0);
      }
      o.updateMatrix(); m.setMatrixAt(i, o.matrix);
      m.geometry.attributes.aFade.array[i] = d.down > KEEP ? 1 - (d.down - KEEP) / FADE : 1;
    }
    this.meshes.forEach((m, f) => { if (!n[f] && !m.count) return; m.count = n[f]; m.visible = m.count > 0; m.instanceMatrix.needsUpdate = true; m.geometry.attributes.aFade.needsUpdate = true; });
  }
}

// Filling lying on the grill plate round one cup. It sizzles, browns and finally chars there.
export class PlateSpill extends Pile {
  constructor(scene, x, y, z) {
    super();
    this.q = FLAT; this.group.position.set(x, y, z); this.group.name = 'spill';
    scene.add(this.group);
    this.keepOut = CAKE_R;           // the cup's cake and heap reach this far out
    this.bounds = { x0: -GRILL.plateW, x1: GRILL.plateW, z0: -GRILL.plateD, z1: GRILL.plateD };
    this.tick = 0; this.cups = []; this.hot = 0;
  }
  // How much there is to sizzle; nothing, once all of it has rolled away.
  get heat() { return this.parts.length ? this.hot : 0; }
  _shed() {
    // Only so much fits round a cup; the oldest has long burnt away under the rest.
    while (this.parts.length > 110) this.parts.shift();
  }
  _capacity() { return {}; }
  _collide = (p) => {
    const w = p.r * 1.1, rho = Math.hypot(p.x, p.z) || 1e-6, min = this.keepOut + w * 0.35, b = this.bounds;
    if (rho < min) { const k = min / rho; p.x *= k; p.z *= k; }
    p.x = Math.min(b.x1 - w, Math.max(b.x0 + w, p.x)); p.z = Math.min(b.z1 - w, Math.max(b.z0 + w, p.z));
    if (p.y >= p.r * 0.8) return false;
    p.y = p.r * 0.8; p.x += (p.ox - p.x) * 0.5; p.z += (p.oz - p.z) * 0.5;
    return true;
  };
  _mould = (v) => { v.y = Math.max(v.y, 0.0001); };
  _buried = (x, y) => y < 0.001;

  update(dt) {
    if (!this.parts.length) return;
    let hot = 0;
    for (const p of this.parts) { hot += Math.max(0, 1 - p.char); p.char = Math.min(1, p.char + dt / BURN); }
    this.hot = hot;
    if (!this.asleep) {
      const q = this.q;
      for (const p of this.parts) { p.y /= q; p.vy /= q; }
      const fast = relax(this.parts, dt, DOWN, this._collide);
      for (const p of this.parts) { p.y *= q; p.vy *= q; }
      for (const { hole, x, z } of this.cups) {
        const open = !hole.shell?.lid;
        for (let i = this.parts.length - 1; i >= 0; i--) {
          const p = this.parts[i], dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz) || 1e-6;
          if (open && d < CAKE_R * 0.9) { this.parts.splice(i, 1); p.y += 0.004; this.onSlide(p, this); } else if (d < CAKE_R + p.r * (open ? 0.7 : 0.4) && d >= CAKE_R * 0.9) {
            // Balanced on a rim: tip it one way or the other.
            const k = (open && d < CAKE_R + p.r * 0.2 ? -0.0012 : 0.0012) / d; p.x += dx * k; p.z += dz * k;
          }
        }
      }
      if (!this.parts.length) { this.asleep = true; this._show(null); return; }
      this.still = fast < 0.02 ? this.still + dt : 0;
      this.awakeFor = (this.awakeFor ?? 0) + dt;
      if (this.still > 0.1 || this.awakeFor > 1.2) { this.asleep = true; this.awakeFor = 0; for (const p of this.parts) p.vx = p.vy = p.vz = 0; this.refine(); }
      this.sketch();
    } else if ((this.tick += dt) > 0.4) { this.tick = 0; this.tint(); }
  }
}
