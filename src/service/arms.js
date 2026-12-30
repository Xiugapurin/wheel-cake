import * as THREE from 'three';
import { LAYOUT } from '../layout.js';
import { eachVertex } from './hull.js';

const { clamp } = THREE.MathUtils;
const GLASS = LAYOUT.guard;
const SHRUG = 0.06;                  // metres a shoulder comes forward for something out of reach
const FAST = 1.8;                    // m/s a paw moves at most
const DOWN = new THREE.Vector3(0, -1, 0);
const _u = new THREE.Vector3(), _f = new THREE.Vector3(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _w = new THREE.Vector3(), _pole = new THREE.Vector3(), _q = new THREE.Quaternion();

// One arm, moved by where the middle of its paw is, in the space of the animal. Shoulder and
// elbow follow from that, so a paw never leaves what it holds and never swings through anything.
export class Arm {
  constructor(o, group, body, head) {
    const { elbow, hand } = o.userData;
    Object.assign(this, { o, group, body, head, elbow, hand, side: Math.sign(o.position.x) || 1, rest: o.position.clone(), upper: elbow.position.length(), lower: hand.position.length() });
    const turn = [o.quaternion.clone(), elbow.quaternion.clone()];
    o.quaternion.identity(); elbow.quaternion.identity();
    // The hand joint holds no mesh: its paw is the end of the one skin that covers the whole arm.
    const wrist = this.upper + this.lower, box = new THREE.Box3();
    eachVertex(o, o, (p) => { if (p.y < -wrist + 0.004) box.expandByPoint(p); });
    this.palm = (-wrist - box.min.y) / 2;
    this.half = box.max.x; this.thick = box.max.z;   // from the middle of the paw to its side, and to its back
    this.r = Math.min(this.half, this.thick);
    this.long = Math.max(this.half, this.thick);
    this.reach = wrist + this.palm;
    o.quaternion.copy(turn[0]); elbow.quaternion.copy(turn[1]);
    this.idle = this.point(new THREE.Vector3());
    this.paw = this.idle.clone();
  }
  // The middle of the paw as it is now, in the space of the animal.
  point(out) { this.group.updateWorldMatrix(true, true); return this.group.worldToLocal(this.hand.localToWorld(out.set(0, -this.palm, 0))); }
  // How much too far away a point is, even with the shoulder brought forward.
  lacks(p) { return Math.max(0, p.distanceTo(this.rest) - this.reach * 0.985 - SHRUG); }
  // Straight out from the shoulder: `a` up from hanging down, sideways, or `ahead` 0..1 to the front.
  out(a, ahead, out) { const s = Math.sin(a); return out.set(this.side * s * (1 - ahead), -Math.cos(a), s * ahead).normalize().multiplyScalar(this.reach).add(this.rest); }

  // Out of the belly, the head and the glass.
  _free(p) {
    for (let i = 0; i < 2; i++) {
      this.body.push(p, this.r * 0.7);
      this.head.o.worldToLocal(this.group.localToWorld(_w.copy(p)));
      this.head.hull.push(_w, this.r * 0.95);
      p.copy(this.group.worldToLocal(this.head.o.localToWorld(_w)));
    }
    const w = this.group.localToWorld(_w.copy(p)), far = GLASS.far - this.long - 0.004;
    if (w.y < GLASS.yTop + this.long && w.z > far) { w.z = far; p.copy(this.group.worldToLocal(w)); }
    return p;
  }
  // Brings the paw toward `goal`: `rate` per second of what is left, but never in a flash.
  move(goal, rate, dt) {
    _p.subVectors(goal, this.paw).multiplyScalar(1 - Math.exp(-dt * rate)).clampLength(0, FAST * dt);
    this.bend(this._free(this.paw.add(_p)));
  }
  bend(goal) {
    const { upper, side } = this, lower = this.lower + this.palm, most = (upper + lower) * 0.985, s = _s.copy(this.rest), u = _u.subVectors(goal, s), f = _f;
    const short = clamp(u.length() - most, 0, SHRUG);
    if (short) { s.addScaledVector(u.normalize(), short); u.subVectors(goal, s); }
    this.o.position.copy(s);
    const far = clamp(u.length(), Math.abs(upper - lower) + 0.01, most);
    u.normalize(); f.copy(u).multiplyScalar(far);
    // The elbow gives way outward and down, round the belly.
    const along = (upper * upper - lower * lower + far * far) / (2 * far), off = Math.sqrt(Math.max(0, upper * upper - along * along));
    _pole.set(side, -0.75, 0.1).addScaledVector(u, -_pole.dot(u)).normalize();
    u.multiplyScalar(along).addScaledVector(_pole, off);
    f.sub(u).normalize(); u.normalize();
    this.o.quaternion.setFromUnitVectors(DOWN, u);
    this.elbow.quaternion.setFromUnitVectors(DOWN, f.applyQuaternion(_q.copy(this.o.quaternion).invert()));
  }
  // The point straight above the middle of the paw where its skin ends, in the world.
  top(out) {
    const up = _u.set(0, 1, 0).applyQuaternion(this.hand.getWorldQuaternion(_q).invert());
    this.hand.localToWorld(out.set(0, -this.palm, 0));
    out.y += 0.96 / Math.hypot(up.x / this.half, up.y / this.palm, up.z / this.thick);
    return out;
  }
}
