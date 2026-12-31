import * as THREE from 'three';

// The tone mapping of the picture (three's ACES) backwards: what a shader has to put out for a
// colour to arrive on the screen as it is written in a style sheet.
const IN = new THREE.Matrix3().set(0.59719, 0.35458, 0.04823, 0.07600, 0.90834, 0.01566, 0.02840, 0.13383, 0.83777).invert();
const OUT = new THREE.Matrix3().set(1.60475, -0.53108, -0.07367, -0.10208, 1.10813, -0.00605, -0.00327, -0.07276, 1.07602).invert();
// Solves y = (v (v + a) - b) / (v (c v + d) + e) for v.
const unfit = (y) => {
  const A = 1 - 0.983729 * y, B = 0.0245786 - 0.4329510 * y, C = -0.000090537 - 0.238081 * y;
  return (-B + Math.sqrt(Math.max(0, B * B - 4 * A * C))) / (2 * A);
};
export function beforeToneMapping(css, exposure) {
  const c = new THREE.Color(css), v = new THREE.Vector3(c.r, c.g, c.b).applyMatrix3(OUT);
  v.set(unfit(v.x), unfit(v.y), unfit(v.z)).applyMatrix3(IN).multiplyScalar(0.6 / exposure);
  return new THREE.Color().setRGB(Math.max(0, v.x), Math.max(0, v.y), Math.max(0, v.z), THREE.LinearSRGBColorSpace);
}
