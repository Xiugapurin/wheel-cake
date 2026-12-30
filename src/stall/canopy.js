import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LAYOUT } from '../layout.js';
import { pbr, worldUV, canvasTex } from '../core/materials.js';
import { dye } from '../shop/paint.js';

const HEI = '"PingFang TC","Heiti TC","Noto Sans TC",sans-serif';
const KAI = '"Kaiti TC","BiauKai","DFKai-SB",serif';

const C = LAYOUT.canopy;
const POST = 0.028;
const RIB_R = 0.011;
const WRAP = RIB_R + 0.002;

const PX = [C.postX[0] + 0.016, C.postX[1] - 0.016];
const PZ = [C.postZ[0] + 0.016, C.postZ[1] - 0.016];

// Outer cloth edge: 0.35 m overhang toward the customers, 0.25 m elsewhere.
const XO = [C.postX[0] - 0.25, C.postX[1] + 0.25];
const ZO = [C.postZ[0] - 0.35, C.postZ[1] + 0.25];
const XR = [XO[0] + WRAP, XO[1] - WRAP];
const ZR = [ZO[0] + WRAP, ZO[1] - WRAP];
const ZC = (ZR[0] + ZR[1]) / 2, HZ = (ZR[1] - ZR[0]) / 2;
const Y0 = C.underside - RIB_R;
const RISE = 0.13;

const RIB_X = [XR[0], PX[0], 0, 0, 0, PX[1], XR[1]];
for (let i = 1; i <= 3; i++) RIB_X[1 + i] = PX[0] + (PX[1] - PX[0]) * i / 4;

const RAIL_Z = 0.3;
const BULB_Y = C.underside - 0.25;
const RAIL_Y = BULB_Y + 0.235;
const BULB_X = [-0.72, -0.37, -0.02, 0.33, 0.68];

function ribY(z) {
  const s = THREE.MathUtils.clamp((z - ZC) / HZ, -1, 1);
  return Y0 + RISE * (1 - s * s);
}

