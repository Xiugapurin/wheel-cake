import * as THREE from 'three';
import { SERVICE } from './config.js';
import { LAYOUT } from '../layout.js';
import { Hull, eachVertex } from './hull.js';
import { Gait } from './gait.js';
import { Arm } from './arms.js';
import { REACTIONS, react } from './reactions.js';
import { Skin } from '../throw/skin.js';

const { smoothstep, clamp, damp, degToRad } = THREE.MathUtils;
const GLASS = LAYOUT.guard, BAG = LAYOUT.bag, WALK = LAYOUT.platform, { x: AT, street } = LAYOUT.customer;
const DEEP = BAG.d * 0.59 + 0.01;    // half the depth of a full bag that swings a little
const BACK = BAG.d * 0.56;           // from the middle of the bag to the side that lies on the belly
const FULL = 0.166;                  // up to the top of the cakes that look out of the bag
const AIR = 0.012;                   // room left at the glass
const SIGHT = 0.4;                   // how steeply the player looks down over the rail
const PEEK = 0.15;                   // how far a head bends over the bag
const GLANCE = 0.275;                // how far a head turns while waiting, either way
const SETTLE = 0.55;                 // seconds for stepping back from the glass
const RECOIL = 0.07;                 // and how far somebody jumps back who drops everything
// Degrees an arm held straight out sideways can go up before it meets the head.
const RAISE = { cat: 126, shiba: 136, rabbit: 132, capybara: 158, penguin: 162, pig: 146, sheep: 174, koala: 124 };
export const TOSS = 0.5;             // seconds from giving up to letting go of the purse
const STILL = { push: 0, nod: 0, look: 0, tilt: 0, lean: 0, sway: 0, twist: 0 };
const _v = new THREE.Vector3(), _goal = new THREE.Vector3(), _e = new THREE.Euler();
const turnTo = (from, to) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from));

// The way along the front of the stall, with its last corner toward the glass or its first one away from it.
const way = (...parts) => { const p = new THREE.CurvePath(); for (const c of parts) p.add(c); p.arcLengthDivisions = 600; return p; };
const V = (x, z) => new THREE.Vector3(x, 0, z);
const wayIn = (z) => { const r = z - street.z; return way(new THREE.LineCurve3(V(street.x, street.z), V(AT - r * 1.5, street.z)), new THREE.CubicBezierCurve3(V(AT - r * 1.5, street.z), V(AT - r * 0.4, street.z), V(AT, street.z + r * 0.2), V(AT, z))); };
// It never leads back, however far down the street or from the stall it begins.
const wayOut = (x, z) => { const to = Math.min(street.z, z); return way(new THREE.CubicBezierCurve3(V(x, z), V(x - 0.25, z), V(x - 0.45, to), V(x - 0.8, to)), new THREE.LineCurve3(V(x - 0.8, to), V(Math.min(street.x, x - 1), to))); };

// Steps as high as these legs are long are taken in jumps, one to a tread, or all in one `leap` by
// somebody who runs down them: [height, in the air].
const ground = (x, leap) => {
  const { risers: n, tread, xMin, y } = WALK, up = (x - (xMin - (n - 1) * tread - 0.2)) / tread;
  if (up <= 0) return [0, false];
  if (up >= n) return [y, false];
  if (leap) { const u = up / n; return [y * u + 0.88 * u * (1 - u), true]; }
  const k = up % 1;
  return [(Math.floor(up) + k) * y / n + 0.54 * k * (1 - k), true];
};

