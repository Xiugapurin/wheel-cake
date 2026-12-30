import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LAYOUT } from '../layout.js';
import { CAKE_DIM } from '../cake.js';
import { canvasTex, worldUV } from '../core/materials.js';
import { mulberry32, heightField, heightToGrayTexture } from '../core/noise.js';
import { SPICES } from './catalog.js';
import { Grains, SPICE_LOOK, pickGrain } from './grains.js';

const S = LAYOUT.spices, T = LAYOUT.tray, C = LAYOUT.counter;
const UP = new THREE.Vector3(0, 1, 0), DOWN = new THREE.Vector3(0, -1, 0);
const HAND = '"Hannotate TC","HanziPen TC","Kaiti TC","BiauKai","DFKai-SB",serif';
const GLASS_H = S.h - 0.012, FULL = GLASS_H * 0.74;   // the rest of the jar is air
const TIP = 2.25;                  // how far over the jar goes to sprinkle (rad)
const SHAKES = 5.2;                // a second
const FALL = 2.8;                  // m/s²; slower than real, so the eye can follow
const GAP = 0.012;                 // about how far (m) a jar goes at most without a throw, however fast it is dragged
const PAPER = 26000;               // vertices of spice that may lie on the paper
const EDGE = 0.013;                // the paper ends this far inside the tray
const JAR = {
  chili: { cap: 0x86170f, core: 0x9a1c08, hole: 0.0009, holes: 19 },
  pepper: { cap: 0x121212, core: 0x1c1410, hole: 0.0012, holes: 13 },
  sesame: { cap: 0xe6dcc4, core: 0xdcc088, hole: 0.0017, holes: 9 },
  cilantro: { cap: 0x2a6127, core: 0x2f661b, hole: 0.0024, holes: 7 },
};
const gauss = () => { let s = 0; for (let i = 0; i < 4; i++) s += Math.random(); return (s - 2) * 0.87; };
const tint = (geo, hex) => { const c = new THREE.Color(hex), n = geo.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.toArray(a, i * 3); geo.setAttribute('color', new THREE.BufferAttribute(a, 3)); geo.deleteAttribute('uv'); return geo; };
const turned = (pts, seg) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);

function labelTexture(name) {
  return canvasTex(256, 168, (c, w, h) => {
    c.fillStyle = '#fbfaf4'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#c8232a'; c.lineWidth = 8; c.strokeRect(8, 8, w - 16, h - 16);
    c.fillStyle = '#1a1614'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = `700 ${name.length > 2 ? 74 : 104}px ${HAND}`;
    c.save(); c.translate(w / 2, h / 2 + 6); c.rotate(-0.03); c.fillText(name, 0, 0); c.restore();
  });
}

