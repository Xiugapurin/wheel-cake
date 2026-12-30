import * as THREE from 'three';
import { FLAVORS, GRILL } from '../config.js';
import { BODY, CHAR, FLAVOR_INDEX, MIXES, noise3 } from './look.js';
import { extractSurface, Bins } from './surface.js';
import { enqueue, drop, finishJob, runThrough } from '../core/jobs.js';

// Filling is a set of portions, each a few millilitres of one flavour. While a pile is awake
// its portions fall, push each other apart and settle; once still, they are only data.

const { clamp, lerp } = THREE.MathUtils;
export const CAKE_R = GRILL.holeR - 0.0006;
const PORTION = 2.5;                 // ml
const PACK = 0.8;                    // portions press into each other down to this share of their radius
const SINK = 0.0045, SKIN = 0.4;     // filling presses this far into a crust (m), but no more than this share of its thickness
const CRUST = 0.001;                 // … and leaves at least this much of it whole
export const HEAP_MAX = 330;         // ml an open cake can carry; the rest slides off
export const CLOSED_MAX = 300;       // ml that stays between two shells

const SLUMP = FLAVORS.map((f) => BODY[f.id].slump);
let seeds = 1;
export const radius = (ml) => Math.cbrt(ml * 3 / (4 * Math.PI)) / 100;

export function makePart(f, v, x = 0, y = 0, z = 0) {
  return { f, v, r: radius(v), seed: seeds++, char: 0, x, y, z, ox: x, oy: y, oz: z, vx: 0, vy: 0, vz: 0, touched: false, loose: false, high: false, hang: null, gliding: null, slid: 0, lift: 0, pieces: null };
}
// Splits an amount into portions, uneven enough that the seams between them do not show.
export function splitPortions(f, ml) {
  const n = ml < 27 ? Math.max(5, Math.ceil(ml / 1.1) - Math.max(0, Math.round((ml - 12) * 0.9))) : Math.round(ml / PORTION);
  const w = Array.from({ length: n }, () => 0.7 + Math.random() * 0.6), s = w.reduce((a, b) => a + b, 0);
  return w.map((k) => makePart(f, ml * k / s));
}

