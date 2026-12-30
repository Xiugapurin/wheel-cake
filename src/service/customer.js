import * as THREE from 'three';
import { SERVICE } from './config.js';
import { LAYOUT } from '../layout.js';

const { smoothstep, lerp, clamp, damp } = THREE.MathUtils;
const GLASS = LAYOUT.guard, BAG = LAYOUT.bag, WALK = LAYOUT.platform;
const PATH = new THREE.CatmullRomCurve3(LAYOUT.customer.path.map(([x, z]) => new THREE.Vector3(x, 0, z)));
const LENGTH = PATH.getLength();
const STEP = 0.36;                   // metres a pair of short legs covers in one step
const PAW = 0.068;                   // how far a paw sticks out round the hand joint
const DEEP = BAG.d * 0.59 + 0.01;    // half the depth of a full bag
const DOWN = new THREE.Vector3(0, -1, 0);
const _to = new THREE.Vector3(), _u = new THREE.Vector3(), _f = new THREE.Vector3(), _pole = new THREE.Vector3(), _q = new THREE.Quaternion(), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _e = new THREE.Euler();
const turnTo = (from, to) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from));

// Height of the ground on the way, with the steps up to the walk evened out for a waddling pace.
const ground = (x) => {
  let y = 0;
  for (let k = 0; k < WALK.risers; k++) { const edge = WALK.xMin - k * WALK.tread; y += WALK.y / WALK.risers * smoothstep(x, edge - WALK.tread * 0.75, edge + 0.02); }
  return y;
};

// One guest at the stall: walks a model in and out and gives it life. Only the group and the
// joints move; whatever a model does not have is left out.
export class Customer {
  constructor(model) {
    this.model = model;
    const p = model.parts, joint = (o) => o && { o, base: o.rotation.clone() };
    this.head = joint(p.head); this.tail = joint(p.tail);
    this.ears = (p.ears ?? []).map(joint); this.legs = (p.legs ?? []).map(joint);
    this.arms = (p.arms ?? []).map((o) => ({ ...joint(o), elbow: joint(o.userData.elbow), hand: o.userData.hand, side: Math.sign(o.position.x) || 1, upper: o.userData.elbow.position.length(), lower: o.userData.hand.position.length(), at: new THREE.Vector3() }));
    this.eyes = p.face?.eyes ?? [];
    this.group = model.group;
    this.hold = new THREE.Group(); this.hold.name = 'hold';
    this._measure();
    this.group.add(this.hold);
    this.enter();
  }
  enter() {
    Object.assign(this, { act: 'walk', way: 1, s: 0, stride: 0, speed: 0, time: 0, since: 0, back: 0, tip: 0, lean: 0, nod: 0, look: 0, tilt: 0, blink: 1.5, glance: 3, glanceTo: 0, holding: false, reachFor: null, yaw: Math.PI / 2 });
    for (const a of this.arms) { a.o.rotation.copy(a.base); a.elbow.o.rotation.copy(a.elbow.base); }
    this.group.visible = true;
    this.mood('wait');
    this._place();
  }
  // Finds out how far the body sticks out, for where to hold the bag and how close to stand.
  _measure() {
    const g = this.group, v = new THREE.Vector3(), limbs = new Set([...this.arms, ...this.legs, this.head, this.tail].filter(Boolean).map((j) => j.o)), y = (this.head?.o.position.y ?? 1.075) - 0.15;
    // Models made to stand on the street are let down into the walk, so that their faces are where they belong.
    this.sunk = (this.head?.o.position.y ?? 0) > 0.9 ? WALK.y : 0;
    const floor = WALK.y - this.sunk;
    let belly = 0, chest = 0;
    g.position.set(0, 0, 0); g.rotation.set(0, 0, 0); g.scale.setScalar(1); g.updateWorldMatrix(true, true);
    const walk = (o) => {
      if (limbs.has(o)) return;
      const p = o.isMesh && o.geometry.attributes.position;
      for (let i = 0; p && i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
        if (v.y + floor > LAYOUT.counter.y && v.y + floor < GLASS.yTop) belly = Math.max(belly, v.z);
        if (v.y > y && v.y < y + BAG.h && Math.abs(v.x) < BAG.w / 2) chest = Math.max(chest, v.z);
      }
      o.children.forEach(walk);
    };
    walk(g);
    this.hold.position.set(0, y, chest + DEEP);
    // Those with short arms go up on their toes to get a paw to the rail.
    this.toes = clamp(GLASS.yTop + 0.03 - floor - Math.min(...this.arms.map((a) => a.o.position.y + a.upper + a.lower)), 0, 0.1);
    this.short = Math.max(0, PATH.points.at(-1).z + Math.max(belly, chest + 2 * DEEP) + 0.012 - GLASS.far);
  }
  mood(m) { this.model.setMood(m); this.face = m; for (const e of this.eyes) e.scale.y = 1; }
  do(act) { this.act = act; this.since = 0; }
  leave() { this.do('walk'); this.way = -1; this.speed = 0; }
  get arrived() { return this.way > 0 && this.s >= LENGTH && Math.abs(this.yaw) < 0.06; }
  get gone() { return this.way < 0 && this.s <= 0; }