// A small shaker. Its origin is the middle of the holes in its cap, the jar hanging below.
function buildJar(M, kind, name, mats) {
  const g = new THREE.Group(), spec = JAR[kind], r = S.r, y0 = -S.h, rnd = mulberry32(300 + kind.length * 7);
  const body = new THREE.Group(); body.position.y = y0;
  const glass = new THREE.Mesh(turned([[0, 0.0004], [r * 0.8, 0], [r * 0.95, 0.0012], [r, 0.004], [r, GLASS_H - 0.009], [r * 0.95, GLASS_H - 0.004], [r * 0.86, GLASS_H], [r * 0.86, GLASS_H + 0.003]], 36), mats.glass);
  glass.castShadow = true; glass.renderOrder = 6;
  const cap = new THREE.Mesh(mergeGeometries([
    tint(turned([[r * 0.93, GLASS_H - 0.001], [r * 0.985, GLASS_H - 0.0008], [r * 0.985, S.h - 0.003], [r * 0.95, S.h - 0.0012], [r * 0.86, S.h - 0.0002], [0, S.h]], 36), spec.cap),
    // Finger grips round the cap.
    ...Array.from({ length: 30 }, (_, i) => { const a = (i / 30) * 6.283, b = new THREE.CylinderGeometry(0.0006, 0.0006, 0.0075, 5); b.translate(Math.cos(a) * r * 0.985, GLASS_H + 0.0046, Math.sin(a) * r * 0.985); return tint(b, spec.cap); }),
    ...Array.from({ length: spec.holes }, (_, i) => { const k = Math.sqrt(i / spec.holes) * r * 0.66, a = i * 2.39996, d = new THREE.CircleGeometry(spec.hole, 10); d.rotateX(-Math.PI / 2); d.translate(Math.cos(a) * k, S.h + 0.0001, Math.sin(a) * k); return tint(d, 0x050403); }),
  ]), mats.cap);
  cap.castShadow = cap.receiveShadow = true;
  // What is in it: a solid core with loose pieces all over the outside.
  const inside = new THREE.Group(), ri = r * 0.985;
  const core = new THREE.Mesh(worldUV(turned([[0, 0.001], [ri * 0.84, 0.001], [ri * 0.95, 0.004], [ri * 0.95, FULL - 0.002], [ri * 0.5, FULL + 0.001], [0, FULL]], 24), 0.045), new THREE.MeshStandardMaterial({ color: spec.core, map: mats.speckle, roughness: 0.9 }));
  core.castShadow = true;
  const loose = new Grains(), at = new THREE.Vector3(), n = new THREE.Vector3(), coarse = { chili: 1500, pepper: 1100, sesame: 520, cilantro: 330 }[kind];
  for (let i = 0; i < coarse; i++) {
    const a = rnd() * 6.283, c = Math.cos(a), s = Math.sin(a);
    if (i % 5) { at.set(c * ri * 0.95, 0.003 + rnd() * (FULL - 0.005), s * ri * 0.95); n.set(c, 0, s); } else { const k = Math.sqrt(rnd()) * ri * 0.92; at.set(c * k, FULL + 0.0006 * (1 - k / ri), s * k); n.copy(UP); }
    const grain = pickGrain(kind);
    if (kind === 'cilantro') grain.size *= 0.75;
    loose.put(grain, at, n, rnd() * 6.283, 0.3);
  }
  inside.add(core, loose.mesh);
  // Turned a little toward the lamp-lit side, the way a hand puts them down.
  const label = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.0003, r + 0.0003, 0.023, 28, 1, true, -1.02, 2.04), new THREE.MeshStandardMaterial({ map: labelTexture(name), roughness: 0.6 }));
  label.position.y = GLASS_H * 0.46; label.receiveShadow = true;
  body.add(inside, glass, cap, label);
  g.add(body);
  g.userData = { inside, slide: 0 };
  return g;
}