// One guest at the stall: walks a model in and out and gives it life. Only the group and the
// joints move; ears, tail and face may be missing.
export class Customer {
  constructor(model) {
    this.model = model;
    const p = model.parts, joint = (o) => o && { o, base: o.rotation.clone() };
    this.group = model.group;
    this.group.position.set(0, 0, 0); this.group.rotation.set(0, 0, 0, 'YXZ'); this.group.scale.setScalar(1);
    this.head = joint(p.head); this.tail = joint(p.tail);
    this.ears = (p.ears ?? []).map(joint); this.legs = p.legs.map(joint);
    this.eyes = p.face?.eyes ?? [];
    this.hold = new THREE.Group(); this.hold.name = 'hold';
    this.raise = degToRad((RAISE[model.id] ?? 120) - 8);
  }
  enter() {
    Object.assign(this, { act: 'walk', way: 1, path: wayIn(this.stand), s: 0, speed: 0, time: 0, since: 0, back: 0, lean: 0, nod: 0, look: 0, tilt: 0, dip: 0, blink: 1.5, glance: 3, glanceTo: 0, holding: false, reachFor: null, yaw: Math.PI / 2, hurt: null, scared: false, nerve: 1, running: false, recoil: 0 });
    this.length = this.path.getLength();
    for (const a of this.arms) a.paw.copy(a.idle);
    this.group.visible = true;
    this.mood('wait');
    this._place();
    this.gait.stand(this.group.position.x, this.group.position.z, this.yaw);
  }
  // Finds out how far belly and face stick out: for where to stand, where to hold the bag and how
  // far to step back while it comes down between them and the glass. Has to run before anything
  // else, while the model still stands as it was made.
  *measure() {
    const g = this.group, p = this.model.parts, limbs = new Set([...p.arms, ...p.legs, p.head, p.tail]), body = [], head = [], features = [];
    eachVertex(g, g, (v) => body.push(v.clone()), limbs);
    yield;
    // Ears and whiskers give way to a paw; the skull does not.
    this.wide = 0; let top = 0;
    eachVertex(p.head, p.head, (v) => { this.wide = Math.max(this.wide, Math.abs(v.x)); top = Math.max(top, v.y); });
    eachVertex(p.head, p.head, (v, o) => { features.push(v.clone()); if (o.material.map) head.push(v.clone()); }, new Set(p.ears));
    this.body = yield* new Hull().from(body); this.skull = yield* new Hull().from(head); this.tall = top - this.skull.middle.y;
    this.crown = head.reduce((m, v) => (Math.hypot(v.x, v.z) < 0.05 ? Math.max(m, v.y) : m), 0); for (const v of features) if (Math.hypot(v.x, v.z) < 0.03) this.crown = Math.max(this.crown, v.y);
    this.crown -= this.skull.middle.y;
    this.skin = { head: new Skin(this.model.skins.head), body: new Skin(this.model.skins.body) };
    this.arms = p.arms.map((o) => new Arm(o, g, this.body, { o: p.head, hull: this.skull }));
    yield;
    this.gait = new Gait(g, this.legs);
    // For what lies about where they run.
    this.boots = [];
    for (const { o } of this.legs) { const all = []; eachVertex(o, o, (v) => all.push(v.clone())); const hull = yield* new Hull().from(all, true); this.boots.push({ mesh: o, middle: hull.middle, far: Math.max(...hull.r) + 0.003, depth: (p) => hull.depth(p) + 0.003 }); }
    yield;
    const chin = p.head.position.y + this.skull.middle.y - this.skull.size.y / 2, low = chin - FULL - 0.02;
    const front = (from, to) => body.reduce((z, v) => (Math.abs(v.x) < BAG.w / 2 && v.y > from && v.y < to ? Math.max(z, v.z) : z), 0);
    // It leans on the belly.
    const slant = clamp(Math.atan((front(low + 0.09, low + BAG.h) - front(low, low + 0.05)) / 0.1), -0.2, 0.06), sin = Math.sin(slant), cos = Math.cos(slant);
    let z = 0; for (const v of body) if (Math.abs(v.x) < BAG.w / 2 && v.y > low && v.y < low + BAG.h) z = Math.max(z, v.z + (BACK - (v.y - low) * sin) / cos);
    this.hold.position.set(0, low, z - 0.004); this.hold.rotation.x = slant; g.add(this.hold);
    this.low = low;
    // Short arms take the bag nearer to its back, and press it into the belly if even that is too far.
    const lacks = () => Math.max(...this.arms.map((a) => a.lacks(this._grip(a, this.hold, 0, _goal))));
    this.gripAt = 0;
    while (this.gripAt > -BACK * 0.75 && lacks() > 0) this.gripAt -= 0.002;
    this.hold.position.z -= Math.min(0.012, lacks());
    const belly = body.reduce((m, v) => Math.max(m, v.z), 0);
    this.front = belly; for (const l of p.legs) eachVertex(l, g, (v) => { this.front = Math.max(this.front, v.z); });
    // The front of the head bent forward and turned either way, as far as it is behind the glass, and bent back.
    const under = GLASS.yTop - WALK.y - p.head.position.y; let near = belly, face = belly;
    for (const v of features) {
      for (const turn of [-GLANCE, 0, GLANCE]) { _v.copy(v).applyEuler(_e.set(0.06, turn, 0)); if (_v.y < under) near = Math.max(near, _v.z + p.head.position.z); }
      if (Math.abs(v.x) < BAG.w / 2 + 0.01) face = Math.max(face, _v.copy(v).applyEuler(_e.set(-0.2, 0, 0)).z + p.head.position.z);
    }
    // From where the player stands the mouth has to show over the rail: the lower it is, the further back.
    const clear = (mouth, nod) => { let z = 0; if (mouth) eachVertex(mouth, p.head, (v) => { v.applyEuler(_e.set(nod, 0, 0)).add(p.head.position); z = Math.min(z, GLASS.z - v.z - (GLASS.yTop + 0.03 - WALK.y - v.y) / SIGHT); }); return z; };
    const { wait, happy } = p.face?.mouths ?? {};
    this.stand = Math.min(LAYOUT.customer.z, GLASS.far - AIR - near, clear(wait, 0.045));
    this.aside = this.stand - Math.min(GLASS.far - AIR - 2 * DEEP - 0.008 - face, GLASS.far - AIR - DEEP - this.hold.position.z, clear(happy, PEEK));
  }
  // Everything that sticks out from head and torso, as [middle, radius] in the world: as much of it as
  // a cake would meet, or `whole` arms with not a gap to get into.
  limbs(whole = false) {
    const out = [];
    if (whole) for (const a of this.arms) for (const [o, y] of [[a.o, 0], [a.o, -a.upper / 3], [a.o, -a.upper * 2 / 3], [a.elbow, 0], [a.elbow, -a.lower / 3], [a.elbow, -a.lower * 2 / 3], [a.hand, 0], [a.hand, -a.palm]]) out.push([o.localToWorld(new THREE.Vector3(0, y, 0)), a.long + 0.01]);
    else for (const a of this.arms) for (const [o, y] of [[a.o, 0], [a.o, -a.upper / 2], [a.elbow, 0], [a.elbow, -a.lower / 2], [a.hand, -a.palm]]) out.push([o.localToWorld(new THREE.Vector3(0, y, 0)), a.r]);
    out.push(...this.earlobes());
    if (this.holding) for (const x of [-0.035, 0.035]) out.push([this.hold.localToWorld(new THREE.Vector3(x, 0.08, 0)), 0.06]);
    return out;
  }
  earlobes() { return this.ears.map(({ o }) => [o.localToWorld(new THREE.Vector3(0, 0.05, 0)), 0.035]); }
  mood(m) { this.face = m; this._show(m); }
  _show(m) { if (this.hurt) this.hurt.shows = null; this.shown = m; this.model.setMood(m); for (const e of this.eyes) e.scale.y = 1; }
  // Hit by a cake: reacts to it on top of whatever goes on. The face only joins in if it is `free`,
  // not while it tells what an order was worth.
  flinch(kind, free) {
    this.hurt = { kind, t: 0, last: REACTIONS[kind].last, glad: free ? REACTIONS[kind].glad ?? Infinity : Infinity, now: react(kind, 0), shows: null };
    if (free) { this._show('upset'); this.hurt.shows = 'upset'; }
  }
  _hurts(dt) {
    const h = this.hurt; if (!h) return null;
    h.t += dt;
    if (h.shows === 'upset' && h.t > h.glad) { this._show('happy'); h.shows = 'happy'; }
    if (h.t >= h.last) { if (h.shows) this._show(this.face); this.hurt = null; return null; }
    h.now = react(h.kind, h.t);
    // Fear is stronger: only the head goes on with it.
    if (this.scared) for (const k of ['hop', 'shove', 'squash', 'lean', 'sway', 'twist']) h.now[k] *= this.nerve;
    return h.now;
  }
  do(act) { this.act = act; this.since = 0; }
  leave() {
    const { x } = this.group.position, z = this.group.position.z + (this.hurt?.now.shove ?? 0);
    this.do('walk'); this.way = -1; this.speed = 0; this.s = 0; this.back = this.recoil = 0;
    this.path = wayOut(x, z); this.length = this.path.getLength();
  }
  // Has had enough: stands still and turns to the player, to give up whatever there is to give.
  panic() { this.do('turn'); this.scared = true; this.laden = this.holding; this.reachFor = null; this.mood('upset'); }
  get faces() { return Math.abs(this._off()) < 0.12; }
  flee() { this.leave(); this.running = true; }
  // On firm ground, with room on it for things to be dropped: neither on the steps nor at their edge.
  get firm() { const { x } = this.group.position; return !this.air && (x > WALK.xMin + 0.12 || x < WALK.xMin - (WALK.risers - 1) * WALK.tread - 0.45); }
  get arrived() { return this.way > 0 && this.s >= this.length && Math.abs(this.yaw) < 0.03; }
  get gone() { return this.way < 0 && this.s >= this.length; }
  // The middle of the bag's way down between the glass and the face.
  get chute() { return GLASS.far - AIR - DEEP; }