  _place() {
    PATH.getPointAt(clamp(this.s / LENGTH, 0, 1), this.group.position);
    this.group.position.z -= this.short * smoothstep(this.s, LENGTH - 1, LENGTH);
    this.floor = this.group.position.y = ground(this.group.position.x) - this.sunk;
    this.group.rotation.y = this.yaw;
  }
  _walk(dt) {
    const k = clamp(this.s / LENGTH, 0, 1), t = PATH.getTangentAt(k), left = this.way > 0 ? LENGTH - this.s : LENGTH;
    const to = left < 0.02 ? 0 : Math.atan2(t.x * this.way, t.z * this.way), near = smoothstep(left, 0, 0.35);
    this.yaw = damp(this.yaw, lerp(0, turnTo(this.yaw, to), this.way > 0 ? near : 1), 7, dt);
    const go = left < 0.004 ? 0 : SERVICE.walk * Math.min(1, 0.22 + left / 0.7) * Math.max(0.12, Math.cos(turnTo(this.yaw, to) - this.yaw));
    this.speed = damp(this.speed, go, 9, dt);
    this.s = this.way > 0 ? Math.min(LENGTH, this.s + this.speed * dt) : this.s - this.speed * dt;
    if (LENGTH - this.s < 0.003 && this.way > 0) this.s = LENGTH;
    this.stride += this.speed * dt / STEP;
  }