// ---------- motion ----------
const pairs = [];
const EASE = 0.35;                   // fastest a portion is pushed out of another (m/s)
// Advances portions by dt under gravity `g` (a vector). `collide(p)` keeps one out of its
// surroundings and returns true on contact. Returns the fastest speed left (m/s).
export function relax(parts, dt, g, collide) {
  const n = parts.length, SUB = 3, h = dt / SUB;
  pairs.length = 0;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const a = parts[i], b = parts[j], m = (a.r + b.r) * PACK * 1.5, dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z;
    if (dx * dx + dy * dy + dz * dz < m * m && !(a.gliding || b.gliding)) pairs.push(a, b);
  }
  let fast = 0;
  for (let s = 0; s < SUB; s++) {
    for (const p of parts) {
      p.vx += g.x * h; p.vy += g.y * h; p.vz += g.z * h;
      p.ux = p.vx; p.uy = p.vy; p.uz = p.vz;
      p.ox = p.x; p.oy = p.y; p.oz = p.z;
      p.x += p.vx * h; p.y += p.vy * h; p.z += p.vz * h;
      p.hit = false;
    }
    for (let it = 0; it < 4; it++) {
      for (let k = 0; k < pairs.length; k += 2) {
        const a = pairs[k], b = pairs[k + 1], m = (a.r + b.r) * PACK, dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z, d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > m * m * 1.4) continue;
        const d = Math.sqrt(d2) || 1e-6, ux = dx / d, uy = d2 ? dy / d : 1, uz = dz / d, gap = m - d;
        const slip = a.loose || b.loose, stiff = gap > 0 ? 0.42 : slip ? 0 : 0.03, c = gap * stiff;
        a.x += ux * c; a.y += uy * c; a.z += uz * c; b.x -= ux * c; b.y -= uy * c; b.z -= uz * c;
        if (gap <= 0) continue;
        a.hit = b.hit = true;
        if (a.touched !== b.touched) a.touched = b.touched = true;
        if (slip) continue;
        // A paste does not shear until pushed hard: undo most of the sliding between two that touch.
        let tx = (a.x - a.ox) - (b.x - b.ox), ty = (a.y - a.oy) - (b.y - b.oy), tz = (a.z - a.oz) - (b.z - b.oz);
        const tn = tx * ux + ty * uy + tz * uz; tx -= tn * ux; ty -= tn * uy; tz -= tn * uz;
        const grip = a.high || b.high ? 0.02 : 0.3 * (1 - 0.6 * Math.max(SLUMP[a.f], SLUMP[b.f]));
        a.x -= tx * grip; a.y -= ty * grip; a.z -= tz * grip; b.x += tx * grip; b.y += ty * grip; b.z += tz * grip;
      }
      for (const p of parts) if (collide(p)) p.hit = p.touched = true;
    }
    fast = 0;
    for (const p of parts) {
      // Portions that start out overlapping are eased apart, not thrown: being pushed out of
      // another one moves a portion a little way but never adds to the speed it had.
      const side = Math.max(Math.hypot(p.ux, p.uz), EASE) * h, dx = p.x - p.ox, dz = p.z - p.oz, l = Math.hypot(dx, dz);
      if (l > side) { p.x = p.ox + dx * side / l; p.z = p.oz + dz * side / l; }
      p.y = clamp(p.y, p.oy + (Math.min(p.uy, 0) - EASE * 0.4) * h, p.oy + Math.max(p.uy, EASE * 0.4) * h);
      const damp = (p.hit ? (p.loose ? 0.97 : 0.84) : 0.999) / h;
      p.vx = (p.x - p.ox) * damp; p.vy = clamp((p.y - p.oy) * damp, Math.min(0, p.uy), Math.max(0, p.uy)); p.vz = (p.z - p.oz) * damp;
      const v = Math.hypot(p.vx, p.vy, p.vz);
      if (v > 2.5) { const k = 2.5 / v; p.vx *= k; p.vy *= k; p.vz *= k; }
      if (v > fast) fast = v;
    }
  }
  return fast;
}
// Rests a point on a floor at height y, taking up most of its sideways motion.
function rest(p, y, grip) {
  if (p.y >= y) return false;
  p.y = y;
  p.x += (p.ox - p.x) * grip; p.z += (p.oz - p.z) * grip;
  return true;
}

// ---------- skins ----------
// A moving pile gets a coarse skin at once; the fine one it comes to rest with is worked out a
// few milliseconds per frame.
export const skinStats = { live: 0 };        // longest a coarse one has taken (ms)
let spent = 0;                       // ms of coarse skins drawn this frame
export const newFrame = () => { spent = 0; };
export const skinCell = (ml) => clamp(Math.cbrt(ml) * 0.00035, 0.00095, 0.0021);

let material = null;
export const setFillingMaterial = (m) => { material = m; };
export const getFillingMaterial = () => material;

const SHELL_TOP = 0.002;             // a shell's upper face in the frame of the filling on it
const G = new THREE.Vector3(0, -9.81, 0);
const lobes = (a, s) => 0.075 * Math.sin(2 * a + s) + 0.055 * Math.sin(3 * a + s * 2.3) + 0.04 * Math.sin(5 * a + s * 4.1);

// How far apart `ml` of filling holds two shells that take up `hidden` metres of it between
// them, and how wide it spreads.
function closedShape(ml, hidden) {
  const K = 0.8;                     // a rounded edge fills this much of the full disc
  const wide = CAKE_R * (0.93 + 0.55 * (1 - Math.exp(-Math.max(0, ml - 20) / 140)));
  const area = Math.PI * wide * wide * K, gap = Math.max(0, ml * 1e-6 / area - hidden);
  if (gap > 0) return { gap, thick: gap + hidden, reach: wide };
  const thick = Math.min(hidden, 0.0055 + ml * 0.00016);
  return { gap: 0, thick, reach: Math.min(wide, Math.sqrt(ml * 1e-6 / (Math.PI * thick * K))) };
}

