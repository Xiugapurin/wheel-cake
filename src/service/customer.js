import * as THREE from 'three';
import { SERVICE } from './config.js';
import { LAYOUT } from '../layout.js';

const { smoothstep, lerp, clamp, damp } = THREE.MathUtils;
const PATH = new THREE.CatmullRomCurve3(LAYOUT.customer.path.map(([x, z]) => new THREE.Vector3(x, 0, z)));
const LENGTH = PATH.getLength();
const STEP = 0.36;                   // metres a pair of short legs covers in one step
// Arms as [shoulder forward, elbow, outward]; `null` is how the model stands by itself.
const ARMS = { rest: null, walk: [-0.1, -0.75, 0.12], reach: [-2.35, -0.55, 0.16], hold: [-0.82, -1.42, 0.16], wave: [-2.7, -0.5, 0.5], give: [-1.5, -1.3, 0.3] };
const turnTo = (from, to) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from));

// One guest at the stall: walks a model in and out and gives it life. Only the group and the
// joints move; whatever a model does not have is left out.
export class Customer {
  constructor(model) {
    this.model = model;
    const p = model.parts, joint = (o) => o && { o, base: o.rotation.clone() };
    this.head = joint(p.head); this.tail = joint(p.tail);
    this.ears = (p.ears ?? []).map(joint); this.legs = (p.legs ?? []).map(joint);
    this.arms = (p.arms ?? []).map((o) => ({ ...joint(o), elbow: joint(o.userData.elbow), hand: o.userData.hand, side: Math.sign(o.position.x) || 1, now: null }));
    this.eyes = p.face?.eyes ?? [];
    this.group = model.group;
    this.hold = new THREE.Group(); this.hold.name = 'hold';
    this.hold.position.fromArray(LAYOUT.customer.hold);
    this.group.add(this.hold);
    this.enter();
  }
  enter() {
    Object.assign(this, { act: 'walk', way: 1, s: 0, stride: 0, speed: 0, time: 0, since: 0, back: 0, lean: 0, nod: 0, look: 0, tilt: 0, blink: 1.5, glance: 3, glanceTo: 0, holding: false, yaw: Math.PI / 2 });
    for (const a of this.arms) a.now = null;
    this.group.visible = true;
    this.mood('wait');
    this._place();
  }
  mood(m) { this.model.setMood(m); this.face = m; for (const e of this.eyes) e.scale.y = 1; }
  do(act) { this.act = act; this.since = 0; }
  leave() { this.do('walk'); this.way = -1; this.speed = 0; }
  get arrived() { return this.way > 0 && this.s >= LENGTH && Math.abs(this.yaw) < 0.06; }
  get gone() { return this.way < 0 && this.s <= 0; }

