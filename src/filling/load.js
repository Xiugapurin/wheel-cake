import * as THREE from 'three';
import { SPOON } from '../tools.js';
import { BODY, FLAVOR_INDEX } from './look.js';
import { FLAVORS } from '../config.js';
import { Pile, makePart, radius, splitPortions } from './pile.js';

const { clamp, smoothstep, lerp } = THREE.MathUtils;
const S = SPOON, PACK = 0.8, PIECE = 2.6;       // ml in a full-grown portion
export const CARRY = 130;                       // ml the bowl holds without shedding
const BOWL = 2 / 3 * Math.PI * S.a * S.b * S.depth * 1e6;
const OVER = 1.24;                              // how far past the rim a heap may lean
const CLEAR = 0.028;                            // how far filling drops before it is out of the bowl and off the neck (m)
const STEP = 0.008;                             // seconds a pile is eased along at a time
const SINK = 0.3, SPREAD = 0.45, RISE = 0.1;    // fastest it settles, spreads and swells by itself (m/s)
const CLIMB = 0.16;                             // fastest it goes up when the bowl pushes it as well (m/s)
const YIELD = 0.00012;                          // a paste pushed less than this in one step stays put (m)
const GATHER = 8;                               // how fast a crumb runs into its neighbour (ml/s)
const BIT = 0.03;                               // less than this is no portion of its own: too small to touch what is round it (ml)
const SLIVER = 0.1;                             // a crumb left with less than this goes over whole (ml)
export const RING = 12;                         // directions in which the tub's surface is looked up round the bowl
const SLUMP = FLAVORS.map((f) => BODY[f.id].slump);

const touching = [];                            // scratch: pairs of portions within reach of each other

// What rides on the filling spoon. Each bit the bowl digs up starts where it lay in the tub, stays
// there while the bowl slides in beneath it, and is then pushed back by what follows. Nothing here
// has momentum; portions are eased from one resting place to the next, so none can be thrown. The
// spoon can always take more; past CARRY it sheds portions over the rim, faster the more
// overloaded it is.
export class SpoonLoad extends Pile {
  constructor(parent) {
    super();
    parent.add(this.group);
    this.growing = new Map();                   // where on the bowl filling is coming in → the portion it is adding to
    this.bits = new Map();                      // … and what came in there but is too little for a portion yet
    this.walls = [];                            // planes { n, d } in spoon space it must stay in front of
    this.up = new THREE.Vector3(0, 1, 0);       // the way up while it digs, spoon space
    this.around = null;                         // height of the tub's surface round the bowl, spoon space, RING values
    this.shedding = 0;
    this.drop = null;                           // while it is falling out: its speed and how far it has come
    this.onDrop = null;                         // called with a portion that has gone over the rim
    this.shape = this._capacity();
  }