// A heap of filling: on a shell, on wet batter or in an empty cup while it is on the grill,
// between two shells once closed. Its origin sits on what carries it, y up.
export class Pile {
  constructor() {
    this.group = new THREE.Group(); this.group.name = 'filling';
    this.parts = []; this.q = 1;
    this.mesh = null; this.owner = null; this.top = 0; this.reach = 0;
    this.asleep = true; this.still = 0; this.closed = null; this.job = null;
    this.falling = [];               // portions just dropped that have not come down yet
    this.plop = null;                // portions just dropped, until the first of them is heard landing
    this.cost = 0; this.wait = 0;    // of the last coarse skin (ms), and frames until the next
    this.seed = Math.random() * 6.28;
    this.plate = null;               // height of the grill plate in this frame, or null once lifted off
    this.bare = false;               // sitting straight in a metal cup
    this.deep = 0;                   // how far the plate was above this frame when last on it
    this.sole = 0;                   // underside of what carries it: where a table would be
    this.onSlide = null;             // called with a portion the heap has shed
    this.done = 0;                   // how long filling alone in a cup has cooked
  }
  get ml() { let s = 0; for (const p of this.parts) s += p.v; return s; }
  get flavors() { const o = {}; for (const p of this.parts) { const id = FLAVORS[p.f].id; o[id] = (o[id] ?? 0) + p.v; } return o; }
  get flavor() { let best = null, m = 0; for (const [k, v] of Object.entries(this.flavors)) if (v > m) { m = v; best = k; } return best; }
  // Volume-weighted mean of the flavours' own colours.
  get color() { return blend(this.flavors, (f, c) => c.set(f.color)); }

  add(parts) {
    this.parts.push(...parts);
    this._shed();
    this.wake();
  }
  // Moves portions in from another frame, thrown so that as a whole they come down on the
  // middle in `aim` seconds (0: just dropped where they are), already falling at `fall` m/s.
  receive(parts, from, aim = 0, fall = 0) {
    this.group.updateWorldMatrix(true, false);
    const m = new THREE.Matrix4().copy(this.group.matrixWorld).invert().multiply(from), v = new THREE.Vector3();
    for (const p of parts) {
      v.set(p.x, p.y, p.z).applyMatrix4(m);
      Object.assign(p, { x: v.x, y: v.y, z: v.z, touched: false, loose: false, gliding: null, slid: 0 });
      p.vx = p.vz = 0; p.vy = -fall;
    }
    if (aim) {
      let x = 0, z = 0, ml = 0;
      for (const p of parts) { x += p.x * p.v; z += p.z * p.v; ml += p.v; }
      for (const p of parts) { p.vx = -x / ml / aim; p.vz = -z / ml / aim; }
    }
    this.add(parts);
  }
  wake() { this.asleep = false; this.still = 0; this.cancel(); }
  cancel() { drop(this.job); this.job = null; }

  // The dome the heap settles into: radius R, height H, standing `deep` above its foot when it
  // first has to fill up the cup it is in.
  _capacity() {
    const ml = this.ml, lean = this.parts.reduce((a, p) => a + SLUMP[p.f] * p.v, 0) / Math.max(1e-6, ml), tall = 0.85 - 0.25 * lean;
    const dome = (v) => Math.cbrt(v * 1e-6 / (Math.PI * 0.7 * tall)), high = (v, r) => Math.max(0.002, v * 1e-6 / (Math.PI * 0.7 * r * r));
    const free = dome(ml);
    if (free < CAKE_R * 0.95) return { inCup: 0, deep: 0, R: free, H: high(ml, free) };
    const deep = Math.max(0, this.plate ?? this.deep), inCup = Math.PI * CAKE_R * CAKE_R * deep * 1e6, over = Math.max(0, Math.min(ml, HEAP_MAX + inCup) - inCup);
    const R = Math.min(CAKE_R * 1.36, Math.max(dome(over), CAKE_R * 0.98));
    return { inCup, deep, R, H: high(over, R) };
  }
  // Whatever is over the limit comes loose, starting from the top and the outside.
  _shed() {
    this.shape = this._capacity();
    let extra = this.ml - HEAP_MAX - this.shape.inCup;
    for (const p of this.parts) if (p.loose) extra -= p.v;
    if (extra <= 0) return;
    const pool = this.parts.filter((p) => !p.loose).map((p) => [p.y + Math.hypot(p.x, p.z) * 0.7 + Math.random() * 0.02, p]).sort((a, b) => b[0] - a[0]);
    for (const [, p] of pool) { if (extra <= 0) break; p.loose = true; extra -= p.v; }
  }

