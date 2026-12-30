import * as THREE from 'three';
import { LAYOUT } from './layout.js';
import { SPOON } from './tools.js';
import { FLAVOR_INDEX } from './filling/look.js';
import { CARRY, RING } from './filling/load.js';

const { clamp, smoothstep } = THREE.MathUtils;
const P = LAYOUT.pans;
const FLOOR = -0.088;        // filling is never dug below this (pan-local), so the pan floor stays covered
const RIDGE_TOP = -0.005;
const HAND = 0.9;            // the hand sits this far round to the right of the camera (rad)
const TIGHT = 0.3;           // … less far over a tub that has the grill standing on its right
const PITCH_MAX = 1.25;
const WALL_GAP = 0.004;
const BINS = 18;             // 3 × 3 patches of the bowl, two layers deep, where dug filling is gathered
const CORNER = 0.02;         // radius of a pan's upright corners, on the generous side
const STICK = 0.74;          // share of the filling in the bowl's path that stays on the spoon
const HEAL = 0.0035;         // how fast a dug pan closes up again (m/s)
const CRUISE = 0.07;         // height above the pan rims at which the spoon travels between places
const BACK = 1.6;            // fastest an empty spoon is put back (m/s)

// Inner wall of a pan leans in toward the floor: its inset from the outer size at depth y.
const wallInset = (y) => THREE.MathUtils.lerp(0.0132, 0.0196, clamp((-0.007 - y) / 0.0825, 0, 1));
const wrap = (a) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));

// Height of a pan's filling surface at pan-local (x, z).
export function surfaceY(s, x, z) {
  const pos = s.fill.geometry.attributes.position, nx = s.nx, nz = s.nz;
  const fx = clamp((x / s.hx * 0.5 + 0.5) * nx, 0, nx - 1e-4), fz = clamp((z / s.hz * 0.5 + 0.5) * nz, 0, nz - 1e-4);
  const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
  const y = (a, b) => pos.getY(b * (nx + 1) + a);
  return (y(ix, iz) * (1 - tx) + y(ix + 1, iz) * tx) * (1 - tz) + (y(ix, iz + 1) * (1 - tx) + y(ix + 1, iz + 1) * tx) * tz;
}

// Raises the surface where a blob of `ml` falls back into the pan.
export function dropInto(s, x, z, ml) {
  const pos = s.fill.geometry.attributes.position, r = 0.014, cell = (2 * s.hx / s.nx) * (2 * s.hz / s.nz), near = [];
  let sum = 0;
  for (let v = 0; v < pos.count; v++) { const d = Math.hypot(pos.getX(v) - x, pos.getZ(v) - z) / r; if (d < 1) { const w = (1 - d * d) ** 2; near.push(v, w); sum += w; } }
  for (let i = 0; i < near.length; i += 2) pos.setY(near[i], Math.min(RIDGE_TOP, pos.getY(near[i]) + Math.min(0.006, ml * 1e-6 * near[i + 1] / (sum * cell))));
  pos.needsUpdate = true; s.fill.geometry.computeVertexNormals(); s.dug = true;
}

const STEEP = { custard: 0.75, chocolate: 0.6, bubbletea: 0.75, oreo: 1.1, lobster: 1.1 };   // rise over run a dug wall holds before it caves in; a paste holds more
function slump(s, max) {
  const a = s.fill.geometry.attributes.position.array, w = s.nx + 1, dx = 2 * s.hx / s.nx * max, dz = 2 * s.hz / s.nz * max;
  let moved = false;
  const settle = (p, q, lim) => { const d = a[p] - a[q]; if (d > lim) { const k = (d - lim) * 0.24; a[p] -= k; a[q] += k; moved = true; } else if (d < -lim) { const k = (-d - lim) * 0.24; a[p] += k; a[q] -= k; moved = true; } };
  for (let j = 0; j <= s.nz; j++) for (let i = 0; i <= s.nx; i++) { const v = (j * w + i) * 3 + 1; if (i < s.nx) settle(v, v + 3, dx); if (j < s.nz) settle(v, v + w * 3, dz); }
  return moved;
}

