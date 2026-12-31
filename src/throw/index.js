import * as THREE from 'three';
import { LAYOUT } from '../layout.js';
import { SERVICE } from '../service/config.js';
import { lookAt } from '../service/orders.js';
import { Bits, level } from './bits.js';
import { Hit, hitKind } from './effects.js';
import { HIGH, Lob, lowest } from './path.js';
import { floorSkin } from './skin.js';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const UP = new THREE.Vector3(0, 1, 0);
// Where a cake in hand may be: over the grill, clear of the lamp and of the posts.
const HAND = { x: [-0.68, 0.3], y: [1.17, 1.54], z: 0.13, near: -0.1 };
const BELOW = 0.26;                  // how far under the pointer it is held (half screens), so that it does not hide its target
const NEARLY = 0.05;                 // the hand has got to where the pointer is (m)
const WIND = 0.11;                   // seconds an arm swings back
const SNAP = { mouse: 26, touch: 52 };   // px beside a customer that still count as on them
const FAR = 4.4;                     // how far from the stall a miss may land
const _m = new THREE.Matrix4(), _turn = new THREE.Quaternion(), _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion(), _n = new THREE.Vector3(), _o = new THREE.Vector3(), _d = new THREE.Vector3();

// A cake in hand, those in the air, and what is left of them. All of it is made when it is needed
// and let go of afterwards: nobody who never throws anything pays for it.
export class Throws {
  constructor(service) {
    this.service = service; this.cake = null; this.air = []; this.hits = [];
    this.root = new THREE.Group(); this.root.name = 'throws';
    this.bits = new Bits(this.root);
    this.hand = new THREE.Vector3(); this.goal = new THREE.Vector3(); this.due = null; this.aim = null; this.thrown = 0; this.landed = [];
  }
  get game() { return this.service.game; }
  get sounds() { return this.service.sounds; }
  // Something of it can be seen moving.
  get active() { return !!this.cake || this.air.length > 0 || this.hits.length > 0 || this.bits.busy; }
  get guest() { return this.service.guest; }

  // ---------- in hand ----------
  get can() { const g = this.game; return !g.tool && g.mode === 'grill' && !g.away; }
  // Takes a cake from the display tray into the hand.
  take(cake) {
    const g = this.game, at = g.tray.indexOf(cake);
    if (at < 0 || cake.moving) return;
    g.tray.splice(at, 1); g._settleTray();
    if (!this.root.parent) this.service.scene.add(this.root);
    this.bits.warm(this.service.prepare);
    this.was = { x: cake.x, y: cake.y, z: cake.z }; this.cake = cake; this.since = 0; this.due = null; this.hand.copy(cake.group.position); this.from = cake.group.position.clone(); this.q0 = cake.group.quaternion.clone();
    g.selectTool('cake'); this.sounds.rustle();
    g.touch?.throwing();
  }
  // The one put down last, for a hand that is not particular.
  next() { const c = this.can && [...this.game.tray].reverse().find((c) => !c.moving); if (c) { this.service.pop.close(); this.take(c); } return !!c; }
  putBack() {
    const c = this.cake, g = this.game; if (!c) return;
    this.cake = null; this.aim = null; this.due = null;
    const { x, y, z } = this.was;
    g._fly(c, Math.abs((g._supportAt(c, x, z) ?? Infinity) - y) < 1e-4 ? this.was : null);
  }

