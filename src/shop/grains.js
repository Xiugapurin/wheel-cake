import * as THREE from 'three';

// What comes out of the spice jars, as tiny low-poly pieces merged into one mesh per cake, jar or
// sheet of paper. Every piece lies on the xz plane with y pointing away from what it lies on.
const MM = 1e-3;
const lin = (list) => list.map((h) => new THREE.Color(h));

function piece(points, idx, normals) {
  const pos = new Float32Array(points.flat().map((v) => v * MM));
  let nor = normals && new Float32Array(normals.flat());
  if (!nor) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    nor = g.attributes.normal.array;
  }
  return { pos, nor, idx, n: points.length };
}
// A crumb: a crooked low pyramid, `r` across and `h` high.
function crumb(r, h, sides, skew) {
  const ring = Array.from({ length: sides }, (_, i) => { const a = (i / sides) * 6.283 + skew, k = r * (0.72 + 0.28 * Math.sin(i * 2.4 + skew * 5)); return [Math.cos(a) * k, -0.05, Math.sin(a) * k]; });
  const points = [...ring, [r * 0.18 * Math.sin(skew * 7), h, r * 0.18 * Math.cos(skew * 5)]], idx = [];
  for (let i = 0; i < sides; i++) idx.push(i, sides, (i + 1) % sides);
  return piece(points, idx);
}
// A leaf or flake cut from a sheet: an outline round the origin, curled up by `curl` at the rim.
function sheet(outline, curl) {
  const points = [[0, 0.25, 0], ...outline.map(([x, z], i) => [x, 0.12 + curl * (0.5 + 0.5 * Math.sin(i * 2.1)), z])], idx = [];
  for (let i = 1; i <= outline.length; i++) idx.push(0, i % outline.length + 1, i);
  return piece(points, idx);
}
function seed(l, w, h) {
  const rings = 5, sides = 7, points = [[-l / 2, h * 0.35, 0]], idx = [];
  // Widest past the middle and drawn to a point at the other end.
  for (let i = 1; i < rings; i++) {
    const t = i / rings, k = Math.pow(Math.sin(Math.PI * Math.pow(t, 0.72)), 0.8);
    for (let j = 0; j < sides; j++) { const a = (j / sides) * 6.283; points.push([-l / 2 + l * t, h * 0.42 + Math.sin(a) * k * h / 2, Math.cos(a) * k * w / 2]); }
  }
  points.push([l / 2, h * 0.35, 0]);
  const v = (i, j) => 1 + (i - 1) * sides + (j % sides), end = points.length - 1;
  for (let j = 0; j < sides; j++) {
    idx.push(0, v(1, j), v(1, j + 1), end, v(rings - 1, j + 1), v(rings - 1, j));
    for (let i = 1; i < rings - 1; i++) idx.push(v(i, j), v(i + 1, j), v(i, j + 1), v(i, j + 1), v(i + 1, j), v(i + 1, j + 1));
  }
  return piece(points, idx);
}
function stem(l, r) {
  const points = [], idx = [];
  for (const [x, y, z] of [[-l / 2, 0.3, -0.5], [0, 0.55, 0.35], [l / 2, 0.25, -0.2]]) for (let j = 0; j < 4; j++) { const a = (j / 4) * 6.283; points.push([x, y + Math.sin(a) * r, z + Math.cos(a) * r]); }
  for (let i = 0; i < 2; i++) for (let j = 0; j < 4; j++) { const a = i * 4 + j, b = i * 4 + (j + 1) % 4; idx.push(a, a + 4, b, b, a + 4, b + 4); }
  return piece(points, idx);
}
const leaf = (s, k) => [[-3.6, -0.3], [-2.6, -1.9], [-1.5, -1.3], [-0.6, -3.1], [0.7, -2.6], [0.9, -1.2], [2.8, -1.9], [3.7, -0.2], [2.5, 0.5], [2.9, 2.1], [1.2, 2.7], [0.4, 1.3], [-1.1, 2.9], [-2.2, 1.7], [-1.9, 0.7]].filter((_, i) => i % k !== k - 1).map(([x, z]) => [x * s, z * s]);

