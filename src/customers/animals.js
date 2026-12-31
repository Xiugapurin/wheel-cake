import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { runThrough } from '../core/jobs.js';
import { Skin, blend, clamp, hit, hex, mix, smin, spot, step, tint, feltBump } from './kit.js';
import { SPECIES } from './species.js';

export { SPECIES };

// Animals who stop at the stall. Metres, origin between the feet on whatever they stand on, facing +Z.
// Joints: parts.head, parts.ears[], parts.arms[] (shoulder) > userData.elbow > userData.hand,
// parts.legs[], parts.tail. An arm is one skin bent by its three joints, so elbow and hand hold no mesh.
// Index 0 is at -x. What a species lacks is an empty list or null.
const NECK = 0.13, HEAD = 1.15;       // the head turns about the neck, NECK below the middle of the face
const HEAD_MESH = [56, 36], BODY_MESH = [36, 24];   // vertices round and from pole to pole
const DARK = '#140d0b', MOODS = ['wait', 'happy', 'normal', 'upset'];
const PAW = blend([[[0, -0.02, 0], [0.036, 0.034, 0.03]], [[0, -0.043, 0.004], [0.013, 0.014, 0.017], 0.012], [[0.021, -0.038, 0.004], [0.013, 0.014, 0.017], 0.012, 1]]);
const FOOT = blend([[[0, 0, 0.026], [0.058, 0.038, 0.082]], [[0, 0.022, 0], [0.046, 0.042, 0.046], 0.04]]);
const T = [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1], Z = new THREE.Vector3(0, 0, 1);

const ball = (r, w = 16, h = 10) => { const g = new THREE.SphereGeometry(1, w, h); g.scale(...(Array.isArray(r) ? r : [r, r, r])); return g; };
const place = (at = [0, 0, 0], rot = [0, 0, 0], k = 1) => new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(k, k, k));
const facing = ({ p, n }) => new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromUnitVectors(Z, n), new THREE.Vector3(1, 1, 1));
const tube = (pts, r, n, sides = 5, closed = false) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, closed), n, r, sides, closed);

