import * as THREE from 'three';
import { PAINT_PARTS, ORIGINAL } from './catalog.js';
import { FINISH_GLSL, finishUniforms, setFinish } from './finish.js';
import { makeFbm, heightField, heightToGrayTexture } from '../core/noise.js';

// Repainting the stall. The builders hand their materials to `coat` (sheet metal) or `dye`
// (awning cloth); both only read uniforms, so a new look shows in the next frame and the bare
// material keeps its look while nothing is painted.
const parts = {};                  // part -> (look | null) => void

let noise = null;
const chipNoise = () => (noise ??= heightToGrayTexture(heightField(256, makeFbm(417, 6, 4, 0.55)), 256));

// Where a point is and which way it faces, in the mesh's own frame or the world's.
const place = (sh, world) => {
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vCoat, vCoatN;')
    .replace('#include <begin_vertex>', `#include <begin_vertex>\nvCoat = ${world ? '(modelMatrix * vec4(position, 1.0)).xyz' : 'position'}; vCoatN = ${world ? 'mat3(modelMatrix) * normal' : 'normal'};`);
};
const SEEN = 'abs(dot(normalize(vNormal), normalize(vViewPosition)))';

// Paints over a metal material. `edge` is GLSL giving the distance in metres from `p` to the
// nearest edge that gets knocked about, where the metal shows through again; `grade` is GLSL running
// from 0 to 1 along the way a blend of colours goes; `p` is a position in the mesh's own frame, or in
// the world's with `world`.
export function coat(part, material, { edge, grade, world = false, gloss = 0.24 }) {
  const u = { uCoatOn: { value: 0 }, uGloss: { value: gloss }, ...finishUniforms(chipNoise()) };
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    place(sh, world);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        varying vec3 vCoat, vCoatN;
        ${world ? '' : 'uniform mat4 modelViewMatrix;'}
        uniform float uCoatOn, uGloss;
        float gCoat, gCoatFine;
        ${FINISH_GLSL}
        float coatEdge(vec3 p) { ${edge} }
        float coatGrade(vec3 p) { return ${grade}; }`)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        gCoat = 0.0; gCoatFine = 0.5; gDent = vec3(0.0); gRougher = 0.0;
        if (uCoatOn > 0.5) {
          vec2 q = vec2(vCoat.x + vCoat.z * 0.73, vCoat.y + vCoat.z * 0.31);
          float broad = texture2D(uCoatNoise, q * 6.0).r;
          gCoatFine = texture2D(uCoatNoise, q * 31.0).r;
          float e = coatEdge(vCoat), rough = 0.6 * broad + 0.4 * gCoatFine;
          float chip = -0.0012 + 0.0048 * uFeel.w * smoothstep(0.52, 0.72, rough), aa = clamp(fwidth(e), 0.0002, 0.003);
          gCoat = smoothstep(chip - aa * 0.5, chip + aa * 0.5, e);
          // Dark undercoat shows as a thin line round every chip; oil and dust stay where a wipe misses.
          float line = mix(1.0, max(smoothstep(chip + 0.0002, chip + 0.0008, e), smoothstep(0.0003, 0.0009, aa)), uFeel.w);
          vec3 c = finish(vCoat, normalize(vCoatN), coatGrade(vCoat), ${SEEN}) * (0.88 + 0.24 * broad) * mix(0.8, 1.0, smoothstep(-0.004, 0.026, e + (rough - 0.5) * 0.07)) * mix(0.35, 1.0, line);
          diffuseColor.rgb = mix(diffuseColor.rgb, c, gCoat);
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, clamp(uGloss + 0.3 * abs(gCoatFine - 0.5) + gRougher, 0.06, 1.0), gCoat);`)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, uFeel.x, gCoat);')
      // The brushing underneath is all but filled in by the paint.
      .replace('#include <normal_fragment_maps>', /* glsl */`
        ${material.normalMap ? `{
          vec3 mapN = texture2D(normalMap, vNormalMapUv).xyz * 2.0 - 1.0;
          mapN.xy *= normalScale * (1.0 - 0.75 * gCoat);
          normal = normalize(tbn * mapN);
        }` : ''}
        normal = normalize(normal - faceDirection * uFeel.y * gCoat * (mat3(${world ? 'viewMatrix' : 'modelViewMatrix'}) * gDent));`);
  };
  material.customProgramCacheKey = () => `coat-${part}`;
  material.userData.paint = part;
  parts[part] = (c) => { u.uCoatOn.value = c ? 1 : 0; if (c) { setFinish(u, c); u.uGloss.value = c.rough ?? gloss; } };
  return material;
}

