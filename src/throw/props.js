import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FLAVOR_INDEX, dress, noise3 } from '../filling/look.js';
import { getFillingMaterial } from '../filling/pile.js';

const RING = 6, STEPS = 12;
const _t = new THREE.Vector3(), _n = new THREE.Vector3(), _c = new THREE.Vector3(), _p = Array.from({ length: STEPS + 1 }, () => new THREE.Vector3());

// Sticky strings, each from one point of the world to another.
export class Cords {
  constructor(root, n, look) {
    const v = n * (STEPS + 1) * RING, idx = [], g = this.geometry = new THREE.BufferGeometry();
    for (let s = 0; s < n; s++) for (let i = 0; i < STEPS; i++) for (let j = 0; j < RING; j++) { const a = (s * (STEPS + 1) + i) * RING, b = a + RING, k = (j + 1) % RING; idx.push(a + j, a + k, b + j, a + k, b + k, b + j); }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(v * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(Float32Array.from({ length: v * 3 }, (_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setIndex(idx); dress(g, 0, look);
    this.mesh = new THREE.Mesh(g, getFillingMaterial()); this.mesh.frustumCulled = false; this.mesh.name = 'cords';
    root.add(this.mesh);
  }
  // `fat` at the ends, thinner the longer it is drawn.
  set(s, a, b, fat, sag = 0) {
    const g = this.geometry.attributes, len = a.distanceTo(b), thin = fat / (1 + len / 0.09);
    for (let q = 0; q <= STEPS; q++) { const t = q / STEPS; _p[q].lerpVectors(a, b, t); _p[q].y -= sag * 4 * t * (1 - t); }
    for (let q = 0; q <= STEPS; q++) {
      _t.subVectors(_p[Math.min(STEPS, q + 1)], _p[Math.max(0, q - 1)]).normalize(); _n.set(-_t.z, 0, _t.x); if (_n.lengthSq() < 1e-6) _n.set(1, 0, 0);
      _n.normalize(); _c.crossVectors(_t, _n);
      const r = thin + (fat * 1.8 - thin) * Math.abs(2 * q / STEPS - 1) ** 5;
      for (let j = 0; j < RING; j++) {
        const w = j / RING * 2 * Math.PI, x = Math.cos(w), y = Math.sin(w), v = (s * (STEPS + 1) + q) * RING + j, nx = _n.x * x + _c.x * y, ny = _n.y * x + _c.y * y, nz = _n.z * x + _c.z * y;
        g.normal.setXYZ(v, nx, ny, nz); g.position.setXYZ(v, _p[q].x + nx * r, _p[q].y + ny * r, _p[q].z + nz * r);
      }
    }
    g.position.needsUpdate = g.normal.needsUpdate = true;
  }
  dispose() { this.mesh.removeFromParent(); this.geometry.dispose(); }
}

const ball = (x, y, z, a, b, c, w = 14, h = 10) => new THREE.SphereGeometry(1, w, h).scale(a, b, c).translate(x, y, z);
const part = (parent, list, look, at = [0, 0, 0]) => {
  const g = mergeGeometries(list), m = new THREE.Mesh(dress(g, 0, look), getFillingMaterial());
  for (const q of list) q.dispose();
  g.deleteAttribute('uv'); m.castShadow = m.receiveShadow = true; m.position.set(...at); parent.add(m);
  return m;
};

// A little lobster that has been in the salad all along. It holds on with its claws at the origin
// and hangs down -y, its back to +z.
export function lobster() {
  const root = new THREE.Group(), red = { tint: (x, y, z) => new THREE.Color('#d4350f').lerp(new THREE.Color('#ff8a4a'), THREE.MathUtils.smoothstep(noise3(x * 90, y * 90, z * 90), 0.1, 0.9) * 0.45), rough: 0.24 }, black = { tint: '#0b0706', rough: 0.12 };
  const body = new THREE.Group(); body.position.set(0, -0.034, 0.02); root.add(body);
  part(body, [ball(0, -0.014, 0, 0.0145, 0.022, 0.0125), ball(0, 0.004, 0.002, 0.0115, 0.011, 0.0105), ...[-1, 1].flatMap((s) => [0, 1, 2].map((i) => new THREE.CapsuleGeometry(0.0016, 0.016, 3, 6).rotateZ(s * (1.05 + i * 0.25)).translate(s * 0.0195, -0.008 - i * 0.008, 0)))], red);
  part(body, [-1, 1].map((s) => ball(s * 0.0062, 0.0105, 0.0098, 0.0037, 0.0043, 0.0037, 10, 8)), black);
  part(body, [-1, 1].map((s) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0.004, 0.012, 0.006], [0.018, 0.03, 0.022], [0.034, 0.034, 0.036]].map(([x, y, z]) => new THREE.Vector3(s * x, y, z))), 10, 0.0009, 5)), red);
  const tail = []; let at = body, y = -0.034;
  for (let i = 0; i < 4; i++) {
    const j = new THREE.Group(); j.position.set(0, y, 0); at.add(j); tail.push(j); at = j; y = -0.0105;
    part(j, i < 3 ? [ball(0, -0.005, 0, 0.0128 - i * 0.0016, 0.0078, 0.0105 - i * 0.0014)] : [-0.8, -0.4, 0, 0.4, 0.8].map((a) => ball(0, -0.011, 0, 0.0052, 0.0115, 0.0022, 10, 8).rotateZ(a)), red);
  }
  const claws = [-1, 1].map((s) => {
    const arm = new THREE.Group(); arm.position.set(s * 0.011, -0.03, 0.014); root.add(arm);
    part(arm, [new THREE.CapsuleGeometry(0.0034, 0.02, 4, 8).rotateZ(-s * 0.32).translate(s * 0.004, 0.011, 0)], red);
    const hand = new THREE.Group(); hand.position.set(s * 0.008, 0.024, 0); hand.rotation.z = s * 0.35; arm.add(hand);
    part(hand, [ball(0, 0.007, 0, 0.0105, 0.0125, 0.0075), ball(s * 0.005, 0.021, 0, 0.0048, 0.0125, 0.0045).rotateZ(s * 0.12)], red);
    const thumb = part(hand, [ball(0, 0.0095, 0, 0.0038, 0.0112, 0.004)], red, [-s * 0.0062, 0.0105, 0]);
    return { arm, hand, thumb, s };
  });
  return {
    root,
    // `grip` 0 open … 1 shut, `wag` how the tail curls, `kick` how wildly it all jerks about.
    pose(grip, wag, kick) { for (const c of claws) { c.thumb.rotation.z = c.s * (0.75 * (1 - grip) - 0.1); c.arm.rotation.x = kick * 0.12 * c.s; } tail.forEach((j) => { j.rotation.x = wag; }); body.rotation.z = kick * 0.35; },
    dispose() { root.removeFromParent(); root.traverse((o) => o.geometry?.dispose()); },
  };
}

// Marshmallow blown up like chewing gum.
export function bubble() {
  const g = new THREE.SphereGeometry(1, 30, 22), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + 0.045 * noise3(x * 1.7 + 3, y * 1.7, z * 1.7); p.setXYZ(i, x * k, y * k, z * k); }
  g.deleteAttribute('uv'); g.computeVertexNormals(); dress(g, FLAVOR_INDEX.oreo);
  const rest = g.attributes.aRest; for (let i = 0; i < rest.array.length; i++) rest.array[i] *= 0.05;
  const m = new THREE.Mesh(g, getFillingMaterial()); m.castShadow = m.receiveShadow = true; m.name = 'bubble';
  return m;
}
