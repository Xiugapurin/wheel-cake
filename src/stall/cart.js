import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LAYOUT, tubsArea } from '../layout.js';
import { FLAVORS } from '../config.js';
import { worldUV, canvasTex } from '../core/materials.js';
import { makeFbm, mulberry32 } from '../core/noise.js';
import { initCakeAssets } from '../cake.js';
import { PIECES, dress } from '../filling/look.js';
import { getFillingMaterial } from '../filling/pile.js';
import { coat } from '../shop/paint.js';

const HAND = '"Hannotate TC","HanziPen TC","Kaiti TC","BiauKai","DFKai-SB",serif';
const SANS = '"PingFang TC","Heiti TC","Noto Sans TC",sans-serif';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
function xf(geo, p = [0, 0, 0], r = [0, 0, 0], s = 1) {
  _q.setFromEuler(_e.set(r[0], r[1], r[2]));
  _s.setScalar(1); if (Array.isArray(s)) _s.fromArray(s); else _s.setScalar(s);
  geo.applyMatrix4(_m.compose(_p.fromArray(p), _q, _s));
  return geo;
}

// Collects static geometry per material and emits one merged mesh for each.
class Batch {
  constructor() { this.map = new Map(); }
  add(mat, geo, matrix) {
    if (matrix) geo.applyMatrix4(matrix);
    let g = worldUV(geo, 1);
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    if (!this.map.has(mat)) this.map.set(mat, []);
    this.map.get(mat).push(g);
  }
  build(group) {
    for (const [mat, list] of this.map) {
      const mesh = new THREE.Mesh(mergeGeometries(list, false), mat);
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
      for (const g of list) g.dispose();
    }
  }
}

const rbox = (w, h, d, r = 0.003, seg = 2) => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2.01, h / 2.01, d / 2.01));
const cyl = (r, h, seg = 20, r2 = r) => new THREE.CylinderGeometry(r2, r, h, seg);

function roundedRect(target, w, d, r, cx = 0, cy = 0, hole = false) {
  const x = cx - w / 2, y = cy - d / 2;
  if (!hole) {
    target.moveTo(x + r, y);
    target.lineTo(x + w - r, y); target.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false);
    target.lineTo(x + w, y + d - r); target.absarc(x + w - r, y + d - r, r, 0, Math.PI / 2, false);
    target.lineTo(x + r, y + d); target.absarc(x + r, y + d - r, r, Math.PI / 2, Math.PI, false);
    target.lineTo(x, y + r); target.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
  } else {
    target.moveTo(x + r, y);
    target.absarc(x + r, y + r, r, Math.PI * 1.5, Math.PI, true);
    target.lineTo(x, y + d - r); target.absarc(x + r, y + d - r, r, Math.PI, Math.PI / 2, true);
    target.lineTo(x + w - r, y + d); target.absarc(x + w - r, y + d - r, r, Math.PI / 2, 0, true);
    target.lineTo(x + w, y + r); target.absarc(x + w - r, y + r, r, 0, -Math.PI / 2, true);
  }
  return target;
}

