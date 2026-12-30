import * as THREE from 'three';
import { Skin, blend, hit, hex, mix, spot, step, tint, feltBump } from './kit.js';

// Animals who stop at the stall. Metres, origin on the ground between the feet, facing +Z.
// Joints: parts.head, parts.ears[], parts.arms[] (shoulder) > elbow > hand, parts.legs[], parts.tail.
const NECK = 1.075, FACE = 0.155;      // the head turns about the neck; the face sits FACE above it
const SHOULDER = [0.108, 0.968, 0.01], HIP = [0.074, 0.43, 0];
const DARK = '#140d0b';

const BODY = [[[0, 0.63, 0], [0.152, 0.235, 0.132]], [[0, 0.93, 0], [0.122, 0.17, 0.104], 0.12], [[0, 0.6, 0.035], [0.12, 0.17, 0.115], 0.08], [[0, 1.06, -0.01], [0.072, 0.075, 0.068], 0.07]];
const stripe = (x, at, w) => 1 - step(w * 0.7, w * 1.25, Math.abs(x - at));

export const SPECIES = {
  cat: {
    name: '橘貓', arms: [-0.42, -1.75, 0.16],
    head: [[[0, 0, 0], [0.176, 0.15, 0.148]], [[0.088, -0.048, 0.045], [0.088, 0.078, 0.09], 0.07, 1], [[0.028, -0.052, 0.132], [0.042, 0.034, 0.036], 0.035, 1], [[0, -0.085, 0.112], [0.04, 0.028, 0.03], 0.03]],
    fur: '#b5601c', paw: '#e3cfae',
    paintHead(x, y, z) {
      const base = mix(hex('#b5601c'), hex('#a04f14'), step(0.05, 0.16, y)), line = hex('#5e2a0b');
      let c = base;
      const top = step(0.045, 0.062, y) * step(-0.12, -0.06, z);
      c = mix(c, line, top * Math.max(stripe(x, 0, 0.0085), stripe(Math.abs(x), 0.032 + (y - 0.06) * 0.1, 0.0075) * step(0.06, 0.075, y)));
      const side = step(0.112, 0.13, Math.abs(x) + z * 0.12);
      c = mix(c, line, side * Math.max(stripe(y + Math.abs(x) * 0.25, 0.022, 0.0075), stripe(y + Math.abs(x) * 0.25, -0.018, 0.0075)) * step(-0.1, -0.05, z));
      return mix(c, hex('#e3cfae'), Math.max(spot(x, y, 0, -0.082, 0.082, 0.05) * step(0.02, 0.06, z), spot(Math.abs(x), y, 0.03, -0.05, 0.034, 0.027) * step(0.1, 0.12, z)));
    },
    paintBody(x, y, z) {
      let c = hex('#b5601c');
      c = mix(c, hex('#5e2a0b'), step(0.085, 0.105, Math.abs(x)) * Math.max(...[0.52, 0.6, 0.68, 0.76, 0.84].map((h) => stripe(y + z * 0.1, h, 0.011))));
      return mix(c, hex('#e3cfae'), spot(x, y, 0, 0.7, 0.088, 0.25) * step(0, 0.03, z));
    },
    ears: { at: [0.112, 0.098, -0.012], tilt: -0.5, size: 0.86, shape: [[[0, 0.02, 0], [0.058, 0.044, 0.027]], [[0, 0.058, 0], [0.034, 0.04, 0.018], 0.05], [[0, 0.09, 0], [0.012, 0.02, 0.011], 0.05], [[0, 0.036, 0.034], [0.034, 0.05, 0.018], -0.012]], inner: '#c06a58', innerAt: [0, 0.032, 0.031, 0.046] },
    tail: { pts: [[0, 0, 0], [0.03, -0.06, -0.12], [0.1, 0.02, -0.18], [0.12, 0.17, -0.16]], r: () => 0.026, tip: '#e3cfae' },
    eyes: { at: [0.069, 0.014], r: [0.0185, 0.022], color: '#140d0b' }, nose: { at: [0, -0.034], r: [0.0125, 0.0085], color: '#a8483f' },
    mouth: { y: -0.056, w: 0.03, kind: 'cat' }, whiskers: true, blush: '#c9503a',
    wear: (k) => k.scarf('#1f5a5c', '#d8c9a4'),
  },
  shiba: {
    name: '柴犬', arms: [-0.45, -1.6, 0.14],
    head: [[[0, 0.01, -0.005], [0.16, 0.146, 0.142]], [[0.098, -0.05, 0.03], [0.086, 0.078, 0.085], 0.06, 1], [[0, -0.045, 0.12], [0.056, 0.044, 0.066], 0.04]],
    fur: '#a8571b', paw: '#eadcc4',
    paintHead(x, y, z) {
      let c = mix(hex('#a8571b'), hex('#8f4513'), step(0.06, 0.15, y)); const w = hex('#eadcc4');
      const cheek = Math.max(spot(Math.abs(x), y, 0.088, -0.05, 0.07, 0.062), spot(x, y, 0, -0.075, 0.11, 0.055)) * step(-0.02, 0.03, z);
      c = mix(c, w, cheek);
      c = mix(c, w, spot(Math.abs(x), y, 0.044, 0.062, 0.02, 0.0125) * step(0.05, 0.08, z));
      return mix(c, w, spot(x, y, 0, -0.045, 0.05, 0.036) * step(0.12, 0.135, z));
    },
    paintBody(x, y, z) {
      const blue = hex('#1b2f55'), white = hex('#d9d2c2'), open = 0.03 + Math.max(0, 0.98 - y) * 0.02, a = Math.abs(x);
      let c = mix(hex('#a8571b'), hex('#eadcc4'), spot(x, y, 0, 0.72, 0.09, 0.36) * step(0, 0.03, z));
      const coat = step(0.565, 0.57, y) * (z > 0 ? step(open, open + 0.003, a) : 1);
      c = mix(c, blue, coat);
      if (z > 0) c = mix(c, white, coat * (1 - step(open + 0.02, open + 0.023, a)));
      return mix(c, white, coat * Math.max(stripe(y, 0.6, 0.006), stripe(y, 0.622, 0.004)));
    },
    puffBody: (x, y, z) => 0.009 * step(0.558, 0.572, y) * (z > 0 ? step(0.028, 0.036, Math.abs(x)) : 1),
    sleeve: ['#1b2f55', '#d9d2c2'],
    ears: { at: [0.1, 0.106, -0.012], tilt: -0.36, size: 0.86, shape: [[[0, 0.018, 0], [0.047, 0.044, 0.029]], [[0, 0.055, 0], [0.026, 0.034, 0.018], 0.045], [[0, 0.076, 0], [0.012, 0.018, 0.012], 0.04], [[0, 0.03, 0.036], [0.025, 0.044, 0.018], -0.012]], inner: '#d9bfa0', innerAt: [0, 0.03, 0.024, 0.04] },
    tail: { pts: [[0, 0, 0], [0, 0.07, -0.09], [0.03, 0.17, -0.1], [0.05, 0.19, -0.02], [0.05, 0.13, 0.0]], r: (t) => 0.036 + Math.sin(t * Math.PI) * 0.014, tip: '#eadcc4' },
    eyes: { at: [0.057, 0.018], r: [0.0155, 0.0175], color: '#140d0b' }, nose: { at: [0, -0.022], r: [0.019, 0.0135], color: DARK },
    mouth: { y: -0.05, w: 0.034, kind: 'cat' }, blush: '#d0563c',
    wear: (k) => k.headband('#d9d2c2', '#a02a22'),
  },
  bear: {
    name: '台灣黑熊', arms: [-0.3, -1.95, 0.2],
    head: [[[0, 0.005, 0], [0.174, 0.15, 0.15]], [[0.098, -0.05, 0.03], [0.09, 0.078, 0.088], 0.07, 1], [[0, -0.045, 0.125], [0.062, 0.047, 0.058], 0.035]],
    fur: '#0d0b0b', paw: '#191413',
    paintHead(x, y, z) {
      let c = mix(hex('#0f0c0c'), hex('#080707'), step(0, 0.14, y));
      c = mix(c, hex('#a97e52'), spot(x, y, 0, -0.045, 0.062, 0.045, 0.12) * step(0.1, 0.125, z));
      return mix(c, hex('#7a5836'), spot(Math.abs(x), y, 0.05, 0.062, 0.017, 0.009) * step(0.05, 0.08, z));
    },
    paintBody(x, y, z) {
      const a = Math.abs(x), mid = 0.79 + a * 1.05, w = 0.03 - a * 0.1;
      const v = (1 - step(w - 0.004, w + 0.004, Math.abs(y - mid))) * (1 - step(0.105, 0.112, a)) * step(0, 0.02, z);
      return mix(hex('#0d0b0b'), hex('#e6d9bd'), v);
    },
    ears: { at: [0.122, 0.102, -0.012], tilt: -0.5, shape: [[[0, 0.024, 0], [0.05, 0.047, 0.026]], [[0, 0.028, 0.034], [0.032, 0.03, 0.018], -0.012]], inner: '#4a3226', innerAt: [0, 0.027, 0.03, 0.028] },
    tail: { pts: [[0, 0, 0], [0, 0.01, -0.03], [0, 0.02, -0.05]], r: () => 0.036 },
    eyes: { at: [0.06, 0.018], r: [0.0165, 0.0185], color: '#120b09', ring: '#6d4c30' }, nose: { at: [0, -0.022], r: [0.022, 0.0145], color: '#0c0807' },
    mouth: { y: -0.054, w: 0.028, kind: 'smile' }, blush: '#8c3a2c',
    wear: (k) => k.flower('#d9a312', '#8a4a10'),
  },
  rabbit: {
    name: '兔子', arms: [-0.35, -2.05, 0.1],
    head: [[[0, -0.008, 0], [0.148, 0.142, 0.138]], [[0.076, -0.055, 0.05], [0.082, 0.074, 0.08], 0.07, 1], [[0.022, -0.045, 0.128], [0.034, 0.03, 0.03], 0.035, 1]],
    fur: '#cdbfae', paw: '#d8ccbc',
    paintHead(x, y, z) {
      const c = mix(hex('#c2b4a3'), hex('#7d5b3e'), spot(x, z, 0.11, 0.0, 0.082, 0.13, 0.12) * step(-0.03, 0.0, y));
      return mix(c, hex('#ddd2c3'), spot(x, y, 0, -0.06, 0.08, 0.05) * step(0.05, 0.09, z));
    },
    paintBody(x, y, z) {
      const a = Math.abs(x), coral = hex('#a8402f'), bib = z > 0 ? Math.max(step(0.78, 0.785, y) * (1 - step(0.066, 0.069, a)) * (1 - step(0.915, 0.92, y)), 1 - step(0.78, 0.785, y)) : 1 - step(0.78, 0.785, y);
      const strap = step(0.78, 0.785, y) * (1 - step(0.011, 0.014, Math.abs(a - 0.058)));
      let c = mix(hex('#cdbfae'), coral, Math.max(bib, strap));
      if (z > 0) { c = mix(c, hex('#e0b04a'), spot(a, y, 0.056, 0.9, 0.0095, 0.0095, 0.1)); const px = Math.abs(x) / 0.036, py = (y - 0.835) / 0.022; if (Math.abs(px - 1) < 0.06 && Math.abs(py) < 1 || Math.abs(py + 1) < 0.09 && px < 1.05 || Math.abs(py - 1) < 0.09 && px < 1.05) c = mix(c, hex('#e0b04a'), 0.7); }
      return c;
    },
    puffBody: (x, y, z) => 0.008 * Math.max(1 - step(0.775, 0.79, y), step(0.775, 0.785, y) * (1 - step(0.912, 0.924, y)) * (z > 0 ? 1 - step(0.062, 0.072, Math.abs(x)) : 0), 1 - step(0.008, 0.017, Math.abs(Math.abs(x) - 0.058))),
    pants: '#a8402f',
    ears: { at: [0.056, 0.118, -0.02], tilt: -1.12, turn: 0.1, size: 0.94, shape: [[[0, 0.088, 0], [0.034, 0.088, 0.019]], [[0, 0.012, 0], [0.023, 0.035, 0.018], 0.03], [[0, 0.09, 0.024], [0.02, 0.068, 0.014], -0.01]], inner: '#b8604f', innerAt: [0, 0.09, 0.0195, 0.066], right: '#7d5b3e' },
    tail: { pts: [[0, 0, 0], [0, 0.005, -0.03], [0, 0.01, -0.045]], r: () => 0.045, tip: '#ddd2c3' },
    eyes: { at: [0.066, 0.012], r: [0.0175, 0.0225], color: '#2a0f0c' }, nose: { at: [0, -0.03], r: [0.0115, 0.0075], color: '#b0564c' },
    mouth: { y: -0.047, w: 0.024, kind: 'cat' }, teeth: true, blush: '#cf5c49',
  },
  capybara: {
    name: '水豚', arms: [-0.4, -1.5, 0.2],
    head: [[[0, 0.025, -0.02], [0.146, 0.124, 0.135]], [[0, -0.045, 0.075], [0.1, 0.074, 0.1], 0.05], [[0.042, -0.044, 0.135], [0.056, 0.052, 0.045], 0.04, 1], [[0.09, -0.06, 0.0], [0.072, 0.07, 0.085], 0.05, 1]],
    fur: '#6b3f1e', paw: '#371f11',
    paintHead(x, y, z) {
      let c = mix(hex('#6b3f1e'), hex('#502c13'), step(0.03, 0.14, y));
      c = mix(c, hex('#8a5a30'), spot(Math.abs(x), y, 0.098, -0.06, 0.05, 0.05, 0.4) * step(0, 0.04, z));
      return mix(c, hex('#331c0f'), spot(x, y, 0, -0.03, 0.076, 0.046, 0.22) * step(0.1, 0.14, z));
    },
    paintBody: (x, y, z) => mix(hex('#6b3f1e'), hex('#8a5a30'), spot(x, y, 0, 0.68, 0.1, 0.24, 0.4) * step(0, 0.05, z)),
    ears: { at: [0.1, 0.112, -0.05], tilt: -0.55, shape: [[[0, 0.014, 0], [0.027, 0.028, 0.018]], [[0, 0.018, 0.022], [0.016, 0.017, 0.012], -0.008]], inner: '#3c2416', innerAt: [0, 0.018, 0.015, 0.016] },
    eyes: { at: [0.079, 0.034], r: [0.0155, 0.0155], color: '#120b09', sleepy: 0.5 }, nose: { at: [0.021, -0.016], r: [0.0095, 0.007], color: '#0d0705', pair: true },
    mouth: { y: -0.074, w: 0.036, kind: 'flat' }, blush: '#a04a2c',
    wear: (k) => { k.towel('#d6d0c0', '#2f5f86'); k.yuzu(); },
  },
  frog: {
    name: '青蛙', arms: [-0.4, -1.8, 0.18],
    head: [[[0, -0.02, 0], [0.18, 0.125, 0.145]], [[0, -0.05, 0.03], [0.165, 0.085, 0.13], 0.06], [[0.088, 0.088, 0.04], [0.054, 0.054, 0.052], 0.035, 1]],
    fur: '#4d8a2a', paw: '#6aa23a',
    paintHead(x, y, z) {
      let c = mix(hex('#4d8a2a'), hex('#356b1d'), step(0.0, 0.1, y - z * 0.3));
      for (const [a, b] of [[0.035, -0.06], [-0.05, -0.075], [0.0, -0.1], [0.1, -0.06], [-0.11, -0.05]]) c = mix(c, hex('#2a5717'), spot(x, z, a, b, 0.02, 0.016) * step(0.02, 0.05, y));
      return mix(c, hex('#d8d49a'), step(0.052, 0.062, -y - Math.abs(x) * 0.03) * step(-0.05, 0.02, z));
    },
    paintBody(x, y, z) {
      const c = mix(hex('#b98a0c'), hex('#a37706'), step(0.5, 0.42, y));
      const seam = z > 0 ? stripe(x, 0.022, 0.0022) * 0.7 : 0;
      let q = mix(c, hex('#6d4d04'), seam);
      if (z > 0) for (const h of [0.92, 0.82, 0.72, 0.62]) q = mix(q, hex('#4d2c10'), spot(x, y, -0.006, h, 0.0125, 0.0125, 0.12));
      return mix(q, hex('#4d8a2a'), 1 - step(0.43, 0.434, y));
    },
    puffBody: (x, y) => 0.008 + 0.012 * step(0.6, 0.44, y),
    sleeve: ['#b98a0c', '#a37706'], boots: '#b0301f',
    eyes: { at: [0.09, 0.094], r: [0.022, 0.026], color: '#140d0b', ring: '#cfae3a' }, nose: { at: [0.016, 0.004], r: [0.0035, 0.0025], color: '#1d3a10', pair: true },
    mouth: { y: -0.05, w: 0.105, kind: 'wide' }, blush: '#c9643a',
    wear: (k) => k.hood('#b98a0c'),
  },
};

