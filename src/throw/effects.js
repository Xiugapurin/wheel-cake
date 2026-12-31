import * as THREE from 'three';
import { FLAVOR_INDEX } from '../filling/look.js';
import { Splat } from './skin.js';
import { Cords, bubble, lobster } from './props.js';
import { behindGlass, outline, rnd } from './bits.js';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const UP = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _q = new THREE.Quaternion();
const WEAR = 1.1;                    // seconds a splat takes to wear off
const BATTER = { color: '#ecdcae', rough: 0.14 }, SOOT = { color: '#110c0a', rough: 0.96 };
const COAL = [0.11, 0.105, 0.1, 60], NUTS = [0.78, 0.56, 0.32, 42], WHITE = [0.8, 0.8, 0.85, 20];   // colour and density of what puffs up

const round = (n, r, size, f, more) => Array.from({ length: n }, (_, i) => { const a = i / n * Math.PI * 2 + rnd(-0.3, 0.3); return { x: Math.cos(a) * r * rnd(0.8, 1.2), y: Math.sin(a) * r * rnd(0.8, 1.2), r: size * rnd(0.75, 1.25), f, ...more }; });

// One hit: what the cake bursts into, and what goes on where it struck. A recipe sets things up and
// returns what is done on every step until it is over.
export class Hit {
  constructor({ throws, guest = null, part, at, kind, cake, flavors }) {
    Object.assign(this, { throws, guest, part, kind, cake, bits: throws.bits, sounds: throws.sounds, root: throws.root, t: 0, stay: 4.5, splat: null, props: [], todo: [] });
    this.f = FLAVOR_INDEX[Object.entries(flavors).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'redbean']; this.flavors = Object.keys(flavors);
    this.at = at.clone(); this.n = new THREE.Vector3(); part.along(_a.subVectors(at, part.middle).normalize(), _b, this.n);
    this.head = !!guest && part === guest.skin.head;
    this.step = RECIPES[kind](this) ?? (() => {});
  }
  // Where it struck, `out` metres off the skin, and the way that skin faces; in the world.
  spot(out = 0, v = new THREE.Vector3()) { return v.copy(this.at).addScaledVector(this.n, out).applyMatrix4(this.part.mesh.matrixWorld); }
  way(v = new THREE.Vector3()) { return v.copy(this.n).transformDirection(this.part.mesh.matrixWorld); }
  // To the side on which there is more room: away from the way out.
  get aside() { return this.guest && this.guest.group.position.x > -0.2 ? 1 : -1; }
  when(t, fn) { this.todo.push([t, fn]); }
  stick(o) {
    const eyes = this.head ? this.guest.eyes.map((e) => ({ ...e.position, r: [0.027, 0.029] })) : [];
    this.splat = new Splat(this.part, this.at, { eyes, ...o });
    this.splat.follow(); this.root.add(this.splat.mesh);
    return this.splat;
  }
  // Throws `n` pieces off in all directions along the skin: `speed` that way, `out` away from it, `up`.
  spray(name, n, { speed = [0.4, 1.1], out = 0.35, up = 0.5, from = null, wide = 0.03, ...more } = {}) {
    const p = from ?? this.spot(0.02), w = this.way(), side = new THREE.Vector3().crossVectors(UP, w); if (side.lengthSq() < 0.01) side.set(1, 0, 0);
    side.normalize(); const high = new THREE.Vector3().crossVectors(w, side);
    return Array.from({ length: n }, (_, i) => {
      const a = (i + Math.random()) / n * Math.PI * 2, v = rnd(...speed), dir = new THREE.Vector3().addScaledVector(side, Math.cos(a)).addScaledVector(high, Math.sin(a));
      const vel = dir.clone().multiplyScalar(v).addScaledVector(w, out * rnd(0.3, 1)); vel.y += up * rnd(0.5, 1.2);
      return this.bits.add({ name, pos: p.clone().addScaledVector(dir, wide * Math.random()), vel, size: rnd(0.75, 1.25), ...more });
    }).filter(Boolean);
  }
  puff(n, look, { size = 1, speed = 0.12, from = this.spot(0.03), along = null } = {}) {
    for (let i = 0; i < n; i++) { const v = along ? along.clone().multiplyScalar(rnd(0.5, 1.2)) : new THREE.Vector3(); this.throws.game.steam.emit(from.x + rnd(-0.03, 0.03), from.y + rnd(-0.03, 0.03), from.z, size, [v.x + rnd(-speed, speed), v.y + rnd(-speed * 0.4, speed), v.z + rnd(-speed, speed * 0.4)], look); }
  }
  // The crusts of the cake: [{ object, mid, half, points }], taken off it and still where they were.
  crusts() {
    const c = this.cake; if (!c || c.parted) return []; c.parted = true;
    return [c.base, c.lid].filter((s) => s?.isShell).map((s) => {
      s.group.updateWorldMatrix(true, false); this.root.attach(s.group);
      return { object: s.group, mid: new THREE.Vector3(0, s.height / 2, 0), half: s.height / 2, points: outline(s.group) };
    });
  }
  // Lets a crust fly from where it is.
  fling(c, vel, more = {}) {
    const pos = c.mid.clone().applyMatrix4(c.object.matrixWorld);
    this.bits.add({ object: c.object, mid: c.mid, points: c.points, pos, vel, q: c.object.quaternion.clone(), size: 1, spin: 9, bounce: 0.3, life: 2.6, done: () => { c.object.removeFromParent(); }, ...more });
  }
  shells(speed = 0.7, up = 0.7, more) {
    const w = this.way(), side = new THREE.Vector3().crossVectors(UP, w).normalize();
    this.crusts().forEach((c, i) => this.fling(c, side.clone().multiplyScalar((i ? 1 : -1) * speed * rnd(0.7, 1.1)).addScaledVector(w, 0.25).setY(up * rnd(0.7, 1.1)), more));
    this.spray('crumb', 9, { speed: [0.3, 0.9] });
  }
  update(dt) {
    this.t += dt; const t = this.t;
    this.todo = this.todo.filter(([at, fn]) => (t >= at ? (fn(), false) : true));
    this.step(t, dt);
    const s = this.splat;
    if (s) {
      if (t > this.stay) s.gone = clamp((t - this.stay) / WEAR, 0, 1);
      if (this.moving || t > this.stay) s.shape();
      s.follow();
    }
    return t < Math.max(this.stay + WEAR, 2.8) || this.props.length > 0;
  }
  get moving() { return this.t < (this.runs ?? 0.5); }
  drop(p) { p.dispose(); this.props = this.props.filter((q) => q !== p); }
  dispose() { this.splat?.dispose(); for (const p of this.props) p.dispose(); this.props = []; }
}

