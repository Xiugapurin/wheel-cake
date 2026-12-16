import * as THREE from 'three';
import { GRILL, FLAVORS } from './config.js';
import { makeFbm, heightField, heightToNormalTexture, heightToGrayTexture, mulberry32 } from './core/noise.js';

const R = GRILL.holeR - 0.0006;      // shell radius (a hair smaller than the mould)
const H = GRILL.holeDepth + 0.002;   // full shell height; batter domes slightly above the rim
const RF = GRILL.holeFloorR - 0.0006; // the mould tapers toward its floor
const FILLET = 0.0048;
const wallR = (y) => RF + (R - RF) * Math.min(1, Math.max(0, (y - FILLET) / (H - FILLET)));

const lin = (hex) => new THREE.Color(hex).convertSRGBToLinear();
// Maillard ramp: raw batter → set → golden → brown → dark → charred.
const RAMP = ['#e6d39c', '#e2c47c', '#cda43c', '#a56a1c', '#623812', '#1e140e'].map(lin);
const RAMP_POS = [0.0, 0.3, 0.75, 1.05, 1.4, 1.75];

// Crust colour at bake level `b`, the same ramp the crust shader evaluates.
export function bakeColor(b, out = new THREE.Color()) {
  out.copy(RAMP[0]);
  for (let i = 0; i < 5; i++) out.lerp(RAMP[i + 1], THREE.MathUtils.smoothstep(b, RAMP_POS[i], RAMP_POS[i + 1]));
  return out;
}

let shared = null;

function buildTextures() {
  const S = 512;
  const rnd = mulberry32(7);
  const big = makeFbm(11, 3, 5, 0.55);
  const fine = makeFbm(23, 24, 4, 0.6);

  // Browning pattern: where the crust colours first. Broad mottling plus the pale
  // lace left where steam pockets held the batter off the oiled brass.
  const mid = makeFbm(31, 9, 4, 0.55);
  const lace = makeFbm(37, 18, 3, 0.6);
  const pat = heightField(S, (u, v) => {
    let p = 0.55 + (big(u, v) - 0.5) * 0.55 + (mid(u, v) - 0.5) * 0.3 + (fine(u, v) - 0.5) * 0.12;
    const l = Math.abs(lace(u, v) - 0.5) * 2;          // thin pale veins along the noise ridges
    p -= (1 - THREE.MathUtils.smoothstep(l, 0.0, 0.2)) * 0.11;
    return THREE.MathUtils.clamp(p, 0, 1);
  });
  for (let i = 0; i < 160; i++) {
    const cx = rnd() * S, cy = rnd() * S, rr = 1.5 + rnd() * 4;
    for (let y = -6; y <= 6; y++) for (let x = -6; x <= 6; x++) {
      const d = Math.hypot(x, y) / rr; if (d > 1) continue;
      const ix = (((cx + x) | 0) + S) % S, iy = (((cy + y) | 0) + S) % S;
      pat[iy * S + ix] = Math.max(0, pat[iy * S + ix] - (1 - d) * 0.22);
    }
  }

  // Crust micro-relief: fine wrinkles, shallow blisters and a few open pores.
  const crustH = heightField(S, (u, v) => fine(u, v) * 0.35 + mid(u, v) * 0.45 + big(u, v) * 0.2);
  for (let i = 0; i < 220; i++) {
    const cx = rnd() * S, cy = rnd() * S, rr = 0.8 + rnd() * 1.6, depth = 0.08 + rnd() * 0.16;
    for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) {
      const d = Math.hypot(x, y) / rr; if (d > 1) continue;
      const ix = (((cx + x) | 0) + S) % S, iy = (((cy + y) | 0) + S) % S;
      crustH[iy * S + ix] -= (1 - d * d) * depth;
    }
  }

  // Wet batter surface: bubbles that rise and pop as it sets. Stored as height
  // (craters) plus a mask of crater positions with a per-bubble "appear time".
  const bubH = new Float32Array(S * S).fill(0.5);
  const bubT = new Float32Array(S * S).fill(1);
  for (let i = 0; i < 340; i++) {
    const cx = rnd() * S, cy = rnd() * S, rr = 2 + rnd() * rnd() * rnd() * 22, t = 0.06 + rnd() * 0.72;
    const R2 = Math.ceil(rr) + 2;
    for (let y = -R2; y <= R2; y++) for (let x = -R2; x <= R2; x++) {
      const d = Math.hypot(x, y) / rr; if (d > 1.25) continue;
      const ix = (((cx + x) | 0) + S) % S, iy = (((cy + y) | 0) + S) % S, k = iy * S + ix;
      const lip = Math.exp(-((d - 1) ** 2) * 30) * 0.22;
      const pit = d < 1 ? -(1 - d * d) * 0.5 : 0;
      bubH[k] = 0.5 + pit + lip;
      bubT[k] = Math.min(bubT[k], t);
    }
  }
  const bubData = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S; i++) {
    bubData[i * 4] = THREE.MathUtils.clamp(bubH[i], 0, 1) * 255;
    bubData[i * 4 + 1] = bubT[i] * 255;
    bubData[i * 4 + 2] = 0; bubData[i * 4 + 3] = 255;
  }
  const bubTex = new THREE.DataTexture(bubData, S, S, THREE.RGBAFormat);
  bubTex.wrapS = bubTex.wrapT = THREE.RepeatWrapping;
  bubTex.magFilter = THREE.LinearFilter; bubTex.minFilter = THREE.LinearMipmapLinearFilter;
  bubTex.generateMipmaps = true; bubTex.needsUpdate = true;

  const chunkyH = heightField(256, (() => { const f = makeFbm(41, 7, 4, 0.5); return (u, v) => Math.pow(f(u, v), 1.6); })());
  const fineH = heightField(256, (() => { const f = makeFbm(43, 20, 4, 0.6); return (u, v) => f(u, v); })());
  const crumbH = heightField(256, (() => {
    const f = makeFbm(47, 10, 4, 0.6); const g = makeFbm(53, 30, 3, 0.6);
    return (u, v) => f(u, v) * 0.6 + g(u, v) * 0.4;
  })());

  return {
    pattern: heightToGrayTexture(pat, S),
    crustNormal: heightToNormalTexture(crustH, S, 3.0),
    bubble: bubTex,
    bubbleNormal: heightToNormalTexture(bubH, S, 3.2),
    chunkyNormal: heightToNormalTexture(chunkyH, 256, 6),
    fineNormal: heightToNormalTexture(fineH, 256, 2.5),
    crumbNormal: heightToNormalTexture(crumbH, 256, 4),
  };
}