  // Portions the heap has shed, once they have come down on it, slip down its flank and out over
  // the plate, gathering speed.
  _glide(dt) {
    const s = this.shape;
    for (const p of this.parts) {
      if (!p.loose || !p.touched) { p.gliding = null; continue; }
      const g = p.gliding ??= { x: p.x, y: p.y, z: p.z }, rho = Math.hypot(g.x, g.z), a = rho > 0.002 ? Math.atan2(g.z, g.x) : p.seed;
      p.slid = Math.min(0.3, p.slid + 0.45 * dt);
      const far = rho + p.slid * dt, t = Math.min(1, far / s.R), foot = far > CAKE_R ? this.plate ?? -0.03 : s.deep;
      g.x = Math.cos(a) * far; g.z = Math.sin(a) * far;
      const y = Math.max(foot + p.r * PACK, s.deep + s.H * Math.pow(1 - Math.pow(t, 2.4), 0.45));
      g.y += clamp((y - g.y) * Math.min(1, dt * 12), -0.7 * dt, EASE * 0.4 * dt);
    }
  }

  _collide = (p) => {
    const s = this.shape, rho = Math.hypot(p.x, p.z) || 1e-6, rr = p.r * PACK, out = rho > CAKE_R;
    let hit = false, grip = 0.55 * (1 - 0.6 * SLUMP[p.f]);
    if (p.gliding) { Object.assign(p, p.gliding); return true; }
    // The dome a heap of this size stands in. A portion outside it is drawn back in, and the
    // floor lets it come; nothing is stacked above it: up there a portion rolls off down the side.
    let pull = 0;
    if (p.touched) {
      const y = Math.max(0, p.y - s.deep - rr * 0.3) / s.H, a = Math.atan2(p.z, p.x);
      const lim = Math.pow(1 - Math.pow(Math.min(y, 0.9), 2.2), 0.42) * s.R * (1 + 0.6 * lobes(a, this.seed)) - rr * 0.75;
      p.high = y > 0.82;
      if (rho > lim && !p.high) { pull = 1 - Math.max(0, lim) / rho; grip *= 0.2; if (rho - lim > 0.003) this.straying = true; }
    }
    if (!out) hit = rest(p, rr * 0.75, grip);
    else if (this.plate !== null) hit = rest(p, Math.max(0, this.plate) + rr * 0.75, grip);
    else hit = rest(p, Math.max(p.hang ?? -1, this.sole + rr), grip);
    // The cup's wall, or once lifted out the shape it has given the filling.
    const deep = this.plate ?? this.deep;
    if (p.y < deep && (this.plate === null || !out)) {
      const wall = wallAt(p.y + GRILL.holeDepth - deep) * (this.plate === null ? 1 + 0.05 * SLUMP[p.f] : 1) - rr * 0.9;
      if (rho > wall) { const k = Math.max(0, wall) / rho; p.x *= k; p.z *= k; hit = true; }
    }
    if (pull) { const k = 1 - 0.2 * pull; p.x *= k; p.z *= k; }
    return hit;
  };
  _mould = (v) => {
    const rho = Math.hypot(v.x, v.z), c = this.closed;
    if (c) {
      // Between the crusts it may press into each a little; beside them it may lap up the wall.
      const lid = SHELL_TOP + c.up + this._dip(v.x, v.z) * c.k, off = Math.hypot(v.x - c.dx * c.k, v.z - c.dz * c.k);
      const inLid = off < CAKE_R ? Math.max(0, Math.min(c.sinkL + 0.0015, c.lidH * (1 - crustAt(off)) - CRUST)) : c.lidH * 0.7;
      v.y = Math.min(v.y, Math.max(SHELL_TOP, lid + inLid));
      if (rho < CAKE_R) v.y = Math.max(v.y, SHELL_TOP - Math.max(0, Math.min(c.sinkB + 0.0015, c.baseH * (1 - crustAt(rho)) - CRUST)));
      else this._stand(v, rho);
      return;
    }
    if (this.bare) {
      const y = Math.max(v.y, 0.0002), w = wallAt(y) - 0.0004;
      // Pressed against the cup it takes the cup's shape, down to the rounded corner of its floor.
      if (rho > w + 0.004) v.y = Math.max(y, GRILL.holeDepth + 0.0002);
      else if (y < GRILL.holeDepth && rho > w - 0.004) { if (rho > w) { v.x *= w / rho; v.z *= w / rho; } const e = clamp((Math.min(rho, w) - w + 0.004) / 0.004, 0, 1); v.y = Math.max(y, 0.004 * (1 - Math.sqrt(1 - e * e))); } else v.y = y;
      if (y >= GRILL.holeDepth && rho > w) v.y = Math.max(v.y, GRILL.holeDepth + 0.0002);
    } else if (rho < CAKE_R) v.y = Math.max(v.y, SHELL_TOP - Math.max(0, Math.min(0.005, (SHELL_TOP - this.sole) * (1 - crustAt(rho)) - CRUST)));
    else if (this.plate !== null) v.y = Math.max(v.y, this.plate + 0.0002);
    else this._stand(v, rho);
  };
  // Keeps a point beside the shell clear of its foot: out from the shell's upper edge what hangs
  // over may come down only as far out as a drip is wide, and it stops at the table, where it
  // spreads a little.
  _stand(v, rho) {
    const out = clamp((rho - CAKE_R) / 0.005, 0, 1), h = (v.y - this.sole) / 0.0025;
    if (h < 1 && out === 1) { const k = 1 + 0.002 * (1 - Math.max(0, h)) ** 2 / rho; v.x *= k; v.z *= k; }
    v.y = Math.max(v.y, lerp(SHELL_TOP, this.sole + 0.0002, out * out * (3 - 2 * out)));
  }
  // How much higher a lid that did not close square is over (x, z) than over the middle.
  _dip(x, z) {
    const c = this.closed, k = Math.min(1, CAKE_R / (Math.hypot(x, z) || 1));
    return Math.sin(c.lean) * (Math.sin(c.turn) * x - Math.cos(c.turn) * z) * k;
  }