// Loose pieces go down with the filling they lie on, and come up with it again.
function settlePieces(s) {
  for (const c of s.chunks) {
    const a = c.instanceMatrix.array, { rest: r, base } = c.userData;
    for (let k = 0; k < c.count; k++) { const o = k * 16; a[o + 13] = r[o + 13] + Math.min(0, surfaceY(s, a[o + 12], a[o + 14]) - base[k]); }
    c.instanceMatrix.needsUpdate = true;
  }
}

// Lets a dug pan cave in where it was left too steep and, unless someone is still `digging`,
// level out to how it was filled, loose pieces and all.
export function healPan(s, dt, digging = false) {
  if (!s.dug) return;
  let caved = false;
  for (let k = 0, n = Math.max(1, Math.round(dt * 90)); k < n; k++) caved = slump(s, STEEP[s.flavor] ?? 1.5) || caved;
  if (digging) {
    if (caved || s.cut) { s.fill.geometry.attributes.position.needsUpdate = true; s.fill.geometry.computeVertexNormals(); }
    if (caved) settlePieces(s);
    s.cut = false;
    return;
  }
  const pos = s.fill.geometry.attributes.position, step = HEAL * dt;
  let left = 0;
  for (let v = 0; v < pos.count; v++) {
    const y = pos.getY(v), d = s.level[v] - y;
    if (d > 1e-5 || d < -1e-5) { pos.setY(v, y + clamp(d, -step, step)); left++; }
  }
  pos.needsUpdate = true; s.fill.geometry.computeVertexNormals();
  for (const c of s.chunks) {
    const a = c.instanceMatrix.array, r = c.userData.rest;
    for (let k = 0; k < c.count; k++) {
      const o = k * 16, x = r[o + 12], z = r[o + 14], want = Math.hypot(r[o], r[o + 1], r[o + 2]), have = Math.hypot(a[o], a[o + 1], a[o + 2]);
      if (have >= want * 0.999) continue;
      left++;
      // A piece comes back only once there is filling under it again.
      if (surfaceY(s, x, z) < r[o + 13] - 0.006) continue;
      const f = Math.min(1, have / want + dt * 1.5);
      for (let e = 0; e < 11; e++) a[o + e] = r[o + e] * f;
    }
  }
  settlePieces(s);
  if (!left) s.dug = false;
}

// Poses the filling spoon in the hand. The pose is driven by what the hand is doing
// (hovering, digging, dragging, lifting out, carrying) and then corrected so that no part
// of the spoon is inside the pan walls or anything else on the stall.
export class SpoonRig {
  constructor({ tool, camRig, clearance }) {
    this.tool = tool; this.cam = camRig; this.clearance = clearance;
    const probes = tool.obj.userData.probes;
    this.shank = probes.filter((p) => p.part === 'shank');
    this.bowl = probes.filter((p) => p.part === 'bowl');
    this.heapR = null;
    this.c = tool.rest.pos.clone();
    this.yaw = tool.rest.rot.y; this.pitch = tool.rest.rot.z; this.roll = tool.rest.rot.x;
    this.m = new THREE.Vector2();
    this.stroke = 0; this.aimPrev = null; this.carved = null;
    this.inPan = false; this.active = false;
    this._q = new THREE.Quaternion(); this._qi = new THREE.Quaternion(); this._e = new THREE.Euler(0, 0, 0, 'YZX');
    this._v = new THREE.Vector3(); this._o = new THREE.Vector3(); this._t = new THREE.Vector3();
    this._x = new THREE.Vector3(); this._n = new THREE.Vector3(); this._z = new THREE.Vector3();
    this._pts = [];
  }

  pickUp() {
    const h = this.tool.holder;
    this.c.copy(h.position);
    this._e.setFromQuaternion(h.quaternion, 'YZX');
    this.yaw = this._e.y; this.pitch = this._e.z; this.roll = this._e.x;
    this.m.set(0, 0); this.aimPrev = null; this.carved = null; this.stroke = 0;
    this.active = true;
  }

  // Half-extents of the heap riding on the bowl, so it is kept off everything the spoon passes.
  setHeap(rx, rz) { this.heapR = rx > 0 ? { x: rx, z: rz } : null; }

  _quat(yaw, pitch, roll) { return this._q.setFromEuler(this._e.set(roll, yaw, pitch, 'YZX')); }

