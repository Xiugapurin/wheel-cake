import * as THREE from 'three';
import { PAINT_PARTS, ORIGINAL } from './catalog.js';
import { makeFbm, heightField, heightToGrayTexture } from '../core/noise.js';

// Repainting the stall. The builders hand their materials to `coat` (sheet metal) or `dye`
// (awning cloth); both only read uniforms, so a new colour shows in the next frame and the bare
// material keeps its look while nothing is painted.
const parts = {};                  // part -> (colour | null) => void

let noise = null;
const chipNoise = () => (noise ??= heightToGrayTexture(heightField(256, makeFbm(417, 6, 4, 0.55)), 256));

// Paints over a metal material. `edge` is GLSL giving the distance in metres from `p` to the
// nearest edge that gets knocked about, where the metal shows through again; `p` is a position in
// the mesh's own frame, or in the world's with `world`.
export function coat(part, material, { edge, world = false, gloss = 0.24 }) {
  const u = { uCoat: { value: new THREE.Color() }, uCoatOn: { value: 0 }, uCoatNoise: { value: chipNoise() } };
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCoat;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvCoat = ${world ? '(modelMatrix * vec4(position, 1.0)).xyz' : 'position'};`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        varying vec3 vCoat;
        uniform vec3 uCoat; uniform float uCoatOn; uniform sampler2D uCoatNoise;
        float gCoat, gCoatFine;
        float coatEdge(vec3 p) { ${edge} }`)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        gCoat = 0.0; gCoatFine = 0.5;
        if (uCoatOn > 0.5) {
          vec2 q = vec2(vCoat.x + vCoat.z * 0.73, vCoat.y + vCoat.z * 0.31);
          float broad = texture2D(uCoatNoise, q * 6.0).r;
          gCoatFine = texture2D(uCoatNoise, q * 31.0).r;
          float e = coatEdge(vCoat), rough = 0.6 * broad + 0.4 * gCoatFine;
          float chip = -0.0012 + 0.0048 * smoothstep(0.52, 0.72, rough), aa = clamp(fwidth(e), 0.0002, 0.003);
          gCoat = smoothstep(chip - aa * 0.5, chip + aa * 0.5, e);
          // Dark undercoat shows as a thin line round every chip; oil and dust stay where a wipe misses.
          vec3 c = uCoat * (0.88 + 0.24 * broad) * mix(0.72, 1.0, smoothstep(-0.004, 0.026, e + (rough - 0.5) * 0.07)) * mix(0.35, 1.0, max(smoothstep(chip + 0.0002, chip + 0.0008, e), smoothstep(0.0003, 0.0009, aa)));
          diffuseColor.rgb = mix(diffuseColor.rgb, c, gCoat);
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, ${gloss.toFixed(2)} + 0.3 * abs(gCoatFine - 0.5), gCoat);`)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - gCoat;');
    // The brushing underneath is all but filled in by the paint.
    if (material.normalMap) sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_maps>', /* glsl */`
        {
          vec3 mapN = texture2D(normalMap, vNormalMapUv).xyz * 2.0 - 1.0;
          mapN.xy *= normalScale * (1.0 - 0.75 * gCoat);
          normal = normalize(tbn * mapN);
        }`);
  };
  material.customProgramCacheKey = () => `coat-${part}`;
  material.userData.paint = part;
  parts[part] = (c) => { u.uCoatOn.value = c ? 1 : 0; if (c) u.uCoat.value.set(c.hex); };
  return material;
}

const CREAM = '#ece7dc';
const threads = (a, b, c) => { const m = new THREE.Matrix3(), [p, q, r] = [a, b, c].map((h) => new THREE.Color(h)); return m.set(p.r, q.r, r.r, p.g, q.g, r.g, p.b, q.b, r.b); };

// Dyes a striped cloth. Every texel is some mix of the three printed colours (stripe edges, stains
// and the distance blend them), so one matrix takes the old print to the new one and leaves dirt,
// folds and seams where they are.
const dyed = { value: new THREE.Matrix3() };
export function dye(part, material) {
  material.onBeforeCompile = (sh) => {
    sh.uniforms.uDye = dyed;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform mat3 uDye;')
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb = max(vec3(0.0), uDye * diffuseColor.rgb);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance *= max(vec3(0.0), uDye * texture2D(emissiveMap, vEmissiveMapUv).rgb);');
  };
  material.customProgramCacheKey = () => 'dye';
  material.userData.paint = part;
  const from = PAINT_PARTS.find((p) => p.part === part).original, was = threads(from.hex, CREAM, from.thin).invert();
  parts[part] = (c) => { if (c) dyed.value.copy(threads(c.hex, CREAM, c.thin)).multiply(was); else dyed.value.identity(); };
  return material;
}

export function paintPart(part, color = ORIGINAL) {
  parts[part]?.(PAINT_PARTS.find((p) => p.part === part).colors.find((c) => c.color === color) ?? null);
}
// Shows what the player has chosen, now and whenever that changes.
export function followPaint(store) {
  const all = () => { for (const { part } of PAINT_PARTS) paintPart(part, store.paint[part]); };
  all();
  return store.on((what) => { if (what.paint) paintPart(what.paint, store.paint[what.paint]); });
}