  // ---------- aiming ----------
  // Moves a point on a skin up to where a cake can get at it over the glass; null if it cannot.
  _reach(part, at, r) {
    const p = part.mesh.localToWorld(_w.copy(at)), low = lowest(this.hand, p.x, p.z, r);
    if (p.y >= low) return at;
    const inv = new THREE.Matrix4().copy(part.mesh.matrixWorld).invert(), mid = _n.copy(part.middle).applyMatrix4(part.mesh.matrixWorld).clone(), d = _d.set(0, 0, -1).transformDirection(inv).clone();
    for (let x = p.x, i = 0; i < 6; i++, x = lerp(x, mid.x, 0.3)) for (const y of [low + 0.004, low + 0.03]) { const hit = part.meet(_o.set(x, y, mid.z + 0.6).applyMatrix4(inv), d, new THREE.Vector3(), null); if (hit && part.mesh.localToWorld(_w.copy(hit)).y >= lowest(this.hand, _w.x, _w.z, r) - 0.004) return hit; }
    return null;
  }
  // What the ray of the pointer means: { guest, part, at } on a customer, or { point } anywhere else.
  _target(ray, snap) {
    const guest = this.guest, r = this.size(this.cake), { origin: o, direction: d } = ray.ray;
    if (guest) {
      let best = null, far = Infinity;
      for (const part of Object.values(guest.skin)) {
        const inv = new THREE.Matrix4().copy(part.mesh.matrixWorld).invert(), a = o.clone().applyMatrix4(inv), b = d.clone().transformDirection(inv), hit = part.meet(a, b, new THREE.Vector3(), null);
        if (hit) { const l = part.mesh.localToWorld(_w.copy(hit)).distanceTo(o); if (l < far) { far = l; best = { part, at: hit }; } }
      }
      if (!best) for (const part of Object.values(guest.skin)) {
        // Close beside them: the nearest point of the skin.
        const mid = _n.copy(part.middle).applyMatrix4(part.mesh.matrixWorld), near = ray.ray.closestPointToPoint(mid, new THREE.Vector3()), at = part.along(_v.copy(near).applyMatrix4(new THREE.Matrix4().copy(part.mesh.matrixWorld).invert()).sub(part.middle).normalize(), new THREE.Vector3(), null), on = part.mesh.localToWorld(_w.copy(at));
        const p = this.game.worldScreen(near.x, near.y, near.z), q = this.game.worldScreen(on.x, on.y, on.z), off = Math.hypot(p.x - q.x, p.y - q.y);
        if (off < snap && off < far) { far = off; best = { part, at }; }
      }
      if (best) {
        // A belly down behind the glass is out of reach: then it is the chin.
        for (const [part, at] of [[best.part, best.at], [guest.skin.head, new THREE.Vector3(best.at.x * 0.6, -0.08, 0.14)]]) { const hit = this._reach(part, at, r); if (hit) return { guest, part, at: hit.clone() }; }
      }
    }
    // Down on the ground out there, or up against whatever stands in the way.
    const hit = this._street(ray), p = hit ?? o.clone().addScaledVector(d, 6);
    p.z = Math.min(p.z, -0.62); _v.subVectors(p, this.hand); const short = _v.length() > FAR; if (short) p.copy(this.hand).addScaledVector(_v, FAR / _v.length());
    p.x = clamp(p.x, this.hand.x - 4, this.hand.x + 2.2);
    if (Math.abs(p.z - LAYOUT.kerb.z) < 0.05) p.z = LAYOUT.kerb.z - 0.05;   // on the kerb rather than half over its edge
    if (!hit || short || p.y < level(p.x, p.z) + 0.02) p.y = level(p.x, p.z);
    // What lies too close behind the glass is overshot a little.
    for (let i = 0; i < 60 && lowest(this.hand, p.x, p.z, r, HIGH) > p.y; i++) { p.z -= 0.05; p.y = level(p.x, p.z); }
    return { point: p };
  }
  // The first thing beyond the glass that the ray meets.
  _street(ray) {
    const { origin: o, direction: d } = ray.ray, k = (LAYOUT.guard.far - 0.1 - o.z) / d.z;
    if (d.z >= -1e-3) return null;
    const f = this._far ??= new THREE.Raycaster(); f.set(o.clone().addScaledVector(d, Math.max(0, k)), d); f.far = 9;
    const skip = new Set([this.root, this.game.dyn, ...this.service.movable, this.game.steam.points]);
    const list = this.service.scene.children.filter((c) => !skip.has(c));
    return f.intersectObjects(list, true).find((h) => h.object.visible && h.object.material?.visible !== false && !h.object.material?.transparent)?.point ?? null;
  }
  size(c) { return Math.max(0.036, Math.hypot(c.r, c.h / 2)); }

