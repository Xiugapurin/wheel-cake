import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LAYOUT } from '../layout.js';
import { Bits, level, rnd } from '../throw/bits.js';
import { TOSS } from './customer.js';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const GLASS = LAYOUT.guard, BAG = LAYOUT.bag, WALK = LAYOUT.platform;
const SHOWN = 0.2, FLY = 0.66, FALL = 0.42;   // seconds until the purse is out of the pocket, over the glass, or down to the feet
const OPEN = 0.2, GONE = 0.35;       // between landing and the first coin, and for shrinking away
const LIE = 0.9;                     // and for which a bag without a purse stays on the ground
const UP = 0.12, ACROSS = 0.62;      // share of the way over the glass at which it sets off across, and has got there
const LET = 0.05;                    // seconds the paws take to open round a bag
const PULL = 7;                      // m/s², a little slower than real, so the eye can follow
const REACH = 0.6;                   // how far beside the coin tray one can still throw into it
const WIDE = 0.052, HIGH = 0.046, DEEP = 0.035;
const SPRAY = 0.6;                   // seconds in which coins come off somebody who empties their purse
const _v = new THREE.Vector3(), _h = new THREE.Vector3();

// A purse with a clasp, standing on its bottom.
function purse() {
  const g = new THREE.Group(), belly = new THREE.SphereGeometry(1, 28, 18), p = belly.attributes.position; g.name = 'purse';
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), fold = 1 + 0.035 * Math.cos(Math.atan2(p.getZ(i), x) * 14) * smoothstep(y, -0.2, 0.7), up = 1 - 0.45 * smoothstep(y, 0.1, 1);
    p.setXYZ(i, x * WIDE * fold, Math.max(-0.88, y) * HIGH + 0.88 * HIGH, p.getZ(i) * DEEP * up * fold);
  }
  belly.computeVertexNormals();
  const top = HIGH * 1.42, metal = [new THREE.TorusGeometry(WIDE * 0.72, 0.0036, 10, 26, Math.PI).scale(1, 0.62, 1.5).translate(0, top - 0.004, 0), ...[-1, 1].map((s) => new THREE.SphereGeometry(0.0066, 12, 9).translate(s * 0.0058, top + WIDE * 0.72 * 0.62 + 0.0035, s * 0.003))], clasp = mergeGeometries(metal);
  for (const m of metal) m.dispose();
  for (const [geo, look] of [[belly, { color: 0xb5262b, roughness: 0.72 }], [clasp, { color: 0xd8b04c, metalness: 0.7, roughness: 0.3 }]]) { const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial(look)); m.castShadow = m.receiveShadow = true; g.add(m); }
  return g;
}