const RAMP_GLSL = /* glsl */`
uniform vec3 uRamp[6];
uniform float uRampPos[6];
vec3 bakeRamp(float b) {
  vec3 c = uRamp[0];
  for (int i = 0; i < 5; i++) {
    c = mix(c, uRamp[i + 1], smoothstep(uRampPos[i], uRampPos[i + 1], b));
  }
  return c;
}
`;

function crustMaterial(tex) {
  const m = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, roughness: 0.7, metalness: 0,
    normalMap: tex.crustNormal, normalScale: new THREE.Vector2(0.8, 0.8),
    sheen: 0.1, sheenRoughness: 0.6, sheenColor: new THREE.Color(0xffe2b0),
    clearcoat: 0.0,
  });
  m.userData.uniforms = {
    uDone: { value: 0 }, uPattern: { value: tex.pattern },
    uRamp: { value: RAMP }, uRampPos: { value: RAMP_POS }, uSeed: { value: 0 },
  };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, m.userData.uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aBrown;\nvarying float vBrown;\nvarying vec2 vCakeUv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBrown = aBrown;\nvCakeUv = uv;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vBrown;\nvarying vec2 vCakeUv;\nuniform float uDone;\nuniform float uSeed;\nuniform sampler2D uPattern;\n${RAMP_GLSL}\nfloat gBake;`)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        {
          float ca = cos(uSeed * 6.2831), sa = sin(uSeed * 6.2831);
          vec2 puv = (vCakeUv - 0.5) * mat2(ca, -sa, sa, ca) + 0.5 + uSeed * 0.37;
          float pat = texture2D(uPattern, puv).r;
          float on = smoothstep(0.08, 0.7, uDone);
          // The face edge sits at this UV radius; the mould's corner browns hardest.
          float rr = length(vCakeUv - 0.5) / 0.305;
          float ring = smoothstep(0.62, 0.9, rr) * (1.0 - smoothstep(0.97, 1.2, rr));
          float calm = 1.0 - 0.6 * smoothstep(1.0, 1.7, uDone);
          gBake = uDone * vBrown * (0.7 + 0.6 * pat * calm + 0.3 * (1.0 - calm)) + ((pat - 0.5) * 0.42 * calm + ring * 0.22) * on * vBrown;
          diffuseColor.rgb = bakeRamp(gBake);
        }`)
      .replace('#include <roughnessmap_fragment>', /* glsl */`#include <roughnessmap_fragment>
        roughnessFactor = mix(0.28, 0.66, smoothstep(0.05, 0.55, gBake));
        roughnessFactor = mix(roughnessFactor, 0.9, smoothstep(1.4, 1.8, gBake));`);
  };
  m.customProgramCacheKey = () => 'crust';
  return m;
}

