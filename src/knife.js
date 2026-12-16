import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { pbr, worldUV, canvasTex } from './core/materials.js';
import { makeFbm } from './core/noise.js';
import { LAYOUT } from './layout.js';

// ---------- cutting board ----------
const B = LAYOUT.board;
// Juice groove: a round-bottomed channel routed parallel to the edge.
export const GROOVE = { inset: 0.016, half: 0.0038, depth: 0.0026, corner: 0.014 };
const EDGE_R = 0.003;

function sdRoundRect(x, z, hx, hz, r) {
  const qx = Math.abs(x) - hx + r, qz = Math.abs(z) - hz + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - r;
}
// Height of the board's top surface relative to its nominal top plane (m, <= 0).
export function boardRelief(x, z) {
  const G = GROOVE;
  const d = Math.abs(sdRoundRect(x, z, B.w / 2 - G.inset, B.d / 2 - G.inset, G.corner));
  let y = d < G.half ? -G.depth * Math.sqrt(1 - (d / G.half) ** 2) : 0;
  const e = Math.min(B.w / 2 - Math.abs(x), B.d / 2 - Math.abs(z));
  if (e < EDGE_R) y -= EDGE_R - Math.sqrt(Math.max(0, EDGE_R * EDGE_R - (EDGE_R - e) ** 2));
  return y;
}
// Same relief for the shaders, in millimetres, p in board-local millimetres.
export const BOARD_RELIEF_GLSL = /* glsl */`
  float boardRelief(vec2 p) {
    vec2 h = vec2(${(B.w * 500 - GROOVE.inset * 1000).toFixed(2)}, ${(B.d * 500 - GROOVE.inset * 1000).toFixed(2)});
    vec2 q = abs(p) - h + ${(GROOVE.corner * 1000).toFixed(2)};
    float d = abs(length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - ${(GROOVE.corner * 1000).toFixed(2)});
    float w = ${(GROOVE.half * 1000).toFixed(2)};
    return d < w ? -${(GROOVE.depth * 1000).toFixed(2)} * sqrt(1.0 - (d / w) * (d / w)) : 0.0;
  }
`;

function gridLines(half) {
  const G = GROOVE, out = [0, 0.0005, 0.001, 0.0016, 0.0023, EDGE_R, 0.008, G.inset - G.half - 0.0012];
  for (let d = -G.half; d <= G.half + 1e-6; d += G.half / 6) out.push(G.inset + d);
  out.push(G.inset + G.half + 0.0012);
  // Corners of the groove sweep through this band, so it stays fine out to the corner radius.
  for (let d = G.inset + G.half + 0.003; d < G.inset + G.corner + 0.002; d += 0.0012) out.push(d);
  const inner = out[out.length - 1];
  const n = Math.ceil((half - inner) / 0.012);
  for (let k = 1; k <= n; k++) out.push(inner + (half - inner) * k / n);
  const left = out.map((d) => -half + d);
  const right = out.slice(0, -1).reverse().map((d) => half - d);
  return left.concat(right);
}

