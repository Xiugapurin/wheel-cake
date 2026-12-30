import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { FLAVORS } from '../config.js';
import { makeFbm, heightField, mulberry32 } from '../core/noise.js';

// How each filling looks: the loose pieces in it, how craggy its surface is, and the one
// material that draws any mix of them.

const rbox = (r, seg) => new RoundedBoxGeometry(2, 2, 2, seg, r);

const lump = (seg, rings) => {
  const g = new THREE.SphereGeometry(1, seg, rings), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + 0.22 * noise3(x * 1.3 + 5, y * 1.3, z * 1.3) + 0.07 * Math.sin(x * 9 + z * 2); p.setXYZ(i, x * k, y * k, z * k); }
  g.computeVertexNormals();
  return g;
};
// A shred of grated cheese, softened by the heat: a bent string with thin ends.
const shred = (seg, sides) => {
  const g = new THREE.CylinderGeometry(1, 1, 2, sides, seg).rotateZ(Math.PI / 2), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), k = 0.35 + 0.65 * Math.sqrt(Math.max(0, 1 - x ** 4)); p.setXYZ(i, x, p.getY(i) * k - 0.9 * x * x, p.getZ(i) * k + 2.6 * x * x - 1 + 0.5 * Math.sin(x * 5)); }
  g.computeVertexNormals();
  return g;
};
// Cooked lobster: white meat that is red where the shell was.
const meat = (x, y, z) => {
  const red = THREE.MathUtils.smoothstep(x * 0.75 + y * 0.5 + 0.3 * noise3(x * 2.2, y * 2.2, z * 2.2), 0.12, 0.42);
  return new THREE.Color('#fff3ea').lerp(new THREE.Color('#e23f16'), red);
};

// Loose pieces of a filling, by kind. `size` are half extents (m), `vary` the spread in size, `sink`
// the share of a piece buried in the surface of a pan (a heap has just been turned over, so there
// they are buried deeper); `perPan` pieces lie on a pan and `perPortion` in one portion of a heap.
// `low` is the shape used in heaps where `geo` has too many triangles, `hard` keeps its edges.
// A piece looks like the filling it lies in unless it has a `tint` (a colour, or a colour for each
// point of `geo`) with its own `rough`ness; `slice` names what the knife shows of such a piece, and `proud` how far
// (in half heights) it then stands out of the cut face, 0 for one that is cut through.
export const PIECES = {
  redbean: [{ geo: () => new THREE.SphereGeometry(1, 10, 7), low: () => new THREE.SphereGeometry(1, 8, 6), size: [0.0048, 0.0031, 0.0033], vary: 0.25, sink: 0.3, perPan: 150, perPortion: 7 }],
  taro: [{ geo: () => rbox(0.75, 2), low: () => rbox(0.75, 1), size: [0.0058, 0.0026, 0.0046], vary: 0.7, sink: 0.42, perPan: 34, perPortion: 1.3 }],
  peanut: [{ geo: () => new THREE.IcosahedronGeometry(1, 0), hard: true, size: [0.0026, 0.002, 0.0024], vary: 0.6, sink: 0.2, perPan: 320, perPortion: 15 }],
  radish: [{ geo: () => rbox(0.5, 1), size: [0.0036, 0.0016, 0.0022], vary: 0.5, sink: 0.25, perPan: 240, perPortion: 12 }],
  bubbletea: [{ geo: () => new THREE.SphereGeometry(1, 18, 12), low: () => new THREE.SphereGeometry(1, 12, 9), size: [0.0039, 0.0037, 0.0039], vary: 0.16, sink: 0.22, perPan: 110, perPortion: 6.5, tint: '#130804', rough: 0.1, slice: 'pearl' }],
  oreo: [
    { geo: () => new THREE.DodecahedronGeometry(1, 0), hard: true, size: [0.0042, 0.0016, 0.0034], vary: 1.1, sink: 0.25, perPan: 80, perPortion: 5, tint: '#0c0807', rough: 0.86, slice: 'shard' },
    { geo: () => new THREE.IcosahedronGeometry(1, 0), hard: true, size: [0.0011, 0.0008, 0.001], vary: 1.2, sink: 0.2, perPan: 420, perPortion: 20, tint: '#110b09', rough: 0.9, slice: 'crumb' },
  ],
  cheesepotato: [{ geo: () => shred(10, 6), low: () => shred(6, 5), size: [0.0062, 0.0009, 0.0011], vary: 0.9, sink: 0.3, perPan: 120, perPortion: 6, tint: '#f08c0c', rough: 0.26, slice: 'cheese', proud: 0 }],
  lobster: [
    { geo: () => lump(16, 11), low: () => lump(11, 8), size: [0.0072, 0.0042, 0.0052], vary: 0.6, sink: 0.26, perPan: 62, perPortion: 4.2, tint: meat, rough: 0.28, slice: 'meat' },
    { geo: () => new THREE.OctahedronGeometry(1, 0), hard: true, size: [0.0014, 0.0005, 0.0009], vary: 0.8, sink: 0.1, perPan: 70, perPortion: 5, tint: '#4d8a2c', rough: 0.5, slice: 'herb' },
  ],
};

