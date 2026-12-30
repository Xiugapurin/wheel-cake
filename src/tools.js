import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LAYOUT } from './layout.js';
import { coat } from './shop/paint.js';

function lathe(points, segs = 48) {
  const g = new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), segs);
  g.computeVertexNormals();
  return g;
}
function shadow(o) { o.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } }); return o; }

// Each tool is modelled with its working tip at the local origin and its handle
// rising toward +X/+Y, so the game only has to place the origin on the target.

function buildBrush(M) {
  const g = new THREE.Group();
  const tilt = new THREE.Group();
  const wood = M.wood.clone(); wood.color.set(0xc79a62); wood.roughness = 0.55;
  const handle = new THREE.Mesh(lathe([[0, 0.05], [0.0075, 0.05], [0.0085, 0.08], [0.0105, 0.15], [0.0095, 0.2], [0.006, 0.215], [0, 0.218]], 20), wood);
  const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0095, 0.022, 20), M.chrome);
  ferrule.position.y = 0.045;
  // Bristles: a splayed bundle, darker and glossy toward the oil-soaked tip.
  const bristleMat = new THREE.MeshPhysicalMaterial({ color: 0xcdb48a, roughness: 0.45, clearcoat: 0.6, clearcoatRoughness: 0.25 });
  const parts = [];
  for (let i = 0; i < 46; i++) {
    const a = (i / 46) * Math.PI * 2 * 3.1, rr = 0.0018 + 0.0062 * Math.sqrt((i + 0.5) / 46);
    const b = new THREE.CylinderGeometry(0.0011, 0.0008, 0.04, 5);
    b.rotateX(Math.sin(a) * 0.13); b.rotateZ(-Math.cos(a) * 0.13);
    b.translate(Math.cos(a) * rr * 1.25, 0.02, Math.sin(a) * rr * 1.25);
    parts.push(b);
  }
  const bristles = new THREE.Mesh(mergeGeometries(parts), bristleMat);
  tilt.add(handle, ferrule, bristles);
  tilt.rotation.z = -0.62;
  g.add(tilt);
  g.userData.bristles = bristles;
  return shadow(g);
}

function buildPick(M) {
  const g = new THREE.Group();
  const tilt = new THREE.Group();
  const rod = new THREE.Mesh(lathe([[0, 0], [0.0011, 0.004], [0.0017, 0.03], [0.0019, 0.15], [0, 0.15]], 10), M.chrome);
  const wood = M.wood.clone(); wood.color.set(0x8a5a32); wood.roughness = 0.5;
  const handle = new THREE.Mesh(lathe([[0, 0.14], [0.006, 0.142], [0.008, 0.16], [0.0085, 0.22], [0.007, 0.238], [0, 0.242]], 18), wood);
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.0062, 0.0062, 0.008, 16), M.brass);
  collar.position.y = 0.143;
  tilt.add(rod, handle, collar);
  tilt.rotation.z = -0.75;
  g.add(tilt);
  return shadow(g);
}

// Geometry the game needs to keep the spoon out of other things. Lengths in metres, in the
// spoon's own frame: bowl rim centred on the origin in the XZ plane, shank rising toward +X.
export const SPOON = { a: 0.031, b: 0.0255, depth: 0.0125, shankAt: 0.0285, shankAngle: 0.36, neckLen: 0.088, handleFrom: 0.082, handleLen: 0.094, handleR: 0.0075 };