  // Throws what is in hand at whatever is under the pointer; a click on the tray puts it back.
  fire(ray, picked) {
    const c = this.cake, g = this.game;
    if (!c) return false;
    if (picked?.tray || picked?.trayItem) { g.selectTool(null); return true; }
    const aim = this._target(ray, g.touch ? SNAP.touch : SNAP.mouse);
    // The hand trails the pointer. Let go of on the way there, a cake meant to go past somebody would
    // cross in front of them and hit them after all.
    if (!aim.guest && !g.touch && this.hand.distanceTo(this._place(g.ndc.x, g.ndc.y - BELOW)) > NEARLY) { this.due = { ray: { ray: ray.ray.clone() }, x: g.ndc.x, y: g.ndc.y - BELOW }; return true; }
    return this._launch(ray, aim);
  }
  _launch(ray, aim = this._target(ray, this.game.touch ? SNAP.touch : SNAP.mouse)) {
    const c = this.cake, from = c.group.position.clone(), half = c.h / 2;
    this.cake = null; this.due = null; this.game.tool = null;
    const mid = this._mid(c, new THREE.Vector3()), far = mid.distanceTo(aim.point ?? aim.part.mesh.localToWorld(_w.copy(aim.at)));
    this.air.push({ cake: c, aim, was: aim.guest ? aim.part.mesh.localToWorld(aim.at.clone()) : null, half, r: this.size(c), from, mid, q0: c.group.quaternion.clone(), t: 0, lob: null, last: clamp(0.3 + 0.17 * far, 0.42, 1), spin: lookAt(c).ml > 1 ? 1 : 2 });
    this.thrown++; this.sounds.whoosh();
    return true;
  }
  _mid(c, out) { return out.set(0, c.h / 2, 0).applyQuaternion(c.group.quaternion).add(c.group.position); }
  _pose(c, mid, q) { c.group.quaternion.copy(q); c.group.position.copy(mid).sub(_v.set(0, c.h / 2, 0).applyQuaternion(q)); c.group.updateMatrixWorld(); }

  // Where the hand belongs for a point of the screen.
  _place(x, y) {
    const g = this.game, t = g.touch, ray = this._ray ??= new THREE.Raycaster();
    ray.setFromCamera(_w.set(x, y, 0), g.camera);
    const { origin: o, direction: d } = ray.ray, p = this.goal; let k = (HAND.z - o.z) / d.z;
    // Seen from close above, as on a phone, that would be too high: further out along the same line it is not.
    if (t && d.y < 0 && o.y + d.y * k > HAND.y[1]) k = Math.min((HAND.y[1] - o.y) / d.y, (HAND.near - o.z) / d.z);
    if (k > 0) p.copy(o).addScaledVector(d, k); else p.set(0.1, 1.3, HAND.z);
    return p.set(clamp(p.x, ...HAND.x), clamp(p.y, ...HAND.y), Math.min(p.z, HAND.z));
  }
  // Follows the pointer, a little below it.
  _hold(dt) {
    const c = this.cake, g = this.game, t = g.touch, { due } = this;
    this.since += dt;
    if (g.away) { this.due = null; return; }
    const p = due ? this._place(due.x, due.y) : t && !t.one ? this._place(t.home.x, t.home.y) : this._place(g.ndc.x, g.ndc.y - BELOW);
    // Up from the tray, and only then across.
    const rise = smoothstep(this.since, 0, 0.3), s = 1 - Math.exp(-dt * (10 + 14 * rise));
    this.hand.x += (p.x - this.hand.x) * s * (0.25 + 0.75 * rise); this.hand.y += (Math.max(p.y, HAND.y[0]) - this.hand.y) * s; this.hand.z += (p.z - this.hand.z) * s * (0.25 + 0.75 * rise);
    _q.setFromAxisAngle(_n.set(1, 0, 0), 0.5).multiply(_turn.setFromAxisAngle(UP, g.time * 0.6));
    c.group.quaternion.slerp(_q, 1 - Math.exp(-dt * 9)); c.group.position.copy(this.hand).sub(_v.set(0, c.h / 2, 0).applyQuaternion(c.group.quaternion));
    this.aim = null;
    const at = t ? t.one && !t.pair : g.pointerSeen;
    if (at) { this._ray.setFromCamera(g.ndc, g.camera); this.aim = this._over(this._ray); }
    if (due && this.hand.distanceTo(p) <= NEARLY) this._launch(due.ray);
  }
  // Whether the pointer is on a customer; cheaper than working out where a cake would go.
  _over(ray) {
    const guest = this.guest; if (!guest) return false;
    return Object.values(guest.skin).some((part) => { const inv = new THREE.Matrix4().copy(part.mesh.matrixWorld).invert(); return !!part.meet(_o.copy(ray.ray.origin).applyMatrix4(inv), _d.copy(ray.ray.direction).transformDirection(inv), _v, null); });
  }