// Surface relief of a heap (m) and how readily it slumps (0 holds its shape … 1 runs flat);
// `stretch` is the look of the strings one pulls when a cake is opened.
export const BODY = {
  redbean: { crag: 0.0015, fold: 0, slump: 0.25 },
  custard: { crag: 0.0002, fold: 0.0008, slump: 0.75 },
  taro: { crag: 0.0011, fold: 0, slump: 0.2 },
  peanut: { crag: 0.0013, fold: 0, slump: 0.15 },
  radish: { crag: 0.0015, fold: 0, slump: 0.15 },
  chocolate: { crag: 0.0001, fold: 0.0005, slump: 0.95 },
  bubbletea: { crag: 0.0002, fold: 0.0006, slump: 0.75 },
  oreo: { crag: 0.0004, fold: 0.0009, slump: 0.4, stretch: { color: '#f6f1ea', rough: 0.35 } },
  cheesepotato: { crag: 0.0013, fold: 0.0003, slump: 0.2, stretch: { color: '#f3a024', rough: 0.25 } },
  lobster: { crag: 0.0007, fold: 0.0003, slump: 0.4 },
};

export const FLAVOR_INDEX = Object.fromEntries(FLAVORS.map((f, i) => [f.id, i]));
export const NF = FLAVORS.length;

// Share of flavour `f` sits in component f % 4 of attribute aMix[f / 4]; the last two components of
// the last attribute hold brightness / 2 and how charred it is.
export const MIXES = Math.ceil((NF + 2) / 4);
export const newMix = (n) => Array.from({ length: MIXES }, () => new Uint8Array(n * 4));
export const LUM = 2, CHAR = 3;

// Own colour (square root of linear) and roughness of every vertex of a tinted piece.
function tintOf(spec, pos) {
  if (!spec.tint) return null;
  const out = new Uint8Array(pos.length / 3 * 4), c = new THREE.Color();
  for (let i = 0; i < out.length / 4; i++) {
    if (typeof spec.tint === 'function') { const [x, y, z] = pos.slice(i * 3, i * 3 + 3); c.copy(spec.tint(x, y, z)); } else c.set(spec.tint);
    out.set([Math.sqrt(c.r) * 255, Math.sqrt(c.g) * 255, Math.sqrt(c.b) * 255, spec.rough * 255], i * 4);
  }
  return out;
}

// Indexed low-poly versions of a flavour's pieces, for merging into a heap's mesh.
let pieceMeshes = null;
export function pieceMesh(flavor) {
  pieceMeshes ??= FLAVORS.map((f) => (PIECES[f.id] ?? []).map((spec) => {
    let g = (spec.low ?? spec.geo)();
    g.deleteAttribute('uv');
    if (spec.hard) g = mergeVertices(g, 1e-4);
    else { g.deleteAttribute('normal'); g = mergeVertices(g, 1e-4); g.computeVertexNormals(); }
    const pos = g.attributes.position.array;
    return { spec, pos, nor: g.attributes.normal.array, idx: g.index.array, tint: tintOf(spec, pos) };
  }));
  return pieceMeshes[flavor];
}

// Lets the filling material draw any geometry as flavour `f`; `spec` when it is one of its pieces.
export function dress(g, f, spec = null) {
  const pos = g.attributes.position, n = pos.count, mix = newMix(n), last = mix[MIXES - 1];
  for (let v = 0; v < n; v++) { mix[f >> 2][v * 4 + (f & 3)] = 255; last[v * 4 + LUM] = 127; }
  g.setAttribute('aRest', pos.clone());
  g.setAttribute('aRestN', new THREE.BufferAttribute(Int8Array.from({ length: n * 4 }, (_, i) => (i % 4 < 3 ? g.attributes.normal.getComponent(i >> 2, i % 4) * 127 : 0)), 4, true));
  mix.forEach((a, k) => g.setAttribute('aMix' + k, new THREE.BufferAttribute(a, 4, true)));
  const tint = spec && tintOf(spec, pos.array);
  if (tint) g.setAttribute('aTint', new THREE.BufferAttribute(tint, 4, true));
  return g;
}

