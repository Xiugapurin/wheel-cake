import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { FLAVORS } from '../config.js';
import { makeFbm, heightField, mulberry32 } from '../core/noise.js';

// How each filling looks: the loose pieces in it, how craggy its surface is, and the one
// material that draws any mix of them.

const rbox = (r, seg) => new RoundedBoxGeometry(2, 2, 2, seg, r);

// Loose pieces of a filling. `size` are half extents (m), `vary` the spread in size, `sink`
// the share of a piece buried in the surface of a pan (a heap has just been turned over, so there
// they are buried deeper); `perPan` pieces lie on a pan and `perPortion` in one portion of a heap.
export const PIECES = {
  redbean: { geo: () => new THREE.SphereGeometry(1, 10, 7), size: [0.0048, 0.0031, 0.0033], vary: 0.25, sink: 0.3, perPan: 150, perPortion: 7 },
  taro: { geo: () => rbox(0.75, 2), size: [0.0058, 0.0026, 0.0046], vary: 0.7, sink: 0.42, perPan: 34, perPortion: 1.3 },
  peanut: { geo: () => new THREE.IcosahedronGeometry(1, 0), size: [0.0026, 0.002, 0.0024], vary: 0.6, sink: 0.2, perPan: 320, perPortion: 15 },
  radish: { geo: () => rbox(0.5, 1), size: [0.0036, 0.0016, 0.0022], vary: 0.5, sink: 0.25, perPan: 240, perPortion: 12 },
};

// Surface relief of a heap (m) and how readily it slumps (0 holds its shape … 1 runs flat).
export const BODY = {
  redbean: { crag: 0.0015, fold: 0, slump: 0.25 },
  custard: { crag: 0.0002, fold: 0.0008, slump: 0.75 },
  taro: { crag: 0.0011, fold: 0, slump: 0.2 },
  peanut: { crag: 0.0013, fold: 0, slump: 0.15 },
  radish: { crag: 0.0015, fold: 0, slump: 0.15 },
  chocolate: { crag: 0.0001, fold: 0.0005, slump: 0.95 },
};

export const FLAVOR_INDEX = Object.fromEntries(FLAVORS.map((f, i) => [f.id, i]));
export const NF = FLAVORS.length;

// Indexed low-poly version of a piece, for merging into a heap's mesh.
let pieceMeshes = null;
export function pieceMesh(flavor) {
  pieceMeshes ??= FLAVORS.map((f) => {
    const spec = PIECES[f.id];
    if (!spec) return null;
    let g = f.id === 'redbean' ? new THREE.SphereGeometry(1, 8, 6) : f.id === 'taro' ? rbox(0.75, 1) : spec.geo();
    g.deleteAttribute('uv');
    // A chopped nut keeps its hard edges; the rest are smooth.
    if (f.id === 'peanut') g = mergeVertices(g, 1e-4);
    else { g.deleteAttribute('normal'); g = mergeVertices(g, 1e-4); g.computeVertexNormals(); }
    return { spec, pos: g.attributes.position.array, nor: g.attributes.normal.array, idx: g.index.array };
  });
  return pieceMeshes[flavor];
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
// Vertex attributes: aRest (position the texture is pinned to), aRestN (its normal),
// aMix0/aMix1 (share of flavours 0-3 and 4-5, then brightness/2 and how charred it is).
// Shares are blurry over a few millimetres; the shader breaks that blur up with noise, so
// two fillings meet in a marbled line instead of a fade.
export function fillingMaterial(tex) {
  const cols = FLAVORS.map((f) => new THREE.Color(f.color));
  const surf = FLAVORS.map((f) => new THREE.Vector4(f.rough, f.bump === 'chunky' ? 1.15 : 0, f.bump === 'fine' ? 1.2 : 0, f.bump === 'smooth' ? 0.5 : 0.15));
  const m = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, roughness: 0.5, metalness: 0,
    sheen: 0.12, sheenColor: new THREE.Color(0xd9b48a), sheenRoughness: 0.5,
    clearcoat: 1, clearcoatRoughness: 0.3,
  });
  m.userData.uniforms = {
    uCol: { value: cols }, uSurf: { value: surf },
    uNoise: { value: noiseTexture() }, uChunky: { value: tex.chunkyNormal }, uFine: { value: tex.fineNormal },
  };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, m.userData.uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', /* glsl */`#include <common>
        attribute vec3 aRest; attribute vec4 aRestN, aMix0, aMix1;
        varying vec3 vRest, vRestN; varying vec4 vMix0, vMix1;
        #ifdef USE_INSTANCING
          attribute float aFade; varying float vFade;
        #endif`)
      .replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
        vRest = aRest; vRestN = aRestN.xyz; vMix0 = aMix0; vMix1 = aMix1;
        #ifdef USE_INSTANCING
          vFade = aFade;
        #endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        varying vec3 vRest, vRestN; varying vec4 vMix0, vMix1;
        uniform vec3 uCol[${NF}]; uniform vec4 uSurf[${NF}];
        uniform sampler2D uNoise, uChunky, uFine;
        uniform mat3 normalMatrix;
        #ifdef USE_INSTANCING
          varying float vFade;
        #endif
        vec3 gTri; vec4 gSurf; float gChar;
        vec4 tri(sampler2D t, vec3 p) { return texture2D(t, p.zy) * gTri.x + texture2D(t, p.xz + 0.37) * gTri.y + texture2D(t, p.xy + 0.71) * gTri.z; }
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
          float w[${NF}];
          w[0] = vMix0.x * exp(7.0 * (n.x - 0.5)); w[1] = vMix0.y * exp(7.0 * (n.y - 0.5));
          w[2] = vMix0.z * exp(7.0 * (n.z - 0.5)); w[3] = vMix0.w * exp(7.0 * (n.w - 0.5));
          w[4] = vMix1.x * exp(7.0 * (0.5 - n.y)); w[5] = vMix1.y * exp(7.0 * (0.5 - n.x));
          float sum = 1e-5;
          for (int i = 0; i < ${NF}; i++) { w[i] = w[i] * w[i] * w[i]; sum += w[i]; }
          vec3 col = vec3(0.0); gSurf = vec4(0.0);
          for (int i = 0; i < ${NF}; i++) { float k = w[i] / sum; col += uCol[i] * k; gSurf += uSurf[i] * k; }
          float lum = vMix1.z * 2.0;
          col *= lum * (1.0 + (n.z - 0.5) * 0.35 * (gSurf.y + gSurf.z));
          // Sugar browns, then burns; the high spots go first.
          gChar = clamp(vMix1.w * (0.8 + 0.8 * n.x), 0.0, 1.0);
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