function buildSpoon(M) {
  const S = SPOON;
  const g = new THREE.Group();
  // Deep stainless serving bowl; the filling rides in it.
  const bowlPts = [];
  for (let i = 0; i <= 10; i++) { const t = i / 10; bowlPts.push([S.a * Math.sin(t * Math.PI / 2), S.depth * (1 - Math.cos(t * Math.PI / 2))]); }
  const bowl = new THREE.Mesh(lathe(bowlPts, 32), M.chrome.clone());
  bowl.material.side = THREE.DoubleSide; bowl.material.roughness = 0.18;
  bowl.scale.set(1, 1, S.b / S.a);
  bowl.position.y = -S.depth;
  const shank = new THREE.Group();
  shank.position.set(S.shankAt, 0, 0);
  shank.rotation.z = S.shankAngle;
  const neck = new THREE.Mesh(new RoundedBoxGeometry(S.neckLen, 0.0022, 0.007, 2, 0.001), M.chrome);
  neck.position.set(S.neckLen / 2, 0.0011, 0);
  const wood = M.wood.clone(); wood.color.set(0x9a6a3c);
  const handle = new THREE.Mesh(lathe([[0, 0], [0.006, 0.002], [S.handleR, 0.03], [0.007, S.handleLen - 0.004], [0, S.handleLen]], 16), wood);
  handle.rotation.z = -Math.PI / 2; handle.position.set(S.handleFrom, 0.0011, 0);
  shank.add(neck, handle);
  g.add(bowl, shank);
  const load = new THREE.Group();
  g.add(load);
  g.userData.load = load;

  // Spheres that stand in for the spoon when testing it against the stall.
  const probes = [], c = Math.cos(S.shankAngle), sn = Math.sin(S.shankAngle);
  const along = (d, r) => probes.push({ p: new THREE.Vector3(S.shankAt + d * c, d * sn + 0.0011, 0), r, part: 'shank' });
  for (let d = 0.006; d < S.handleFrom; d += 0.007) along(d, 0.0036);
  for (let d = S.handleFrom + 0.004; d <= S.handleFrom + S.handleLen - 0.004; d += 0.0075) along(d, S.handleR + 0.0005);
  for (let i = 0; i < 8; i++) { const t = i / 8 * Math.PI * 2; probes.push({ p: new THREE.Vector3(S.a * Math.cos(t), 0, S.b * Math.sin(t)), r: 0.0006, part: 'bowl' }); }
  for (const [x, z] of [[0, 0], [0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6]]) probes.push({ p: new THREE.Vector3(x * S.a, -S.depth * Math.sqrt(1 - x * x - z * z), z * S.b), r: 0.0004, part: 'bowl' });
  g.userData.probes = probes;
  return shadow(g);
}