// ---------- noise ----------
const LAT = 32, lat = new Float32Array(LAT * LAT * LAT);
{ const rnd = mulberry32(977); for (let i = 0; i < lat.length; i++) lat[i] = rnd() * 2 - 1; }
// Value noise in three dimensions, -1 … 1, one lattice cell per unit.
export function noise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  let fx = x - xi, fy = y - yi, fz = z - zi;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); fz = fz * fz * (3 - 2 * fz);
  const x0 = xi & 31, x1 = (xi + 1) & 31, y0 = (yi & 31) << 5, y1 = ((yi + 1) & 31) << 5, z0 = (zi & 31) << 10, z1 = ((zi + 1) & 31) << 10;
  const a = lat[z0 + y0 + x0], b = lat[z0 + y0 + x1], c = lat[z0 + y1 + x0], d = lat[z0 + y1 + x1];
  const e = lat[z1 + y0 + x0], f = lat[z1 + y0 + x1], g = lat[z1 + y1 + x0], h = lat[z1 + y1 + x1];
  const p = a + (b - a) * fx, q = c + (d - c) * fx, r = e + (f - e) * fx, s = g + (h - g) * fx;
  const m = p + (q - p) * fy, n = r + (s - r) * fy;
  return m + (n - m) * fz;
}

// Four unrelated tileable noise fields in one texture.
let noiseTex = null;
function noiseTexture() {
  if (noiseTex) return noiseTex;
  const S = 256, h = [0, 1, 2, 3].map((k) => { const f = makeFbm(611 + k * 37, 5, 4, 0.55); return heightField(S, f); });
  const data = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S; i++) for (let k = 0; k < 4; k++) data[i * 4 + k] = Math.max(0, Math.min(255, h[k][i] * 255));
  noiseTex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  noiseTex.wrapS = noiseTex.wrapT = THREE.RepeatWrapping;
  noiseTex.magFilter = THREE.LinearFilter; noiseTex.minFilter = THREE.LinearMipmapLinearFilter;
  noiseTex.generateMipmaps = true; noiseTex.needsUpdate = true;
  return noiseTex;
}