// share: how often a shape comes up; tints: what it may be coloured. `throw` pieces leave the jar
// together and land within `scatter` metres of each other; a cake holds `most` throws; `rate`
// throws a second.
export const SPICE_LOOK = {
  chili: {
    throw: 8, scatter: 0.0032, most: 140, rate: 85,
    shapes: [
      { share: 0.9, size: [0.65, 1.3], tints: lin(['#760a02', '#8b0f03', '#5c0803', '#a52806', '#840c02']), shape: crumb(0.64, 0.42, 3, 0.4) },
      { share: 0.085, size: [0.7, 1.35], tints: lin(['#5a0703', '#720b03', '#8b1405']), shape: sheet([[-1.3, -0.4], [-0.4, -0.9], [0.9, -0.7], [1.4, 0.2], [0.5, 0.9], [-0.8, 0.7]], 0.5) },
      { share: 0.015, size: [0.8, 1.1], tints: lin(['#c98f35']), shape: seed(1.9, 1.4, 0.5) },
    ],
  },
  pepper: {
    throw: 3, scatter: 0.003, most: 130, rate: 62,
    shapes: [
      { share: 0.55, size: [0.7, 1.45], tints: lin(['#120d0a', '#1d1510', '#0c0a09', '#2b2018']), shape: crumb(1.12, 1, 5, 0.9) },
      { share: 0.36, size: [0.6, 1.25], tints: lin(['#17110d', '#241a13']), shape: crumb(0.9, 0.7, 4, 2.2) },
      { share: 0.09, size: [0.6, 1.05], tints: lin(['#7d6748', '#5e4a33']), shape: crumb(0.75, 0.5, 4, 1.6) },
    ],
  },
  sesame: {
    throw: 1, scatter: 0, most: 90, rate: 36,
    shapes: [
      { share: 0.84, size: [0.88, 1.12], tints: lin(['#ead7a6', '#e2c98e', '#f1e4c0', '#d9bb7a']), shape: seed(3.3, 2, 1) },
      { share: 0.16, size: [0.85, 1.05], tints: lin(['#15110f', '#221b17']), shape: seed(3.2, 1.9, 1) },
    ],
  },
  cilantro: {
    throw: 1, scatter: 0, most: 56, rate: 28,
    shapes: [
      { share: 0.42, size: [0.7, 1.15], tints: lin(['#2f6d1b', '#3b7f22', '#265a18', '#4b8f2a']), shape: sheet(leaf(1, 99), 1.1) },
      { share: 0.32, size: [0.6, 1.05], tints: lin(['#35761f', '#2a621a', '#468a28']), shape: sheet(leaf(0.72, 4), 0.8) },
      { share: 0.26, size: [0.7, 1.2], tints: lin(['#7fa645', '#6b9838', '#97b85c']), shape: stem(6.4, 0.42) },
    ],
  },
};

export const grainMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, side: THREE.DoubleSide });
// Light goes through a leaf: seen from behind it is as bright as from the front.
grainMaterial.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', '')); };
grainMaterial.customProgramCacheKey = () => 'grains';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _t = new THREE.Quaternion(), _s = new THREE.Vector3(), _v = new THREE.Vector3(), _e = new THREE.Euler(), UP = new THREE.Vector3(0, 1, 0);

// One random piece of a spice, to be put somewhere.
export function pickGrain(kind) {
  const { shapes } = SPICE_LOOK[kind];
  let r = Math.random(), s = shapes[0];
  for (const it of shapes) { s = it; if ((r -= it.share) < 0) break; }
  return { shape: s.shape, size: s.size[0] + Math.random() * (s.size[1] - s.size[0]), tint: s.tints[Math.floor(Math.random() * s.tints.length)], lum: 0.8 + Math.random() * 0.4 };
}