function buildKettle(M) {
  // Long-spout batter pot. Origin = spout tip, so tilting about the origin pours on target.
  const g = new THREE.Group();
  const pot = new THREE.Group();
  const steel = M.stainless.clone(); steel.roughness = 0.3; steel.metalness = 0.85;
  const bodyR = 0.062, bodyH = 0.125;
  const body = new THREE.Mesh(lathe([
    [0, 0], [bodyR * 0.82, 0], [bodyR * 0.96, 0.006], [bodyR, 0.02], [bodyR, bodyH * 0.6],
    [bodyR * 0.9, bodyH * 0.86], [bodyR * 0.74, bodyH], [bodyR * 0.76, bodyH + 0.004], [bodyR * 0.7, bodyH + 0.004],
  ], 56), steel);
  body.material.side = THREE.DoubleSide;
  const lid = new THREE.Mesh(lathe([[0, bodyH + 0.016], [bodyR * 0.3, bodyH + 0.014], [bodyR * 0.66, bodyH + 0.006], [bodyR * 0.76, bodyH + 0.003], [bodyR * 0.76, bodyH + 0.001]], 48), steel);
  const knob = new THREE.Mesh(lathe([[0, 0], [0.006, 0], [0.005, 0.008], [0.011, 0.014], [0.011, 0.02], [0, 0.023]], 20), M.bakelite);
  knob.position.y = bodyH + 0.015;
  // Batter visible through the fill opening rim.
  const batterMat = new THREE.MeshPhysicalMaterial({ color: 0xe6d39c, roughness: 0.25, clearcoat: 0.4 });
  // Spout: rises from low on the body to a narrow tip well out in front.
  const tipLocal = new THREE.Vector3(-0.2, bodyH * 0.98, 0);
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-bodyR * 0.9, 0.03, 0), new THREE.Vector3(-bodyR - 0.03, 0.05, 0),
    new THREE.Vector3(-0.15, bodyH * 0.8, 0), tipLocal,
  ]);
  coat('pot', steel, { gloss: 0.18, grade: `p.y / ${(bodyH + 0.015).toFixed(4)}`, edge: /* glsl */`
    float rim = min(abs(p.y - 0.001), abs(p.y - ${bodyH.toFixed(4)} - 0.001));
    return min(rim, distance(p, vec3(${tipLocal.toArray().map((v) => v.toFixed(4)).join(', ')})) - 0.008);` });
  const frames = 40, radial = 14;
  const spoutGeo = new THREE.TubeGeometry(curve, frames, 1, radial, false);
  // Taper the tube from the base to the tip.
  const P = spoutGeo.attributes.position, tmp = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i <= frames; i++) {
    curve.getPointAt(i / frames, c);
    const rad = THREE.MathUtils.lerp(0.017, 0.0058, Math.pow(i / frames, 0.7));
    for (let j = 0; j <= radial; j++) {
      const k = i * (radial + 1) + j;
      tmp.fromBufferAttribute(P, k).sub(c).multiplyScalar(rad).add(c);
      P.setXYZ(k, tmp.x, tmp.y, tmp.z);
    }
  }
  spoutGeo.computeVertexNormals();
  const spout = new THREE.Mesh(spoutGeo, steel);
  // Handle: a strap arching over the back.
  const hc = new THREE.CatmullRomCurve3([
    new THREE.Vector3(bodyR * 0.85, bodyH * 0.9, 0), new THREE.Vector3(bodyR + 0.045, bodyH * 0.95, 0),
    new THREE.Vector3(bodyR + 0.06, bodyH * 0.55, 0), new THREE.Vector3(bodyR + 0.03, bodyH * 0.2, 0),
    new THREE.Vector3(bodyR * 0.98, bodyH * 0.16, 0),
  ]);
  const handle = new THREE.Mesh(new THREE.TubeGeometry(hc, 30, 0.0062, 10), M.bakelite);
  const drip = new THREE.Mesh(new THREE.SphereGeometry(0.0052, 12, 8), batterMat);
  drip.position.copy(tipLocal); drip.scale.set(1, 0.6, 1);
  pot.add(body, lid, knob, spout, handle, drip);
  pot.position.copy(tipLocal).multiplyScalar(-1);
  g.add(pot);
  // Spheres (holder frame) covering the underside, spout and handle, so the game can hold the
  // whole pot clear of the grill at any tilt.
  const probes = [], off = tipLocal.clone().negate();
  const at = (x, y, z, r) => probes.push({ p: new THREE.Vector3(x, y, z).add(off), r });
  at(0, 0.004, 0, 0.004);
  for (let i = 0; i < 16; i++) {
    const a = i / 16 * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    at(bodyR * 0.9 * c, 0.004, bodyR * 0.9 * s, 0.004);
    at((bodyR - 0.004) * c, 0.02, (bodyR - 0.004) * s, 0.004);
    at((bodyR - 0.004) * c, bodyH * 0.6, (bodyR - 0.004) * s, 0.004);
  }
  for (let i = 0; i <= 12; i++) { const t = i / 12, p = curve.getPointAt(t); at(p.x, p.y, p.z, THREE.MathUtils.lerp(0.017, 0.0058, Math.pow(t, 0.7))); }
  for (let i = 0; i <= 8; i++) { const p = hc.getPointAt(i / 8); at(p.x, p.y, p.z, 0.0062); }
  g.userData.probes = probes;
  g.userData.tipLocal = tipLocal;
  g.userData.restOffset = tipLocal.clone();  // origin sits this far from the pot's base centre
  return shadow(g);
}