  _place() {
    PATH.getPointAt(clamp(this.s / LENGTH, 0, 1), this.group.position);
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
    this.back = ease(this.back, act === 'reach' ? 1 : 0, 6);
    group.position.z -= this.back * 0.075;
    let hop = 0, nod = 0, look = 0, tilt = 0, lean = 0, twist = 0;
    if (act === 'happy') {
      const n = t / 0.42; hop = n < 3 ? Math.abs(Math.sin(n * Math.PI)) * 0.055 * (1 - n * 0.2) : 0;
      tilt = 0.09 * Math.sin(t * 5.2) * smoothstep(t, 0, 0.3); nod = -0.06;
    } else if (act === 'normal') {
      nod = 0.16 * Math.max(0, Math.sin(Math.min(t, 1.3) / 1.3 * Math.PI * 2)); tilt = 0.05 * smoothstep(t, 0.2, 0.7);
    } else if (act === 'upset') {
      look = 0.3 * Math.sin(t * 9) * (1 - smoothstep(t, 0.9, 1.4)); lean = 0.03 * smoothstep(t, 0, 0.4);
      twist = 0.05 * Math.sin(t * 9) * (1 - smoothstep(t, 0.9, 1.4));
    } else if (act === 'peek') { nod = 0.4 * smoothstep(t, 0, 0.3) + 0.04 * Math.sin(t * 14) * smoothstep(t, 0.4, 0.6); } else if (act === 'reach') { nod = -0.08; lean = -0.03; } else if (act === 'wait') {
      if ((this.glance -= dt) < 0) { this.glance = 2.5 + Math.random() * 3.5; this.glanceTo = Math.random() < 0.5 ? 0 : (Math.random() - 0.5) * 0.55; }
      look = this.glanceTo; tilt = 0.022 * Math.sin(time * 0.9); nod = 0.03 + 0.015 * Math.sin(time * 1.7);
    }
    this.nod = ease(this.nod, nod, 11); this.look = ease(this.look, look, act === 'upset' ? 16 : 4.5); this.tilt = ease(this.tilt, tilt); this.lean = ease(this.lean, lean);
    const breath = Math.sin(time * 1.9) * 0.0035 * (1 - swing);
    group.position.y = hop + Math.abs(Math.sin(phase)) * 0.022 * swing;
    group.scale.set(1 - breath * 0.5, 1 + breath, 1 + breath * 0.8);
    group.rotation.set(this.lean, this.yaw + twist, Math.sin(phase) * 0.045 * swing);
    if (this.head) this.head.o.rotation.set(this.head.base.x + this.nod, this.head.base.y + this.look, this.head.base.z + this.tilt - Math.sin(phase) * 0.03 * swing);

    const flick = Math.max(0, Math.sin(time * 1.13) - 0.965) * 9 * Math.sin(time * 38), perk = act === 'upset' ? 0.4 * smoothstep(t, 0, 0.3) : 0;
    this.ears.forEach(({ o, base }, i) => { o.rotation.set(base.x - perk + (i ? flick * 0.6 : 0) - hop * 4, base.y, base.z * (1 + perk * 0.5) + Math.sin(phase * 2) * 0.03 * swing); });
    if (this.tail) { const w = act === 'happy' ? 13 : act === 'upset' ? 3 : 2.4; this.wag = (this.wag ?? 0) + w * dt; this.tail.o.rotation.set(this.tail.base.x, this.tail.base.y + Math.sin(this.wag) * (act === 'happy' ? 0.4 : 0.16), this.tail.base.z); }
    this.legs.forEach(({ o, base }, i) => { const stamp = act === 'upset' && i ? Math.max(0, Math.sin(t * 11)) * 0.4 * (1 - smoothstep(t, 0.7, 1.1)) : 0; o.rotation.set(base.x + Math.sin(phase + i * Math.PI) * 0.55 * swing - stamp, base.y, base.z); });

    this.arms.forEach((arm, i) => {
      const free = i === this.arms.length - 1;
      let pose = this.holding ? ARMS.hold : ARMS[act === 'reach' ? 'reach' : walking ? 'walk' : 'rest'];
      if (free && (act === 'happy' || act === 'normal') && t < 1.4) pose = ARMS.give;
      if (free && act === 'happy' && t >= 1.4) pose = ARMS.wave;
      if (free && act === 'upset' && t > 0.1) pose = ARMS.give;
      const rest = [arm.base.x, arm.elbow?.base.x ?? 0, Math.abs(arm.base.z)], to = pose ?? rest, now = arm.now ??= [...to];
      for (let k = 0; k < 3; k++) now[k] = ease(now[k], to[k], 9);
      const swung = this.holding ? 0 : Math.sin(phase + i * Math.PI + Math.PI) * 0.4 * swing;
      const wave = free && act === 'happy' ? Math.sin(t * 13) * 0.3 * smoothstep(t, 1.5, 1.8) : 0, shake = free && act === 'upset' ? Math.sin(t * 10) * 0.12 * smoothstep(t, 0.6, 0.9) : 0;
      arm.o.rotation.set(now[0] + swung + shake, arm.base.y, arm.side * (now[2] + wave));
      arm.elbow?.o.rotation.set(now[1], arm.elbow.base.y, arm.elbow.base.z);
    });

    if (this.face !== 'happy' && (this.blink -= dt) < 0.16) {
      const k = Math.abs(this.blink / 0.08 - 1);
      for (const e of this.eyes) e.scale.y = clamp(k, 0.07, 1);
      if (this.blink <= 0) { this.blink = 1.8 + Math.random() * 3.4; for (const e of this.eyes) e.scale.y = 1; }
    }
    // Standing and breathing need not keep the whole picture awake (see casterHash in main.js).
    group.userData.ambientMotion = act === 'wait';
  }
  // Where coins leave from or arrive.
  handPoint(out) {
    const hand = this.arms.at(-1)?.hand;
    this.group.updateWorldMatrix(true, true);
    return hand ? hand.getWorldPosition(out) : this.hold.getWorldPosition(out);
  }
  // The middle of the head, for what is said.
  headPoint(out) { this.group.updateWorldMatrix(true, true); return this.head ? this.head.o.localToWorld(out.set(0, 0.16, 0)) : out.copy(this.group.position).setY(1.23); }
}