// ---------- material ----------
// Vertex attributes: aRest (position the texture is pinned to), aRestN (its normal), aMix0…
// (share of each flavour, brightness and char, see MIXES) and, only where there are pieces with a
// colour of their own, aTint (that colour, and its roughness; an alpha of 1, which is what a mesh
// without the attribute reads, means none).
// Shares are blurry over a few millimetres; the shader breaks that blur up with noise, so
// two fillings meet in a marbled line instead of a fade.
const each = (n, fn) => Array.from({ length: n }, (_, i) => fn(i)).join(' ');
// One noise per flavour out of the four in the texture; no two rise together.
const NOISE = ['n.x', 'n.y', 'n.z', 'n.w', '1.0 - n.y', '1.0 - n.x', '1.0 - n.z', '1.0 - n.w', '0.5 + 0.7 * (n.x - n.y)', '0.5 + 0.7 * (n.z - n.w)'];
export function fillingMaterial(tex) {
  const cols = FLAVORS.map((f) => new THREE.Color(f.color));
  const surf = FLAVORS.map((f) => new THREE.Vector4(f.rough, f.bump === 'chunky' ? 1.15 : 0, f.bump === 'fine' ? 1.2 : 0, f.bump === 'smooth' ? 0.5 : 0.15));
  const vein = FLAVORS.map((f) => { const c = new THREE.Color(f.vein?.color ?? 0); return new THREE.Vector4(c.r, c.g, c.b, f.vein?.width ?? 0); });
  const m = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, roughness: 0.5, metalness: 0,
    sheen: 0.12, sheenColor: new THREE.Color(0xd9b48a), sheenRoughness: 0.5,
    clearcoat: 1, clearcoatRoughness: 0.3,
  });
  m.userData.uniforms = {
    uCol: { value: cols }, uSurf: { value: surf }, uVein: { value: vein },
    uNoise: { value: noiseTexture() }, uChunky: { value: tex.chunkyNormal }, uFine: { value: tex.fineNormal },
  };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, m.userData.uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', /* glsl */`#include <common>
        attribute vec3 aRest; attribute vec4 aRestN, aTint; varying vec4 vTint;
        varying vec3 vRest, vRestN; ${each(MIXES, (k) => `attribute vec4 aMix${k}; varying vec4 vMix${k};`)}
        #ifdef USE_INSTANCING
          attribute float aFade; varying float vFade;
        #endif`)
      .replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
        vRest = aRest; vRestN = aRestN.xyz; vTint = aTint; ${each(MIXES, (k) => `vMix${k} = aMix${k};`)}
        #ifdef USE_INSTANCING
          vFade = aFade;
        #endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        varying vec3 vRest, vRestN; varying vec4 vTint; ${each(MIXES, (k) => `varying vec4 vMix${k};`)}
        uniform vec3 uCol[${NF}]; uniform vec4 uSurf[${NF}], uVein[${NF}];
        uniform sampler2D uNoise, uChunky, uFine;
        uniform mat3 normalMatrix;
        #ifdef USE_INSTANCING
          varying float vFade;
        #endif
        vec3 gTri; vec4 gSurf; float gChar;
        vec4 tri(sampler2D t, vec3 p) { return texture2D(t, p.zy) * gTri.x + texture2D(t, p.xz + 0.37) * gTri.y + texture2D(t, p.xy + 0.71) * gTri.z; }
        // Streaks drawn out along one direction, over about width of the surface.
        float streak(float width) {
          vec4 a = tri(uNoise, vec3(vRest.x * 9.0 + vRest.z * 5.0, vRest.y * 26.0, vRest.z * 24.0 - vRest.x * 13.0));
          return smoothstep(width * 1.7, width * 0.3, abs(a.x - 0.5 + (a.z - 0.5) * 0.35));
        }
        // Change to the object-space normal asked for by a tangent-space map laid on all three axes.
        vec3 triBump(sampler2D t, vec3 p) {
          vec3 a = texture2D(t, p.zy).xyz * 2.0 - 1.0, b = texture2D(t, p.xz + 0.37).xyz * 2.0 - 1.0, c = texture2D(t, p.xy + 0.71).xyz * 2.0 - 1.0;
          return vec3(0.0, a.y, a.x) * gTri.x + vec3(b.x, 0.0, b.y) * gTri.y + vec3(c.x, c.y, 0.0) * gTri.z;
        }`)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        {
          #ifdef USE_INSTANCING
            if (vFade < 0.999 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) > vFade) discard;
          #endif
          gTri = pow(abs(normalize(vRestN)), vec3(3.0)); gTri /= gTri.x + gTri.y + gTri.z;
          vec4 n = tri(uNoise, vRest * 24.0);
          vec3 col = vec3(0.0); gSurf = vec4(0.0);
          float sum = 1e-5, k, share, v;
          ${each(NF, (i) => `share = vMix${i >> 2}.${'xyzw'[i & 3]};
          if (share > 0.004) {
            k = share * share * share * exp(21.0 * (${NOISE[i]} - 0.5)); sum += k;
            ${FLAVORS[i].vein ? `v = streak(uVein[${i}].w);
            col += mix(uCol[${i}], uVein[${i}].rgb, v) * k; gSurf += mix(uSurf[${i}], vec4(0.22, 0.0, 0.0, 0.6), v) * k;` : `col += uCol[${i}] * k; gSurf += uSurf[${i}] * k;`}
          }`)}
          col /= sum; gSurf /= sum;
          if (vTint.a < 0.99) { col = vTint.rgb * vTint.rgb; gSurf = vec4(vTint.a, 0.0, 0.0, smoothstep(0.7, 0.1, vTint.a)); }
          float lum = vMix${MIXES - 1}.${'xyzw'[LUM]} * 2.0;
          col *= lum * (1.0 + (n.z - 0.5) * 0.35 * (gSurf.y + gSurf.z));
          // Sugar browns, then burns; the high spots go first.
          gChar = clamp(vMix${MIXES - 1}.${'xyzw'[CHAR]} * (0.8 + 0.8 * n.x), 0.0, 1.0);
          col *= mix(vec3(1.0), vec3(0.62, 0.42, 0.26), smoothstep(0.08, 0.5, gChar));
          col = mix(col, vec3(0.012, 0.008, 0.006), smoothstep(0.45, 1.0, gChar) * 0.93);
          diffuseColor.rgb *= col;
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(gSurf.x, 0.85, smoothstep(0.3, 0.9, gChar));')
      .replace('#include <normal_fragment_maps>', /* glsl */`
        {
          vec3 d = triBump(uChunky, vRest * 27.0) * gSurf.y + triBump(uFine, vRest * 27.0) * gSurf.z;
          normal = normalize(normal + normalMatrix * d);
        }`)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat *= gSurf.w * (1.0 - gChar);');
  };
  m.customProgramCacheKey = () => 'filling';
  return m;
}