  update(dt) {
    if (this.asleep || this.closed || !this.parts.length) return;
    this._step(dt);
    this.sketch();
    if (this.asleep) this.refine();
  }
  _step(dt) {
    this.straying = false;
    this._glide(dt);
    const fast = relax(this.parts, dt, G, this._collide);
    // Shed portions leave once they are clear of the heap or below its foot, and so does any
    // that has rolled away on its own.
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i], rho = Math.hypot(p.x, p.z), strayed = this.plate !== null && p.touched && rho > Math.max(this.shape.R * 1.25, CAKE_R) + p.r * 0.7;
      if (!strayed && !(p.loose && (rho > Math.max(this.shape.R, CAKE_R) + p.r * 0.6 || p.y < -0.02))) continue;
      this.parts.splice(i, 1); this.onSlide?.(p, this);
    }
    this.still = fast < 0.012 && !this.straying ? this.still + dt : 0;
    this.awakeFor = (this.awakeFor ?? 0) + dt;
    if ((this.still > 0.12 || this.awakeFor > 2.2) && !this.parts.some((p) => p.loose)) {
      this.asleep = true; this.awakeFor = 0;
      for (const p of this.parts) p.vx = p.vy = p.vz = 0;
    }
  }

  // Runs the motion to its end without drawing it.
  settle() {
    for (let i = 0; i < 150 && !this.asleep; i++) this._step(1 / 60);
    this.asleep = true; this.awakeFor = 0;
  }

  _options(cell, lane) { return { cell, q: this.q, floor: this.closed ? -Infinity : 0, mould: this._mould, buried: this._buried, base: this._base, lane }; }
  _base = (x, z) => (!this.closed && Math.hypot(x, z) < CAKE_R ? -0.001 : -Infinity);
  // Loose pieces nobody would see, or that would stick through a crust or the table; `size` is
  // how far one reaches from its middle.
  _buried = (x, y, z, size) => {
    const c = this.closed, rho = Math.hypot(x, z);
    if (c) {
      if (rho < CAKE_R - 0.004 && c.k > 0.7) return true;
      if (rho < CAKE_R + 0.5 * size && (y - 0.7 * size < SHELL_TOP || y + 0.7 * size > SHELL_TOP + c.up + this._dip(x, z) * c.k)) return true;
    } else if (this.plate !== null ? y < (rho < CAKE_R ? 0.001 : this.plate + 0.002) : rho < CAKE_R && y < 0.001) return true;
    return (c || this.plate === null) && y - size < this.sole;
  };
  // A rough skin right now, or in a frame or two: a big heap is redrawn less often the longer it
  // takes, and with several on the move at once the later ones wait their turn.
  sketch() {
    if (!this.parts.length) { this.asleep = true; return this._show(null); }
    // Filling that has just been dropped is drawn on every frame, a big heap more roughly: the
    // fall is over in a moment.
    const rough = this.falling.length ? clamp(Math.cbrt(this.ml / 130), 1, 1.35) : 1;
    if (this.falling.length) this.falling = this.falling.filter((p) => !p.touched && this.parts.includes(p));
    else if (this.mesh && (this.wait-- > 0 || (spent > 0 && spent + this.cost > 9))) return;
    const t = performance.now();
    this._show(runThrough(extractSurface(this.parts, this._options(skinCell(this.ml) * 1.55 * rough, 'live'))));
    this.cost = performance.now() - t; this.wait = Math.min(3, Math.floor(this.cost / 4.5)); spent += this.cost;
    skinStats.live = Math.max(skinStats.live, this.cost);
  }
  // The good one, over the next few frames (or at once).
  refine(now = false) {
    this.cancel();
    if (!this.parts.length) return this._show(null);
    this.job = enqueue(extractSurface(this.parts, this._options(skinCell(this.ml), 'fine')), (r) => { this.job = null; this._show(r); });
    if (now) finishJob(this.job);
  }
  _show(r) {
    if (!r || !this.parts.length) { if (this.mesh) { this.mesh.geometry.dispose(); this.mesh.removeFromParent(); this.mesh = null; } this.top = this.reach = 0; return; }
    if (!this.mesh) { this.mesh = new THREE.Mesh(r.geometry, material); this.mesh.castShadow = this.mesh.receiveShadow = true; this.group.add(this.mesh); }
    else { this.mesh.geometry.dispose(); this.mesh.geometry = r.geometry; }
    this.owner = r.owner; this.top = r.top; this.reach = r.reach;
  }
  // Writes the portions' browning into the skin that is already there.
  tint() {
    const a = this.mesh?.geometry.attributes['aMix' + (MIXES - 1)];
    if (!a) return;
    for (let v = 0; v < this.owner.length; v++) a.array[v * 4 + CHAR] = (this.parts[this.owner[v]]?.char ?? 0) * 255;
    a.needsUpdate = true;
  }

  // Off the grill: nothing holds up what overhangs any more. A paste stays about where it is, a
  // cream lets down a drip here and there, no further than what the piece will be put down on.
  liftOff() {
    if (this.closed || this.plate === null) return;
    this.deep = Math.max(0, this.plate); this.plate = null;
    let hangs = false;
    for (const p of this.parts) {
      const rho = Math.hypot(p.x, p.z), over = rho + p.r * 0.4 - CAKE_R, a = Math.atan2(p.z, p.x);
      p.hang = null;
      if (over <= 0) continue;
      hangs = true;
      const drip = Math.max(0.15, 0.45 + 0.9 * noise3(Math.cos(a) * 2.1 + 7, Math.sin(a) * 2.1 + this.seed, 2.5));
      p.hang = Math.max(this.sole + p.r * PACK, p.y - Math.min(0.014, over * (0.1 + 1.1 * SLUMP[p.f]) * drip));
    }
    if (hangs) this.wake();
  }

  // ---------- closing ----------
  // Works out where every portion ends up when a lid presses the heap flat. Order is kept:
  // what was left stays left, what was on top stays on top. `from` is how high the lid's inner
  // face is above the base's now, `baseH` and `lidH` the thickness of the two shells. Returns
  // { gap, lean, turn, dx, dz }: how far apart the shells end up, how far the lid tips and about
  // which way, and how far it slips aside. Portions there is no room for are squeezed out over
  // the side one after another as the lid comes down.
  beginPress(from, baseH, lidH) {
    this.wake();
    const surplus = [];
    let extra = this.ml - CLOSED_MAX;
    if (extra > 0) {
      const pool = [...this.parts].sort((a, b) => Math.hypot(b.x, b.z) - Math.hypot(a.x, a.z));
      for (const p of pool) { if (extra <= 0) break; surplus.push(p); extra -= p.v; }
      this.parts = this.parts.filter((p) => !surplus.includes(p));
    }
    const sinkB = Math.min(SINK, baseH * SKIN), sinkL = Math.min(SINK, lidH * SKIN);
    const ml = this.ml, s = closedShape(ml, sinkB + sinkL), N = this.parts.length;
    // An overfull cake never closes square.
    const lean = Math.min(0.15, Math.max(0, s.gap - 0.006) * 4.5) * (0.6 + 0.4 * Math.random()), turn = Math.random() * Math.PI * 2, dx = Math.sin(turn) * lean * 0.02, dz = -Math.cos(turn) * lean * 0.02;
    const r = N ? this.parts.reduce((a, p) => a + p.r, 0) / N : 1, ry = Math.min(r, s.thick * 0.42), q = Math.pow(ry / r, 1.5), rx = Math.cbrt(1 / q);
    const by = (fn) => this.parts.map((p, i) => [fn(p), i]).sort((a, b) => a[0] - b[0]).map((e) => e[1]);
    const to = this.parts.map(() => ({ x: 0, y: 0, z: 0 }));
    const edge = (a, p) => s.reach * (1 + (s.gap > 0.001 ? 1.25 * lobes(a, this.seed) : 0.4 * lobes(a, this.seed))) - p.r * rx * 0.62;
    let sum = 0;
    for (const i of by((p) => Math.hypot(p.x, p.z))) {
      const p = this.parts[i], a = Math.atan2(p.z, p.x) + (Math.random() - 0.5) * 0.3, rho = Math.max(0, edge(a, p)) * Math.sqrt((sum + p.v / 2) / ml);
      sum += p.v; to[i].x = Math.cos(a) * rho; to[i].z = Math.sin(a) * rho;
    }
    by((p) => p.y).forEach((i, k) => { to[i].y = ((k + 0.5) / N - 0.5) * 2 * Math.max(0, s.thick / 2 - ry * 0.75); });
    const lim = this.parts.map((p) => Math.max(0, s.thick / 2 - p.r * rx * q * 0.75) / q);
    for (const t of to) t.y /= q;
    for (let it = 0; it < 24; it++) {
      for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) {
        const a = to[i], b = to[j], m = (this.parts[i].r + this.parts[j].r) * rx * PACK * 0.98, dx = a.x - b.x, dz = a.z - b.z;
        if (Math.abs(dx) > m || Math.abs(dz) > m) continue;
        const dy = a.y - b.y, d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= m * m || d2 < 1e-12) continue;
        const d = Math.sqrt(d2), c = (m - d) / d * 0.35;
        a.x += dx * c; a.y += dy * c; a.z += dz * c; b.x -= dx * c; b.y -= dy * c; b.z -= dz * c;
      }
      for (let i = 0; i < N; i++) {
        const t = to[i], rho = Math.hypot(t.x, t.z), e = Math.max(0, edge(Math.atan2(t.z, t.x), this.parts[i]));
        if (rho > e) { t.x *= e / rho; t.z *= e / rho; }
        t.y = clamp(t.y, -lim[i], lim[i]);
      }
    }
    this.closed = { k: 0, up: from, from0: from, gap: s.gap, reach: s.reach, lean, turn, dx, dz, sinkB, sinkL, baseH, lidH, mid: SHELL_TOP - sinkB + s.thick / 2, q0: this.q, q1: q, from: this.parts.map((p) => ({ x: p.x, y: p.y, z: p.z })), to };
    to.forEach((t, i) => {
      // Past the edge of the shells nothing holds it up: it bellies out and hangs, down to the table at most.
      const p = this.parts[i], over = Math.max(0, Math.hypot(t.x, t.z) + p.r * rx * 0.4 - CAKE_R), a = Math.atan2(t.z, t.x), y = t.y * q;
      const sag = Math.min(s.thick * 0.32, over * (0.5 + 0.9 * SLUMP[p.f]) * (0.75 + 0.6 * noise3(Math.cos(a) * 1.7 + 5, Math.sin(a) * 1.7 + this.seed, 0.5)));
      t.y = this.closed.mid + y + this._dip(t.x, t.z) * (y / s.thick + 0.5) - Math.max(0, sag);
      if (over > 0) t.y = Math.max(t.y, this.sole + p.r * rx * q * 0.95);
    });
    this.closed.out = surplus.map((p, i) => {
      const rho = Math.hypot(p.x, p.z), a = Math.atan2(p.z, p.x), far = Math.max(rho, s.reach + p.r * 0.5) + 0.005;
      return { p, at: 0.12 + 0.8 * i / surplus.length, from: { x: p.x, y: p.y, z: p.z }, to: { x: Math.cos(a) * far, y: Math.max(this.sole, this.plate ?? this.sole) + p.r * PACK, z: Math.sin(a) * far } };
    });
    this.parts.push(...surplus);
    return { gap: s.gap, lean, turn, dx, dz };
  }
  // Moves the press on to k (0 … 1) and returns how high the lid's inner face now is above the base's (m).
  press(k) {
    const c = this.closed;
    c.k = k; c.up = lerp(c.from0, c.gap, k);
    const move = (p, a, b, t) => { p.x = lerp(a.x, b.x, t); p.y = lerp(a.y, b.y, t); p.z = lerp(a.z, b.z, t); };
    c.to.forEach((b, i) => move(this.parts[i], c.from[i], b, k));
    c.out = c.out.filter((o) => {
      move(o.p, o.from, o.to, Math.min(1, k / o.at));
      if (k < o.at) return true;
      this.parts.splice(this.parts.indexOf(o.p), 1); this.onSlide?.(o.p, this);
      return false;
    });
    this.q = lerp(c.q0, c.q1, k);
    if (k >= 1) { this.asleep = true; this.awakeFor = 0; this.refine(); }
    if (this.parts.length) this.sketch();
    return c.up;
  }

  // For the cut face: which flavours are where.
  bins() { return new Bins(this.parts, Math.cbrt(1 / this.q), this.q); }
  dispose() { this.cancel(); this.mesh?.geometry.dispose(); this.group.removeFromParent(); this.mesh = null; this.parts = []; this.asleep = true; }
}

