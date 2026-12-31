import * as THREE from 'three';
import { LAYOUT } from '../layout.js';
import { FLAVOR_INDEX, PIECES, dress } from '../filling/look.js';
import { getFillingMaterial } from '../filling/pile.js';
import { COIN, coinMaterial } from '../service/coins.js';

const { clamp, smoothstep } = THREE.MathUtils;
const MOST = 72;                     // of one kind at once
const BIG = 2.7;                     // a customer stands so far off that true sizes would not be seen
const FALL = 5.2;                    // m/s²; slower than real, so the eye can follow
const PANE = LAYOUT.guard.far - 0.004, FRONT = LAYOUT.platform.zMax + 0.022, WALK = LAYOUT.platform, KERB = LAYOUT.kerb;
const LOOSE = 0.004;                 // m kept between a coin and whatever it lies on or runs into: boards and skins are not quite even
const GONE = 0.45;                   // seconds a piece takes to shrink away
const UP = new THREE.Vector3(0, 1, 0), DOWN = new THREE.Vector3(0, -1, 0), BACK = new THREE.Vector3(0, 0, 1), SIDE = new THREE.Vector3(1, 0, 0);
const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _p = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _m = new THREE.Matrix4(), _s = new THREE.Vector3();
const rnd = (a, b) => a + Math.random() * (b - a);

const blob = () => { const g = new THREE.SphereGeometry(1, 14, 10); g.deleteAttribute('uv'); return g; };
const chip = () => { const g = new THREE.DodecahedronGeometry(1, 0); g.deleteAttribute('uv'); return g; };
const star = () => { const s = new THREE.Shape(); for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2, r = i % 2 ? 0.46 : 1; s[i ? 'lineTo' : 'moveTo'](Math.sin(a) * r, Math.cos(a) * r); } const g = new THREE.ExtrudeGeometry(s, { depth: 0.3, bevelEnabled: false }).translate(0, 0, -0.15); g.deleteAttribute('uv'); return g; };
// Loose stuff that is not a piece of a filling: [shape, half extents, tint, roughness]. `flavor`
// instead of a tint makes it a blob of that filling.
const PLAIN = {
  crumb: [chip, [0.0042, 0.0026, 0.0036], '#b06f30', 0.85],
  ash: [chip, [0.0046, 0.003, 0.0038], '#120d0b', 0.95],
  batter: [blob, [0.0052, 0.0052, 0.0052], '#ecdcae', 0.16],
  fluff: [blob, [0.0092, 0.0078, 0.0086], '#f7f3ee', 0.8],
  star: [star, [0.0068, 0.0068, 0.0068], '#ffc21c', 0.3],
};

// 'redbean' (its pieces), 'redbean:1' (its second kind), 'custard~' (a blob of the filling itself),
// 'coin', or a name from PLAIN.
function shapeOf(name) {
  if (name === 'coin') return { geo: new THREE.CylinderGeometry(COIN.r, COIN.r, COIN.thick, 24), size: [1, 1, 1], mat: coinMaterial(true), big: 2.1, disc: [COIN.r, COIN.thick / 2] };
  if (PLAIN[name]) { const [geo, size, tint, rough] = PLAIN[name]; return { geo: dress(geo(), 0, { tint, rough }), size }; }
  const [, id, wet, k] = /^(\w+?)(~)?(?::(\d))?$/.exec(name), spec = PIECES[id]?.[k ?? 0], f = FLAVOR_INDEX[id];
  if (wet || !spec) return { geo: dress(blob(), f), size: [0.0055, 0.0055, 0.0055] };
  const g = (spec.low ?? spec.geo)(); g.deleteAttribute('uv');
  return { geo: dress(g, f, spec), size: spec.size };
}