function buildOilCup(M) {
  const g = new THREE.Group();
  const cup = new THREE.Mesh(lathe([[0, 0], [0.036, 0], [0.04, 0.004], [0.046, 0.06], [0.048, 0.062], [0.045, 0.062], [0.039, 0.006], [0, 0.006]], 40), M.stainless);
  cup.material = M.stainless.clone(); cup.material.side = THREE.DoubleSide;
  const oil = new THREE.Mesh(new THREE.CircleGeometry(0.0415, 40), new THREE.MeshPhysicalMaterial({ color: 0xb8860b, roughness: 0.05, clearcoat: 1, envMapIntensity: 2 }));
  oil.rotation.x = -Math.PI / 2; oil.position.y = 0.03;
  g.add(cup, oil);
  return shadow(g);
}

export function buildTools(M, scene) {
  const R = LAYOUT.rests;
  const tools = {};
  const mk = (id, obj, rest, extra = {}) => {
    const holder = new THREE.Group();
    holder.add(obj);
    scene.add(holder);
    tools[id] = { id, holder, obj, rest, ...extra };
  };

  const oilCup = buildOilCup(M);
  oilCup.position.fromArray(R.oil);
  scene.add(oilCup);

  // Rest poses (position + Euler) are where a tool sits when it is not in hand.
  mk('oil', buildBrush(M), { pos: new THREE.Vector3(R.oil[0] - 0.012, R.oil[1] + 0.012, R.oil[2]), rot: new THREE.Euler(0, 0.6, 0.25) }, { hover: 0.004, carryRot: new THREE.Euler(0, -0.5, 0) });
  const kettle = buildKettle(M);
  mk('batter', kettle, {
    pos: new THREE.Vector3(R.batter[0], R.batter[1], R.batter[2]).add(new THREE.Vector3(-0.2, 0.1225, 0).applyEuler(new THREE.Euler(0, -0.9, 0))),
    rot: new THREE.Euler(0, -0.9, 0),
  }, { hover: 0.085, carryRot: new THREE.Euler(0, -0.45, 0) });
  // The spoon lies across a pan: bowl on the divider between the two columns, handle on the far rim.
  mk('fill', buildSpoon(M), { pos: new THREE.Vector3(R.spoon[0], R.spoon[1] + 0.0112, R.spoon[2]), rot: new THREE.Euler(0, 0.2, -0.33, 'YZX') }, { hover: 0.05 });
  mk('pick', buildPick(M), { pos: new THREE.Vector3(R.pick[0] - 0.05, R.pick[1] + 0.012, R.pick[2]), rot: new THREE.Euler(0, 0.35, 0.69) }, { hover: 0.012, carryRot: new THREE.Euler(0, -0.55, 0) });

  // Small stainless dish the pick rests on.
  const dish = new THREE.Mesh(lathe([[0, 0], [0.05, 0], [0.062, 0.008], [0.064, 0.009], [0.05, 0.003], [0, 0.003]], 36), M.stainless);
  dish.position.set(R.pick[0], R.pick[1], R.pick[2]);
  dish.receiveShadow = true; dish.castShadow = true;
  scene.add(dish);

  for (const t of Object.values(tools)) {
    t.holder.position.copy(t.rest.pos);
    t.holder.rotation.copy(t.rest.rot);
    t.holder.traverse((o) => { o.userData.tool = t.id; });
  }
  // Generous invisible click targets where each tool rests; a thin pick is hard to hit.
  const proxyMat = new THREE.MeshBasicMaterial({ visible: false });
  const proxies = [
    ['oil', R.oil, 0.09, 0.075], ['batter', R.batter, 0.08, 0.1], ['pick', R.pick, 0.05, 0.085], ['fill', R.spoon, 0.02, 0.07],
  ].map(([id, at, dy, r]) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), proxyMat);
    m.position.set(at[0], at[1] + dy, at[2]);
    m.userData.tool = id;
    scene.add(m);
    return m;
  });
  return { tools, oilCup, dish, proxies };
}