// Inner radius of a cup at height y above its floor.
export function wallAt(y) {
  const t = clamp((y - 0.0048) / (GRILL.holeDepth + 0.002 - 0.0048), 0, 1);
  return GRILL.holeFloorR - 0.0006 + (GRILL.holeR - GRILL.holeFloorR) * t;
}

// Outer surface of a crust at radius `rho`, as a share of its thickness: 0 on the flat face,
// rising round the mould's corner and up the wall to 1 at the rim.
function crustAt(rho) {
  const F = 0.0048, full = GRILL.holeDepth + 0.002, foot = GRILL.holeFloorR - 0.0006, x = rho - (foot - F);
  if (x <= 0) return 0;
  return (x < F ? F - Math.sqrt(F * F - x * x) : F + (full - F) * Math.min(1, (rho - foot) / (CAKE_R - foot))) / full;
}

// Weighted mean over a { flavourId: ml } record. `get(flavour, target)` fills the target with one flavour's value.
export function blend(flavors, get, out = new THREE.Color()) {
  const c = new THREE.Color(); let sum = 0;
  out.setRGB(0, 0, 0);
  for (const [id, ml] of Object.entries(flavors)) { get(FLAVORS[FLAVOR_INDEX[id]], c); out.r += c.r * ml; out.g += c.g * ml; out.b += c.b * ml; sum += ml; }
  return sum > 0 ? out.multiplyScalar(1 / sum) : out;
}
