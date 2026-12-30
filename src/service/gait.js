import * as THREE from 'three';
import { eachVertex } from './hull.js';

const { clamp, smoothstep } = THREE.MathUtils;
const SLIDE = 0.35;                  // share of a step that the top of the leg goes along inside the body
const LIFT = 0.024;                  // how high a foot is carried
const STRETCH = 0.012;               // how far a leg follows the ground before the foot leaves it
const Y = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3(), _at = new THREE.Vector3(), _low = new THREE.Vector3(), _flat = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler();

// Feet that stand still on the ground while the body goes over them, whichever way it moves or
// turns: one foot at a time is lifted and set down where the body is going to be.
export class Gait {
  constructor(group, joints) {
    this.group = group;
    this.legs = joints.map(({ o, base }, i) => {
      const rest = o.position.clone(), sole = [], points = [];
      eachVertex(o, o, (p) => { if (p.y < -rest.y + 0.07) points.push(p.clone()); });
      // Only what touches the ground first at some slant can ever carry the foot.
      for (let a = 0; a < 12; a++) for (const s of [0, 0.35, 0.8]) {
        _v.set(Math.sin(a / 12 * Math.PI * 2) * s, -1, Math.cos(a / 12 * Math.PI * 2) * s);
        let best = points[0]; for (const p of points) if (p.dot(_v) > best.dot(_v)) best = p;
        if (best && !sole.includes(best)) sole.push(best);
      }
      return { o, base, rest, sole, side: i ? 1 : -1, foot: new THREE.Vector3(), yaw: 0, from: new THREE.Vector3(), fromYaw: 0, to: new THREE.Vector3(), toYaw: 0, t: 1, lift: 0, q: new THREE.Quaternion() };
    });
    const tall = Math.max(0.09, ...this.legs.map((l) => l.rest.y));
    this.step = 0.09 + tall * 0.6;   // metres the body moves on while one foot stands
    this.sway = 0;
    this.was = new THREE.Vector3(); this.wasYaw = 0;
  }
  _home(leg, yaw, out) { const { x, z } = leg.rest, c = Math.cos(yaw), s = Math.sin(yaw); return out.set(this.x + x * c + z * s, 0, this.z - x * s + z * c); }
  // Both feet under the body, for somebody who has just been put there.
  stand(x, z, yaw) {
    this.x = x; this.z = z; this.was.set(x, 0, z); this.wasYaw = yaw; this.sway = this.vx = this.vz = this.spin = 0;
    for (const l of this.legs) { this._home(l, yaw, l.foot); l.yaw = yaw; l.t = 1; l.lift = 0; }
  }
  // Where the body has got to; `air` while it jumps and the feet come along.
  walk(x, z, yaw, dt, air) {
    this.x = x; this.z = z;
    const even = 1 - Math.exp(-dt * 30), vx = this.vx += ((x - this.was.x) / dt - this.vx) * even, vz = this.vz += ((z - this.was.z) / dt - this.vz) * even, spin = this.spin += ((yaw - this.wasYaw) / dt - this.spin) * even, pace = Math.hypot(vx, vz) + Math.abs(spin) * 0.09;
    this.was.set(x, 0, z); this.wasYaw = yaw;
    const home = _v;
    // One foot comes down in front of the other, ready to walk on.
    if (air) { for (const l of this.legs) { this._home(l, yaw, l.foot); l.foot.x += vx * l.side * 0.05; l.foot.z += vz * l.side * 0.05; l.yaw = yaw; l.t = 1; l.lift = 0; } this.sway *= Math.exp(-dt * 12); return; }
    let up = this.legs.find((l) => l.t < 1);
    if (!up) {
      // The foot that is furthest from where it would be put down now.
      let far = 0.006;
      for (const l of this.legs) { this._home(l, yaw, home); home.x += vx * 0.1; home.z += vz * 0.1; const d = home.distanceTo(l.foot) + Math.abs(yaw - l.yaw) * 0.06; if (d > far) { far = d; up = l; } }
      if (up) { up.t = 0; up.from.copy(up.foot); up.to.copy(up.foot); up.toYaw = up.yaw; up.fromYaw = up.yaw; }
    }
    for (const l of this.legs) {
      if (l.t >= 1) { l.lift = 0; continue; }
      const T = clamp(this.step / Math.max(pace, 1e-3), 0.15, 0.24), k = smoothstep(l.t += dt / T, 0, 1), ahead = (1.5 - l.t) * T;
      // Where it is going follows the body less and less, so that it comes down without a slip.
      const late = 1 - k * k;
      this._home(l, yaw + spin * ahead, home); home.x += vx * ahead; home.z += vz * ahead;
      l.to.lerp(home, late); l.toYaw += (yaw + spin * ahead - l.toYaw) * late;
      l.t = Math.min(1, l.t);
      l.foot.lerpVectors(l.from, l.to, k); l.yaw = l.fromYaw + (l.toYaw - l.fromYaw) * k;
      l.lift = Math.sin(l.t * Math.PI) * LIFT * smoothstep(l.from.distanceTo(l.to) + Math.abs(yaw - l.fromYaw) * 0.06, 0, 0.05);
    }
    // The body leans over the foot that stands.
    const lean = up ? up.side * Math.sin(up.t * Math.PI) * smoothstep(pace, 0.05, 0.5) : 0;
    this.sway += (lean - this.sway) * (1 - Math.exp(-dt * 22));
  }
  // Turns the legs to where the feet are; the group has been placed. `lift` picks a foot up on its own.
  pose(floor, yaw, lift = null) {
    this.group.updateWorldMatrix(true, false);
    this.legs.forEach((l, i) => {
      const { o, rest, q } = l, p = this.group.worldToLocal(_v.set(l.foot.x, floor, l.foot.z)), high = rest.y;
      const dx = p.x - rest.x, dz = p.z - rest.z, k = (1 - SLIDE) / high;
      q.setFromEuler(_e.set(-Math.asin(clamp(dz * k, -0.75, 0.75)), 0, Math.asin(clamp(dx * k, -0.75, 0.75)))).multiply(_q.setFromAxisAngle(Y, l.yaw - yaw));
      let low = null; for (const c of l.sole) { _at.copy(c).applyQuaternion(q); if (!low || _at.y < low.y) { low = _low.copy(_at); _flat.copy(c); } }
      const up = p.y - (rest.y + low.y) + l.lift + (lift?.[i] ?? 0);
      // The foot rolls over heel and toe: what stays where it is, is the point that touches the ground.
      _flat.applyAxisAngle(Y, l.yaw - yaw);
      o.position.set(p.x + _flat.x - low.x, rest.y + Math.max(-STRETCH, up), p.z + _flat.z - low.z);
      o.quaternion.copy(q);
    });
  }
}