  // ---------- in the air ----------
  _fly(f, dt) {
    const c = f.cake; f.t += dt;
    if (f.t < WIND) {
      const k = Math.sin(f.t / WIND * Math.PI / 2);
      this._pose(c, _w.copy(f.mid).add(_n.set(0, -0.012 * k, 0.045 * k)), _q.copy(f.q0)); return true;
    }
    f.lob ??= new Lob(this._mid(c, _w), f.r);
    const { aim } = f, k = Math.min(1, (f.t - WIND) / f.last), to = new THREE.Vector3(), face = new THREE.Vector3();
    if (aim.guest) {
      if (aim.guest !== this.guest) { aim.point = f.was.clone(); aim.point.y = level(aim.point.x, aim.point.z); aim.guest = null; }
      else { face.copy(aim.part.along(_v.subVectors(aim.at, aim.part.middle).normalize(), _d, _n) && _n).transformDirection(aim.part.mesh.matrixWorld); to.copy(aim.at).applyMatrix4(aim.part.mesh.matrixWorld).addScaledVector(face, f.half); f.was = to.clone(); }
    }
    if (!aim.guest) { to.copy(aim.point); to.y += f.half; face.set(0, 0.4, 1).normalize(); }
    const p = f.lob.at(k, to, new THREE.Vector3());
    // Flat like a frisbee at first, face on at the end.
    const q = new THREE.Quaternion().setFromUnitVectors(UP, face).multiply(_q.setFromAxisAngle(UP, k * 9)), tilt = f.q0.clone().premultiply(_q.setFromAxisAngle(_v.set(1, 0, 0), -k * Math.PI * 2 * (f.spin - 1)));
    this._pose(c, p, tilt.multiply(_q.setFromAxisAngle(UP, k * 14)).slerp(q, smoothstep(k, 0.35, 0.92)));
    const met = this._meets(c, p, f);
    if (met) { this._strike(f, met.part, met.at); return false; }
    if (k < 1) return true;
    if (aim.guest) this._strike(f, aim.part, aim.at); else this._miss(f, p);
    return false;
  }
  // The part of the customer a flying cake has run into: tested at its middle and round its rim.
  _meets(c, p, f) {
    const guest = this.guest; if (!guest || Math.abs(guest.group.position.x - p.x) > 0.6) return null;
    for (const part of Object.values(guest.skin)) {
      const inv = _m.copy(part.mesh.matrixWorld).invert(), k = part.mesh.matrixWorld.getMaxScaleOnAxis();
      for (let i = 0; i <= 8; i++) for (const y of [0, c.h]) {
        const a = i / 8 * Math.PI * 2, r = i ? c.r * 0.92 : 0; _o.set(Math.cos(a) * r, y, Math.sin(a) * r).applyMatrix4(c.group.matrixWorld).applyMatrix4(inv);
        if (part.depth(_o) * k > 0.002) return { part, at: part.along(_d.copy(p).applyMatrix4(inv).sub(part.middle).normalize(), new THREE.Vector3(), null) };
      }
    }
    // Paws, ears and what they hold count as well; it goes off on the body right behind them.
    for (const [q, r] of guest.limbs()) if (q.distanceTo(p) < r + f.half) { const part = q.y > guest.headPoint(_v).y - 0.12 ? guest.skin.head : guest.skin.body; return { part, at: part.along(_d.copy(p).applyMatrix4(_m.copy(part.mesh.matrixWorld).invert()).sub(part.middle).normalize(), new THREE.Vector3(), null) }; }
    return null;
  }
  _strike(f, part, at) {
    const { cake } = f, seen = lookAt(cake), kind = hitKind(seen, SERVICE.judge), h = new Hit({ throws: this, guest: this.guest, part, at, kind, cake, flavors: seen.flavors });
    this._burst(f, h); this.landed.push({ kind, on: part === this.guest.skin.head ? 'head' : 'body', state: this.service.state });
    this.service.struck(kind, seen);
  }
  _miss(f, p) {
    const seen = lookAt(f.cake), kind = hitKind(seen, SERVICE.judge), at = _w.copy(p).setY(level(p.x, p.z)), wall = p.y - f.half > at.y + 0.05, skin = floorSkin(wall ? p : at);
    skin.mesh.position.y += 0.001; skin.mesh.updateMatrixWorld();
    const h = new Hit({ throws: this, part: skin, at: new THREE.Vector3(), kind, cake: f.cake, flavors: seen.flavors });
    // Against a wall nothing sticks: it all comes down.
    if (wall && h.splat) { h.splat.dispose(); h.splat = null; h.step = () => {}; h.todo = []; for (const q of h.props) q.dispose(); h.props = []; }
    this._burst(f, h); this.landed.push({ kind, on: 'ground', at: p.toArray() });
  }
  _burst(f, h) {
    this.hits.push(h);
    const c = f.cake;
    // Crusts that a recipe has no use for are gone with the filling.
    h.crusts().forEach((q) => h.fling(q, new THREE.Vector3(Math.random() - 0.5, 0.5, 0)));
    for (const s of [c.base, c.lid]) { if (!s) continue; s.filling?.group.removeFromParent(); s.grains?.mesh.removeFromParent(); }
    if (!c.base.isShell) c.group.removeFromParent();
    h.end = () => { c.base.dispose(); c.lid?.dispose(); c.base.group.removeFromParent(); c.lid?.group.removeFromParent(); };
    const same = this.hits.filter((x) => x.guest && x.guest === h.guest);
    if (same.length > 5) same[0].stay = Math.min(same[0].stay, same[0].t);
    h.update(1e-4);
  }

  // ---------- frame ----------
  update(dt) {
    if (this.cake) this._hold(dt);
    if (!this.air.length && !this.hits.length && !this.bits.busy) { if (this.root.parent && !this.cake) this.root.removeFromParent(); return; }
    this.air = this.air.filter((f) => this._fly(f, dt));
    const parts = this.guest ? Object.values(this.guest.skin) : [];
    this.hits = this.hits.filter((h) => { if (h.update(dt) || h.cake && this.bits.items.some((b) => b.object && (b.object === h.cake.base.group || b.object === h.cake.lid?.group))) return true; h.dispose(); h.end(); return false; });
    this.bits.update(dt, parts, this.guest && this.bits.busy ? this.guest.limbs() : []);
  }
  // The customer is out of sight, and what was on them goes too.
  release(guest) { for (const h of this.hits.filter((h) => h.guest === guest)) { h.dispose(); h.guest = null; h.splat = null; h.step = () => {}; h.todo = []; h.t = 99; } this.bits.free(); }
}