// What somebody who is chased off leaves behind: the purse, tossed over the glass or down at their
// feet, the bag they were holding, and the coins that go from there to the player.
export class Loot {
  constructor({ scene, coins, sounds, send, there }) {
    Object.assign(this, { scene, coins, sounds, send, there });
    this.drops = []; this.root = new THREE.Group(); this.root.name = 'loot';
    this.bits = new Bits(this.root);
  }
  get active() { return this.drops.length > 0 || this.bits.busy; }
  // `guest` gives up `amount` coins, in a purse if there are any, and lets go of `bag`, if there is one; `emptied` is called once that is out of the way.
  drop(guest, amount, bag, emptied) {
    if (!this.root.parent) this.scene.add(this.root);
    const mesh = amount ? purse() : null; if (mesh) { mesh.visible = false; this.root.add(mesh); }
    this.drops.push({ guest, amount, mesh, t: 0, spin: Math.random() < 0.5 ? 1 : -1, bag: bag && { group: bag.group, emptied, t: 0, from: null }, from: null, down: Infinity, end: Infinity, shed: 0, coins: amount && clamp(Math.round(26 + amount * 0.25), 28, 48) });
  }
  // Down on the ground in front of them, `ahead` of the middle of their body and `aside`.
  _before(guest, ahead, aside, half, out) {
    const { position: p } = guest.group, s = Math.sin(guest.yaw), c = Math.cos(guest.yaw);
    out.set(p.x + s * ahead + c * aside, 0, p.z + c * ahead - s * aside);
    if (p.x > WALK.xMin) out.z = Math.min(out.z, WALK.zMax - half);
    return out.setY(level(out.x, out.z));
  }
  // On the open paw, beside the cheek and behind the glass.
  _paw(guest, out) {
    guest.handPoint(out); out.y += HIGH - 0.004;
    guest.group.worldToLocal(out); guest.body.push(out, WIDE); guest.group.localToWorld(out);
    const { o } = guest.head; o.worldToLocal(out); guest.skull.push(out, WIDE + 0.014); o.localToWorld(out);
    for (const [at, r] of guest.earlobes()) { const off = out.distanceTo(at), room = r + WIDE; if (off < room) out.add(at.sub(out).multiplyScalar(1 - room / off)); }
    out.y -= HIGH; out.z = Math.min(out.z, GLASS.far - WIDE - 0.012);
    return out;
  }
  _purse(d, was) {
    const { mesh, guest, t } = d;
    if (t < TOSS) {
      const k = smoothstep(t, SHOWN * 0.6, SHOWN * 1.5);
      mesh.visible = k > 0; mesh.scale.setScalar(Math.max(0.01, k)); this._paw(guest, mesh.position); mesh.rotation.set(0, 0, 0.12 * Math.sin(t * 40));
      return;
    }
    if (!d.from) {
      const [x, y, z] = LAYOUT.coins; d.from = this._paw(guest, new THREE.Vector3());
      d.over = Math.abs(d.from.x - x) < REACH; d.last = d.over ? FLY : FALL;
      d.to = d.over ? new THREE.Vector3(x, y + 0.004, z) : this._before(guest, guest.front + 0.13, -0.16, DEEP + 0.01, new THREE.Vector3());
      d.down = TOSS + d.last; mesh.visible = true; this.sounds.whoosh();
    }
    const k = clamp((t - TOSS) / d.last, 0, 1), since = t - d.down;
    // Over the glass it goes up first and is across before it comes down; to the feet, forward first.
    const e = d.over ? smoothstep(k, UP, ACROSS) : 1 - (1 - k) ** 2.4, high = d.over ? Math.max(0.3, (GLASS.yTop + 0.05 - lerp(d.from.y, d.to.y, ACROSS)) / (ACROSS * (1 - ACROSS))) : 0.45;
    mesh.position.lerpVectors(d.from, d.to, e).setY(lerp(d.from.y, d.to.y, k) + high * k * (1 - k));
    // Once round on the way, and upright when it lands.
    mesh.rotation.set(d.over ? k * Math.PI * 2 : 0, d.spin * k * 0.5, d.over ? 0 : -d.spin * k * Math.PI * 2);
    if (d.over || k < 1) { _v.set(0, HIGH, 0); mesh.position.add(_h.copy(_v)).sub(_v.applyEuler(mesh.rotation)); }
    const flat = since > 0 ? 0.3 * Math.exp(-since * 9) * Math.cos(since * 24) : 0, left = 1 - smoothstep(t, d.end, d.end + GONE);
    mesh.scale.set((1 + flat * 0.5) * left, Math.max(0.01, (1 - flat) * left), (1 + flat * 0.5) * left);
    if (was < d.down && t >= d.down) {
      this.sounds.purse();
      d.end = d.down + OPEN + this.coins.spill(d.amount, mesh.position.clone().setY(mesh.position.y + HIGH * 1.7), OPEN, this.send) + 0.1;
    }
  }
  // Coins fly off their sides, for show: what the player gets comes out of the purse.
  _spray(d) {
    const { guest } = d, { mesh, middle } = guest.skin.body, due = d.coins * (1 - (1 - Math.min(1, d.t / SPRAY)) ** 2);
    for (; d.shed < Math.round(due); d.shed++) {
      // Neither in front of the belly, where the glass is, nor where the belly hides them.
      const side = d.shed % 2 ? 1 : -1, a = side * rnd(1.1, 1.7), up = rnd(0.2, 0.75), out = rnd(0.08, 0.5);
      _h.set(Math.sin(a) * Math.cos(up), Math.sin(up), Math.cos(a) * Math.cos(up)); guest.skin.body.along(_h, _v, null);
      mesh.localToWorld(_v); _h.subVectors(_v, mesh.localToWorld(_h.copy(middle))).normalize();
      const at = _v.clone().addScaledVector(_h, 0.03), l = Math.hypot(_h.x, _h.z) || 1;
      this.bits.add({ name: 'coin', pos: at, vel: _h.set(_h.x / l * out, rnd(1.3, 2.2), _h.z / l * out), spin: 16, bounce: 0.42, life: 3 });
    }
  }
  // What they have let go of, for coins to fall beside.
  _heap() {
    const out = [];
    for (const { bag, mesh } of this.drops) {
      if (bag?.from) for (const x of [-0.035, 0.035]) for (const y of [0.045, 0.1]) out.push([bag.group.localToWorld(new THREE.Vector3(x, y, 0)), 0.055 * bag.group.scale.x]);
      if (mesh?.visible) out.push([mesh.localToWorld(new THREE.Vector3(0, HIGH * 0.9, 0)), WIDE * mesh.scale.x]);
    }
    return out;
  }
  _bag(d) {
    const b = d.bag, g = b.group, { guest } = d;
    if (!b.from) {
      if (d.t < LET) return;
      guest.holding = false; this.root.attach(g); b.from = g.position.clone(); b.q = g.quaternion.clone(); b.at = d.t;
      b.to = this._before(guest, guest.front + BAG.d * 0.56 + 0.03, 0, BAG.d / 2 + 0.006, new THREE.Vector3());
      b.last = Math.sqrt(2 * Math.max(0.02, b.from.y - b.to.y) / PULL); b.turn = new THREE.Quaternion().setFromAxisAngle(_v.set(0, 1, 0), guest.yaw);
      this.sounds.rustle();
    }
    const t = d.t - b.at, k = Math.min(1, t / b.last), since = t - b.last, e = smoothstep(k, 0, 1);
    g.position.set(b.from.x + (b.to.x - b.from.x) * e, b.from.y + (b.to.y - b.from.y) * k * k, b.from.z + (b.to.z - b.from.z) * e);
    g.quaternion.slerpQuaternions(b.q, b.turn, k);
    if (since > 0 && !b.down) { b.down = true; this.sounds.thud(); if (!d.mesh) d.end = d.t + LIE; }
    const flat = since > 0 ? 0.16 * Math.exp(-since * 8) * Math.cos(since * 20) : 0, left = 1 - smoothstep(d.t, d.end, d.end + GONE);
    g.scale.set((1 + flat * 0.4) * left, Math.max(0.01, (1 - flat) * left), (1 + flat * 0.4) * left);
  }
  update(dt) {
    if (!this.active) return;
    this.drops = this.drops.filter((d) => {
      const was = d.t; d.t += dt;
      if (d.mesh) { this._purse(d, was); this._spray(d); } if (d.bag) this._bag(d);
      if (d.t < d.end + GONE) return true;
      d.mesh?.removeFromParent(); for (const m of d.mesh?.children ?? []) { m.geometry.dispose(); m.material.dispose(); }
      if (d.bag) { d.bag.group.scale.setScalar(1); d.bag.emptied(); }
      return false;
    });
    if (this.bits.busy) { const guest = this.there(); this.root.updateMatrixWorld(true); this.bits.update(dt, guest ? [...Object.values(guest.skin), ...guest.boots] : [], [...guest?.limbs(true) ?? [], ...this._heap()]); }
    if (!this.active) this.root.removeFromParent();
  }
}