  _place() {
    const p = this.path.getPointAt(clamp(this.s / this.length, 0, 1), _v);
    const [y, air] = ground(p.x, this.running);
    this.air = air; this.floor = y;
    this.group.position.set(p.x, y, p.z - this.back - this.recoil - (this.hurt?.now.shove ?? 0));
    this.group.rotation.set(0, this.yaw, 0);
  }
  _walk(dt) {
    const t = this.path.getTangentAt(clamp(this.s / this.length, 0, 1), _v), left = this.length - this.s, to = turnTo(this.yaw, Math.atan2(t.x, t.z)), off = to - this.yaw;
    this.yaw += this.running ? clamp(off * 14, -8, 8) * dt : clamp(off * 9, -4.5, 4.5) * dt;
    const stop = this.way > 0 ? Math.min(1, 0.12 + left / 0.45) : 1, go = left < 0.003 && this.way > 0 ? 0 : (this.running ? SERVICE.flee : this.way > 0 ? SERVICE.walk : SERVICE.leave) * stop * Math.max(0, 1 - Math.abs(off) / 0.7) * (this.hurt && !this.running && !this.air ? 0.12 : 1);
    this.speed = damp(this.speed, go, 9, dt);
    this.s = Math.min(this.length, this.s + this.speed * dt);
    if (this.way > 0 && this.length - this.s < 0.003) this.s = this.length;
  }
  // How far it still has to turn to face the player.
  _off() { const { x, z } = this.group.position; return turnTo(this.yaw, Math.atan2(AT - x, 1.2 - z)) - this.yaw; }
  // Comes to a stop, faces the player and jumps back from what it lets go of.
  _halt(dt) {
    this.speed = damp(this.speed, 0, 14, dt); this.s = Math.min(this.length, this.s + this.speed * dt);
    this.yaw += clamp(this._off() * 12, -7, 7) * dt;
    if (this.act === 'drop') this.recoil = damp(this.recoil, RECOIL, 12, dt);
  }