// The jars on the counter, the one in hand, and everything that has come out of them.
export class Spices {
  constructor(game, M) {
    this.game = game; this.jars = {};
    this.point = new THREE.Vector3(); this.aim = new THREE.Vector3(); this.over = false; this.onTray = false;
    this.phase = 0; this.owed = 0; this.shaking = 0;
    this.trail = []; this.fresh = false;   // the way the jar has gone since its last throw; no throw yet
    this.air = []; this.falling = new Grains(); this.falling.mesh.name = 'falling-spice';
    this.paper = new Grains(PAPER); this.paper.mesh.name = 'spilled-spice';
    game.scene.add(this.falling.mesh, this.paper.mesh);
    this.ray = new THREE.Raycaster(); this._v = new THREE.Vector3(); this._q = new THREE.Quaternion(); this._n = new THREE.Vector3(); this._plane = new THREE.Plane(UP, 0);
    const rnd = mulberry32(12), speckle = heightToGrayTexture(heightField(128, () => 0.25 + 0.75 * rnd()), 128, { srgb: true });
    const mats = { speckle, glass: Object.assign(M.glass.clone(), { opacity: 0.05, side: THREE.FrontSide }), cap: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38 }) };
    SPICES.forEach(({ id, spice, name }, i) => {
      // All four are in the scene from the start, so buying one compiles nothing.
      const obj = buildJar(M, spice, name, mats), holder = new THREE.Group();
      holder.add(obj); holder.visible = false;
      game.scene.add(holder);
      const rest = { pos: new THREE.Vector3(S.x[i], C.y + S.h, S.z + [0, 0.004, -0.003, 0.002][i]), rot: new THREE.Euler(0, [0.16, -0.1, 0.05, -0.2][i], 0) };
      holder.position.copy(rest.pos); holder.rotation.copy(rest.rot);
      this.jars[id] = { id, spice, holder, obj, rest, standing: true, pose: (dt, held) => this._pose(this.jars[id], dt, held) };
    });
    for (const { id } of SPICES) if (game.store.has(id)) this._stock(id);
    game.store.on(({ bought }) => { if (this.jars[bought]) this._stock(bought); });
  }
  // Puts a bought jar on the counter as one more tool.
  _stock(id) {
    const g = this.game, jar = this.jars[id];
    if (g.tools[id]) return;
    jar.holder.visible = true;
    g.tools[id] = jar;
    const hit = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, S.h + 0.012, 10), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.copy(jar.rest.pos).y -= S.h / 2 - 0.004;
    hit.userData.tool = id;
    g.scene.add(hit); g.proxies.push(hit);
    hit.updateMatrixWorld();
    g.clearance = null;
  }
  get owned() { return SPICES.filter(({ id }) => this.game.tools[id]); }
  get holding() { return this.jars[this.game.tool] ?? null; }

  // ---------- in hand ----------
  // Where the pointer means: the top of the cake under it, or the paper.
  _look() {
    const g = this.game, ray = g.ray, cake = g._pickCake(), y = cake ? cake.y + cake.h : T.center[1];
    this._plane.constant = -y;
    const p = ray.ray.intersectPlane(this._plane, this._v);
    if (!p) { this.onTray = false; return; }
    this.point.copy(p);
    const x = p.x - T.center[0], z = p.z - T.center[2], hx = T.w / 2, hz = T.d / 2;
    this.onTray = Math.abs(x) < hx + 0.02 && Math.abs(z) < hz + 0.02;
    if (this.onTray) this.point.set(T.center[0] + THREE.MathUtils.clamp(x, -hx + 0.03, hx - 0.03), y, T.center[2] + THREE.MathUtils.clamp(z, -hz + 0.03, hz - 0.03));
    else this.point.set(THREE.MathUtils.clamp(p.x, C.xMin, C.xMax), y, THREE.MathUtils.clamp(p.z, C.zMin + 0.04, C.zMax + 0.1));
  }
  // Starts sprinkling; it goes on until the pointer is let go. False away from the tray.
  press() {
    this._look();
    if (!this.onTray) return false;
    this.game.acting = true; this.phase = 0; this.owed = 0;
    this.trail = [this.point.clone().setY(0)]; this.fresh = true;
    return true;
  }
  // The pointer is let go. What it has passed since the last frame still gets its share.
  release() {
    if (!this.trail.length) return;
    this.game.ray.setFromCamera(this.game.ndc, this.game.camera);
    this._look(); this._track();
  }
  _track() {
    const last = this.trail.at(-1), { x, z } = this.point;
    if (this.game.acting && last && (last.x !== x || last.z !== z)) this.trail.push(new THREE.Vector3(x, 0, z));
  }
  // A jar let go before it was tipped over finishes what it has passed.
  get pouring() { return !!this.holding && this.onTray && (this.game.acting || this.trail.length > 0); }

  // Highest thing on the tray, or around it, that a jar held over (x, z) must stay above.
  _ground(x, z) {
    const g = this.game;
    let y = this.onTray ? T.center[1] : g.clearance?.over(x, z, 0.03) ?? C.y;
    for (const c of g._standing()) if (Math.hypot(c.x - x, c.z - z) < c.r + 0.03) y = Math.max(y, c.top);
    return y;
  }
  _pose(jar, dt, held) {
    const h = jar.holder, p = h.position, s = 1 - Math.exp(-dt * 14), rest = jar.rest;
    if (held) { this._look(); this._track(); jar.standing = false; }
    const pour = held && this.pouring;
    this.shaking += ((pour && jar === this.holding ? 1 : 0) - this.shaking) * (held ? 1 - Math.exp(-dt * 16) : 0);
    const { inside } = jar.obj.userData;
    if (!held) {
      if (jar.standing) return;
      // Up over the rim of the tray, across, and only then down into its place.
      const k = 1 - Math.exp(-dt * 10), away = Math.hypot(p.x - rest.pos.x, p.z - rest.pos.z) > 0.006;
      const y = away ? Math.max(rest.pos.y + 0.045, T.center[1] + S.h + 0.03) : rest.pos.y;
      p.y += (y - p.y) * k;
      if (p.y > y - 0.03 || !away) { p.x += (rest.pos.x - p.x) * k; p.z += (rest.pos.z - p.z) * k; }
      h.quaternion.slerp(this._q.setFromEuler(rest.rot), k);
      inside.position.y += -inside.position.y * k;
      if (!away && p.y - rest.pos.y < 0.0006) { p.copy(rest.pos); h.quaternion.setFromEuler(rest.rot); inside.position.y = 0; jar.standing = true; this.game.sound.tick(); }
      return;
    }
    const k = this.shaking, az = this.game.rig.cur.az, beat = Math.sin(this.phase * 6.283), top = this._ground(this.point.x, this.point.z);
    // Upright beside the spot while it waits; tipped right over it, cap down, while it sprinkles.
    const lean = THREE.MathUtils.lerp(0.32, TIP + 0.12 * beat, k), side = THREE.MathUtils.lerp(0.012, 0, k);
    this.aim.set(this.point.x + Math.cos(az) * side, top + THREE.MathUtils.lerp(S.h + 0.022, 0.036 + 0.008 * beat, k), this.point.z - Math.sin(az) * side);
    p.lerp(this.aim, k > 0.6 ? 1 - Math.exp(-dt * 30) : s);
    h.quaternion.slerp(this._q.setFromAxisAngle(UP, az).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.1, 0, lean))), k > 0.6 ? 1 - Math.exp(-dt * 30) : s);
    // The contents run down to the cap when it is turned over.
    inside.position.y += ((k > 0.5 ? GLASS_H - FULL - 0.001 : 0) - inside.position.y) * (1 - Math.exp(-dt * 12));
  }

  // ---------- falling ----------
  update(dt) {
    const jar = this.holding;
    if (!jar) this.trail = [];
    if (this.pouring && this.game.acting && this.shaking > 0.55) {
      const was = this.phase;
      this.phase += dt * SHAKES;
      if (Math.floor(this.phase + 0.25) !== Math.floor(was + 0.25)) this.game.sound.shake(jar.spice);
      // Most of it leaves as the jar is brought down.
      this.owed += SPICE_LOOK[jar.spice].rate * dt * (0.25 + 1.5 * Math.max(0, Math.cos(this.phase * 6.283)));
    }
    // Tipping over takes the jar a moment, and nothing waits for it once it has left the tray.
    if (this.trail.length && (this.shaking > 0.55 || !this.onTray)) this._sprinkle(jar);
    if (!this.air.length) return;
    this.falling.clear();
    this.air = this.air.filter((f) => {
      f.t += dt;
      if (f.t >= f.T) { this._settle(f); return false; }
      const k = f.t / f.T, v = this._v;
      f.grains.forEach((g, i) => {
        v.lerpVectors(f.from, f.to, k); v.y = f.from.y + (f.to.y - f.from.y) * k * k;
        v.x += g.dx * k; v.z += g.dz * k; v.y += (i % 3) * 0.002 * (1 - k);
        this.falling.put(g, v, this._n.copy(UP), f.t * 23 + i, 1.4);
      });
      return true;
    });
  }
  // Spreads the throws that are due over the whole way since the last one: between two frames, or
  // while it is tipped over, a jar can pass a cake altogether.
  _sprinkle(jar) {
    const way = this.trail, last = way.at(-1), done = !this.game.acting, steps = way.slice(1).map((p, i) => p.distanceTo(way[i])), length = steps.reduce((a, d) => a + d, 0);
    if (this.fresh) { this.fresh = false; this._drop(jar, way[0]); this.game.sound.shake(jar.spice); }
    const n = Math.max(Math.floor(this.owed), Math[done ? 'ceil' : 'floor'](length / GAP)), at = new THREE.Vector3();
    for (let k = 1, i = 0, gone = 0; k <= n; k++) {
      const to = length * k / n;
      while (i < steps.length - 1 && gone + steps[i] < to) gone += steps[i++];
      this._drop(jar, steps.length ? at.lerpVectors(way[i], way[i + 1], Math.min(1, (to - gone) / steps[i])) : last);
    }
    if (n) { this.owed = Math.max(0, this.owed - n); this.trail = [last]; }
    if (done) this.trail = [];
  }
  // Where a throw will come down is settled as it leaves the cap, over the spot `at`.
  _drop(jar, at = jar.holder.position) {
    const look = SPICE_LOOK[jar.spice], from = new THREE.Vector3(at.x, jar.holder.position.y, at.z), a = Math.random() * 6.283, d = 0.025 * Math.sqrt(Math.random()) + Math.abs(gauss()) * 0.005, x = from.x + Math.cos(a) * d, z = from.z + Math.sin(a) * d;
    from.x += Math.cos(a) * d * 0.35; from.z += Math.sin(a) * d * 0.35;
    const to = this._surface(x, z);
    if (!to) return;
    // A jar already on its way down to the counter may be lower than what it has passed.
    from.y = Math.max(from.y, to.to.y + 0.02);
    const grains = Array.from({ length: look.throw }, () => ({ ...pickGrain(jar.spice), dx: gauss() * look.scatter, dz: gauss() * look.scatter }));
    this.air.push({ kind: jar.spice, grains, from, ...to, t: 0, T: Math.sqrt(2 * Math.max(0.01, from.y - to.to.y) / FALL) });
  }
  // The highest thing on the tray at (x, z): { to, normal, cake? }, or null past the paper.
  _surface(x, z) {
    let best = null;
    for (const c of this.game.tray) {
      const off = Math.hypot(c.x - x, c.z - z);
      if (c.moving || off > c.r + 0.001) continue;
      this.ray.set(this._v.set(x, c.y + c.h + 0.02, z), DOWN);
      // Over the middle only the upper crust can be on top; testing the filling too is ten times the work.
      const crust = c.lid && off < CAKE_DIM.R * 0.8 ? this.ray.intersectObject(c.lid.body, false)[0] : null, hit = crust ?? this.ray.intersectObject(c.group, true)[0];
      if (hit && (!best || hit.point.y > best.to.y)) {
        const normal = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
        if (normal.y < 0) normal.negate();
        best = { to: hit.point.clone(), normal, cake: c };
      }
    }
    if (best) return best;
    if (Math.abs(x - T.center[0]) > T.w / 2 - EDGE || Math.abs(z - T.center[2]) > T.d / 2 - EDGE) return null;
    return { to: new THREE.Vector3(x, T.center[1], z), normal: UP.clone(), cake: null };
  }
  _settle(f) {
    const c = f.cake;
    if (!c) return this._onPaper(f, f.to.x, f.to.z);
    if (c.moving || !this.game.tray.includes(c)) return;
    const look = SPICE_LOOK[f.kind], amount = (c.spices ??= {});
    // Off a steep side, or a cake that has all it can hold, it rolls down beside it.
    if (f.normal.y < 0.22 || (amount[f.kind] ?? 0) >= look.most) {
      const a = Math.atan2(f.to.z - c.z, f.to.x - c.x), d = c.r + 0.0015 + Math.random() * 0.008;
      return this._onPaper(f, c.x + Math.cos(a) * d, c.z + Math.sin(a) * d);
    }
    amount[f.kind] = (amount[f.kind] ?? 0) + 1;
    const pile = this._on(c), g = c.group, q = g.getWorldQuaternion(this._q).invert(), n = f.normal.clone(), side = new THREE.Vector3(), ahead = new THREE.Vector3(), at = new THREE.Vector3();
    side.set(1, 0, 0).addScaledVector(n, -n.x).normalize(); ahead.crossVectors(n, side);
    for (const grain of f.grains) {
      at.copy(f.to).addScaledVector(side, grain.dx).addScaledVector(ahead, grain.dz);
      pile.put(grain, g.worldToLocal(at), this._n.copy(n).applyQuaternion(q));
    }
  }
  // What sticks to a cake belongs to it for good.
  _on(cake) {
    if (!cake.base.grains) { cake.base.grains = new Grains(); cake.group.add(cake.base.grains.mesh); }
    return cake.base.grains;
  }
  _onPaper(f, x, z) {
    if (Math.abs(x - T.center[0]) > T.w / 2 - EDGE || Math.abs(z - T.center[2]) > T.d / 2 - EDGE) return;
    for (const g of f.grains) this.paper.put(g, this._v.set(x + g.dx, T.center[1], z + g.dz));
  }
  clearPaper() { this.paper.clear(); }
}

