import * as THREE from 'three';

// Shapes are smooth blends of ellipsoids turned into one closed skin, and markings are
// painted into a single generated texture, so a whole animal needs very few materials.

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const step = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const known = new Map();
export const hex = (h) => { let c = known.get(h); if (!c) known.set(h, c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)); return c; };
export const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
// 1 inside an ellipse, 0 outside, with a soft border
export const spot = (x, y, cx, cy, rx, ry, soft = 0.18) => 1 - step(1 - soft, 1 + soft, Math.hypot((x - cx) / rx, (y - cy) / ry));

const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
export { smin };
function ellipsoid(x, y, z, r) {
  const k0 = Math.hypot(x / r[0], y / r[1], z / r[2]), k1 = Math.hypot(x / (r[0] * r[0]), y / (r[1] * r[1]), z / (r[2] * r[2]));
  return k1 < 1e-9 ? -Math.min(...r) : k0 * (k0 - 1) / k1;
}
// blobs: [center, radii, blend, sides]; sides = 1 mirrors the blob to -x, a negative blend carves it out
export function blend(blobs) {
  const all = blobs.flatMap(([c, r, k = 0.04, m]) => (m ? [[c, r, k], [[-c[0], c[1], c[2]], r, k]] : [[c, r, k]]));
  return (x, y, z) => {
    let d = 1e3;
    for (const [c, r, k] of all) {
      const e = ellipsoid(x - c[0], y - c[1], z - c[2], r);
      d = d > 999 ? e : k > 0 ? smin(d, e, k) : -smin(-d, e, -k);
    }
    return d;
  };
}
export function hit(f, o, d, far = 0.6) {
  const at = (t) => f(o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t);
  let out = far, t = far;
  while (t > 0 && at(t) > 0) { out = t; t -= 0.012; }
  let inn = Math.max(t, 0);
  for (let i = 0; i < 12; i++) { const m = (out + inn) / 2; if (at(m) > 0) out = m; else inn = m; }
  return (out + inn) / 2;
}

const SIZE = 1024, GUTTER = 4;
export class Skin {
  constructor() {
    this.data = new Uint8Array(SIZE * SIZE * 4).fill(255);
    this.x = this.y = this.row = 0;
  }

  _tile(w, h) {
    if (this.x + w > SIZE) { this.x = 0; this.y += this.row; this.row = 0; }
    if (this.y + h > SIZE) throw new Error('customer skin texture is full');
    const t = [this.x, this.y]; this.x += w; this.row = Math.max(this.row, h); return t;
  }

