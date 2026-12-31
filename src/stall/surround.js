import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { LAYOUT } from '../layout.js';
import { pbr, worldUV, canvasTex } from '../core/materials.js';

const CJK = '"PingFang TC","Heiti TC","Noto Sans TC",sans-serif';
const KAI = '"Kaiti TC","BiauKai","DFKai-SB",serif';
const TAU = Math.PI * 2;

// Street geometry (metres). The stall stands on the asphalt; shopfronts face it from -Z.
const { z: KERB_A, h: KERB_H } = LAYOUT.kerb, KERB_B = 3.6, KERB_W = 0.16;
const FRONT_A = -7.0, FRONT_B = 6.9;
const REFL_LAYER = 1;

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function xf(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
}
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const lathe = (pts, segs = 40) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), segs);
const rbox = (w, h, d, r = 0.004, s = 2) => new RoundedBoxGeometry(w, h, d, s, Math.min(r, w / 2, h / 2, d / 2));
const cyl = (r1, r2, h, seg = 20, open = false) => new THREE.CylinderGeometry(r1, r2, h, seg, 1, open);
const ball = (ws = 20, hs = 14) => new THREE.SphereGeometry(1, ws, hs);
// Superellipsoid: p < 1 squares the sphere off toward a rounded box.
function sball(p, ws = 24, hs = 16, shape) {
  let g = ball(ws, hs);
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  g = mergeVertices(g, 1e-5);
  const a = g.attributes.position, f = (c) => Math.sign(c) * Math.abs(c) ** p;
  for (let i = 0; i < a.count; i++) {
    let v = [f(a.getX(i)), f(a.getY(i)), f(a.getZ(i))];
    if (shape) v = shape(...v);
    a.setXYZ(i, ...v);
  }
  g.computeVertexNormals();
  return g;
}
function tube(pts, r, tubular = 64, radial = 8, closed = false, type = 'centripetal') {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => (p.isVector3 ? p : V3(...p))), closed, type), tubular, r, radial, closed);
}
// Cylinder between two points.
function rod(a, b, r1, r2 = r1, seg = 10) {
  const A = V3(...a), B = V3(...b), d = B.clone().sub(A);
  const g = cyl(r2, r1, d.length(), seg);
  g.applyMatrix4(new THREE.Matrix4().compose(A.clone().add(B).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(V3(0, 1, 0), d.clone().normalize()), V3(1, 1, 1)));
  return g;
}

// Collects geometry per material and emits one merged mesh for each.
class Batch {
  constructor() { this.items = new Map(); this.stack = [new THREE.Matrix4()]; }
  push(m) { this.stack.push(this.stack[this.stack.length - 1].clone().multiply(m)); }
  pop() { this.stack.pop(); }
  add(mat, geo, m, opts = {}) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    const w = this.stack[this.stack.length - 1].clone();
    if (m) w.multiply(m);
    g.applyMatrix4(w);
    if (w.determinant() < 0) {
      for (const k of Object.keys(g.attributes)) {
        const at = g.attributes[k], n = at.itemSize, a = at.array;
        for (let i = 0; i < at.count; i += 3) for (let c = 0; c < n; c++) { const t = a[(i + 1) * n + c]; a[(i + 1) * n + c] = a[(i + 2) * n + c]; a[(i + 2) * n + c] = t; }
      }
    }
    if (opts.wuv) g = worldUV(g, opts.wuv);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (mat.vertexColors) {
      const n = g.attributes.position.count, col = new Float32Array(n * 3), c = opts.color ?? 0x101010;
      const fixed = typeof c === 'function' ? null : new THREE.Color(c);
      const p = g.attributes.position, nn = g.attributes.normal;
      for (let i = 0; i < n; i++) {
        const v = fixed ?? c(p.getX(i), p.getY(i), p.getZ(i), nn.getX(i), nn.getY(i), nn.getZ(i));
        col[i * 3] = v.r; col[i * 3 + 1] = v.g; col[i * 3 + 2] = v.b;
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    }
    let list = this.items.get(mat);
    if (!list) this.items.set(mat, (list = []));
    list.push(g);
    return this;
  }
  build(group, { cast = true, receive = true, layer = 0 } = {}) {
    for (const [mat, list] of this.items) {
      const mesh = new THREE.Mesh(mergeGeometries(list, false), mat);
      mesh.castShadow = cast; mesh.receiveShadow = receive;
      if (layer) mesh.layers.enable(layer);
      group.add(mesh);
      for (const g of list) g.dispose();
    }
    this.items.clear();
  }
}

// Thin wall wrapped around the Y axis, with a profiled bottom edge and one optional
// slot per column. edge(theta) -> [yBottom, slotLo, slotHi, yTop]; slotLo === slotHi means solid.
function shellWall({ rAt, t, th0 = 0, th1 = TAU, n = 96, edge }) {
  const cols = [];
  for (let i = 0; i <= n; i++) { const th = th0 + (th1 - th0) * i / n; cols.push([th, edge(th)]); }
  const P = (th, y, inner) => { const r = rAt(y) - (inner ? t : 0); return [Math.cos(th) * r, y, Math.sin(th) * r]; };
  const rm = rAt(cols[0][1][3]);
  const parts = [];
  const strip = (ia, innerA, ib, innerB, flip) => {
    const pos = [], uv = [], idx = [];
    for (let i = 0; i <= n; i++) {
      const [th, e] = cols[i];
      pos.push(...P(th, e[ia], innerA), ...P(th, e[ib], innerB));
      uv.push(th * rm, e[ia], th * rm, e[ib] + (ia === ib ? t : 0));
    }
    for (let i = 0; i < n; i++) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      if (flip) idx.push(a, c, b, c, d, b); else idx.push(a, b, c, c, b, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    parts.push(g.toNonIndexed());
  };
  strip(0, false, 1, false, false); strip(2, false, 3, false, false);
  strip(0, true, 1, true, true); strip(2, true, 3, true, true);
  strip(3, false, 3, true, false); strip(0, false, 0, true, true);
  strip(1, false, 1, true, false); strip(2, false, 2, true, true);
  if (Math.abs(th1 - th0 - TAU) > 1e-6) {
    for (const [k, sgn] of [[0, -1], [n, 1]]) {
      const [th, e] = cols[k];
      const q = [P(th, e[0], false), P(th, e[3], false), P(th, e[3], true), P(th, e[0], true)];
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(q.flat(), 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0.01, 1, 0.01, 0], 2));
      g.setIndex(sgn > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]);
      g.computeVertexNormals();
      parts.push(g.toNonIndexed());
    }
  }
  return mergeGeometries(parts, false);
}

function speckle(g, r, x, y, w, h, n, rMin, rMax, style) {
  g.fillStyle = style;
  for (let i = 0; i < n; i++) {
    const rr = rMin + (rMax - rMin) * r() * r();
    g.beginPath(); g.ellipse(x + r() * w, y + r() * h, rr, rr * (0.5 + r()), r() * 3, 0, TAU); g.fill();
  }
}
function blob(g, r, x, y, rad, style, k = 9) {
  g.fillStyle = style; g.beginPath();
  for (let i = 0; i <= k; i++) {
    const a = (i / k) * TAU, rr = rad * (0.65 + 0.5 * r());
    if (i === 0) g.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); else g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.closePath(); g.fill();
}
function glow(g, x, y, rad, color, alpha = 1) {
  const gr = g.createRadialGradient(x, y, 0, x, y, rad);
  gr.addColorStop(0, color); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.save(); g.globalAlpha = alpha; g.globalCompositeOperation = 'lighter'; g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2); g.restore();
}

// Bakes a lens-like softness into a painted backdrop so it reads as out of focus.
function soften(g, px, x = 0, y = 0, w = g.canvas.width, h = g.canvas.height) {
  const t = document.createElement('canvas');
  const c = t.getContext('2d');
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  if ('filter' in g) {
    t.width = w; t.height = h;
    c.drawImage(g.canvas, x, y, w, h, 0, 0, w, h);
    g.filter = `blur(${px}px)`; g.drawImage(t, x, y); g.filter = 'none';
  } else {
    const f = Math.max(2, Math.round(px * 1.5));
    t.width = Math.ceil(w / f); t.height = Math.ceil(h / f);
    c.imageSmoothingQuality = 'high'; c.drawImage(g.canvas, x, y, w, h, 0, 0, t.width, t.height);
    g.imageSmoothingQuality = 'high'; g.drawImage(t, 0, 0, t.width, t.height, x, y, w, h);
  }
  g.restore();
}
function person(g, x, yFeet, h, shirt, skin = '#c99a72', seated = false) {
  const u = h / 7.5;
  g.save(); g.translate(x, yFeet);
  g.fillStyle = '#23262e';
  if (!seated) { g.fillRect(-u * 0.75, -u * 3.6, u * 0.68, u * 3.6); g.fillRect(u * 0.07, -u * 3.6, u * 0.68, u * 3.6); }
  g.fillStyle = shirt; g.beginPath();
  g.moveTo(-u * 0.8, -u * 3.4); g.lineTo(-u * 1.05, -u * 5.9); g.quadraticCurveTo(-u * 1.0, -u * 6.35, -u * 0.3, -u * 6.45);
  g.lineTo(u * 0.3, -u * 6.45); g.quadraticCurveTo(u * 1.0, -u * 6.35, u * 1.05, -u * 5.9); g.lineTo(u * 0.8, -u * 3.4); g.closePath(); g.fill();
  g.fillStyle = skin; g.fillRect(-u * 0.2, -u * 6.7, u * 0.4, u * 0.4);
  g.beginPath(); g.ellipse(0, -u * 7.05, u * 0.43, u * 0.52, 0, 0, TAU); g.fill();
  g.fillStyle = '#17120f'; g.beginPath(); g.ellipse(0, -u * 7.22, u * 0.46, u * 0.4, 0, Math.PI, TAU); g.fill();
  g.restore();
}

// ---------------------------------------------------------------- ground

const GROUND_PARS = /* glsl */`
varying vec3 vWp;
uniform sampler2D uWet; uniform sampler2D uDecal; uniform sampler2D uRefl;
uniform vec4 uDecalRect; uniform mat4 uReflM; uniform vec2 uFade; uniform vec2 uKerb;
uniform float uWetAmt; uniform float uReflAmt; uniform float uKerbAmt;
uniform vec4 uPool[6]; uniform vec3 uPoolC[6];
`;
const GROUND_MAP = /* glsl */`
float gFade = 1.0 - smoothstep(uFade.x, uFade.y, length(vWp.xz));
float gN = texture2D(uWet, vWp.xz * 0.135).r * 0.72 + texture2D(uWet, vWp.zx * 0.47 + 0.31).r * 0.28;
float gK = min(abs(vWp.z - uKerb.x), abs(vWp.z - uKerb.y));
gN += uKerbAmt * exp(-gK * gK * 5.0);
float gPud = smoothstep(0.6, 0.66, gN) * uWetAmt;
float gDamp = smoothstep(0.2, 0.62, gN) * uWetAmt;
#ifdef USE_GDECAL
  vec2 gDuv = (vWp.xz - uDecalRect.xy) / uDecalRect.zw;
  vec4 gDc = texture2D(uDecal, gDuv);
  gDc.a *= step(0.0, gDuv.x) * step(gDuv.x, 1.0) * step(0.0, gDuv.y) * step(gDuv.y, 1.0);
  diffuseColor.rgb = mix(diffuseColor.rgb, gDc.rgb, gDc.a);
#endif
diffuseColor.rgb *= mix(1.0, 0.6, gDamp) * mix(1.0, 0.55, gPud);
`;
const GROUND_ROUGH = /* glsl */`
roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.55, gDamp);
roughnessFactor = mix(roughnessFactor, 0.06, gPud);
`;
const GROUND_NORMAL = /* glsl */`
normal = normalize(mix(normal, nonPerturbedNormal, gPud * 0.94));
`;
const GROUND_OUT = /* glsl */`
{
  vec3 gV = normalize(cameraPosition - vWp);
  float gF = 0.03 + 0.97 * pow(1.0 - max(gV.y, 0.0), 5.0);
  vec4 gC = uReflM * vec4(vWp.x, 0.0, vWp.z, 1.0);
  vec2 gUv = gC.xy / max(gC.w, 1e-4);
  vec2 gNn = vec2(0.0);
  #ifdef USE_NORMALMAP
    gNn = (texture2D(normalMap, vNormalMapUv).xy * 2.0 - 1.0) * (1.0 - gPud * 0.96);
  #endif
  float gSpread = mix(0.03, 0.0015, gPud);
  vec3 gAcc = vec3(0.0); float gW = 0.0;
  for (int i = -4; i <= 4; i++) {
    float fi = float(i), w = exp(-fi * fi * 0.16);
    gAcc += texture2D(uRefl, gUv + gNn * vec2(0.01, 0.035) + vec2(0.0, fi * gSpread)).rgb * w; gW += w;
  }
  float gGloss = mix(uReflAmt * (0.3 + 0.7 * gDamp), 1.0, gPud);
  outgoingLight += gAcc / gW * gF * gGloss * step(0.0, gC.w);
  vec3 gPl = vec3(0.0);
  for (int i = 0; i < 6; i++) {
    vec2 d = vWp.xz - uPool[i].xy;
    float a = 1.0 + dot(d, d) / (uPool[i].z * uPool[i].z);
    gPl += uPoolC[i] * (uPool[i].w / (a * a));
  }
  outgoingLight += diffuseColor.rgb * gPl;
  outgoingLight *= gFade;
}
`;

function wetGround(mat, U, { wet = 1, refl = 1, kerb = 0, decal = false } = {}) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, { uWetAmt: { value: wet }, uReflAmt: { value: refl }, uKerbAmt: { value: kerb } });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${GROUND_PARS}`)
      .replace('#include <map_fragment>', `#include <map_fragment>\n${GROUND_MAP}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${GROUND_ROUGH}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${GROUND_NORMAL}`)
      .replace('#include <opaque_fragment>', `${GROUND_OUT}\n#include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => `wetground${decal ? 1 : 0}`;
  if (decal) mat.defines = { ...mat.defines, USE_GDECAL: '' };
  return mat;
}

function wetnessTexture() {
  const t = canvasTex(512, 512, (g, W, H) => {
    const r = rng(7);
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'lighter';
    const dab = (n, rMin, rMax, a) => {
      for (let i = 0; i < n; i++) {
        const x = r() * W, y = r() * H, rad = rMin + (rMax - rMin) * r();
        for (const ox of [-W, 0, W]) for (const oy of [-H, 0, H]) {
          if (x + ox + rad < 0 || x + ox - rad > W || y + oy + rad < 0 || y + oy - rad > H) continue;
          const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, rad);
          gr.addColorStop(0, `rgba(255,255,255,${a})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
          g.fillStyle = gr; g.fillRect(x + ox - rad, y + oy - rad, rad * 2, rad * 2);
        }
      }
    };
    dab(46, 40, 110, 0.34); dab(120, 10, 34, 0.2); dab(300, 3, 9, 0.16);
  }, { srgb: false });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// Painted lines, patches, tar joints and stains for the street, x -10..10, z KERB_A..KERB_B.
