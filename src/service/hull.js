import * as THREE from 'three';

const AROUND = 24, DOWN = 12, NEAR = Math.cos(0.24);
const _d = new THREE.Vector3();

// Calls `fn` with every vertex under `root`, in the space of `frame`, as the picture shows it:
// `getVertexPosition` bends what hangs on bones, which the position attribute alone does not. It
// needs `bindMatrixInverse`, which `updateWorldMatrix` leaves behind.
export function eachVertex(root, frame, fn, skip = null) {
  const v = new THREE.Vector3(), back = new THREE.Matrix4(), m = new THREE.Matrix4();
  frame.updateWorldMatrix(true, true); back.copy(frame.matrixWorld).invert();
  const walk = (o) => {
    if (skip?.has(o)) return;
    if (o.isMesh) {
      if (o.isSkinnedMesh) o.bindMatrixInverse.copy(o.matrixWorld).invert();
      m.multiplyMatrices(back, o.matrixWorld);
      for (let i = 0; i < o.geometry.attributes.position.count; i++) fn(o.getVertexPosition(i, v).applyMatrix4(m), o);
    }
    o.children.forEach(walk);
  };
  walk(root);
}

// A body or a head as its distance from the middle in every direction, to keep paws out of it.
export class Hull {
  // Like all of the measuring in small steps, for src/core/jobs.js. `whole` goes round the outermost
  // points of toes and heels instead of evening them out.
  *from(points, whole = false) {
    const box = new THREE.Box3().setFromPoints(points);
    this.middle = box.getCenter(new THREE.Vector3()); this.size = box.getSize(new THREE.Vector3());
    this.r = new Float32Array((AROUND + 1) * (DOWN + 1));
    const rays = points.map((p) => { const d = p.clone().sub(this.middle), l = d.length(); return [d.x / l, d.y / l, d.z / l, l]; });
    for (let j = 0; j <= DOWN; j++) { yield; for (let i = 0; i <= AROUND; i++) {
      const a = (i / AROUND) * Math.PI * 2, b = (j / DOWN) * Math.PI, x = Math.sin(a) * Math.sin(b), y = Math.cos(b), z = Math.cos(a) * Math.sin(b);
      let sum = 0, weight = 0, best = -1, at = 0, most = 0;
      for (const [dx, dy, dz, l] of rays) {
        const c = x * dx + y * dy + z * dz;
        if (c > best) { best = c; at = l; }
        if (c > NEAR) { sum += (c - NEAR) * l; weight += c - NEAR; most = Math.max(most, l); }
      }
      this.r[j * (AROUND + 1) + i] = whole && most ? most : weight ? sum / weight : at;
    } }
    return this;
  }
  _reach(d) {
    const u = ((Math.atan2(d.x, d.z) / (Math.PI * 2) + 1) % 1) * AROUND, v = Math.acos(THREE.MathUtils.clamp(d.y, -1, 1)) / Math.PI * DOWN;
    const i = Math.min(AROUND - 1, Math.floor(u)), j = Math.min(DOWN - 1, Math.floor(v)), a = u - i, b = v - j, k = j * (AROUND + 1) + i, r = this.r;
    return (r[k] * (1 - a) + r[k + 1] * a) * (1 - b) + (r[k + AROUND + 1] * (1 - a) + r[k + AROUND + 2] * a) * b;
  }
  // How deep a point is inside; negative outside.
  depth(p) { const l = _d.subVectors(p, this.middle).length(); return this._reach(_d.divideScalar(l || 1)) - l; }
  // Moves a point straight out until it is `gap` away from the surface.
  push(p, gap) { const d = this.depth(p) + gap; if (d > 0) p.addScaledVector(_d, d); return p; }
}