// The outermost points of an object, from its own origin: enough to tell how far it reaches any way.
const OUT = Array.from({ length: 70 }, (_, i) => { const y = 1 - (i + 0.5) / 35, a = i * 2.39996, r = Math.sqrt(1 - y * y); return [Math.cos(a) * r, y, Math.sin(a) * r]; });
export function outline(object) {
  object.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(object.matrixWorld).invert(), m = new THREE.Matrix4(), all = [];
  object.traverse((o) => {
    const p = o.isMesh && o.geometry.attributes.position; if (!p) return;
    m.multiplyMatrices(inv, o.matrixWorld);
    for (let i = 0, by = Math.ceil(p.count / 900); i < p.count; i += by) { _v.fromBufferAttribute(p, i).applyMatrix4(m); all.push(_v.x, _v.y, _v.z); }
  });
  const q = Float32Array.from(all);
  return OUT.map(([x, y, z]) => {
    let best = -Infinity, at = 0;
    for (let i = 0; i < q.length; i += 3) { const d = q[i] * x + q[i + 1] * y + q[i + 2] * z; if (d > best) { best = d; at = i; } }
    return new THREE.Vector3().fromArray(q, at);
  });
}
// Keeps an object that something else moves on the street's side of the glass.
export function behindGlass(object, points) {
  object.updateWorldMatrix(true, false);
  let z = -Infinity, y = Infinity; for (const p of points) { _v.copy(p).applyMatrix4(object.matrixWorld); z = Math.max(z, _v.z); y = Math.min(y, _v.y); }
  // Over the rail there is room; coming down it is eased back rather than snatched away.
  if (z > PANE) { object.position.z -= (z - PANE) * (1 - smoothstep(y - LAYOUT.guard.yTop, 0.03, 0.08)); object.updateMatrixWorld(); }
}

// Height of the ground out there: the walk with its steps, the street, the pavement across it.
function level(x, z) {
  if (z < KERB.z + 0.01) return KERB.h;
  if (z < WALK.zMin || x > WALK.xMax) return 0;
  const step = Math.ceil((WALK.xMin - x) / WALK.tread);
  return WALK.y * Math.max(0, 1 - Math.max(0, step) / WALK.risers);
}