function streetDecal() {
  const W = 4096, H = 1352, ppm = W / 20;
  const X = (m) => (m + 10) * ppm, Z = (m) => (m - KERB_A) * (H / (KERB_B - KERB_A));
  return canvasTex(W, H, (g) => {
    const r = rng(21);
    g.clearRect(0, 0, W, H);
    const tarLine = (pts, w = 5) => {
      g.strokeStyle = 'rgba(9,9,10,0.92)'; g.lineWidth = w; g.lineJoin = 'round'; g.lineCap = 'round';
      g.beginPath();
      pts.forEach(([x, z], i) => { const px = X(x) + (r() - 0.5) * 5, pz = Z(z) + (r() - 0.5) * 5; if (i) g.lineTo(px, pz); else g.moveTo(px, pz); });
      g.stroke();
    };
    const patch = (x0, z0, x1, z1, c) => {
      g.fillStyle = c; g.beginPath();
      const pts = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
      pts.forEach(([x, z], i) => { const px = X(x) + (r() - 0.5) * 9, pz = Z(z) + (r() - 0.5) * 9; if (i) g.lineTo(px, pz); else g.moveTo(px, pz); });
      g.closePath(); g.fill();
      const edge = [];
      for (let k = 0; k <= 8; k++) edge.push([x0 + (x1 - x0) * k / 8, z0]);
      for (let k = 1; k <= 8; k++) edge.push([x1, z0 + (z1 - z0) * k / 8]);
      for (let k = 1; k <= 8; k++) edge.push([x1 - (x1 - x0) * k / 8, z1]);
      for (let k = 1; k <= 8; k++) edge.push([x0, z1 - (z1 - z0) * k / 8]);
      tarLine(edge, 6);
    };
    patch(-5.6, -0.9, -3.1, 0.7, 'rgba(14,14,16,0.6)');
    patch(1.5, 1.6, 4.3, 2.5, 'rgba(60,58,55,0.28)');
    patch(3.9, KERB_A + 0.02, 4.55, KERB_B - 0.02, 'rgba(12,12,13,0.5)');
    patch(-8.4, 1.9, -7.2, 3.3, 'rgba(16,16,17,0.55)');
    for (let k = 0; k < 9; k++) {
      let x = -10 + r() * 20, z = KERB_A + 0.3 + r() * 6;
      const pts = [];
      const dx = (r() - 0.5) * 0.6, dz = (r() - 0.5) * 0.6;
      for (let i = 0; i < 12; i++) { pts.push([x, z]); x += dx + (r() - 0.5) * 0.3; z += dz + (r() - 0.5) * 0.3; }
      tarLine(pts, 3 + r() * 3);
    }
    // Manhole cover with its concrete collar.
    {
      const mx = X(-3.4), mz = Z(1.75), rr = 0.34 * ppm;
      g.fillStyle = 'rgba(96,94,90,0.9)'; g.fillRect(mx - rr * 1.3, mz - rr * 1.3, rr * 2.6, rr * 2.6);
      g.fillStyle = '#1d1c1b'; g.beginPath(); g.arc(mx, mz, rr * 1.04, 0, TAU); g.fill();
      g.fillStyle = '#3b3833'; g.beginPath(); g.arc(mx, mz, rr, 0, TAU); g.fill();
      g.save(); g.beginPath(); g.arc(mx, mz, rr * 0.9, 0, TAU); g.clip();
      g.fillStyle = '#262422';
      for (let i = -8; i <= 8; i++) for (let j = -8; j <= 8; j++) if ((i + j) & 1) g.fillRect(mx + i * rr / 8, mz + j * rr / 8, rr / 8, rr / 8);
      g.restore();
      g.strokeStyle = '#191817'; g.lineWidth = 3; g.beginPath(); g.arc(mx, mz, rr * 0.9, 0, TAU); g.stroke();
      g.fillStyle = '#4a463f'; g.font = `bold ${rr * 0.3}px ${CJK}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('污水', mx, mz);
    }
    // Paint goes on its own layer so the wear only eats the paint.
    const pc = document.createElement('canvas'); pc.width = W; pc.height = H;
    const p = pc.getContext('2d');
    const line = (x0, z0, x1, z1, w, c) => { p.strokeStyle = c; p.lineWidth = w * ppm; p.lineCap = 'butt'; p.beginPath(); p.moveTo(X(x0), Z(z0)); p.lineTo(X(x1), Z(z1)); p.stroke(); };
    line(-10, KERB_A + 0.42, 10, KERB_A + 0.42, 0.1, '#d6d3c8');
    line(-10, KERB_B - 0.17, 10, KERB_B - 0.17, 0.1, '#a3261f');
    for (const x of [1.85, 2.75, 3.65, 4.55]) line(x, KERB_A + 0.42, x, KERB_A + 2.35, 0.08, '#d0cdc2');
    line(1.85, KERB_A + 2.35, 4.55, KERB_A + 2.35, 0.08, '#d0cdc2');
    for (const x of [-6.2, -5.3, -4.4]) line(x, KERB_B - 0.2, x, KERB_B - 2.1, 0.08, '#cfccc2');
    line(-6.2, KERB_B - 2.1, -4.4, KERB_B - 2.1, 0.08, '#cfccc2');
    p.globalCompositeOperation = 'destination-out';
    speckle(p, r, 0, 0, W, H, 26000, 1, 7, 'rgba(0,0,0,0.85)');
    speckle(p, r, 0, 0, W, H, 900, 8, 30, 'rgba(0,0,0,0.6)');
    g.drawImage(pc, 0, 0);
    // Oil drips, gum, betel-nut spit, damp dirt along the gutters.
    for (const [x, z, s] of [[2.4, -1.6, 0.2], [3.2, -1.5, 0.14], [-2.9, 2.2, 0.16], [0.1, 0.1, 0.25], [-1.2, -0.2, 0.12], [6.5, 0.4, 0.3], [-7.2, -0.6, 0.3]]) {
      const gr = g.createRadialGradient(X(x), Z(z), 0, X(x), Z(z), s * ppm);
      gr.addColorStop(0, 'rgba(6,6,7,0.75)'); gr.addColorStop(1, 'rgba(6,6,7,0)');
      g.fillStyle = gr; g.fillRect(X(x) - s * ppm, Z(z) - s * ppm, s * ppm * 2, s * ppm * 2);
      for (let i = 0; i < 6; i++) blob(g, r, X(x) + (r() - 0.5) * s * ppm, Z(z) + (r() - 0.5) * s * ppm, 3 + r() * 9, 'rgba(4,4,5,0.8)');
    }
    for (let i = 0; i < 70; i++) blob(g, r, r() * W, r() * H, 2 + r() * 4, r() < 0.5 ? 'rgba(20,20,21,0.8)' : 'rgba(150,146,138,0.5)');
    for (let i = 0; i < 16; i++) blob(g, r, r() * W, r() * H, 5 + r() * 9, 'rgba(84,26,18,0.5)', 12);
    for (const z of [KERB_A, KERB_B]) {
      const gr = g.createLinearGradient(0, Z(z) - 60, 0, Z(z) + 60);
      gr.addColorStop(0, 'rgba(18,16,13,0)'); gr.addColorStop(0.5, 'rgba(18,16,13,0.55)'); gr.addColorStop(1, 'rgba(18,16,13,0)');
      g.fillStyle = gr; g.fillRect(0, Z(z) - 60, W, 120);
    }
  });
}

function buildGround(M, near, U) {
  const group = new THREE.Group();
  const flat = (x0, x1, z0, z1, y) => {
    const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0, 1, 1);
    g.rotateX(-Math.PI / 2); g.translate((x0 + x1) / 2, y, (z0 + z1) / 2);
    const p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i), p.getZ(i));
    return g;
  };
  const street = wetGround(M.asphalt.clone(), U, { kerb: 0.2, decal: true });
  street.color.set(0xa9a9ad);
  const mesh = new THREE.Mesh(flat(-60, 60, KERB_A - 0.02, KERB_B + 0.02, 0), street);
  mesh.receiveShadow = true;
  group.add(mesh);

  const pavers = wetGround(pbr('pavement_pavers', { repeat: 0.5, color: 0x9a9a98, roughness: 1 }), U, { wet: 0.75, refl: 0.8 });
  const slabs = wetGround(pbr('pavement_slabs', { repeat: 0.45, color: 0x8b8b8a, roughness: 1 }), U, { wet: 0.7, refl: 0.8 });
  for (const [mat, z0, z1] of [[pavers, FRONT_A - 0.1, KERB_A - KERB_W], [slabs, KERB_B + KERB_W, FRONT_B + 0.1]]) {
    const m = new THREE.Mesh(flat(-60, 60, z0, z1, KERB_H), mat);
    m.receiveShadow = true;
    group.add(m);
  }
  const kerbMat = wetGround(pbr('asphalt', { repeat: 1.6, color: 0x74726c, roughness: 0.95 }), U, { wet: 0.5, refl: 0.4 });
  kerbMat.map = null;
  const kerbs = new Batch();
  for (const zc of [KERB_A - KERB_W / 2, KERB_B + KERB_W / 2]) {
    for (let x = -30; x < 30; x += 1.2) kerbs.add(kerbMat, rbox(1.19, KERB_H + 0.1, KERB_W, 0.018, 3), xf(x + 0.6, KERB_H / 2 - 0.05, zc), { wuv: 1 });
  }
  kerbs.build(group, { cast: false });

  // Gutter grate against the customer-side kerb.
  const gx = -1.95, gz = KERB_A + 0.22, gw = 0.6, gd = 0.4;
  const iron = M.castIron.clone(); iron.color.set(0x35312d); iron.roughness = 0.7;
  near.add(new THREE.MeshBasicMaterial({ color: 0x010101 }), new THREE.PlaneGeometry(gw - 0.03, gd - 0.03), xf(gx, 0.0015, gz, -Math.PI / 2));
  for (const s of [-1, 1]) {
    near.add(iron, rbox(gw, 0.02, 0.03, 0.003), xf(gx, 0, gz + s * (gd / 2 - 0.015)), { wuv: 0.3 });
    near.add(iron, rbox(0.03, 0.02, gd, 0.003), xf(gx + s * (gw / 2 - 0.015), 0, gz), { wuv: 0.3 });
  }
  for (let i = 0; i < 17; i++) near.add(iron, rbox(0.014, 0.02, gd - 0.05, 0.003), xf(gx - gw / 2 + 0.045 + i * 0.032, -0.001, gz), { wuv: 0.3 });
  near.add(iron, rbox(gw - 0.05, 0.016, 0.02, 0.003), xf(gx, -0.003, gz), { wuv: 0.3 });
  return group;
}

// ---------------------------------------------------------------- gas cylinder

function cylinderDecal() {
  return canvasTex(2048, 1024, (g, W, H) => {
    const r = rng(404);
    g.clearRect(0, 0, W, H);
    // Rolling scuffs: cylinders are tipped and rolled on their edge, so wear runs in bands.
    for (let i = 0; i < 240; i++) {
      const band = r() < 0.5 ? 0.1 + r() * 0.12 : 0.78 + r() * 0.16, y = band * H + (r() - 0.5) * 30;
      g.strokeStyle = r() < 0.5 ? `rgba(60,62,64,${0.1 + r() * 0.25})` : `rgba(205,208,210,${0.08 + r() * 0.16})`;
      g.lineWidth = 1 + r() * 2.5;
      const x = r() * W, len = 60 + r() * 500;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + len, y + (r() - 0.5) * 8); g.stroke();
      if (x + len > W) { g.beginPath(); g.moveTo(x - W, y); g.lineTo(x + len - W, y); g.stroke(); }
    }
    for (let i = 0; i < 95; i++) {
      const band = r() < 0.8 ? (r() < 0.45 ? 0.05 + r() * 0.17 : 0.76 + r() * 0.23) : r();
      const x = r() * W, y = band * H, s = 2.5 + r() * r() * r() * 34, sq = 1.2 + r() * 2.2;
      if (r() < 0.4) {
        const gr = g.createLinearGradient(0, y, 0, y + s * 8);
        gr.addColorStop(0, 'rgba(110,58,30,0.42)'); gr.addColorStop(1, 'rgba(110,58,30,0)');
        g.fillStyle = gr; g.fillRect(x - s * 0.6, y, s * 1.2, s * 8);
      }
      g.save(); g.translate(x, y); g.rotate((r() - 0.5) * 0.5); g.scale(sq, 1 / Math.sqrt(sq));
      blob(g, r, 0, 0, s * 1.18, 'rgba(176,180,183,0.85)', 13);
      blob(g, r, 0, 0, s, r() < 0.6 ? 'rgba(104,50,30,0.95)' : 'rgba(74,62,56,0.95)', 13);
      g.restore();
    }
    speckle(g, r, 0, 0, W, H, 420, 1, 3.5, 'rgba(92,48,30,0.55)');
    const stencil = (txt, x, y, px, color, font = CJK, gap = true) => {
      const c = document.createElement('canvas'); c.width = Math.ceil(px * (txt.length + 1.5)); c.height = Math.ceil(px * 1.5);
      const s = c.getContext('2d');
      s.font = `900 ${px}px ${font}`; s.textAlign = 'center'; s.textBaseline = 'middle'; s.fillStyle = color;
      s.fillText(txt, c.width / 2, c.height / 2);
      s.globalCompositeOperation = 'destination-out';
      if (gap) { const tw = s.measureText(txt).width; s.fillStyle = '#000'; for (let k = 0; k < txt.length; k++) { s.fillRect(c.width / 2 - tw / 2 + (k + 0.5) * (tw / txt.length) - px * 0.016, 0, px * 0.032, c.height); s.fillRect(c.width / 2 - tw / 2 + k * (tw / txt.length), c.height * 0.5 - px * 0.016, tw / txt.length, px * 0.032); } }
      const rr = rng(px + txt.length);
      speckle(s, rr, 0, 0, c.width, c.height, 260, 1, px * 0.045, 'rgba(0,0,0,0.9)');
      speckle(s, rr, 0, 0, c.width, c.height, 10, px * 0.05, px * 0.16, 'rgba(0,0,0,0.8)');
      g.drawImage(c, x - c.width / 2, y - c.height / 2);
    };
    const cx = 0.664 * W;
    stencil('永豐煤氣行', cx, 300, 124, '#b3221d');
    stencil('TEL 2915-0168', cx, 430, 76, '#b3221d', 'Arial Black, Impact, sans-serif', false);
    stencil('嚴禁煙火', cx, 560, 96, '#b3221d');
    stencil('20KG', cx - 520, 330, 110, '#2b2d30', 'Arial Black, Impact, sans-serif', false);
    stencil('檢 115.03', cx - 520, 450, 54, '#2b2d30');
    // Inspection label.
    g.save(); g.translate(cx + 430, 380); g.rotate(-0.03);
    g.fillStyle = '#e9e7de'; g.fillRect(-120, -150, 240, 300);
    g.fillStyle = '#1f7a48'; g.fillRect(-120, -150, 240, 62);
    g.fillStyle = '#fff'; g.font = `bold 34px ${CJK}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('容器檢驗合格', 0, -118);
    g.fillStyle = '#222'; g.font = `bold 24px ${CJK}`; g.fillText('下次檢驗期限', 0, -62);
    g.fillStyle = '#c2201c'; g.font = 'bold 44px Arial'; g.fillText('120 . 03', 0, -20);
    const q = rng(9);
    g.fillStyle = '#111'; for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) if (q() < 0.5) g.fillRect(-60 + i * 10, 18 + j * 10, 10, 10);
    g.fillStyle = 'rgba(120,110,90,0.25)'; g.fillRect(-120, -150, 240, 300);
    g.globalCompositeOperation = 'destination-out'; blob(g, r, -118, 146, 30, '#000'); blob(g, r, 112, -146, 18, '#000');
    g.restore();
    // Grime rising from the foot, drips below the shoulder.
    let gr = g.createLinearGradient(0, H * 0.72, 0, H);
    gr.addColorStop(0, 'rgba(60,46,34,0)'); gr.addColorStop(1, 'rgba(60,46,34,0.6)');
    g.fillStyle = gr; g.fillRect(0, H * 0.72, W, H * 0.28);
    for (let i = 0; i < 40; i++) {
      const x = r() * W, len = 40 + r() * 260, w = 3 + r() * 10;
      gr = g.createLinearGradient(0, 0, 0, len);
      gr.addColorStop(0, 'rgba(70,58,48,0.32)'); gr.addColorStop(1, 'rgba(70,58,48,0)');
      g.fillStyle = gr; g.fillRect(x, 0, w, len);
    }
  });
}