function batterMaterial(tex) {
  const m = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, roughness: 0.2, metalness: 0,
    normalMap: tex.bubbleNormal, normalScale: new THREE.Vector2(0, 0),
    clearcoat: 0.35, clearcoatRoughness: 0.25,
  });
  m.userData.uniforms = {
    uDone: { value: 0 }, uBubble: { value: tex.bubble },
    uRamp: { value: RAMP }, uRampPos: { value: RAMP_POS }, uSeed: { value: 0 },
  };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, m.userData.uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vCakeUv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCakeUv = uv;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vCakeUv;\nuniform float uDone;\nuniform float uSeed;\nuniform sampler2D uBubble;\n${RAMP_GLSL}\nfloat gSet; float gBub;`)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        {
          vec2 c = vCakeUv - 0.5;
          float r = length(c) * 2.0;
          vec2 bub = texture2D(uBubble, vCakeUv + uSeed * 0.61).rg;
          gSet = smoothstep(0.0, 0.9, uDone);
          // Bubbles show up one by one as the batter heats through.
          gBub = smoothstep(bub.g, bub.g + 0.12, uDone * 0.9);
          // The surface only sets; the rim against the copper colours like the crust.
          float edge = smoothstep(0.86, 1.0, r);
          float b = mix(0.32 * gSet, uDone * 0.95, edge * edge);
          vec3 col = bakeRamp(b);
          col *= mix(1.0, 0.72 + 0.56 * bub.r, gBub);
          diffuseColor.rgb = col;
        }`)
      .replace('#include <roughnessmap_fragment>', /* glsl */`#include <roughnessmap_fragment>
        roughnessFactor = mix(0.16, 0.62, gSet);`)
      .replace('#include <normal_fragment_maps>', /* glsl */`
        {
          vec3 mapN = texture2D(normalMap, vNormalMapUv + uSeed * 0.61).xyz * 2.0 - 1.0;
          mapN.xy *= 2.4 * gBub;
          normal = normalize(tbn * mapN);
        }`)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat *= (1.0 - gSet);');
  };
  m.customProgramCacheKey = () => 'batter';
  return m;
}

// Lathe profile of a full-height shell: y = 0 is the mould floor. Bottom face → fillet → wall → rim.
// `brown` is how strongly each point colours against the mould.
export function shellProfile() {
  const pts = [], brown = [];
  const push = (r, y, b) => { pts.push(new THREE.Vector2(r, y)); brown.push(b); };
  push(0, 0, 1);
  push(RF * 0.5, 0, 1);
  push(RF - FILLET, 0, 1);
  for (let i = 1; i <= 6; i++) {
    const a = (i / 6) * Math.PI / 2;
    push(RF - FILLET + Math.sin(a) * FILLET, FILLET - Math.cos(a) * FILLET, 1 - 0.2 * (i / 6));
  }
  push(wallR(H * 0.55), H * 0.55, 0.62);
  push(wallR(H * 0.86), H * 0.86, 0.42);
  push(R - 0.0006, H, 0.3);
  return { pts, brown };
}

function shellGeometry() {
  const { pts, brown } = shellProfile();
  const g = new THREE.LatheGeometry(pts, 72);
  const n = pts.length, cols = 73;
  const aBrown = new Float32Array(g.attributes.position.count);
  const uv = g.attributes.uv, pos = g.attributes.position;
  for (let i = 0; i < cols; i++) for (let j = 0; j < n; j++) {
    const k = i * n + j;
    aBrown[k] = brown[j];
    // Planar UVs on the face; the wall continues outward so the pattern wraps over the fillet.
    const x = pos.getX(k), z = pos.getZ(k), y = pos.getY(k);
    const rr = Math.hypot(x, z) || 1e-6;
    const ext = (rr + Math.max(0, y - FILLET) * 0.9) / rr;
    uv.setXY(k, 0.5 + (x * ext) / (2 * R * 1.5), 0.5 + (z * ext) / (2 * R * 1.5));
  }
  g.setAttribute('aBrown', new THREE.BufferAttribute(aBrown, 1));
  g.computeVertexNormals();
  return g;
}

