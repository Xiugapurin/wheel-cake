import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GRILL, holePositions } from './config.js';
import { worldUV, pbr, canvasTex } from './core/materials.js';
import { heightToNormalTexture, makeFbm } from './core/noise.js';
import { coat } from './shop/paint.js';

function roundedRect(shape, w, d, r) {
  const x = -w / 2, y = -d / 2;
  shape.moveTo(x + r, y);
  shape.lineTo(x + w - r, y); shape.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false);
  shape.lineTo(x + w, y + d - r); shape.absarc(x + w - r, y + d - r, r, 0, Math.PI / 2, false);
  shape.lineTo(x + r, y + d); shape.absarc(x + r, y + d - r, r, Math.PI / 2, Math.PI, false);
  shape.lineTo(x, y + r); shape.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
  return shape;
}
function obround(path, cx, cy, w, h, clockwise = false) {
  const r = h / 2, a = w / 2 - r;
  if (!clockwise) {
    path.moveTo(cx - a, cy - r); path.lineTo(cx + a, cy - r);
    path.absarc(cx + a, cy, r, -Math.PI / 2, Math.PI / 2, false);
    path.lineTo(cx - a, cy + r); path.absarc(cx - a, cy, r, Math.PI / 2, Math.PI * 1.5, false);
  } else {
    path.moveTo(cx - a, cy - r); path.absarc(cx - a, cy, r, Math.PI * 1.5, Math.PI / 2, true);
    path.lineTo(cx + a, cy + r); path.absarc(cx + a, cy, r, Math.PI / 2, -Math.PI / 2, true);
    path.lineTo(cx - a, cy - r);
  }
  return path;
}

// Lathe-turned brass: concentric tool marks plus the step ring on the cup floor.
function turnedNormal() {
  const S = 512, h = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const r = Math.hypot(x - S / 2, y - S / 2) / (S / 2);
    h[y * S + x] = 0.5 + 0.5 * Math.sin(r * 260) * 0.5 + 0.12 * Math.sin(r * 61 + 1.3);
  }
  const t = heightToNormalTexture(h, S, 0.55);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

function cupGeometry() {
  const { holeR: r, holeFloorR: rf, holeDepth: d } = GRILL;
  const f = 0.0035, flange = 0.0028, step = 0.0006;
  const pts = [];
  // Flange lying on the slab → rolled lip → tapered wall → fillet → floor with a step ring.
  pts.push([r + flange, 0.0002], [r + flange, 0.0009], [r + 0.0009, 0.0011], [r + 0.0002, 0.0007], [r, 0]);
  pts.push([rf + 0.0001, -d + f]);
  for (let i = 1; i <= 6; i++) {
    const a = (i / 6) * Math.PI / 2;
    pts.push([rf - f + Math.cos(a) * f, -d + f - Math.sin(a) * f]);
  }
  pts.push([rf * 0.62, -d], [rf * 0.6, -d + step], [rf * 0.3, -d + step], [0, -d + step]);
  const g = new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 72);
  const uv = g.attributes.uv, pos = g.attributes.position;
  for (let k = 0; k < pos.count; k++) {
    // Planar on the floor; the wall unrolls outward so the turning marks run around it.
    const x = pos.getX(k), z = pos.getZ(k), y = pos.getY(k), rr = Math.hypot(x, z) || 1e-6;
    const ext = (rr + (y + d) * 0.9) / rr;
    uv.setXY(k, 0.5 + (x * ext) / (2 * (r + d)), 0.5 + (z * ext) / (2 * (r + d)));
  }
  // The profile runs outside-in, which already yields inward/upward-facing normals.
  g.computeVertexNormals();
  return g;
}

function stainTexture() {
  const f = makeFbm(71, 5, 4, 0.55);
  return canvasTex(256, 256, (c, w) => {
    const img = c.createImageData(w, w);
    for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
      const dx = x / w - 0.5, dy = y / w - 0.5, r = Math.hypot(dx, dy) * 2;
      // Darkest right at the cup flange, thinning out unevenly across the slab.
      const ring = Math.exp(-Math.pow((r - 0.665) / 0.05, 2)) * 0.5 + Math.exp(-Math.pow((r - 0.72) / 0.2, 2)) * 0.3;
      const n = f(x / w, y / w);
      const a = Math.min(0.8, ring * (0.3 + 1.5 * n * n)) * (1 - THREE.MathUtils.smoothstep(r, 0.9, 1.0));
      const i = (y * w + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = a * 255;
    }
    c.putImageData(img, 0, 0);
  });
}

function flameMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */`
      attribute float aSeed; uniform float uTime; varying float vH; varying float vSeed;
      void main() {
        vH = position.y / 0.016; vSeed = aSeed;
        vec3 p = position;
        float fl = 0.82 + 0.18 * sin(uTime * 23.0 + aSeed * 40.0) + 0.1 * sin(uTime * 41.0 + aSeed * 17.0);
        p.y *= fl;
        p.x += sin(uTime * 17.0 + aSeed * 31.0) * 0.0012 * vH;
        vec4 wp = instanceMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * modelViewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`
      varying float vH; varying float vSeed;
      void main() {
        vec3 inner = vec3(0.55, 0.85, 1.0), outer = vec3(0.08, 0.22, 1.0);
        vec3 col = mix(inner, outer, smoothstep(0.0, 0.75, vH));
        float a = (1.0 - smoothstep(0.35, 1.0, vH)) * 2.6;
        gl_FragColor = vec4(col * a, 1.0);
      }`,
  });
}

export function buildGrill(M) {
  const root = new THREE.Group();
  root.name = 'grill';
  root.position.fromArray(GRILL.center);
  const holes = holePositions();
  const { holeR, plateW, plateD, slab, bodyW, bodyD, feet } = GRILL;
  const bodyH = (GRILL.center[1] - 0.8) - slab - feet;   // stands on the 0.8 m worktop
  const add = (parent, mesh, x = 0, y = 0, z = 0, cast = true) => {
    mesh.position.set(x, y, z); mesh.castShadow = cast; mesh.receiveShadow = true; parent.add(mesh); return mesh;
  };

  // ---- cast aluminium slab ----
  const alu = pbr('aluminium_cast', { repeat: 3.2, metalness: 0.9, roughness: 0.72, normalScale: 0.7 });
  // The scan's albedo reads as speckled stone under warm light; keep only its relief and roughness.
  alu.map = null; alu.roughnessMap = null; alu.color.set(0x77766f); alu.normalScale.set(0.45, 0.45); alu.envMapIntensity = 0.3;
  const bevel = 0.0011;
  const shape = roundedRect(new THREE.Shape(), plateW - 2 * bevel, plateD - 2 * bevel, 0.014);
  for (const h of holes) {
    const hp = new THREE.Path();
    hp.absarc(h.x, -h.z, holeR + 0.0012, 0, Math.PI * 2, true);
    shape.holes.push(hp);
  }
  let slabGeo = new THREE.ExtrudeGeometry(shape, { depth: slab - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 40 });
  slabGeo.rotateX(-Math.PI / 2);
  slabGeo.translate(0, -(slab - bevel), 0);
  slabGeo = worldUV(slabGeo, 1);
  add(root, new THREE.Mesh(slabGeo, alu));

  // Polymerised oil that builds up around every mould.
  const stainMat = new THREE.MeshBasicMaterial({ map: stainTexture(), color: 0x24160b, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const stainGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const stains = new THREE.InstancedMesh(stainGeo, stainMat, holes.length);
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3();
  holes.forEach((h, i) => {
    const s = holeR * 2 * (1.72 + ((i * 37) % 10) * 0.012);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), i * 2.399);
    mtx.compose(ps.set(h.x, 0.0006, h.z), q, sc.set(s, 1, s));
    stains.setMatrixAt(i, mtx);
  });
  stains.receiveShadow = true;
  root.add(stains);

  // ---- brass cups ----
  const turned = turnedNormal();
  const cupGeo = cupGeometry();
  const brassBase = new THREE.MeshPhysicalMaterial({
    color: 0xa9822f, metalness: 1, roughness: 0.37, normalMap: turned, normalScale: new THREE.Vector2(0.6, 0.6),
    clearcoat: 0, clearcoatRoughness: 0.12, envMapIntensity: 2.5,
  });
  const cups = holes.map((h, i) => {
    // One material per cup so the oil film is tracked per mould.
    const m = brassBase.clone();
    const tone = ((i * 53) % 11) / 11;
    m.color.setHex(0xa9822f).lerp(new THREE.Color(0x7a5a24), tone * 0.55);
    m.userData.base = m.color.clone();
    const cup = add(root, new THREE.Mesh(cupGeo, m), h.x, 0, h.z, false);
    cup.rotation.y = (i * 2.399) % (Math.PI * 2);
    return cup;
  });

  // ---- folding bail handles with wooden grips, one per short end ----
  const wood = M.wood.clone(); wood.color.set(0xd9b987); wood.roughness = 0.5;
  for (const sx of [-1, 1]) {
    const hg = new THREE.Group();
    const rod = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, -0.085), new THREE.Vector3(0, -0.012, -0.085), new THREE.Vector3(0, -0.07, -0.075),
      new THREE.Vector3(0, -0.085, -0.058), new THREE.Vector3(0, -0.085, 0.058), new THREE.Vector3(0, -0.07, 0.075),
      new THREE.Vector3(0, -0.012, 0.085), new THREE.Vector3(0, 0, 0.085),
    ], false, 'catmullrom', 0.2);
    add(hg, new THREE.Mesh(new THREE.TubeGeometry(rod, 60, 0.0026, 10), M.chrome));
    const grip = new THREE.Mesh(new THREE.LatheGeometry([[0, -0.054], [0.0105, -0.054], [0.0125, -0.046], [0.0118, 0], [0.0125, 0.046], [0.0105, 0.054], [0, 0.054]].map(([r, y]) => new THREE.Vector2(r, y)), 24), wood);
    grip.rotation.x = Math.PI / 2;
    add(hg, grip, 0, -0.085, 0);
    for (const sz of [-1, 1]) {
      const tab = add(hg, new THREE.Mesh(new RoundedBoxGeometry(0.014, 0.012, 0.012, 2, 0.002), alu), -sx * 0.006, -0.002, sz * 0.085);
      tab.castShadow = true;
    }
    hg.position.set(sx * (plateW / 2 + 0.004), -slab / 2, 0);
    hg.rotation.z = sx * 0.2;      // hangs just clear of the body side
    root.add(hg);
  }

  // ---- mirror-polished stainless body ----
  const body = new THREE.Group();
  body.position.y = -slab;
  root.add(body);
  const steel = M.stainless.clone(); steel.roughness = 0.36; steel.metalness = 0.82; steel.envMapIntensity = 3.0;
  const t = 0.0015, band = 0.072, slopeH = 0.11, slopeOut = 0.06;
  const zb = -bodyD / 2, zf = bodyD / 2, H = bodyH;
  const [ox, oy, oz] = GRILL.center, F = (v) => v.toFixed(5);
  // Second smallest distance to the walls of the body, painted on the outside only. The rolled rim under the plate and the
  // pressed rims of the ports stay bare: enamel would crack off them.
  coat('grill', steel, { world: true, grade: `(p.x - ${F(ox)}) / ${F(bodyW)} + 0.5`, edge: /* glsl */`
    p -= vec3(${F(ox)}, ${F(oy - slab)}, ${F(oz)});
    float front = ${F(zf)} + ${F(slopeOut)} * clamp((-p.y - ${F(band)}) / ${F(slopeH)}, 0.0, 1.0) - p.z;
    if (p.y > -0.0042 || (front < -0.0003 && p.y > -${F(band)})) return -1.0;
    vec3 d = abs(vec3(${F(bodyW / 2)} - abs(p.x), min(-p.y - 0.0042, p.y + ${F(H)}), min(front, p.z - ${F(zb)})));
    if (min(d.x, min(d.y, d.z)) > 0.0012) return -1.0;
    float mid = max(min(d.x, d.y), min(max(d.x, d.y), d.z));
    return front < 0.004 ? min(mid, abs(p.y + ${F(band)}) + 0.0012) : mid;` });
  // Side walls follow the body cross-section: vertical band, sloped control panel, plinth.
  const side = new THREE.Shape();
  side.moveTo(zb, 0); side.lineTo(zf, 0); side.lineTo(zf, -band); side.lineTo(zf + slopeOut, -band - slopeH);
  side.lineTo(zf + slopeOut, -H); side.lineTo(zb, -H); side.closePath();
  for (const sx of [-1, 1]) {
    let g = new THREE.ExtrudeGeometry(side, { depth: t, bevelEnabled: false });
    g.rotateY(-Math.PI / 2);            // shape X→world Z
    g.scale(1, 1, -1);
    g.translate(sx * bodyW / 2 - (sx > 0 ? 0 : -t), 0, 0);
    g = worldUV(g, 1); g.computeVertexNormals();
    const m = add(body, new THREE.Mesh(g, steel));
    m.material = steel; m.material.side = THREE.DoubleSide;
  }
  const plate = (w, h) => worldUV(new THREE.BoxGeometry(w, h, t), 1);
  // Back wall with louvre slit groups.
  add(body, new THREE.Mesh(plate(bodyW, H), steel), 0, -H / 2, zb + t / 2);
  const slitGeo = new THREE.BoxGeometry(0.004, 0.05, 0.001), slitMat = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.9 });
  const nGroups = Math.max(1, Math.floor((bodyW - 0.1) / 0.14));
  const slits = new THREE.InstancedMesh(slitGeo, slitMat, nGroups * 6);
  let si = 0;
  for (let grp = 0; grp < nGroups; grp++) for (let k = 0; k < 6; k++) {
    mtx.makeTranslation((grp - (nGroups - 1) / 2) * 0.14 + k * 0.011 - 0.027, -H * 0.42, zb - 0.0003);
    slits.setMatrixAt(si++, mtx);
  }
  body.add(slits);
  // Bottom.
  add(body, new THREE.Mesh(worldUV(new THREE.BoxGeometry(bodyW, t, bodyD + slopeOut), 1), steel), 0, -H + t / 2, slopeOut / 2);
  // Rolled top rim the slab rests on.
  for (const sz of [-1, 1]) add(body, new THREE.Mesh(worldUV(new RoundedBoxGeometry(bodyW, 0.004, 0.012, 2, 0.0015), 1), steel), 0, -0.002, sz * (bodyD / 2 - 0.006));
  for (const sx of [-1, 1]) add(body, new THREE.Mesh(worldUV(new RoundedBoxGeometry(0.012, 0.004, bodyD, 2, 0.0015), 1), steel), sx * (bodyW / 2 - 0.006), -0.002, 0);

  // Front band with five obround observation ports.
  const bandShape = new THREE.Shape();
  bandShape.moveTo(-bodyW / 2, -band - 0.004); bandShape.lineTo(bodyW / 2, -band - 0.004); bandShape.lineTo(bodyW / 2, 0); bandShape.lineTo(-bodyW / 2, 0); bandShape.closePath();
  const portW = 0.045, portH = 0.014, portY = -band * 0.52, ports = [];
  const nPorts = Math.max(2, Math.floor((bodyW - 0.08) / 0.11));
  for (let i = 0; i < nPorts; i++) {
    const cx = (i - (nPorts - 1) / 2) * 0.105;
    bandShape.holes.push(obround(new THREE.Path(), cx, portY, portW, portH, true));
    ports.push(cx);
  }
  let bandGeo = new THREE.ExtrudeGeometry(bandShape, { depth: t, bevelEnabled: false, curveSegments: 16 });
  bandGeo = worldUV(bandGeo, 1); bandGeo.computeVertexNormals();
  add(body, new THREE.Mesh(bandGeo, steel), 0, 0, zf - t);
  // Pressed rim around each port.
  for (const cx of ports) {
    const a = portW / 2 - portH / 2, r = portH / 2 + 0.0012;
    const pts = [];
    for (let k = 0; k <= 40; k++) {
      const u = k / 40 * Math.PI * 2, cxo = Math.cos(u) >= 0 ? a : -a;
      pts.push(new THREE.Vector3(cx + cxo + Math.cos(u) * r, portY + Math.sin(u) * r, 0));
    }
    const rim = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 60, 0.0014, 8, true), steel);
    add(body, rim, 0, 0, zf + 0.0004);
  }
  // Sloped control panel and plinth.
  const slopeLen = Math.hypot(slopeH, slopeOut), slopeAng = Math.atan2(slopeOut, slopeH);
  const panel = add(body, new THREE.Mesh(worldUV(new THREE.BoxGeometry(bodyW, slopeLen, t), 1), steel), 0, -band - slopeH / 2, zf + slopeOut / 2);
  panel.rotation.x = -slopeAng;
  add(body, new THREE.Mesh(plate(bodyW, H - band - slopeH), steel), 0, -(band + slopeH) - (H - band - slopeH) / 2, zf + slopeOut - t / 2);

  // Knobs and maker's badge sit on the slope, normal to it.
  const onSlope = new THREE.Group();
  onSlope.position.set(0, -band - slopeH / 2, zf + slopeOut / 2);
  onSlope.rotation.x = -slopeAng;
  body.add(onSlope);
  const knobs = [];
  const arrow = canvasTex(128, 128, (c, w) => {
    c.fillStyle = '#0e0c0b'; c.fillRect(0, 0, w, w);
    c.fillStyle = '#e9e4da'; c.beginPath(); c.moveTo(w / 2, 10); c.lineTo(w / 2 + 11, 44); c.lineTo(w / 2 - 11, 44); c.fill();
    c.fillStyle = '#c8281e'; c.fillRect(w / 2 - 3, 44, 6, 26);
  });
  for (const sx of [-1, 1]) {
    const k = new THREE.Group();
    const skirt = new THREE.Mesh(new THREE.LatheGeometry([[0, 0], [0.0225, 0], [0.0225, 0.004], [0.019, 0.009], [0.0165, 0.02], [0.015, 0.024], [0, 0.024]].map(([r, y]) => new THREE.Vector2(r, y)), 40), M.bakelite);
    skirt.rotation.x = Math.PI / 2;
    // Knurled grip: shallow flutes around the barrel.
    const flutes = [];
    for (let f = 0; f < 18; f++) {
      const a = (f / 18) * Math.PI * 2;
      const fl = new THREE.CylinderGeometry(0.0016, 0.0016, 0.012, 6);
      fl.rotateX(Math.PI / 2); fl.translate(Math.cos(a) * 0.0172, Math.sin(a) * 0.0172, 0.014);
      flutes.push(fl);
    }
    k.add(new THREE.Mesh(mergeGeometries(flutes), M.bakelite));
    const face = new THREE.Mesh(new THREE.CircleGeometry(0.0145, 32), new THREE.MeshStandardMaterial({ map: arrow, roughness: 0.35 }));
    face.position.z = 0.0242;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.01, 12), M.chrome);
    stem.rotation.x = Math.PI / 2; stem.position.z = -0.004;
    k.add(skirt, face, stem);
    k.position.set(sx * (bodyW / 2 - 0.085), 0, t / 2 + 0.008);
    k.rotation.z = sx > 0 ? -0.5 : -0.38;
    k.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    onSlope.add(k); knobs.push(k);
  }
  const badgeTex = canvasTex(256, 256, (c, w) => {
    c.fillStyle = '#1c3f8f'; c.beginPath(); c.arc(w / 2, w / 2, w / 2, 0, 7); c.fill();
    c.strokeStyle = '#d7dbe2'; c.lineWidth = 10; c.beginPath(); c.arc(w / 2, w / 2, w / 2 - 12, 0, 7); c.stroke();
    c.fillStyle = '#eef0f4'; c.font = 'bold 84px "PingFang TC","Heiti TC",sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('餅爐', w / 2, w / 2 + 4);
  });
  const badge = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.0012, 36), [M.chrome, new THREE.MeshStandardMaterial({ map: badgeTex, roughness: 0.3, metalness: 0.2 }), M.chrome]);
  badge.rotation.x = Math.PI / 2; badge.position.set(0, 0.004, t / 2 + 0.0008);
  onSlope.add(badge);
  // Piezo igniter button beside each knob.
  for (const sx of [-1, 1]) {
    const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.0065, 0.006, 20), new THREE.MeshStandardMaterial({ color: 0xb3221a, roughness: 0.35 }));
    btn.rotation.x = Math.PI / 2; btn.position.set(sx * (bodyW / 2 - 0.135), -0.012, t / 2 + 0.003);
    onSlope.add(btn);
  }

  // ---- burner chamber: dark interior, two cast-iron bars, four lines of flame ----
  const dark = new THREE.MeshStandardMaterial({ color: 0x0c0b0a, roughness: 0.95, metalness: 0.2 });
  add(body, new THREE.Mesh(new THREE.BoxGeometry(bodyW - 0.01, 0.002, bodyD - 0.01), dark), 0, -H + 0.02, 0, false);
  const flameGeo = new THREE.ConeGeometry(0.0034, 0.016, 6, 1, true);
  flameGeo.translate(0, 0.008, 0);
  const barLen = bodyW - 0.08, perLine = Math.round(barLen / 0.0135), lines = 4;
  flameGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(Float32Array.from({ length: perLine * lines }, () => Math.random()), 1));
  const flameMat = flameMaterial();
  const flames = new THREE.InstancedMesh(flameGeo, flameMat, perLine * lines);
  flames.frustumCulled = false;
  let fi = 0;
  const barY = -0.125;
  for (const bz of [-bodyD * 0.23, bodyD * 0.23]) {
    const bar = new THREE.Mesh(worldUV(new RoundedBoxGeometry(barLen, 0.022, 0.058, 2, 0.006), 1), M.castIron);
    add(body, bar, 0, barY, bz, false);
    for (const ez of [-1, 1]) for (let k = 0; k < perLine; k++) {
      mtx.makeTranslation((k / (perLine - 1) - 0.5) * (barLen - 0.02), barY + 0.011, bz + ez * 0.025);
      flames.setMatrixAt(fi++, mtx);
    }
  }
  body.add(flames);
  // Underside of the slab as seen through the ports: soot-dark, catching the blue glow.
  add(body, new THREE.Mesh(new THREE.BoxGeometry(plateW - 0.02, 0.001, plateD - 0.02), new THREE.MeshStandardMaterial({ color: 0x1a1512, roughness: 0.8, emissive: 0x0a1a55, emissiveIntensity: 0.5 })), 0, -GRILL.holeDepth + slab - 0.004, 0, false);

  // Gas inlet on the left end.
  const barb = new THREE.Group();
  const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.012, 6), M.brass);
  const nip = new THREE.Mesh(new THREE.LatheGeometry([[0.004, 0], [0.0062, 0.002], [0.0052, 0.008], [0.0066, 0.01], [0.0056, 0.016], [0.007, 0.018], [0.006, 0.026], [0.004, 0.026]].map(([r, y]) => new THREE.Vector2(r, y)), 16), M.brass);
  nip.position.y = 0.006;
  barb.add(nut, nip); barb.rotation.z = Math.PI / 2;
  barb.position.set(-bodyW / 2 - 0.006, 0.93 - GRILL.center[1] + slab, 0);
  barb.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  body.add(barb);

  // Rubber feet.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.017, feet, 20), M.blackPlastic);
    add(body, foot, sx * (bodyW / 2 - 0.045), -H - feet / 2, sz * (bodyD / 2 - 0.045) + (sz > 0 ? slopeOut * 0.6 : 0));
  }

  // Flat hit targets for picking holes.
  const hitGeo = new THREE.CircleGeometry(holeR * 1.15, 20).rotateX(-Math.PI / 2);
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  const hits = holes.map((h, i) => {
    const m = new THREE.Mesh(hitGeo, hitMat);
    m.position.set(h.x, 0.001, h.z); m.userData.hole = i;
    root.add(m); return m;
  });

  const oiled = new THREE.Color(0x6e4a1c);
  return {
    root, holes, cups, hits, knobs,
    setOil(i, oil) {
      const m = cups[i].material;
      m.roughness = THREE.MathUtils.lerp(0.37, 0.09, oil);
      m.clearcoat = oil * 0.6;
      m.color.copy(m.userData.base).lerp(oiled, oil * 0.25);
    },
    update(time) { flameMat.uniforms.uTime.value = time; },
  };
}