function labelAtlas() {
  const cells = {
    plate0: [0, 0, 400, 216], plate1: [400, 0, 400, 216], plate2: [0, 216, 400, 216],
    sticker: [400, 216, 320, 216], ship: [0, 432, 512, 320], pole: [0, 832, 1024, 192],
  };
  const tex = canvasTex(1024, 1024, (g) => {
    g.fillStyle = '#888'; g.fillRect(0, 0, 1024, 1024);
    ['MXB-5827', 'NKF-0369', 'EPA-7215'].forEach((t, i) => {
      const [x, y, w, h] = cells[`plate${i}`];
      g.fillStyle = '#e6e6e0'; g.fillRect(x, y, w, h);
      g.strokeStyle = '#1a1a1a'; g.lineWidth = 7; g.strokeRect(x + 10, y + 10, w - 20, h - 20);
      g.fillStyle = '#151515'; g.font = 'bold 92px "Arial Narrow", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(t, x + w / 2, y + h / 2 + 10);
      g.fillStyle = 'rgba(70,60,45,0.25)'; g.fillRect(x, y + h * 0.7, w, h * 0.3);
    });
    {
      const [x, y, w, h] = cells.sticker;
      g.fillStyle = '#f0d23a'; g.fillRect(x, y, w, h);
      g.fillStyle = '#c2201c'; g.fillRect(x, y, w, 64);
      g.fillStyle = '#fff'; g.font = `bold 40px ${CJK}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('檢驗合格證', x + w / 2, y + 34);
      g.fillStyle = '#1b1b1b'; g.font = `bold 30px ${CJK}`; g.fillText('桶號 TW-2074418', x + w / 2, y + 104);
      g.font = `bold 28px ${CJK}`; g.fillText('有效期限 120 年 3 月', x + w / 2, y + 150);
      g.fillStyle = '#c2201c'; g.font = `bold 26px ${CJK}`; g.fillText('新北市瓦斯公會', x + w / 2, y + 192);
    }
    {
      const [x, y, w, h] = cells.ship;
      g.fillStyle = '#ecebe4'; g.fillRect(x, y, w, h);
      g.fillStyle = '#1d1d1d'; g.font = `bold 44px ${CJK}`; g.textAlign = 'left'; g.textBaseline = 'top';
      g.fillText('低筋麵粉 22kg', x + 24, y + 22);
      g.font = `28px ${CJK}`; g.fillText('請置於陰涼乾燥處', x + 24, y + 90); g.fillText('小心輕放・請勿重壓', x + 24, y + 132);
      const q = rng(3); for (let i = 0; i < 60; i++) g.fillRect(x + 24 + i * 7.6, y + 200, 2 + q() * 4, 86);
      g.fillStyle = '#c2201c'; g.font = `bold 60px ${CJK}`; g.fillText('易碎', x + 350, y + 86);
    }
    {
      const [x, y, w, h] = cells.pole;
      g.fillStyle = '#d9b21c'; g.fillRect(x, y, w, h);
      g.fillStyle = '#17171a';
      for (let i = -2; i < 12; i++) { g.beginPath(); g.moveTo(x + i * 128, y + h); g.lineTo(x + i * 128 + 64, y + h); g.lineTo(x + i * 128 + 64 + h, y); g.lineTo(x + i * 128 + h, y); g.fill(); }
      const q = rng(5); speckle(g, q, x, y, w, h, 500, 1, 6, 'rgba(120,118,110,0.7)');
    }
  });
  return { tex, cells };
}
function cellUV(geo, [x, y, w, h], size) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (x + uv.getX(i) * w) / size, 1 - (y + (1 - uv.getY(i)) * h) / size);
  return geo;
}

function buildCylinder(M, near, group, labels) {
  const C = LAYOUT.counter, G = LAYOUT.grill;
  const cx = C.xMin - 0.35, cz = 0.15, ry = 1.465;
  const base = xf(cx, 0, cz, 0, ry, 0);
  const toWorld = (x, y, z) => V3(x, y, z).applyMatrix4(base);
  near.push(base);

  const paint = M.paint(0x9da2a6, 0.5); paint.metalness = 0.1; paint.normalScale?.set(0.5, 0.5);
  const R = 0.153, yA = 0.105, yB = 0.655, dome = 0.08;
  const prof = [[0, yA - dome]];
  for (let i = 1; i <= 12; i++) { const t = (i / 12) * Math.PI / 2; prof.push([R * Math.sin(t), yA - dome * Math.cos(t)]); }
  for (let i = 1; i <= 6; i++) prof.push([R, yA + (yB - yA) * i / 6]);
  for (let i = 1; i <= 12; i++) { const t = (i / 12) * 1.37; prof.push([R * Math.cos(t), yB + dome * Math.sin(t)]); }
  prof.push([0.028, 0.739], [0.026, 0.752], [0.022, 0.756], [0, 0.756]);
  near.add(paint, lathe(prof, 72));
  const weld = new THREE.TorusGeometry(R + 0.0002, 0.0042, 8, 96);
  { const p = weld.attributes.position; for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getY(i), p.getX(i)); p.setZ(i, p.getZ(i) * (0.55 + 0.12 * Math.sin(a * 37) + 0.08 * Math.sin(a * 91))); } weld.computeVertexNormals(); }
  near.add(paint, weld, xf(0, 0.378, 0, Math.PI / 2));

  const decal = new THREE.MeshStandardMaterial({ map: cylinderDecal(), transparent: true, roughness: 0.62, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const shell = new THREE.Mesh(cyl(R + 0.0006, R + 0.0006, yB - yA, 72, true), decal);
  shell.position.y = (yA + yB) / 2;
  shell.applyMatrix4(base); shell.receiveShadow = true;
  group.add(shell);

  const rusty = pbr('painted_metal_rusty', { repeat: 3, color: 0xb9b2aa, roughness: 0.8, metalness: 0.15 });
  const notch = (th) => {
    let y = 0;
    for (let k = 0; k < 4; k++) { const d = Math.abs(((th - k * Math.PI / 2 - 0.4 + Math.PI * 9) % TAU) - Math.PI) * 0.135; if (d < 0.017) y = Math.max(y, Math.sqrt(0.017 * 0.017 - d * d)); }
    return y;
  };
  near.add(rusty, shellWall({ rAt: () => 0.135, t: 0.0036, n: 192, edge: (th) => [notch(th), 0.04, 0.04, 0.068] }));
  near.add(rusty, new THREE.TorusGeometry(0.1335, 0.0042, 8, 72), xf(0, 0.004, 0, Math.PI / 2, 0, 0, 1, 1, 0.8));
  near.add(rusty, new THREE.TorusGeometry(0.1365, 0.004, 6, 72), xf(0, 0.067, 0, Math.PI / 2));

  // Collar: open toward the valve outlet, one hand slot on each flank.
  const g0 = 0.56, slotH = [0.795, 0.857], rc = (slotH[1] - slotH[0]) / 2, ym = (slotH[0] + slotH[1]) / 2;
  const slots = [TAU / 3, 2 * TAU / 3];
  const collarEdge = (th) => {
    let lo = ym, hi = ym;
    for (const c of slots) {
      const d = Math.abs(th - c) * 0.105, a = 0.056;
      if (d < a) { const k = d <= a - rc ? 0 : rc - Math.sqrt(Math.max(0, rc * rc - (d - (a - rc)) ** 2)); lo = slotH[0] + k; hi = slotH[1] - k; }
    }
    return [0.712, lo, hi, 0.888];
  };
  near.add(paint, shellWall({ rAt: () => 0.105, t: 0.0032, th0: g0, th1: TAU - g0, n: 200, edge: collarEdge }));
  near.add(paint, new THREE.TorusGeometry(0.1035, 0.0048, 8, 80, TAU - 2 * g0), xf(0, 0.888, 0, Math.PI / 2, 0, 0).multiply(xf(0, 0, 0, 0, 0, g0)));
  near.add(paint, new THREE.TorusGeometry(0.106, 0.0035, 6, 80, TAU - 2 * g0), xf(0, 0.7135, 0, Math.PI / 2, 0, 0).multiply(xf(0, 0, 0, 0, 0, g0)));
  const lab = new THREE.MeshStandardMaterial({ map: labels.tex, roughness: 0.55 });
  near.add(lab, cellUV(new THREE.CylinderGeometry(0.1056, 0.1056, 0.05, 12, 1, true, Math.PI * 1.5 - 0.36, 0.72), labels.cells.sticker, 1024), xf(0, 0.752, 0));

  // Valve.
  const brass = M.brass.clone(); brass.color.set(0xb8933f); brass.roughness = 0.42;
  near.add(brass, cyl(0.019, 0.019, 0.024, 6), xf(0, 0.768, 0));
  near.add(brass, lathe([[0.0155, 0.78], [0.0165, 0.79], [0.0165, 0.826], [0.0135, 0.832], [0.0135, 0.84]], 24));
  near.add(brass, cyl(0.0145, 0.0145, 0.012, 6), xf(0, 0.844, 0, 0, 0.3));
  near.add(brass, cyl(0.0045, 0.0045, 0.02, 10), xf(0, 0.858, 0));
  near.add(brass, cyl(0.0105, 0.0105, 0.03, 16), xf(0.028, 0.806, 0, 0, 0, Math.PI / 2));
  near.add(brass, cyl(0.007, 0.007, 0.016, 12), xf(-0.022, 0.812, 0, 0, 0, Math.PI / 2));
  near.add(brass, cyl(0.0095, 0.0095, 0.008, 6), xf(-0.032, 0.812, 0, 0, 0, Math.PI / 2));
  const wheelShape = new THREE.Shape();
  for (let i = 0; i <= 96; i++) { const a = (i / 96) * TAU, rr = 0.027 + 0.003 * Math.cos(a * 8); if (i) wheelShape.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); else wheelShape.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); }
  const wheel = new THREE.ExtrudeGeometry(wheelShape, { depth: 0.007, bevelEnabled: true, bevelThickness: 0.0025, bevelSize: 0.0025, bevelSegments: 3, curveSegments: 24 });
  const knob = M.plastic(0x16181a, 0.5);
  near.add(knob, wheel, xf(0, 0.862, 0, -Math.PI / 2));
  near.add(brass, cyl(0.006, 0.006, 0.004, 6), xf(0, 0.8745, 0));

  // R280 low-pressure regulator hanging off the outlet.
  const cast = M.steelUsed.clone(); cast.color.set(0xb4b7b9); cast.roughness = 0.5; cast.metalness = 0.1;
  near.add(brass, cyl(0.0165, 0.0165, 0.016, 6), xf(0.05, 0.806, 0, 0, 0, Math.PI / 2));
  near.add(cast, cyl(0.009, 0.0105, 0.022, 14), xf(0.067, 0.806, 0, 0, 0, Math.PI / 2));
  const rx = 0.118, ryy = 0.806;
  near.add(cast, lathe([[0, -0.024], [0.015, -0.024], [0.019, -0.021], [0.034, -0.016], [0.0435, -0.006], [0.0445, -0.0035], [0.048, -0.003], [0.0485, 0], [0.048, 0.003], [0.0445, 0.0035], [0.0435, 0.006], [0.036, 0.015], [0.022, 0.021], [0.019, 0.023], [0.019, 0.031], [0.017, 0.033], [0, 0.033]], 40), xf(rx, ryy, 0));
  for (let i = 0; i < 8; i++) near.add(cast, cyl(0.0028, 0.0028, 0.009, 6), xf(rx + Math.cos(i * TAU / 8 + 0.39) * 0.046, ryy, Math.sin(i * TAU / 8 + 0.39) * 0.046));
  near.add(cast, cyl(0.007, 0.008, 0.03, 12), xf(rx + 0.058, ryy, 0, 0, 0, Math.PI / 2));
  near.add(cast, rbox(0.012, 0.012, 0.02, 0.003), xf(rx - 0.012, ryy + 0.038, 0));
  near.add(M.plastic(0xb8251f, 0.45), rbox(0.062, 0.007, 0.015, 0.003), xf(rx + 0.012, ryy + 0.045, 0, 0, 0, 0.16));
  near.pop();

  // Hose: down past the collar, a lazy loop on the asphalt, up the cart end and along the
  // worktop between the filling station and the grill to the barb.
  const S = toWorld(rx + 0.068, ryy, 0), d = V3(1, 0, 0).transformDirection(base);
  const at = (k, y) => S.clone().addScaledVector(d, k).setY(y);
  const gz = G.center[2], hr = 0.0075, yT = C.y + hr + 0.0008, xe = C.xMin - 0.021, zc = LAYOUT.hose.zIn, zo = LAYOUT.hose.zOut, xg = G.xMin - 0.021;
  const pts = [
    at(-0.012, ryy), at(0.05, ryy - 0.002), at(0.1, ryy - 0.03), at(0.135, ryy - 0.1), at(0.15, 0.55), at(0.16, 0.3), at(0.19, 0.09), at(0.26, 0.018),
    V3(-1.19, hr, -0.38), V3(-1.27, hr, -0.56), V3(-1.2, hr, -0.74), V3(-1.03, hr, -0.71), V3(-0.95, hr, -0.52), V3(xe - 0.012, hr + 0.004, -0.36),
    V3(xe - 0.004, 0.06, -0.245), V3(xe, 0.2, zc - 0.012), V3(xe, 0.5, zc), V3(xe, 0.74, zc), V3(xe + 0.004, C.y - 0.006, zc), V3(C.xMin - 0.003, yT + 0.008, zc), V3(C.xMin + 0.03, yT, zc),
    V3(-0.75, yT, zc - 0.001), V3(-0.6, yT, zc), V3(-0.53, yT, zc), V3(-0.49, yT, zo - 0.003), V3(-0.44, yT, zo), V3(xg - 0.03, yT, zo), V3(xg - 0.008, yT, zo + 0.012), V3(xg, yT, zo + 0.04),
    V3(xg, yT, -0.05), V3(xg, yT + 0.002, 0.03), V3(xg - 0.001, 0.84, 0.085), V3(xg - 0.006, 0.895, 0.112), V3(xg - 0.012, 0.922, 0.128), V3(xg - 0.008, 0.93, gz - 0.002), V3(G.xMin - 0.008, 0.93, gz),
  ];
  const hoseMat = M.rubber.clone(); hoseMat.map = null; hoseMat.color.set(0xc8411a); hoseMat.roughness = 0.55; hoseMat.normalScale?.set(0.5, 0.5);
  const hose = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'centripetal'), 520, hr, 10, false);
  near.add(hoseMat, hose);
  const steel = M.steelUsed.clone(); steel.color.set(0xb5b7b8); steel.roughness = 0.4;
  const clamp = (p, dir) => {
    const q = new THREE.Quaternion().setFromUnitVectors(V3(0, 1, 0), dir.clone().normalize());
    const m = new THREE.Matrix4().compose(p, q, V3(1, 1, 1));
    near.add(steel, cyl(hr + 0.0012, hr + 0.0012, 0.009, 16), m);
    near.add(steel, rbox(0.008, 0.007, 0.012, 0.0015), m.clone().multiply(xf(hr + 0.004, 0, 0)));
  };
  clamp(at(0.004, ryy), d);
  clamp(V3(G.xMin - 0.014, 0.93, gz), V3(1, 0, 0));

  // Chain: through a hand slot, round the canopy post at the vendor-left corner, padlocked.
  const postX = LAYOUT.canopy.postX[0] + 0.016, postZ = LAYOUT.canopy.postZ[1] - 0.016;
  const cdir = V3(postX - cx, 0, postZ - cz).normalize(), cperp = V3(-cdir.z, 0, cdir.x);
  const cp = (rad, y, side = 0) => V3(cx, y, cz).addScaledVector(cdir, rad).addScaledVector(cperp, side);
  const dist = Math.hypot(postX - cx, postZ - cz), yPost = 0.914;
  const loop = [
    cp(0.112, 0.878, 0.004), cp(0.1035, 0.9, 0.002), cp(0.096, 0.876, -0.002), cp(0.104, 0.851, -0.006),
    cp(0.125, 0.82, -0.012), cp(0.19, 0.77, -0.02), cp(0.27, 0.765, -0.026), cp(dist - 0.045, 0.83, -0.03), cp(dist - 0.022, 0.9, -0.03),
    cp(dist, yPost, -0.031), cp(dist + 0.03, yPost, -0.006), cp(dist + 0.016, yPost, 0.03), cp(dist - 0.02, yPost - 0.004, 0.03),
    cp(dist - 0.05, 0.84, 0.026), cp(0.27, 0.775, 0.024), cp(0.19, 0.79, 0.018), cp(0.135, 0.84, 0.01),
  ];
  const curve = new THREE.CatmullRomCurve3(loop, true, 'centripetal');
  const pitch = 0.0152, nLinks = Math.round(curve.getLength() / pitch);
  const linkGeo = new THREE.TorusGeometry(0.0062, 0.0019, 6, 14); linkGeo.scale(1.55, 1, 1);
  const galv = M.steelUsed.clone(); galv.color.set(0x9a9c9e); galv.roughness = 0.45;
  const links = new THREE.InstancedMesh(linkGeo, galv, nLinks);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), ax = V3(1, 0, 0), tan = V3(), ref = V3();
  for (let i = 0; i < nLinks; i++) {
    const u = i / nLinks, p = curve.getPointAt(u);
    curve.getTangentAt(u, tan);
    ref.set(0, 1, 0); if (Math.abs(tan.y) > 0.9) ref.set(1, 0, 0);
    const side = V3().crossVectors(tan, ref).normalize(), up = V3().crossVectors(side, tan);
    m4.makeBasis(tan, up, side); q.setFromRotationMatrix(m4);
    q2.setFromAxisAngle(ax, (i % 2) * Math.PI / 2 + 0.25); q.multiply(q2);
    links.setMatrixAt(i, m4.compose(p, q, V3(1, 1, 1)));
  }
  links.castShadow = true; links.receiveShadow = true;
  group.add(links);
  const lockP = cp(dist - 0.06, 0.8, 0.03);
  near.add(brass, rbox(0.034, 0.03, 0.014, 0.003), xf(lockP.x, lockP.y - 0.03, lockP.z, 0.2, 0.7, 0.15));
  near.add(steel, new THREE.TorusGeometry(0.0095, 0.0026, 6, 16, Math.PI), xf(lockP.x, lockP.y - 0.016, lockP.z, 0.2, 0.7, 0.15));
}

// ---------------------------------------------------------------- vendor-side props

function addStool(near, mat, x, z, ry) {
  near.push(xf(x, 0, z, 0, ry, 0));
  const r0 = 0.17, r1 = 0.1465, h = 0.392, rAt = (y) => r0 + (r1 - r0) * (y / h);
  near.add(mat, lathe([[0.0165, 0.416], [0.0165, 0.4365], [0.0185, 0.4395], [0.022, 0.44], [0.05, 0.4388], [0.07, 0.439], [0.072, 0.4402], [0.074, 0.439], [0.098, 0.4392], [0.1, 0.4404], [0.102, 0.4392], [0.126, 0.44], [0.137, 0.4385], [0.143, 0.433], [0.146, 0.424], [0.1468, 0.41], [0.1465, 0.39]], 64));
  const a = 0.108, H = 0.25;
  const arch = (th) => {
    const d = Math.abs(((th + Math.PI / 4) % (Math.PI / 2)) - Math.PI / 4) * 0.165;
    return d < a ? H * Math.pow(1 - Math.pow(d / a, 2.4), 1 / 2.4) : 0;
  };
  near.add(mat, shellWall({ rAt, t: 0.003, n: 240, edge: (th) => { const b = arch(th); return [b, (b + h) / 2, (b + h) / 2, h]; } }));
  near.add(mat, new THREE.TorusGeometry(rAt(0.3) + 0.0005, 0.0045, 8, 64), xf(0, 0.3, 0, Math.PI / 2, 0, 0, 1, 1, 1.6));
  near.add(mat, new THREE.TorusGeometry(rAt(0.385) + 0.0005, 0.004, 8, 64), xf(0, 0.385, 0, Math.PI / 2, 0, 0, 1, 1, 1.8));
  const slope = Math.atan((r0 - r1) / h);
  for (let k = 0; k < 4; k++) {
    const th = k * Math.PI / 2 + Math.PI / 4;
    for (const s of [-1, 1]) {
      const t2 = th + s * 0.16, rm = rAt(0.15) + 0.001;
      near.add(mat, rbox(0.006, 0.3, 0.005, 0.002, 1), xf(0, 0, 0, 0, -t2, 0).multiply(xf(rm, 0.15, 0, 0, 0, slope)));
    }
    near.add(mat, rbox(0.03, 0.006, 0.07, 0.003), xf(0, 0, 0, 0, -th, 0).multiply(xf(rAt(0) - 0.012, 0.003, 0)));
  }
  near.pop();
}

function matTexture() {
  const t = canvasTex(512, 512, (g, W, H) => {
    g.fillStyle = '#2a2a2b'; g.fillRect(0, 0, W, H);
    const r = rng(77);
    for (let j = 0; j < 16; j++) for (let i = 0; i < 16; i++) {
      const x = (i + 0.5) * 32, y = (j + 0.5) * 32;
      g.fillStyle = '#060606'; g.beginPath(); g.arc(x, y, 9, 0, TAU); g.fill();
      g.strokeStyle = '#3a3a3b'; g.lineWidth = 2.5; g.beginPath(); g.arc(x, y, 12, 0, TAU); g.stroke();
    }
    speckle(g, r, 0, 0, W, H, 900, 1, 5, 'rgba(110,100,84,0.18)');
    speckle(g, r, 0, 0, W, H, 40, 12, 46, 'rgba(120,110,92,0.1)');
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function buildProps(M, near, group, labels) {
  const C = LAYOUT.counter;
  const lab = new THREE.MeshStandardMaterial({ map: labels.tex, roughness: 0.6 });
  const red = pbr('plastic_red', { repeat: 2, color: 0xe0362c, roughness: 0.42, physical: true, clearcoat: 0.25, clearcoatRoughness: 0.4, side: THREE.DoubleSide, normalScale: 0.5 });
  addStool(near, red, 1.52, 0.98, 0.5);
  addStool(near, red, -1.66, 0.84, 1.1);

  // Bucket with water, wire bail and a stainless ladle.
  const blue = M.plastic(0x1c53b8, 0.36); blue.side = THREE.DoubleSide;
  const bx = 1.3, bz = 0.42;
  near.push(xf(bx, 0, bz, 0, 0.6, 0));
  near.add(blue, lathe([[0, 0.007], [0.1, 0.007], [0.103, 0.001], [0.111, 0], [0.114, 0.004], [0.1425, 0.228], [0.1445, 0.231], [0.1445, 0.238], [0.143, 0.241], [0.1468, 0.27], [0.1535, 0.2705], [0.1545, 0.277], [0.151, 0.2805], [0.1445, 0.2805], [0.1435, 0.276], [0.139, 0.24], [0.1105, 0.013], [0, 0.012]], 64));
  near.add(new THREE.MeshPhysicalMaterial({ color: 0x0d2f52, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.78 }), new THREE.CircleGeometry(0.1325, 48), xf(0, 0.185, 0, -Math.PI / 2));
  for (const s of [-1, 1]) near.add(blue, rbox(0.028, 0.03, 0.012, 0.004), xf(0, 0.262, s * 0.151));
  const wire = M.steelUsed.clone(); wire.color.set(0xb9bbbd); wire.roughness = 0.35;
  near.add(wire, new THREE.TorusGeometry(0.158, 0.0022, 6, 48, Math.PI), xf(0, 0.262, 0, 0, 0, 1.92).multiply(xf(0, 0, 0, 0, Math.PI / 2, 0)));
  const ladle = xf(-0.035, 0.2, 0.02, 0.1, 0.5, 0.12);
  near.add(M.stainless, lathe([[0, -0.052], [0.02, -0.049], [0.04, -0.038], [0.055, -0.018], [0.06, 0], [0.0615, 0.001], [0.0605, 0.0025], [0.0555, -0.016], [0.039, -0.036], [0.02, -0.0465], [0, -0.0495]], 32), ladle);
  near.add(M.stainless, rbox(0.25, 0.003, 0.018, 0.0014), ladle.clone().multiply(xf(0.158, 0.064, 0, 0, 0, 0.52)));
  near.add(M.stainless, rbox(0.02, 0.003, 0.018, 0.0014), ladle.clone().multiply(xf(0.272, 0.122, 0, 0, 0, -0.5)));
  near.pop();

  // Flattened cartons tied with raffia.
  const cb = [pbr('cardboard', { repeat: 1.6, color: 0xc9a777, roughness: 0.92 }), pbr('cardboard', { repeat: 1.6, color: 0xa98a60, roughness: 0.95 })];
  const sx = 1.8, sz = -0.06, sr = rng(12);
  near.push(xf(sx, 0, sz, 0, -0.35, 0));
  let y = 0;
  for (let k = 0; k < 9; k++) {
    const t = k % 3 === 1 ? 0.016 : 0.01, w = 0.66 - sr() * 0.12, d2 = 0.47 - sr() * 0.08;
    near.add(cb[k % 2], rbox(w, t, d2, 0.0025, 1), xf((sr() - 0.5) * 0.05, y + t / 2, (sr() - 0.5) * 0.04, 0, (sr() - 0.5) * 0.12, (sr() - 0.5) * 0.008), { wuv: 1 });
    y += t + 0.0012;
  }
  near.add(lab, cellUV(new THREE.PlaneGeometry(0.2, 0.125), labels.cells.ship, 1024), xf(0.12, y + 0.0006, 0.06, -Math.PI / 2, 0, 0.2));
  const raffia = M.plastic(0xc9272a, 0.6);
  for (const [w, d2, rot] of [[0.7, 0.014, 0], [0.014, 0.5, 0]]) {
    near.add(raffia, rbox(w, 0.0012, d2, 0.0005, 1), xf(0.03, y + 0.001, -0.02, 0, rot + 0.04, 0));
    for (const s of [-1, 1]) near.add(raffia, rbox(w > d2 ? 0.0012 : w, y, w > d2 ? d2 : 0.0012, 0.0005, 1), xf(0.03 + (w > d2 ? s * w / 2 : 0), y / 2, -0.02 + (w > d2 ? 0 : s * d2 / 2), 0, 0.04, 0));
  }
  near.add(raffia, ball(8, 6), xf(0.03, y + 0.005, -0.02, 0, 0, 0, 0.012, 0.006, 0.01));
  near.pop();

  // Anti-fatigue mat where the vendor stands.
  const mt = matTexture(); mt.repeat.set(2.8, 1.75);
  const matMat = new THREE.MeshStandardMaterial({ map: mt, bumpMap: mt, bumpScale: 1.2, roughness: 0.88, color: 0x9a9a9a });
  near.add(matMat, rbox(0.9, 0.012, 0.56, 0.005, 2), xf(-0.06, 0.006, 0.88, 0, 0.03, 0));

  // Broom and long-handled dustpan resting on the push handle of the right short end.
  const hx = C.xMax + 0.105 + 0.0125, hy = 0.705;
  const green = M.plastic(0x1f8a57, 0.5);
  const tilt = 0.13, bzr = 0.1, bLen = 1.2, bx0 = hx + 0.012 + hy * Math.tan(tilt) + 0.012;
  const bm = xf(bx0, 0, bzr, 0, 0.5, tilt);
  near.push(bm);
  const pole = M.steelUsed.clone(); pole.color.set(0xc7c9ca); pole.roughness = 0.32;
  near.add(pole, cyl(0.011, 0.011, 0.98, 14), xf(0, 0.215 + 0.49, 0));
  near.add(M.blackPlastic, lathe([[0, 1.205], [0.009, 1.203], [0.0135, 1.195], [0.0135, 1.1], [0.012, 1.098]], 16));
  near.add(green, rbox(0.045, 0.05, 0.27, 0.012, 3), xf(0, 0.17, 0));
  near.add(green, lathe([[0.022, 0.19], [0.016, 0.215], [0.014, 0.25], [0.0118, 0.252]], 16));
  near.pop();
  const br = rng(31), nB = 260;
  const bGeo = cyl(0.0011, 0.0019, 0.17, 5); bGeo.translate(0, -0.085, 0);
  const bristles = new THREE.InstancedMesh(bGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 }), nB);
  const col = new THREE.Color(), e = new THREE.Euler(), qq = new THREE.Quaternion(), mm = new THREE.Matrix4();
  for (let i = 0; i < nB; i++) {
    const u = br() * 2 - 1, v = br() * 2 - 1;
    e.set(u * 0.22 + (br() - 0.5) * 0.08, 0, -v * 0.14 + (br() - 0.5) * 0.08 - 0.1);
    mm.compose(V3(v * 0.016, 0.152, u * 0.125), qq.setFromEuler(e), V3(1, 0.86 + br() * 0.2, 1)).premultiply(bm);
    bristles.setMatrixAt(i, mm);
    bristles.setColorAt(i, col.setHex(br() < 0.75 ? 0x2a9a63 : 0x1b6b45).multiplyScalar(0.7 + br() * 0.5));
  }
  bristles.castShadow = true;
  group.add(bristles);

  const galv = M.paint(0x3f8f80, 0.5);
  near.push(xf(hx + 0.055, 0, -0.13, 0, -0.08, 0));
  const side = new THREE.Shape(); side.moveTo(0, 0); side.lineTo(0.27, 0); side.lineTo(0.27, 0.012); side.lineTo(0.09, 0.115); side.lineTo(0, 0.115); side.closePath();
  for (const s of [-1, 1]) near.add(galv, new THREE.ExtrudeGeometry(side, { depth: 0.0012, bevelEnabled: false }), xf(0, 0.001, s * 0.14 - 0.0006), { wuv: 0.4 });
  near.add(galv, rbox(0.272, 0.0014, 0.282, 0.0005, 1), xf(0.135, 0.0012, 0), { wuv: 0.4 });
  near.add(galv, rbox(0.0014, 0.116, 0.282, 0.0005, 1), xf(0, 0.058, 0), { wuv: 0.4 });
  near.add(galv, rbox(0.092, 0.0014, 0.282, 0.0005, 1), xf(0.045, 0.1155, 0), { wuv: 0.4 });
  near.add(galv, rod([0.27, 0.004, -0.14], [0.27, 0.004, 0.14], 0.003));
  const wood = M.wood.clone(); wood.color.set(0xb98d5c);
  near.add(wood, rod([0.028, 0.1, 0], [-0.034, 0.84, 0], 0.0115, 0.0115, 12));
  near.add(galv, lathe([[0.0125, 0], [0.014, 0.004], [0.014, 0.07], [0.0125, 0.072]], 12), xf(0.028, 0.1, 0, 0, 0, 0.0835));
  near.add(galv, rbox(0.05, 0.004, 0.05, 0.0015), xf(0.03, 0.118, 0));
  near.pop();
}

// ---------------------------------------------------------------- the customers' walk
// Planks on a frame of posts and rails, open underneath: the gas hose runs through there.
function buildPlatform(M, near) {
  const P = LAYOUT.platform, r = rng(57), wood = M.wood.clone(), post = M.wood.clone(), steel = M.steelUsed.clone();
  wood.vertexColors = true; wood.roughness = 0.95; post.color.set(0x5d4a38); post.roughness = 0.9; steel.color.set(0x77746f);
  const T = 0.026, across = 5, gap = 0.007, deep = P.zMax - P.zMin, w = (deep - gap * (across - 1)) / across, mid = (P.zMin + P.zMax) / 2;
  // Feet have worn the stain off along the middle; the edges and board ends stay dark.
  const board = (x0, x1, y, z, wide, edgeZ) => {
    const tone = 0.7 + r() * 0.3, warm = r() * 0.06, g = new RoundedBoxGeometry(x1 - x0, T, wide, 2, 0.004), n = Math.max(2, Math.round((x1 - x0) / 0.06));
    const cut = new THREE.BoxGeometry(x1 - x0 - 0.008, 0.0004, wide - 0.008, n, 1, 3);
    const col = (x, yy, zz) => {
      const worn = 1 - Math.min(1, Math.abs(zz - mid) / (deep * 0.5)) ** 2, end = Math.min(1, Math.min(x - x0, x1 - x) / 0.09), spot = 0.5 + 0.5 * Math.sin(x * 9.1 + zz * 31) * Math.sin(x * 3.7 - zz * 17);
      const k = tone * (0.36 + 0.34 * worn * (0.55 + 0.45 * spot)) * (0.8 + 0.2 * end) * (edgeZ ? 0.9 : 1);
      return new THREE.Color(k * (0.98 + warm), k * 0.92, k * (0.84 - warm));
    };
    const at = xf((x0 + x1) / 2, y - T / 2 + (r() - 0.5) * 0.003, z, (r() - 0.5) * 0.006, (r() - 0.5) * 0.002, 0);
    near.add(wood, g, at, { wuv: 1, color: col });
    near.add(wood, cut, at.clone().multiply(xf(0, T / 2 + 0.0002, 0)), { wuv: 1, color: col });
    for (const x of [x0 + 0.03, x1 - 0.03]) for (const s of [-1, 1]) near.add(steel, cyl(0.0042, 0.0042, 0.0012, 8), xf(x, y + 0.0016, z + s * wide * 0.28));
  };
  const joists = [P.xMin + 0.05, -0.95, 0.02, 0.9, P.xMax - 0.05];
  for (let k = 0; k < across; k++) {
    // Joints sit on joists, never two side by side.
    const cuts = k % 2 ? [P.xMin, joists[2], P.xMax] : [P.xMin, joists[1], joists[3], P.xMax];
    for (let i = 0; i + 1 < cuts.length; i++) board(cuts[i] + 0.0015, cuts[i + 1] - 0.0015, P.y, P.zMin + w / 2 + k * (w + gap), w, k === 0 || k === across - 1);
  }
  const y0 = P.y - T, rail = 0.085;
  for (const z of [P.zMin + 0.035, P.zMax - 0.035]) {
    near.add(post, rbox(P.xMax - P.xMin - 0.02, rail, 0.036, 0.004), xf((P.xMin + P.xMax) / 2, y0 - rail / 2, z), { wuv: 1 });
    near.add(post, rbox(P.xMax - P.xMin - 0.1, 0.06, 0.026, 0.004), xf((P.xMin + P.xMax) / 2, 0.15, z), { wuv: 1 });
    for (const x of joists) {
      near.add(post, rbox(0.07, y0 - rail, 0.07, 0.004), xf(x, (y0 - rail) / 2, z), { wuv: 1 });
      for (const s of [-1, 1]) near.add(steel, cyl(0.007, 0.007, 0.006, 6), xf(x + s * 0.016, y0 - rail / 2 + s * 0.02, z + (z < mid ? -0.02 : 0.02), Math.PI / 2));
    }
  }
  for (const x of joists) near.add(post, rbox(0.045, 0.07, deep - 0.11, 0.004), xf(x, y0 - 0.037, mid), { wuv: 1 });
  // Steps at the end the customers come from.
  const rise = P.y / P.risers;
  for (let k = 1; k < P.risers; k++) {
    const x1 = P.xMin - (k - 1) * P.tread, x0 = x1 - P.tread, y = P.y - k * rise, half = (deep - 0.03) / 2;
    for (const s of [-1, 1]) {
      const long = P.tread - 0.004, wide = half - 0.004;
      board(x0, x0 + long + 0.012, y, mid + s * half / 2, wide, false);
      near.add(post, rbox(P.tread - 0.01, y - T, 0.032, 0.004), xf((x0 + x1) / 2 + 0.005, (y - T) / 2, mid + s * (half - 0.02)), { wuv: 1 });
    }
    near.add(post, rbox(0.022, y - T, 2 * half - 0.05, 0.004), xf(x0 + 0.022, (y - T) / 2, mid), { wuv: 1 });
  }
}

// ---------------------------------------------------------------- scooters

function addScooter(near, M, S, x, z, ry, paintColor, plate, { box = false, helmet = false } = {}) {
  const paint = M.plastic(paintColor, 0.28); paint.clearcoat = 0.8; paint.clearcoatRoughness = 0.18;
  const lean = 0.17, ss = THREE.MathUtils.smoothstep;
  near.push(xf(x, 0, z, 0, ry, 0).multiply(xf(0, 0, 0, lean, 0, 0)));
  const wheel = (wx) => {
    near.add(S.tyre, new THREE.TorusGeometry(0.155, 0.055, 12, 30), xf(wx, 0.21, 0));
    near.add(S.alloy, lathe([[0, 0.035], [0.03, 0.035], [0.04, 0.012], [0.09, 0.012], [0.108, 0.04], [0.112, 0.04], [0.112, -0.04], [0.108, -0.04], [0.09, -0.012], [0.04, -0.012], [0.03, -0.035], [0, -0.035]], 24), xf(wx, 0.21, 0, Math.PI / 2));
  };
  // Rear half.
  wheel(-0.62);
  const body = sball(0.62, 30, 20, (px, py, pz) => {
    const t = Math.max(0, -px);
    pz *= 1 - 0.34 * t * t; py += 0.3 * t * t;
    if (px > 0) py -= 0.12 * px * px;
    if (py < -0.55) py = -0.55 + (py + 0.55) * 0.3;
    return [px, py, pz];
  });
  near.add(paint, body, xf(-0.44, 0.5, 0, 0, 0, 0, 0.5, 0.19, 0.185));
  near.add(S.black, sball(0.6, 22, 12), xf(-0.4, 0.345, 0, 0, 0, 0.03, 0.44, 0.07, 0.172));
  const seat = sball(0.72, 26, 14, (px, py, pz) => [px, (py < 0 ? py * 0.3 : py) + 0.5 * ss(-px, 0.05, 0.6) - 0.25 * ss(px, 0.5, 1), pz * (1 - 0.22 * Math.max(0, px) ** 2)]);
  near.add(S.vinyl, seat, xf(-0.37, 0.698, 0, 0, 0, 0, 0.39, 0.058, 0.158));
  near.add(S.black, rbox(0.5, 0.05, 0.36, 0.02, 3), xf(0.1, 0.275, 0));
  for (const s of [-1, 1]) near.add(paint, rbox(0.5, 0.075, 0.02, 0.009, 2), xf(0.1, 0.283, s * 0.178, 0, s * -0.02, 0));
  near.add(S.tail, ball(14, 10), xf(-0.945, 0.6, 0, 0, 0, 0, 0.04, 0.035, 0.095));
  for (const s of [-1, 1]) near.add(S.amber, ball(10, 8), xf(-0.91, 0.555, s * 0.115, 0, 0, 0, 0.035, 0.02, 0.03));
  near.add(S.black, new THREE.TorusGeometry(0.222, 0.062, 8, 16, 1.25), xf(-0.62, 0.21, 0, 0, 0, 1.75));
  near.add(S.black, rbox(0.006, 0.17, 0.2, 0.003, 1), xf(-0.925, 0.41, 0, 0, 0, -0.35));
  near.add(S.label, cellUV(new THREE.PlaneGeometry(0.26, 0.14), plate, 1024), xf(-0.931, 0.415, 0, 0, -Math.PI / 2, 0).multiply(xf(0, 0, 0, -0.35, 0, 0)));
  near.add(S.black, tube([[-0.62, 0.725, 0.145], [-0.84, 0.765, 0.15], [-0.955, 0.775, 0.09], [-0.97, 0.775, 0], [-0.955, 0.775, -0.09], [-0.84, 0.765, -0.15], [-0.62, 0.725, -0.145]], 0.011, 40, 8));
  near.add(S.alloy, rbox(0.52, 0.15, 0.085, 0.03, 3), xf(-0.42, 0.25, 0.115));
  near.add(S.alloy, cyl(0.082, 0.082, 0.03, 24), xf(-0.24, 0.255, 0.165, Math.PI / 2));
  near.add(S.exhaust, new THREE.CapsuleGeometry(0.052, 0.34, 6, 16), xf(-0.62, 0.3, -0.165, 0, 0, Math.PI / 2 - 0.12));
  near.add(S.exhaust, rbox(0.24, 0.06, 0.012, 0.006, 2), xf(-0.62, 0.3, -0.219, 0, 0, -0.12));
  near.add(S.black, rod([-0.3, 0.26, -0.13], [-0.45, 0.28, -0.165], 0.018, 0.022));
  near.add(S.exhaust, rod([-0.64, 0.25, 0.165], [-0.6, 0.5, 0.15], 0.012));
  near.add(S.spring, rod([-0.636, 0.29, 0.164], [-0.608, 0.47, 0.153], 0.024));
  near.add(S.black, rod([0.0, 0.25, 0.13], [-0.03, 0.045, 0.25], 0.009));
  near.add(S.black, rbox(0.05, 0.008, 0.03, 0.003), xf(-0.03, 0.04, 0.255, lean));
  if (box) {
    near.add(S.black, rbox(0.34, 0.28, 0.38, 0.045, 4), xf(-0.9, 0.95, 0));
    near.add(S.tail, rbox(0.008, 0.035, 0.18, 0.003), xf(-1.071, 0.92, 0));
    near.add(S.black, rbox(0.3, 0.02, 0.26, 0.008), xf(-0.88, 0.8, 0));
    near.add(S.black, rod([-0.8, 0.72, 0], [-0.86, 0.8, 0], 0.014));
  }
  if (helmet) {
    near.add(S.helmet, new THREE.SphereGeometry(0.13, 22, 14, 0, TAU, 0, Math.PI * 0.62), xf(-0.2, 0.805, 0.01, 0.06, 0.4, 0.05, 1, 0.95, 0.92));
    near.add(S.black, new THREE.TorusGeometry(0.119, 0.008, 6, 28), xf(-0.2, 0.76, 0.01, Math.PI / 2 + 0.06, 0, 0, 1, 0.92, 1));
  }
  // Steered front end.
  const piv = V3(0.47, 0.6, 0), axis = V3(-0.454, 0.891, 0).normalize();
  near.push(xf(piv.x, piv.y, piv.z).multiply(new THREE.Matrix4().makeRotationAxis(axis, -0.5)).multiply(xf(-piv.x, -piv.y, -piv.z)));
  wheel(0.63);
  for (const s of [-1, 1]) near.add(S.exhaust, rod([0.63, 0.21, s * 0.075], [0.5, 0.52, s * 0.075], 0.016, 0.014));
  near.add(paint, new THREE.TorusGeometry(0.216, 0.07, 8, 22, 2.3), xf(0.63, 0.21, 0, 0, 0, 0.5));
  near.add(S.black, rod([0.5, 0.5, 0], [0.365, 0.99, 0], 0.02));
  near.add(paint, sball(0.8, 22, 14), xf(0.375, 0.995, 0, 0, 0, 0.25, 0.12, 0.075, 0.18));
  near.add(S.lens, ball(16, 10), xf(0.462, 0.985, 0, 0, 0, 0.25, 0.035, 0.05, 0.085));
  for (const s of [-1, 1]) near.add(S.amber, ball(10, 8), xf(0.43, 0.965, s * 0.15, 0, 0, 0, 0.03, 0.02, 0.032));
  near.add(S.black, sball(0.7, 12, 8), xf(0.315, 1.05, 0, 0, 0, 0.5, 0.045, 0.02, 0.07));
  near.add(S.black, rod([0.335, 1.03, -0.3], [0.335, 1.03, 0.3], 0.011));
  for (const s of [-1, 1]) {
    near.add(S.tyre, rod([0.335, 1.03, s * 0.24], [0.335, 1.03, s * 0.35], 0.0165, 0.0165, 12));
    near.add(S.chrome, rod([0.365, 1.035, s * 0.2], [0.385, 1.03, s * 0.34], 0.004));
    near.add(S.black, rod([0.345, 1.04, s * 0.2], [0.325, 1.15, s * 0.25], 0.006));
    near.add(S.black, sball(0.75, 14, 10), xf(0.322, 1.175, s * 0.265, 0, 0, 0.1, 0.014, 0.04, 0.062));
    near.add(S.chrome, new THREE.CircleGeometry(1, 20), xf(0.3075, 1.175, s * 0.265, 0, -Math.PI / 2, 0, 0.054, 0.034, 1));
  }
  near.pop();
  // Leg shield and apron stay with the frame.
  near.add(paint, sball(0.55, 22, 18), xf(0.41, 0.63, 0, 0, 0, 0.2, 0.045, 0.34, 0.2));
  near.add(S.black, sball(0.55, 18, 14), xf(0.378, 0.62, 0, 0, 0, 0.2, 0.03, 0.31, 0.184));
  near.add(paint, sball(0.8, 16, 12), xf(0.455, 0.58, 0, 0, 0, 0.24, 0.05, 0.22, 0.1));
  near.pop();
}

function buildScooters(M, near, labels) {
  const S = {
    tyre: M.rubber,
    alloy: (() => { const m = M.steelUsed.clone(); m.color.set(0x8d8f92); m.roughness = 0.45; return m; })(),
    black: (() => { const m = M.blackPlastic.clone(); m.roughness = 0.55; return m; })(),
    vinyl: new THREE.MeshStandardMaterial({ color: 0x0d0d0e, roughness: 0.62 }),
    chrome: M.chrome,
    exhaust: (() => { const m = M.castIron.clone(); m.color.set(0x3a3a3c); m.roughness = 0.5; return m; })(),
    spring: M.plastic(0xa01c1c, 0.4),
    tail: new THREE.MeshPhysicalMaterial({ color: 0x7a0c10, roughness: 0.15, clearcoat: 1, emissive: 0x3a0204, emissiveIntensity: 0.4 }),
    amber: new THREE.MeshPhysicalMaterial({ color: 0xc8700f, roughness: 0.2, clearcoat: 1 }),
    lens: new THREE.MeshPhysicalMaterial({ color: 0x5e6468, roughness: 0.12, metalness: 0.9, clearcoat: 1 }),
    helmet: (() => { const m = M.plastic(0xe9e4d6, 0.25); m.side = THREE.DoubleSide; return m; })(),
    label: new THREE.MeshStandardMaterial({ map: labels.tex, roughness: 0.5 }),
  };
  addScooter(near, M, S, 2.3, KERB_A + 0.98, Math.PI / 2 - 0.05, 0x1f3f8f, labels.cells.plate0, { helmet: true });
  addScooter(near, M, S, 3.2, KERB_A + 1.02, Math.PI / 2 + 0.07, 0xe6e4dc, labels.cells.plate1, { box: true });
  addScooter(near, M, S, -5.75, KERB_B - 1.0, -Math.PI / 2 + 0.04, 0xa31c22, labels.cells.plate2);
}

// ---------------------------------------------------------------- background

const VSIGNS = [
  ['牙科', '#f4f6f8', '#1b4fa8'], ['鹹酥雞', '#d8232a', '#ffe14a'], ['當舖', '#ffd21f', '#c2161c'], ['中醫診所', '#12703c', '#f4f6ee'],
  ['眼鏡行', '#1f56b5', '#ffffff'], ['牛肉麵', '#c81e1e', '#ffffff'], ['珍珠奶茶', '#e84a7a', '#ffffff'], ['機車行', '#f2f2ee', '#c2161c'],
  ['旅社', 'neon', '#ff3a30'], ['檳榔', 'neon', '#38ff7a'], ['素食', '#ffd21f', '#12703c'], ['通訊行', '#1c6fd0', '#fff36b'],
  ['滷味', '#b3161c', '#ffd21f'], ['水果行', '#1d8a45', '#fff36b'], ['彩券', '#ffd21f', '#d8232a'], ['豆花', '#f6f1e0', '#7a3b12'],
];
const HSIGNS = [
  ['古早味蚵仔煎', '#d8232a', '#ffe14a'], ['大腸麵線', '#ffd21f', '#b3161c'], ['地瓜球', '#f08a1c', '#ffffff'], ['香雞排', '#c81e1e', '#fff36b'],
  ['平價快炒', '#f4f4ee', '#c2161c'], ['水餃・酸辣湯', '#12703c', '#fff36b'], ['手機配件', '#1c6fd0', '#ffffff'], ['五金百貨', '#f2e9c8', '#27407a'],
];

function paintSign(g, x, y, w, h, [text, bg, fg], vertical) {
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  const neon = bg === 'neon';
  if (neon) { g.fillStyle = '#07070a'; g.fillRect(x, y, w, h); } else {
    const gr = vertical ? g.createLinearGradient(x, y, x + w, y) : g.createLinearGradient(x, y, x, y + h);
    gr.addColorStop(0, bg); gr.addColorStop(0.5, bg); gr.addColorStop(1, bg);
    g.fillStyle = gr; g.fillRect(x, y, w, h);
    // Fluorescent tubes behind acrylic: brighter bands, dim ends.
    g.globalCompositeOperation = 'multiply';
    const sh = vertical ? g.createLinearGradient(x, y, x, y + h) : g.createLinearGradient(x, y, x + w, y);
    for (let i = 0; i <= 12; i++) { const v = Math.round(255 * (0.8 + 0.2 * Math.abs(Math.sin((i / 12) * Math.PI * 2.5 + 0.4)))); sh.addColorStop(i / 12, `rgb(${v},${v},${v})`); }
    g.fillStyle = sh; g.fillRect(x, y, w, h);
    g.globalCompositeOperation = 'source-over';
    g.strokeStyle = 'rgba(0,0,0,0.55)'; g.lineWidth = Math.max(4, w * 0.02); g.strokeRect(x + 3, y + 3, w - 6, h - 6);
  }
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const chars = [...text], n = chars.length;
  const size = vertical ? Math.min(w * 0.74, (h * 0.86) / n) : Math.min(h * 0.66, (w * 0.9) / n);
  g.font = `900 ${size}px ${n <= 2 && !neon ? KAI : CJK}`;
  chars.forEach((c, i) => {
    const px = vertical ? x + w / 2 : x + w / 2 + (i - (n - 1) / 2) * size * 1.04;
    const py = vertical ? y + h / 2 + (i - (n - 1) / 2) * size * 1.08 : y + h / 2 + size * 0.03;
    if (neon) {
      g.shadowColor = fg; g.shadowBlur = size * 0.28; g.strokeStyle = fg; g.lineWidth = size * 0.07; g.strokeText(c, px, py);
      g.shadowBlur = size * 0.08; g.strokeStyle = '#fff'; g.lineWidth = size * 0.018; g.strokeText(c, px, py);
      g.shadowBlur = 0;
    } else { g.fillStyle = fg; g.fillText(c, px, py); }
  });
  if (neon) { g.strokeStyle = fg; g.shadowColor = fg; g.shadowBlur = 18; g.lineWidth = 6; g.strokeRect(x + 16, y + 16, w - 32, h - 32); }
  g.restore();
}

function signAtlas() {
  const cells = { v: [], h: [] };
  const tex = canvasTex(2048, 2048, (g) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, 2048, 2048);
    VSIGNS.forEach((s, i) => { const c = [(i % 8) * 256 + 4, Math.floor(i / 8) * 768 + 4, 248, 760]; cells.v.push(c); paintSign(g, ...c, s, true); });
    HSIGNS.forEach((s, i) => { const c = [(i % 2) * 1024 + 4, 1536 + Math.floor(i / 2) * 128 + 4, 1016, 120]; cells.h.push(c); paintSign(g, ...c, s, false); });
  });
  return { tex, cells };
}

function neonTexture() {
  return canvasTex(256, 768, (g, W, H) => {
    g.fillStyle = '#050507'; g.fillRect(0, 0, W, H);
    paintSign(g, 0, 0, W, H * 0.8, ['卡拉OK', 'neon', '#ff3fa0'], true);
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = 'bold 84px Arial';
    g.shadowColor = '#35d8ff'; g.shadowBlur = 26; g.strokeStyle = '#35d8ff'; g.lineWidth = 6; g.strokeText('24H', W / 2, H * 0.89);
    g.shadowBlur = 6; g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.strokeText('24H', W / 2, H * 0.89);
  });
}

// Ground-floor shopfronts, 24 m wide and 3.75 m tall, painted as they look at night.
function shopRowTexture(bays, seed, ambient) {
  const W = 4096, H = 640, ppm = W / 24;
  return canvasTex(W, H, (g) => {
    const r = rng(seed);
    const px = (m) => m * ppm, py = (m) => H - m * ppm;
    const rect = (c, x, y, w, h) => { g.fillStyle = c; g.fillRect(px(x), py(y + h), w * ppm, h * ppm); };
    const text = (t, x, y, size, c, font = CJK, weight = '900') => { g.fillStyle = c; g.font = `${weight} ${size * ppm}px ${font}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, px(x), py(y)); };
    const tiles = (x, y, w, h, c, line, s = 0.06) => {
      rect(c, x, y, w, h); g.fillStyle = line;
      for (let i = 0; i <= w / s; i++) g.fillRect(px(x + i * s), py(y + h), 1.2, h * ppm);
      for (let j = 0; j <= h / s; j++) g.fillRect(px(x), py(y + j * s), w * ppm, 1.2);
    };
    const tileCols = [['#b9b2a2', '#8c8678'], ['#8f4a3c', '#6c3529'], ['#9aa9a4', '#75827e'], ['#c7c0ae', '#99917f']];
    g.fillStyle = '#6e6a62'; g.fillRect(0, 0, W, H);
    bays.forEach((b, i) => {
      const x0 = i * 4, [tc, tl] = tileCols[(i + seed) % tileCols.length];
      tiles(x0, 0, 4, 3.75, tc, tl);
      rect('#7b776e', x0, 2.72, 4, 0.1);
      rect(b.lit ? '#0c0c0c' : '#4b4a47', x0 + 0.22, 2.9, 3.56, 0.72);
      if (!b.lit && b.sign) { rect(b.sign[1], x0 + 0.26, 2.94, 3.48, 0.64); text(b.sign[0], x0 + 2, 3.25, 0.46, b.sign[2]); }
      const ox = x0 + 0.32, ow = 3.36, oh = 2.7;
      if (b.kind === 'shutter' || b.kind === 'door') {
        const sw = b.kind === 'door' ? ow - 1.15 : ow;
        rect(b.color ?? '#8a9097', ox, 0, sw, oh);
        for (let y = 0; y < oh; y += 0.075) { rect('rgba(255,255,255,0.16)', ox, y + 0.05, sw, 0.02); rect('rgba(0,0,0,0.28)', ox, y, sw, 0.022); }
        rect('#55595e', ox, 0, sw, 0.09); rect('#3d4044', ox + sw / 2 - 0.09, 0.1, 0.18, 0.1);
        rect('#565a5f', ox, oh - 0.26, sw, 0.26);
        for (let k = 0; k < 5; k++) { const w2 = 0.2 + r() * 0.3, h2 = 0.25 + r() * 0.3; rect(['#e8e3d2', '#e6c64a', '#d9d9d9', '#d16a5a'][Math.floor(r() * 4)], ox + 0.1 + r() * (sw - 0.6), 0.8 + r() * 1.1, w2, h2); }
        g.save(); g.globalAlpha = 0.6; g.strokeStyle = ['#23262b', '#7a1f1a', '#1d3d7a'][i % 3]; g.lineWidth = 5; g.beginPath();
        let sxp = px(ox + 0.4), syp = py(0.9); g.moveTo(sxp, syp);
        for (let k = 0; k < 9; k++) { sxp += 22 + r() * 30; syp += (r() - 0.5) * 90; g.lineTo(sxp, syp); }
        g.stroke(); g.restore();
        for (let k = 0; k < 14; k++) { const xx = ox + r() * sw; rect('rgba(90,60,40,0.14)', xx, 0, 0.03 + r() * 0.06, 0.4 + r() * 1.8); }
        if (b.kind === 'door') {
          const dx = ox + sw + 0.1;
          rect('#3b3a38', dx - 0.05, 0, 1.1, 2.3); rect('#8e1f1c', dx, 0, 1.0, 2.22);
          rect('rgba(0,0,0,0.25)', dx + 0.08, 0.15, 0.84, 0.85); rect('rgba(0,0,0,0.25)', dx + 0.08, 1.12, 0.84, 0.95);
          for (let k = 0; k < 7; k++) rect('#5d1512', dx + 0.1 + k * 0.125, 1.15, 0.03, 0.9);
          rect('#c9a24a', dx + 0.84, 1.02, 0.07, 0.14);
          rect('#c2161c', dx - 0.22, 0.75, 0.15, 1.4); rect('#c2161c', dx + 1.07, 0.75, 0.15, 1.4); rect('#c2161c', dx + 0.15, 2.34, 0.7, 0.17);
          for (let k = 0; k < 7; k++) { rect('#2a1408', dx - 0.19, 0.83 + k * 0.185, 0.09, 0.1); rect('#2a1408', dx + 1.1, 0.83 + k * 0.185, 0.09, 0.1); }
          rect('#4a6a8a', dx + 0.3, 2.52, 0.4, 0.14);
        }
      } else rect('#050505', ox, 0, ow, oh);
      rect('rgba(40,34,28,0.45)', x0, 0, 4, 0.12);
      for (let k = 0; k < 10; k++) { const xx = x0 + r() * 4; rect('rgba(50,44,38,0.18)', xx, 2.0 + r() * 1.2, 0.04 + r() * 0.08, 0.3 + r() * 0.5); }
    });
    // Night falloff, with pools where the lit shops spill onto their neighbours.
    const lm = document.createElement('canvas'); lm.width = W / 4; lm.height = H / 4;
    const l = lm.getContext('2d');
    l.fillStyle = ambient; l.fillRect(0, 0, lm.width, lm.height);
    const gr0 = l.createLinearGradient(0, 0, 0, lm.height); gr0.addColorStop(0, 'rgba(0,0,0,0.5)'); gr0.addColorStop(0.5, 'rgba(0,0,0,0)');
    l.fillStyle = gr0; l.fillRect(0, 0, lm.width, lm.height);
    bays.forEach((b, i) => {
      if (!b.lit) return;
      glow(l, px(i * 4 + 2) / 4, py(1.5) / 4, px(4.4) / 4, b.glow ?? '#ffe2b8', 0.85);
      glow(l, px(i * 4 + 2) / 4, py(3.2) / 4, px(2.6) / 4, b.sign?.[1] ?? '#ffffff', 0.5);
    });
    g.globalCompositeOperation = 'multiply'; g.drawImage(lm, 0, 0, W, H); g.globalCompositeOperation = 'source-over';

    bays.forEach((b, i) => {
      if (!b.lit) return;
      const x0 = i * 4, ox = x0 + 0.32, ow = 3.36, oh = 2.7;
      if (b.sign) { paintSign(g, px(x0 + 0.26), py(3.58), 3.48 * ppm, 0.64 * ppm, b.sign, false); }
      if (b.kind === 'glass') {
        const gr = g.createLinearGradient(0, py(oh), 0, py(0));
        gr.addColorStop(0, b.inner ?? '#e4e9dc'); gr.addColorStop(0.55, '#b4b9ab'); gr.addColorStop(1, '#6f7368');
        g.fillStyle = gr; g.fillRect(px(ox), py(oh), ow * ppm, oh * ppm);
        for (let k = 0; k < 3; k++) rect('rgba(255,255,255,0.95)', ox + 0.25 + k * 1.1, 2.52 - k * 0.07, 0.8, 0.045);
        for (let s2 = 0; s2 < 5; s2++) {
          const y = 0.5 + s2 * 0.4;
          rect('#73766e', ox + 0.1, y - 0.03, ow - 1.3, 0.03);
          for (let xx = ox + 0.12; xx < ox + ow - 1.3;) {
            const w2 = 0.04 + r() * 0.08, h2 = 0.1 + r() * 0.18;
            rect(`hsl(${Math.floor(r() * 360)},${18 + r() * 42}%,${32 + r() * 38}%)`, xx, y, w2 * 0.88, h2); xx += w2;
          }
        }
        rect('#4d4f4a', ox + 0.1, 0, ow - 1.3, 0.46); rect('#8b8e84', ox + 0.1, 0.44, ow - 1.3, 0.03);
        person(g, px(ox + 1.75), py(0), 1.62 * ppm, '#e8ece6');
        soften(g, 5, px(ox), py(oh), ow * ppm, oh * ppm);
        rect('rgba(236,240,230,0.55)', ox + ow - 1.1, 0, 1.0, 2.3);
        rect('#25282a', ox + ow - 1.16, 0, 0.06, oh); rect('#25282a', ox + ow - 0.62, 0, 0.04, 2.3); rect('#25282a', ox, 2.3, ow, 0.05);
        for (const xx of [ox, ox + 1.1, ox + ow - 0.05]) rect('#222426', xx, 0, 0.05, oh);
        for (let k = 0; k < 4; k++) rect(['rgba(196,44,48,0.85)', 'rgba(232,196,52,0.85)', 'rgba(36,116,72,0.85)', 'rgba(232,232,224,0.9)'][k], ox + 0.16 + (k % 2) * 0.5, 1.1 + Math.floor(k / 2) * 0.62 + (k % 2) * 0.08, 0.38, 0.5);
        if (b.cross) { rect('#16b055', ox + ow - 0.78, 2.42, 0.3, 0.1); rect('#16b055', ox + ow - 0.68, 2.32, 0.1, 0.3); }
        rect('#9a9c96', ox + ow - 0.66, 0.9, 0.03, 0.4); rect('#9a9c96', ox + ow - 0.59, 0.9, 0.03, 0.4);
      } else if (b.kind === 'open') {
        const gr = g.createLinearGradient(0, py(oh), 0, py(0));
        gr.addColorStop(0, '#f2cf9c'); gr.addColorStop(0.5, '#c89458'); gr.addColorStop(1, '#5c3d24');
        g.fillStyle = gr; g.fillRect(px(ox), py(oh), ow * ppm, oh * ppm);
        tiles(ox, 0, ow, 1.15, 'rgba(238,226,200,0.55)', 'rgba(120,96,70,0.35)', 0.1);
        rect('#a8262a', ox + 0.3, 1.85, 1.9, 0.46);
        for (let k = 0; k < 9; k++) { rect('#f2d874', ox + 0.38 + k * 0.2, 1.92, 0.04, 0.32); rect('#f6efe0', ox + 0.45 + k * 0.2, 1.97, 0.025, 0.22); }
        rect('#dfeaf2', ox + 2.5, 0.35, 0.66, 1.75); rect('#a8c4dc', ox + 2.56, 1.15, 0.54, 0.85); rect('#8fb0cc', ox + 2.56, 0.45, 0.54, 0.6); rect('#34363a', ox + 2.82, 0.35, 0.02, 1.75);
        for (let k = 0; k < 2; k++) rect('#fff6dc', ox + 0.3 + k * 1.6, 2.5 - k * 0.06, 1.1, 0.05);
        rect('#3a2616', ox, 0, 1.5, 0.95); rect('#b9bcbe', ox, 0.95, 1.55, 0.05);
        for (const [cx2, w2] of [[0.3, 0.3], [0.75, 0.36], [1.2, 0.26]]) { rect('#8d9093', ox + cx2 - w2 / 2, 1.0, w2, 0.24); rect('#55585b', ox + cx2 - w2 / 2 - 0.02, 1.22, w2 + 0.04, 0.03); }
        glow(g, px(ox + 0.75), py(1.5), 0.5 * ppm, '#fff2dc', 0.35);
        person(g, px(ox + 0.95), py(0.1), 1.6 * ppm, '#d8d2c4');
        person(g, px(ox + 2.0), py(-0.38), 1.55 * ppm, '#3a4a66', '#b98a66', true);
        person(g, px(ox + 2.75), py(-0.42), 1.5 * ppm, '#7a2a2a', '#c09070', true);
        rect('#4a3524', ox + 1.75, 0.7, 1.3, 0.05); rect('#33241a', ox + 1.85, 0, 0.05, 0.7); rect('#33241a', ox + 2.9, 0, 0.05, 0.7);
        for (const sx2 of [1.7, 2.3, 3.0]) { rect('#a8262a', ox + sx2, 0.4, 0.26, 0.04); rect('#7a1c1e', ox + sx2 + 0.03, 0, 0.2, 0.4); }
        soften(g, 4, px(ox), py(oh), ow * ppm, oh * ppm);
        for (const lx of [0.55, 1.95]) {
          glow(g, px(ox + lx), py(2.5), 0.45 * ppm, '#ff5a30', 0.55);
          const lg = g.createRadialGradient(px(ox + lx), py(2.5), 0, px(ox + lx), py(2.5), 0.2 * ppm);
          lg.addColorStop(0, '#ff8a4a'); lg.addColorStop(1, '#d8281c');
          g.fillStyle = lg; g.beginPath(); g.ellipse(px(ox + lx), py(2.5), 0.15 * ppm, 0.18 * ppm, 0, 0, TAU); g.fill();
          rect('#d9a82a', ox + lx - 0.08, 2.67, 0.16, 0.03); rect('#d9a82a', ox + lx - 0.08, 2.3, 0.16, 0.03); rect('#d9a82a', ox + lx - 0.01, 2.14, 0.02, 0.16);
        }
      }
      glow(g, px(x0 + 2), py(1.4), 3.2 * ppm, b.glow ?? '#ffe2b8', 0.1);
    });
    soften(g, 2.2);
  });
}