const ball = (r, w = 16, h = 10) => { const g = new THREE.SphereGeometry(1, w, h); g.scale(...(Array.isArray(r) ? r : [r, r, r])); return g; };

export function makeAnimal(id) {
  const S = SPECIES[id], skin = new Skin(), root = new THREE.Group(); root.name = `customer-${id}`;
  const fur = new THREE.MeshPhysicalMaterial({ roughness: 0.95, bumpMap: feltBump(), bumpScale: 0.6, sheen: 0.35, sheenRoughness: 0.55, sheenColor: 0xffe2c4 });
  if (id === 'bear') { fur.sheen = 0; fur.specularIntensity = 0.25; }
  if (id === 'frog') { fur.roughness = 0.6; fur.sheen = 0; fur.bumpScale = 0.12; }
  const gloss = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.08 });
  const cloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, bumpMap: fur.bumpMap, bumpScale: 0.5, side: THREE.DoubleSide });
  const glint = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const group = (p, at = [0, 0, 0], rot = [0, 0, 0]) => { const g = new THREE.Group(); g.position.set(...at); g.rotation.set(...rot); p.add(g); return g; };
  const add = (p, g, m, at = [0, 0, 0], rot = [0, 0, 0]) => { const o = new THREE.Mesh(g, m); o.position.set(...at); o.rotation.set(...rot); o.castShadow = m !== glint; o.receiveShadow = m !== glint; p.add(o); return o; };
  const flat = (c) => { const h = hex(c); return () => h; };

  const bodyF = blend(BODY);
  add(root, skin.blob(bodyF, [0, 0.75, 0], 36, 26, [512, 512], S.paintBody, S.puffBody), fur);

  const head = group(root, [0, NECK, 0]), headF = blend(S.head), tilt = 0.2;
  const skull = group(head, [0, FACE, 0], [-tilt, 0, 0]);
  const rosy = hex(S.blush), [bx, by] = id === 'frog' ? [0.125, -0.012] : [S.eyes.at[0] + 0.031, S.eyes.at[1] - 0.044];
  add(skull, skin.blob(headF, [0, 0, 0], 56, 36, [1024, 384], (x, y, z) => mix(S.paintHead(x, y, z), rosy, z > 0 ? 0.72 * spot(Math.abs(x), y, bx, by, 0.02, 0.0135, 0.5) : 0)), fur);

  // The point of the face at (x, y), and the way it faces
  const onFace = (x, y, lift = 0) => {
    const f = (a, b) => 0.4 - hit((p, q, r) => headF(p, q, 0.4 - r), [a, b, 0], [0, 0, 1], 0.4);
    const z = (() => { let q = 0.32; while (q > -0.1 && headF(x, y, q) > 0) q -= 0.004; let lo = q, hi = q + 0.004; for (let i = 0; i < 10; i++) { const m = (lo + hi) / 2; if (headF(x, y, m) > 0) hi = m; else lo = m; } return lo; })();
    const e = 0.004, n = new THREE.Vector3(headF(x + e, y, z) - headF(x - e, y, z), headF(x, y + e, z) - headF(x, y - e, z), headF(x, y, z + e) - headF(x, y, z - e)).normalize();
    return { p: new THREE.Vector3(x, y, z).addScaledVector(n, lift), n };
  };
  const facing = (g, { p, n }) => { g.position.copy(p); g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n); return g; };
  const line = (pts, r, color, p = skull, lift = 0.0018) => add(p, tint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(([x, y]) => onFace(x, y, lift).p)), Math.max(8, pts.length * 2), r, 5), color), gloss);

  const face = { eyes: [], shut: [], brows: [], mouths: {} };
  const E = S.eyes, dy = E.r[1];
  for (const s of [-1, 1]) {
    const at = onFace(s * E.at[0], E.at[1], 0.001), g = facing(group(skull), at);
    if (E.ring) add(g, tint(ball([E.r[0] * 1.34, dy * 1.3, 0.006]), E.ring), gloss);
    add(g, tint(ball([E.r[0], dy, 0.0095]), E.color), gloss, [0, 0, E.ring ? 0.002 : 0]);
    add(g, ball([E.r[0] * 0.3, dy * 0.3, 0.002], 10, 8), glint, [-E.r[0] * 0.32, dy * 0.38, E.ring ? 0.0108 : 0.0085]);
    add(g, ball([E.r[0] * 0.14, dy * 0.14, 0.0015], 8, 6), glint, [E.r[0] * 0.34, -dy * 0.36, E.ring ? 0.0106 : 0.0083]);
    const lid = group(g);
    const cap = new THREE.SphereGeometry(1, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2); cap.scale(E.r[0] * 1.16, dy * 1.14, 0.0135);
    add(lid, tint(cap, new THREE.Color().setRGB(...hex(S.fur), THREE.SRGBColorSpace)), cloth); lid.userData.rest = E.sleepy ?? 0;
    face.eyes.push(g); (face.lids ??= []).push(lid);
    const [ex, ey] = E.at, w = E.r[0] * 1.15;
    face.shut.push(line([-1, -0.5, 0, 0.5, 1].map((t) => [s * ex + t * w, ey - 0.006 + (1 - t * t) * dy * 0.75]), 0.0032, id === 'bear' ? '#b98f62' : DARK));
    face.brows.push(line([0, 0.5, 1].map((t) => [s * (ex - w * 0.95 + t * w * 2.1), ey + dy * 1.12 + t * dy * 0.62]), 0.0036, id === 'bear' ? '#b98f62' : DARK));
  }
  for (const s of S.nose.pair ? [-1, 1] : [1]) facing(add(skull, tint(ball([...S.nose.r, S.nose.r[1] * 0.75]), S.nose.color), gloss), onFace(s * S.nose.at[0], S.nose.at[1], S.nose.r[1] * 0.25));

  const M = S.mouth, ink = id === 'capybara' ? '#1c0f09' : DARK, T = [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1], thick = 0.0026;
  const omega = (a) => T.map((t) => [t * M.w, M.y - Math.abs(Math.sin(t * Math.PI)) * a]), bow = (a, w = M.w) => T.map((t) => [t * w, M.y - (1 - t * t) * a + a * 0.4]);
  const cat = M.kind === 'cat';
  face.mouths.wait = line(cat ? omega(0.0095) : bow({ smile: 0.012, flat: 0.004, wide: 0.022 }[M.kind]), thick, ink);
  face.mouths.normal = line(cat ? omega(0.005) : bow(M.kind === 'wide' ? 0.006 : 0.001), thick, ink);
  face.mouths.upset = line(bow(M.kind === 'wide' ? -0.022 : -0.014, M.w * (M.kind === 'wide' ? 0.8 : 0.9)), thick * 1.1, ink);
  const open = group(skull), mw = M.kind === 'wide' ? 0.055 : 0.02, o = onFace(0, M.y - (cat ? 0.017 : 0.006), 0.0005); facing(open, o);
  const lip = new THREE.SphereGeometry(1, 20, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2); lip.scale(mw, mw * (M.kind === 'wide' ? 0.62 : 1.05), 0.006);
  add(open, tint(lip, '#4a0f0c'), cloth, [0, 0.006, 0]); add(open, tint(ball([mw * 0.55, mw * 0.32, 0.004], 14, 8), '#b8483e'), cloth, [0, -mw * (M.kind === 'wide' ? 0.3 : 0.55), 0.0035]);
  if (cat) line(omega(0.0095), thick, ink, open).applyMatrix4(new THREE.Matrix4().compose(open.position, open.quaternion, open.scale).invert());
  face.mouths.happy = open;
  if (cat) line([[0, S.nose.at[1] - 0.005], [0, M.y]], thick * 0.85, ink);
  if (S.teeth) { const t = onFace(0, M.y - 0.0085, 0.0005); const g = facing(group(skull), t); for (const s of [-1, 1]) add(g, tint(ball([0.0048, 0.0075, 0.003], 10, 8), '#e8e2d2'), gloss, [s * 0.0046, 0, 0]); }
  if (S.whiskers) for (const s of [-1, 1]) for (const k of [0, 1]) { const a = onFace(s * 0.082, -0.04 - k * 0.018).p; add(skull, tint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([a, a.clone().add(new THREE.Vector3(s * 0.04, 0.004 - k * 0.006, 0.012)), a.clone().add(new THREE.Vector3(s * 0.078, -0.002 - k * 0.016, 0.006))]), 8, 0.0011, 4), '#e8dcc6'), cloth); }

  const ears = [];
  if (S.ears) for (const s of [-1, 1]) {
    const R = S.ears, base = hex(s > 0 && R.right ? R.right : S.fur), inner = hex(R.inner), [ix, iy, irx, iry] = R.innerAt, f = blend(R.shape);
    const g = group(skull, [s * R.at[0], R.at[1], R.at[2]], [0, s * (R.turn ?? 0.12), s * R.tilt]); g.scale.setScalar(R.size ?? 1); ears.push(g);
    const geo = skin.blob(f, [0, R.shape[0][0][1], -0.004], 16, 12, [128, 128], (x, y, z) => mix(base, inner, z > 0 ? spot(x, y, ix, iy, irx, iry, 0.12) : 0));
    add(g, geo, fur);
  }

  const arms = [], legs = [], furC = S.sleeve?.[0] ?? S.fur;
  const pawF = blend([[[0, -0.02, 0], [0.036, 0.034, 0.03]], [[0, -0.043, 0.004], [0.013, 0.014, 0.017], 0.012], [[0.021, -0.038, 0.004], [0.013, 0.014, 0.017], 0.012, 1]]);
  for (const s of [-1, 1]) {
    const [a, b, out] = S.arms;
    const g = group(root, [s * SHOULDER[0], SHOULDER[1], SHOULDER[2]], [a, 0, s * out]), elbow = group(g, [0, -0.12, 0], [b, 0, s * -0.42]), hand = group(elbow, [0, -0.105, 0]);
    const r = S.sleeve ? 0.039 : 0.035, cuff = hex(S.sleeve?.[1] ?? S.fur), main = hex(furC), paw = hex(S.paw);
    add(g, skin.limb([[0, 0.005, 0], [0, -0.06, 0], [0, -0.12, 0]], (t) => r + 0.004 * (1 - t), 12, 10, [64, 64], () => main), fur);
    add(elbow, skin.limb([[0, 0, 0], [0, -0.05, 0], [0, -0.1, 0]], (t) => (S.sleeve ? r + 0.006 * t : r - 0.003 * t), 12, 10, [64, 64], (x, y) => (S.sleeve ? mix(main, cuff, 1 - step(-0.098, -0.094, y)) : mix(main, paw, 1 - step(-0.092, -0.082, y)))), fur);
    add(hand, skin.blob(pawF, [0, -0.022, 0], 16, 10, [64, 64], () => paw), fur);
    g.userData = { elbow, hand }; arms.push(g);
    const l = group(root, [s * HIP[0], HIP[1], HIP[2]]), foot = hex(S.boots ?? S.paw), leg = hex(S.pants ?? S.fur);
    add(l, skin.limb([[0, 0.02, 0], [0, -0.18, 0.004], [0, -0.36, 0]], (t) => 0.066 - 0.012 * t, 12, 10, [64, 64], (x, y) => (S.boots ? mix(leg, foot, 1 - step(-0.232, -0.226, y)) : leg)), fur);
    add(l, skin.blob(blend([[[0, -0.392, 0.026], [0.058, 0.038, 0.082]], [[0, -0.36, 0], [0.05, 0.05, 0.05], 0.04]]), [0, -0.388, 0.02], 14, 8, [64, 64], () => foot), fur);
    legs.push(l);
  }

  let tail = null;
  if (S.tail) {
    tail = group(root, [0, 0.55, -0.12]); const tip = hex(S.tail.tip ?? S.fur), base = hex(S.fur), end = S.tail.pts.at(-1);
    add(tail, skin.limb(S.tail.pts, S.tail.r, 12, 16, [128, 128], (x, y, z) => mix(tip, base, step(0.05, 0.075, Math.hypot(x - end[0], y - end[1], z - end[2])))), fur);
  }

  const ring = (rx, rz, y, wob, tube, color, p = root, at = [0, 0, 0]) => add(p, tint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 14 }, (_, i) => { const a = i / 14 * Math.PI * 2; return new THREE.Vector3(Math.sin(a) * rx, y + wob * Math.cos(a), Math.cos(a) * rz); }), true), 32, tube, 8, true), color), cloth, at);
  const strip = (pts, w, color, p) => { // flat cloth band following pts, w wide
    const c = new THREE.CatmullRomCurve3(pts.map((q) => new THREE.Vector3(...q))), g = new THREE.PlaneGeometry(1, 1, 4, 8), P = g.attributes.position;
    for (let i = 0; i < P.count; i++) { const u = P.getX(i), q = c.getPoint(0.5 - P.getY(i)); P.setXYZ(i, q.x + u * w, q.y, q.z + (0.25 - u * u) * 0.02); }
    g.computeVertexNormals(); return add(p, tint(g, color), cloth);
  };
  S.wear?.({
    scarf(c, c2) {
      ring(0.118, 0.112, 1.04, -0.018, 0.027, c); ring(0.128, 0.122, 1.013, -0.02, 0.021, c);
      add(root, tint(ball([0.03, 0.025, 0.022], 16, 12), c), cloth, [0.056, 1.0, 0.125]);
      strip([[0.056, 1.0, 0.14], [0.066, 0.95, 0.148], [0.072, 0.88, 0.153]], 0.05, c, root); strip([[0.073, 0.882, 0.1535], [0.074, 0.872, 0.154], [0.0745, 0.862, 0.1545]], 0.05, c2, root);
    },
    headband(c, c2) {
      const p = Array.from({ length: 24 }, (_, i) => { const a = i / 24 * Math.PI * 2, d = [Math.sin(a), 0, Math.cos(a)], o2 = [0, 0.092 - Math.cos(a) * 0.012, 0], r = hit(headF, o2, d) + 0.004; return new THREE.Vector3(d[0] * r, o2[1], d[2] * r); });
      const curve = new THREE.CatmullRomCurve3(p, true);
      for (const [k, color] of [[0, c], [Math.PI, c2]]) add(skull, tint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 60 }, (_, i) => { const q = curve.getPointAt(i / 60), a = i / 60 * Math.PI * 22 + k, n = new THREE.Vector3(q.x, 0, q.z).normalize(); return q.addScaledVector(n, Math.cos(a) * 0.006).setY(q.y + Math.sin(a) * 0.006); }), true), 88, k ? 0.0062 : 0.0092, 5, true), color), cloth);
    },
    flower(c, c2) {
      const g = group(skull, [0.088, 0.128, 0.05], [-0.75, 0.35, -0.3]);
      for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; add(g, tint(ball([0.0145, 0.018, 0.005], 10, 8), c), cloth, [Math.sin(a) * 0.019, Math.cos(a) * 0.019, 0], [0, 0, -a]); }
      add(g, tint(ball([0.0105, 0.0105, 0.008], 10, 8), c2), cloth, [0, 0, 0.004]);
      for (const s of [-1, 1]) add(g, tint(ball([0.012, 0.026, 0.004], 10, 8), '#3f6b22'), cloth, [s * 0.03, -0.022, -0.006], [0, 0, s * 1.1]);
    },
    towel(c, c2) {
      ring(0.12, 0.112, 1.03, -0.02, 0.026, c);
      for (const s of [-1, 1]) { strip([[s * 0.066, 1.02, 0.112], [s * 0.074, 0.93, 0.142], [s * 0.078, 0.8, 0.156]], 0.062, c, root); for (const h of [0.835, 0.82]) strip([[s * 0.0772, h, 0.1555], [s * 0.0774, h - 0.004, 0.156], [s * 0.0775, h - 0.007, 0.1565]], 0.062, c2, root); }
    },
    yuzu() {
      const g = group(skull, [0, 0.162, 0.004], [0.12, 0, 0.1]); g.scale.setScalar(0.8);
      add(g, tint(ball([0.038, 0.033, 0.038], 20, 14), '#c9790a'), cloth); add(g, tint(ball([0.005, 0.006, 0.005], 8, 6), '#4a5a1c'), cloth, [0, 0.034, 0]);
      add(g, tint(ball([0.023, 0.0035, 0.011], 12, 6), '#3c6b1e'), cloth, [0.022, 0.038, 0.004], [0, 0.4, 0.25]);
    },
    hood(c) { ring(0.128, 0.12, 1.035, -0.02, 0.03, c); add(root, tint(ball([0.115, 0.075, 0.06], 20, 12), c), cloth, [0, 1.02, -0.115], [0.5, 0, 0]); },
  });

  fur.map = skin.texture();
  const setMood = (mood) => {
    const happy = mood === 'happy', upset = mood === 'upset';
    face.eyes.forEach((e, i) => { e.visible = !happy; const l = face.lids[i], s = i ? 1 : -1, d = Math.max(l.userData.rest, upset ? 0.42 : mood === 'normal' ? 0.24 : 0); l.visible = d > 0; l.children[0].scale.set(1, 1, 1); l.rotation.set(0, 0, upset ? s * 0.42 : 0); l.position.y = dy * (1 - d * 2) * 0.98; l.scale.y = Math.max(0.12, d * 1.05); });
    face.shut.forEach((m) => { m.visible = happy; }); face.brows.forEach((m) => { m.visible = upset; });
    for (const k in face.mouths) face.mouths[k].visible = k === mood;
  };
  setMood('wait');
  const dispose = () => { root.traverse((q) => q.geometry?.dispose()); fur.map.dispose(); for (const m of [fur, gloss, cloth, glint]) m.dispose(); };
  return { id, name: S.name, group: root, parts: { head, ears, arms, legs, tail, face }, setMood, dispose };
}