  update(dt) {
    this.time += dt; this.since += dt;
    const { act, time, since: t, group } = this, walking = act === 'walk', ease = (v, to, r = 8) => damp(v, to, r, dt);
    if (this.scared) this.nerve = damp(this.nerve, 0, 10, dt);
    const hurt = this._hurts(dt), start = act === 'drop' && t < 0.2 ? 0.05 * Math.sin(t / 0.2 * Math.PI) : 0;
    if (walking) this._walk(dt); else if (act === 'drop' || act === 'turn') this._halt(dt); else if (act === 'reach') this.back = this.aside * smoothstep(t, 0.05, 0.05 + SETTLE);
    this._place();
    this.gait.walk(group.position.x, group.position.z, this.yaw, dt, this.air || (hurt?.hop ?? 0) + start > 0.004, this.running);
    const swing = walking ? Math.min(1, this.speed / 0.6) : 0, sway = this.gait.sway;

    let hop = (hurt?.hop ?? 0) + start, nod = 0, look = 0, tilt = 0, lean = 0, twist = 0;
    if (this.running) { lean = 0.17 * Math.min(1, this.speed / 1.5); nod = -0.12; look = 0.1 * Math.sin(t * 9); } else if (act === 'drop' || act === 'turn') { nod = -0.06; look = 0.12 * Math.sin(t * 24); }
    if (act === 'happy') {
      const n = t / 0.4; hop += n < 3 ? Math.abs(Math.sin(n * Math.PI)) * 0.032 * (1 - n * 0.2) : 0;
      tilt = 0.07 * Math.sin(t * 5.2) * smoothstep(t, 0, 0.3); nod = -0.04;
    } else if (act === 'normal') {
      nod = 0.13 * Math.max(0, Math.sin(Math.min(t, 1.3) / 1.3 * Math.PI * 2)); tilt = 0.05 * smoothstep(t, 0.2, 0.7);
    } else if (act === 'upset') {
      look = 0.3 * Math.sin(t * 9) * (1 - smoothstep(t, 0.9, 1.4)); lean = -0.02 * smoothstep(t, 0, 0.4);
      twist = 0.05 * Math.sin(t * 9) * (1 - smoothstep(t, 0.9, 1.4));
    } else if (act === 'peek') { nod = PEEK * smoothstep(t, 0, 0.3) + 0.03 * Math.sin(t * 14) * smoothstep(t, 0.4, 0.6); } else if (act === 'reach') { nod = this.holding ? 0.05 : -0.2; } else if (act === 'wait') {
      if ((this.glance -= dt) < 0) { this.glance = 2.5 + Math.random() * 3.5; this.glanceTo = Math.random() < 0.5 ? 0 : (Math.random() - 0.5) * 2 * GLANCE; }
      look = this.glanceTo; tilt = 0.022 * Math.sin(time * 0.9); nod = 0.03 + 0.015 * Math.sin(time * 1.7);
    }
    this.nod = ease(this.nod, nod, 11); this.look = ease(this.look, look, act === 'upset' ? 16 : 4.5); this.tilt = ease(this.tilt, tilt); this.lean = ease(this.lean, lean);
    const breath = Math.sin(time * 1.9) * 0.0035 * (1 - swing);
    group.position.y = this.floor + hop + this.gait.bob + Math.abs(sway) * 0.008;
    const flat = hurt?.squash ?? 0, h = hurt ?? STILL, px = Math.sin(this.yaw), pz = -Math.cos(this.yaw);   // away from the stall, as the animal sees it
    group.scale.set(1 - breath * 0.5 + flat * 0.4, 1 + breath - flat, 1 + breath * 0.8 + flat * 0.4);
    group.rotation.set(this.lean + h.lean, this.yaw + twist + h.twist, sway * 0.055 + h.sway);
    this.head.o.rotation.set(this.head.base.x + this.nod + h.nod + h.push * pz, this.head.base.y + this.look + h.look, this.head.base.z + this.tilt - sway * 0.035 + h.tilt - h.push * px);
    // What is held sinks a little under its own weight when it is let go of.
    this.dip = ease(this.dip, act === 'peek' && t < 0.18 ? 0.014 : 0, 12);
    this.hold.position.y = this.low - this.dip;

    const flick = Math.max(0, Math.sin(time * 1.13) - 0.965) * 9 * Math.sin(time * 38), perk = act === 'upset' || this.scared ? 0.4 * smoothstep(t, 0, 0.3) : 0;
    this.ears.forEach(({ o, base }, i) => { o.rotation.set(base.x - perk + (i ? flick * 0.6 : 0) - hop * 4, base.y, base.z * (1 + perk * 0.5) + Math.abs(sway) * 0.04); });
    if (this.tail) { const w = act === 'happy' ? 13 : this.scared ? 17 : act === 'upset' ? 3 : 2.4; this.wag = (this.wag ?? 0) + w * dt; this.tail.o.rotation.set(this.tail.base.x, this.tail.base.y + Math.sin(this.wag) * (act === 'happy' ? 0.4 : 0.16), this.tail.base.z); }
    const stamp = act === 'upset' ? Math.max(0, Math.sin(t * 11)) * 0.03 * (1 - smoothstep(t, 0.7, 1.1)) : 0;
    this.gait.pose(this.floor + hop, this.yaw, [0, stamp]);

    group.updateWorldMatrix(true, true);
    for (const arm of this.arms) this._arm(arm, dt, swing);

    if (this.shown !== 'happy' && (this.blink -= dt) < 0.16) {
      const k = Math.abs(this.blink / 0.08 - 1);
      for (const e of this.eyes) e.scale.y = clamp(k, 0.07, 1);
      if (this.blink <= 0) { this.blink = 1.8 + Math.random() * 3.4; for (const e of this.eyes) e.scale.y = 1; }
    }
    // Standing and breathing need not keep the whole picture awake (see casterHash in main.js).
    group.userData.ambientMotion = act === 'wait' && !hurt;
  }