  _place(list, x, y, z, q, out) {
    for (const s of list) {
      const v = this._v.copy(s.p).applyQuaternion(q);
      out.push({ x: x + v.x, y: y + v.y, z: z + v.z, r: s.r });
    }
    return out;
  }

  // Smallest forward pitch, at or above the one asked for, at which the shank clears the stall.
  _clearPitch(x, y, z, yaw, pitch, roll, pad) {
    const hm = this.clearance();
    if (!hm) return pitch;
    const bad = (p) => { this._pts.length = 0; return hm.sink(this._place(this.shank, x, y, z, this._quat(yaw, p, roll), this._pts), pad) > 0; };
    if (!bad(pitch)) return pitch;
    let lo = pitch, hi = pitch;
    while (hi < PITCH_MAX) { hi = Math.min(PITCH_MAX, hi + 0.07); if (!bad(hi)) break; lo = hi; }
    for (let i = 0; i < 5; i++) { const mid = (lo + hi) / 2; if (bad(mid)) lo = mid; else hi = mid; }
    return hi;
  }

  // o: { mode: 'scoop' | 'carry' | 'rest', pan, aim: {x, z} pan-local, scraping, lifting,
  //      load (the SpoonLoad in the bowl), carry: Vector3, roll (how far it is turned over while carried),
  //      up (how much higher than needed it goes), standing (what is in the way: { x, z, r, top }) }.
  // Returns true when the load has been moved along with the bowl.
  update(dt, o) {
    const S = SPOON, k = 1 - Math.exp(-dt * 16), ka = 1 - Math.exp(-dt * 11);
    const rest = this.tool.rest, rim = P.rimY, c = this.c, T = this._t;
    const scoop = o.mode === 'scoop' && !!o.aim;
    const yaw0 = this.cam.cur.az + (scoop && o.pan.userData.scoop.tight ? TIGHT : HAND) - Math.PI / 2;
    let yawT = yaw0, pitchT = 0, rollT = 0, s = null, lx = 0, lz = 0;
    const origin = this._o;

    if (scoop) {
      s = o.pan.userData.scoop;
      o.pan.getWorldPosition(origin);
      if (o.scraping) {
        if (this.aimPrev) {
          const dx = o.aim.x - this.aimPrev.x, dz = o.aim.z - this.aimPrev.z, d = Math.hypot(dx, dz);
          if (d > 1e-5) {
            this.stroke += d;
            // Turns with distance travelled, so a still pointer leaves the pose alone.
            const w = 1 - Math.exp(-d / 0.012);
            this.m.x += (dx / d - this.m.x) * w; this.m.y += (dz / d - this.m.y) * w;
          }
        }
        this.aimPrev = { x: o.aim.x, z: o.aim.z };
      } else { this.aimPrev = null; this.stroke = 0; this.m.multiplyScalar(1 - ka); this.carved = null; }

      if (o.scraping) {
        // The stroke, seen from the hand (away from it / across it) and from the spoon itself
        // (nose first / side first).
        const sy = Math.sin(yaw0), cy = Math.cos(yaw0), sw = Math.sin(this.yaw), cw = Math.cos(this.yaw);
        const away = -this.m.x * cy + this.m.y * sy, across = this.m.x * sy + this.m.y * cy;
        const nose = -this.m.x * cw + this.m.y * sw, side = this.m.x * sw + this.m.y * cw, mag = this.m.length();
        // The wrist turns so the handle trails a stroke away from the hand and lies across a
        // stroke that passes in front of it; either way the bowl meets the filling nose or
        // side first, never neck first.
        yawT = yaw0 + (0.1 + 0.17 * away + 0.68 * across) * mag;
        // Nose down to dig when pushing forward, flatter when the stroke is sideways.
        pitchT = 0.34 * (1 - mag) + mag * (0.12 + 0.3 * Math.max(0, nose));
        // The leading edge is rolled into the filling; dragged straight back, the spoon goes
        // up on one edge and scrapes.
        rollT = 0.6 * side + 0.35 * smoothstep(-nose, 0.6, 1);
      } else if (!o.lifting) pitchT = 0.08;

      const A = S.a + (this.heapR ? 0.003 : 0), B = S.b + (this.heapR ? 0.003 : 0);
      const cw = Math.cos(this.yaw), sw = Math.sin(this.yaw);
      const inset = wallInset(c.y - origin.y - S.a * Math.sin(Math.max(0, this.pitch)) - S.depth);
      lx = P.w / 2 - inset - Math.hypot(A * cw, B * sw) - WALL_GAP;
      lz = P.d / 2 - inset - Math.hypot(A * sw, B * cw) - WALL_GAP;
      const ax = clamp(o.aim.x, -lx, lx), az = clamp(o.aim.z, -lz, lz);
      let top = -Infinity, around = 0;
      for (let i = 0; i < 8; i++) {
        const t = i / 8 * Math.PI * 2, u = S.a * Math.cos(t), w = S.b * Math.sin(t);
        const dx = u * cw + w * sw, dz = -u * sw + w * cw;
        top = Math.max(top, surfaceY(s, ax + dx, az + dz));
        around += surfaceY(s, ax + dx * 1.4, az + dz * 1.4) / 8;
      }
      top = Math.max(top, surfaceY(s, ax, az));
      const tilt = Math.hypot(S.a * Math.sin(pitchT), S.b * Math.sin(rollT) * Math.cos(pitchT));
      let ay;
      if (o.scraping) {
        const depth = 0.007 + 0.019 * (1 - Math.exp(-this.stroke / 0.03));
        ay = Math.max(around - depth, FLOOR + 0.0005) + tilt;
      } else ay = top + S.depth + tilt + (o.lifting ? 0.03 : 0.008);
      T.set(origin.x + ax, origin.y + ay, origin.z + az);
      pitchT = this._clearPitch(c.x, c.y, c.z, this.yaw, pitchT, this.roll, 0.007);
    } else if (o.mode === 'rest') {
      T.copy(rest.pos); yawT = rest.rot.y; pitchT = rest.rot.z; rollT = rest.rot.x;
    } else { T.copy(o.carry); rollT = o.roll ?? 0; }

    // Out of a pan: straight up first. Into a pan or onto the rest: across first, then down.
    let kx = k, ty = T.y;
    const far = Math.hypot(T.x - c.x, T.z - c.z);
    if (this.inPan && !scoop) {
      kx = k * clamp((c.y - rim - 0.04) / 0.02, 0, 1);
      if (c.y > rim + 0.062) this.inPan = false;
    }
    if (scoop && !this.inPan) { if (far > 0.004) ty = Math.max(ty, rim + CRUISE); else this.inPan = true; }
    const landing = o.mode === 'rest' && far <= 0.012;
    if (o.mode === 'rest' && !landing) { ty = Math.max(ty, rim + CRUISE); pitchT = 0; }
    if (o.mode === 'rest') kx = Math.min(kx, BACK * dt / Math.max(far, 1e-6));
    if (!this.inPan && !landing) {
      const way = this._way(o.standing, T, far);
      ty = Math.max(ty, way.over);
      if (far > 1e-6) kx = Math.min(kx, way.free / far);
    }
    ty += o.up ?? 0;
    this.arrived = far < 0.006 && c.y > ty - 0.006;
    c.x += (T.x - c.x) * kx; c.z += (T.z - c.z) * kx; c.y += (ty - c.y) * k;
    this.yaw += wrap(yawT - this.yaw) * ka;
    this.pitch += (pitchT - this.pitch) * ka;
    this.roll += (rollT - this.roll) * ka;

    let pitch = this.pitch, y = c.y;
    const fed = scoop && this.inPan && o.scraping;
    const inside = scoop && this.inPan;
    if (inside) { c.x = clamp(c.x, origin.x - lx, origin.x + lx); c.z = clamp(c.z, origin.z - lz, origin.z + lz); }
    if (scoop) pitch = this._clearPitch(c.x, y, c.z, this.yaw, pitch, this.roll, 0.001);
    const q = this._quat(this.yaw, pitch, this.roll);
    if (inside) {
      // The bowl only goes below the surface while it is digging, and never to the pan floor.
      let rise = -Infinity, low = Infinity;
      for (const b of this.bowl) {
        const v = this._v.copy(b.p).applyQuaternion(q);
        low = Math.min(low, v.y);
        // Rim points sit on the lip of a fresh groove; only the underside is held clear.
        if (b.p.y < 0) rise = Math.max(rise, surfaceY(s, c.x - origin.x + v.x, c.z - origin.z + v.z) - v.y);
      }
      if (!o.scraping) y = Math.max(y, origin.y + rise + 0.0002);
      y = Math.max(y, origin.y + FLOOR + 0.0005 - low);
    }
    const hm = this.clearance();
    if (hm && !landing) {
      const pts = this._pts; pts.length = 0;
      this._place(this.shank, c.x, y, c.z, q, pts);
      if (!inside) {
        // In transit the bowl and its heap count as one flat disc at the bowl's lowest point,
        // so nothing thin can slip between sample points.
        const X = this._x.set(1, 0, 0).applyQuaternion(q), Z = this._z.set(0, 0, 1).applyQuaternion(q);
        pts.push({ x: c.x, y: y - S.depth - Math.hypot(S.a * X.y, S.b * Z.y), z: c.z, r: 0, reach: Math.max(S.a, this.heapR?.x ?? 0, this.heapR?.z ?? 0) });
      }
      const lift = hm.sink(pts, 0.001);
      if (lift > 0) y += lift;
    }
    if (o.load) { this._fence(o.load.walls, o.pan, y, q); o.load.around = null; }
    if (fed) this._carve(s, c.x - origin.x, y - origin.y, c.z - origin.z, q, o.load, dt);

    const h = this.tool.holder;
    h.position.set(c.x, y, c.z);
    h.quaternion.copy(q);
    if (landing && far < 0.0015 && Math.abs(c.y - T.y) < 0.0015 && Math.abs(this.pitch - pitchT) < 0.02) {
      this.active = false;
      h.position.copy(rest.pos); h.quaternion.setFromEuler(rest.rot);
    }
    return fed;
  }