function clothY(x, z) {
  let sag = 0;
  for (let i = 0; i < RIB_X.length - 1; i++) {
    const a = RIB_X[i], b = RIB_X[i + 1];
    if (x >= a && x <= b) {
      const u = (x - a) / (b - a), w = b - a;
      sag = 0.17 * w * w * 4 * u * (1 - u);
      // each bay hangs a little differently
      sag *= 0.8 + 0.35 * Math.sin(i * 2.3 + 0.7) + 0.25 * Math.sin(z * 4.1 + i * 1.9);
      break;
    }
  }
  const s = THREE.MathUtils.clamp((z - ZC) / HZ, -1, 1);
  sag *= 1 - s * s * s * s;
  const wr = 0.0016 * Math.sin(x * 31 + z * 9) * Math.sin(z * 23 - x * 5) + 0.001 * Math.sin(x * 67 + z * 41);
  const d = Math.min(x - XO[0], XO[1] - x, z - ZO[0], ZO[1] - z);
  const roll = d < WRAP ? WRAP - Math.sqrt(Math.max(0, WRAP * WRAP - (WRAP - d) * (WRAP - d))) : 0;
  const fade = THREE.MathUtils.smoothstep(d, 0, 0.05);
  return ribY(z) + RIB_R + 0.0015 - sag + wr * fade - roll;
}

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const AX = new THREE.Vector3(1, 0, 0);
function bar(a, b, w, h = w, r = 0.003) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const d = B.clone().sub(A), len = d.length();
  const g = new RoundedBoxGeometry(len, h, w, 2, Math.min(r, w * 0.45, h * 0.45));
  const q = new THREE.Quaternion().setFromUnitVectors(AX, d.normalize());
  g.applyMatrix4(new THREE.Matrix4().compose(A.add(B).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)));
  return g;
}
function box(w, h, d, x, y, z, r = 0.003) {
  const g = new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w * 0.45, h * 0.45, d * 0.45));
  g.translate(x, y, z);
  return g;
}
function tube(pts, r, segs = 0, radial = 10, tension = 0.5) {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'catmullrom', tension);
  return new THREE.TubeGeometry(curve, segs || Math.max(8, Math.ceil(curve.getLength() / 0.02)), r, radial, false);
}
function lathe(points, segs = 32) {
  const g = new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), segs);
  g.computeVertexNormals();
  return g;
}
function at(g, x, y, z, rx = 0, ry = 0, rz = 0) {
  g.applyMatrix4(new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
  return g;
}
function instanced(geo, mat, mats) {
  const m = new THREE.InstancedMesh(geo, mat, mats.length);
  mats.forEach((x, i) => m.setMatrixAt(i, x));
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
function mtx(x, y, z, rx = 0, ry = 0, rz = 0, s = 1) {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(s, s, s));
}

// ---------- textures ----------

const STRIPE_PERIOD = (XO[1] - XO[0] - 0.15) / 6;
function stripeAt(xm) {
  const p = ((xm % STRIPE_PERIOD) + STRIPE_PERIOD) % STRIPE_PERIOD;
  if (p < 0.15) return '#c4232b';
  if (p < 0.2) return '#ece7dc';
  if (p < 0.255) return '#223f96';
  return '#ece7dc';
}
function drawStripes(c, w, h) {
  const W = XO[1] - XO[0];
  let x = 0;
  while (x < w) {
    const col = stripeAt((x + 0.5) / w * W);
    let x1 = x + 1;
    while (x1 < w && stripeAt((x1 + 0.5) / w * W) === col) x1++;
    c.fillStyle = col; c.fillRect(x, 0, x1 - x, h);
    x = x1;
  }
}
function grime(c, w, h, seed, n, maxR, alpha) {
  const r = rng(seed);
  for (let i = 0; i < n; i++) {
    const x = r() * w, y = r() * h, rad = (0.15 + r() * 0.85) * maxR;
    const g = c.createRadialGradient(x, y, 0, x, y, rad);
    const a = alpha * (0.3 + r() * 0.7);
    const tone = r() < 0.7 ? '40,30,20' : '90,80,60';
    g.addColorStop(0, `rgba(${tone},${a})`); g.addColorStop(1, `rgba(${tone},0)`);
    c.fillStyle = g; c.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
}

function roofTexture() {
  return canvasTex(2048, 1280, (c, w, h) => {
    drawStripes(c, w, h);
    const W = XO[1] - XO[0], D = ZO[1] - ZO[0];
    const px = (x) => (x - XO[0]) / W * w, pz = (z) => (z - ZO[0]) / D * h;
    grime(c, w, h, 11, 260, 150, 0.1);
    const r = rng(5);
    // rain-water tide marks where each bay sags
    for (let i = 0; i < RIB_X.length - 1; i++) {
      const cx = px((RIB_X[i] + RIB_X[i + 1]) / 2), bw = px(RIB_X[i + 1]) - px(RIB_X[i]);
      for (let k = 0; k < 5; k++) {
        c.strokeStyle = `rgba(70,55,35,${0.05 + r() * 0.07})`;
        c.lineWidth = 2 + r() * 5;
        c.beginPath();
        c.ellipse(cx + (r() - 0.5) * bw * 0.2, h * (0.3 + r() * 0.4), bw * (0.12 + r() * 0.25), h * (0.1 + r() * 0.28), 0, 0, Math.PI * 2);
        c.stroke();
      }
      // rub line along each rib
      const g = c.createLinearGradient(px(RIB_X[i]) - 14, 0, px(RIB_X[i]) + 14, 0);
      g.addColorStop(0, 'rgba(50,40,30,0)'); g.addColorStop(0.5, 'rgba(50,40,30,0.16)'); g.addColorStop(1, 'rgba(50,40,30,0)');
      c.fillStyle = g; c.fillRect(px(RIB_X[i]) - 14, 0, 28, h);
    }
    // cooking soot above the grill
    const [gx, , gz] = LAYOUT.grill.center;
    const sg = c.createRadialGradient(px(gx), pz(gz), 20, px(gx), pz(gz), 520);
    sg.addColorStop(0, 'rgba(45,32,20,0.3)'); sg.addColorStop(0.5, 'rgba(45,32,20,0.13)'); sg.addColorStop(1, 'rgba(45,32,20,0)');
    c.fillStyle = sg; c.fillRect(0, 0, w, h);
    // fold creases from being packed away every night
    c.strokeStyle = 'rgba(255,255,255,0.1)'; c.lineWidth = 3;
    for (const f of [0.25, 0.5, 0.75]) { c.beginPath(); c.moveTo(0, h * f + 2); c.lineTo(w, h * f - 3); c.stroke(); }
    c.strokeStyle = 'rgba(30,20,10,0.1)'; c.lineWidth = 2;
    for (const f of [0.25, 0.5, 0.75]) { c.beginPath(); c.moveTo(0, h * f + 6); c.lineTo(w, h * f + 1); c.stroke(); }
    // hem all round
    c.strokeStyle = 'rgba(40,20,20,0.2)'; c.lineWidth = 10; c.strokeRect(22, 22, w - 44, h - 44);
  });
}

function valanceTexture() {
  return canvasTex(2048, 256, (c, w, h) => {
    drawStripes(c, w, h);
    grime(c, w, h, 23, 90, 80, 0.1);
    const g = c.createLinearGradient(0, h * 0.5, 0, h);
    g.addColorStop(0, 'rgba(40,28,18,0)'); g.addColorStop(1, 'rgba(40,28,18,0.2)');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    c.fillStyle = '#f1ead9'; c.fillRect(0, h - 26, w, 26);
    c.strokeStyle = 'rgba(90,70,50,0.55)'; c.lineWidth = 2; c.setLineDash([9, 6]);
    c.beginPath(); c.moveTo(0, h - 20); c.lineTo(w, h - 20); c.stroke();
    c.setLineDash([]);
    c.fillStyle = 'rgba(60,45,30,0.25)'; c.fillRect(0, h - 5, w, 5);
    c.fillStyle = 'rgba(30,15,10,0.22)'; c.fillRect(0, 0, w, 10);
  });
}

function chars(c, str, x, y, size, gap, fill, stroke, lw) {
  c.textAlign = 'left'; c.textBaseline = 'middle';
  for (const ch of str) {
    if (ch === ' ') { x += size * 0.45 + gap; continue; }
    if (stroke) { c.lineJoin = 'round'; c.lineWidth = lw; c.strokeStyle = stroke; c.strokeText(ch, x, y); }
    c.fillStyle = fill; c.fillText(ch, x, y);
    x += size + gap;
  }
  return x;
}

// Multiplies a backlight falloff over the artwork: brighter where the LED modules sit.
function backlight(c, w, h, spots, floor = 0.66) {
  const m = document.createElement('canvas'); m.width = w; m.height = h;
  const k = m.getContext('2d');
  const v = Math.round(floor * 255);
  k.fillStyle = `rgb(${v},${v - 6},${v - 18})`; k.fillRect(0, 0, w, h);
  k.globalCompositeOperation = 'lighter';
  for (const [x, y, r, a] of spots) {
    const g = k.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(255,250,235,${a})`); g.addColorStop(0.45, `rgba(255,248,230,${a * 0.45})`); g.addColorStop(1, 'rgba(255,245,225,0)');
    k.fillStyle = g; k.fillRect(x - r, y - r, r * 2, r * 2);
  }
  k.globalCompositeOperation = 'source-over';
  const e = Math.min(w, h) * 0.16;
  for (const [x0, y0, x1, y1] of [[0, 0, e, 0], [w, 0, w - e, 0], [0, 0, 0, e], [0, h, 0, h - e]]) {
    const g = k.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, 'rgba(0,0,0,0.42)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    k.fillStyle = g; k.fillRect(0, 0, w, h);
  }
  c.globalCompositeOperation = 'multiply';
  c.drawImage(m, 0, 0);
  c.globalCompositeOperation = 'source-over';
}

function mainSignTexture() {
  return canvasTex(4096, 420, (c, w, h) => {
    const bg = c.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#ffdc2e'); bg.addColorStop(1, '#ffc814');
    c.fillStyle = bg; c.fillRect(0, 0, w, h);

    c.fillStyle = '#d8232a';
    c.beginPath(); c.roundRect(34, 30, 300, h - 60, 26); c.fill();
    c.font = `900 150px ${HEI}`;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillStyle = '#fff6d8';
    c.fillText('脆', 184, h * 0.3); c.fillText('皮', 184, h * 0.71);

    const big = 330;
    c.font = `900 ${big}px ${HEI}`;
    c.save(); c.translate(10, 12);
    chars(c, '紅豆餅', 400, h / 2 + 6, big, 44, '#7d0f12', '#7d0f12', 30);
    c.restore();
    const xe = chars(c, '紅豆餅', 400, h / 2 + 6, big, 44, '#d8232a', '#ffffff', 30);
    chars(c, '紅豆餅', 400, h / 2 + 6, big, 44, '#d8232a', '#d8232a', 8);

    const rx = xe + 20, rw = w - rx - 44;
    c.fillStyle = '#d8232a';
    c.fillRect(rx, 38, 14, h - 76);
    const tx = rx + 60;
    c.font = `900 150px ${HEI}`;
    const e1 = chars(c, '古早味', tx, 116, 150, 26, '#1d2f86', '#ffffff', 14);
    chars(c, '古早味', tx, 116, 150, 26, '#1d2f86');
    c.fillStyle = '#d8232a'; c.beginPath(); c.arc(e1 + 30, 116, 20, 0, Math.PI * 2); c.fill();
    const e2 = chars(c, '現烤', e1 + 84, 116, 150, 26, '#d8232a', '#ffffff', 14);
    chars(c, '現烤', e1 + 84, 116, 150, 26, '#d8232a');
    // tagline pill filling the rest of the top row
    const pillX = e2 + 30, pillW = rx + rw - pillX;
    c.fillStyle = '#1d2f86'; c.beginPath(); c.roundRect(pillX, 52, pillW, 128, 64); c.fill();
    c.font = `800 86px ${HEI}`;
    const tag = '皮脆餡多・每日手工現做';
    const tgap = (pillW - 90 - tag.length * 86) / (tag.length - 1);
    chars(c, tag, pillX + 45, 118, 86, tgap, '#ffe65a');

    c.fillStyle = '#d8232a';
    c.beginPath(); c.roundRect(rx + 44, 220, rw - 44, 158, 22); c.fill();
    c.font = `800 118px ${HEI}`;
    const fl = ['紅豆', '奶油', '芋頭', '花生', '菜脯', '巧克力'];
    const total = fl.reduce((s, f) => s + f.length * 124, 0);
    const gap = (rw - 44 - 90 - total) / (fl.length - 1);
    let x = rx + 44 + 45;
    fl.forEach((f, i) => {
      x = chars(c, f, x, 302, 118, 6, i % 2 ? '#ffe65a' : '#ffffff');
      if (i < fl.length - 1) {
        c.fillStyle = '#ffd21f'; c.beginPath(); c.arc(x + gap / 2 - 3, 302, 9, 0, Math.PI * 2); c.fill();
      }
      x += gap;
    });

    grime(c, w, h, 41, 60, 120, 0.05);
    const spots = [];
    for (let i = 0; i < 11; i++) spots.push([w * (i + 0.5) / 11 + ((i * 37) % 23) - 11, h * 0.5, 330, i === 6 ? 0.2 : 0.42]);
    backlight(c, w, h, spots, 0.62);
  });
}

function postSignTexture() {
  return canvasTex(512, 2048, (c, w, h) => {
    c.fillStyle = '#d8232a'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#ffd21f'; c.lineWidth = 14; c.strokeRect(30, 30, w - 60, h - 60);
    c.font = `900 330px ${HEI}`;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    const txt = '現烤紅豆餅';
    [...txt].forEach((ch, i) => {
      const y = 250 + i * 386;
      c.lineJoin = 'round'; c.lineWidth = 20; c.strokeStyle = '#7d0f12'; c.strokeText(ch, w / 2 + 6, y + 8);
      c.fillStyle = i < 2 ? '#ffffff' : '#ffd21f'; c.fillText(ch, w / 2, y);
    });
    backlight(c, w, h, [[w / 2, h * 0.14, 420, 0.4], [w / 2, h * 0.38, 420, 0.42], [w / 2, h * 0.62, 420, 0.4], [w / 2, h * 0.86, 420, 0.42]], 0.62);
  });
}

function marker(c, str, x, y, size, color, rot, r) {
  c.save(); c.translate(x, y); c.rotate(rot);
  c.font = `bold ${size}px ${KAI}`;
  c.textAlign = 'left'; c.textBaseline = 'middle';
  let cx = 0;
  for (const ch of str) {
    if (ch === ' ') { cx += size * 0.3; continue; }
    const narrow = /[0-9]/.test(ch);
    const dy = (r() - 0.5) * size * 0.08, rr = (r() - 0.5) * 0.07, sc = 0.94 + r() * 0.12;
    c.save(); c.translate(cx, dy); c.rotate(rr); c.scale(sc, sc);
    c.lineJoin = 'round'; c.lineCap = 'round';
    c.globalAlpha = 0.9; c.strokeStyle = color; c.lineWidth = size * 0.055; c.strokeText(ch, 0, 0);
    c.fillStyle = color; c.fillText(ch, 0, 0);
    c.globalAlpha = 0.35; c.fillText(ch, size * 0.012, size * 0.01);
    c.restore();
    cx += size * (narrow ? 0.56 : 1.0) * sc;
  }
  c.restore();
}

function priceBoardTexture() {
  return canvasTex(1024, 740, (c, w, h) => {
    c.fillStyle = '#f6f6f1'; c.fillRect(0, 0, w, h);
    const r = rng(77);
    // ghosting from old wiped-off prices
    for (let i = 0; i < 26; i++) {
      c.strokeStyle = `rgba(${r() < 0.5 ? '60,70,120' : '90,90,90'},${0.025 + r() * 0.04})`;
      c.lineWidth = 30 + r() * 60; c.lineCap = 'round';
      const y = r() * h, x = r() * w * 0.6;
      c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + 200, y + (r() - 0.5) * 80, x + 300 + r() * 300, y + (r() - 0.5) * 60); c.stroke();
    }
    marker(c, '紅豆餅', 300, 104, 132, '#18181c', -0.02, r);
    c.strokeStyle = '#c8202a'; c.lineWidth = 9; c.lineCap = 'round';
    c.beginPath(); c.moveTo(270, 184); c.quadraticCurveTo(520, 198, 770, 176); c.stroke();
    marker(c, '每個 15 元', 120, 330, 196, '#1c3fa8', -0.035, r);
    marker(c, '10 個 140 元', 84, 548, 172, '#c8202a', 0.02, r);
    marker(c, '紅豆 奶油 芋頭 花生 菜脯 巧克力', 76, 682, 54, '#18181c', -0.008, r);
    grime(c, w, h, 9, 40, 90, 0.05);
  });
}

function bagTexture() {
  return canvasTex(256, 256, (c, w, h) => {
    c.fillStyle = '#f4eeee'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#d9333c';
    for (let x = 0; x < w; x += 32) c.fillRect(x, 0, 14, h);
    c.fillStyle = 'rgba(255,255,255,0.18)';
    for (let y = 0; y < h; y += 16) c.fillRect(0, y, w, 2);
  });
}

function stripTexture() {
  return canvasTex(128, 640, (c, w, h) => {
    c.fillStyle = '#ecebe4'; c.fillRect(0, 0, w, h);
    c.strokeStyle = 'rgba(0,0,0,0.18)'; c.lineWidth = 2; c.strokeRect(6, 6, w - 12, h - 12);
    for (let i = 0; i < 4; i++) {
      const y = 190 + i * 112;
      c.fillStyle = '#dedcd3'; c.beginPath(); c.roundRect(22, y - 44, w - 44, 88, 10); c.fill();
      c.strokeStyle = 'rgba(0,0,0,0.25)'; c.stroke();
      c.fillStyle = '#16161a';
      c.fillRect(44, y - 22, 7, 30); c.fillRect(77, y - 22, 7, 30);
      c.beginPath(); c.arc(64, y + 26, 6, 0, Math.PI * 2); c.fill();
    }
    c.fillStyle = '#55555a'; c.font = 'bold 15px sans-serif'; c.textAlign = 'center';
    c.fillText('15A 125V', w / 2, 610);
    grime(c, w, h, 3, 14, 50, 0.12);
  });
}

// ---------- builder ----------

export function buildCanopy(ctx) {
  const { M } = ctx;
  const group = new THREE.Group();
  group.name = 'canopy';
  const yTop = LAYOUT.counter.y;

  const bins = { steel: [], tube: [], alu: [], black: [], white: [], ceramic: [], rope: [] };

  // ----- frame -----
  const beamY = PZ.map((z) => ribY(z) - RIB_R - 0.0125);
  const flangeBolts = [];
  for (const [ix, x] of PX.entries()) for (const [iz, z] of PZ.entries()) {
    bins.steel.push(bar([x, yTop + 0.004, z], [x, beamY[iz] + 0.0125, z], POST, POST, 0.0035));
    bins.steel.push(box(0.074, 0.006, 0.074, x, yTop + 0.003, z, 0.002));
    for (const dx of [-1, 1]) for (const dz of [-1, 1]) flangeBolts.push(mtx(x + dx * 0.027, yTop + 0.008, z + dz * 0.027, 0, (ix + iz * 2 + dx) * 0.6));
    // weld fillet collar at the foot
    bins.steel.push(box(POST + 0.008, 0.005, POST + 0.008, x, yTop + 0.0085, z, 0.002));

    const sx = ix ? -1 : 1, sz = iz ? -1 : 1;
    bins.steel.push(bar([x + sx * 0.012, beamY[iz] - 0.24, z], [x + sx * 0.25, beamY[iz] - 0.014, z], 0.018, 0.018, 0.0025));
    bins.steel.push(bar([x, beamY[iz] - 0.24, z + sz * 0.012], [x, ribY(z + sz * 0.24) - RIB_R - 0.01, z + sz * 0.24], 0.018, 0.018, 0.0025));
    // strut carrying the overhang
    const reach = iz ? 0.19 : 0.27;
    bins.steel.push(bar([x, beamY[iz] - 0.2, z - sz * 0.012], [x, ribY(z - sz * reach) - RIB_R - 0.008, z - sz * reach], 0.018, 0.018, 0.0025));
    bins.steel.push(bar([x - sx * 0.012, beamY[iz] - 0.2, z], [x - sx * 0.2, beamY[iz] - 0.014, z], 0.018, 0.018, 0.0025));
  }
  for (const [iz, z] of PZ.entries()) bins.steel.push(bar([XR[0] + 0.004, beamY[iz], z], [XR[1] - 0.004, beamY[iz], z], 0.025, 0.025, 0.003));

  const ribTies = [];
  for (const x of RIB_X) {
    const pts = [];
    for (let i = 0; i <= 28; i++) { const z = ZR[0] + (ZR[1] - ZR[0]) * i / 28; pts.push([x, ribY(z), z]); }
    bins.tube.push(tube(pts, RIB_R, 56, 12));
    for (let k = 0; k < 6; k++) {
      const z = ZR[0] + (ZR[1] - ZR[0]) * (k + 0.5 + 0.2 * Math.sin(k * 3 + x * 5)) / 6;
      const slope = -2 * RISE * (z - ZC) / (HZ * HZ);
      ribTies.push(mtx(x, ribY(z) + 0.001, z, -Math.atan(slope), 0, 0.3 * Math.sin(k + x)));
    }
  }
  for (const z of ZR) bins.tube.push(at(new THREE.CylinderGeometry(RIB_R, RIB_R, XR[1] - XR[0], 12), (XR[0] + XR[1]) / 2, Y0, z, 0, 0, Math.PI / 2));
  bins.tube.push(at(new THREE.CylinderGeometry(RIB_R, RIB_R, XR[1] - XR[0], 12), (XR[0] + XR[1]) / 2, ribY(ZC) - RIB_R * 2, ZC, 0, 0, Math.PI / 2));
  for (const x of XR) for (const z of ZR) bins.tube.push(at(new THREE.SphereGeometry(RIB_R * 1.12, 12, 8), x, Y0, z));

  // hanging rail, vendor side of centre
  bins.steel.push(at(new THREE.CylinderGeometry(0.0095, 0.0095, PX[1] - PX[0] + 0.04, 14), (PX[0] + PX[1]) / 2, RAIL_Y, RAIL_Z, 0, 0, Math.PI / 2));
  for (const x of [PX[0] - 0.02, PX[1] + 0.02]) bins.black.push(at(new THREE.CylinderGeometry(0.0105, 0.0105, 0.012, 14), x, RAIL_Y, RAIL_Z, 0, 0, Math.PI / 2));
  for (let i = 1; i <= 5; i++) {
    const x = RIB_X[i];
    bins.steel.push(bar([x, RAIL_Y + 0.006, RAIL_Z], [x, ribY(RAIL_Z) - RIB_R + 0.002, RAIL_Z], 0.016, 0.016, 0.002));
  }
  // S-hooks left on the rail
  for (const x of [-0.56, 0.16, 0.52]) {
    bins.steel.push(tube([[x, RAIL_Y - 0.004, RAIL_Z + 0.011], [x, RAIL_Y + 0.012, RAIL_Z + 0.004], [x, RAIL_Y + 0.011, RAIL_Z - 0.008], [x, RAIL_Y - 0.012, RAIL_Z - 0.011],
      [x, RAIL_Y - 0.04, RAIL_Z - 0.004], [x, RAIL_Y - 0.062, RAIL_Z + 0.004], [x, RAIL_Y - 0.068, RAIL_Z + 0.016], [x, RAIL_Y - 0.056, RAIL_Z + 0.024]], 0.002, 28, 6));
  }

  // ----- tarp roof -----
  const edgeSteps = [0, 0.002, 0.005, 0.009, 0.013, 0.02];
  const samples = (lo, hi, step, must = []) => {
    const set = new Set();
    for (const e of edgeSteps) { set.add(+(lo + e).toFixed(5)); set.add(+(hi - e).toFixed(5)); }
    for (const m of must) set.add(+m.toFixed(5));
    const stops = [lo + 0.02, ...must.filter((m) => m > lo + 0.02 && m < hi - 0.02), hi - 0.02];
    for (let i = 0; i < stops.length - 1; i++) {
      const n = Math.max(1, Math.round((stops[i + 1] - stops[i]) / step));
      for (let k = 0; k <= n; k++) set.add(+(stops[i] + (stops[i + 1] - stops[i]) * k / n).toFixed(5));
    }
    return [...set].sort((a, b) => a - b);
  };
  const xs = samples(XO[0], XO[1], 0.016, RIB_X), zs = samples(ZO[0], ZO[1], 0.02);
  const roofGeo = new THREE.BufferGeometry();
  {
    const pos = [], uv = [], idx = [];
    for (const z of zs) for (const x of xs) {
      pos.push(x, clothY(x, z), z);
      uv.push((x - XO[0]) / (XO[1] - XO[0]), 1 - (z - ZO[0]) / (ZO[1] - ZO[0]));
    }
    const nx = xs.length;
    for (let j = 0; j < zs.length - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    roofGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    roofGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    roofGeo.setIndex(idx);
    roofGeo.computeVertexNormals();
  }
  const clothMat = (map, repU, repV) => {
    const m = pbr(['tarp_woven', 'canvas_fabric'], { repeat: 1, roughness: 0.62, metalness: 0, normalScale: 0.45, side: THREE.DoubleSide });
    for (const k of ['normalMap', 'roughnessMap', 'aoMap']) if (m[k]) m[k].repeat.set(repU, repV);
    m.aoMap = null;
    m.map = map;
    m.color.set(0xffffff);
    // stands in for lamp light soaking through the thin PVC weave
    m.emissive = new THREE.Color(0xffb27a); m.emissiveMap = map; m.emissiveIntensity = 0.16;
    return dye('awning', m, { grade: `(p.x - ${XO[0].toFixed(4)}) / ${(XO[1] - XO[0]).toFixed(4)}`, cross: 'p.z - p.y' });
  };
  const roofTex = roofTexture();
  const roof = new THREE.Mesh(roofGeo, clothMat(roofTex, 90, 58));
  roof.castShadow = true; roof.receiveShadow = true;
  group.add(roof);

  // ----- scalloped valance -----
  const VROWS = 9, VSTEP = 0.0125;
  const vPos = [], vUv = [], vIdx = [], vMeta = [];
  const side = (ax, az, bx, bz, nx, nz, scallops, phase) => {
    const len = Math.hypot(bx - ax, bz - az), n = Math.round(len / VSTEP), base = vPos.length / 3;
    for (let i = 0; i <= n; i++) {
      const s = i / n, x = ax + (bx - ax) * s, z = az + (bz - az) * s;
      const top = clothY(x, z);
      const f = (s * scallops) % 1;
      const depth = 0.128 + 0.07 * Math.pow(Math.sin(Math.PI * (i === n ? 0 : f)), 0.6);
      const corner = Math.min(s, 1 - s) * len;
      for (let j = 0; j < VROWS; j++) {
        const r = j / (VROWS - 1);
        const still = 0.003 * r + 0.007 * r * Math.sin(s * len * 16.8 + phase) * Math.min(1, corner / 0.06);
        vPos.push(x + nx * still, top - depth * r, z + nz * still);
        vUv.push((x - XO[0]) / (XO[1] - XO[0]), 1 - r);
        vMeta.push(nx, nz, r * r * Math.min(1, corner / 0.1), s * len * 3.1 + phase);
      }
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < VROWS - 1; j++) {
      const a = base + i * VROWS + j, b = a + VROWS;
      vIdx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  };
  side(XO[0], ZO[0], XO[1], ZO[0], 0, -1, 12, 0.4);
  side(XO[1], ZO[0], XO[1], ZO[1], 1, 0, 8, 1.9);
  side(XO[1], ZO[1], XO[0], ZO[1], 0, 1, 12, 3.1);
  side(XO[0], ZO[1], XO[0], ZO[0], -1, 0, 8, 4.4);
  const valGeo = new THREE.BufferGeometry();
  valGeo.setAttribute('position', new THREE.Float32BufferAttribute(vPos, 3));
  valGeo.setAttribute('uv', new THREE.Float32BufferAttribute(vUv, 2));
  valGeo.setIndex(vIdx);
  valGeo.computeVertexNormals();
  const valBase = Float32Array.from(vPos);
  const valance = new THREE.Mesh(valGeo, clothMat(valanceTexture(), 90, 8));
  valance.castShadow = true; valance.receiveShadow = true;
  valance.userData.ambientMotion = true;
  group.add(valance);

  // ----- eyelets, ties -----
  const eyelets = [], ties = [], toggles = [];
  const edgeTie = (x, z, alongX, inward) => {
    const ex = alongX ? x : x + inward * 0.034, ez = alongX ? z + inward * 0.034 : z;
    eyelets.push(mtx(ex, clothY(ex, ez) - 0.0005, ez, Math.PI / 2));
    const cx = alongX ? x : x + inward * 0.012, cz = alongX ? z + inward * 0.012 : z;
    const lean = 0.25 * Math.sin(x * 9 + z * 13);
    ties.push(mtx(cx, ribY(z) - 0.002, cz, 0, alongX ? Math.PI / 2 + lean : lean));
    toggles.push(mtx(ex + (alongX ? 0.004 : 0), clothY(ex, ez) - 0.024, ez + (alongX ? 0 : 0.004)));
  };
  for (const [k, z] of ZR.entries()) for (let i = 0; i < 10; i++) edgeTie(XR[0] + 0.11 + (XR[1] - XR[0] - 0.22) * i / 9, z, true, k ? -1 : 1);
  for (const [k, x] of XR.entries()) for (let i = 0; i < 6; i++) edgeTie(x, ZR[0] + 0.13 + (ZR[1] - ZR[0] - 0.26) * i / 5, false, k ? -1 : 1);

  const ropeMat = M.plastic(0xe6e1d2, 0.85);
  group.add(instanced(new THREE.TorusGeometry(0.0062, 0.0017, 6, 16), M.brass, eyelets));
  group.add(instanced(new THREE.TorusGeometry(0.0205, 0.0022, 6, 20), ropeMat, ties));
  group.add(instanced(new THREE.SphereGeometry(0.0085, 10, 8), M.plastic(0x1e1e22, 0.5), toggles));
  const strapMat = M.plastic(0xd9d2c0, 0.9);
  group.add(instanced(new THREE.TorusGeometry(RIB_R + 0.0022, 0.0028, 5, 16), strapMat, ribTies));
  const boltGeo = new THREE.CylinderGeometry(0.0058, 0.0058, 0.005, 6);
  group.add(instanced(boltGeo, M.chrome, flangeBolts));

  // ----- main sign light box -----
  const sg = { x0: PX[0] + 0.009, x1: PX[1] - 0.009, y0: 1.69, y1: 1.89, zb: PZ[0] - POST / 2 - 0.01, d: 0.07 };
  const sw = sg.x1 - sg.x0, sh = sg.y1 - sg.y0, sx = (sg.x0 + sg.x1) / 2, sy = (sg.y0 + sg.y1) / 2, zf = sg.zb - sg.d;
  bins.alu.push(box(sw, sh, sg.d, sx, sy, sg.zb - sg.d / 2, 0.004));
  const fr = 0.016;
  bins.alu.push(box(sw + 0.004, fr, 0.01, sx, sg.y1 - fr / 2, zf - 0.002, 0.002));
  bins.alu.push(box(sw + 0.004, fr, 0.01, sx, sg.y0 + fr / 2, zf - 0.002, 0.002));
  bins.alu.push(box(fr, sh, 0.01, sg.x0 + fr / 2, sy, zf - 0.002, 0.002));
  bins.alu.push(box(fr, sh, 0.01, sg.x1 - fr / 2, sy, zf - 0.002, 0.002));
  const screws = [];
  for (let i = 0; i <= 8; i++) for (const y of [sg.y1 - fr / 2, sg.y0 + fr / 2]) screws.push(mtx(sg.x0 + fr / 2 + (sw - fr) * i / 8, y, zf - 0.0072, Math.PI / 2, 0, i * 0.9));
  for (const x of [sg.x0 + fr / 2, sg.x1 - fr / 2]) screws.push(mtx(x, sy, zf - 0.0072, Math.PI / 2, 0, 0.4));
  // back panel rivets, seen from the vendor side
  for (let i = 0; i <= 10; i++) for (const y of [sg.y1 - 0.012, sg.y0 + 0.012]) screws.push(mtx(sg.x0 + 0.05 + (sw - 0.1) * i / 10, y, sg.zb + 0.0008, Math.PI / 2));
  for (const x of PX) {
    for (const y of [sg.y0 + 0.035, sg.y1 - 0.035]) {
      bins.steel.push(box(0.05, 0.03, 0.01, x, y, sg.zb + 0.005, 0.0015));
      screws.push(mtx(x + 0.018, y, PZ[0] - POST / 2 - 0.0005, Math.PI / 2), mtx(x - 0.018, y, PZ[0] - POST / 2 - 0.0005, Math.PI / 2));
    }
  }
  const signTex = mainSignTexture();
  const signMat = new THREE.MeshPhysicalMaterial({
    map: signTex, emissiveMap: signTex, emissive: 0xffffff, emissiveIntensity: 1.25, color: 0x8a8a8a,
    roughness: 0.42, metalness: 0, clearcoat: 0.25, clearcoatRoughness: 0.45,
  });
  const face = new THREE.Mesh(new THREE.PlaneGeometry(sw - fr * 1.2, sh - fr * 1.2), signMat);
  face.position.set(sx, sy, zf - 0.0012); face.rotation.y = Math.PI;
  group.add(face);

  // warm LED strip in a channel under the sign
  const ledY = sg.y0 - 0.006, ledZ = sg.zb - sg.d * 0.5;
  bins.alu.push(box(sw - 0.06, 0.009, 0.018, sx, ledY, ledZ, 0.002));
  const ledMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.72, 0.4).multiplyScalar(3.2) });
  const led = new THREE.Mesh(new THREE.BoxGeometry(sw - 0.08, 0.002, 0.011), ledMat);
  led.position.set(sx, ledY - 0.005, ledZ);
  group.add(led);
  const ledDots = [];
  for (let x = sg.x0 + 0.05; x < sg.x1 - 0.045; x += 0.0167) ledDots.push(mtx(x, ledY - 0.0062, ledZ));
  group.add(instanced(new THREE.BoxGeometry(0.005, 0.0015, 0.005), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.8, 0.5).multiplyScalar(9) }), ledDots));

  // ----- vertical post sign -----
  const vs = { w: 0.17, h: 0.62, d: 0.06, x: PX[1] + POST / 2 + 0.03 + 0.085, y: 1.52, z: PZ[0] };
  bins.alu.push(box(vs.w, vs.h, vs.d, vs.x, vs.y, vs.z, 0.004));
  for (const y of [vs.y + vs.h / 2 - 0.07, vs.y - vs.h / 2 + 0.07]) {
    bins.steel.push(box(0.036, 0.022, 0.022, PX[1] + POST / 2 + 0.016, y, vs.z, 0.002));
    bins.steel.push(box(0.004, 0.05, 0.04, PX[1] + POST / 2 + 0.002, y, vs.z, 0.001));
  }
  const postTex = postSignTexture();
  const postMat = signMat.clone(); postMat.map = postTex; postMat.emissiveMap = postTex; postMat.emissiveIntensity = 1.1;
  for (const s of [-1, 1]) {
    const f = new THREE.Mesh(new THREE.PlaneGeometry(vs.w - 0.022, vs.h - 0.022), postMat);
    f.position.set(vs.x, vs.y, vs.z + s * (vs.d / 2 + 0.0012)); if (s < 0) f.rotation.y = Math.PI;
    group.add(f);
    const zf2 = vs.z + s * (vs.d / 2 + 0.002);
    bins.alu.push(box(vs.w + 0.003, 0.012, 0.007, vs.x, vs.y + vs.h / 2 - 0.006, zf2, 0.002));
    bins.alu.push(box(vs.w + 0.003, 0.012, 0.007, vs.x, vs.y - vs.h / 2 + 0.006, zf2, 0.002));
    bins.alu.push(box(0.012, vs.h, 0.007, vs.x - vs.w / 2 + 0.006, vs.y, zf2, 0.002));
    bins.alu.push(box(0.012, vs.h, 0.007, vs.x + vs.w / 2 - 0.006, vs.y, zf2, 0.002));
    for (const dx of [-1, 1]) for (const dy of [-1, 0, 1]) {
      screws.push(mtx(vs.x + dx * (vs.w / 2 - 0.006), vs.y + dy * (vs.h / 2 - 0.02), zf2 + s * 0.0038, Math.PI / 2));
    }
  }
  group.add(instanced(new THREE.CylinderGeometry(0.0036, 0.0036, 0.002, 10), M.chrome, screws));

  // ----- price board (reads from both sides) -----
  const own = { alu: [], black: [], white: [], rope: [], steel: [] }, board = new THREE.Group();
  const pb = { w: 0.36, h: 0.26, x: -0.63, y: 1.86, z: PZ[1] };
  const beamBot = beamY[1] - 0.0125;
  own.white.push(box(pb.w, pb.h, 0.008, pb.x, pb.y, pb.z, 0.002));
  for (const s of [-1, 1]) {
    own.alu.push(box(pb.w + 0.008, 0.012, 0.014, pb.x, pb.y + s * (pb.h / 2), pb.z, 0.003));
    own.alu.push(box(0.012, pb.h + 0.008, 0.014, pb.x + s * (pb.w / 2), pb.y, pb.z, 0.003));
    const hx = pb.x + s * (pb.w / 2 - 0.04);
    own.rope.push(tube([[hx, pb.y + pb.h / 2 + 0.004, pb.z], [hx + s * 0.003, (pb.y + pb.h / 2 + beamBot) / 2, pb.z + 0.002], [hx, beamBot + 0.001, pb.z]], 0.0015, 10, 6));
    own.rope.push(at(new THREE.TorusGeometry(0.0155, 0.0015, 5, 14), hx, beamY[1], pb.z, 0, Math.PI / 2, 0));
    own.steel.push(at(new THREE.TorusGeometry(0.006, 0.0012, 5, 12), hx, pb.y + pb.h / 2 + 0.008, pb.z, 0, Math.PI / 2, 0));
  }
  const boardTex = priceBoardTexture();
  const boardMat = new THREE.MeshPhysicalMaterial({ map: boardTex, color: 0x858583, roughness: 0.7 });
  const boardMatBack = boardMat.clone();
  boardMatBack.color.set(0xffffff); boardMatBack.emissive.set(0xffe2c0); boardMatBack.emissiveMap = boardTex; boardMatBack.emissiveIntensity = 0.22;
  for (const s of [-1, 1]) {
    // the vendor-facing side has its back to the bulbs; a faint glow keeps the writing legible
    const mat = s > 0 ? boardMatBack : boardMat;
    const f = new THREE.Mesh(new THREE.PlaneGeometry(pb.w - 0.008, pb.h - 0.008), mat);
    f.position.set(pb.x, pb.y, pb.z + s * 0.0045); if (s < 0) f.rotation.y = Math.PI;
    f.receiveShadow = true;
    board.add(f);
  }
  // marker pen on a string
  own.rope.push(tube([[pb.x + pb.w / 2, pb.y - pb.h / 2, pb.z + 0.006], [pb.x + pb.w / 2 + 0.012, pb.y - pb.h / 2 - 0.05, pb.z + 0.008], [pb.x + pb.w / 2 + 0.006, pb.y - pb.h / 2 - 0.1, pb.z + 0.006]], 0.0009, 12, 5));
  own.black.push(at(new THREE.CylinderGeometry(0.0075, 0.007, 0.11, 12), pb.x + pb.w / 2 + 0.006, pb.y - pb.h / 2 - 0.155, pb.z + 0.006));
  own.white.push(at(new THREE.CylinderGeometry(0.0078, 0.0078, 0.03, 12), pb.x + pb.w / 2 + 0.006, pb.y - pb.h / 2 - 0.115, pb.z + 0.006));

  // ----- roll of plastic bags -----
  const br = { x: 0.5, y: 1.93, z: PZ[1], len: 0.24, r: 0.047 };
  const bagTex = bagTexture(); bagTex.wrapS = bagTex.wrapT = THREE.RepeatWrapping; bagTex.repeat.set(5, 1);
  const bagMat = new THREE.MeshPhysicalMaterial({ map: bagTex, roughness: 0.32, clearcoat: 0.5, clearcoatRoughness: 0.35, side: THREE.DoubleSide, transparent: true, opacity: 0.94 });
  const rollPts = [[0, 0], [0.012, 0], [0.012, 0.002], [br.r - 0.004, 0.002], [br.r, 0.008]];
  for (let i = 1; i < 12; i++) rollPts.push([br.r + 0.0012 * Math.sin(i * 2.1), 0.008 + (br.len - 0.016) * i / 12]);
  rollPts.push([br.r, br.len - 0.008], [br.r - 0.004, br.len - 0.002], [0.012, br.len - 0.002], [0.012, br.len], [0, br.len]);
  const roll = new THREE.Mesh(at(lathe(rollPts, 36), br.x - br.len / 2, br.y, br.z, 0, 0, -Math.PI / 2), bagMat);
  roll.castShadow = true; roll.receiveShadow = true;
  group.add(roll);
  // loose end peeling off the roll toward the vendor
  {
    const nu = 10, nv = 14, pos = [], uv = [], idx = [];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const u = i / nu, v = j / nv, a = Math.min(v / 0.25, 1) * 1.15;
      const drop = Math.max(0, v - 0.25) * 0.1;
      const x = br.x - br.len / 2 + 0.006 + (br.len - 0.012) * u + 0.004 * v * Math.sin(u * 7);
      const y = br.y + (br.r + 0.0015) * Math.cos(a) - drop;
      const z = br.z + (br.r + 0.0015) * Math.sin(a) + 0.006 * Math.sin(v * 9 + u * 5) * v;
      pos.push(x, y, z); uv.push(u, v * 0.6);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + nu + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    const tail = new THREE.Mesh(g, bagMat);
    tail.castShadow = true;
    group.add(tail);
  }
  // wire hanger through the core
  bins.steel.push(tube([[br.x - br.len / 2 - 0.014, beamBot - 0.002, br.z], [br.x - br.len / 2 - 0.016, br.y + 0.06, br.z], [br.x - br.len / 2 - 0.016, br.y + 0.004, br.z], [br.x - br.len / 2 - 0.006, br.y, br.z],
    [br.x, br.y - 0.002, br.z], [br.x + br.len / 2 + 0.006, br.y, br.z], [br.x + br.len / 2 + 0.016, br.y + 0.004, br.z], [br.x + br.len / 2 + 0.016, br.y + 0.06, br.z], [br.x + br.len / 2 + 0.014, beamBot - 0.002, br.z]], 0.0021, 60, 6, 0.2));
  for (const s of [-1, 1]) bins.steel.push(at(new THREE.TorusGeometry(0.0155, 0.0021, 5, 14), br.x + s * (br.len / 2 + 0.014), beamY[1], br.z, 0, Math.PI / 2, 0));

  // ----- lamps -----
  const bulbs = [];
  const swingers = [];
  const glassPts = [[0, -0.03]];
  for (let i = 1; i <= 16; i++) { const a = -Math.PI / 2 + (i / 16) * (Math.PI * 0.72); glassPts.push([0.03 * Math.cos(a), 0.03 * Math.sin(a)]); }
  glassPts.push([0.0215, 0.027], [0.017, 0.038], [0.0142, 0.048], [0.0136, 0.056]);
  const glassGeo = lathe(glassPts, 32);
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xfff1dc, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.3, depthWrite: false,
    emissive: 0xff9a3c, emissiveIntensity: 0.9, envMapIntensity: 1.6, clearcoat: 1, side: THREE.DoubleSide,
  });
  const coreMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.66, 0.3).multiplyScalar(2.6), transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
  const filMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.74, 0.36).multiplyScalar(26) });
  const filGeos = [];
  for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 2 + 0.4;
    const g = new THREE.CylinderGeometry(0.0011, 0.0011, 0.034, 6);
    g.rotateZ(k % 2 ? 0.22 : -0.22);
    g.translate(0.0075, 0.002, 0);
    g.rotateY(a);
    filGeos.push(g);
  }
  const filGeo = mergeGeometries(filGeos);
  const coreGeo = new THREE.SphereGeometry(0.015, 16, 12); coreGeo.scale(1, 1.35, 1);
  const stemGeo = mergeGeometries([
    lathe([[0, 0.024], [0.002, 0.024], [0.003, 0.034], [0.0055, 0.046], [0.008, 0.055]], 10),
    at(new THREE.CylinderGeometry(0.0005, 0.0005, 0.05, 4), 0.004, 0.022, 0),
    at(new THREE.CylinderGeometry(0.0005, 0.0005, 0.05, 4), -0.004, 0.022, 0),
  ]);
  const stemMat = new THREE.MeshStandardMaterial({ color: 0xd8c8a8, roughness: 0.15, metalness: 0.2, transparent: true, opacity: 0.7 });
  // E27 screw shell, ceramic socket, strain-relief and cord share one mesh per material
  const shellPts = [[0.0136, 0.054]];
  for (let i = 0; i < 9; i++) shellPts.push([0.0133 + (i % 2 ? 0.0009 : -0.0004), 0.056 + i * 0.0028]);
  const shellGeo = lathe(shellPts, 20);
  const sockGeo = lathe([[0.0145, 0.059], [0.0222, 0.0585], [0.0232, 0.061], [0.0232, 0.068], [0.0212, 0.07], [0.0212, 0.104], [0.0222, 0.106], [0.0222, 0.112], [0.019, 0.118], [0.009, 0.121], [0.0065, 0.121]], 28);
  const cordLen = RAIL_Y - BULB_Y;
  const sockMat = M.plastic(0xeeeae0, 0.3);
  const shellMat = M.chrome.clone(); shellMat.roughness = 0.32; shellMat.color.set(0xc9c4b4);
  const cordGeoFor = (i) => mergeGeometries([
    at(new THREE.CylinderGeometry(0.006, 0.0068, 0.014, 10), 0, 0.127, 0),
    tube([[0, 0.132, 0], [0.0015 * Math.sin(i * 2), 0.132 + (cordLen - 0.145) * 0.5, 0.0012 * Math.cos(i * 3)], [0, cordLen - 0.014, 0]], 0.0031, 10, 8),
    at(new THREE.TorusGeometry(0.0128, 0.0031, 6, 16), 0, cordLen, 0, 0, Math.PI / 2 + 0.25, 0),
    at(new THREE.TorusGeometry(0.0128, 0.0031, 6, 16), 0.0065, cordLen, 0, 0, Math.PI / 2 - 0.2, 0),
    at(new THREE.SphereGeometry(0.0062, 8, 6), 0.002, cordLen - 0.016, 0.002),
  ]);
  BULB_X.forEach((x, i) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, RAIL_Y, RAIL_Z);
    pivot.userData.ambientMotion = true;
    const drop = new THREE.Group();
    drop.position.y = -cordLen;
    drop.rotation.y = i * 1.3;
    pivot.add(drop);
    const mk = (geo, mat, order = 0, shadow = true) => {
      const m = new THREE.Mesh(geo, mat);
      m.renderOrder = order; m.castShadow = shadow; m.receiveShadow = shadow;
      drop.add(m); return m;
    };
    mk(sockGeo, sockMat); mk(shellGeo, shellMat); mk(cordGeoFor(i), M.blackPlastic);
    mk(stemGeo, stemMat, 0, false); mk(filGeo, filMat, 0, false);
    mk(coreGeo, coreMat, 2, false); mk(glassGeo, glassMat, 3, false);
    group.add(pivot);
    swingers.push(pivot);
    bulbs.push(new THREE.Vector3(x, BULB_Y, RAIL_Z));
  });

  // ----- wiring -----
  const railCable = [];
  const xa = BULB_X[0] - 0.03, xb = PX[1] - 0.03;
  const nSeg = 34;
  for (let i = 0; i <= nSeg; i++) {
    const x = xa + (xb - xa) * i / nSeg;
    railCable.push([x, RAIL_Y + 0.0128 - 0.004 * Math.abs(Math.sin(i * 0.9)), RAIL_Z + 0.003 * Math.sin(i * 1.7)]);
  }
  const postZf = PZ[1] + POST / 2;
  const stripTop = 1.74, stripH = 0.27;
  railCable.push([PX[1] - 0.012, RAIL_Y + 0.02, RAIL_Z + 0.03], [PX[1] - 0.02, beamY[1] - 0.03, PZ[1] - 0.03], [PX[1] - 0.024, beamY[1] - 0.045, postZf + 0.006],
    [PX[1] - 0.008, beamY[1] - 0.12, postZf + 0.0042], [PX[1] - 0.007, 1.9, postZf + 0.0042], [PX[1] - 0.007, stripTop + 0.03, postZf + 0.006],
    [PX[1] - 0.009, stripTop - 0.03, postZf + 0.034], [PX[1] - 0.006, stripTop - 0.085, postZf + 0.05], [PX[1], stripTop - 0.118, postZf + 0.046]);
  bins.black.push(tube(railCable, 0.0036, 220, 7));

  // sign feed: along the end rib, round the beam, down the same post
  const signCable = [[sg.x1 - 0.05, sg.y1 - 0.03, sg.zb + 0.003], [sg.x1 - 0.03, sg.y1 + 0.02, sg.zb + 0.012], [PX[1] - 0.022, sg.y1 + 0.09, PZ[0] + 0.012], [PX[1] - 0.019, beamY[0] - 0.04, PZ[0] + 0.02]];
  for (let i = 0; i <= 12; i++) { const z = PZ[0] + 0.06 + (PZ[1] - PZ[0] - 0.12) * i / 12; signCable.push([PX[1] - 0.0135, ribY(z) - 0.006 - 0.005 * Math.abs(Math.sin(i * 1.3)), z]); }
  signCable.push([PX[1] - 0.022, beamY[1] - 0.04, PZ[1] - 0.012], [PX[1] - 0.026, beamY[1] - 0.06, postZf + 0.008], [PX[1] + 0.007, beamY[1] - 0.14, postZf + 0.0042],
    [PX[1] + 0.007, 1.9, postZf + 0.0042], [PX[1] + 0.008, stripTop + 0.03, postZf + 0.007], [PX[1] + 0.012, stripTop - 0.1, postZf + 0.04], [PX[1] + 0.006, stripTop - 0.19, postZf + 0.052], [PX[1], stripTop - 0.23, postZf + 0.046]);
  bins.black.push(tube(signCable, 0.0034, 200, 7));

  // plug strip zip-tied to the vendor's right-hand back post
  const stripZ = postZf + 0.015;
  bins.white.push(box(0.052, stripH, 0.03, PX[1], stripTop - stripH / 2, stripZ, 0.006));
  const stripFace = new THREE.Mesh(new THREE.PlaneGeometry(0.046, stripH - 0.012), new THREE.MeshPhysicalMaterial({ map: stripTexture(), roughness: 0.4, clearcoat: 0.3 }));
  stripFace.position.set(PX[1], stripTop - stripH / 2, stripZ + 0.0152);
  group.add(stripFace);
  const sw1 = new THREE.Mesh(box(0.022, 0.03, 0.008, PX[1], stripTop - 0.035, stripZ + 0.016, 0.003),
    new THREE.MeshStandardMaterial({ color: 0xb01818, emissive: 0xff2a14, emissiveIntensity: 2.2, roughness: 0.35 }));
  group.add(sw1);
  for (const y of [stripTop - 0.118, stripTop - 0.23]) {
    bins.black.push(box(0.028, 0.036, 0.022, PX[1], y, stripZ + 0.026, 0.005));
    bins.black.push(at(new THREE.CylinderGeometry(0.005, 0.0065, 0.014, 8), PX[1], y, stripZ + 0.042, Math.PI / 2));
  }
  for (const y of [stripTop - 0.022, stripTop - stripH + 0.022]) bins.rope.push(box(0.056, 0.0045, POST + 0.034, PX[1], y, PZ[1] + 0.015, 0.002));
  // mains lead down the post and off the back of the worktop
  bins.black.push(tube([[PX[1], stripTop - stripH + 0.004, stripZ], [PX[1] + 0.002, stripTop - stripH - 0.03, stripZ - 0.004], [PX[1] + 0.001, stripTop - stripH - 0.08, postZf + 0.0048], [PX[1], 1.2, postZf + 0.0048],
    [PX[1] - 0.001, yTop + 0.07, postZf + 0.0048], [PX[1], yTop + 0.01, postZf + 0.012], [PX[1] + 0.002, yTop - 0.08, postZf + 0.014]], 0.0042, 60, 7));
  // zip ties
  for (const y of [1.98, 1.84, stripTop - stripH - 0.1, 1.15, yTop + 0.12]) bins.black.push(box(POST + 0.011, 0.004, POST + 0.011, PX[1], y, PZ[1] + 0.0025, 0.002));
  const zips = [];
  for (let i = 0; i < 9; i++) zips.push(mtx(xa + 0.06 + (xb - xa - 0.1) * i / 8, RAIL_Y + 0.002, RAIL_Z, 0, Math.PI / 2, 0));
  for (let i = 0; i < 5; i++) { const z = PZ[0] + 0.1 + (PZ[1] - PZ[0] - 0.2) * i / 4; zips.push(mtx(PX[1], ribY(z) - 0.001, z, -Math.atan(-2 * RISE * (z - ZC) / (HZ * HZ)))); }
  group.add(instanced(new THREE.TorusGeometry(0.0128, 0.0013, 4, 14), M.blackPlastic, zips));

  // ----- merged static meshes -----
  const alu = M.stainless.clone(); alu.color.set(0xb9bcbf); alu.roughness = 0.64;
  const tubeMat = M.steelUsed.clone(); tubeMat.color.set(0xb4b6b6); tubeMat.roughness = 0.46;
  const mats = { steel: M.stainless, tube: tubeMat, alu, black: M.blackPlastic, white: M.plastic(0xf1f0ea, 0.45), rope: ropeMat };
  for (const [k, list] of Object.entries(bins)) {
    if (!list.length) continue;
    const mesh = new THREE.Mesh(mergeGeometries(list.map((g) => worldUV(g, 1))), mats[k]);
    mesh.castShadow = true; mesh.receiveShadow = true;
    group.add(mesh);
  }
  for (const [k, list] of Object.entries(own)) {
    const mesh = new THREE.Mesh(mergeGeometries(list.map((g) => worldUV(g, 1))), mats[k].clone());
    mesh.castShadow = true; mesh.receiveShadow = true;
    board.add(mesh);
  }
  group.add(board);

  // What hangs at the vendor's eye level fades out while the camera is right behind it. It keeps
  // its shadow, so the light on the counter does not change.
  for (const p of swingers) p.traverse((m) => { if (m.material) m.material = m.material.clone(); });
  const eyeLevel = [[board, pb], [roll, br], ...swingers.map((p) => [p, { x: p.position.x, y: BULB_Y, z: p.position.z }])].map(([o, c]) => {
    const list = new Set();
    o.traverse((m) => { if (m.material) list.add(m.material); });
    return { at: new THREE.Vector3(c.x, c.y, c.z), seen: 1, mats: [...list].map((m) => ({ m, clear: m.transparent, solid: m.depthWrite, opacity: m.opacity })) };
  });
  function reveal(dt, camera) {
    for (const h of eyeLevel) {
      const near = camera.position.z > h.at.z && camera.position.distanceTo(h.at) < 1;
      const seen = THREE.MathUtils.clamp(h.seen + (near ? -dt : dt) * 5, 0, 1);
      if (seen === h.seen) continue;
      h.seen = seen;
      for (const { m, clear, solid, opacity } of h.mats) { m.transparent = clear || seen < 1; m.opacity = opacity * seen; m.depthWrite = solid && seen === 1; }
    }
  }

  const vp = valGeo.attributes.position;
  function update(dt, t, camera) {
    if (camera) reveal(dt, camera);
    swingers.forEach((p, i) => {
      p.rotation.x = 0.011 * Math.sin(t * 1.15 + i * 1.7) + 0.004 * Math.sin(t * 2.3 + i);
      p.rotation.z = 0.009 * Math.sin(t * 0.93 + i * 2.6);
    });
    const breeze = 0.6 + 0.4 * Math.sin(t * 0.21);
    for (let i = 0, n = vp.count; i < n; i++) {
      const k = i * 4, w = vMeta[k + 2];
      if (w === 0) continue;
      const a = 0.0045 * w * breeze * (Math.sin(t * 1.3 + vMeta[k + 3]) + 0.5 * Math.sin(t * 2.1 + vMeta[k + 3] * 1.7));
      vp.array[i * 3] = valBase[i * 3] + vMeta[k] * a;
      vp.array[i * 3 + 2] = valBase[i * 3 + 2] + vMeta[k + 1] * a;
    }
    vp.needsUpdate = true;
  }

  return { group, bulbs, update };
}
