import * as THREE from 'three';
import { LAYOUT } from '../layout.js';
import { coat, dye, wearLook } from './paint.js';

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

// A piece of the finish itself, cut square and a little domed so that the light runs over it; cloth
// is a piece of the striped roof.
const EDGE = 0.034;
let pieces = null;
function piece(cloth, original) {
  pieces ??= {};
  const key = cloth ? 'sample-cloth' : 'sample';
  if (pieces[key]) return pieces[key];
  const g = new THREE.PlaneGeometry(2 * EDGE, 2 * EDGE, 24, 24), P = g.attributes.position;
  if (!cloth) for (let i = 0; i < P.count; i++) P.setZ(i, -0.35 * (P.getX(i) ** 2 + P.getY(i) ** 2) / EDGE);
  g.computeVertexNormals();
  const across = `(p.x + p.y * 0.6) / ${(3.2 * EDGE).toFixed(4)} + 0.5`;
  if (!cloth) return (pieces[key] = new THREE.Mesh(g, coat(key, new THREE.MeshStandardMaterial({ color: 0xd9dadb, metalness: 0.8, roughness: 0.35 }), { edge: 'return 0.02;', grade: across })));
  const map = new THREE.CanvasTexture(canvas((c) => { const w = SIZE / 32; [[original.hex, 0, 12], ['#ece7dc', 12, 4], [original.thin, 16, 4], ['#ece7dc', 20, 12]].forEach(([k, x, n]) => { c.fillStyle = k; c.fillRect(x * w, 0, n * w, SIZE); }); }));
  map.colorSpace = THREE.SRGBColorSpace;
  return (pieces[key] = new THREE.Mesh(g, dye('awning', new THREE.MeshStandardMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.1, roughness: 0.6 }), { grade: across, cross: 'p.y * 6.0', key })));
}
export function finishPicture(stage, look, original) {
  const cloth = !!original.thin, mesh = piece(cloth, original);
  wearLook(cloth ? 'sample-cloth' : 'sample', look);
  const el = photo(stage, mesh, 2 * Math.atan(EDGE * 0.93 / 0.3) * 180 / Math.PI, [0, 0, 0.3], [0, 0, 0], 0.55);
  el.className = 'swatch';
  return el;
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
