import * as THREE from 'three';
import { LAYOUT } from '../layout.js';

// Little pictures of what is for sale.
const SIZE = 168;

// Photographs of the real thing: `object` is drawn by itself with the stall's own light on it, from
// `from` toward `to`, both measured from its middle.
function photo({ renderer, scene }, object, fov, from, to, bright = 1) {
  const rt = new THREE.WebGLRenderTarget(SIZE, SIZE, { samples: 4 }), cam = new THREE.PerspectiveCamera(fov, 1, 0.01, 2), set = new THREE.Scene();
  const lamp = new THREE.DirectionalLight(0xfff2e4, 4.2 * bright);
  object.visible = true;
  object.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = false; });
  lamp.position.set(-0.6, 1, 1.2);
  set.add(object, lamp, new THREE.HemisphereLight(0xffffff, 0xb8a080, 2.6 * bright)); set.environment = scene.environment; set.environmentIntensity = 0.5;
  cam.position.fromArray(from); cam.lookAt(...to);
  const px = new Uint8Array(SIZE * SIZE * 4), color = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha(), was = renderer.getRenderTarget();
  renderer.setClearColor(0x000000, 0); renderer.setRenderTarget(rt); renderer.clear(); renderer.render(set, cam);
  renderer.readRenderTargetPixels(rt, 0, 0, SIZE, SIZE, px);
  renderer.setRenderTarget(was); renderer.setClearColor(color, alpha); rt.dispose();
  return canvas((c) => {
    const img = c.createImageData(SIZE, SIZE);
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      const s = ((SIZE - 1 - y) * SIZE + x) * 4, d = (y * SIZE + x) * 4;
      for (let k = 0; k < 3; k++) img.data[d + k] = 255 * Math.pow(px[s + k] / 255, 1 / 2.2);
      img.data[d + 3] = px[s + 3];
    }
    c.putImageData(img, 0, 0);
  });
}
export function jarPicture(stage, holder) {
  const jar = holder.clone();
  jar.position.set(0, LAYOUT.spices.h / 2, 0); jar.rotation.set(0, 0.12, 0);
  return photo(stage, jar, 21, [0, 0.095, 0.17], [0, -0.001, 0]);
}
// `pan` is a tub as it stands in the stall, whether or not it is out yet.
export function tubPicture(stage, pan) {
  const tub = pan.clone();
  tub.position.set(0, 0, 0);
  tub.remove(...tub.children.filter((o) => o.name === 'tag'));
  return photo(stage, tub, 21.5, [0, 0.42, 0.13], [0, -0.008, 0.001], 0.62);
}

function canvas(draw) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = SIZE;
  draw(cv.getContext('2d'));
  return cv;
}

// A dab of paint, or a strip of the cloth.
export function swatch({ hex, thin }, bare = false) {
  const el = document.createElement('i');
  el.className = 'swatch';
  el.style.background = thin ? `repeating-linear-gradient(90deg, ${hex} 0 12px, #ece7dc 12px 16px, ${thin} 16px 20px, #ece7dc 20px 32px)`
    : bare ? `linear-gradient(105deg, #4c4d50, #c9c9c6 38%, #77787a 52%, #b9b8b4 70%, #55565a)`
      : `radial-gradient(circle at 34% 28%, rgba(255,255,255,.75) 0 4%, rgba(255,255,255,.22) 14%, rgba(255,255,255,0) 40%), ${hex}`;
  return el;
}
