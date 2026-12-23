import * as THREE from 'three';
import { SPOON } from '../tools.js';
import { FLAVOR_INDEX } from './look.js';
import { Pile, makePart, relax } from './pile.js';

const { clamp } = THREE.MathUtils;
const S = SPOON, PACK = 0.8, PIECE = 2.6;       // ml that comes onto the spoon as one portion
export const CARRY = 130;                       // ml the bowl holds without shedding
const BOWL = 2 / 3 * Math.PI * S.a * S.b * S.depth * 1e6;
const OVER = 1.24;                              // how far past the rim a heap may lean

// What rides on the filling spoon. It can always take more; past CARRY it sheds portions over
// the rim, faster the more overloaded it is.
export class SpoonLoad extends Pile {
  constructor(parent) {
    super();
    parent.add(this.group);
    this.pending = 0; this.last = null;         // scooped but not yet a whole portion
    this.g = new THREE.Vector3(0, -9.81, 0);
    this.walls = [];                            // planes { n, d } in spoon space it must stay in front of
    this.shedding = 0;
    this.onDrop = null;                         // (portion, spoon-space velocity)
    this._up = new THREE.Vector3(0, 1, 0);
  }
  get ml() { return super.ml + this.pending; }
  get flavor() { return super.flavor ?? this.last; }

  // Takes in filling the bowl has just dug up. `dir` is the way the bowl is moving, in spoon space.
  // An overfull bowl pushes part of what it meets aside.
  scoop(flavor, ml, dir) {
    ml /= 1 + Math.max(0, this.ml - CARRY) / 60;
    if (this.last !== flavor) this._flush();
    this.last = flavor; this.pending += ml;
    while (this.pending >= PIECE) {
      const v = PIECE * (0.75 + Math.random() * 0.5);
      this.pending = Math.max(0, this.pending - v);
      const top = Math.min(0.05, Math.max(0, this.top) * 0.6), j = () => (Math.random() - 0.5) * 0.012;
      const p = makePart(FLAVOR_INDEX[flavor], v, dir.x * S.a * 0.55 + j(), top + 0.006, dir.z * S.b * 0.55 + j());
      this.parts.push(p);
    }
    this.shape = this._capacity();
    this.wake();
  }
  _flush() {
    if (this.pending > 0.3) this.parts.push(makePart(FLAVOR_INDEX[this.last], this.pending, 0, Math.max(0, this.top) + 0.004, 0));
    this.pending = 0;
  }
  // Hands everything over; the spoon is empty afterwards.
  take() {
    this._flush();
    const parts = this.parts;
    this.parts = [];
    this.empty();
    return parts;
  }
  empty() { this.parts = []; this.pending = 0; this.last = null; this.cancel(); this.asleep = true; this._show(null); }

  _capacity() {
    const over = Math.max(0, this.ml - BOWL) * 1e-6, ab = S.a * S.b, m = Math.sqrt(ab);
    const s = Math.min(OVER, Math.max(0.75, Math.cbrt(over / (Math.PI * 0.7 * ab * 0.8 * m))));
    return { s, H: Math.max(0.003, over / (Math.PI * 0.7 * ab * s * s)) };
  }
  _shed() {}