export class Grains {
  // Holds at most `cap` vertices; past that the oldest pieces give way.
  constructor(cap = Infinity) {
    this.cap = cap; this.room = 0; this.list = []; this.nv = this.ni = 0;
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), grainMaterial);
    this.mesh.receiveShadow = true; this.mesh.frustumCulled = false;
    this.mesh.raycast = () => {};
    this._grow(Math.min(cap, 1024));
  }
  _grow(room) {
    const old = this.mesh.geometry, g = new THREE.BufferGeometry(), had = old.attributes;
    for (const [k, Type, n, norm] of [['position', Float32Array, 3], ['normal', Int8Array, 4, true], ['color', Uint16Array, 4, true]]) {
      const a = new Type(room * n);
      if (had[k]) a.set(had[k].array.subarray(0, this.nv * n));
      g.setAttribute(k, new THREE.BufferAttribute(a, n, norm).setUsage(THREE.DynamicDrawUsage));
    }
    // No shape has more than six indices to a vertex.
    const idx = new Uint32Array(room * 6);
    if (old.index) idx.set(old.index.array.subarray(0, this.ni));
    g.setIndex(new THREE.BufferAttribute(idx, 1).setUsage(THREE.DynamicDrawUsage));
    g.setDrawRange(0, this.ni);
    old.dispose();
    this.mesh.geometry = g; this.room = room;
  }
  // Lays a piece at `at`, standing on `normal`, turned by `yaw` and tipped by up to `tip` radians.
  put(grain, at, normal = UP, yaw = Math.random() * 6.283, tip = 0.25) {
    _q.setFromUnitVectors(UP, normal).multiply(_t.setFromEuler(_e.set((Math.random() - 0.5) * 2 * tip, yaw, (Math.random() - 0.5) * 2 * tip)));
    this.set(grain, _m.compose(at, _q, _s.setScalar(grain.size)));
  }
  set({ shape, tint, lum }, matrix) {
    if (this.nv + shape.n > this.cap) this._forget();
    if (this.nv + shape.n > this.room) this._grow(Math.min(this.cap, Math.max(this.room * 2, this.nv + shape.n)));
    const g = this.mesh.geometry, P = g.attributes.position, N = g.attributes.normal, C = g.attributes.color, I = g.index, e = matrix.elements, v0 = this.nv, i0 = this.ni;
    const k = 1 / Math.hypot(e[0], e[1], e[2]);
    for (let v = 0; v < shape.n; v++) {
      const o = v0 + v, x = shape.pos[v * 3], y = shape.pos[v * 3 + 1], z = shape.pos[v * 3 + 2], a = shape.nor[v * 3] * k, b = shape.nor[v * 3 + 1] * k, c = shape.nor[v * 3 + 2] * k;
      P.array[o * 3] = e[0] * x + e[4] * y + e[8] * z + e[12]; P.array[o * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; P.array[o * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
      N.array[o * 4] = (e[0] * a + e[4] * b + e[8] * c) * 127; N.array[o * 4 + 1] = (e[1] * a + e[5] * b + e[9] * c) * 127; N.array[o * 4 + 2] = (e[2] * a + e[6] * b + e[10] * c) * 127;
      C.array[o * 4] = Math.min(1, tint.r * lum) * 65535; C.array[o * 4 + 1] = Math.min(1, tint.g * lum) * 65535; C.array[o * 4 + 2] = Math.min(1, tint.b * lum) * 65535; C.array[o * 4 + 3] = 65535;
    }
    for (let i = 0; i < shape.idx.length; i++) I.array[i0 + i] = v0 + shape.idx[i];
    this.nv += shape.n; this.ni += shape.idx.length;
    this.list.push({ v: v0, n: shape.n, i: i0, m: shape.idx.length, x: e[12], y: e[13], z: e[14] });
    for (const [a, from, n] of [[P, v0 * 3, shape.n * 3], [N, v0 * 4, shape.n * 4], [C, v0 * 4, shape.n * 4], [I, i0, shape.idx.length]]) { a.addUpdateRange(from, n); a.needsUpdate = true; }
    g.setDrawRange(0, this.ni);
  }
  // Drops the oldest quarter.
  _forget() {
    const kept = this.list.slice(this.list.length >> 2), { v, i } = kept[0], g = this.mesh.geometry;
    for (const [a, from, to] of [[g.attributes.position, v * 3, this.nv * 3], [g.attributes.normal, v * 4, this.nv * 4], [g.attributes.color, v * 4, this.nv * 4], [g.index, i, this.ni]]) { a.array.copyWithin(0, from, to); a.clearUpdateRanges(); a.addUpdateRange(0, to - from); a.needsUpdate = true; }
    for (let k = 0; k < this.ni - i; k++) g.index.array[k] -= v;
    for (const p of kept) { p.v -= v; p.i -= i; }
    this.list = kept; this.nv -= v; this.ni -= i;
  }
  clear() { this.list = []; this.nv = this.ni = 0; this.mesh.geometry.setDrawRange(0, 0); }
  // The pieces on either side of the vertical plane through the origin with normal `n`, after
  // moving them by `matrix`; none is cut in two.
  split(matrix, n) {
    const src = this.mesh.geometry, turn = new THREE.Matrix3().getNormalMatrix(matrix);
    return [1, -1].map((side) => {
      const mine = this.list.filter((p) => { _v.set(p.x, p.y, p.z).applyMatrix4(matrix); return (_v.dot(n) >= 0 ? 1 : -1) === side; });
      if (!mine.length) return null;
      const nv = mine.reduce((a, p) => a + p.n, 0), pos = new Float32Array(nv * 3), nor = new Int8Array(nv * 4), col = new Uint16Array(nv * 4), idx = [];
      let v = 0;
      for (const p of mine) {
        for (let k = 0; k < p.n; k++) {
          _v.fromBufferAttribute(src.attributes.position, p.v + k).applyMatrix4(matrix).toArray(pos, (v + k) * 3);
          _v.fromBufferAttribute(src.attributes.normal, p.v + k).applyMatrix3(turn).normalize().multiplyScalar(127).toArray(nor, (v + k) * 4);
        }
        col.set(src.attributes.color.array.subarray(p.v * 4, (p.v + p.n) * 4), v * 4);
        for (let k = 0; k < p.m; k++) idx.push(src.index.array[p.i + k] - p.v + v);
        v += p.n;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true)); g.setAttribute('color', new THREE.BufferAttribute(col, 4, true));
      g.setIndex(idx);
      return g;
    });
  }
  dispose() { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); }
}