  // What is in the way to T, `far` away: how high the spoon has to be to pass over all of it, and
  // how far it can go at the height it has now. The bowl with its heap counts as a flat disc.
  _way(standing, T, far) {
    const c = this.c, q = this.tool.holder.quaternion, v = this._v, ux = far > 1e-6 ? (T.x - c.x) / far : 0, uz = far > 1e-6 ? (T.z - c.z) / far : 0;
    let over = 0, free = Infinity;
    const pass = (x, z, low, reach) => {
      for (const s of standing) {
        const dx = s.x - c.x - x, dz = s.z - c.z - z, R = s.r + reach, along = dx * ux + dz * uz, t = clamp(along, 0, far);
        if (Math.hypot(dx - ux * t, dz - uz * t) >= R) continue;
        over = Math.max(over, s.top + low + 0.0175);
        if (c.y - low > s.top + 0.006) continue;
        free = Math.min(free, Math.max(0, along - Math.sqrt(Math.max(0, R * R - dx * dx - dz * dz + along * along))));
      }
    };
    pass(0, 0, SPOON.depth, Math.max(SPOON.a, this.heapR?.x ?? 0, this.heapR?.z ?? 0) + 0.003);
    for (const p of this.shank) { v.copy(p.p).applyQuaternion(q); pass(v.x, v.z, p.r - v.y, p.r + 0.003); }
    return { over, free };
  }

