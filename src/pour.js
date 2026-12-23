import * as THREE from 'three';
import { GRILL } from './config.js';

const { holeR: R, holeFloorR: RF, holeDepth: D } = GRILL;
const FILLET = 0.0035;
const EDGE = 0.004;                // strip along the plate edge that cannot be poured on
const REACH = 0.3;                 // seconds for the pot to come from its rest to the pointer
const ARM = 0.02;                  // arm length of the cross
const DOWN = new THREE.Vector3(0, -1, 0);

// Inner surface of a cup at radius r from its axis; the plate top is 0.
function cupY(r) {
  if (r >= R) return 0;
  if (r > RF) return (-D + FILLET) * (R - r) / (R - RF);
  const x = r - (RF - FILLET);
  return x <= 0 ? -D : -D + FILLET - Math.sqrt(Math.max(0, FILLET * FILLET - x * x));
}

function crossMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uAlpha: { value: 0 } },
    transparent: true, depthTest: false, depthWrite: false,
    vertexShader: /* glsl */`
      varying vec2 vP;
      void main() { vP = position.xz * 1000.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`
      uniform float uAlpha; varying vec2 vP;
      const float ARM = ${(ARM * 1000).toFixed(1)};
      void main() {
        vec2 px = fwidth(vP), a = abs(vP);
        // Lines are at least about two pixels wide however far away the plate is.
        vec2 w = max(vec2(0.5), 1.0 * px);
        vec2 line = 1.0 - smoothstep(w - 0.5 * px, w + 0.5 * px, a);
        vec2 edge = max(a - w, 0.0) / max(vec2(1.0), 1.8 * px);
        vec2 halo = exp(-edge * edge);
        vec2 along = 1.0 - smoothstep(0.6 * ARM, ARM, a.yx);
        line *= along; halo *= along;
        float core = max(line.x, line.y), rim = max(halo.x, halo.y);
        gl_FragColor = vec4(mix(vec3(0.05, 0.028, 0.012), vec3(1.5, 1.42, 1.25), core), max(core * 0.95, rim * 0.62) * uAlpha);
      }`,
  });
}

// Aims the batter pot. The landing point is the first surface the pointer's ray meets: plate,
// cup wall, cup floor or the batter already in the cup. The cross, the end of the stream and
// the batter all use that one point, so they agree at any camera angle.
export class PourAim {
  constructor({ scene, center, holes, batter, stream }) {
    this.center = center; this.holes = holes; this.batter = batter; this.stream = stream;
    this.on = false;
    this.point = new THREE.Vector3();        // landing point, world space
    this.shift = new THREE.Vector2();        // landing point relative to the pointer's place on the plate top
    this.pile = null; this.rise = 0; this.asking = false;
    this.grip = 0; this.from = new THREE.Vector3();
    const g = new THREE.PlaneGeometry(2.4 * ARM, 2.4 * ARM).rotateX(-Math.PI / 2);
    this.cross = new THREE.Mesh(g, crossMaterial());
    this.cross.name = 'pour-cross';
    this.cross.renderOrder = 20; this.cross.visible = false;
    scene.add(this.cross);
    this._p = new THREE.Vector3(); this._ray = new THREE.Raycaster();
  }

  // What stands in a cup above its floor: a lifted-in shell, or batter (m, plate top = 0).
  _top(i) {
    const s = this.holes[i].shell;
    return -D + (s ? s.height + (s.lid ? s.gap + s.lid.height : 0) : Math.max(0, this.batter.stats[i].level));
  }
  _surface(x, z) {
    const i = this.holes.findIndex((h) => Math.hypot(x - h.pos.x, z - h.pos.z) < R);
    if (i < 0) return 0;
    const p = this.holes[i].pos;
    return Math.max(cupY(Math.hypot(x - p.x, z - p.z)), this._top(i));
  }
  // A stream piles batter up under itself, above the cup's mean level. The cross and the end of
  // the stream ride on the pile; the aim does not, or it would slide toward the viewer as the pile shoots up.
  _ride(dt) {
    const p = this.point, c = this.center, up = this.pile === null ? 0 : Math.max(0, c.y + this.pile - p.y);
    this.rise += (up - this.rise) * (1 - Math.exp(-dt * 60));
    if (this.asking) return;
    this.asking = true;
    this.batter.probe(p.x - c.x, p.z - c.z).then((y) => { this.pile = y; }, () => {}).finally(() => { this.asking = false; });
  }

  aim(ray) {
    const c = this.center, o = ray.origin, d = ray.direction, p = this._p;
    this.on = false;
    if (d.y > -1e-3) return;
    let hi = 0.001;
    for (let i = 0; i < this.holes.length; i++) hi = Math.max(hi, this._top(i) + 0.001);
    const at = (y) => p.copy(o).addScaledVector(d, (c.y + y - o.y) / d.y);
    const under = (y) => { at(y); return y <= this._surface(p.x, p.z); };
    const n = 48, step = (hi + D) / n;
    let a = hi, b = -D;
    for (let k = 1; k <= n; k++) { const y = hi - k * step; if (under(y)) { b = y; break; } a = y; }
    for (let k = 0; k < 10; k++) { const m = (a + b) / 2; if (under(m)) b = m; else a = m; }
    at(b);
    // Filling heaps up above its cup and hangs over the rim, so it is hit on its own skin.
    const skins = this.holes.flatMap((h) => [h.shell?.filling?.mesh, h.filling?.mesh, h.spill?.mesh]).filter(Boolean);
    if (skins.length) {
      this._ray.set(o, d); this._ray.far = p.distanceTo(o);
      const hit = this._ray.intersectObjects(skins, false)[0];
      if (hit) p.copy(hit.point);
    }
    this.on = Math.abs(p.x - c.x) < GRILL.plateW / 2 - EDGE && Math.abs(p.z - c.z) < GRILL.plateD / 2 - EDGE;
    if (this.on) this.point.copy(p);
  }

  // Where the spout tip goes, given `flat`, the pointer's place on the plate top. The tip stays
  // locked to the pointer; only the jump in depth at a cup's near rim is eased.
  tip(flat, dt, out) {
    const k = 1 - Math.exp(-dt * 18), s = this.shift;
    s.x += ((this.on ? this.point.x - flat.x : 0) - s.x) * k;
    s.y += ((this.on ? this.point.z - flat.z : 0) - s.y) * k;
    out.x = flat.x + s.x; out.z = flat.z + s.y;
    return out;
  }
  rest() { this.grip = 0; }
  // Moves the pot from wherever it was picked up into the hand, then holds it there.
  carry(holder, target, dt) {
    if (this.grip === 0) this.from.copy(holder.position);
    if (this.grip < 1) {
      this.grip = Math.min(1, this.grip + dt / REACH);
      holder.position.lerpVectors(this.from, target, THREE.MathUtils.smoothstep(this.grip, 0, 1));
      return;
    }
    holder.position.set(target.x, holder.position.y + (target.y - holder.position.y) * (1 - Math.exp(-dt * 16)), target.z);
  }
  get ready() { return this.grip >= 1; }

  // Cross and stream for this frame; `tip` is the spout, `time` drives the stream's flicker.
  draw(dt, { held, pouring, tip, time }) {
    const u = this.cross.material.uniforms.uAlpha, show = held && this.on;
    u.value += ((show ? 1 : 0) - u.value) * (1 - Math.exp(-dt * 20));
    this.cross.visible = held && u.value > 0.01;
    if (!held) u.value = 0;
    if (show) { this._ride(dt); this.cross.position.copy(this.point); this.cross.position.y += this.rise; }
    const st = this.stream;
    st.visible = pouring;
    if (!pouring) return;
    const run = this._p.subVectors(this.cross.position, tip), len = Math.max(0.005, run.length()), w = 0.0042 + 0.0006 * Math.sin(time * 31);
    st.position.copy(tip);
    st.quaternion.setFromUnitVectors(DOWN, run.divideScalar(len));
    st.scale.set(w, len, w);
  }
}