function upperTexture(seed) {
  const W = 2048, H = 1024, ppm = W / 24;
  return canvasTex(W, H, (g) => {
    const r = rng(seed), py = (m) => H - m * ppm;
    const rect = (c, x, y, w, h) => { g.fillStyle = c; g.fillRect(x * ppm, py(y + h), w * ppm, h * ppm); };
    const lit = [];
    for (let b = 0; b < 6; b++) {
      const x0 = b * 4, wall = ['#8f8a80', '#7a6f64', '#8d9692', '#9a8f7c', '#77797c', '#8a7466'][(b + seed) % 6];
      rect(wall, x0, 0, 4, 12);
      g.fillStyle = 'rgba(0,0,0,0.12)'; for (let y = 0; y < 12; y += 0.12) g.fillRect(x0 * ppm, py(y), 4 * ppm, 1);
      rect('rgba(0,0,0,0.35)', x0, 0, 0.05, 12);
      for (let f = 0; f < 4; f++) {
        const y0 = f * 3 + 0.2;
        rect('#5e5c58', x0, y0 + 2.6, 4, 0.2);
        const balcony = r() < 0.55;
        const wx = x0 + 0.5, ww = 3.0, wy = y0 + 0.95, wh = 1.45;
        rect('#17191c', wx, wy, ww, wh);
        if (r() < 0.38) lit.push([wx, wy, ww, wh, ['#ffd9a0', '#dff2e4', '#9cc4ff', '#ffe9c4'][Math.floor(r() * 4)], r() < 0.5]);
        for (let k = 0; k <= 4; k++) rect('#3a3c3e', wx + k * ww / 4 - 0.02, wy, 0.04, wh);
        if (balcony) {
          rect('#4a4844', x0 + 0.2, y0, 3.6, 0.9);
          for (let k = 0; k < 30; k++) rect('#2a2a2a', x0 + 0.25 + k * 0.12, y0 + 0.9, 0.02, 1.55);
          for (let k = 0; k < 4; k++) rect('#2a2a2a', x0 + 0.2, y0 + 0.9 + k * 0.5, 3.6, 0.025);
        }
        if (r() < 0.6) { const ax = x0 + 0.3 + r() * 2.6; rect('#b9b9b2', ax, y0 + 0.1, 0.8, 0.55); rect('#4c4d4d', ax + 0.08, y0 + 0.16, 0.42, 0.42); rect('#77786f', ax, y0 + 0.02, 0.8, 0.06); }
        for (let k = 0; k < 4; k++) { const xx = x0 + r() * 4; rect('rgba(40,30,24,0.22)', xx, y0 - 0.6 + r(), 0.05 + r() * 0.1, 0.5 + r() * 1.6); }
      }
      rect('#3c3c3a', x0 + 3.86, 0, 0.09, 12);
    }
    const gr = g.createLinearGradient(0, H, 0, 0);
    gr.addColorStop(0, '#5b544c'); gr.addColorStop(0.25, '#2d2b2c'); gr.addColorStop(1, '#131318');
    g.globalCompositeOperation = 'multiply'; g.fillStyle = gr; g.fillRect(0, 0, W, H); g.globalCompositeOperation = 'source-over';
    for (const [x, y, w, h, c, curtain] of lit) {
      rect(c, x + 0.04, y + 0.04, w - 0.08, h - 0.08);
      if (curtain) { g.fillStyle = 'rgba(120,70,40,0.35)'; for (let k = 0; k < 14; k++) g.fillRect((x + 0.1 + k * w / 14) * ppm, py(y + h), w / 28 * ppm, h * ppm); }
      rect('rgba(0,0,0,0.5)', x + 0.04, y + 0.04, w - 0.08, 0.3);
      for (let k = 0; k <= 4; k++) rect('#151618', x + k * w / 4 - 0.02, y, 0.04, h);
      glow(g, (x + w / 2) * ppm, py(y + h / 2), 2.2 * ppm, c, 0.12);
    }
    soften(g, 1.6);
  });
}