  update(dt) {
    this.time += dt; this.since += dt;
    const { act, time, since: t, group } = this, walking = act === 'walk';
    if (walking) this._walk(dt);
    this._place();
    const swing = walking ? Math.min(1, this.speed / 0.7) : 0, phase = this.stride * Math.PI, ease = (v, to, r = 8) => damp(v, to, r, dt);

    // Steps aside from the glass while something is passed over it.
    this.tip = ease(this.tip, act === 'reach' && !this.holding ? 1 : 0, 9);
    this.back = ease(this.back, act === 'reach' || act === 'peek' ? 1 : 0, 6);
    group.position.z -= this.back * 0.05;
    let hop = 0, nod = 0, look = 0, tilt = 0, lean = 0, twist = 0;
    if (act === 'happy') {
      const n = t / 0.42; hop = n < 3 ? Math.abs(Math.sin(n * Math.PI)) * 0.055 * (1 - n * 0.2) : 0;
      tilt = 0.09 * Math.sin(t * 5.2) * smoothstep(t, 0, 0.3); nod = -0.06;
    } else if (act === 'normal') {
      nod = 0.16 * Math.max(0, Math.sin(Math.min(t, 1.3) / 1.3 * Math.PI * 2)); tilt = 0.05 * smoothstep(t, 0.2, 0.7);
    } else if (act === 'upset') {
      look = 0.3 * Math.sin(t * 9) * (1 - smoothstep(t, 0.9, 1.4)); lean = -0.02 * smoothstep(t, 0, 0.4);
      twist = 0.05 * Math.sin(t * 9) * (1 - smoothstep(t, 0.9, 1.4));
    } else if (act === 'peek') { nod = 0.4 * smoothstep(t, 0, 0.3) + 0.04 * Math.sin(t * 14) * smoothstep(t, 0.4, 0.6); } else if (act === 'reach') { nod = -0.2; } else if (act === 'wait') {
      if ((this.glance -= dt) < 0) { this.glance = 2.5 + Math.random() * 3.5; this.glanceTo = Math.random() < 0.5 ? 0 : (Math.random() - 0.5) * 0.55; }
      look = this.glanceTo; tilt = 0.022 * Math.sin(time * 0.9); nod = 0.03 + 0.015 * Math.sin(time * 1.7);
    }
    this.nod = ease(this.nod, nod, 11); this.look = ease(this.look, look, act === 'upset' ? 16 : 4.5); this.tilt = ease(this.tilt, tilt); this.lean = ease(this.lean, lean);
    const breath = Math.sin(time * 1.9) * 0.0035 * (1 - swing);
    group.position.y = this.floor + hop + this.tip * this.toes * (1 + 0.12 * Math.sin(t * 9)) + Math.abs(Math.sin(phase)) * 0.022 * swing;
    group.scale.set(1 - breath * 0.5, 1 + breath, 1 + breath * 0.8);
    group.rotation.set(this.lean, this.yaw + twist, Math.sin(phase) * 0.045 * swing);
    if (this.head) this.head.o.rotation.set(this.head.base.x + this.nod, this.head.base.y + this.look, this.head.base.z + this.tilt - Math.sin(phase) * 0.03 * swing);

    const flick = Math.max(0, Math.sin(time * 1.13) - 0.965) * 9 * Math.sin(time * 38), perk = act === 'upset' ? 0.4 * smoothstep(t, 0, 0.3) : 0;
    this.ears.forEach(({ o, base }, i) => { o.rotation.set(base.x - perk + (i ? flick * 0.6 : 0) - hop * 4, base.y, base.z * (1 + perk * 0.5) + Math.sin(phase * 2) * 0.03 * swing); });
    if (this.tail) { const w = act === 'happy' ? 13 : act === 'upset' ? 3 : 2.4; this.wag = (this.wag ?? 0) + w * dt; this.tail.o.rotation.set(this.tail.base.x, this.tail.base.y + Math.sin(this.wag) * (act === 'happy' ? 0.4 : 0.16), this.tail.base.z); }
    this.legs.forEach(({ o, base }, i) => { const stamp = act === 'upset' && i ? Math.max(0, Math.sin(t * 11)) * 0.22 * (1 - smoothstep(t, 0.7, 1.1)) : 0; o.rotation.set(base.x + Math.sin(phase + i * Math.PI) * 0.55 * swing - stamp, base.y, base.z); });

    group.updateWorldMatrix(true, true);
    this.arms.forEach((arm, i) => {
      const last = i === this.arms.length - 1, to = _to, { at, side } = arm;
      arm.o.getWorldPosition(at);
      let aim = null;
      if (last && act === 'happy' && t >= 1.4) aim = to.set(at.x + side * (0.12 + 0.05 * Math.sin(t * 13)), at.y + 0.23, at.z + 0.05);
      else if (!i && (act === 'happy' || act === 'normal') && t < 1.4 || !i && act === 'upset' && t > 0.1) aim = to.set(at.x + side * 0.035, at.y + 0.08 + (act === 'upset' ? 0.02 * Math.sin(t * 10) : 0), at.z + 0.24);
      else if (this.holding || this.reachFor) {
        // One paw on either side of the bag, as near to it as the glass lets it come,
        // toward its back edge, which even short arms get to round a big belly.
        aim = (this.holding ? this.hold : this.reachFor).localToWorld(to.set(side * (BAG.w / 2 + 0.024), BAG.h * 0.36, -DEEP * 0.6));
        if (!this.holding) aim.y = clamp(aim.y, GLASS.yTop - 0.02, GLASS.yTop + 0.06);
      }
      if (aim) this._bend(arm, aim);
      else if (walking) { _qa.setFromEuler(_e.set(-0.1 + Math.sin(phase + i * Math.PI + Math.PI) * 0.4 * swing, arm.base.y, side * Math.max(0.12, Math.abs(arm.base.z)))); _qb.setFromEuler(_e.set(-0.75, arm.elbow.base.y, arm.elbow.base.z)); } else { _qa.setFromEuler(arm.base); _qb.setFromEuler(arm.elbow.base); }
      const k = 1 - Math.exp(-dt * (aim ? 11 : 9));
      arm.o.quaternion.slerp(_qa, k); arm.elbow.o.quaternion.slerp(_qb, k);
      // Between two poses the paw swings in an arc of its own, which the glass may cut off.
      arm.o.updateWorldMatrix(false, true); arm.hand.getWorldPosition(to);
      if (to.y < GLASS.yTop + PAW && to.z > GLASS.far - PAW) { this._bend(arm, to); arm.o.quaternion.copy(_qa); arm.elbow.o.quaternion.copy(_qb); }
    });

    if (this.face !== 'happy' && (this.blink -= dt) < 0.16) {
      const k = Math.abs(this.blink / 0.08 - 1);
      for (const e of this.eyes) e.scale.y = clamp(k, 0.07, 1);
      if (this.blink <= 0) { this.blink = 1.8 + Math.random() * 3.4; for (const e of this.eyes) e.scale.y = 1; }
    }
    // Standing and breathing need not keep the whole picture awake (see casterHash in main.js).
    group.userData.ambientMotion = act === 'wait';
  }
  // Shoulder and elbow turns, into _qa and _qb, that bring the hand of `arm` to a point in the
  // world, or as near as it can get without a paw going into the glass.
  _bend(arm, to) {
    const { upper, lower, at } = arm, u = _u, f = _f;
    if (to.y < GLASS.yTop + PAW) to.z = Math.min(to.z, GLASS.far - PAW);
    u.subVectors(to, at);
    const far = clamp(u.length(), Math.abs(upper - lower) + 0.01, (upper + lower) * 0.985);
    u.normalize(); f.copy(u).multiplyScalar(far);
    // The elbow gives way downward and to its own side.
    const along = (upper * upper - lower * lower + far * far) / (2 * far), off = Math.sqrt(Math.max(0, upper * upper - along * along));
    _pole.set(arm.side * 0.7, -1, -0.2).addScaledVector(u, -_pole.dot(u)).normalize();
    u.multiplyScalar(along).addScaledVector(_pole, off);
    f.sub(u).normalize(); u.normalize();
    const parent = arm.o.parent.getWorldQuaternion(_q).invert();
    u.applyQuaternion(parent); f.applyQuaternion(parent);
    _qa.setFromUnitVectors(DOWN, u);
    f.applyQuaternion(_q.copy(_qa).invert());
    _qb.setFromUnitVectors(DOWN, f);
  }
  // Where coins leave from or arrive.
  handPoint(out) {
    const hand = this.arms[0]?.hand;
    this.group.updateWorldMatrix(true, true);
    return hand ? hand.getWorldPosition(out) : this.hold.getWorldPosition(out);
  }
  // The middle of the head, for what is said.
  headPoint(out) { this.group.updateWorldMatrix(true, true); return this.head ? this.head.o.localToWorld(out.set(0, 0.16, 0)) : out.copy(this.group.position).setY(1.23); }
}