const CREAM = '#ece7dc';
const threads = (a, b, c) => { const m = new THREE.Matrix3(), [p, q, r] = [a, b, c].map((h) => new THREE.Color(h)); return m.set(p.r, q.r, r.r, p.g, q.g, r.g, p.b, q.b, r.b); };

// Dyes a striped cloth. Every texel is some mix of the three printed colours (stripe edges, stains
// and the distance blend them), so taking the mix apart and putting it together from new colours
// leaves dirt, folds and seams where they are.
export function dye(part, material, { grade, cross, key = part }) {
  const from = PAINT_PARTS.find((p) => p.part === part).original, was = threads(from.hex, CREAM, from.thin).invert();
  const u = { uDyed: { value: 0 }, uShares: { value: was }, uCream: { value: new THREE.Color(CREAM) }, uThin: { value: new THREE.Color() }, uSatin: { value: 0 }, ...finishUniforms(chipNoise()) };
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    place(sh, true);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        varying vec3 vCoat, vCoatN;
        uniform float uDyed, uSatin; uniform mat3 uShares; uniform vec3 uCream, uThin;
        ${FINISH_GLSL}
        vec3 gBroad, gThin; float gCross;
        vec3 dyed(vec3 c) {
          if (uDyed < 0.5) return c;
          vec3 s = uShares * c;
          vec3 cloth = gBroad * s.x + uCream * s.y + gThin * s.z;
          // A second set of stripes woven across the first; where both meet the colour is full.
          return max(vec3(0.0), mix(cloth, gBroad * (s.x + s.y + s.z) * mix(0.62, 0.4, clamp(s.x, 0.0, 1.0)), gCross));
        }`)
      .replace('#include <map_fragment>', /* glsl */`#include <map_fragment>
        gCross = 0.0; gBroad = gThin = vec3(0.0);
        if (uDyed > 0.5) {
          vec3 p = vCoat;
          gBroad = finish(p, normalize(vCoatN), ${grade}, ${SEEN});
          gThin = uKind == 0 || uKind == ${12} ? uThin : gBroad * uThin;
          if (uKind == ${12}) { float s = ${cross}, k = abs(fract(s * 5.0) - 0.5), a = fwidth(s) * 5.0; gCross = max(smoothstep(0.27 - a, 0.27 + a, k), 0.8 * (1.0 - smoothstep(0.03 - a, 0.03 + a, k))) * 0.8; }
        }
        diffuseColor.rgb = dyed(diffuseColor.rgb);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.3, uSatin); ')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.35, uSatin);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance *= dyed(texture2D(emissiveMap, vEmissiveMapUv).rgb);');
  };
  material.customProgramCacheKey = () => `dye-${key}`;
  if (key === part) material.userData.paint = part;
  (parts[key] ??= []).push((c) => {
    u.uDyed.value = c ? 1 : 0;
    if (!c) return;
    setFinish(u, c);
    u.uThin.value.set(c.thin ?? '#c4c4c4'); u.uCream.value.set(c.cream ?? CREAM); u.uSatin.value = c.satin ? 1 : 0;
  });
  return material;
}

const show = (key, look) => { for (const f of [parts[key] ?? []].flat()) f(look); };
export function paintPart(part, color = ORIGINAL) {
  show(part, PAINT_PARTS.find((p) => p.part === part).colors.find((c) => c.color === color) ?? null);
}
// Puts any look on a material that is not part of the stall, such as a sample in the shop.
export { show as wearLook };
// Shows what the player has chosen, now and whenever that changes.
export function followPaint(store) {
  const all = () => { for (const { part } of PAINT_PARTS) paintPart(part, store.paint[part]); };
  all();
  return store.on((what) => { if (what.paint) paintPart(what.paint, store.paint[what.paint]); });
}