function stallCardTexture() {
  return canvasTex(256, 256, (g, W, H) => {
    g.clearRect(0, 0, W, H);
    person(g, W * 0.5, H * 1.02, H * 0.9, '#b9a48a', '#c9966c');
    g.fillStyle = '#8f3426'; g.fillRect(W * 0.42, H * 0.5, W * 0.16, H * 0.36);
    g.fillStyle = '#e8e2d2'; g.beginPath(); g.ellipse(W * 0.5, H * 0.118, W * 0.062, H * 0.03, 0, Math.PI, TAU); g.fill();
    const gr = g.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, 'rgba(255,214,160,0.22)'); gr.addColorStop(0.45, 'rgba(60,34,16,0.1)'); gr.addColorStop(1, 'rgba(20,10,6,0.8)');
    g.globalCompositeOperation = 'source-atop'; g.fillStyle = gr; g.fillRect(0, 0, W, H); g.globalCompositeOperation = 'source-over';
    soften(g, 2.5);
  });
}

function buildBackground(M, group, U, lab) {
  const far = new Batch(), bg = new THREE.Group();
  const solid = new THREE.MeshBasicMaterial({ vertexColors: true });
  const C = (h, k = 1) => new THREE.Color(h).multiplyScalar(k);
  const signs = signAtlas();
  const signMat = new THREE.MeshBasicMaterial({ map: signs.tex });
  signMat.color.setScalar(1.75);
  const neonMat = new THREE.MeshBasicMaterial({ map: neonTexture() });
  neonMat.color.setScalar(2.2);

  const rowA = [
    { kind: 'shutter', color: '#7f868c', sign: ['五金行', '#d9d2ba', '#27407a'] },
    { kind: 'glass', lit: true, sign: ['健康藥局', '#f4f6ee', '#12703c'], glow: '#e9f4ea', cross: true },
    { kind: 'door', color: '#9a9488' },
    { kind: 'open', lit: true, sign: ['老張牛肉麵', '#c81e1e', '#ffe14a'], glow: '#ffc88a' },
    { kind: 'shutter', color: '#a69a84', sign: ['機車行', '#e4e0d2', '#c2161c'] },
    { kind: 'glass', lit: true, sign: ['公益彩券', '#ffd21f', '#d8232a'], glow: '#ffe9a8', inner: '#fff6d8' },
  ];
  const rowB = [
    { kind: 'shutter', color: '#6f777d' }, { kind: 'door', color: '#8c8a80' },
    { kind: 'glass', lit: true, sign: ['自助洗衣', '#e8f1ff', '#1c6fd0'], glow: '#cfe2ff', inner: '#eaf3ff' },
    { kind: 'shutter', color: '#8d8474', sign: ['水電行', '#d6d0bd', '#1d5c34'] }, { kind: 'shutter', color: '#7a7d80' },
    { kind: 'open', lit: true, sign: ['阿嬤麵店', '#ffd21f', '#b3161c'], glow: '#ffb86a' },
  ];
  const matA = new THREE.MeshBasicMaterial({ map: shopRowTexture(rowA, 3, '#4a4b55') }); matA.color.setScalar(1.0);
  const matB = new THREE.MeshBasicMaterial({ map: shopRowTexture(rowB, 8, '#33343d') }); matB.color.setScalar(0.9);
  const upA = new THREE.MeshBasicMaterial({ map: upperTexture(5) });
  const upB = new THREE.MeshBasicMaterial({ map: upperTexture(11) }); upB.color.setScalar(0.75);
  const yG = KERB_H;
  for (const [mat, up, z, face, sgn] of [[matA, upA, FRONT_A, 0, 1], [matB, upB, FRONT_B, Math.PI, -1]]) {
    for (let k = -1; k <= 1; k++) {
      const m = xf(k * 24, 0, z, 0, face, 0);
      const lo = new THREE.PlaneGeometry(24, 3.75); const hi = new THREE.PlaneGeometry(24, 12);
      far.add(mat, lo, m.clone().multiply(xf(0, yG + 1.875, 0)));
      far.add(up, hi, m.clone().multiply(xf(0, yG + 3.75 + 6, 0)));
    }
    // Canopy lip over the shop headers gives the row some relief when seen along the street.
    far.add(solid, rbox(72, 0.12, 0.7, 0.02, 1), xf(0, yG + 3.78, z + sgn * 0.35), { color: (x, y, zz, nx, ny) => C(ny < -0.5 ? 0x3a352e : 0x0c0c0d) });
  }

  // Projecting signboards.
  const addV = (x, y, z, sgn, cell, w = 0.75, h = 2.25, mat = signMat) => {
    const zc = z + sgn * (0.2 + w / 2);
    far.add(solid, rbox(0.16, h + 0.08, w + 0.08, 0.02, 1), xf(x, y, zc), { color: C(0x0b0b0c) });
    for (const yy of [-h * 0.36, h * 0.36]) far.add(solid, new THREE.BoxGeometry(0.05, 0.05, 0.26), xf(x, y + yy, z + sgn * 0.1), { color: C(0x070708) });
    for (const s of [-1, 1]) {
      const q = new THREE.PlaneGeometry(w, h);
      if (cell) cellUV(q, cell, 2048);
      far.add(mat, q, xf(x + s * 0.082, y, zc, 0, s * Math.PI / 2, 0));
    }
  };
  const vA = [[-10.2, 5.6, 0], [-7.9, 4.9, 3], [-4.3, 5.9, 2], [-1.9, 5.0, 6], [1.6, 6.2, 9], [3.9, 5.2, 5], [6.1, 6.0, 4], [9.8, 5.2, 14], [12.2, 6.3, 12], [-14, 6.2, 11], [16.5, 5.4, 1], [-18, 5.2, 13], [21, 6.0, 7]];
  for (const [x, y, i] of vA) addV(x, y, FRONT_A, 1, signs.cells.v[i]);
  addV(-0.2, 6.6, FRONT_A, 1, null, 0.7, 2.1, neonMat);
  const vB = [[-9.5, 5.5, 8], [-3.6, 5.2, 10], [2.4, 6.0, 15], [7.2, 5.1, 7], [13, 5.8, 3], [-15, 5.6, 5]];
  for (const [x, y, i] of vB) addV(x, y, FRONT_B, -1, signs.cells.v[i]);
  const addH = (x, y, z, ry, cell, w = 2.6) => {
    const h = w * 120 / 1016;
    far.add(solid, rbox(w + 0.08, h + 0.08, 0.12, 0.02, 1), xf(x, y, z, 0, ry, 0), { color: C(0x0a0a0b) });
    far.add(signMat, cellUV(new THREE.PlaneGeometry(w, h), cell, 2048), xf(x, y, z, 0, ry, 0).multiply(xf(0, 0, 0.065)));
  };
  addH(-2.0, 4.35, FRONT_B - 0.75, Math.PI, signs.cells.h[4], 3.2);
  addH(5.6, 4.3, FRONT_B - 0.75, Math.PI, signs.cells.h[6], 3.0);
  addH(-10, 4.3, FRONT_A + 0.75, 0, signs.cells.h[7], 3.0);

  // Wall-hung air-conditioner condensers on steel brackets.
  for (const [x, y, z, sgn] of [[-6.6, 4.5, FRONT_A, 1], [2.9, 4.55, FRONT_A, 1], [7.4, 7.3, FRONT_A, 1], [-1.2, 7.6, FRONT_A, 1], [0.6, 4.6, FRONT_B, -1], [-7.5, 4.6, FRONT_B, -1], [9.5, 4.7, FRONT_B, -1]]) {
    far.add(solid, rbox(0.82, 0.56, 0.3, 0.03, 2), xf(x, y, z + sgn * 0.2), { color: (px, py2, pz, nx, ny, nz) => C(Math.abs(nz) > 0.5 ? 0x2e2e2b : ny < -0.5 ? 0x4a4338 : 0x1c1c1b) });
    far.add(solid, new THREE.CircleGeometry(0.21, 20), xf(x - 0.12, y, z + sgn * 0.352, 0, sgn > 0 ? 0 : Math.PI, 0), { color: C(0x070707) });
    far.add(solid, new THREE.BoxGeometry(0.9, 0.04, 0.36), xf(x, y - 0.3, z + sgn * 0.18), { color: C(0x0a0a0a) });
  }

  // Utility pole with transformer, street-lamp arm and the usual hazard band.
  const px = -3.35, pz = KERB_A - 0.5;
  const near = new Batch();
  const conc = pbr('asphalt', { repeat: 1.2, color: 0x8f8d86, roughness: 0.95 }); conc.map = null;
  near.add(conc, cyl(0.105, 0.15, 9.2, 20), xf(px, yG + 4.6, pz));
  near.add(new THREE.MeshStandardMaterial({ map: lab.tex, roughness: 0.7 }), cellUV(cyl(0.147, 0.151, 0.5, 20, true), lab.cells.pole, 1024), xf(px, yG + 1.25, pz));
  far.add(solid, new THREE.BoxGeometry(2.0, 0.09, 0.09), xf(px, 8.6, pz), { color: C(0x0b0b0b) });
  far.add(solid, new THREE.BoxGeometry(1.5, 0.09, 0.09), xf(px, 7.9, pz), { color: C(0x0b0b0b) });
  far.add(solid, cyl(0.26, 0.26, 0.8, 16), xf(px + 0.42, 7.1, pz), { color: (x, y, z, nx) => C(0x16171a).lerp(C(0x3c342a), Math.max(0, -nx) * 0.6) });
  far.add(solid, tube([[px, 6.4, pz], [px + 0.2, 6.8, pz + 0.6], [px + 0.25, 6.85, pz + 1.7]], 0.035, 14, 6), null, { color: C(0x101010) });
  far.add(solid, rbox(0.22, 0.1, 0.55, 0.04, 2), xf(px + 0.25, 6.8, pz + 1.9), { color: C(0x151515) });
  const lampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffb060).multiplyScalar(7) });
  far.add(lampMat, new THREE.PlaneGeometry(0.16, 0.42), xf(px + 0.25, 6.745, pz + 1.92, Math.PI / 2));
  const cableMat = solid;
  const sag = (a, b, drop, r = 0.012) => {
    const A = V3(...a), B = V3(...b), mid = A.clone().lerp(B, 0.5); mid.y -= drop;
    const q1 = A.clone().lerp(mid, 0.5), q2 = mid.clone().lerp(B, 0.5); q1.y -= drop * 0.24; q2.y -= drop * 0.24;
    far.add(cableMat, tube([A, q1, mid, q2, B], r, 24, 4), null, { color: C(0x050505) });
  };
  for (const dz of [-0.9, -0.3, 0.3, 0.9]) { sag([px + dz, 8.65, pz], [px + dz + 34, 8.4, pz + 0.2], 1.3); sag([px + dz, 8.65, pz], [px + dz - 34, 8.5, pz - 0.2], 1.2); }
  for (const [y, d2, tx] of [[7.9, 0.5, 3.5], [7.6, 0.7, -1], [6.0, 0.9, 6], [5.7, 0.6, -6]]) sag([px, y, pz], [px + tx, y - 0.6, FRONT_B - 0.05], d2, 0.014);
  sag([px, 6.2, pz], [px + 30, 6.0, pz - 0.3], 1.4, 0.03); sag([px, 6.2, pz], [px - 30, 6.1, pz - 0.3], 1.3, 0.03);
  sag([px, 5.6, pz], [px + 2.2, 4.4, FRONT_A + 0.05], 0.25, 0.01); sag([px, 5.8, pz], [px - 3.0, 4.6, FRONT_A + 0.05], 0.3, 0.01);

  // Festoon of bare bulbs across the street, and the neighbouring stalls.
  const bulbPos = [];
  {
    const A = V3(px, 4.7, pz), B = V3(-5.4, 4.5, FRONT_B - 0.1), n = 13;
    const curve = new THREE.QuadraticBezierCurve3(A, A.clone().lerp(B, 0.5).setY(3.25), B);
    far.add(cableMat, new THREE.TubeGeometry(curve, 30, 0.008, 4), null, { color: C(0x050505) });
    for (let i = 1; i < n; i++) { const p = curve.getPoint(i / n); bulbPos.push([p.x, p.y - 0.07, p.z, 0.035]); }
  }
  const card = stallCardTexture();
  const cardMat = new THREE.MeshBasicMaterial({ map: card, transparent: true, depthWrite: false, side: THREE.DoubleSide }); cardMat.color.setScalar(0.75);
  const stall = (sx, sz, awn, hsign, w = 1.9, seed = 1) => {
    const q = rng(seed);
    const steel = (x, y, z, nx, ny) => (ny > 0.5 ? C(0xd9b88a, 0.7) : C(0x77736a, 0.05 + 0.3 * THREE.MathUtils.smoothstep(y, 0.2, 0.92)));
    far.add(solid, rbox(w, 0.82, 0.86, 0.02, 1), xf(sx, 0.49, sz), { color: steel });
    for (const ax of [-1, 1]) for (const az of [-1, 1]) {
      far.add(solid, new THREE.BoxGeometry(0.035, 1.25, 0.035), xf(sx + ax * (w / 2 - 0.02), 1.52, sz + az * 0.41), { color: (x, y) => C(0xb8a080, 0.2 + 0.6 * THREE.MathUtils.smoothstep(y, 0.9, 2.1)) });
      far.add(solid, cyl(0.05, 0.05, 0.03, 10), xf(sx + ax * (w / 2 - 0.08), 0.05, sz + az * 0.36, 0, 0, Math.PI / 2), { color: C(0x050505) });
    }
    // Goods under the lamps: trays, a pot, stacked bags.
    for (let k = 0; k < 6; k++) {
      const gx2 = sx - w / 2 + 0.2 + k * (w - 0.4) / 5, hh = 0.06 + q() * 0.2, col = [0xe8b45a, 0xd9722a, 0xf2e6c8, 0x9a9da0, 0xc9482a, 0xe8d27a][Math.floor(q() * 6)];
      const lit = (x, y, z, nx, ny) => C(col, ny > 0.5 ? 0.95 : 0.4);
      if (q() < 0.4) far.add(solid, cyl(0.1 + q() * 0.05, 0.09, hh + 0.08, 14), xf(gx2, 0.9 + (hh + 0.08) / 2, sz - 0.12 + q() * 0.2), { color: lit });
      else far.add(solid, rbox(0.2 + q() * 0.1, hh, 0.26 + q() * 0.2, 0.012, 1), xf(gx2, 0.9 + hh / 2, sz - 0.12 + q() * 0.2, 0, (q() - 0.5) * 0.3, 0), { color: lit });
    }
    far.add(solid, rbox(w * 0.9, 0.38, 0.012, 0.004, 1), xf(sx, 1.1, sz - 0.42), { color: C(0x6a7478, 0.35) });
    for (const yy of [0.34, 0.62]) far.add(solid, new THREE.BoxGeometry(w + 0.004, 0.012, 0.864), xf(sx, yy, sz), { color: C(0x0c0c0c) });
    // Flat striped tarp on a light frame; only its underside catches the bulbs.
    const stripe = (x, y, z) => C(Math.floor((x - sx + 40) / 0.26) % 2 ? awn : 0xe8ecf0);
    far.add(solid, new THREE.BoxGeometry(w + 0.9, 0.02, 2.0), xf(sx, 2.24, sz - 0.1, -0.09, 0, 0), { color: (x, y, z, nx, ny) => stripe(x, y, z).multiplyScalar(ny < -0.5 ? 0.62 : 0.07) });
    for (const [az, ww, ry2, ax] of [[-1.1, w + 0.9, 0, 0], [0.9, w + 0.9, 0, 0], [-0.1, 2.0, Math.PI / 2, -1], [-0.1, 2.0, Math.PI / 2, 1]]) {
      far.add(solid, new THREE.BoxGeometry(ww, 0.24, 0.01), xf(sx + ax * (w + 0.9) / 2, 2.13 - az * (ry2 ? 0 : 0.09) + (ry2 ? 0.01 : 0), sz + az, 0, ry2, 0), { color: (x, y, z) => (ry2 ? C(awn) : stripe(x, y, z)).multiplyScalar(0.32) });
    }
    for (const s of [-1, 1]) {
      far.add(cardMat, new THREE.PlaneGeometry(1.75, 1.75), xf(sx + s * 0.05, 0.87, sz + 0.62, 0, s * Math.PI / 2, 0));
      addH(sx + s * ((w + 0.9) / 2 + 0.02), 2.14, sz - 0.1, s * Math.PI / 2, signs.cells.h[hsign], 1.7);
    }
    addH(sx, 2.25, sz - 1.12, Math.PI, signs.cells.h[hsign], 1.8);
    for (const bxo of [-0.6, 0, 0.6]) {
      bulbPos.push([sx + bxo * w / 1.9, 1.93, sz - 0.2 + Math.abs(bxo) * 0.25, 0.04]);
      far.add(solid, new THREE.BoxGeometry(0.006, 0.26, 0.006), xf(sx + bxo * w / 1.9, 2.1, sz - 0.2 + Math.abs(bxo) * 0.25), { color: C(0x050505) });
    }
  };
  stall(-10.4, -0.35, 0xc8202a, 3, 1.9, 4);
  stall(10.9, 0.45, 0x1e3f9e, 2, 2.2, 9);
  stall(-16.5, 0.3, 0xd9a21c, 1, 1.9, 15);
  stall(17.5, -0.3, 0x1d7a45, 0, 2.0, 23);

  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffc87a).multiplyScalar(9) }), bulbPos.length);
  const m4 = new THREE.Matrix4();
  bulbPos.forEach(([x, y, z, s], i) => bulbs.setMatrixAt(i, m4.makeScale(s, s * 1.25, s).setPosition(x, y, z)));
  bulbs.layers.enable(REFL_LAYER);
  bg.add(bulbs);

  // Soft discs: bulb halos close by, out-of-focus lights down both ends of the street.
  const disc = canvasTex(64, 64, (g) => {
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.8)'); gr.addColorStop(0.8, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  });
  const halo = canvasTex(64, 64, (g) => {
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.2, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  });
  const points = (list, size, map, opacity) => {
    const pos = new Float32Array(list.length * 3), col = new Float32Array(list.length * 3);
    list.forEach(([x, y, z, c], i) => { pos.set([x, y, z], i * 3); col.set([c.r, c.g, c.b], i * 3); });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const p = new THREE.Points(g, new THREE.PointsMaterial({ size, map, vertexColors: true, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }));
    p.frustumCulled = false; p.layers.enable(REFL_LAYER);
    bg.add(p);
  };
  const r = rng(99), palette = [0xffc87a, 0xffb060, 0xffe2b8, 0xffc87a, 0xfff1d6, 0xff5a40, 0x8fd8ff, 0xffd21f, 0x7dffb0];
  const bok = [[], []];
  for (let i = 0; i < 110; i++) {
    const side = r() < 0.5 ? -1 : 1, x = side * (24 + r() * r() * 80), c = C(palette[Math.floor(r() * r() * palette.length)], 0.35 + r() * 0.9);
    bok[i % 3 === 0 ? 1 : 0].push([x, 0.9 + r() * r() * 6.5, -6 + r() * 12, c]);
  }
  points(bok[0], 0.42, disc, 0.7); points(bok[1], 0.8, disc, 0.45);
  points(bulbPos.map(([x, y, z]) => [x, y, z, C(0xffb868, 1.2)]), 0.55, halo, 0.9);
  points([[px + 0.25, 6.72, pz + 1.92, C(0xffa850, 1.6)]], 2.2, halo, 0.9);

  far.build(bg, { cast: false, receive: false, layer: REFL_LAYER });
  near.build(bg, { cast: true, receive: true });
  group.add(bg);

  U.uPool.value = [
    new THREE.Vector4(-10.4, -0.35, 2.2, 6), new THREE.Vector4(10.9, 0.45, 2.3, 6), new THREE.Vector4(-6, FRONT_A + 0.9, 2.3, 3.2),
    new THREE.Vector4(2, FRONT_A + 0.9, 2.4, 3.6), new THREE.Vector4(10, FRONT_A + 0.9, 2.3, 3.2), new THREE.Vector4(px + 0.25, pz + 1.9, 3.4, 2.4),
  ];
  U.uPoolC.value = [C(0xffc080), C(0xffc080), C(0xe4f2e6), C(0xffb878), C(0xffe2a0), C(0xffa050)];
  return { neonMat };
}