// Everything that flies about once a cake has burst, as small round bodies: they bounce off the
// customer and the glass, stick to a head for a while, and vanish on the ground.
export class Bits {
  constructor(root) { this.root = root; this.kinds = new Map(); this.items = []; }
  get busy() { return this.items.length > 0; }
  _kind(name) {
    const { geo, size, mat = getFillingMaterial(), big = BIG, disc = null } = shapeOf(name), mesh = new THREE.InstancedMesh(geo, mat, MOST);
    geo.setAttribute('aFade', new THREE.InstancedBufferAttribute(new Float32Array(MOST).fill(1), 1));
    mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.count = 0; mesh.name = `bits-${name}`;
    geo.computeBoundingSphere();
    return { mesh, size, big, disc, n: 0, wide: Math.max(...size) * (geo.boundingSphere.radius + geo.boundingSphere.center.length()) };
  }
  // Has the one shader that nothing else in the game uses compiled while the first cake is still in
  // the hand, so that it does not hold up the picture at the moment of the first hit.
  warm(prepare) { if (this.warmed) return; this.warmed = true; const { mesh } = this._kind('crumb'); prepare(mesh).then(() => { mesh.geometry.dispose(); mesh.dispose(); }); }
  // `object` instead of a `name` moves a mesh of its own, whose middle is `mid` in its own space; it
  // comes to rest with its axis `lies` upright.
  add({ name, object = null, mid = null, points = null, pos, vel, size = 1, r = 0.008, spin = 6, bounce = 0.35, cling = 0, drag = 0, flutter = 0, fall = 1, life = 2.4, wait = 0, done = null, q = null, lies = UP }) {
    let kind = null;
    if (!object) {
      kind = this.kinds.get(name);
      if (!kind) { kind = this._kind(name); this.root.add(kind.mesh); this.kinds.set(name, kind); }
      if (this.items.filter((b) => b.kind === kind).length >= MOST) return null;
      size *= kind.big; r = Math.min(...kind.size) * size;
    }
    const b = { kind, object, mid, pos: pos.clone(), vel: vel.clone(), size, r, bounce, cling, drag, flutter, fall, life, wait, done, lies, points: object && (points ?? outline(object)).map((p) => p.clone().sub(mid)), t: 0, down: 0, stuck: null, hits: 0, seed: Math.random() * 9, q: q ?? new THREE.Quaternion().setFromEuler(_e.set(rnd(0, 6), rnd(0, 6), rnd(0, 6))), axis: new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize(), spin: rnd(0.4, 1) * spin };
    if (object) b.wide = Math.max(...b.points.map((p) => p.length())) * size;
    else if (kind.disc) b.wide = Math.hypot(...kind.disc) * size + LOOSE;
    this.items.push(b);
    return b;
  }
  // How far it reaches from its middle along `n`.
  _reach(b, n) {
    if (b.kind?.disc) { const [r, half] = b.kind.disc, c = Math.min(1, Math.abs(_p.set(0, 1, 0).applyQuaternion(b.q).dot(n))); return (r * Math.sqrt(1 - c * c) + half * c) * b.size + LOOSE; }
    if (!b.object) return b.r; let d = 0; for (const p of b.points) d = Math.max(d, _p.copy(p).applyQuaternion(b.q).dot(n)); return d * b.size;
  }
  // How deep it is in a part of somebody, or in a ball of radius `r` round `at`; `n` is the way out.
  _in(b, p, n) {
    const flat = b.kind?.disc, k = p.mesh.matrixWorld.getMaxScaleOnAxis(); _w.copy(b.pos).applyMatrix4(p.inv);
    // A rim can be in a toe or a snout while the middle is over the hollow beside it.
    if (flat && _w.distanceTo(p.middle) * k > p.far * k + b.wide) return 0;
    const deep = p.depth(_w) * k + (b.wide ?? b.r);
    if (deep <= 0 && !flat) return 0;
    n.copy(_w).sub(p.middle).normalize().transformDirection(p.mesh.matrixWorld);
    if (flat) {
      // So wide and so thin a thing touches with its rim, and rarely where its middle is nearest.
      const r = flat[0] * b.size; let most = p.depth(_w) * k;
      for (let i = 0; i < 8; i++) most = Math.max(most, p.depth(_p.set(Math.cos(i * Math.PI / 4) * r, 0, Math.sin(i * Math.PI / 4) * r).applyQuaternion(b.q).add(b.pos).applyMatrix4(p.inv)) * k);
      return Math.max(0, most + flat[1] * b.size + LOOSE);
    }
    return b.wide ? deep + this._reach(b, _n.copy(n).negate()) - b.wide : deep;
  }
  _by(b, at, r, n) {
    const off = n.subVectors(b.pos, at).length(); if (off > r + (b.wide ?? b.r) || off < 1e-5) return 0;
    return r + this._reach(b, _n.copy(n.divideScalar(off)).negate()) - off;
  }
  // Steps, the edges of the walk and the front of the stall, for what lies about long enough to be
  // seen in them. The ground only ever rises towards the stall, along x as well as along z.
  _walls(b) {
    const { pos: p, vel: v } = b, x = this._reach(b, SIDE), z = this._reach(b, BACK);
    if (p.z > FRONT - z) { p.z = FRONT - z; v.z = -Math.abs(v.z) * 0.4; }
    // What it comes down on is a floor, however far it has got into it; what it meets on its way from lower ground is not.
    const here = level(p.x, p.z), floor = b.over < here && p.y < here ? b.over : here, foot = Math.max(floor, p.y - this._reach(b, DOWN) + 0.002) + 1e-6;
    b.over = floor;
    if (level(p.x + x, p.z + z) <= foot) return;
    let k = 0; while (WALK.y * (1 - (k + 1) / WALK.risers) > foot) k++;
    const toX = WALK.xMin - k * WALK.tread - x - 1e-4, toZ = WALK.zMin - z - 1e-4;
    if (p.x - toX < p.z - toZ) { p.x = toX; v.x = -Math.abs(v.x) * 0.4; } else { p.z = toZ; v.z = -Math.abs(v.z) * 0.4; }
    b.over = level(p.x, p.z);
  }
  // Whoever walks through coins kicks them aside, and between somebody and a wall there is only sideways.
  _aside(b, parts, limbs) {
    const side = parts.length && b.pos.x < parts[0].mesh.matrixWorld.elements[12] ? -1 : 1;
    for (let i = 0; i < 28; i++) {
      this._walls(b); b.pos.y = Math.max(b.pos.y, level(b.pos.x, b.pos.z) + this._reach(b, DOWN));
      let deep = 0;
      for (const p of parts) { const d = this._in(b, p, _v); if (d > deep) { deep = d; _s.copy(_v); } }
      for (const [at, r] of limbs) { const d = this._by(b, at, r, _v); if (d > deep) { deep = d; _s.copy(_v); } }
      if (deep < 1e-4) return;
      // In the air there is a way out upwards as well.
      const stuck = i > (b.down ? 1 : 5); if (b.down || _s.y < 0) _s.y = 0; if (stuck || _s.length() < 0.05) _s.set(side, 0, 0);
      b.pos.addScaledVector(_s.normalize(), stuck ? clamp(deep * 1.1, 0.02, 0.04) : Math.min(0.03, deep * 1.1 + 5e-4));
    }
  }
  // Holds a piece where it is on a part of the customer until `till` seconds of its life.
  stick(b, part, till) {
    part.mesh.updateWorldMatrix(true, false);
    b.stuck = { part, at: part.mesh.worldToLocal(b.pos.clone()), q: part.mesh.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(b.q), till };
  }
  // `parts`: the skins of the customer who is there now, `limbs`: what else sticks out of them.
  update(dt, parts, limbs = []) {
    if (!this.items.length) return;
    for (const p of parts) (p.inv ??= new THREE.Matrix4()).copy(p.mesh.matrixWorld).invert();
    for (const b of this.items) {
      if (b.wait > 0) { b.wait -= dt; continue; }
      b.t += dt;
      if (b.stuck) {
        const { part, at, q, till } = b.stuck;
        b.pos.copy(at).applyMatrix4(part.mesh.matrixWorld); part.mesh.getWorldQuaternion(b.q).multiply(q);
        if (b.t < till) continue;
        // Shaken off, away from the head it was on.
        _v.copy(part.middle).applyMatrix4(part.mesh.matrixWorld); b.vel.subVectors(b.pos, _v).normalize().multiplyScalar(rnd(0.3, 0.7)); b.vel.y += 0.35; b.stuck = null; b.cling = 0;
      }
      // Kicked over an edge it falls again.
      if (b.down && b.kind?.disc && level(b.pos.x, b.pos.z) + this._reach(b, DOWN) < b.pos.y - 0.01) { b.down = 0; b.vel.set(0, 0, 0); }
      if (b.down) { b.down += dt; if (b.lie) { b.q.slerp(b.lie, 1 - Math.exp(-dt * 24)); b.pos.y = level(b.pos.x, b.pos.z) + this._reach(b, DOWN); }
        if (b.kind?.disc) this._aside(b, parts, limbs);
        continue;
      }
      b.vel.y -= FALL * b.fall * dt;
      if (b.drag) b.vel.multiplyScalar(Math.exp(-b.drag * dt));
      if (b.flutter) { b.vel.x += Math.sin(b.t * 7 + b.seed) * b.flutter * dt; b.vel.z += Math.cos(b.t * 6 + b.seed * 2) * b.flutter * 0.5 * dt; }
      b.pos.addScaledVector(b.vel, dt);
      b.q.premultiply(_q.setFromAxisAngle(b.axis, b.spin * dt));
      for (const p of parts) {
        const n = _v, deep = this._in(b, p, n); if (deep <= 0) continue;
        b.pos.addScaledVector(n, deep);
        const into = b.vel.dot(n);
        if (into < 0) { b.vel.addScaledVector(n, -into * (1 + b.bounce)); b.hits++; b.touch?.(b); }
        if (b.cling > Math.random()) { b.pos.addScaledVector(n, -b.r * 0.6); this.stick(b, p, b.t + rnd(0.7, 2.2)); break; }
        b.cling *= 0.5;
      }
      for (const [at, r] of limbs) {
        const n = _v, deep = this._by(b, at, r, n); if (deep <= 0) continue;
        b.pos.addScaledVector(n, deep); const into = b.vel.dot(n); if (into < 0) b.vel.addScaledVector(n, -into * (1 + b.bounce));
      }
      if (b.kind?.disc) this._walls(b);
      const y = level(b.pos.x, b.pos.z) + (b.wide ? this._reach(b, DOWN) : b.r * 0.8);
      if (b.pos.y < y) {
        b.pos.y = y; b.touch?.(b);
        if (-b.vel.y * b.bounce > 0.25) { b.vel.y *= -b.bounce; b.vel.x *= 0.75; b.vel.z *= 0.75; } else { b.down = 1e-6; b.life = Math.min(b.life, b.t + 1.8); if (b.wide) { _v.copy(b.lies).applyQuaternion(b.q); b.lie = new THREE.Quaternion().setFromUnitVectors(_v, _s.set(0, _v.y < 0 ? -1 : 1, 0)).multiply(b.q); } }
      }
      if (b.kind?.disc) this._aside(b, parts, limbs);
    }
    this._draw();
  }
  // Nothing gets into the glass, however it lies or whatever it sticks to. `reach` tells how far it
  // comes towards the stall and is only asked close to the glass.
  _pane(b, reach, most) {
    if (b.kind?.disc || b.pos.z < PANE - most) return;
    const z = PANE - reach(); if (b.pos.z > z) { b.pos.z = z; b.vel.z = -Math.abs(b.vel.z) * 0.4; }
  }
  _draw() {
    for (const k of this.kinds.values()) k.n = 0;
    this.items = this.items.filter((b) => {
      const old = b.stuck ? 0 : b.t - b.life, k = old > 0 ? Math.max(0, 1 - old / GONE) : 1;
      if (!k) { b.done?.(); return false; }
      if (b.object) {
        b.object.visible = b.wait <= 0; b.object.quaternion.copy(b.q); b.object.scale.setScalar(b.size * k);
        this._pane(b, () => this._reach(b, BACK), b.wide);
        b.object.position.copy(b.pos).sub(_v.copy(b.mid).multiplyScalar(b.size * k).applyQuaternion(b.q));
      } else if (b.wait <= 0) {
        const [x, y, z] = b.kind.size, s = b.size * k, long = b.stretch ? 1 + clamp(b.vel.length() * 0.35, 0, 0.9) * (b.down || b.stuck ? 0 : 1) : 1, w = 1 / Math.sqrt(long), flat = b.stretch && b.down ? 0.4 : 1;
        if (b.stretch) _q.setFromUnitVectors(_v.set(0, 1, 0), b.down || b.stuck ? _w.set(0, 1, 0) : _w.copy(b.vel).normalize()); else _q.copy(b.q);
        _m.compose(b.pos, _q, _s.set(x * s * w / Math.sqrt(flat), y * s * long * flat, z * s * w / Math.sqrt(flat)));
        this._pane(b, () => { const p = b.kind.mesh.geometry.attributes.position, e = _m.elements; let d = 0; for (let i = 0; i < p.count; i++) d = Math.max(d, p.getX(i) * e[2] + p.getY(i) * e[6] + p.getZ(i) * e[10]); return d; }, b.kind.wide * s * long);
        _m.elements[14] = b.pos.z; b.kind.mesh.setMatrixAt(b.kind.n++, _m);
      }
      return true;
    });
    for (const [name, k] of this.kinds) { k.mesh.count = k.n; k.mesh.instanceMatrix.needsUpdate = true; if (!this.items.some((b) => b.kind === k)) { k.mesh.removeFromParent(); k.mesh.geometry.dispose(); k.mesh.dispose(); this.kinds.delete(name); } }
  }
  // Lets go of what clings to somebody who is leaving the scene.
  free() { for (const b of this.items) if (b.stuck) { b.stuck = null; b.life = 0; b.t = Math.max(b.t, 1e-3); } }
}
export { level, rnd };
