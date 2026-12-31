import * as THREE from 'three';
import { LAYOUT } from '../layout.js';

const { lerp, smoothstep } = THREE.MathUtils;
const G = LAYOUT.guard, L = LAYOUT.lamp, C = LAYOUT.canopy;
const AIR = 0.014;                   // kept free round whatever the cake passes (m)
const RAIL = G.yTop + 0.012;         // the metal along the top edge of the glass
const NEAR = -0.392, FAR = G.far;    // the glass with its rail, from the stall's side to the other
const POST = 0.026, SHADE = 0.112;   // half widths of a post and of the heat lamp
const HUMP = 0.16;                   // what is thrown at somebody rises no higher than this over its chord
export const HIGH = 0.5;             // and what goes to the ground right behind the glass no higher than this

const hump = (t) => 4 * t * (1 - t);
const PILLARS = [[C.postX[0], C.postZ[0], POST], [C.postX[1], C.postZ[0], POST], [L.pos[0], L.pos[2], SHADE]];
// How much of the glass a cake crossing its plane at `x` has in its way: all of it between the
// posts, nothing beyond them, where the way to the street is open.
const glazed = (x, r) => { const out = Math.max(C.postX[0] - x, x - C.postX[1]) - POST - r - AIR; return 1 - smoothstep(out, 0, 0.2); };

// The lowest a cake of radius `r` thrown from `from` can come down at (`x`, `z`) behind the glass.
export function lowest(from, x, z, r, most = HUMP) {
  const over = RAIL + r + AIR, edge = (from.z - FAR) / (from.z - z);
  if (glazed(lerp(from.x, x, edge), r) < 1) return -Infinity;
  let y = -Infinity;
  for (const at of [NEAR + r + AIR, FAR - r - AIR]) {
    const t = Math.min(1, (from.z - at) / (from.z - z));
    y = Math.max(y, (over - from.y * (1 - t) - most * hump(t)) / t);
  }
  return y;
}

// A lob from `from` to wherever `to` has got to: over the glass and round the posts and the lamp.
// The bends are worked out again for every step, since the target may walk.
export class Lob {
  constructor(from, r) { this.from = from.clone(); this.r = r; this.sides = new Map(); }
  // How far the way bent by `side` keeps from the pillar at (x, z), counted from the side `s` of it.
  _gap(to, side, [x, z], s) {
    const { from } = this, cross = (from.z - z) / (from.z - to.z), by = (lerp(from.x, to.x, cross) + side * hump(cross) - x) * s;
    if (by <= 0) return by;
    let near = by;
    for (let i = -12; i <= 12; i++) { const t = cross + i * 0.025; if (t > 0 && t < 1) near = Math.min(near, Math.hypot(lerp(from.x, to.x, t) + side * hump(t) - x, lerp(from.z, to.z, t) - z)); }
    return near;
  }
  at(k, to, out) {
    const { from, r } = this;
    let up = 0.05, side = 0;
    for (const p of PILLARS) {
      const [x, z, w] = p, t = (from.z - z) / (from.z - to.z), room = w + r + AIR;
      if (t <= 0.02 || t >= 0.98) continue;
      // The right post and the lamp are passed on the inside, the left post on whichever side is nearer.
      if (!this.sides.has(x)) this.sides.set(x, x < 0 && lerp(from.x, to.x, t) > x ? 1 : -1);
      const s = this.sides.get(x);
      if (this._gap(to, side, p, s) >= room) continue;
      let a = 0, b = 2; for (let i = 0; i < 18; i++) { const m = (a + b) / 2; if (this._gap(to, side + s * m, p, s) < room) a = m; else b = m; }
      side += s * b;
    }
    for (const z of [NEAR + r + AIR, FAR - r - AIR]) {
      const t = (from.z - z) / (from.z - to.z);
      if (t < 0.97) up = Math.max(up, glazed(lerp(from.x, to.x, t) + side * hump(t), r) * (RAIL + r + AIR - lerp(from.y, to.y, t)) / hump(t));
    }
    out.lerpVectors(from, to, k); out.y += up * hump(k); out.x += side * hump(k);
    return out;
  }
}