// ---------------------------------------------------------------- entry

export function buildSurround(ctx) {
  const { M, renderer, scene } = ctx;
  const group = new THREE.Group();
  group.name = 'surround';

  const rt = new THREE.WebGLRenderTarget(768, 432, { type: THREE.HalfFloatType, depthBuffer: true });
  const U = {
    uWet: { value: wetnessTexture() }, uDecal: { value: streetDecal() },
    uDecalRect: { value: new THREE.Vector4(-10, KERB_A, 20, KERB_B - KERB_A) },
    uRefl: { value: rt.texture }, uReflM: { value: new THREE.Matrix4() },
    uFade: { value: new THREE.Vector2(13, 32) }, uKerb: { value: new THREE.Vector2(KERB_A, KERB_B) },
    uPool: { value: [] }, uPoolC: { value: [] },
  };

  const near = new Batch();
  const labels = labelAtlas();
  group.add(buildGround(M, near, U));
  buildCylinder(M, near, group, labels);
  buildProps(M, near, group, labels);
  buildScooters(M, near, labels);
  buildPlatform(M, near);
  near.build(group);
  const { neonMat } = buildBackground(M, group, U, labels);

  // Planar mirror pass of the lit background only, so signs and bulbs streak in the wet street.
  const vcam = new THREE.PerspectiveCamera();
  vcam.layers.set(REFL_LAYER);
  const camPos = new THREE.Vector3(), look = new THREE.Vector3(), rot = new THREE.Matrix4();
  const bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  const black = new THREE.Color(0x000000);
  function mirror(camera) {
    camera.updateMatrixWorld();
    camPos.setFromMatrixPosition(camera.matrixWorld);
    rot.extractRotation(camera.matrixWorld);
    look.set(0, 0, -1).applyMatrix4(rot).add(camPos);
    vcam.position.set(camPos.x, -camPos.y, camPos.z);
    vcam.up.set(0, 1, 0).applyMatrix4(rot); vcam.up.y *= -1;
    vcam.lookAt(look.x, -look.y, look.z);
    vcam.projectionMatrix.copy(camera.projectionMatrix);
    vcam.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    vcam.updateMatrixWorld();
    U.uReflM.value.copy(bias).multiply(vcam.projectionMatrix).multiply(vcam.matrixWorldInverse);
    const prevRT = renderer.getRenderTarget(), prevAuto = renderer.shadowMap.autoUpdate, prevBg = scene.background;
    renderer.shadowMap.autoUpdate = false;
    scene.background = black;
    renderer.setRenderTarget(rt);
    renderer.clear();
    renderer.render(scene, vcam);
    renderer.setRenderTarget(prevRT);
    scene.background = prevBg;
    renderer.shadowMap.autoUpdate = prevAuto;
  }

  // A still view only needs the mirror refreshed often enough to follow the neon flicker;
  // a moving one needs it every frame or the reflection would slide against the street.
  const seenView = new THREE.Matrix4(), seenProj = new THREE.Matrix4();
  let mirroredAt = -Infinity;
  const same = (a, b) => a.elements.every((v, i) => Math.abs(v - b.elements[i]) < 1e-6);
  let flick = 1, next = 2;
  function update(dt, t, camera) {
    if (t > next) { flick = 0.25; next = t + 0.6 + Math.random() * 5; }
    flick = Math.min(1, flick + dt * (3 + Math.random() * 8));
    neonMat.color.setScalar(2.2 * (flick < 1 ? flick * (0.6 + 0.4 * Math.random()) : 0.96 + 0.04 * Math.sin(t * 120)));
    if (!camera) return;
    camera.updateMatrixWorld();
    const still = same(camera.matrixWorld, seenView) && same(camera.projectionMatrix, seenProj);
    if (still && t - mirroredAt < 0.05) return;
    mirror(camera);
    seenView.copy(camera.matrixWorld); seenProj.copy(camera.projectionMatrix);
    mirroredAt = t;
  }
  return { group, update };
}