  // ---------- coming in ----------
  // Adds `ml` just dug up around (x, y, z), spoon space, to the portion growing at `key`.
  feed(key, f, ml, x, y, z) {
    let p = this.growing.get(key);
    if (!p || p.f !== f || p.v >= p.full || p.loose || Math.hypot(p.x - x, p.y - y, p.z - z) > 0.011) {
      const near = this._next({ f, v: ml, x, y, z });
      if (near && ml < BIT) return this._join(near, { x, y, z }, ml);
      const bits = this.bits.get(key), all = ml + (bits?.f === f ? bits.ml : 0);
      if (all < BIT) { this.bits.set(key, { f, ml: all }); return; }
      this.bits.delete(key); ml = all;
      p = makePart(f, 0, x, y, z);
      p.full = PIECE * (1 + (Math.random() - 0.5) * lerp(0.9, 0.4, SLUMP[f]));
      this.growing.set(key, p); this.parts.push(p);
    }
    p.fresh = true;
    this._join(p, { x, y, z }, ml);
  }
  // `ml` lying at `at` become part of `p`. It shifts toward them, but where that leads up it only
  // gets there as fast as anything else rises, see ease().
  _join(p, at, ml) {
    const w = ml / (p.v + ml), dx = (at.x - p.x) * w, dy = (at.y - p.y) * w, dz = (at.z - p.z) * w;
    const rise = Math.max(0, dy, dy + (dx * this.up.x + dz * this.up.z) / this.up.y);
    p.x += dx; p.y += dy - rise; p.z += dz; p.lift += rise;
    p.v += ml; p.r = radius(p.v); p.full = Math.max(p.full, p.v);
  }
  // Crumbs the stroke has left behind run into what lies next to them, the smaller into the
  // larger; a long stroke would leave hundreds.
  _gather(dt) {
    const growing = new Set(this.growing.values());
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i];
      if (p.v > 0.5 * PIECE || p.loose || p.fresh || growing.has(p)) continue;
      const to = this._next(p);
      if (!to) continue;
      const ml = p.v - GATHER * dt < SLIVER ? p.v : GATHER * dt;
      this._join(to, p, ml);
      p.v -= ml; p.r = radius(p.v);
      if (p.v < 1e-6) this.parts.splice(i, 1);
    }
    for (const p of this.parts) p.fresh = false;
  }
  // The nearest portion, no smaller, that `p` can run into.
  _next(p) {
    let to = null, best = 0.012;
    for (const q of this.parts) {
      if (q === p || q.f !== p.f || q.loose || q.v < p.v || q.v > 1.3 * PIECE) continue;
      const d = Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z);
      if (d < best) { best = d; to = q; }
    }
    return to;
  }
  // Fills the spoon without a tub, as it would be once all had settled.
  stock(flavor, ml) {
    const f = FLAVOR_INDEX[flavor];
    for (const p of splitPortions(f, ml)) { const a = Math.random() * 6.28, e = Math.sqrt(Math.random()) * 0.9; this.parts.push(Object.assign(p, { full: p.v, x: Math.cos(a) * e * S.a, z: Math.sin(a) * e * S.b, y: Math.random() * 0.02 })); }
    this.shape = this._capacity();
    for (let k = 0; k < 40; k++) this.ease(STEP);
    this.wake();
  }
  // Hands everything over; the spoon is empty afterwards.
  take() { const parts = this.parts; this.parts = []; this.empty(); return parts; }
  empty() { this.parts = []; this.drop = null; this.group.position.set(0, 0, 0); this.growing.clear(); this.bits.clear(); this.cancel(); this.asleep = true; this.shape = this._capacity(); this._show(null); }

  // With the spoon turned over, lets the filling drop out as one lump, in the shape the bowl has
  // given it. Returns its speed once it is clear of the metal, before that 0.
  letGo(dt) {
    const d = this.drop ??= { v: 0, down: 0, dir: new THREE.Vector3(), q: new THREE.Quaternion() };
    d.v += 9.81 * dt; d.down += d.v * dt;
    this.group.position.copy(d.dir.set(0, -1, 0).applyQuaternion(this.group.parent.getWorldQuaternion(d.q).invert())).multiplyScalar(d.down);
    return d.down > CLEAR ? d.v : 0;
  }

  // ---------- shape ----------
  // What a given amount stands like on the bowl: up to level `L` it lies in the hollow, above
  // that it is a dome `H` high that reaches `s` times as far as the rim.
  _capacity() {
    const ml = this.ml, over = Math.max(0, ml - BOWL) * 1e-6, ab = S.a * S.b;
    if (over <= 0) return { L: S.depth * (Math.pow(ml / BOWL, 0.55) - 1), H: 0.004, s: 0.96 };
    const s = Math.min(OVER, Math.max(0.96, Math.cbrt(over / (Math.PI * 0.7 * ab * 0.8 * Math.sqrt(ab)))));
    return { L: 0, H: Math.max(0.004, over / (Math.PI * 0.7 * ab * s * s)), s };
  }
  _shed() {}
  // Highest a portion's middle may be at `e` (1 = the rim).
  _cap(p, e) {
    const c = this.shape, clod = 0.004 * (1 - SLUMP[p.f]) * ((p.seed * 0.618) % 1);
    return c.L + c.H * Math.pow(Math.max(0, 1 - Math.pow(e / c.s, 2.4)), 0.45) - p.r * 0.8 + clod;
  }
  // The tub's surface beside the bowl in the direction of (u, w), or null away from a tub.
  _tub(u, w) {
    if (!this.around) return null;
    const t = (Math.atan2(w, u) / (2 * Math.PI) + 1) * RING, i = Math.floor(t);
    return lerp(this.around[i % RING], this.around[(i + 1) % RING], t - i);
  }

  // Keeps a portion in the bowl, under the heap's outline and off the walls.
  _keep(p) {
    const rr = p.r * PACK, e = Math.hypot(p.x / S.a, p.z / S.b) || 1e-6;
    if (!p.loose) {
      // Beside the tub's uncut filling a portion is still part of it, up to its surface.
      const lvl = this._tub(p.x / S.a, p.z / S.b), by = lvl === null ? 0 : smoothstep(e, 0.35, 0.9);
      const lim = lerp(this.shape.s - rr * 0.7 / S.b, Math.max(this.shape.s, 1.05), by * (lvl > 0 ? 1 : 0));
      if (e > lim) { const k = lim / e; p.x *= k; p.z *= k; }
      let cap = this._cap(p, Math.min(e, lim));
      if (by > 0) cap = Math.max(cap, lerp(cap, lvl + 0.002 - p.r * 0.75, by));
      if (p.y > cap) p.y = cap;
    }
    const f = Math.hypot(p.x / S.a, p.z / S.b), low = f < 1 ? -S.depth * Math.sqrt(1 - f * f) + rr * 0.8 : p.loose ? -1 : rr * 0.3;
    if (p.y < low) p.y = low;
    for (const { n, d } of this.walls) {
      const gap = p.x * n.x + p.y * n.y + p.z * n.z - d - p.r * 1.25;
      if (gap < 0) { p.x -= n.x * gap; p.y -= n.y * gap; p.z -= n.z * gap; }
    }
  }

  // Eases the heap along by `h` seconds while the spoon moves by `move` and what stands still turns
  // by the small rotation `move.turn` round the bowl's middle (spoon space).
  // Returns the farthest any portion went by itself.
  ease(h, move = null) {
    const parts = this.parts, n = parts.length, far = move ? Math.hypot(move.x, move.y, move.z) : 0;
    this.shape = this._capacity();
    const turn = move?.turn, U = this.up;
    for (const p of parts) {
      let hold = 0;
      if (far > 1e-7 && !p.loose) {
        // In front of the moving rim filling is still held by the tub: the bowl slides under it.
        const u = p.x / S.a, w = p.z / S.b, e = Math.hypot(u, w) || 1e-6, lvl = this._tub(u, w);
        const ahead = Math.max(0, (p.x * move.x + p.z * move.z) / ((Math.hypot(p.x, p.z) || 1e-6) * far)), down = Math.max(0, -move.y / far);
        if (lvl !== null && lvl > p.y - p.r) hold = smoothstep(e, 0.3, 0.85) * Math.max(ahead, down);
      }
      p.ox = p.x; p.oy = p.y; p.oz = p.z;
      if (move) {
        // Its height now had it not stirred, on the spoon and in the tub.
        const x = turn.y * p.z - turn.z * p.y - move.x, y = turn.z * p.x - turn.x * p.z - move.y, z = turn.x * p.y - turn.y * p.x - move.z;
        p.sy = p.y; p.su = (p.x + x) * U.x + (p.y + y) * U.y + (p.z + z) * U.z;
        p.ox += x * hold; p.oy += y * hold; p.oz += z * hold;
      }
      p.x = p.ox; p.y = p.oy + p.lift - (p.loose ? 0 : SINK * 0.5 * h); p.z = p.oz; p.lift = 0;
      if (p.loose) this._glideOff(p, h);
    }
    // Only what is within reach of each other can come to press on each other in one step.
    let pairs = 0;
    for (let i = 0; i < n; i++) {
      const a = parts[i];
      if (a.loose) continue;
      for (let j = i + 1; j < n; j++) {
        const b = parts[j], m = (a.r + b.r) * PACK * 1.25, dx = a.x - b.x;
        if (dx > m || dx < -m || b.loose) continue;
        const dz = a.z - b.z, dy = a.y - b.y;
        if (dx * dx + dy * dy + dz * dz < m * m) { touching[pairs++] = a; touching[pairs++] = b; }
      }
    }
    for (let it = 0; it < 3; it++) {
      for (let k = 0; k < pairs; k += 2) {
        const a = touching[k], b = touching[k + 1], m = (a.r + b.r) * PACK, dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z, d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= m * m) continue;
        const d = Math.sqrt(d2) || 1e-6, c = (m - d) * 0.3 / d;
        a.x += dx * c; a.y += dy * c; a.z += dz * c; b.x -= dx * c; b.y -= dy * c; b.z -= dz * c;
      }
      for (const p of parts) this._keep(p);
    }
    const side = SPREAD * h + far, up = RISE * h + far * 0.12, down = SINK * h + far;
    let most = 0;
    for (const p of parts) {
      if (p.loose) continue;
      let dx = p.x - p.ox, dy = p.y - p.oy, dz = p.z - p.oz;
      const l = Math.hypot(dx, dz);
      if (Math.hypot(l, dy) < YIELD) { p.x = p.ox; p.y = p.oy; p.z = p.oz; continue; }
      if (l > side) { dx *= side / l; dz *= side / l; }
      dy = clamp(dy, -down, up);
      p.x = p.ox + dx; p.y = p.oy + dy; p.z = p.oz + dz;
      if (move) {
        // Riding on the bowl or staying with the tub is not climbing; doing more than either is.
        const high = Math.min(p.y - p.sy, (p.x * U.x + p.y * U.y + p.z * U.z - p.su) / U.y) - Math.min(up, CLIMB * h);
        if (high > 0) p.y -= high;
      }
      most = Math.max(most, Math.hypot(dx, dy, dz));
    }
    return most;
  }
  // A shed portion slips outward along the heap and down over the rim, never up.
  _glideOff(p, h) {
    const l = Math.hypot(p.x, p.z), a = l > 0.002 ? Math.atan2(p.z, p.x) : p.seed;
    p.slid = Math.min(0.22, p.slid + 0.5 * h);
    p.x += Math.cos(a) * p.slid * h; p.z += Math.sin(a) * p.slid * h;
    const e = Math.hypot(p.x / S.a, p.z / S.b), rest = e < 1 ? Math.max(this._cap(p, e), -S.depth * Math.sqrt(1 - e * e) + p.r * PACK * 0.8) : p.r * 0.5 - (e - 1) * 0.045;
    p.y = Math.min(p.y, Math.max(rest, p.y - 0.35 * h));
  }

  _mould = (v) => {
    // Stays in the bowl: its underside never shows through the metal, and where it goes over the
    // rim it does so in a lip that covers the metal's edge.
    const e = Math.hypot(v.x / S.a, v.z / S.b);
    if (e < 0.9) v.y = Math.max(v.y, -S.depth * Math.sqrt(1 - e * e) + 0.0004);
    else if (e < 1.35) v.y = Math.max(v.y, e < 1 ? lerp(-0.0052, 0.0008, smoothstep(e, 0.9, 0.98)) : 0.0008 - Math.max(0, e - 1.04) * 0.045);
    for (const { n, d } of this.walls) {
      const gap = v.x * n.x + v.y * n.y + v.z * n.z - d;
      if (gap < 0) { v.x -= n.x * gap; v.y -= n.y * gap; v.z -= n.z * gap; }
    }
  };
  _options(cell, lane) { return { ...super._options(cell, lane), floor: -S.depth, base: null, walls: this.walls }; }
  // Loose pieces stay out of the last few millimetres before a wall.
  _buried = (x, y, z) => y < 0.001 - S.depth || this.walls.some(({ n, d }) => x * n.x + y * n.y + z * n.z - d < 0.0055);

  // `fed`: the rig has already eased it along with the bowl this frame.
  update(dt, fed = false) {
    if (!this.parts.length || this.drop) return;
    const over = this.ml - CARRY;
    if (over > 0) {
      this.wake();
      this.shedding += (6 + 0.9 * over) * dt;
      while (this.shedding > 0) {
        // Whatever sits farthest out goes first.
        let best = null, far = -Infinity;
        for (const p of this.parts) if (!p.loose) { const d = Math.hypot(p.x / S.a, p.z / S.b) + Math.random() * 0.2; if (d > far) { far = d; best = p; } }
        if (!best) break;
        this.shedding -= best.v; best.loose = true; best.slid = 0.03;
      }
    } else this.shedding = 0;
    if (fed) { this._gather(dt); this.wake(); }
    if (this.asleep) return;
    let most = 0;
    if (!fed) for (let left = dt; left > 1e-4; left -= STEP) most = Math.max(most, this.ease(Math.min(STEP, left)));
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i];
      if (p.loose && Math.hypot(p.x / S.a, p.z / S.b) > OVER + 0.1) { this.parts.splice(i, 1); this.onDrop?.(p); }
    }
    this.still = !fed && most < 0.0002 ? this.still + dt : 0;
    this.awakeFor = over > 0 || fed ? 0 : (this.awakeFor ?? 0) + dt;
    if ((this.still > 0.1 || this.awakeFor > 1.6) && !this.parts.some((p) => p.loose)) {
      this.asleep = true; this.awakeFor = 0;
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
