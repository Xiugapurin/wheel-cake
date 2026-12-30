import * as THREE from 'three';
import { LAYOUT } from '../layout.js';
import { canvasTex } from '../core/materials.js';
import { makeFbm } from '../core/noise.js';
import { easeInOut } from '../fx.js';
import { SERVICE } from './config.js';

const { w: W, d: D, h: H } = LAYOUT.bag;
const UP = new THREE.Vector3(0, 1, 0);
const ROWS = 14, SIDES = [[1, 18], [2, 10], [3, 18], [4, 10]];
const crumple = makeFbm(131, 5, 3, 0.55);
const SANS = '"PingFang TC","Heiti TC","Noto Sans TC",sans-serif';

// A point of the paper: `side` 1 front, 2 right, 3 back, 4 left, `s` along it, `v` up it, `full` 0..1.
// Every side leaves its corners alone, so the four meet in crisp folds.
function paper(side, s, v, full, out) {
  const across = side % 2, len = across ? W : D, wide = 1 + 0.05 * v, deep = 1 + (0.1 + 0.08 * full) * v;
  const mid = Math.sin(Math.PI * s), n = crumple(s * 0.8 + side * 0.23, v * 0.7) - 0.5;
  let push = n * 0.007 * mid * (0.4 + v);
  if (across) push += mid * Math.sin(Math.PI * Math.min(1, 0.12 + v)) * (-0.004 + 0.012 * full);
  // The gusset: the narrow sides are folded inward along their middle.
  else push -= (1 - Math.abs(2 * s - 1)) * THREE.MathUtils.smoothstep(v, 0.15, 0.9) * (0.017 - 0.012 * full);
  const a = (s - 0.5) * len, b = (across ? D * deep : W * wide) / 2 + push, along = a * (across ? wide : deep);
  if (side === 1) out.set(along, 0, b); else if (side === 2) out.set(b, 0, -along); else if (side === 3) out.set(-along, 0, -b); else out.set(-b, 0, along);
  return out.setY(v * H);
}

function printTexture() {
  return canvasTex(512, 448, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    c.strokeStyle = c.fillStyle = '#a5201b'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineWidth = 9; c.beginPath(); c.arc(w / 2, 132, 96, 0, 7); c.stroke();
    c.lineWidth = 5; c.beginPath(); c.arc(w / 2, 132, 80, 0, 7); c.stroke();
    c.font = `900 92px ${SANS}`; c.fillText('福', w / 2, 137);
    c.font = `900 118px ${SANS}`; c.fillText('紅豆餅', w / 2, 318);
    c.font = `700 40px ${SANS}`; c.fillText('現 烤 ・ 趁 熱 吃', w / 2, 410);
  });
}