// Sweeps a profile of [inset, y] pairs around a rounded rectangle (w along X, d along Z).
// A profile running upward yields outward-facing normals.
function loftRR(w, d, r, prof, seg = 8) {
  const per = 4 * (seg + 1);
  const pos = [], uv = [], idx = [];
  let vLen = 0;
  prof.forEach(([inset, y], j) => {
    if (j) vLen += Math.hypot(inset - prof[j - 1][0], y - prof[j - 1][1]);
    const hx = Math.max(w / 2 - inset, 0.0004), hz = Math.max(d / 2 - inset, 0.0004);
    const rr = Math.max(Math.min(r - inset, hx, hz), 0.0002);
    const cs = [[hx - rr, hz - rr, 0], [-(hx - rr), hz - rr, 1], [-(hx - rr), -(hz - rr), 2], [hx - rr, -(hz - rr), 3]];
    let k = 0;
    for (const [cx, cz, q] of cs) for (let s = 0; s <= seg; s++, k++) {
      const a = (q + s / seg) * Math.PI / 2;
      pos.push(cx + Math.cos(a) * rr, y, cz + Math.sin(a) * rr);
      uv.push(k / per, vLen * 10);
    }
  });
  for (let j = 0; j < prof.length - 1; j++) for (let k = 0; k < per; k++) {
    const a = j * per + k, b = j * per + (k + 1) % per, c = a + per, e = b + per;
    idx.push(a, c, b, b, c, e);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function panGeometry(w, d, h) {
  const t = 0.0008, cap = Math.min(w, d) / 2 - 0.0005;
  return loftRR(w, d, 0.024, [
    [cap, -h], [0.03, -h], [0.0235, -h + 0.0012], [0.0198, -h + 0.005], [0.0188, -h + 0.009],
    [0.0124, -0.008], [0.0122, -0.0038], [0.0112, -0.0018], [0.0096, -0.0012], [0.002, -0.0012],
    [0.0009, -0.003], [0.0001, -0.0022], [0, -0.0011], [0.0005, -0.0003], [0.0016, 0],
    [0.0098, 0], [0.012, -0.0006], [0.013, -0.0026], [0.0132, -0.007],
    [0.0196, -h + 0.0095], [0.0206, -h + 0.0055], [0.024, -h + 0.002], [0.03, -h + t], [cap, -h + t],
  ], 10);
}

function fillSurface(i, f, hx, hz, r) {
  const rnd = mulberry32(4100 + i * 31);
  const fbm = makeFbm(900 + i * 13, 3, 4, 0.55), fine = makeFbm(950 + i * 7, 10, 3, 0.55);
  const smooth = f.bump === 'smooth';
  const scoops = [0, 1].map((k) => ({
    x: (rnd() - 0.5) * hx * 0.9, z: (k ? -0.45 : 0.4) * hz + (rnd() - 0.5) * 0.02,
    ang: rnd() * Math.PI, len: 0.026 + rnd() * 0.012, wid: 0.016 + rnd() * 0.005,
    depth: (smooth ? 0.006 : 0.011) + rnd() * 0.005,
  }));
  const height = (x, z) => {
    const u = x / (2 * hx) + 0.5, v = z / (2 * hz) + 0.5;
    let h = -0.019 + 0.004 * (1 - ((x / hx) ** 2 + (z / hz) ** 2) / 2) * (0.3 + f.chunk);
    h += (fbm(u, v) - 0.5) * (0.003 + 0.009 * f.chunk);
    h += (fine(u, v) - 0.5) * (0.0004 + 0.0045 * f.chunk);
    for (const s of scoops) {
      const dx = x - s.x, dz = z - s.z, c = Math.cos(s.ang), sn = Math.sin(s.ang);
      const a = dx * c + dz * sn, b = -dx * sn + dz * c;
      h -= s.depth * Math.exp(-((a / s.len) ** 2 + (b / s.wid) ** 2));
      h += s.depth * 0.38 * Math.exp(-(((a - s.len * 1.45) / (s.len * 0.45)) ** 2 + (b / (s.wid * 1.1)) ** 2));
      if (smooth) h += 0.0007 * Math.sin(b * 1100 + fbm(u, v) * 5) * Math.exp(-((a / (s.len * 2.2)) ** 2 + (b / (s.wid * 1.6)) ** 2));
    }
    if (smooth) h += 0.0009 * Math.sin((x * 0.8 + z * 0.6) * 240 + fbm(v, u) * 9);
    const dw = Math.min(hx - Math.abs(x), hz - Math.abs(z));
    if (dw < 0.016) {
      const k = (1 - dw / 0.016) ** 2;
      h += smooth ? 0.003 * k : (0.001 + 0.011 * fine(u * 1.7 + 0.3, v * 1.7)) * k * (0.4 + f.chunk);
    }
    return h;
  };
  const nx = 60, nz = 66, pos = [], uv = [], idx = [];
  for (let iz = 0; iz <= nz; iz++) for (let ix = 0; ix <= nx; ix++) {
    let x = (ix / nx * 2 - 1) * hx, z = (iz / nz * 2 - 1) * hz;
    const ax = Math.abs(x) - (hx - r), az = Math.abs(z) - (hz - r);
    if (ax > 0 && az > 0) {
      const l = Math.hypot(ax, az);
      if (l > r) { x = Math.sign(x) * (hx - r + ax / l * r); z = Math.sign(z) * (hz - r + az / l * r); }
    }
    pos.push(x, height(x, z), z);
    uv.push(ix / nx, iz / nz);
  }
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
    const a = iz * (nx + 1) + ix, b = a + 1, c = a + nx + 1, e = c + 1;
    idx.push(a, c, b, b, c, e);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return { geo: g, height, rnd };
}

// The loose pieces on a pan, one instanced mesh per kind.
function fillChunks(f, i, surf, hx, hz, mat) {
  const { rnd, height } = surf, o = new THREE.Object3D(), col = new THREE.Color();
  return (PIECES[f.id] ?? []).map((spec) => {
    const n = spec.perPan, s = spec.size, g = spec.geo();
    if (!mat) { dress(g, i, spec); g.setAttribute('aFade', new THREE.InstancedBufferAttribute(new Float32Array(n).fill(1), 1)); }
    const im = new THREE.InstancedMesh(g, mat ?? getFillingMaterial(), n);
    for (let k = 0; k < n; k++) {
      const x = (rnd() * 2 - 1) * (hx - 0.012), z = (rnd() * 2 - 1) * (hz - 0.012);
      const sc = 1 + (rnd() - 0.5) * spec.vary;
      o.position.set(x, height(x, z) + s[1] * sc * (1 - 2 * spec.sink), z);
      o.rotation.set((rnd() - 0.5) * 0.9, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.9);
      o.scale.set(s[0] * sc, s[1] * sc, s[2] * sc);
      o.updateMatrix();
      im.setMatrixAt(k, o.matrix);
      if (!mat) continue;
      const l = 0.72 + rnd() * 0.62;
      im.setColorAt(k, col.setRGB(l, l * (0.94 + rnd() * 0.1), l * (0.9 + rnd() * 0.12)));
    }
    im.castShadow = im.receiveShadow = true;
    const rest = im.userData.rest = im.instanceMatrix.array.slice();
    im.userData.base = Float32Array.from({ length: n }, (_, k) => height(rest[k * 16 + 12], rest[k * 16 + 14]));
    return im;
  });
}

// The upright sides of a sheet-metal box, w by d and h high, standing on y = 0. `gaps` are the
// places [x, z] where something `wide` runs in or out along the foot, up to `high`.
function skirt(w, d, r, h, gaps, wide, high) {
  const pts = roundedRect(new THREE.Shape(), w, d, r).getSpacedPoints(360), pos = [], uv = [], idx = [];
  const wall = (y0, y1, open) => {
    for (let k = 0; k + 1 < pts.length; k++) {
      const p = pts[k], q = pts[k + 1], mx = (p.x + q.x) / 2, mz = (p.y + q.y) / 2, v = pos.length / 3;
      if (open && gaps.some(([x, z]) => Math.abs(mx - x) < 0.01 && Math.abs(mz - z) < wide / 2)) continue;
      pos.push(p.x, y0, p.y, q.x, y0, q.y, q.x, y1, q.y, p.x, y1, p.y); uv.push(0, 0, 1, 0, 1, 1, 0, 1);
      idx.push(v, v + 2, v + 1, v, v + 3, v + 2);
    }
  };
  wall(0, high, true); wall(high, h, false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function tagTexture(name) {
  return canvasTex(256, 168, (c, w, h) => {
    c.fillStyle = '#fbfaf4'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#c8232a'; c.lineWidth = 9; c.strokeRect(9, 9, w - 18, h - 18);
    c.fillStyle = '#1a1614'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = `700 ${name.length > 3 ? (/^\w/.test(name) ? 78 : 54) : name.length > 2 ? 72 : 100}px ${HAND}`;
    c.fillText(name, w / 2, h / 2 + 6);
  });
}

function priceTexture() {
  return canvasTex(640, 448, (c, w, h) => {
    c.fillStyle = '#f7f5ec'; c.fillRect(0, 0, w, h);
    const g = c.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(120,100,60,0.10)');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    const rnd = mulberry32(77);
    const line = (txt, y, size, color) => {
      c.font = `700 ${size}px ${HAND}`; c.fillStyle = color; c.textBaseline = 'middle'; c.textAlign = 'center';
      const adv = (ch) => (ch === ' ' ? 0.4 : /[0-9]/.test(ch) ? 0.62 : 1.04) * size;
      let x = w / 2 - [...txt].reduce((a, ch) => a + adv(ch), 0) / 2;
      for (const ch of txt) {
        const a = adv(ch);
        c.save(); c.translate(x + a / 2 + (rnd() - 0.5) * 5, y + (rnd() - 0.5) * 9); c.rotate((rnd() - 0.5) * 0.09);
        c.fillText(ch, 0, 0); c.restore(); x += a;
      }
    };
    line('現烤紅豆餅', 78, 82, '#c8202a');
    c.strokeStyle = '#c8202a'; c.lineWidth = 6; c.lineCap = 'round';
    c.beginPath(); c.moveTo(70, 138); c.bezierCurveTo(220, 128, 420, 150, 570, 134); c.stroke();
    line('每個 15 元', 222, 92, '#16171c');
    line('10個 140元', 350, 88, '#1d3fa8');
  });
}

function stripeTexture() {
  const t = canvasTex(256, 64, (c, w, h) => {
    c.fillStyle = '#f4f1ec'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#d2272c';
    for (let x = 0; x < w; x += 32) c.fillRect(x, 0, 15, h);
    c.fillStyle = 'rgba(255,255,255,0.25)';
    for (let x = 0; x < w; x += 32) c.fillRect(x + 6, 0, 2, h);
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function buildCaster(B, mats, x, z, yTop, yaw, brake) {
  const m = new THREE.Matrix4().compose(new THREE.Vector3(x, yTop, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)), new THREE.Vector3(1, 1, 1));
  const zn = (g) => B.add(mats.zinc, g, m);
  zn(xf(rbox(0.085, 0.005, 0.068, 0.0015), [0, -0.0025, 0]));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) zn(xf(cyl(0.0052, 0.004, 6), [sx * 0.033, -0.007, sz * 0.025]));
  zn(xf(cyl(0.028, 0.008, 28, 0.024), [0, -0.009, 0]));
  zn(xf(cyl(0.024, 0.009, 28, 0.029), [0, -0.0175, 0]));
  zn(xf(rbox(0.064, 0.004, 0.05, 0.0015), [-0.012, -0.024, 0]));
  const ax = -0.032, ay = -0.09;
  for (const sz of [-1, 1]) {
    const sh = new THREE.Shape();
    sh.moveTo(0.02, -0.024); sh.lineTo(-0.044, -0.024); sh.lineTo(ax - 0.015, ay + 0.004);
    sh.absarc(ax, ay, 0.0155, Math.PI * 0.92, Math.PI * 2.08, false);
    sh.lineTo(0.02, -0.024);
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.003, bevelEnabled: false, curveSegments: 10 });
    zn(xf(g, [0, 0, sz * 0.0215 - 0.0015]));
    zn(xf(cyl(0.0075, 0.005, 6), [ax, ay, sz * 0.026], [Math.PI / 2, 0, 0]));
  }
  zn(xf(cyl(0.004, 0.056, 10), [ax, ay, 0], [Math.PI / 2, 0, 0]));
  const lathe = (pts, mat) => B.add(mat, xf(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 40), [ax, ay, 0], [Math.PI / 2, 0, 0]), m);
  lathe([[0.034, -0.0145], [0.0465, -0.0145], [0.049, -0.0125], [0.05, -0.009], [0.05, 0.009], [0.049, 0.0125], [0.0465, 0.0145], [0.034, 0.0145]], mats.tread);
  lathe([[0.006, -0.0185], [0.014, -0.0185], [0.017, -0.0165], [0.024, -0.012], [0.031, -0.012], [0.0345, -0.0138], [0.0345, 0.0138], [0.031, 0.012], [0.024, 0.012], [0.017, 0.0165], [0.014, 0.0185], [0.006, 0.0185]], mats.hub);
  if (brake) {
    zn(xf(rbox(0.05, 0.003, 0.03, 0.001), [-0.066, -0.042, 0], [0, 0, 0.55]));
    B.add(mats.brake, xf(rbox(0.03, 0.007, 0.036, 0.003), [-0.094, -0.058, 0], [0, 0, 0.55]), m);
  }
}

function bucket(B, mats, x, y, z, yaw, lidMat) {
  const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)), new THREE.Vector3(1, 1, 1));
  const V = (a) => a.map(([r, h]) => new THREE.Vector2(r, h));
  B.add(mats.pail, new THREE.LatheGeometry(V([
    [0, 0.004], [0.118, 0.004], [0.126, 0], [0.131, 0.003], [0.133, 0.01], [0.1475, 0.262], [0.151, 0.264], [0.151, 0.27],
    [0.1482, 0.272], [0.1492, 0.286], [0.1525, 0.288], [0.1525, 0.294], [0.1498, 0.296], [0.151, 0.318],
  ]), 56), m);
  B.add(lidMat, new THREE.LatheGeometry(V([
    [0.1535, 0.303], [0.1565, 0.305], [0.157, 0.321], [0.155, 0.3255], [0.149, 0.327], [0.144, 0.323], [0.134, 0.323],
    [0.13, 0.327], [0.06, 0.327], [0.056, 0.3245], [0, 0.3245],
  ]), 56), m);
  for (const s of [-1, 1]) B.add(mats.pail, xf(rbox(0.012, 0.026, 0.03, 0.003), [s * 0.154, 0.282, 0]), m);
  const bail = new THREE.TorusGeometry(0.158, 0.0022, 6, 40, Math.PI);
  B.add(mats.wire, xf(bail, [0, 0.284, 0], [Math.PI / 2 + 0.42, 0, 0]), m);
  B.add(mats.pail, xf(cyl(0.008, 0.085, 12), [0, 0.284 - Math.sin(0.42) * 0.158, Math.cos(0.42) * 0.158], [0, 0, Math.PI / 2]), m);
}