function dollopGeometry(seed, chunk) {
  const g = new THREE.SphereGeometry(1, 40, 24);
  const f = makeFbm(seed, 3, 3, 0.5);
  const pos = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const u = Math.atan2(v.z, v.x) / (Math.PI * 2) + 0.5, w = v.y * 0.5 + 0.5;
    const n = f(u, w) - 0.5;
    const s = 1 + n * (0.18 + 0.3 * chunk);
    // Flatten the underside so it sits in the batter.
    const y = v.y < 0 ? v.y * 0.35 : v.y;
    pos.setXYZ(i, v.x * s, y * s, v.z * s);
  }
  g.computeVertexNormals();
  return g;
}

export function initCakeAssets() {
  if (shared) return shared;
  const tex = buildTextures();
  const fillMats = {}, dollops = {};
  FLAVORS.forEach((f, i) => {
    const nm = f.bump === 'chunky' ? tex.chunkyNormal : f.bump === 'fine' ? tex.fineNormal : null;
    fillMats[f.id] = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(f.color), roughness: f.rough, metalness: 0,
      normalMap: nm, normalScale: new THREE.Vector2(1.2, 1.2),
      sheen: 0.12, sheenColor: new THREE.Color(f.sheen), sheenRoughness: 0.5,
      clearcoat: f.bump === 'smooth' ? 0.5 : 0.15, clearcoatRoughness: 0.3,
    });
    if (nm) { fillMats[f.id].normalMap = nm.clone(); fillMats[f.id].normalMap.repeat.set(2, 2); fillMats[f.id].normalMap.needsUpdate = true; }
    dollops[f.id] = dollopGeometry(100 + i * 7, f.chunk);
  });
  shared = {
    tex, R, H,
    shellGeo: shellGeometry(),
    fillMats, dollops,
  };
  return shared;
}

let seedCounter = 1;
const DOLLOP_UNIT = new THREE.Vector3(0.0235, 0.0125, 0.0235);
export const DOLLOP_ML = 29;      // volume of a dollop at unit scale

// Size of a free-standing dollop holding `ml` of filling.
export function dollopScale(ml, out = new THREE.Vector3()) {
  return out.copy(DOLLOP_UNIT).multiplyScalar(Math.cbrt(Math.max(ml, 0.5) / DOLLOP_ML));
}
export function makeDollop(flavorId, ml) {
  const A = initCakeAssets();
  const m = new THREE.Mesh(A.dollops[flavorId], A.fillMats[flavorId]);
  m.castShadow = m.receiveShadow = true;
  m.rotation.y = Math.random() * Math.PI * 2;
  m.userData.ml = ml; m.userData.flavor = flavorId;
  dollopScale(ml, m.scale);
  return m;
}

function ringIndexAtRim(sample) { return Math.round(sample.rings * (R / sample.reach)); }

// Mean batter depth over the flat floor of the cup (m).
function floorLevel(sample) {
  const flat = Math.max(1, Math.floor(sample.rings * ((RF - 0.004) / sample.reach)));
  let sum = 0, n = 0;
  for (let r = 0; r <= flat; r++) for (const c of sample.rows[r]) { sum += c.level * (r + 0.5); n += r + 0.5; }
  return sum / n;
}