let shared = null;
const assets = (M) => (shared ??= {
  kraft: Object.assign(M.kraft.clone(), { side: THREE.DoubleSide }),
  print: new THREE.MeshStandardMaterial({ map: printTexture(), transparent: true, opacity: 0.88, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
});

// Cakes stand on edge in the bag, three side by side and two deep.
const SLOT = { pitch: 0.041, thick: 0.043, r: 0.036, y: [0.081, 0.124] };
const slotAt = (i) => {
  const col = [0, -1, 1][i % 3];
  return { x: col * SLOT.pitch, y: SLOT.y[i < 3 ? 0 : 1], z: (i % 2 ? -1 : 1) * 0.004, lean: col * -0.05 + (i % 2 ? 0.06 : -0.04) };
};

// An open paper bag that stands on the counter and bulges as it is filled.
export class PaperBag {
  constructor(M) {
    const A = assets(M);
    if (!A.tuned) { A.tuned = true; A.kraft.color.set(0xc9b89c); }
    this.group = new THREE.Group(); this.group.name = 'bag';
    const pos = [], uv = [], idx = [];
    this.at = [];                     // [side, s, v] of every vertex
    for (const [side, cols] of SIDES) {
      const first = this.at.length;
      for (let j = 0; j <= ROWS; j++) for (let i = 0; i <= cols; i++) {
        this.at.push([side, i / cols, j / ROWS, j === ROWS && i % 2 ? 0.0022 : 0]);
        pos.push(0, 0, 0); uv.push((i / cols) * (side % 2 ? W : D) + side * 0.17, (j / ROWS) * H);
        if (i < cols && j < ROWS) { const a = first + j * (cols + 1) + i, b = a + cols + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
      }
    }
    const base = pos.length / 3;
    for (const [x, z] of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) { pos.push(x * W / 2, 0.0008, z * D / 2); uv.push(x * W / 2, z * D / 2); }
    idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); this.geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); this.geo.setIndex(idx);
    this.mesh = new THREE.Mesh(this.geo, A.kraft);
    this.printGeo = new THREE.PlaneGeometry(1, 1, 12, 10);
    this.print = new THREE.Mesh(this.printGeo, A.print);
    this.spots = Array.from({ length: this.printGeo.attributes.uv.count }, (_, i) => [0.2 + 0.6 * this.printGeo.attributes.uv.getX(i), 0.16 + 0.6 * this.printGeo.attributes.uv.getY(i)]);
    for (const m of [this.mesh, this.print]) { m.receiveShadow = true; this.group.add(m); }
    this.mesh.castShadow = true;
    this.hit = new THREE.Mesh(new THREE.BoxGeometry(W + 0.012, H + 0.012, D + 0.02), new THREE.MeshBasicMaterial({ visible: false }));
    this.hit.position.y = H / 2;
    this.group.add(this.hit);
    this.cakes = [];
    this.landed = 0; this.full = 0; this.shape(0);
  }
  get count() { return this.cakes.length; }
  get top() { return SLOT.y[1] + SLOT.r + 0.004; }
  get isFull() { return this.cakes.length >= SERVICE.bagHolds; }
  // Nothing is still on its way in or out.
  get still() { return this.landed === this.cakes.length; }

  shape(full) {
    this.full = full;
    const v = new THREE.Vector3(), p = this.geo.attributes.position, q = this.printGeo.attributes.position;
    this.at.forEach(([side, s, h, tooth], i) => { paper(side, s, h, full, v); p.setXYZ(i, v.x, v.y + tooth, v.z); });
    this.spots.forEach(([s, h], i) => { paper(1, s, h, full, v); q.setXYZ(i, v.x, v.y, v.z + 0.0003); });
    for (const g of [this.geo, this.printGeo]) { g.attributes.position.needsUpdate = true; g.computeVertexNormals(); g.computeBoundingSphere(); }
  }

  // Lets a cake fly in from where it is.
  take(cake, tweens, landed) {
    const g = cake.group, i = this.cakes.push(cake) - 1, slot = slotAt(i);
    cake.moving = true;
    this.group.attach(g);
    const p0 = g.position.clone(), q0 = g.quaternion.clone(), over = H + 0.055, fit = Math.min(1, SLOT.thick / cake.h, SLOT.r / cake.r);
    // Its own upright axis ends up along the bag's width.
    const q1 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2 + slot.lean).multiply(new THREE.Quaternion().setFromAxisAngle(UP, i * 1.7));
    const mid = (cake.flip ? 0.5 : -0.5) * cake.h * fit, p1 = new THREE.Vector3(0, mid, 0).applyQuaternion(q1).add(new THREE.Vector3(slot.x, slot.y, slot.z));
    tweens.add(0.85, (k) => {
      const fly = easeInOut(Math.min(1, k / 0.68)), drop = THREE.MathUtils.clamp((k - 0.68) / 0.32, 0, 1), y1 = p1.y - slot.y + over;
      g.position.lerpVectors(p0, p1, fly);
      g.position.y = THREE.MathUtils.lerp(p0.y, y1, fly) + Math.sin(fly * Math.PI) * 0.07 - (y1 - p1.y) * drop * drop;
      g.quaternion.slerpQuaternions(q0, q1, fly);
      g.scale.setScalar(THREE.MathUtils.lerp(1, fit, fly));
    }, () => {
      this.landed++;
      const from = this.full, to = this.landed / SERVICE.bagHolds;
      tweens.add(0.3, (k) => { this.shape(from + (to - from) * k); this.group.scale.set(1 + 0.02 * Math.sin(k * Math.PI), 1 - 0.035 * Math.sin(k * Math.PI), 1); });
      landed?.();
    }, (k) => k);
  }
  // Gives up everything in it, the last one in first; the cakes keep their place in the world.
  empty(into) {
    const out = this.cakes.reverse();
    this.cakes = []; this.landed = 0;
    for (const c of out) { into.attach(c.group); c.moving = false; }
    return out;
  }
  // Stands up on the counter out of the flat sheet it was.
  unfold(tweens, done) {
    const { at: [x, y, z], yaw } = LAYOUT.bag, g = this.group;
    this.shape(0);
    g.rotation.set(0, yaw, 0);
    tweens.add(0.5, (k) => {
      g.position.set(x, y + 0.09 * (1 - k) * (1 - k), z);
      g.scale.set(1, 0.7 + 0.3 * k, 0.06 + 0.94 * k);
    }, done);
  }
}