// The sheet spreads from the middle within a few frames.
const spread = (t) => 1 - Math.exp(-t * 16) * Math.cos(t * 26) * 0.75;
const lengthen = (runs, t) => { for (const r of runs) r.len = r.far * smoothstep(t, r.from, r.from + r.slow); };
const trickle = (n, f, wide, o) => Array.from({ length: n }, (_, i) => ({ x: lerp(-wide, wide, (i + rnd(0.2, 0.8)) / n), y: rnd(0, 0.02), w: rnd(...o.w), len: 0, far: rnd(...o.far), from: rnd(...o.from), slow: rnd(...o.slow), f }));

const RECIPES = {
  // A hail of beans hopping about on the head, some of them stuck in the paste until it is shaken.
  redbean(h) {
    const { f } = h; h.sounds.hit('beans'); h.shells();
    const s = h.stick({ lobes: [{ x: 0, y: 0, r: 0.062, w: 1.3, f }, ...round(7, 0.05, 0.03, f)], thick: 0.0095, rag: 0.55 });
    h.spray('redbean', 34, { speed: [0.45, 1.5], up: 1.1, out: 0.5, bounce: 0.62, spin: 16, life: 3 });
    for (let i = 0; i < 12; i++) {
      const a = i * 2.4, r = 0.013 * Math.sqrt(i) + 0.004, p = s.top(Math.cos(a) * r, Math.sin(a) * r, _a).applyMatrix4(h.part.mesh.matrixWorld), b = h.bits.add({ name: 'redbean', pos: p, vel: _b.set(0, 0, 0), size: 1.15, bounce: 0.5, spin: 16, life: 4 });
      if (b) h.bits.stick(b, h.part, i < 5 ? 3.6 : rnd(0.45, 1.3));
    }
    return (t) => { s.open = spread(t); };
  },
  // A thick white-yellow mask that slides down all in one, with fat drops at its lower edge.
  custard(h) {
    const { f } = h; h.sounds.hit('wet'); h.shells(0.8, 0.5); h.runs = 3.4;
    const runs = trickle(4, f, 0.05, { w: [0.009, 0.014], far: [0.05, 0.1], from: [0.35, 0.9], slow: [1.2, 2] });
    const s = h.stick({ lobes: [{ x: 0, y: -0.005, r: 0.1, w: 1.5, f }, ...round(8, 0.075, 0.036, f)], runs, thick: 0.0135, rag: 0.16, grain: 0 });
    h.spray('custard~', 12, { speed: [0.5, 1.2], up: 0.5 }).forEach((b) => { b.stretch = true; });
    for (const t of [1.1, 1.6, 2.1, 2.7]) h.when(t, () => { const r = runs[Math.floor(rnd(0, runs.length))], b = h.bits.add({ name: 'custard~', pos: s.top(r.x, r.y + r.len + s.slide, _a).applyMatrix4(h.part.mesh.matrixWorld), vel: _b.set(0, -0.05, 0), size: 0.95 }); if (b) b.stretch = true; });
    return (t) => { s.open = spread(t); s.slide = 0.035 * smoothstep(t, 0.4, 3.2); lengthen(runs, t); };
  },
  // The cake itself holds fast to the face, and comes off on long strings.
  taro(h) {
    const { f } = h; h.sounds.hit('sticky'); h.runs = 1.7;
    const [disc, other] = h.crusts(), s = h.stick({ lobes: [{ x: 0, y: 0, r: 0.066, w: 1.4, f }, ...round(9, 0.056, 0.026, f)], thick: 0.011, rag: 0.4 });
    if (other) h.fling(other, h.way().multiplyScalar(0.3).add(_a.set(rnd(-0.6, 0.6), 0.9, 0)));
    h.spray('taro', 9, { speed: [0.4, 1] }); h.spray('taro~', 6);
    if (!disc) { h.when(0.98, () => h.spray('taro~', 8, { up: 0.8 })); return (t) => { s.open = spread(t); }; }
    const cords = new Cords(h.root, 6, { tint: '#b79bc4', rough: 0.4 }); h.props.push(cords);
    const flat = new THREE.Quaternion(), ends = Array.from({ length: 6 }, (_, i) => [Math.cos(i * 1.05) * 0.021, Math.sin(i * 1.05) * 0.021]);
    const away = h.aside; let gone = null;
    return (t) => {
      s.open = spread(t);
      // It is tugged at, gives a little, and lets go with a plop.
      const tug = 0.02 * smoothstep(t, 0.3, 0.6) + 0.007 * Math.sin(t * 30) * smoothstep(t, 0.4, 0.6) + 0.17 * smoothstep(t, 0.68, 0.98) ** 2, w = h.way(), where = () => h.spot(0.02).add(_b.set(away * tug, tug * 0.12, 0));
      if (!gone) {
        const p = where();
        flat.setFromUnitVectors(UP, _b.copy(w).negate()); disc.object.quaternion.copy(flat); disc.object.position.copy(p).sub(_a.copy(disc.mid).applyQuaternion(flat)); behindGlass(disc.object, disc.points);
        if (t > 0.98) { gone = p.clone(); h.sounds.pop(); h.fling(disc, w.clone().multiplyScalar(0.35).add(_a.set(away * 1.1, 0.5, 0))); h.spray('taro~', 5, { speed: [0.2, 0.6] }); }
      }
      const back = gone ? clamp((t - 0.98) / 0.22, 0, 1) : 0;
      ends.forEach(([x, y], i) => { s.top(x * 1.6, y * 1.6, _a).applyMatrix4(h.part.mesh.matrixWorld); const p = gone ?? where(); _b.set(x, 0, y).applyQuaternion(flat).add(p); cords.set(i, _a, _b.lerp(_a, back * 0.97), 0.0062 * (1 - 0.6 * back), 0.004); });
      if (back >= 1 && h.props.includes(cords)) h.drop(cords);
    };
  },
  // A cloud of peanut powder, and what that does to a nose.
  peanut(h) {
    const { f } = h; h.sounds.hit('powder'); h.shells(0.6, 0.6);
    const s = h.stick({ lobes: [{ x: 0, y: 0, r: 0.085, w: 1.1, f }, ...round(10, 0.08, 0.036, f)], thick: 0.0042, rag: 1.15, grain: 0.35 });
    h.spray('peanut', 40, { speed: [0.3, 1.2], up: 0.7, life: 2 }); h.puff(16, NUTS, { size: 1.6, speed: 0.22 });
    const nose = () => (h.head ? h.guest.headPoint(new THREE.Vector3()).add(new THREE.Vector3(0, -0.04, 0.19).applyAxisAngle(UP, h.guest.yaw)) : h.spot(0.03));
    for (const t of [0.95, 1.6]) h.when(t, () => {
      const from = nose(), dir = new THREE.Vector3(0, 0, 1).applyAxisAngle(UP, h.guest?.yaw ?? 0);
      h.sounds.sneeze(); h.puff(12, NUTS, { from, size: 1.1, speed: 0.16, along: new THREE.Vector3(dir.x * 0.5, 0.3, dir.z * 0.12) });
      h.spray('peanut', 12, { from, speed: [0.2, 0.7], up: 0.6, out: 0.2 }); s.gone += 0.16; s.shape();
    });
    return (t) => { s.open = spread(t); };
  },
  // Shreds go up like confetti, sail down slowly and stay hanging on the head as a wig.
  radish(h) {
    const { f } = h; h.sounds.hit('crisp'); h.shells();
    const s = h.stick({ lobes: [{ x: 0, y: 0, r: 0.045, w: 1.2, f }, ...round(6, 0.042, 0.022, f)], thick: 0.008, rag: 0.7 });
    const top = () => (h.guest ? h.guest.headPoint(new THREE.Vector3()).add(_a.set(0, 0.2, 0.02)) : h.spot(0.1));
    for (const b of h.spray('radish', 58, { speed: [0.1, 0.55], up: 2.3, out: 0.12, drag: 2.3, fall: 0.62, flutter: 5, spin: 12, cling: 0.85, bounce: 0.05, life: 4.4 })) b.size *= 1.35;
    h.when(0.05, () => h.spray('radish', 12, { from: top(), speed: [0.1, 0.5], up: 0.9, drag: 2.3, fall: 0.6, flutter: 5, cling: 0.9, bounce: 0.05, life: 4.4 }));
    return (t) => { s.open = spread(t); };
  },
  // Thin and shiny: it is at the chin before anybody can say so.
  chocolate(h) {
    const { f } = h; h.sounds.hit('wet'); h.shells(0.7, 0.4); h.runs = 2.6;
    const runs = trickle(8, f, 0.075, { w: [0.0055, 0.0095], far: [0.08, 0.165], from: [0.1, 0.55], slow: [0.5, 1.1] });
    const s = h.stick({ lobes: [{ x: 0, y: 0, r: 0.058, w: 1.4, f }, ...round(9, 0.066, 0.028, f)], runs, thick: 0.0075, rag: 0.12, grain: 0 });
    h.spray('chocolate~', 16, { speed: [0.7, 1.7], up: 0.6 }).forEach((b) => { b.stretch = true; b.size *= 0.8; });
    for (let i = 0; i < 9; i++) h.when(0.8 + i * 0.17, () => { const r = runs[i % runs.length], b = h.bits.add({ name: 'chocolate~', pos: s.top(r.x, r.y + r.len, _a).applyMatrix4(h.part.mesh.matrixWorld), vel: _b.set(0, -0.1, 0), size: 0.7 }); if (b) b.stretch = true; });
    return (t) => { s.open = spread(t); lengthen(runs, t); };
  },
  // Pearls are made of rubber: up and down on the head, on the ground, everywhere.
  bubbletea(h) {
    const { f } = h; h.sounds.hit('wet'); h.shells(0.9, 0.5); h.runs = 1.6;
    const runs = trickle(3, f, 0.04, { w: [0.007, 0.01], far: [0.03, 0.07], from: [0.2, 0.5], slow: [0.7, 1] });
    const s = h.stick({ lobes: [{ x: 0, y: 0, r: 0.056, w: 1.3, f }, ...round(7, 0.055, 0.025, f)], runs, thick: 0.007, rag: 0.15, grain: 0 });
    let heard = -1;
    const boing = () => { if (h.t - heard > 0.07) { heard = h.t; h.sounds.boing(rnd(0.8, 1.5)); } };
    for (const b of h.spray('bubbletea', 14, { speed: [0.25, 0.8], up: 1.7, out: 0.5, bounce: 0.86, life: 4 })) b.touch = boing;
    const crown = h.guest ? h.guest.headPoint(new THREE.Vector3()) : h.spot(0.1);
    // These keep coming down on the crown of the head.
    for (let i = 0; i < 6; i++) { const b = h.bits.add({ name: 'bubbletea', pos: _a.copy(crown).add(_b.set(rnd(-0.05, 0.05), 0.24 + i * 0.02, rnd(-0.03, 0.03))), vel: _b.set(rnd(-0.05, 0.05), 1.2 + i * 0.12, 0), size: 1.25, bounce: 0.9, life: 4, wait: 0.05 + i * 0.05 }); if (b) b.touch = boing; }
    for (let i = 0; i < 5; i++) { const a = i * 1.4, b = h.bits.add({ name: 'bubbletea', pos: s.top(Math.cos(a) * 0.028, Math.sin(a) * 0.028, _a).applyMatrix4(h.part.mesh.matrixWorld), vel: _b.set(0, 0, 0), size: 1.1, bounce: 0.85, life: 4.5 }); if (b) { h.bits.stick(b, h.part, 0.9 + i * 0.28); b.touch = boing; } }
    return (t) => { s.open = spread(t); lengthen(runs, t); };
  },
  // Marshmallow swells up like bubble gum until it bursts.
  oreo(h) {
    const { f } = h; h.sounds.hit('soft'); h.sounds.inflate(0.95); h.shells(0.7, 0.6);
    const b = bubble(), s = h.stick({ lobes: [{ x: 0, y: 0, r: 0.05, w: 1.3, f }, ...round(6, 0.046, 0.022, f)], thick: 0.008, rag: 0.25, wide: 0.17, up: 0.15, down: 0.18 });
    h.root.add(b); const prop = { dispose() { b.removeFromParent(); b.geometry.dispose(); } }; h.props.push(prop);
    h.spray('oreo', 7, { speed: [0.4, 1] });
    return (t) => {
      s.open = t < 1.1 ? spread(t) * 0.75 : 0.75 + 0.85 * smoothstep(t, 1.1, 1.18);
      if (t < 1.1) {
        const k = 0.018 + 0.088 * smoothstep(t, 0.08, 1.0) + 0.0022 * Math.sin(t * 38) * smoothstep(t, 0.5, 1);
        b.scale.set(k * 1.05, k * (1 - 0.05 * Math.sin(t * 19)), k); b.position.copy(h.spot(k * 0.82)); b.quaternion.setFromAxisAngle(UP, h.guest?.yaw ?? 0);
        // It grows upward where the glass is in the way.
        b.position.z = Math.min(b.position.z, Math.max(-0.436 - k, h.spot(k * 0.3, _a).z)); b.position.y += k * 0.25;
      } else if (h.props.includes(prop)) {
        const from = b.position.clone(); h.drop(prop); h.sounds.bang(); s.lobes.push(...round(9, 0.075, 0.026, f)); s._dye(); h.runs = 1.6;
        h.spray('fluff', 30, { from, speed: [0.5, 1.7], up: 0.6, wide: 0.08, drag: 2.2, fall: 0.35, flutter: 2, cling: 0.35, bounce: 0.1, life: 2.6 }); h.spray('oreo', 12, { from, speed: [0.5, 1.4] }); h.spray('oreo:1', 26, { from, speed: [0.5, 1.6] }); h.puff(8, WHITE, { from, size: 1.3, speed: 0.25 });
      }
    };
  },
  // The cake goes off on a string of cheese, and the string brings it back. Twice.
  cheesepotato(h) {
    const { f } = h; h.sounds.hit('sticky'); h.runs = 0.6;
    const [disc, other] = h.crusts(), s = h.stick({ lobes: [{ x: 0, y: 0, r: 0.062, w: 1.3, f }, ...round(8, 0.056, 0.026, f)], thick: 0.01, rag: 0.4 });
    if (other) h.fling(other, _a.set(rnd(-0.7, 0.7), 0.6, 0).clone());
    h.spray('cheesepotato', 16, { speed: [0.3, 1] }); h.spray('cheesepotato~', 7);
    if (!disc) return (t) => { s.open = spread(t); };
    const cords = new Cords(h.root, 5, { tint: '#f5a21c', rough: 0.24 }); h.props.push(cords);
    const away = h.aside, legs = [[0.06, 0.86, 0.36], [0.9, 1.5, 0.24], [1.54, 1.94, 0.13]], q = new THREE.Quaternion(), was = new THREE.Vector3(); let gone = null;
    legs.forEach(([, e], i) => h.when(e, () => { h.sounds.bonk(1 + i * 0.12); h.spray('crumb', 5, { speed: [0.2, 0.6] }); h.spray('cheesepotato', 4); }));
    return (t) => {
      s.open = spread(t);
      const leg = legs.find(([a, e]) => t < e) ?? null, k = leg ? clamp((t - leg[0]) / (leg[1] - leg[0]), 0, 1) : 0, far = leg ? leg[2] * Math.sin(k * Math.PI) ** 0.8 : 0;
      if (!gone) {
        const from = h.spot(0.022), to = from.clone().add(_a.set(away * far * 0.62, far * 0.78, 0.02 * far));
        was.copy(to);
        q.setFromUnitVectors(UP, h.way().negate()).premultiply(_q.setFromAxisAngle(_a.set(0, 0, 1), -away * far * 9)); disc.object.quaternion.copy(q); disc.object.position.copy(to).sub(_a.copy(disc.mid).applyQuaternion(q)); behindGlass(disc.object, disc.points);
        if (t > 1.94) { gone = to.clone(); h.fling(disc, new THREE.Vector3(away * 0.5, 0.7, 0)); }
      }
      const back = gone ? clamp((t - 1.94) / 0.2, 0, 1) : 0;
      for (let i = 0; i < 5; i++) { const a = i * 1.257, x = Math.cos(a) * 0.018, y = Math.sin(a) * 0.018; s.top(x * 1.4, y * 1.4, _a).applyMatrix4(h.part.mesh.matrixWorld); _b.set(x, -0.004, y).applyQuaternion(q).add(gone ?? was); _b.lerp(_a, back * 0.97); cords.set(i, _a, _b, 0.0055 * (1 - 0.6 * back), 0.012 * (1 - Math.min(1, far * 5))); }
      if (back >= 1 && h.props.includes(cords)) h.drop(cords);
    };
  },
  // Somebody was still in that salad, and has got hold of a nose.
  lobster(h) {
    const { f } = h; h.sounds.hit('wet'); h.shells(0.8, 0.5); h.runs = 1;
    const s = h.stick({ lobes: [{ x: 0, y: 0, r: 0.058, w: 1.2, f }, ...round(8, 0.056, 0.025, f)], thick: 0.0085, rag: 0.25 });
    h.spray('lobster', 11, { speed: [0.4, 1.2], up: 0.8 }); h.spray('lobster:1', 16, { speed: [0.4, 1.2], up: 0.8 }); h.spray('lobster~', 8);
    const l = lobster(), K = 1.55; h.root.add(l.root); h.props.push(l); l.root.scale.setScalar(K); 
    // All the way it curls: halfway the tail sticks out further than at either end.
    const points = [-0.2, 0, 0.2, 0.4, 0.6, 0.8].flatMap((wag) => [-1, 0, 1].flatMap((kick) => { l.pose(0, wag, kick); return outline(l.root); }));
    const nose = h.head && h.n.z > 0.45 ? h.part.along(_a.set(0, -0.12, 1).normalize(), new THREE.Vector3(), null).clone() : h.at.clone(), off = nose.clone().sub(h.part.middle).normalize(); let free = false;
    h.when(0.3, () => h.sounds.snap());
    return (t, dt) => {
      s.open = spread(t);
      if (!free) {
        // Jumps from the splat to the nose, then hangs on and swings behind the shaking head.
        const k = smoothstep(t, 0.12, 0.3), at = _a.copy(h.at).lerp(nose, k).addScaledVector(off, 0.012 + 0.05 * Math.sin(k * Math.PI)).applyMatrix4(h.part.mesh.matrixWorld);
        const swing = t > 0.3 ? clamp((h.guest?.hurt?.now.look ?? 0) * -2.2, -1, 1) : 0; h.lag = lerp(h.lag ?? 0, swing, 1 - Math.exp(-dt * 14));
        l.root.position.copy(at); l.root.rotation.set(-0.35, (h.guest?.yaw ?? 0) + Math.atan2(off.x, off.z), h.lag, 'YXZ');
        behindGlass(l.root, points);
        l.pose(smoothstep(t, 0.24, 0.32), 0.25 + 0.3 * Math.sin(t * 31), Math.sin(t * 26));
        if (t > 1.5) {
          free = true; h.sounds.pop(); const side = h.lag > 0 ? 1 : -1;
          h.bits.add({ object: l.root, points, mid: new THREE.Vector3(0, -0.035, 0.015), pos: at.clone().add(_b.set(0, -0.035 * K, 0.01)), vel: new THREE.Vector3(side * 0.9, 1.7, -0.1), size: K, spin: 13, bounce: 0.45, life: 2.8, lies: new THREE.Vector3(0, 0, 1), q: l.root.quaternion.clone(), done: () => h.drop(l) });
        }
      } else l.pose(0.2, 0.3 + 0.5 * Math.sin(t * 24), Math.sin(t * 30));
    };
  },
  // Every filling at once in a wheel of colours, and the pieces go round the head like stars.
  mixed(h) {
    h.sounds.hit('wet'); h.sounds.dizzy(); h.shells(0.8, 0.7);
    const fs = h.flavors.map((id) => FLAVOR_INDEX[id]), n = Math.max(6, fs.length * 2), s = h.stick({ lobes: [{ x: 0, y: 0, r: 0.045, w: 1.1, f: fs[0] }, ...Array.from({ length: n }, (_, i) => { const a = i / n * Math.PI * 2; return { x: Math.cos(a) * 0.056, y: Math.sin(a) * 0.056, r: 0.036, w: 1.2, f: fs[i % fs.length] }; }), ...Array.from({ length: n }, (_, i) => { const a = i / n * Math.PI * 2 + 0.35; return { x: Math.cos(a) * 0.092, y: Math.sin(a) * 0.092, r: 0.02, w: 1, f: fs[i % fs.length] }; })], thick: 0.0095, rag: 0.2 });
    h.flavors.forEach((id) => h.spray(id, Math.ceil(26 / h.flavors.length), { speed: [0.8, 1.5], up: 0.5, out: 0.4 }));
    const ring = Array.from({ length: 10 }, (_, i) => h.bits.add({ name: i % 2 ? 'star' : h.flavors[(i >> 1) % h.flavors.length] + (i % 4 ? '' : '~'), pos: h.spot(0.02), vel: _a.set(0, 0, 0), size: i % 2 ? 1.1 : 1.3, life: 5, spin: 8 })).filter(Boolean);
    for (const b of ring) b.fall = 0;
    return (t, dt) => {
      s.open = spread(t);
      if (!h.guest || t > 2.45) { if (!h.freed) { h.freed = true; for (const b of ring) { b.fall = 1; b.life = b.t + 1.6; } } return; }
      const c = h.guest.headPoint(_a), wide = h.guest.wide + 0.035, k = smoothstep(t, 0.05, 0.4);
      ring.forEach((b, i) => { const a = i / ring.length * Math.PI * 2 + t * 5.4, x = c.x + Math.cos(a) * wide, y = c.y + 0.13 + 0.03 * Math.sin(a + t * 3), z = Math.min(c.z + Math.sin(a) * wide * 0.8, -0.45); _b.set(x, y, z); b.vel.subVectors(_b, b.pos).multiplyScalar(k * 12); if (dt * 12 > 1) b.vel.multiplyScalar(1 / (dt * 12)); });
    };
  },
  // Nothing in it: it knocks on the head, hops up and knocks again.
  empty(h) {
    h.sounds.bonk(1); h.stay = 0;
    const cs = h.crusts(), crown = () => (h.guest ? h.guest.headPoint(new THREE.Vector3()).add(new THREE.Vector3(0, h.guest.crown, 0)) : h.spot(0.06));
    h.spray('star', 9, { speed: [0.7, 1.3], up: 0.4, life: 0.55, fall: 0.3 }); h.spray('crumb', 8);
    h.when(0.78, () => { if (!h.guest) return; h.sounds.bonk(1.25); h.spray('star', 7, { from: crown(), speed: [0.5, 1], up: 0.5, life: 0.5, fall: 0.3 }); });
    const from = cs.map((c) => c.mid.clone().applyMatrix4(c.object.matrixWorld)), q0 = cs.map((c) => c.object.quaternion.clone()); let free = !h.guest;
    if (free) h.shells(0.5, 0.9);
    return (t) => {
      if (free) return;
      cs.forEach((c, i) => {
        if (i && !c.off) { c.off = true; h.fling(c, new THREE.Vector3(rnd(0.5, 0.9) * h.aside, 1.2, -0.1), { bounce: 0.5 }); return; }
        if (i) return;
        const k = clamp(t / 0.78, 0, 1), to = crown(); to.y += c.half + 0.002;
        const p = from[0].clone().lerp(to, k); p.y += 0.22 * 4 * k * (1 - k); p.z = Math.min(p.z, Math.max(-0.47, from[0].z));
        c.object.quaternion.copy(q0[0]).slerp(_q.identity(), smoothstep(k, 0.6, 1)).premultiply(_q.setFromAxisAngle(_a.set(1, 0, 0), k * Math.PI * 4)); c.object.position.copy(p).sub(_a.copy(c.mid).applyQuaternion(c.object.quaternion)); behindGlass(c.object, c.points);
        if (k >= 1) { free = true; h.fling(c, new THREE.Vector3(h.aside * 0.55, 1.15, -0.05), { bounce: 0.5 }); }
      });
      if (!cs.length) free = true;
    };
  },
  // Goes off in a cloud of coal dust and leaves two eyes in a black face.
  burnt(h) {
    h.sounds.hit('ash'); h.stay = 5.2;
    const s = h.stick({ lobes: [{ x: 0, y: 0, r: 0.15, w: 1.5, f: 0 }, ...round(12, 0.12, 0.05, 0)], thick: 0.0024, rag: 0.75, grain: 0.5, wide: 0.17, up: 0.15, down: 0.18, tint: SOOT });
    h.puff(26, COAL, { size: 2, speed: 0.3 }); h.spray('ash', 46, { speed: [0.3, 1.3], up: 0.5, life: 2 });
    for (const c of h.crusts()) c.object.removeFromParent();
    const mouth = () => (h.head ? h.guest.headPoint(new THREE.Vector3()).add(new THREE.Vector3(0, -0.06, 0.2).applyAxisAngle(UP, h.guest.yaw)) : h.spot(0.03));
    for (const t of [1.04, 1.48]) h.when(t, () => { h.sounds.cough(); h.puff(7, COAL, { from: mouth(), size: 0.7, speed: 0.05, along: new THREE.Vector3(0, 0.22, 0.06) }); });
    return (t) => { s.open = spread(t); };
  },
  // Not a cake yet: it lands like a pancake, clings, and slips down in strings.
  raw(h) {
    const { f } = h; h.sounds.hit('sticky'); h.runs = 3.4;
    const runs = trickle(6, f, 0.07, { w: [0.008, 0.013], far: [0.06, 0.14], from: [0.3, 1], slow: [0.8, 1.6] });
    const s = h.stick({ lobes: [{ x: 0, y: 0, r: 0.13, w: 1.7, f }, ...round(10, 0.1, 0.034, f)], runs, thick: 0.0095, rag: 0.1, grain: 0, tint: BATTER });
    h.spray('batter', 18, { speed: [0.5, 1.3], up: 0.4 }).forEach((b) => { b.stretch = true; });
    for (let i = 0; i < 8; i++) h.when(0.9 + i * 0.26, () => { const r = runs[i % runs.length], b = h.bits.add({ name: 'batter', pos: s.top(r.x, r.y + r.len + s.slide, _a).applyMatrix4(h.part.mesh.matrixWorld), vel: _b.set(0, -0.05, 0), size: 0.9 }); if (b) b.stretch = true; });
    const [disc, other] = h.crusts(); if (other) h.fling(other, new THREE.Vector3(rnd(-0.5, 0.5), 0.4, 0));
    const q = new THREE.Quaternion(); let off = !disc;
    return (t) => {
      s.open = spread(t); s.slide = 0.06 * smoothstep(t, 0.7, 3.2); lengthen(runs, t);
      if (off) return;
      // The limp shell slides down the face, then drops off the chin.
      const slid = 0.075 * smoothstep(t, 0.35, 1.5) ** 1.6, p = s.top(0, slid, _a).clone();
      const w = p.clone().sub(h.part.middle).normalize().transformDirection(h.part.mesh.matrixWorld); p.applyMatrix4(h.part.mesh.matrixWorld).addScaledVector(w, disc.half * 0.9 + 0.002);
      q.setFromUnitVectors(UP, _b.copy(w).negate()); disc.object.quaternion.copy(q); disc.object.position.copy(p).sub(_a.copy(disc.mid).applyQuaternion(q)); behindGlass(disc.object, disc.points);
      if (t > 1.5) { off = true; h.sounds.plop(); h.fling(disc, w.multiplyScalar(0.15).setY(-0.1), { spin: 4 }); }
    };
  },
};
export const KINDS_OF_HIT = Object.keys(RECIPES);

// Which of them a cake is, by what is on the plate (see lookAt in src/service/orders.js).
export function hitKind({ shells, doneness, flavors, ml }, { raw, burnt }) {
  if (shells.length && (doneness >= burnt || shells.some((s) => s.done >= burnt))) return 'burnt';
  if (shells.length && (doneness < raw || shells.some((s) => s.done < raw))) return 'raw';
  if (ml <= 1) return 'empty';
  const list = Object.entries(flavors).sort((a, b) => b[1] - a[1]);
  return list.length > 1 && list[1][1] / ml > 0.2 ? 'mixed' : list[0][0];
}