  // The pan's walls and floor as planes in the spoon's own frame, so a heap is squeezed in by them.
  _fence(walls, pan, y, q) {
    walls.length = 0;
    if (pan) this.lastPan = pan;
    if (!this.inPan || !this.lastPan) return;
    const o = this.lastPan.getWorldPosition(this._o), inv = this._qi.copy(q).invert(), c = this.c;
    // Each wall leans in as it goes down, and the corners are rounded.
    const lean = (wallInset(-0.0895) - wallInset(-0.007)) / 0.0825, gap = 0.0012, hx = P.w / 2 - wallInset(-0.007) - gap, hz = P.d / 2 - wallInset(-0.007) - gap, round = CORNER * (Math.SQRT2 - 1);
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4, nx = -Math.cos(a), nz = -Math.sin(a), far = Math.abs(nx) * hx + Math.abs(nz) * hz - (k % 2 ? round : 0);
      const n = this._v.set(nx, lean, nz).normalize(), l = Math.hypot(1, lean);
      // In world space: nx·x + lean·(y + 0.007) + nz·z >= -far, all measured from the pan's origin.
      const d = (-far - lean * 0.007 + nx * o.x + lean * o.y + nz * o.z) / l;
      walls.push({ d: d - n.x * c.x - n.y * y - n.z * c.z, n: n.clone().applyQuaternion(inv) });
    }
    walls.push({ d: o.y + FLOOR - y, n: new THREE.Vector3(0, 1, 0).applyQuaternion(inv) });
  }

  // Height of the tub's surface round the bowl, along the spoon's own up axis.
  _look(s, out, x, y, z, X, N, Z) {
    const S = SPOON;
    for (let k = 0; k < RING; k++) {
      const a = k / RING * 2 * Math.PI, u = 1.3 * S.a * Math.cos(a), w = 1.3 * S.b * Math.sin(a);
      const px = clamp(x + X.x * u + Z.x * w, -s.hx, s.hx), pz = clamp(z + X.z * u + Z.z * w, -s.hz, s.hz);
      out[k] = (surfaceY(s, px, pz) - (y + X.y * u + Z.y * w)) / N.y;
    }
    return out;
  }

  // Moves the bowl on from where it was last frame in short steps. Each step removes the filling
  // it sweeps through, so the groove is exactly where the bowl went, and hands most of it to the
  // load at the very places it was taken from; the rest is pushed up ahead of the bowl.
  _carve(s, cx, cy, cz, q, load, dt) {
    const S = SPOON, pos = s.fill.geometry.attributes.position, nx = s.nx, nz = s.nz, f = FLAVOR_INDEX[s.flavor];
    const X = this._x.set(1, 0, 0).applyQuaternion(q), N = this._n.set(0, 1, 0).applyQuaternion(q), Z = this._z.set(0, 0, 1).applyQuaternion(q);
    const cell = (2 * s.hx / nx) * (2 * s.hz / nz), reach = S.a * 1.7;
    const from = this.carved ?? { x: cx, y: cy, z: cz }, mx = cx - from.x, my = cy - from.y, mz = cz - from.z, run = Math.hypot(mx, mz);
    const steps = Math.max(1, Math.min(24, Math.ceil(Math.max(Math.hypot(run, my) / 0.003, dt / 0.012))));
    // The same move in the spoon's own frame, per step.
    const move = { x: (mx * X.x + my * X.y + mz * X.z) / steps, y: (mx * N.x + my * N.y + mz * N.z) / steps, z: (mx * Z.x + my * Z.y + mz * Z.z) / steps };
    const back = this._qi.copy(q).invert().multiply(from.q ?? q), twice = 2 * Math.sign(back.w) / steps;
    move.turn = { x: back.x * twice, y: back.y * twice, z: back.z * twice }; load.up.set(X.y, N.y, Z.y);
    const col = (x) => (x / s.hx * 0.5 + 0.5) * nx, row = (z) => (z / s.hz * 0.5 + 0.5) * nz;
    const ring = [], bins = this._bins ??= new Float64Array(BINS * 4), look = this._ring ??= new Float32Array(RING);
    for (let n = 1; n <= steps; n++) {
      const t = n / steps, x = from.x + mx * t, y = from.y + my * t, z = from.z + mz * t;
      const i0 = Math.max(0, Math.floor(col(x - reach))), i1 = Math.min(nx, Math.ceil(col(x + reach)));
      const j0 = Math.max(0, Math.floor(row(z - reach))), j1 = Math.min(nz, Math.ceil(row(z + reach)));
      // An overfull bowl pushes part of what it meets aside.
      const share = STICK / (1 + Math.max(0, load.ml - CARRY) / 15);
      load.around = this._look(s, look, x, y, z, X, N, Z);
      load.ease(dt / steps, move);
      let removed = 0, lift = 0;
      ring.length = 0; bins.fill(0);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const v = j * (nx + 1) + i, px = pos.getX(v) - x, pz = pos.getZ(v) - z;
        // Point of the bowl's rim plane straight above or below this vertex.
        const qy = -(px * N.x + pz * N.z) / N.y;
        const u = px * X.x + qy * X.y + pz * X.z, w = px * Z.x + qy * Z.y + pz * Z.z;
        const r2 = (u / S.a) ** 2 + (w / S.b) ** 2;
        if (r2 < 1) {
          const to = Math.max(FLOOR, y + qy - S.depth * Math.sqrt(1 - r2) * N.y - 0.0008), was = pos.getY(v);
          if (was <= to) continue;
          removed += (was - to) * cell; pos.setY(v, to);
          // A thick slice comes in as two layers.
          const two = was - to > 0.012, half = (was - to) / (two ? 2 : 1), at = Math.min(2, Math.floor((u / S.a + 1) * 1.5)) * 3 + Math.min(2, Math.floor((w / S.b + 1) * 1.5));
          for (let l = 0; l < (two ? 2 : 1); l++) {
            const b = (at * 2 + (two && l === 0 ? 1 : 0)) * 4, m = half * cell, py = to + half * (l + 0.5) - y;
            bins[b] += m; bins[b + 1] += m * px; bins[b + 2] += m * py; bins[b + 3] += m * pz;
          }
        } else if (r2 < 2.6) {
          // Weighted toward where the bowl is heading: that is where the wave stands.
          const g = run > 1e-6 ? Math.max(0, (px * mx + pz * mz) / (Math.hypot(px, pz) * run)) : 0.5;
          ring.push(v, 0.15 + g); lift += 0.15 + g;
        }
      }
      for (let b = 0; b < BINS; b++) {
        const m = bins[b * 4];
        if (m < 1e-12) continue;
        const px = bins[b * 4 + 1] / m, py = bins[b * 4 + 2] / m, pz = bins[b * 4 + 3] / m;
        load.feed(b, f, m * share * 1e6, px * X.x + py * X.y + pz * X.z, px * N.x + py * N.y + pz * N.z, px * Z.x + py * Z.y + pz * Z.z);
      }
      if (lift) {
        const up = removed * (1 - share) / (lift * cell);
        for (let k = 0; k < ring.length; k += 2) { const was = pos.getY(ring[k]); if (was < RIDGE_TOP) pos.setY(ring[k], Math.min(RIDGE_TOP, was + Math.min(0.002, up * ring[k + 1]))); }
      }
      for (const c of s.chunks) this._takeChunks(c, x, y, z, X, N, Z);
    }
    // The neck parts the filling where it runs below the surface behind the bowl.
    const cs = Math.cos(S.shankAngle), sn = Math.sin(S.shankAngle);
    for (let d = 0; d < 0.07; d += 0.003) {
      const a = S.shankAt + d * cs, b = d * sn;
      const x = cx + X.x * a + N.x * b, y = cy + X.y * a + N.y * b - 0.003, z = cz + X.z * a + N.z * b;
      if (y > RIDGE_TOP + 0.003) break;
      const i0 = Math.max(0, Math.floor(col(x - 0.006))), i1 = Math.min(nx, Math.ceil(col(x + 0.006)));
      const j0 = Math.max(0, Math.floor(row(z - 0.006))), j1 = Math.min(nz, Math.ceil(row(z + 0.006)));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const v = j * (nx + 1) + i;
        if (Math.hypot(pos.getX(v) - x, pos.getZ(v) - z) < 0.006 && pos.getY(v) > y) pos.setY(v, Math.max(FLOOR, y));
      }
    }
    this.carved = { x: cx, y: cy, z: cz, q: q.clone() };
    s.dug = s.cut = true;             // the pan redoes its normals once it has caved in, see healPan
  }

  // Loose pieces lying where the bowl passes go with the spoon.
  _takeChunks(chunks, x, y, z, X, N, Z) {
    const S = SPOON, a = chunks.instanceMatrix.array;
    let changed = false;
    for (let k = 0; k < chunks.count; k++) {
      const o = k * 16;
      if (a[o] === 0 && a[o + 1] === 0 && a[o + 2] === 0) continue;
      const px = a[o + 12] - x, pz = a[o + 14] - z;
      const qy = -(px * N.x + pz * N.z) / N.y;
      const u = px * X.x + qy * X.y + pz * X.z, w = px * Z.x + qy * Z.y + pz * Z.z;
      if ((u / S.a) ** 2 + (w / S.b) ** 2 > 1.1 || a[o + 13] < y + qy - S.depth - 0.004) continue;
      for (let e = 0; e < 11; e++) a[o + e] = 0;
      changed = true;
    }
    if (changed) chunks.instanceMatrix.needsUpdate = true;
  }
}