  // The side of a bag where a paw takes it, `off` away from the paper.
  _grip(arm, bag, off, out) {
    bag.localToWorld(out.set(arm.side * (BAG.w * 0.515 + arm.half - 0.003 + off), BAG.h * 0.42, this.gripAt));
    return this.group.worldToLocal(out);
  }
  _arm(arm, dt, swing) {
    const { act, since: t } = this, pays = arm.side < 0, goal = _goal;
    let rate = 12;
    // A bag has to get past the paws first.
    if (act === 'drop' && this.laden && t < 0.26) { this._grip(arm, this.hold, 0.05, goal); rate = 20; }
    else if (this.running || act === 'turn' && !this.holding || act === 'drop' && !(pays && this.tosses && t < TOSS)) {
      arm.out(this.raise - 0.3 + 0.26 * Math.sin(this.time * 21 + (pays ? 0 : 2.2)), 0.1, goal); rate = 24;
      // Turning away, an arm held out would sweep through the glass.
      const { x, z } = this.group.position; if (this.running && x > -1.1) goal.lerp(arm.idle, 1 - smoothstep(-z, 0.76, 0.83));
    } else if (act === 'drop') {
      // Out of the pocket, and away with it.
      if (t < 0.24) goal.copy(arm.idle).add(_v.set(-arm.side * 0.03, 0.03, 0.05)); else arm.out(Math.min(2, this.raise - 0.34), 0.3, goal);
      rate = 20;
    }
    else if (pays && this.handing) { arm.out(2, 0.65, goal); goal.y += act === 'upset' ? 0.008 * Math.sin(t * 9) : 0; rate = 9; }
    else if (!pays && act === 'happy' && t > 1.5 && t < 3.1) { arm.out(this.raise - 0.2 + 0.32 * Math.sin(t * 13), 0, goal); }
    else if (this.holding) { this._grip(arm, this.hold, 0, goal); rate = 20; }
    else if (this.reachFor) {
      // Paws held open where the bag is going to be, closing as it gets there.
      const far = this.reachFor.getWorldPosition(_v).distanceTo(this.hold.getWorldPosition(goal));
      this._grip(arm, this.hold, 0.008 + 0.03 * smoothstep(far, 0.02, 0.09), goal); goal.y += 0.02 * smoothstep(far, 0.02, 0.2);
      rate = 9;
    } else {
      goal.copy(arm.idle);
      if (swing) { const a = this.gait.sway * arm.side * 0.45 * swing; goal.sub(arm.rest).applyAxisAngle(_v.set(1, 0, 0), a - 0.12 * swing).add(arm.rest); }
    }
    const flail = this.hurt?.now.arms;
    if (flail && !this.scared && !this.holding && !this.reachFor && !(pays && this.handing)) {
      const [up, ahead, wave, k] = flail;
      goal.lerp(arm.out(Math.min(this.raise - 0.1, up + wave * (pays ? -1 : 1)), ahead, _v), k); rate = 22;
    }
    arm.move(goal, rate, dt);
  }
  // Whether the paw that deals with the money is held out.
  get handing() { const k = SERVICE.hand[this.act]; return !!k && this.since > k[0] && this.since < k[1]; }
  // On top of the open paw, where coins leave from or arrive.
  handPoint(out) {
    this.group.updateWorldMatrix(true, true);
    return this.arms[0].top(out);
  }
  // The middle of the head, for what is said; `wide` is how far it reaches to either side, ears
  // included, and `tall` how far up.
  headPoint(out) { this.group.updateWorldMatrix(true, true); return this.head.o.localToWorld(out.copy(this.skull.middle)); }
  // Points round chin and jaw in the world, for what has to stay below the face.
  jaw() {
    const { middle: m, size: s } = this.skull; this.group.updateWorldMatrix(true, true);
    return [[0, -0.5, 0], [0, -0.4, 0.4], [0, -0.4, -0.4], [0.35, -0.35, 0], [-0.35, -0.35, 0], [0, -0.2, 0.5]].map(([x, y, z]) => this.head.o.localToWorld(new THREE.Vector3(m.x + x * s.x, m.y + y * s.y, m.z + z * s.z)));
  }
}