export function buildCart(ctx) {
  const { M } = ctx;
  const group = new THREE.Group();
  group.name = 'cart';
  const B = new Batch();
  const C = LAYOUT.counter;
  const W = C.xMax - C.xMin, D = C.zMax - C.zMin, cx = (C.xMin + C.xMax) / 2, cz = (C.zMin + C.zMax) / 2;
  const rnd = mulberry32(2024);

  const mats = {
    top: M.stainless.clone(),
    sheet: M.stainless.clone(),
    frame: M.steelUsed.clone(),
    dark: M.stainlessDark,
    zinc: new THREE.MeshStandardMaterial({ color: 0xaeb4b8, metalness: 1, roughness: 0.38 }),
    tread: Object.assign(M.rubber.clone(), { roughness: 0.9 }),
    hub: M.plastic(0x2b2d30, 0.55),
    brake: M.plastic(0xb8261f, 0.45),
    pail: M.plastic(0xf1eee4, 0.5),
    lidA: M.plastic(0xf4f2ea, 0.42),
    lidB: M.plastic(0x2f62b5, 0.42),
    wire: M.chrome.clone(),
    card: new THREE.MeshStandardMaterial({ color: 0xf4f2ec, roughness: 0.82 }),
    cardEdge: new THREE.MeshStandardMaterial({ color: 0xcfc7b6, roughness: 0.9 }),
    kraft: M.kraft.clone(),
    kraftDark: M.kraft.clone(),
    tape: new THREE.MeshPhysicalMaterial({ color: 0xb48a4e, roughness: 0.25, clearcoat: 0.6, clearcoatRoughness: 0.2 }),
    dome: new THREE.MeshStandardMaterial({ color: 0xdadcdd, metalness: 1, roughness: 0.2, side: THREE.DoubleSide }),
    ceramic: new THREE.MeshStandardMaterial({ color: 0xe9e4d8, roughness: 0.35 }),
    black: M.blackPlastic,
  };
  // Partly dielectric so the brushed sheet still reads silver under point lights at night,
  // when the environment map alone leaves a pure metal almost black.
  Object.assign(mats.top, { roughness: 0.4, metalness: 0.72 }); mats.top.color.set(0xc9ccce);
  Object.assign(mats.sheet, { roughness: 0.44, metalness: 0.7 }); mats.sheet.color.set(0xc4c7c9);
  Object.assign(mats.frame, { roughness: 0.5, metalness: 0.72 });
  mats.kraft.color.set(0xc9b89c);
  mats.tread.color.set(0x74777a);
  mats.kraftDark.color.set(0xb09c7c);
  mats.wire.roughness = 0.22;
  const top = (LAYOUT.pans.rimY - 0.0012).toFixed(4), lampY = LAYOUT.lamp.pos[1], tubs = tubsArea([]);
  mats.rack = coat('rack', mats.sheet.clone(), { gloss: 0.42, world: true, grade: `(p.z - ${(tubs.z - tubs.d / 2).toFixed(4)}) / ${tubs.d.toFixed(4)}`, edge: `return p.y > ${top} - 0.0003 ? 0.02 : min(${top} - p.y, p.y - ${C.y.toFixed(3)} + 0.0005);` });
  mats.shade = coat('lamp', mats.dome.clone(), { gloss: 0.26, grade: `(${(lampY + 0.0515).toFixed(4)} - p.y) / 0.108`, edge: `return min(p.y - ${(lampY - 0.0565).toFixed(4)}, ${(lampY + 0.0515).toFixed(4)} - p.y);` });

  // ---------- worktop ----------
  const yTop = C.y;
  B.add(mats.top, xf(rbox(W, 0.022, D, 0.0045, 3), [cx, yTop - 0.011, cz]));
  // Returned hem under the folded edge.
  const hemY = yTop - 0.022 - 0.006;
  B.add(mats.sheet, xf(rbox(W - 0.006, 0.012, 0.012, 0.003), [cx, hemY, C.zMin + 0.009]));
  B.add(mats.sheet, xf(rbox(W - 0.006, 0.012, 0.012, 0.003), [cx, hemY, C.zMax - 0.009]));
  B.add(mats.sheet, xf(rbox(0.012, 0.012, D - 0.006, 0.003), [C.xMin + 0.009, hemY, cz]));
  B.add(mats.sheet, xf(rbox(0.012, 0.012, D - 0.006, 0.003), [C.xMax - 0.009, hemY, cz]));
  B.add(mats.dark, xf(new THREE.BoxGeometry(W - 0.03, 0.002, D - 0.03), [cx, yTop - 0.0225, cz]));

  // ---------- frame ----------
  const T = 0.025, legIn = 0.019;
  const lx = [C.xMin + legIn, C.xMax - legIn], lz = [C.zMin + legIn, C.zMax - legIn];
  const midX = cx;
  const yLegBot = 0.14, yLegTop = yTop - 0.03;
  const legH = yLegTop - yLegBot;
  const legPos = [];
  for (const x of lx) for (const z of lz) legPos.push([x, z]);
  legPos.push([midX, lz[0]]);
  for (const [x, z] of legPos) B.add(mats.frame, xf(rbox(T, legH, T, 0.003), [x, yLegBot + legH / 2, z]));
  const railT = 0.0235;
  const yRailLo = yLegBot + railT / 2 + 0.004, yRailHi = yLegTop - railT / 2, yRailMid = 0.47;
  const spanX = lx[1] - lx[0], spanZ = lz[1] - lz[0];
  for (const z of lz) for (const y of [yRailLo, yRailHi]) B.add(mats.frame, xf(rbox(spanX - T, railT, railT, 0.003), [cx, y, z]));
  for (const x of lx) for (const y of [yRailLo, yRailHi, yRailMid]) B.add(mats.frame, xf(rbox(railT, railT, spanZ - T, 0.003), [x, y, cz]));
  B.add(mats.frame, xf(rbox(spanX - T, railT, railT, 0.003), [cx, yRailMid, lz[0]]));
  for (const y of [yRailLo, yRailHi]) B.add(mats.frame, xf(rbox(railT, railT, spanZ - T, 0.003), [midX, y, cz]));
  // Weld beads at the leg/rail joints on the open vendor side.
  for (const x of lx) for (const y of [yRailLo, yRailHi]) for (const s of [-1, 1]) {
    B.add(mats.dark, xf(new THREE.SphereGeometry(0.0045, 8, 6), [x + (x < cx ? 1 : -1) * (T / 2 + 0.001), y + s * railT / 2, lz[1] + T / 2 - 0.004], [0, 0, 0], [0.9, 0.7, 2.4]));
  }

  // ---------- lower shelf ----------
  const yShelf = yRailLo + railT / 2 + 0.014;
  B.add(mats.sheet, xf(rbox(spanX + T - 0.004, 0.014, spanZ + T - 0.004, 0.003, 2), [cx, yShelf - 0.007, cz]));
  B.add(mats.sheet, xf(rbox(spanX - T, 0.03, 0.004, 0.0015), [cx, yShelf - 0.015, lz[1] + T / 2 + 0.001]));

  // ---------- sheet panels, swage beads, rivets ----------
  const rivets = [];
  const pT = 0.0014, yP0 = yLegBot + 0.004, yP1 = yLegTop + 0.002, pH = yP1 - yP0, yPc = (yP0 + yP1) / 2;
  const zPanel = lz[0] - T / 2 - pT / 2;
  const custPanels = [[lx[0] - T / 2 + 0.001, midX - 0.0015], [midX + 0.0015, lx[1] + T / 2 - 0.001]];
  for (const [x0, x1] of custPanels) {
    const w = x1 - x0, xc = (x0 + x1) / 2;
    B.add(mats.sheet, xf(rbox(w, pH, pT, 0.0006, 1), [xc, yPc, zPanel]));
    for (const y of [yP0 + 0.004, yP1 - 0.004]) B.add(mats.sheet, xf(rbox(w, 0.008, 0.004, 0.0015), [xc, y, zPanel - 0.0006]));
    for (const y of [0.335, 0.6]) B.add(mats.sheet, xf(cyl(0.005, w - 0.12, 12), [xc, y, zPanel], [0, 0, Math.PI / 2], [1, 1, 0.42]));
    const n = Math.round(w / 0.13);
    for (let k = 0; k <= n; k++) for (const y of [yRailLo, yRailMid, yRailHi]) rivets.push([x0 + 0.014 + (w - 0.028) * k / n, y, zPanel - pT / 2, 0, 0, -1]);
    for (const xe of [x0 + 0.012, x1 - 0.012]) for (let k = 1; k < 5; k++) rivets.push([xe, yRailLo + (yRailHi - yRailLo) * k / 5, zPanel - pT / 2, 0, 0, -1]);
  }
  for (const sx of [-1, 1]) {
    const xPanel = (sx < 0 ? lx[0] : lx[1]) + sx * (T / 2 + pT / 2);
    const d = spanZ + T - 0.002;
    B.add(mats.sheet, xf(rbox(pT, pH, d, 0.0006, 1), [xPanel, yPc, cz]));
    for (const y of [yP0 + 0.004, yP1 - 0.004]) B.add(mats.sheet, xf(rbox(0.004, 0.008, d, 0.0015), [xPanel + sx * 0.0006, y, cz]));
    for (const y of [0.335, 0.6]) B.add(mats.sheet, xf(cyl(0.005, d - 0.12, 12), [xPanel, y, cz], [Math.PI / 2, 0, 0], [0.42, 1, 1]));
    for (let k = 0; k <= 6; k++) for (const y of [yRailLo, yRailMid, yRailHi]) rivets.push([xPanel + sx * pT / 2, y, lz[0] + 0.002 + (spanZ - 0.004) * k / 6, sx, 0, 0]);
    for (const z of [lz[0], lz[1]]) for (let k = 1; k < 5; k++) rivets.push([xPanel + sx * pT / 2, yRailLo + (yRailHi - yRailLo) * k / 5, z, sx, 0, 0]);
  }

  // ---------- push handle on the right short end ----------
  {
    const xh0 = lx[1] + T / 2, xh1 = C.xMax + 0.105, yh = 0.705, zh = 0.25, rc = 0.045;
    const path = new THREE.CurvePath();
    const v = (x, z) => new THREE.Vector3(x, yh, z);
    path.add(new THREE.LineCurve3(v(xh0, -zh), v(xh1 - rc, -zh)));
    path.add(new THREE.QuadraticBezierCurve3(v(xh1 - rc, -zh), v(xh1, -zh), v(xh1, -zh + rc)));
    path.add(new THREE.LineCurve3(v(xh1, -zh + rc), v(xh1, zh - rc)));
    path.add(new THREE.QuadraticBezierCurve3(v(xh1, zh - rc), v(xh1, zh), v(xh1 - rc, zh)));
    path.add(new THREE.LineCurve3(v(xh1 - rc, zh), v(xh0, zh)));
    B.add(mats.wire, new THREE.TubeGeometry(path, 90, 0.0125, 14, false));
    for (const s of [-1, 1]) {
      B.add(mats.sheet, xf(cyl(0.026, 0.004, 24), [xh0 + 0.0035, yh, s * zh], [0, 0, Math.PI / 2]));
      for (const a of [0.6, 2.2, 3.8, 5.4]) rivets.push([xh0 + 0.0055, yh + Math.sin(a) * 0.019, s * zh + Math.cos(a) * 0.019, 1, 0, 0]);
    }
    B.add(mats.frame, xf(rbox(railT, railT, spanZ - T, 0.003), [lx[1], yh, cz]));
  }

  // ---------- casters ----------
  const casterYaw = [0.35, -2.5, 2.75, -0.45];
  let ci = 0;
  for (const x of lx) for (const z of lz) {
    const px = x + (x < cx ? 0.03 : -0.03), pz = z + (z < cz ? 0.022 : -0.022);
    B.add(mats.sheet, xf(rbox(0.088, 0.004, 0.078, 0.0015), [px, yLegBot - 0.002, pz]));
    buildCaster(B, mats, px, pz, yLegBot - 0.004, casterYaw[ci++], z > cz);
  }

  // ---------- filling station ----------
  const P = LAYOUT.pans;
  const A = initCakeAssets();
  const spots = (bought) => P.centers.filter((_, i) => !!FLAVORS[i].buy === bought), six = spots(false), more = spots(true);
  const xs = six.map((c) => c[0]), zs = six.map((c) => c[1]);
  const rx0 = Math.min(...xs) - P.w / 2 - 0.012, rx1 = Math.max(...xs) + P.w / 2 + 0.012;
  const rz0 = Math.min(...zs) - P.d / 2 - 0.012, rz1 = Math.max(...zs) + P.d / 2 + 0.012;
  const rcx = (rx0 + rx1) / 2, rcz = (rz0 + rz1) / 2, rW = rx1 - rx0, rD = rz1 - rz0;
  const yPlate = P.rimY - 0.0012;
  const wellPlate = (centers, cx, cz, w, d) => {
    const sh = roundedRect(new THREE.Shape(), w, d, 0.008);
    for (const [px, pz] of centers) sh.holes.push(roundedRect(new THREE.Path(), P.w - 0.02, P.d - 0.02, 0.016, px - cx, -(pz - cz), true));
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.0015, bevelEnabled: false, curveSegments: 8 });
    g.rotateX(-Math.PI / 2);
    return xf(g, [cx, yPlate - 0.0015, cz]);
  };
  {
    B.add(mats.rack, wellPlate(six, rcx, rcz, rW, rD));
    B.add(mats.rack, xf(loftRR(rW, rD, 0.008, [[0.0015, 0], [0.0003, 0.0012], [0, 0.004], [0, yPlate - yTop - 0.002], [0.0004, yPlate - yTop - 0.0006], [0.002, yPlate - yTop]], 6), [rcx, yTop, rcz]));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) rivets.push([rcx + sx * (rW / 2 - 0.03), yTop + 0.012, rz1, 0, 0, 1], [rcx + sx * (rW / 2), yTop + 0.012, rcz + sz * (rD / 2 - 0.04), sx, 0, 0]);
  }
  const panGeo = panGeometry(P.w, P.d, P.h - 0.001);
  const panMat = M.stainless.clone();
  Object.assign(panMat, { roughness: 0.28, metalness: 0.8 });
  const clipMat = M.chrome;
  const pans = [];
  FLAVORS.forEach((f, i) => {
    const [px, pz] = P.centers[i];
    const root = new THREE.Group();
    root.name = `pan-${f.id}`;
    root.position.set(px, P.rimY, pz);
    root.userData.pan = i;
    const pan = new THREE.Mesh(panGeo, panMat);
    pan.castShadow = pan.receiveShadow = true;
    root.add(pan);
    const hx = P.w / 2 - 0.0138, hz = P.d / 2 - 0.0138;
    const surf = fillSurface(i, f, hx, hz, 0.011), mat = A.fillMats[f.id];
    const fill = new THREE.Mesh(mat ? surf.geo : dress(surf.geo, i), mat ?? getFillingMaterial());
    fill.receiveShadow = true;
    root.add(fill);
    const chunks = fillChunks(f, i, surf, hx, hz, mat);
    if (chunks.length) root.add(...chunks);
    const level = Float32Array.from({ length: surf.geo.attributes.position.count }, (_, v) => surf.geo.attributes.position.getY(v));
    root.userData.scoop = { fill, chunks, hx, hz, nx: 60, nz: 66, level, dug: false, flavor: f.id, tight: !!f.buy };

    const tag = new THREE.Group(); tag.name = 'tag';
    // In the single column a tag stands right in front of the next tub, whose middle has to stay clear for a click.
    tag.position.set((i % 2 ? 1 : -1) * (f.buy ? 0.056 : 0.036), 0, -P.d / 2 + 0.005);
    const tex = tagTexture(f.name);
    const face = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55 });
    const card = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.033, 0.0012), [mats.card, mats.card, mats.card, mats.card, face, face]);
    card.position.set(0, 0.031, -0.006);
    card.rotation.x = -0.3;
    card.castShadow = true;
    tag.add(card);
    const clip = new THREE.Mesh(mergeGeometries([
      xf(rbox(0.014, 0.018, 0.0012, 0.0004, 1), [0, 0.006, -0.0052]),
      xf(rbox(0.014, 0.0012, 0.008, 0.0004, 1), [0, 0.0012, -0.0015]),
      xf(rbox(0.014, 0.012, 0.0012, 0.0004, 1), [0, -0.0045, 0.0022]),
      xf(cyl(0.0012, 0.014, 6).toNonIndexed(), [0, 0.016, -0.004]),
    ]), clipMat);
    clip.castShadow = true;
    tag.add(clip);
    root.add(tag);
    group.add(root);
    pans.push(root);
  });

  // The column for bought flavours: it stands there once there is the first of them, and a well
  // without a pan has a lid on. The gas hose goes in and out along its foot, between two pans.
  const extra = new THREE.Group(), lids = [];
  extra.name = 'more-tubs';
  group.add(extra);
  {
    const E = new Batch(), x0 = rx1 + 0.0005, x1 = more[0][0] + P.w / 2 + 0.007, z0 = Math.min(...more.map((c) => c[1])) - P.d / 2 - 0.012, z1 = rz1;
    const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, H = LAYOUT.hose, wide = 0.023, high = 0.021;
    E.add(mats.rack, wellPlate(more, cx, cz, w, d));
    E.add(mats.rack, xf(skirt(w, d, 0.006, yPlate - yTop, [[-w / 2, H.zIn - cz], [w / 2, H.zOut - cz]], wide, high), [cx, yTop, cz]));
    for (const [x, z] of [[x0, H.zIn], [x1, H.zOut]]) {
      for (const s of [-1, 1]) E.add(mats.black, xf(rbox(0.003, high, 0.002, 0.0008, 1), [x, yTop + high / 2, z + s * wide / 2]));
      E.add(mats.black, xf(rbox(0.003, 0.002, wide + 0.002, 0.0008, 1), [x, yTop + high, z]));
    }
    for (const sx of [-1, 1]) E.add(mats.dark, xf(new THREE.SphereGeometry(0.0042, 10, 6), [cx + sx * (w / 2 - 0.02), yTop + 0.012, z1], [0, 0, 0], [1, 1, 0.45]));
    E.build(extra);
    const cap = Math.min(P.w, P.d) / 2 - 0.004;
    const lid = mergeGeometries([
      loftRR(P.w - 0.003, P.d - 0.004, 0.02, [[0.0012, 0], [0, 0.0008], [0, 0.0022], [0.0012, 0.003], [0.0085, 0.0034], [0.0115, 0.0068], [0.0135, 0.0078], [0.05, 0.0084], [cap, 0.0086]], 8),
      xf(new THREE.TorusGeometry(0.019, 0.0032, 10, 24, Math.PI), [0, 0.0078, 0], [0, 0, 0], [1, 0.8, 1]),
    ].map((g) => worldUV(g, 1)));
    more.forEach(([x, z], k) => {
      const m = new THREE.Mesh(lid, panMat);
      m.position.set(x, yPlate, z); m.castShadow = m.receiveShadow = true;
      m.userData.pan = FLAVORS.findIndex((f) => f.buy) + k;
      extra.add(m); lids.push(m);
    });
  }
  // Puts out the pans of the flavours in `owned`, a list of entries of FLAVORS.
  const stock = (owned) => {
    pans.forEach((p, i) => { p.visible = owned.includes(FLAVORS[i]); });
    for (const l of lids) l.visible = !pans[l.userData.pan].visible;
    extra.visible = owned.some((f) => f.buy);
  };
  stock(FLAVORS.filter((f) => !f.buy));

  // ---------- finished-cake rack ----------
  const TR = LAYOUT.tray, [tx, ty, tz] = TR.center;
  {
    const paperT = 0.0006, wr = 0.0015, yWire = ty - paperT - wr;
    const loop = (w, d, r, y, rad) => {
      const pts = roundedRect(new THREE.Shape(), w, d, r).getPoints(8).map((p) => new THREE.Vector3(tx + p.x, y, tz + p.y));
      return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.1), 160, rad, 8, true);
    };
    B.add(mats.wire, loop(TR.w - 0.006, TR.d - 0.006, 0.022, yWire - 0.0015, 0.003));
    const n = Math.floor((TR.w - 0.03) / 0.0125);
    for (let k = 0; k <= n; k++) B.add(mats.wire, xf(cyl(wr, TR.d - 0.008, 6), [tx + (k - n / 2) * 0.0125, yWire, tz], [Math.PI / 2, 0, 0]));
    for (const z of [-0.13, 0, 0.13]) B.add(mats.wire, xf(cyl(0.0022, TR.w - 0.008, 6), [tx, yWire - wr - 0.0022, tz + z], [0, 0, Math.PI / 2]));
    for (const sx of [-1, 0, 1]) for (const sz of [-1, 1]) {
      const fx = tx + sx * (TR.w / 2 - 0.035), fz = tz + sz * (TR.d / 2 - 0.006);
      const yl = yWire - 0.003;
      const foot = new THREE.CatmullRomCurve3([
        new THREE.Vector3(fx - 0.022, yl, fz), new THREE.Vector3(fx - 0.018, yl - 0.012, fz + sz * 0.002), new THREE.Vector3(fx - 0.012, yTop + 0.006, fz + sz * 0.004),
        new THREE.Vector3(fx, yTop + 0.003, fz + sz * 0.005),
        new THREE.Vector3(fx + 0.012, yTop + 0.006, fz + sz * 0.004), new THREE.Vector3(fx + 0.018, yl - 0.012, fz + sz * 0.002), new THREE.Vector3(fx + 0.022, yl, fz),
      ]);
      B.add(mats.wire, new THREE.TubeGeometry(foot, 24, 0.0028, 6, false));
    }
    const paperTex = canvasTex(512, 432, (c, w, h) => {
      c.fillStyle = '#f4f0e6'; c.fillRect(0, 0, w, h);
      const r2 = mulberry32(31);
      for (let k = 0; k < 26; k++) {
        const x = r2() * w, y = r2() * h, r = 6 + r2() * 26;
        const g = c.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, 'rgba(206,178,112,0.30)'); g.addColorStop(0.7, 'rgba(206,178,112,0.16)'); g.addColorStop(1, 'rgba(206,178,112,0)');
        c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
      }
      c.strokeStyle = 'rgba(120,110,90,0.16)'; c.lineWidth = 2;
      c.beginPath(); c.moveTo(w / 2 + 3, 0); c.lineTo(w / 2 - 2, h); c.moveTo(0, h / 2 - 4); c.lineTo(w, h / 2 + 3); c.stroke();
    });
    const paper = new THREE.Mesh(new THREE.BoxGeometry(TR.w - 0.022, paperT, TR.d - 0.022), new THREE.MeshStandardMaterial({ map: paperTex, color: 0xb9b3a6, roughness: 0.78 }));
    paper.position.set(tx, ty - paperT / 2, tz);
    paper.castShadow = paper.receiveShadow = true;
    group.add(paper);
  }

  // ---------- heat lamp ----------
  {
    const [Lx, Ly, Lz] = LAYOUT.lamp.pos;
    const bx = TR.center[0] + TR.w / 2 + 0.038, bz = C.zMin + 0.062;
    B.add(mats.wire, xf(cyl(0.024, 0.005, 28), [bx, yTop + 0.0025, bz]));
    B.add(mats.wire, xf(cyl(0.012, 0.022, 20, 0.0095), [bx, yTop + 0.016, bz]));
    for (const a of [0.5, 2.6, 4.7]) rivets.push([bx + Math.cos(a) * 0.017, yTop + 0.005, bz + Math.sin(a) * 0.017, 0, 1, 0]);
    const yPole = Ly - 0.02;
    B.add(mats.wire, xf(cyl(0.008, yPole - yTop, 16), [bx, (yPole + yTop) / 2, bz]));
    B.add(mats.wire, xf(cyl(0.0105, 0.03, 16), [bx, yPole, bz]));
    const neck = new THREE.CatmullRomCurve3([
      new THREE.Vector3(bx, yPole, bz), new THREE.Vector3(bx, yPole + 0.1, bz), new THREE.Vector3(bx - 0.03, Ly + 0.17, bz + 0.02),
      new THREE.Vector3(bx - 0.13, Ly + 0.215, bz + 0.09), new THREE.Vector3(Lx + 0.06, Ly + 0.19, Lz - 0.03),
      new THREE.Vector3(Lx, Ly + 0.13, Lz), new THREE.Vector3(Lx, Ly + 0.085, Lz),
    ]);
    const segs = 260, rad = 10;
    const ng = new THREE.TubeGeometry(neck, segs, 0.0074, rad, false);
    {
      const pos = ng.attributes.position, nor = ng.attributes.normal;
      for (let k = 0; k < pos.count; k++) {
        const ring = Math.floor(k / (rad + 1));
        const o = (ring % 2 ? 1 : -1) * 0.0011;
        pos.setXYZ(k, pos.getX(k) + nor.getX(k) * o, pos.getY(k) + nor.getY(k) * o, pos.getZ(k) + nor.getZ(k) * o);
      }
      ng.computeVertexNormals();
    }
    B.add(mats.wire, ng);
    const V = (a) => a.map(([r, y]) => new THREE.Vector2(r, Ly + y));
    B.add(mats.wire, xf(cyl(0.0105, 0.022, 16), [Lx, Ly + 0.088, Lz]));
    B.add(mats.ceramic, xf(new THREE.LatheGeometry(V([[0, 0.08], [0.019, 0.08], [0.0225, 0.076], [0.0225, 0.05], [0.026, 0.047], [0.026, 0.04]]), 32), [Lx, 0, Lz]));
    B.add(mats.shade, xf(new THREE.LatheGeometry(V([
      [0.0245, 0.052], [0.031, 0.05], [0.048, 0.042], [0.068, 0.027], [0.086, 0.006], [0.099, -0.02], [0.106, -0.045], [0.1075, -0.052], [0.1095, -0.054], [0.1085, -0.0565],
    ]), 64), [Lx, 0, Lz]));
    B.add(mats.dome, xf(new THREE.LatheGeometry(V([
      [0.1085, -0.0565], [0.1062, -0.052], [0.1048, -0.045], [0.0978, -0.0205], [0.085, 0.0048], [0.0672, 0.0256], [0.0474, 0.0406], [0.0245, 0.0495],
    ]), 64), [Lx, 0, Lz]));
    const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x6a1206, roughness: 0.12, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.08, emissive: 0xff3a10, emissiveIntensity: 0.55 });
    const bulbBody = new THREE.Mesh(xf(new THREE.LatheGeometry(V([[0.0135, 0.045], [0.0145, 0.03], [0.02, 0.012], [0.034, -0.012], [0.045, -0.03], [0.0475, -0.04], [0.046, -0.046]]), 40), [Lx, 0, Lz]), glassMat);
    const face = M.emissive(0xff5a1c, 3.2);
    face.color.set(0x7a2008);
    const bulbFace = new THREE.Mesh(xf(new THREE.LatheGeometry(V([[0.046, -0.046], [0.042, -0.05], [0.03, -0.0535], [0.015, -0.0552], [0, -0.0556]]), 40), [Lx, 0, Lz]), face);
    group.add(bulbBody, bulbFace);
    B.add(mats.black, xf(cyl(0.0125, 0.012, 16), [bx, yTop + 0.25, bz]));
    B.add(mats.black, xf(rbox(0.016, 0.03, 0.012, 0.003), [bx, yTop + 0.25, bz + 0.012]));
    const cord = new THREE.CatmullRomCurve3([
      new THREE.Vector3(bx, yTop + 0.24, bz + 0.014), new THREE.Vector3(bx + 0.006, yTop + 0.12, bz + 0.02), new THREE.Vector3(bx + 0.018, yTop + 0.012, bz + 0.03),
      new THREE.Vector3(bx + 0.03, yTop + 0.004, bz + 0.012), new THREE.Vector3(C.xMax - 0.03, yTop + 0.004, bz - 0.02), new THREE.Vector3(C.xMax - 0.022, yTop + 0.003, C.zMin + 0.03),
    ]);
    B.add(mats.black, new THREE.TubeGeometry(cord, 40, 0.0028, 6, false));
  }

  // ---------- sneeze guard ----------
  {
    const G = LAYOUT.guard, lean = 0.04, gh = G.yTop - yTop;
    const gm = new THREE.Matrix4().compose(new THREE.Vector3(0, yTop, G.z - lean * gh / 2), new THREE.Quaternion().setFromEuler(new THREE.Euler(lean, 0, 0)), new THREE.Vector3(1, 1, 1));
    const x0 = C.xMin + 0.034, x1 = C.xMax - 0.034, xm = (x0 + x1) / 2, len = x1 - x0;
    B.add(mats.sheet, xf(rbox(len, 0.014, 0.016, 0.002), [xm, 0.007, 0]), gm);
    B.add(mats.sheet, xf(rbox(len + 0.004, 0.012, 0.015, 0.003), [xm, gh - 0.006, 0]), gm);
    const posts = [x0 + 0.009, xm, x1 - 0.009];
    for (const x of posts) B.add(mats.sheet, xf(rbox(0.018, gh - 0.004, 0.018, 0.0025), [x, gh / 2, 0]), gm);
    for (const x of posts) {
      const sh = new THREE.Shape();
      sh.moveTo(0, 0); sh.lineTo(0.058, 0); sh.lineTo(0.058, 0.006); sh.lineTo(0.008, 0.1); sh.lineTo(0, 0.1); sh.lineTo(0, 0);
      const g = new THREE.ExtrudeGeometry(sh, { depth: 0.003, bevelEnabled: false });
      g.rotateY(-Math.PI / 2);
      B.add(mats.sheet, xf(g, [x + 0.0015, 0.001, 0.008]), gm);
      B.add(mats.sheet, xf(rbox(0.036, 0.003, 0.052, 0.001, 1), [x, yTop + 0.0015, G.z + 0.03]));
      for (const s of [-1, 1]) rivets.push([x + s * 0.011, yTop + 0.003, G.z + 0.04, 0, 1, 0]);
      rivets.push([x + 0.003, yTop + 0.06, G.z + 0.012, 1, 0, 0]);
    }
    const glass = M.glass.clone();
    // The bulbs light up the tint itself: a pale one veils whoever stands behind it in grey.
    glass.color.set(0x4a514e);
    for (let k = 0; k < 2; k++) {
      const a = posts[k] + 0.007, b = posts[k + 1] - 0.007;
      const g = rbox(b - a, gh - 0.016, 0.005, 0.001, 1);
      xf(g, [(a + b) / 2, gh / 2, 0]).applyMatrix4(gm);
      const pane = new THREE.Mesh(g, glass);
      pane.renderOrder = 5;
      group.add(pane);
      for (const fx of [0.22, 0.78]) for (const y of [0.012, gh - 0.011]) {
        B.add(mats.black, xf(rbox(0.03, 0.004, 0.0066, 0.001, 1), [a + (b - a) * fx, y + (y < 0.1 ? 0.003 : -0.003), 0]), gm);
      }
    }
  }

  // ---------- worktop dressing ----------
  // Kraft bags stood upright in a wire holder behind the grill.
  {
    const hx = -0.28, hz = -0.3;
    for (let k = 0; k < 6; k++) B.add(k % 2 ? mats.kraft : mats.kraftDark, xf(rbox(0.12, 0.175, 0.0016, 0.0006, 1), [hx + (rnd() - 0.5) * 0.004, yTop + 0.092 + (rnd() - 0.5) * 0.004, hz - 0.012 + k * 0.0042], [-0.16 + (rnd() - 0.5) * 0.02, 0, (rnd() - 0.5) * 0.02]));
    const wirePts = [
      [-0.066, 0.003, -0.03], [-0.066, 0.003, 0.02], [-0.066, 0.075, 0.02], [0.066, 0.075, 0.02], [0.066, 0.003, 0.02], [0.066, 0.003, -0.03],
      [0.066, 0.11, -0.05], [-0.066, 0.11, -0.05], [-0.066, 0.003, -0.03],
    ].map(([x, y, z]) => new THREE.Vector3(hx + x, yTop + y, hz + z));
    B.add(mats.wire, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(wirePts, false, 'catmullrom', 0.04), 120, 0.0018, 6, false));
  }
  // Flat-folded white card boxes with one assembled box on top.
  {
    const bx = -0.775, bz = -0.285;
    for (let k = 0; k < 11; k++) {
      B.add(mats.card, xf(rbox(0.2, 0.0032, 0.145, 0.001, 1), [bx + (rnd() - 0.5) * 0.008, yTop + 0.0018 + k * 0.0034, bz + (rnd() - 0.5) * 0.008], [0, (rnd() - 0.5) * 0.09, 0]));
    }
    const y0 = yTop + 11 * 0.0034 + 0.001;
    B.add(mats.card, xf(rbox(0.17, 0.05, 0.115, 0.002, 2), [bx - 0.005, y0 + 0.025, bz], [0, 0.12, 0]));
    B.add(mats.cardEdge, xf(new THREE.BoxGeometry(0.1712, 0.0008, 0.1162), [bx - 0.005, y0 + 0.039, bz], [0, 0.12, 0]));
    B.add(mats.card, xf(rbox(0.07, 0.016, 0.001, 0.0004, 1), [bx - 0.005 + Math.sin(0.12) * 0.058, y0 + 0.031, bz + Math.cos(0.12) * 0.058], [0, 0.12, 0]));
  }
  // Tissue box.
  {
    const tex = canvasTex(256, 256, (c, w, h) => {
      c.fillStyle = '#8fc7dc'; c.fillRect(0, 0, w, h);
      const r2 = mulberry32(9);
      for (let k = 0; k < 40; k++) {
        c.fillStyle = ['#ffffff', '#f6e06a', '#f3a7b8', '#5aa0c4'][k % 4];
        const x = r2() * w, y = r2() * h, r = 5 + r2() * 12;
        for (let p = 0; p < 5; p++) { c.beginPath(); c.arc(x + Math.cos(p * 1.257) * r, y + Math.sin(p * 1.257) * r, r * 0.62, 0, 7); c.fill(); }
      }
      c.fillStyle = '#1f5f86'; c.fillRect(0, h * 0.78, w, h * 0.22);
      c.fillStyle = '#fff'; c.font = `700 34px ${SANS}`; c.textAlign = 'center'; c.fillText('柔韌面紙', w / 2, h * 0.93);
    });
    const tm = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 });
    const bx = -0.6, bz = -0.284, bh = 0.075;
    const box = new THREE.Mesh(rbox(0.115, bh, 0.225, 0.003, 2), tm);
    box.position.set(bx, yTop + bh / 2, bz);
    box.castShadow = box.receiveShadow = true;
    group.add(box);
    B.add(mats.black, xf(cyl(1, 0.0006, 28), [bx, yTop + bh + 0.0002, bz], [0, 0, 0], [0.026, 1, 0.07]));
    const tg = new THREE.SphereGeometry(1, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.62);
    const tf = makeFbm(61, 4, 3, 0.6), tp = tg.attributes.position;
    for (let k = 0; k < tp.count; k++) {
      const x = tp.getX(k), y = tp.getY(k), z = tp.getZ(k);
      const a = Math.atan2(z, x) / (Math.PI * 2) + 0.5;
      const pleat = 1 + 0.22 * Math.sin(a * Math.PI * 2 * 7 + y * 3) * (1 - y * 0.4) + (tf(a, y * 0.5 + 0.5) - 0.5) * 0.5;
      tp.setXYZ(k, x * pleat * 0.016 * (0.5 + 0.8 * (1 - y)), (y + 0.3) * 0.05, z * pleat * 0.045 * (0.45 + 0.8 * (1 - y)));
    }
    tg.computeVertexNormals();
    const tissue = new THREE.Mesh(tg, new THREE.MeshStandardMaterial({ color: 0xfbfbf8, roughness: 0.95, side: THREE.DoubleSide }));
    tissue.position.set(bx, yTop + bh - 0.012, bz);
    tissue.castShadow = true;
    group.add(tissue);
  }
  // Hand-written price card, tent-folded so both sides read.
  {
    const tex = priceTexture();
    const face = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 });
    const bw = 0.17, bh = 0.118, a = 0.24, px = -0.118, pz = -0.315;
    for (const s of [-1, 1]) {
      const board = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, 0.002), [mats.card, mats.card, mats.card, mats.card, face, mats.card]);
      board.rotation.order = 'YXZ';
      board.rotation.set(-a, s > 0 ? 0 : Math.PI, 0);
      board.position.set(px, yTop + Math.cos(a) * bh / 2, pz + s * Math.sin(a) * bh / 2);
      board.castShadow = board.receiveShadow = true;
      group.add(board);
    }
    B.add(mats.black, xf(rbox(bw * 0.5, 0.012, 0.006, 0.002, 1), [px, yTop + Math.cos(a) * bh + 0.001, pz]));
  }
  // Squeeze bottle.
  {
    const V = (pts) => pts.map(([r, y]) => new THREE.Vector2(r, y));
    const bx = -0.02, bz = -0.2;
    const body = M.plastic(0xe6d9a2, 0.38);
    body.transparent = true; body.opacity = 0.85;
    B.add(body, xf(new THREE.LatheGeometry(V([[0, 0], [0.024, 0], [0.028, 0.003], [0.029, 0.012], [0.0282, 0.05], [0.029, 0.09], [0.0285, 0.128], [0.024, 0.142], [0.017, 0.15], [0.016, 0.158]]), 36), [bx, yTop, bz]));
    B.add(mats.brake, xf(new THREE.LatheGeometry(V([[0.0185, 0.15], [0.019, 0.166], [0.016, 0.17], [0.008, 0.176], [0.0045, 0.2], [0.0028, 0.212], [0, 0.2125]]), 28), [bx, yTop, bz]));
  }
  // Coin tray with change.
  {
    const [bx, , bz] = LAYOUT.coins;
    B.add(M.plastic(0x2f7d5b, 0.4), xf(loftRR(0.15, 0.105, 0.02, [
      [0.07, 0], [0.012, 0], [0.006, 0.002], [0.0015, 0.012], [0, 0.0135], [0.0012, 0.0148], [0.003, 0.0142], [0.0075, 0.004], [0.013, 0.0022], [0.052, 0.0022],
    ], 8), [bx, yTop, bz], [0, -0.08, 0]));
    const nickel = new THREE.MeshStandardMaterial({ color: 0xc9c7c0, metalness: 0.7, roughness: 0.38 });
    const gold = new THREE.MeshStandardMaterial({ color: 0xc8a955, metalness: 0.7, roughness: 0.38 });
    const coins = [[-0.035, 0.012, 0, 0], [-0.03, 0.01, 1, 0], [-0.012, -0.014, 0, 0], [0.01, 0.006, 0, 1], [0.014, 0.004, 1, 1], [0.012, 0.007, 2, 0], [0.036, -0.01, 0, 0], [0.04, 0.016, 0, 1], [-0.004, 0.02, 0, 0], [-0.04, -0.016, 0, 0], [0.02, -0.02, 0, 0]];
    for (const [x, z, lvl, g] of coins) B.add(g ? gold : nickel, xf(cyl(g ? 0.014 : 0.013, 0.0019, 24), [bx + x, yTop + 0.0033 + lvl * 0.002, bz + z], [(rnd() - 0.5) * 0.05, 0, (rnd() - 0.5) * 0.05]));
  }
  // Cash tin beside the coin tray, and a folded cloth between the cake rack and the tool rests.
  {
    const V = (pts) => pts.map(([r, y]) => new THREE.Vector2(r, y));
    const tin = M.paint(0xa81e22, 0.35);
    const bx = 0.215, bz = -0.335;
    B.add(tin, xf(new THREE.LatheGeometry(V([[0, 0], [0.04, 0], [0.043, 0.002], [0.043, 0.05]]), 40), [bx, yTop, bz]));
    B.add(M.brass, xf(new THREE.LatheGeometry(V([[0.0436, 0.046], [0.0446, 0.047], [0.0446, 0.058], [0.043, 0.0605], [0.036, 0.0605], [0.034, 0.0625], [0, 0.0625]]), 40), [bx, yTop, bz]));
    B.add(M.brass, xf(cyl(0.006, 0.006, 16), [bx, yTop + 0.065, bz]));

    const stripe = canvasTex(64, 64, (c, w, h) => {
      c.fillStyle = '#efece2'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#3d6fb4'; c.fillRect(0, 10, w, 5); c.fillRect(0, 20, w, 2); c.fillRect(0, 48, w, 5); c.fillRect(0, 41, w, 2);
    });
    stripe.wrapS = stripe.wrapT = THREE.RepeatWrapping; stripe.repeat.set(9, 9);
    const cloth = M.canvas.clone();
    cloth.map = stripe; cloth.color.set(0xffffff); cloth.roughness = 0.95; cloth.side = THREE.FrontSide;
    const cf = makeFbm(88, 3, 3, 0.5);
    const layers = [[0.13, 0.088, 0, 0], [0.126, 0.084, 0.004, -0.05], [0.12, 0.08, -0.003, 0.04]];
    layers.forEach(([w, d, off, yaw], k) => {
      const g = rbox(w, 0.007, d, 0.0033, 5);
      const p = g.attributes.position;
      for (let q = 0; q < p.count; q++) p.setY(q, p.getY(q) + (cf(p.getX(q) / w + 0.5, p.getZ(q) / d + 0.5 + k * 0.3) - 0.5) * 0.004);
      g.computeVertexNormals();
      B.add(cloth, xf(g, [0.565 + off, yTop + 0.0042 + k * 0.0066, 0.105 + off], [0, 0.1 + yaw, 0]));
    });
  }

  // ---------- lower shelf stock ----------
  bucket(B, mats, -0.64, yShelf, 0.04, 0.5, mats.lidA);
  bucket(B, mats, -0.29, yShelf, -0.12, 2.1, mats.lidB);
  {
    const spare = panMat.clone();
    spare.side = THREE.DoubleSide;
    for (let k = 0; k < 5; k++) {
      B.add(spare, xf(panGeo.clone(), [0.03 + (rnd() - 0.5) * 0.004, yShelf + P.h - 0.001 + k * 0.015, 0.22 + (rnd() - 0.5) * 0.004], [0, 0.2 + (rnd() - 0.5) * 0.05, 0]));
    }
    B.add(spare, xf(panGeo.clone(), [-0.01, yShelf + P.h - 0.001, -0.02], [0, -0.3, 0]));
  }
  {
    const carton = (w, h, d, x, z, yaw, y = yShelf) => {
      B.add(mats.kraftDark, xf(rbox(w, h, d, 0.004, 2), [x, y + h / 2, z], [0, yaw, 0]));
      B.add(mats.tape, xf(rbox(w + 0.0012, 0.0006, 0.05, 0.0002, 1), [x, y + h + 0.0002, z], [0, yaw, 0]));
      for (const s of [-1, 1]) B.add(mats.tape, xf(new THREE.BoxGeometry(0.0006, 0.06, 0.05), [x + Math.cos(yaw) * s * (w / 2 + 0.0003), y + h - 0.03, z - Math.sin(yaw) * s * (w / 2 + 0.0003)], [0, yaw, 0]));
      return y + h;
    };
    const top = carton(0.42, 0.27, 0.3, 0.5, -0.14, 0.07);
    carton(0.3, 0.2, 0.2, 0.62, 0.24, -0.12);
    const label = canvasTex(512, 256, (c, w, h) => {
      c.clearRect(0, 0, w, h);
      c.fillStyle = '#a3241d'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.font = `900 96px ${SANS}`; c.fillText('中筋麵粉', w / 2, 92);
      c.font = `700 44px ${SANS}`; c.fillText('22 kg ・ 請勿重壓', w / 2, 188);
      c.strokeStyle = '#a3241d'; c.lineWidth = 8; c.strokeRect(14, 14, w - 28, h - 28);
    });
    const lab = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.15), new THREE.MeshStandardMaterial({ map: label, transparent: true, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2 }));
    lab.position.set(0.5 + Math.sin(0.07) * 0.1508, yShelf + 0.14, -0.14 + Math.cos(0.07) * 0.1508);
    lab.rotation.y = 0.07;
    group.add(lab);

    const st = stripeTexture();
    st.repeat.set(2, 1);
    const bagMat = new THREE.MeshPhysicalMaterial({ map: st, roughness: 0.32, clearcoat: 0.4, clearcoatRoughness: 0.3, side: THREE.DoubleSide });
    const roll = new THREE.Mesh(xf(new THREE.CylinderGeometry(0.055, 0.055, 0.27, 40, 1, true), [0, 0, 0], [0, 0, Math.PI / 2]), bagMat);
    // Cylinder UVs run around the circumference; stripes should band along the axis.
    { const uv = roll.geometry.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getY(k), uv.getX(k)); }
    roll.position.set(0.47, top + 0.055, -0.13);
    roll.rotation.y = 0.2;
    roll.castShadow = roll.receiveShadow = true;
    group.add(roll);
    const flapG = new THREE.PlaneGeometry(0.27, 0.16, 1, 12);
    {
      const p = flapG.attributes.position;
      for (let k = 0; k < p.count; k++) {
        const t = 0.5 - p.getY(k) / 0.16;
        const ang = Math.min(t * 0.16 / 0.055, 1.25), rest = Math.max(t * 0.16 - 1.25 * 0.055, 0);
        p.setXYZ(k, p.getX(k), Math.cos(ang) * 0.0555 - rest * Math.sin(1.25), Math.sin(ang) * 0.0555 + rest * Math.cos(1.25) + Math.sin(p.getX(k) * 40 + t * 9) * 0.003 * t);
      }
      flapG.computeVertexNormals();
      const uv = flapG.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k), uv.getY(k) * 0.4);
    }
    const flap = new THREE.Mesh(flapG, bagMat);
    flap.position.copy(roll.position); flap.rotation.y = 0.2;
    flap.castShadow = true;
    group.add(flap);
    for (const s of [-1, 1]) {
      B.add(mats.kraft, xf(new THREE.RingGeometry(0.02, 0.0548, 32), [0.47 + Math.cos(0.2) * s * 0.1352, top + 0.055, -0.13 - Math.sin(0.2) * s * 0.1352], [0, 0.2 + s * Math.PI / 2, 0]));
    }
  }

  B.build(group);

  // ---------- rivets / screw heads ----------
  {
    const g = new THREE.SphereGeometry(1, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2);
    g.scale(0.0042, 0.0019, 0.0042);
    const im = new THREE.InstancedMesh(g, M.stainlessDark, rivets.length);
    const o = new THREE.Object3D(), up = new THREE.Vector3(0, 1, 0), n = new THREE.Vector3();
    rivets.forEach(([x, y, z, nx, ny, nz], k) => {
      o.position.set(x, y, z);
      o.quaternion.setFromUnitVectors(up, n.set(nx, ny, nz).normalize());
      o.updateMatrix();
      im.setMatrixAt(k, o.matrix);
    });
    im.castShadow = false; im.receiveShadow = true;
    group.add(im);
  }

  return { group, pans, stock, update() {} };
}