  _collide = (p) => {
    const rr = p.r * PACK, u = p.x / S.a, w = p.z / S.b, e = Math.hypot(u, w) || 1e-6;
    let hit = false;
    if (p.loose) {
      const k = 0.0002 / (e * S.a); p.x += p.x * k; p.z += p.z * k;
      if (e < 1) hit = this._floor(p, -S.depth * Math.sqrt(1 - e * e) + rr * 0.8, 0.02);
      return hit;
    }
    hit = this._floor(p, e < 1 ? -S.depth * Math.sqrt(1 - e * e) + rr * 0.8 : rr * 0.4, 0.6);
    for (const { n, d } of this.walls) {
      const gap = p.x * n.x + p.y * n.y + p.z * n.z - d - p.r * 1.25;
      if (gap < 0) { p.x -= n.x * gap; p.y -= n.y * gap; p.z -= n.z * gap; }
    }
    if (p.touched) {
      const c = this.shape, y = Math.max(0, p.y - rr * 0.3) / c.H, lim = Math.max(0.15, y < 1 ? Math.pow(1 - Math.pow(y, 2.2), 0.42) : 0) * c.s - rr * 0.75 / S.b;
      if (e > lim) { const k = 1 - 0.2 * (1 - Math.max(0, lim) / e); p.x *= k; p.z *= k; }
    }
    return hit;
  };
  _floor(p, y, grip) {
    if (p.y >= y) return false;
    p.y = y; p.x += (p.ox - p.x) * grip; p.z += (p.oz - p.z) * grip;
    return true;
  }
  _mould = (v) => {
    // Stays in the bowl: its underside never shows through the metal.
    const u = v.x / S.a, w = v.z / S.b, e2 = u * u + w * w;
    if (e2 < 1) v.y = Math.max(v.y, -S.depth * Math.sqrt(1 - e2) + 0.0004);
    else if (e2 < 1.7) v.y = Math.max(v.y, -0.012 * (e2 - 1));
    for (const { n, d } of this.walls) {
      const gap = v.x * n.x + v.y * n.y + v.z * n.z - d;
      if (gap < 0) { v.x -= n.x * gap; v.y -= n.y * gap; v.z -= n.z * gap; }
    }
  };
  _options(cell, lane) { return { ...super._options(cell, lane), floor: -S.depth, buried: this._pressed }; }
  // Loose pieces stay out of the last few millimetres before a wall.
  _pressed = (x, y, z) => this.walls.some(({ n, d }) => x * n.x + y * n.y + z * n.z - d < 0.0055);

  update(dt) {
    if (!this.parts.length) return;
    // Gravity as the tilted spoon feels it.
    const q = this.group.getWorldQuaternion(this._q ??= new THREE.Quaternion()).invert();
    this.g.set(0, -9.81, 0).applyQuaternion(q);
    if (this.g.angleTo(this._felt ??= this.g.clone()) > 0.06) { this._felt.copy(this.g); this.wake(); }
    const over = this.ml - CARRY;
    if (over > 0) {
      this.wake();
      this.shedding += (6 + 0.9 * over) * dt;
      while (this.shedding > PIECE) {
        this.shedding -= PIECE;
        let best = null, far = -Infinity;
        for (const p of this.parts) if (!p.loose) { const d = Math.hypot(p.x / S.a, p.z / S.b) + p.y / 0.06 + Math.random() * 0.25; if (d > far) { far = d; best = p; } }
        if (best) { best.loose = true; const l = Math.hypot(best.x, best.z) || 1; best.vx += best.x / l * 0.12; best.vz += best.z / l * 0.12; }
      }
    } else this.shedding = 0;
    if (this.asleep) return;
    const fast = relax(this.parts, dt, this.g, this._collide);
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i], e = Math.hypot(p.x / S.a, p.z / S.b);
      if ((p.loose && e > OVER + 0.12) || p.y < -0.03) { this.parts.splice(i, 1); this.onDrop?.(p); }
    }
    this.shape = this._capacity();
    this.still = fast < 0.015 ? this.still + dt : 0;
    this.awakeFor = over > 0 ? 0 : (this.awakeFor ?? 0) + dt;
    if ((this.still > 0.1 || this.awakeFor > 1.6) && !this.parts.some((p) => p.loose)) {
      this.asleep = true; this.awakeFor = 0;
      for (const p of this.parts) p.vx = p.vy = p.vz = 0;
      this.refine();
    }
    this.sketch();
  }
  // Between the walls of a tub the skin has to keep up with every move of the spoon.
  sketch() { if (this.walls.length) this.wait = 0; super.sketch(); }
  // Half-extents of what sticks out round the bowl, for keeping it off other things.
  extent() {
    let x = 0, z = 0;
    for (const p of this.parts) { x = Math.max(x, Math.abs(p.x) + p.r); z = Math.max(z, Math.abs(p.z) + p.r); }
    return { x: clamp(x, 0, 0.055), z: clamp(z, 0, 0.055) };
  }
}