// Batter surface inside the cup, as poured.
function topFromSample(sample, level) {
  const { sectors, rows } = sample, rim = ringIndexAtRim(sample);
  // Where the tapered wall is dry the sample reads the wall itself; the surface stops at the batter.
  const y = (c) => Math.max(0.0008, c.h > 0.0002 ? c.level : Math.min(c.level, level));
  const pos = [0, rows[0].reduce((a, b) => a + y(b), 0) / sectors, 0], uv = [0.5, 0.5], idx = [];
  for (let r = 1; r <= rim; r++) for (let s = 0; s < sectors; s++) {
    const a = (s / sectors) * Math.PI * 2, rr = (r / rim) * (R - 0.0006);
    pos.push(Math.cos(a) * rr, y(rows[r][s]), Math.sin(a) * rr);
    uv.push(0.5 + Math.cos(a) * rr / (2 * R), 0.5 + Math.sin(a) * rr / (2 * R));
  }
  const v = (r, s) => 1 + (r - 1) * sectors + (s % sectors);
  for (let s = 0; s < sectors; s++) idx.push(0, v(1, s + 1), v(1, s));
  for (let r = 1; r < rim; r++) for (let s = 0; s < sectors; s++) idx.push(v(r, s), v(r, s + 1), v(r + 1, s), v(r, s + 1), v(r + 1, s + 1), v(r + 1, s));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// Batter that ran over the rim and set on the plate: a thin, ragged flange.
function skirtFromSample(sample) {
  const { sectors, rings, rows, reach } = sample, rim = ringIndexAtRim(sample);
  const pos = [], uv = [], brown = [], idx = [], MIN = 0.00028;
  let area = 0;
  for (let r = rim; r <= rings; r++) for (let s = 0; s < sectors; s++) {
    const a = (s / sectors) * Math.PI * 2, rr = Math.max(R - 0.0012, (r / rings) * reach), h = rows[r][s].h;
    pos.push(Math.cos(a) * rr, GRILL.holeDepth + Math.max(h, 0) * 0.9, Math.sin(a) * rr);
    uv.push(0.5 + Math.cos(a) * rr / (3 * R), 0.5 + Math.sin(a) * rr / (3 * R));
    brown.push(1);
  }
  const v = (r, s) => (r - rim) * sectors + (s % sectors);
  const wet = (r, s) => rows[r][s % sectors].h > MIN;
  for (let r = rim; r < rings; r++) for (let s = 0; s < sectors; s++) {
    if (wet(r, s) && wet(r, s + 1) && wet(r + 1, s)) { idx.push(v(r, s), v(r, s + 1), v(r + 1, s)); area++; }
    if (wet(r, s + 1) && wet(r + 1, s + 1) && wet(r + 1, s)) { idx.push(v(r, s + 1), v(r + 1, s + 1), v(r + 1, s)); area++; }
  }
  if (area < 6) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aBrown', new THREE.Float32BufferAttribute(brown, 1));
  g.setIndex(idx); g.computeVertexNormals();
  g.userData.coverage = area / ((rings - rim) * sectors * 2);
  return g;
}

// One half of a wheel cake, lifted out of the mould. Its shape is whatever the
// batter had become in that cup: `sample` is Batter.sample() for the cup.
export class Shell {
  constructor(sample, done) {
    const A = initCakeAssets();
    this.group = new THREE.Group();
    const level = floorLevel(sample);
    this.fill = THREE.MathUtils.clamp(level / H, 0.08, 1);
    this.flavor = null; this.filling = null; this.lid = null; this.gap = 0;
    const seed = (seedCounter++ * 0.6180339) % 1;
    this.crustMat = crustMaterial(A.tex); this.crustMat.side = THREE.DoubleSide;
    this.batterMat = batterMaterial(A.tex);
    this.crustMat.userData.uniforms.uSeed.value = seed;
    this.batterMat.userData.uniforms.uSeed.value = seed;
    this.body = new THREE.Mesh(A.shellGeo, this.crustMat);
    this.body.scale.y = this.fill;
    this.top = new THREE.Mesh(topFromSample(sample, level), this.batterMat);
    this.group.add(this.body, this.top);
    const sg = skirtFromSample(sample);
    this.skirt = sg ? new THREE.Mesh(sg, this.crustMat) : null;
    this.skirtCoverage = sg ? sg.userData.coverage : 0;
    if (this.skirt) this.group.add(this.skirt);
    this.group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.setDone(done);
  }
  setDone(d) {
    this.done = d;
    this.crustMat.userData.uniforms.uDone.value = d;
    this.batterMat.userData.uniforms.uDone.value = d;
  }
  get height() { return H * this.fill; }
  setFilling(mesh) {
    this.filling = mesh; this.flavor = mesh.userData.flavor;
    this.group.add(mesh);
    mesh.position.set(0, this.height - 0.002, 0);
  }
  dispose() { this.crustMat.dispose(); this.batterMat.dispose(); this.top.geometry.dispose(); this.skirt?.geometry.dispose(); }
}

// How a given volume of filling ends up between two shells: `gap` is how far it holds
// them apart, `a`/`c` the radius and half-thickness of the squashed mass.
export function squash(ml) {
  const v = ml * 1e-6;
  // The two shells cup most of the filling between them; only what does not fit
  // pushes them apart, and only then does any show at the seam.
  const full = (3 * v) / (4 * Math.PI * R * R);          // half-thickness if spread to the wall
  const gap = Math.max(0, 2 * full - 0.009);
  return { gap, a: R * (0.86 + Math.min(0.2, gap * 14)), c: gap / 2 + 0.0045 };
}

export const CAKE_DIM = { R, H };