export function buildBoard() {
  const g = new THREE.Group(); g.name = 'cutting-board';
  const tile = 0.46;
  const mat = pbr('wood_board', { roughness: 0.6, metalness: 0, normalScale: 0.9 });
  mat.color.set(0xf2e2c8);
  const xs = gridLines(B.w / 2), zs = gridLines(B.d / 2);
  const pos = [], uv = [], idx = [];
  for (const z of zs) for (const x of xs) {
    pos.push(x, boardRelief(x, z), z);
    uv.push(x / tile + 0.31, z / tile + 0.17);
  }
  const nx = xs.length;
  for (let j = 0; j < zs.length - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const top = new THREE.BufferGeometry();
  top.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  top.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  top.setIndex(idx); top.computeVertexNormals();
  const topMesh = new THREE.Mesh(top, mat);
  const bodyH = B.thick - EDGE_R;
  const body = new THREE.Mesh(worldUV(new THREE.BoxGeometry(B.w, bodyH, B.d).translate(0, -EDGE_R - bodyH / 2, 0), tile), mat);
  g.add(topMesh, body);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  g.position.fromArray(B.center);
  return g;
}

// ---------- knife ----------
// Local frame: the cutting edge runs along X with its midpoint at the origin, the tip
// toward -X and the handle toward +X; +Y goes from the edge to the spine.
export const KNIFE = { blade: 0.155, height: 0.04, spine: 0.0011, handle: 0.112, handleHalf: 0.0076 };

const edgeY = (s) => 0.0045 * s * s * s;
const spineY = (s) => KNIFE.height - (KNIFE.height - edgeY(1)) * Math.pow(Math.max(0, (s - 0.58) / 0.42), 1.9);
// Half thickness of the blade at height fraction v (0 edge → 1 spine) and length fraction s (0 heel → 1 tip).
const BEVEL_V = 0.085;
function halfThick(v, s) {
  const taper = 1 - 0.5 * s;
  if (v <= BEVEL_V) return 0.00026 * (v / BEVEL_V) * taper;
  return (0.00026 + (KNIFE.spine - 0.00026) * Math.pow((v - BEVEL_V) / (1 - BEVEL_V), 0.75)) * taper;
}
export function bladePoint(s, v, side, out = new THREE.Vector3()) {
  const e = edgeY(s), sp = spineY(s);
  return out.set(KNIFE.blade / 2 - s * KNIFE.blade, e + (sp - e) * v, side * halfThick(v, s));
}

function bladeGeometry(vs, closeSpine) {
  const NS = 48, pos = [], uv = [], idx = [];
  const p = new THREE.Vector3();
  for (const side of [1, -1]) {
    const base = pos.length / 3;
    for (let i = 0; i <= NS; i++) for (let j = 0; j < vs.length; j++) {
      bladePoint(i / NS, vs[j], side, p);
      pos.push(p.x, p.y, p.z); uv.push(i / NS, vs[j]);
    }
    const m = vs.length;
    for (let i = 0; i < NS; i++) for (let j = 0; j < m - 1; j++) {
      const a = base + i * m + j, b = a + 1, c = a + m, d = c + 1;
      if (side > 0) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
    }
  }
  if (closeSpine) {
    const base = pos.length / 3;
    for (let i = 0; i <= NS; i++) for (const side of [1, -1]) { bladePoint(i / NS, 1, side, p); pos.push(p.x, p.y, p.z); uv.push(i / NS, 1); }
    for (let i = 0; i < NS; i++) { const a = base + i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    // Heel face.
    const hb = pos.length / 3;
    for (const v of vs) for (const side of [1, -1]) { bladePoint(0, v, side, p); pos.push(p.x, p.y, p.z); uv.push(0, v); }
    for (let j = 0; j < vs.length - 1; j++) { const a = hb + j * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function smearTexture() {
  const f = makeFbm(71, 3, 4, 0.55), fine = makeFbm(73, 14, 3, 0.6);
  return canvasTex(256, 128, (c, w, h) => {
    const img = c.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = x / w, v = 1 - y / h;                       // v: 0 edge → 1 spine
      // Streaks run from the edge upward, strongest where the blade went through the middle of the cake.
      const along = Math.exp(-((u - 0.5) ** 2) / 0.05);
      const reach = 0.25 + 0.6 * f(u * 1.0, 0.3) * along;
      let a = THREE.MathUtils.smoothstep(reach - v, -0.08, 0.14) * along;
      a *= 0.55 + 0.6 * f(u * 2.0, v * 0.35) - 0.25 * fine(u, v * 0.3);
      const i = (y * w + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = THREE.MathUtils.clamp(a, 0, 1) * 255;
      img.data[i + 3] = 255;
    }
    c.putImageData(img, 0, 0);
  }, { srgb: false });
}

export function buildKnife(M) {
  const g = new THREE.Group(); g.name = 'knife';
  const K = KNIFE;
  const satin = M.stainless.clone();
  // Partly dielectric, like the worktop: a pure metal goes black under the awning at night.
  Object.assign(satin, { roughness: 0.36, metalness: 0.78, envMapIntensity: 1.7 }); satin.color.set(0xd4d6d8);
  if (satin.normalMap) satin.normalScale.set(0.25, 0.25);
  const polished = new THREE.MeshStandardMaterial({ color: 0xeceeef, metalness: 0.85, roughness: 0.14, envMapIntensity: 3 });
  const flat = new THREE.Mesh(bladeGeometry([BEVEL_V, 0.25, 0.5, 0.75, 1], true), satin);
  const bevel = new THREE.Mesh(bladeGeometry([0, BEVEL_V], false), polished);

  // Filling left on the blade after a cut: a thin skin just proud of both flats.
  const smearMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, alphaMap: smearTexture(), transparent: true, opacity: 0, roughness: 0.3, clearcoat: 0.4, clearcoatRoughness: 0.3,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const smear = new THREE.Mesh(bladeGeometry([0.01, BEVEL_V, 0.25, 0.5, 0.75, 0.96], false), smearMat);
  smear.visible = false;

  const x0 = K.blade / 2;
  const tangTop = K.height + 0.0004, tangH = 0.026, tangY = tangTop - tangH / 2, hl = K.handle;
  const tang = new THREE.Mesh(new RoundedBoxGeometry(hl, tangH, K.spine * 2, 2, 0.0008).translate(x0 + hl / 2 - 0.001, tangY, 0), satin);
  const bolster = new RoundedBoxGeometry(0.016, tangH + 0.0012, 0.0158, 3, 0.0035).translate(x0 + 0.0075, tangY, 0);
  {
    // The bolster narrows toward the blade so it blends into the flats.
    const p = bolster.attributes.position;
    for (let i = 0; i < p.count; i++) { const t = THREE.MathUtils.clamp((p.getX(i) - x0 + 0.0005) / 0.016, 0, 1); p.setZ(i, p.getZ(i) * (0.32 + 0.68 * t)); }
    bolster.computeVertexNormals();
  }
  const scaleMat = M.wood.clone();
  scaleMat.color.set(0x4a2c1c); scaleMat.roughness = 0.42;
  const scales = [];
  for (const side of [1, -1]) {
    const sg = new RoundedBoxGeometry(hl - 0.018, tangH - 0.0008, 0.0066, 4, 0.003);
    const p = sg.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const t = p.getX(i) / (hl - 0.018) + 0.5;                 // 0 at the bolster → 1 at the butt
      const swell = 1 + 0.14 * Math.sin(t * Math.PI * 0.85) * (p.getZ(i) * side > 0 ? 1 : 0);
      p.setZ(i, p.getZ(i) * swell);
      p.setY(i, p.getY(i) * (1 + 0.1 * t * t) - 0.0018 * t * t);
    }
    sg.computeVertexNormals();
    sg.translate(x0 + 0.015 + (hl - 0.018) / 2, tangY, side * (K.spine + 0.0033));
    scales.push(sg);
  }
  const handle = new THREE.Mesh(worldUV(mergeGeometries(scales), 0.09), scaleMat);
  const rivets = [];
  for (const t of [0.2, 0.5, 0.8]) {
    const r = new THREE.CylinderGeometry(0.0023, 0.0023, 2 * K.handleHalf + 0.0003, 14);
    r.rotateX(Math.PI / 2); r.translate(x0 + 0.015 + (hl - 0.018) * t, tangY - 0.0018 * t * t, 0);
    rivets.push(r);
  }
  const rivetMesh = new THREE.Mesh(mergeGeometries(rivets), M.brass);
  g.add(flat, bevel, smear, tang, new THREE.Mesh(bolster, polished), handle, rivetMesh);
  g.traverse((o) => { if (o.isMesh && o !== smear) { o.castShadow = true; o.receiveShadow = true; } });
  g.userData.smear = smear;
  return g;
}