  // A closed surface point(u, v) -> [x, y, z], u running round and v from pole to pole.
  // Generators, like everything that calls them: one row of points or texels per step.
  *surface(nu, nv, [tw, th], point, paint) {
    const P = [], pos = [], nor = [], uv = [], idx = [], [tx, ty] = this._tile(tw, th), w = tw - 2 * GUTTER, h = th - 2 * GUTTER;
    for (let j = 0; j <= nv; j++) { for (let i = 0; i < nu; i++) P.push(point(i / nu, j / nv)); P.push(P[P.length - nu]); yield; }
    const at = (i, j) => P[j * (nu + 1) + i], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const p = at(i, j), c = Math.min(Math.max(j, 1), nv - 1);
      let n = [0, 0, 0];
      const across = (a, b) => { const s = sub(at((a + 1) % nu, b), at((a - 1 + nu) % nu, b)), t = sub(at(a, b + 1), at(a, b - 1)); return [t[1] * s[2] - t[2] * s[1], t[2] * s[0] - t[0] * s[2], t[0] * s[1] - t[1] * s[0]]; };
      if (j === 0 || j === nv) for (let a = 0; a < nu; a++) { const q = across(a, c); n = [n[0] + q[0], n[1] + q[1], n[2] + q[2]]; } else n = across(i % nu, j);
      const l = Math.hypot(...n) || 1;
      pos.push(...p); nor.push(n[0] / l, n[1] / l, n[2] / l);
      uv.push((tx + GUTTER + (i / nu) * w) / SIZE, (ty + GUTTER + (j / nv) * h) / SIZE);
      if (i < nu && j < nv) { const a = j * (nu + 1) + i, b = a + nu + 1; if (j > 0) idx.push(a, b, a + 1); if (j < nv - 1) idx.push(a + 1, b, b + 1); }
    }
    yield;
    for (let y = 0; y < th; y++) { if (y % 2 === 0) yield; for (let x = 0; x < tw; x++) {
      const u = (((x - GUTTER + 0.5) / w) % 1 + 1) % 1 * nu, v = clamp((y - GUTTER + 0.5) / h) * nv, i = Math.min(Math.floor(u), nu - 1), j = Math.min(Math.floor(v), nv - 1), a = u - i, b = v - j;
      const A = at(i, j), B = at(i + 1, j), C = at(i, j + 1), D = at(i + 1, j + 1), wa = (1 - a) * (1 - b), wb = a * (1 - b), wc = (1 - a) * b, wd = a * b;
      const c = paint(A[0] * wa + B[0] * wb + C[0] * wc + D[0] * wd, A[1] * wa + B[1] * wb + C[1] * wc + D[1] * wd, A[2] * wa + B[2] * wb + C[2] * wc + D[2] * wd), o = ((ty + y) * SIZE + tx + x) * 4;
      for (let k = 0; k < 3; k++) this.data[o + k] = clamp(c[k]) * 255;
    } }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
  }

  // Skin of a blend as seen from `c`; `puff` lifts clothing off the body
  *blob(f, c, nu, nv, tile, paint, puff) {
    return yield* this.surface(nu, nv, tile, (u, v) => {
      const a = (u - 0.5) * Math.PI * 2, b = v * Math.PI, d = [Math.sin(a) * Math.sin(b), Math.cos(b), Math.cos(a) * Math.sin(b)];
      let r = hit(f, c, d);
      if (puff) r += puff(c[0] + d[0] * r, c[1] + d[1] * r, c[2] + d[2] * r);
      return [c[0] + d[0] * r, c[1] + d[1] * r, c[2] + d[2] * r];
    }, paint);
  }

  // Rounded limb along a curve; r(t) is its radius
  *limb(pts, r, nu, nv, tile, paint) {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), turns = 48, { normals } = curve.computeFrenetFrames(turns); // carried along, so a curl never flips the ring
    return yield* this.surface(nu, nv, tile, (u, v) => {
      const cap = 0.22, t = clamp((v - cap) / (1 - 2 * cap)), e = v < cap ? (1 - v / cap) : v > 1 - cap ? (v - 1 + cap) / cap : 0, s = v < cap ? -1 : 1;
      const p = curve.getPointAt(t), d = curve.getTangentAt(t), R = r(t), i = Math.min(Math.floor(t * turns), turns - 1), x = normals[i].clone().lerp(normals[i + 1], t * turns - i);
      x.addScaledVector(d, -x.dot(d)).normalize();
      const y = new THREE.Vector3().crossVectors(x, d), a = u * Math.PI * 2, q = R * Math.cos(e * Math.PI / 2);
      p.addScaledVector(d, s * R * Math.sin(e * Math.PI / 2)).addScaledVector(x, Math.cos(a) * q).addScaledVector(y, Math.sin(a) * q);
      return [p.x, p.y, p.z];
    }, paint);
  }

  // One closed skin hanging from the origin down -y, its rings spread evenly along the outline.
  // `cuts` are heights that need a ring of their own, for a cuff.
  *hanging(f, low, cuts, nu, nv, tile, paint) {
    const end = (sign, from) => { let a = 0, b = from; for (let i = 0; i < 16; i++) { const m = (a + b) / 2; if (f(0, m, 0) > 0) b = m; else a = m; } return a - sign * 1e-5; };
    const top = end(1, 0.2), bottom = end(-1, low), n = 72, ys = [], run = [0], wide = (y) => (hit(f, [0, y, 0], [1, 0, 0], 0.13) + hit(f, [0, y, 0], [0, 0, 1], 0.13)) / 2;
    for (let i = 0; i <= n; i++) ys.push((top + bottom) / 2 + (top - bottom) / 2 * Math.cos(i / n * Math.PI));
    const w = ys.map(wide); w[0] = w[n] = 0; yield;
    for (let i = 1; i <= n; i++) run.push(run[i - 1] + Math.hypot(ys[i] - ys[i - 1], w[i] - w[i - 1]));
    const rings = Array.from({ length: nv + 1 }, (_, j) => { const at = j / nv * run[n]; let i = 1; while (i < n && run[i] < at) i++; return ys[i - 1] + (ys[i] - ys[i - 1]) * (at - run[i - 1]) / (run[i] - run[i - 1]); });
    for (const y of cuts) { let k = 1; for (let j = 1; j < nv; j++) if (Math.abs(rings[j] - y) < Math.abs(rings[k] - y)) k = j; rings[k] = y; }
    return yield* this.surface(nu, nv, tile, (u, v) => {
      const j = Math.round(v * nv), y = rings[j], a = (u - 0.5) * Math.PI * 2, d = [Math.sin(a), 0, Math.cos(a)], q = j === 0 || j === nv ? 0 : hit(f, [0, y, 0], d, 0.13);
      return [d[0] * q, y, d[2] * q];
    }, paint);
  }

  texture() {
    const t = new THREE.DataTexture(this.data, SIZE, SIZE);
    t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.anisotropy = 4;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
    return t;
  }
}

let felt;
export function* feltBump() {
  if (felt) return felt;
  const n = 256, d = new Uint8Array(n * n * 4); let s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647), h = new Float32Array(n * n);
  for (let i = 0; i < 5200; i++) {
    if (i % 500 === 0) yield;
    let x = rnd() * n, y = rnd() * n; const a = rnd() * Math.PI * 2, v = rnd() - 0.4;
    for (let k = 0; k < 9; k++) { h[(((y | 0) + n) % n) * n + (((x | 0) + n) % n)] += v; x += Math.cos(a + k * 0.12); y += Math.sin(a + k * 0.12); }
  }
  for (let i = 0; i < n * n; i++) d.set([1, 1, 1, 0].map((k) => (k ? clamp(0.5 + h[i] * 0.22) * 255 : 255)), i * 4);
  felt = new THREE.DataTexture(d, n, n);
  felt.wrapS = felt.wrapT = THREE.RepeatWrapping; felt.repeat.set(7, 7); felt.generateMipmaps = true;
  felt.minFilter = THREE.LinearMipmapLinearFilter; felt.magFilter = THREE.LinearFilter; felt.needsUpdate = true;
  return felt;
}

export function tint(g, color) {
  const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
