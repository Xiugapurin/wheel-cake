import * as THREE from 'three';
import { LAYOUT } from '../layout.js';
import { mulberry32 } from '../core/noise.js';

// Little pictures of what is for sale.
const SIZE = 168;

// Photographs of the real jars: they are drawn by themselves with the stall's own light on them.
export function jarPicture({ renderer, scene }, holder) {
  const rt = new THREE.WebGLRenderTarget(SIZE, SIZE, { samples: 4 }), cam = new THREE.PerspectiveCamera(21, 1, 0.01, 2), set = new THREE.Scene(), jar = holder.clone();
  const lamp = new THREE.DirectionalLight(0xfff2e4, 4.2), h = LAYOUT.spices.h;
  jar.visible = true; jar.position.set(0, h / 2, 0); jar.rotation.set(0, 0.12, 0);
  jar.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = false; });
  lamp.position.set(-0.6, 1, 1.2);
  set.add(jar, lamp, new THREE.HemisphereLight(0xffffff, 0xb8a080, 2.6)); set.environment = scene.environment; set.environmentIntensity = 0.5;
  cam.position.set(0, 0.095, 0.17); cam.lookAt(0, -0.001, 0);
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

function canvas(draw) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = SIZE;
  draw(cv.getContext('2d'));
  return cv;
}

// A steel tub seen from above, heaped with a filling.
const FILL = {
  bubbletea: { base: '#c79a6b', high: '#e2bd90', low: '#a97a4c', bits(c, r) {
    for (let i = 0; i < 40; i++) { const x = 26 + r() * 116, y = 26 + r() * 116, s = 7.5 + r() * 2.5; const g = c.createRadialGradient(x - s * 0.35, y - s * 0.4, 0.5, x, y, s); g.addColorStop(0, '#a5836b'); g.addColorStop(0.22, '#3d2417'); g.addColorStop(1, '#120a07'); c.fillStyle = g; c.beginPath(); c.arc(x, y, s, 0, 7); c.fill(); }
  } },
  oreo: { base: '#efe9e0', high: '#fffdf8', low: '#cfc5ba', bits(c, r) {
    for (let i = 0; i < 120; i++) { c.fillStyle = '#3a2c25'; chip(c, 24 + r() * 120, 24 + r() * 120, 0.8 + r(), r); }
    for (let i = 0; i < 15; i++) { c.fillStyle = i % 3 ? '#241a17' : '#30231d'; chip(c, 28 + r() * 112, 28 + r() * 112, 6 + r() * 8, r); }
  } },
  cheesepotato: { base: '#efd98f', high: '#fbeeb8', low: '#d3b45f', bits(c, r) {
    for (let i = 0; i < 26; i++) { c.fillStyle = ['#e88d1c', '#f2a733', '#f7bd4a'][i % 3]; chip(c, 26 + r() * 116, 26 + r() * 116, 4 + r() * 6, r); }
    for (let i = 0; i < 40; i++) { c.fillStyle = 'rgba(70,52,30,.55)'; chip(c, 24 + r() * 120, 24 + r() * 120, 0.9, r); }
  } },
  lobster: { base: '#f3dccb', high: '#fff6ee', low: '#dcb49c', bits(c, r) {
    for (let i = 0; i < 22; i++) {
      const x = 28 + r() * 112, y = 28 + r() * 112, s = 9 + r() * 6, a = r() * 6.28;
      c.save(); c.translate(x, y); c.rotate(a);
      c.fillStyle = '#d8482a'; c.beginPath(); c.ellipse(0, 0, s, s * 0.62, 0, 0, 7); c.fill();
      c.fillStyle = '#fbe9df'; c.beginPath(); c.ellipse(0, s * 0.2, s * 0.86, s * 0.44, 0, 0, 7); c.fill();
      c.strokeStyle = 'rgba(214,92,62,.55)'; c.lineWidth = 1.4; for (const k of [-0.4, 0, 0.4]) { c.beginPath(); c.moveTo(k * s, -s * 0.3); c.lineTo(k * s * 1.1, s * 0.45); c.stroke(); }
      c.restore();
    }
    for (let i = 0; i < 34; i++) { c.fillStyle = r() < 0.6 ? '#5d9a34' : '#8dbb4f'; chip(c, 24 + r() * 120, 24 + r() * 120, 1.6 + r() * 1.8, r); }
  } },
};
function chip(c, x, y, s, r) {
  c.beginPath();
  for (let k = 0, a = r() * 6; k < 5; k++, a += 1.257) c[k ? 'lineTo' : 'moveTo'](x + Math.cos(a) * s * (0.6 + r() * 0.5), y + Math.sin(a) * s * (0.6 + r() * 0.5));
  c.fill();
}
export function fillingPicture(flavor) {
  const f = FILL[flavor], r = mulberry32(flavor.length * 97);
  return canvas((c) => {
    const rim = c.createLinearGradient(0, 0, SIZE, SIZE);
    rim.addColorStop(0, '#e6e4df'); rim.addColorStop(0.45, '#8d8a85'); rim.addColorStop(0.6, '#cfccc6'); rim.addColorStop(1, '#6d6a66');
    c.fillStyle = rim; c.beginPath(); c.roundRect(4, 4, SIZE - 8, SIZE - 8, 30); c.fill();
    c.fillStyle = '#2c2926'; c.beginPath(); c.roundRect(14, 14, SIZE - 28, SIZE - 28, 22); c.fill();
    c.save(); c.beginPath(); c.roundRect(18, 18, SIZE - 36, SIZE - 36, 20); c.clip();
    c.fillStyle = f.base; c.fillRect(0, 0, SIZE, SIZE);
    // Folds left by the spoon, lit from the upper left.
    for (let i = 0; i < 46; i++) {
      const x = r() * SIZE, y = r() * SIZE, s = 10 + r() * 22, g = c.createRadialGradient(x - s * 0.3, y - s * 0.3, 0, x, y, s);
      g.addColorStop(0, i % 2 ? f.high : f.low); g.addColorStop(1, `${i % 2 ? f.high : f.low}00`);
      c.globalAlpha = 0.6; c.fillStyle = g; c.beginPath(); c.arc(x, y, s, 0, 7); c.fill();
    }
    c.globalAlpha = 1; c.shadowColor = 'rgba(60,30,10,.55)'; c.shadowBlur = 3; c.shadowOffsetX = 1.5; c.shadowOffsetY = 2.5;
    f.bits(c, r);
    c.shadowColor = 'transparent';
    const e = c.createLinearGradient(0, 18, 0, 46); e.addColorStop(0, 'rgba(20,10,5,.45)'); e.addColorStop(1, 'rgba(20,10,5,0)'); c.fillStyle = e; c.fillRect(0, 0, SIZE, 50);
    c.restore();
  });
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