// Eyelid over an eye of radii r: everything of the shell above the line y = cut(x), in eye radii
function eyelid(r, cut) {
  const nx = 14, ny = 4, pos = [], nor = [], uv = [], idx = [], edge = [];
  for (let i = 0; i <= nx; i++) {
    const x = -Math.cos(i / nx * Math.PI), top = Math.sqrt(Math.max(0, 1 - x * x)), low = Math.min(top, Math.max(-top, cut(x)));
    for (let j = 0; j <= ny; j++) {
      const y = low + (top - low) * j / ny, z = Math.sqrt(Math.max(0, 1 - x * x - y * y)), n = new THREE.Vector3(x / r[0], y / r[1], z / r[2]).normalize();
      pos.push(x * r[0], y * r[1], z * r[2]); nor.push(n.x, n.y, n.z); uv.push(x * 0.05, y * 0.05);
      if (i < nx && j < ny) { const a = i * (ny + 1) + j, b = a + ny + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
      if (j === 0 && top - low > 0.02) edge.push(new THREE.Vector3(x * r[0], y * r[1], z * r[2] + 0.0004));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  return { skin: g, edge };
}

// The whole animal at once. In the game prefer `enqueue(buildAnimal(id), (animal) => ...)`.
export const makeAnimal = (id) => runThrough(buildAnimal(id));

// Same result in steps of a few milliseconds at most, for src/core/jobs.js
export function* buildAnimal(id) {
  const S = SPECIES[id], skin = new Skin(), root = new THREE.Group(); root.name = `customer-${id}`;
  const bump = yield* feltBump();
  const M = {
    fur: new THREE.MeshPhysicalMaterial({ roughness: 0.95, bumpMap: bump, bumpScale: 0.6, sheen: 0.35, sheenRoughness: 0.55, sheenColor: 0xffe2c4 }),
    gloss: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.08 }),
    cloth: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, bumpMap: bump, bumpScale: 0.5, side: THREE.DoubleSide }),
  };
  if (S.sheen !== undefined) { M.fur.sheen = S.sheen; M.fur.specularIntensity = 0.4; }
  const group = (p, at = [0, 0, 0], rot = [0, 0, 0]) => { const g = new THREE.Group(); g.position.set(...at); g.rotation.set(...rot); p.add(g); return g; };

  // Everything given to a group is merged into one mesh per material once the animal is complete
  const heaps = new Map();
  const add = (g, mat, geo, m) => { if (m) geo.applyMatrix4(m); let h = heaps.get(g); if (!h) heaps.set(g, h = {}); (h[mat] ??= []).push(geo); };

  const F = S.build, A = F.arm, body = group(root), bodyF = blend(F.body);
  add(body, 'fur', yield* skin.blob(bodyF, [0, F.middle, 0], ...(F.mesh ?? BODY_MESH), [512, 512], S.paintBody, S.puffBody));

  const head = group(root, [0, F.face - NECK, 0]), skull = group(head, [0, NECK, 0], [-0.2, 0, 0]), headF = blend(S.head), E = S.eyes, [ex, ey] = E.at, [rx, ry] = E.r;
  skull.scale.setScalar(HEAD);
  const rosy = hex(S.blush), bx = ex + 0.031, by = ey - 0.044;
  add(skull, 'fur', yield* skin.blob(headF, [0, 0, 0], ...HEAD_MESH, [1024, 384], (x, y, z) => mix(S.paintHead(x, y, z), rosy, z > 0 ? 0.72 * step(0.045, 0.075, z) * spot(Math.abs(x), y, bx, by, 0.02, 0.0135, 0.5) : 0), S.puffHead));

  // The point of the face at (x, y), and the way it faces
  const onFace = (x, y, lift = 0) => {
    let q = 0.24; while (q > -0.1 && headF(x, y, q) > 0) q -= 0.006;
    let lo = q, hi = q + 0.006; for (let i = 0; i < 8; i++) { const m = (lo + hi) / 2; if (headF(x, y, m) > 0) hi = m; else lo = m; }
    const e = 0.004, n = new THREE.Vector3(headF(x + e, y, lo) - headF(x - e, y, lo), headF(x, y + e, lo) - headF(x, y - e, lo), headF(x, y, lo + e) - headF(x, y, lo - e)).normalize();
    return { p: new THREE.Vector3(x, y, lo).addScaledVector(n, lift), n };
  };
  const line = (g, pts, r, color, lift = 0.0018, n = Math.max(8, pts.length * 2)) => add(g, 'gloss', tint(tube(pts.map(([x, y]) => onFace(x, y, lift).p), r, n), color));

  const face = { eyes: [], lids: [], shut: [], brows: [], mouths: {}, extra: {} };
  const ink = S.ink ?? DARK, mark = S.mark ?? DARK, lidColor = new THREE.Color().setRGB(...hex(S.lid ?? S.fur), THREE.SRGBColorSpace);
  const cuts = { wait: E.sleepy ? () => E.sleepy : null, normal: () => (E.sleepy ? 0.08 : 0.4), upset: (x) => (E.sleepy ? 0.2 : 0.34) + 0.5 * x };
  for (const m of MOODS) face.mouths[m] = group(skull);
  for (const m of ['happy', 'upset']) face.extra[m] = group(skull);
  for (const s of [-1, 1]) {
    const f = onFace(s * ex, ey, 0.001), g = group(skull), up = E.ring ? 0.002 : 0; g.applyMatrix4(facing(f)); face.eyes.push(g);
    if (E.ring) add(g, 'gloss', tint(ball([rx * 1.3, ry * 1.26, 0.006]), E.ring));
    add(g, 'gloss', tint(ball([rx, ry, 0.0095]), E.color), place([0, 0, up]));
    const white = '#d8d8d8';
    add(g, 'gloss', tint(ball([rx * 0.3, ry * 0.3, 0.002], 10, 6), white), place([-rx * 0.32, ry * 0.36, 0.0085 + up]));
    add(g, 'gloss', tint(ball([rx * 0.14, ry * 0.14, 0.0015], 8, 5), white), place([rx * 0.34, -ry * 0.36, 0.0083 + up]));
    const lids = group(g, [0, 0, up]); face.lids.push(lids);
    for (const m of MOODS) {
      if (!cuts[m]) continue;
      const l = group(lids); l.name = m;
      const { skin: shell, edge } = eyelid([rx * 1.13, ry * 1.12, 0.0125], (x) => cuts[m](x * s));
      add(l, 'cloth', tint(shell, lidColor)); add(l, 'cloth', tint(tube(edge, 0.0016, 10, 3), S.lid ? '#120a09' : DARK));
    }
    yield;
    const w = rx * 1.3, shut = group(skull), brow = group(skull); face.shut.push(shut); face.brows.push(brow);
    line(shut, [-1, -0.6, 0, 0.6, 1].map((t) => [s * ex + t * w, ey - 0.007 + (1 - t * t) * ry * 0.85]), 0.0038, mark);
    line(brow, [0, 0.5, 1].map((t) => [s * (ex - w * 0.95 + t * w * 2), ey + ry * 1.2 + t * ry * 0.72 + Math.sin(t * Math.PI) * 0.002]), 0.0044, mark);
    for (const k of [-1, 0, 1]) line(face.extra.happy, [[s * (bx + k * 0.0095 + 0.003), by + 0.007], [s * (bx + k * 0.0095), by], [s * (bx + k * 0.0095 - 0.003), by - 0.007]], 0.0017, '#8c2a20', 0.0008, 4);
    yield;
  }
  {
    const f = onFace(...(S.anger ?? [0.1, 0.074]), 0.008), at = new THREE.Matrix4().compose(f.p, new THREE.Quaternion().setFromUnitVectors(Z, f.n.lerp(Z, 0.6).normalize()), new THREE.Vector3(1, 1, 1));
    for (let q = 0; q < 4; q++) add(face.extra.upset, 'cloth', tint(tube([[0.0045, 0.019], [0.0065, 0.0065], [0.019, 0.0045]].map(([x, y]) => new THREE.Vector3(x, y, 0)), 0.0031, 8), '#b3140e'), at.clone().multiply(place([0, 0, 0], [0, 0, q * Math.PI / 2 + 0.2])));
  }

  const N = S.nose, K = S.mouth, cat = K.kind === 'cat', thick = 0.0028;
  if (N) for (const s of N.pair ? [-1, 1] : [1]) add(skull, 'gloss', tint(ball([...N.r, N.deep ?? N.r[1] * 0.75]), N.color), facing(onFace(s * N.at[0], N.at[1], N.r[1] * 0.25 * (N.deep ? 0 : 1))));
  if (K.kind === 'beak') {
    const B = S.beak, at = facing({ ...onFace(0, B.y), n: new THREE.Vector3(0, 0.1, 1).normalize() });
    // `curl` lifts the corners of a bill, or drops them when negative: a beak has no lips to smile with.
    const put = (m, r, color, p, rot = 0, curl = 0) => {
      const g = ball(r, 28, 16), P = g.attributes.position;
      if (curl) { for (let i = 0; i < P.count; i++) P.setY(i, P.getY(i) + curl * (P.getX(i) / r[0]) ** 2); g.computeVertexNormals(); }
      add(face.mouths[m], 'cloth', tint(g, color), at.clone().multiply(place(p, [rot, 0, 0])));
    };
    for (const [m, curl] of [['wait', 0.0075], ['normal', 0], ['upset', -0.0095]]) {
      put(m, [0.034, 0.0165, 0.036], B.color, [0, 0.003 - curl * 0.3, 0], 0.12, curl);
      put(m, [0.027, 0.0095, 0.027], B.dark, [0, -0.0125 - curl * 0.3, -0.001], 0, curl * 0.8);
    }
    put('happy', [0.034, 0.0165, 0.036], B.color, [0, 0.003, 0], 0.12, 0.004);
    put('happy', [0.027, 0.0085, 0.027], B.dark, [0, -0.034, -0.004], 0.5, 0.004); put('happy', [0.025, 0.02, 0.016], '#4a0f0c', [0, -0.017, -0.004]); put('happy', [0.014, 0.007, 0.017], '#b8483e', [0, -0.0255, 0.004], 0.45);
  } else {
    const omega = (a) => T.map((t) => [t * K.w, K.y - Math.abs(Math.sin(t * Math.PI)) * a]), bow = (a, w = K.w) => T.map((t) => [t * w, K.y - (1 - t * t) * a + a * 0.4]);
    line(face.mouths.wait, cat ? omega(0.0095) : bow(K.kind === 'flat' ? 0.004 : 0.013), thick, ink);
    line(face.mouths.normal, bow(0.001, K.w * 0.62), thick, ink);
    line(face.mouths.upset, T.map((t) => [t * K.w * 0.95, K.y - 0.007 + (1 - Math.abs(t) ** 1.6) * 0.0145]), thick * 1.25, ink);
    yield;
    const w = K.w * (cat ? 0.8 : 0.85), h = w * (cat ? 0.95 : 0.9), at = facing(onFace(0, K.y - (cat ? 0.012 : 0.004), 0.0006)), top = cat ? 0.004 : 0.002;
    const lip = new THREE.SphereGeometry(1, 20, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2); lip.scale(w, h, 0.007);
    add(face.mouths.happy, 'cloth', tint(lip, '#4a0f0c'), at.clone().multiply(place([0, top, 0])));
    add(face.mouths.happy, 'cloth', tint(ball([w * 0.56, h * 0.3, 0.004], 14, 8), '#b8483e'), at.clone().multiply(place([0, top - h * 0.6, 0.004])));
    line(face.mouths.happy, cat ? omega(0.0095) : bow(0.004, w * 1.1), thick, ink);
    if (cat) { // the unhappy mouth sits higher, so only the others draw the line all the way down
      line(skull, [[0, N.at[1] - 0.005], [0, K.y + 0.0075]], thick * 0.85, ink, 0.0018, 3);
      for (const m of ['wait', 'happy', 'normal']) line(face.mouths[m], [[0, K.y + 0.0085], [0, K.y]], thick * 0.85, ink, 0.0018, 2);
    }
  }
  if (S.teeth) for (const m of ['wait', 'happy']) for (const s of [-1, 1]) add(face.mouths[m], 'gloss', tint(ball([0.0048, 0.0072, 0.003], 10, 6), '#e8e2d2'), facing(onFace(0, K.y - 0.0085, m === 'happy' ? 0.007 : 0.0005)).multiply(place([s * 0.0046, 0, 0])));
  if (S.whiskers) for (const s of [-1, 1]) for (const k of [0, 1]) { const a = onFace(s * 0.082, -0.04 - k * 0.018).p; add(skull, 'cloth', tint(tube([a, a.clone().add(new THREE.Vector3(s * 0.04, 0.004 - k * 0.006, 0.012)), a.clone().add(new THREE.Vector3(s * 0.078, -0.002 - k * 0.016, 0.006))], 0.0011, 8, 4), '#e8dcc6')); }
  yield;

  const ears = [];
  if (S.ears) for (const s of [-1, 1]) {
    const R = S.ears, base = hex(s > 0 && R.right ? R.right : S.ear ?? S.fur), inner = hex(R.inner), [ix, iy, irx, iry] = R.innerAt;
    const g = group(skull, [s * R.at[0], R.at[1], R.at[2]], [R.lean ?? 0, s * (R.turn ?? 0.12), s * R.tilt]); g.scale.setScalar(R.size ?? 1); ears.push(g);
    add(g, 'fur', yield* skin.blob(blend(R.shape), [0, R.shape[0][0][1], -0.004], 16, 12, [128, 128], (x, y, z) => mix(base, inner, z > 0 ? spot(x, y, ix, iy, irx, iry, 0.12) : 0)));
  }

  const arms = [], legs = [], fur = hex(S.fur), paw = hex(S.paw), main = hex(S.sleeve?.[0] ?? S.limb ?? S.fur), wide = S.sleeve && !S.shirt ? 0.004 : 0;
  const wrist = A.upper + A.lower, shirtEnd = -0.85 * A.upper, cuffEnd = -wrist + (S.sleeve ? 0.018 : 0.026);
  const girth = (y) => (S.shirt ? A.r + (y > shirtEnd ? 0.008 : 0) : y > cuffEnd ? A.r + wide + (wide ? 0.004 * clamp(-y / wrist) : -0.003 * clamp(-y / wrist)) : A.r - 0.003);
  const armF = S.flipper
    ? (x, y, z) => { const t = clamp(-y / (wrist + 0.02)); return Math.hypot(x / 0.4, y + t * (wrist + 0.02), z) - (0.056 + 0.02 * Math.sin(t * Math.PI * 0.8) - 0.02 * t * t); }
    : (x, y, z) => smin(Math.hypot(x, y + clamp(-y, 0, wrist - 0.008), z) - girth(y), PAW(x / A.paw, (y + wrist) / A.paw, z / A.paw) * A.paw, 0.022);
  const armPaint = S.shirt ? (x, y) => (y > shirtEnd ? mix(hex(S.shirt[0]), hex(S.shirt[1]), step(-0.12, 0.12, Math.sin(y * 2 * Math.PI / 0.045))) : mix(paw, fur, step(cuffEnd - 0.005, cuffEnd + 0.005, y)))
    : S.sleeve ? (x, y) => mix(paw, main, step(cuffEnd - 0.001, cuffEnd + 0.002, y)) : (x, y) => mix(paw, main, step(cuffEnd - 0.005, cuffEnd + 0.005, y));
  const shin = F.hip[1] - Math.max(0.06, F.leg - 0.008), soles = Array.isArray(F.foot) ? F.foot : [F.foot, 1, F.foot];
  for (const s of [-1, 1]) {
    const [swing, bend, out, inward = 0.42] = S.arms, g = group(root, [s * F.shoulder[0], F.shoulder[1], F.shoulder[2]], [swing, 0, s * out]), elbow = group(g, [0, -A.upper, 0], [bend, 0, -s * inward]), hand = group(elbow, [0, -A.lower, 0]);
    const sleeve = yield* skin.hanging(armF, -wrist - 0.12, S.shirt ? [shirtEnd + 0.001, shirtEnd - 0.003] : S.sleeve ? [cuffEnd + 0.001, cuffEnd - 0.003] : [], 14, 24, [128, 128], armPaint), P = sleeve.attributes.position, bones = [], weights = [];
    for (let i = 0; i < P.count; i++) { const y = P.getY(i), e = 1 - step(-A.upper - 0.03, -A.upper + 0.03, y), h = 1 - step(-wrist - 0.018, -wrist + 0.018, y); bones.push(0, 1, 2, 0); weights.push(1 - e, e * (1 - h), e * h, 0); }
    sleeve.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(bones, 4)); sleeve.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
    const arm = new THREE.SkinnedMesh(sleeve, M.fur); arm.castShadow = arm.receiveShadow = true;
    arm.bind(new THREE.Skeleton([g, elbow, hand], [0, A.upper, wrist].map((y) => new THREE.Matrix4().makeTranslation(0, y, 0))), new THREE.Matrix4());
    arm.boundingSphere = new THREE.Sphere(new THREE.Vector3(), wrist + 0.14); // the lazy one is taken once and would cull a raised hand
    g.add(arm); yield;
    g.userData = { elbow, hand }; arms.push(g);
    const l = group(root, [s * F.hip[0], F.hip[1], F.hip[2]]), foot = hex(S.boots ?? S.paw), leg = hex(S.pants ?? S.limb ?? S.fur), ankle = 0.088 * soles[1] - F.hip[1]; legs.push(l);
    add(l, 'fur', yield* skin.limb([[0, 0.02, 0], [0, -shin / 2, 0.004], [0, -shin, 0]], (t) => F.leg - 0.012 * t, 12, 10, [64, 64], (x, y) => mix(leg, foot, 1 - step(ankle, ankle + 0.004, y))));
    const sole = yield* skin.blob(FOOT, [0, 0.004, 0.02], 16, 9, [64, 64], () => foot); sole.scale(...soles); add(l, 'fur', sole, place([0, 0.038 * soles[1] - F.hip[1], 0], [0, s * (F.splay ?? 0.12), 0]));
  }

  let tail = null;
  if (S.tail) {
    tail = group(root, [0, F.tail, 0.02 - hit(bodyF, [0, F.tail, 0], [0, 0, -1])]); const tip = hex(S.tail.tip ?? S.fur), last = S.tail.pts.at(-1);
    add(tail, 'fur', yield* skin.limb(S.tail.pts, S.tail.r, 10, S.tail.pts.length > 3 ? 22 : 10, [128, 128], (x, y, z) => mix(tip, fur, step(0.05, 0.075, Math.hypot(x - last[0], y - last[1], z - last[2])))));
  }

  // The body's front at (x, y), and a band round it at height y that dips by `dip` in front
  const front = (x, y) => { let lo = 0, hi = 0.4; for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (bodyF(x, y, m) > 0) hi = m; else lo = m; } return hi; };
  const collar = (y, dip, lift, thick, color) => add(body, 'cloth', tint(tube(Array.from({ length: 18 }, (_, i) => { const a = i / 18 * Math.PI * 2, d = [Math.sin(a), 0, Math.cos(a)], h = y - dip * d[2], q = hit(bodyF, [0, h, 0], d, 0.4) + lift; return new THREE.Vector3(d[0] * q, h, d[2] * q); }), thick, 32, 8, true), color));
  // Flat cloth hanging down the front of the body along pts [x, y], w wide
  const strip = (pts, w, color, lift = 0.012) => {
    const c = new THREE.CatmullRomCurve3(pts.map(([x, y]) => new THREE.Vector3(x, y, 0))), g = new THREE.PlaneGeometry(1, 1, 4, 8), P = g.attributes.position;
    for (let i = 0; i < P.count; i++) { const u = P.getX(i), q = c.getPoint(0.5 - P.getY(i)), x = q.x + u * w; P.setXYZ(i, x, q.y, front(x, q.y) + lift - u * u * 0.012); }
    g.computeVertexNormals(); add(body, 'cloth', tint(g, color));
  };
  const cluster = (at) => (geo, color, p, rot) => add(skull, 'cloth', tint(geo, color), at.clone().multiply(place(p, rot)));
  S.wear?.({
    scarf(c, c2) {
      collar(0.488, 0.022, 0.012, 0.026, c); collar(0.462, 0.024, 0.01, 0.022, c);
      add(body, 'cloth', tint(ball([0.03, 0.026, 0.022], 16, 12), c), place([0.056, 0.436, front(0.056, 0.436) + 0.022]));
      strip([[0.056, 0.432], [0.062, 0.38], [0.066, 0.325]], 0.05, c, 0.016); strip([[0.066, 0.326], [0.067, 0.317], [0.0675, 0.308]], 0.05, c2, 0.0165);
    },
    headband(c, c2) {
      const curve = new THREE.CatmullRomCurve3(Array.from({ length: 24 }, (_, i) => { const a = i / 24 * Math.PI * 2, y = 0.092 - Math.cos(a) * 0.012, d = [Math.sin(a), 0, Math.cos(a)], q = hit(headF, [0, y, 0], d, 0.24) + 0.004; return new THREE.Vector3(d[0] * q, y, d[2] * q); }), true);
      for (const [k, color] of [[0, c], [Math.PI, c2]]) add(skull, 'cloth', tint(tube(Array.from({ length: 60 }, (_, i) => { const q = curve.getPointAt(i / 60), a = i / 60 * Math.PI * 22 + k, n = new THREE.Vector3(q.x, 0, q.z).normalize(); return q.addScaledVector(n, Math.cos(a) * 0.006).setY(q.y + Math.sin(a) * 0.006); }), k ? 0.0062 : 0.0092, 88, 5, true), color));
    },
    towel(c, c2) {
      collar(0.512, 0.028, 0.01, 0.026, c);
      for (const s of [-1, 1]) { strip([[s * 0.062, 0.492], [s * 0.068, 0.41], [s * 0.07, 0.305]], 0.062, c, 0.009); for (const h of [0.336, 0.322]) strip([[s * 0.0695, h], [s * 0.0697, h - 0.004], [s * 0.07, h - 0.008]], 0.0625, c2, 0.0098); }
    },
    yuzu() {
      const put = cluster(place([0, 0.162, 0.004], [0.12, 0, 0.1], 0.8));
      put(ball([0.038, 0.033, 0.038], 20, 14), '#c9790a'); put(ball([0.005, 0.006, 0.005], 8, 6), '#4a5a1c', [0, 0.034, 0]); put(ball([0.023, 0.0035, 0.011], 12, 6), '#3c6b1e', [0.022, 0.038, 0.004], [0, 0.4, 0.25]);
    },
    pompom(c) {
      const put = cluster(place([0, 0.15, -0.012]));
      put(ball(0.024), c); for (let i = 0; i < 9; i++) { const y = 1 - i / 8 * 1.5, a = i * 2.4, q = Math.sqrt(Math.max(0, 1 - y * y)); put(ball(0.0125, 8, 6), c, [Math.cos(a) * q * 0.018, y * 0.018, Math.sin(a) * q * 0.018]); }
    },
    bell(c, gold) {
      collar(0.505, 0.018, 0.006, 0.0135, c);
      const y = 0.456, z = front(0, y) + 0.012; add(body, 'gloss', tint(ball([0.023, 0.023, 0.021]), gold), place([0, y, z])); add(body, 'gloss', tint(ball([0.015, 0.0025, 0.004], 10, 6), DARK), place([0, y - 0.007, z + 0.02]));
    },
    leaves(c) {
      const put = cluster(place([0.07, 0.128, 0.052], [-0.7, 0.3, -0.35]));
      for (const [a, l, x] of [[-1.15, 0.031, 0.024], [-0.2, 0.034, 0.002], [0.85, 0.027, -0.018]]) put(ball([0.0105, l, 0.0035], 10, 8), c, [x, Math.cos(a) * 0.016, 0], [0, 0, a]);
      for (const [x, y] of [[0, 0], [0.011, -0.004], [0.004, 0.009]]) put(ball(0.0065, 8, 6), '#b8482e', [x, y, 0.006]);
    },
  });
  yield;

  for (const [g, heap] of heaps) for (const mat in heap) {
    const list = heap[mat], o = new THREE.Mesh(list.length > 1 ? mergeGeometries(list) : list[0], M[mat]);
    if (list.length > 1) for (const q of list) q.dispose();
    o.castShadow = o.receiveShadow = true; g.add(o); yield;
  }
  // features lie on the skin and would only stripe it with shadows
  for (const g of [...face.lids, ...face.shut, ...face.brows, ...Object.values(face.mouths), ...Object.values(face.extra)]) g.traverse((o) => { o.castShadow = false; });

  // Head and torso are regular grids round a middle, so a point of their skin can be looked up by direction.
  const grid = (g, middle, [nu, nv]) => ({ mesh: g.children.find((o) => o.material === M.fur), middle, nu, nv });
  const skins = { head: grid(skull, [0, 0, 0], HEAD_MESH), body: grid(body, [0, F.middle, 0], F.mesh ?? BODY_MESH) };

  M.fur.map = skin.texture();
  const setMood = (mood) => {
    const happy = mood === 'happy';
    for (const e of face.eyes) e.visible = !happy;
    for (const l of face.lids) for (const c of l.children) c.visible = c.name === mood;
    for (const m of face.shut) m.visible = happy;
    for (const m of face.brows) m.visible = mood === 'upset';
    for (const set of [face.mouths, face.extra]) for (const k in set) set[k].visible = k === mood;
  };
  setMood('wait');
  const dispose = () => { root.traverse((q) => { q.geometry?.dispose(); q.skeleton?.dispose(); }); M.fur.map.dispose(); for (const k in M) M[k].dispose(); };
  return { id, name: S.name, group: root, parts: { head, ears, arms, legs, tail, face }, skins, setMood, dispose };
}
