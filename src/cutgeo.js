import * as THREE from 'three';
import { FACE, cookedDepth } from './ooze.js';
import { shellProfile, bakeColor, CAKE_DIM } from './cake.js';
import { FLAVORS } from './config.js';
import { mulberry32 } from './core/noise.js';

const UP = new THREE.Vector3(0, 1, 0);
const MM = 1000;
const PX = 8;                                   // cross-section texture resolution, pixels per mm
const TW = Math.round(FACE.w * MM * PX), TH = Math.round(FACE.h * MM * PX);

// Splits a mesh's geometry by the vertical plane through the origin with normal `n`,
// after moving it by `matrix`. Returns one geometry per side (index 0: n·p > 0) and the
// segments where the surface crosses the plane.
function clipMesh(mesh, matrix, n) {
  const g = mesh.geometry, pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv, br = g.attributes.aBrown;
  const nm = new THREE.Matrix3().getNormalMatrix(matrix);
  const W = 9, count = pos.count, V = new Float32Array(count * W), D = new Float32Array(count);
  const p = new THREE.Vector3(), q = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    p.fromBufferAttribute(pos, i).applyMatrix4(matrix);
    q.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
    V.set([p.x, p.y, p.z, q.x, q.y, q.z, uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0, br ? br.getX(i) : 1], i * W);
    D[i] = p.dot(n);
  }
  const out = [[], []], segs = [];
  const idx = g.index ? g.index.array : null, tris = (idx ? idx.length : count) / 3;
  const range = g.drawRange, t0 = Math.floor(range.start / 3), t1 = Math.min(tris, range.count === Infinity ? tris : t0 + range.count / 3);
  const lerp = (a, b, t) => { const r = new Array(W); for (let k = 0; k < W; k++) r[k] = V[a * W + k] + (V[b * W + k] - V[a * W + k]) * t; return r; };
  const vert = (a) => Array.from(V.subarray(a * W, a * W + W));
  for (let t = t0; t < t1; t++) {
    const tri = idx ? [idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]] : [t * 3, t * 3 + 1, t * 3 + 2];
    const d = tri.map((i) => D[i]);
    if (d[0] >= 0 && d[1] >= 0 && d[2] >= 0) { for (const i of tri) out[0].push(vert(i)); continue; }
    if (d[0] <= 0 && d[1] <= 0 && d[2] <= 0) { for (const i of tri) out[1].push(vert(i)); continue; }
    const poly = [[], []], cut = [];
    for (let k = 0; k < 3; k++) {
      const a = tri[k], b = tri[(k + 1) % 3], da = d[k], db = d[(k + 1) % 3];
      if (da >= 0) poly[0].push(vert(a));
      if (da <= 0) poly[1].push(vert(a));
      if ((da > 0 && db < 0) || (da < 0 && db > 0)) {
        const x = lerp(a, b, da / (da - db));
        poly[0].push(x); poly[1].push(x); cut.push(x);
      } else if (da === 0) cut.push(vert(a));
    }
    for (const s of [0, 1]) for (let k = 1; k + 1 < poly[s].length; k++) out[s].push(poly[s][0], poly[s][k], poly[s][k + 1]);
    if (cut.length >= 2) segs.push([cut[0], cut[1]]);
  }
  const build = (list) => {
    if (!list.length) return null;
    const P = new Float32Array(list.length * 3), N = new Float32Array(list.length * 3), U = new Float32Array(list.length * 2), Bn = new Float32Array(list.length);
    list.forEach((v, i) => {
      P.set(v.slice(0, 3), i * 3);
      const l = Math.hypot(v[3], v[4], v[5]) || 1;
      N.set([v[3] / l, v[4] / l, v[5] / l], i * 3);
      U.set(v.slice(6, 8), i * 2); Bn[i] = v[8];
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(N, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(U, 2));
    if (br) geo.setAttribute('aBrown', new THREE.BufferAttribute(Bn, 1));
    return geo;
  };
  return { geos: [build(out[0]), build(out[1])], segs };
}

// Orders the points where a closed, star-shaped surface crosses the plane into one outline.
function outline(segs, tangent) {
  const pts = [];
  for (const s of segs) for (const v of s) pts.push([v[0] * tangent.x + v[2] * tangent.z, v[1]]);
  if (pts.length < 6) return null;
  const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cy = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  pts.sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
  const loop = [];
  for (const p of pts) { const l = loop[loop.length - 1]; if (!l || Math.hypot(p[0] - l[0], p[1] - l[1]) > 2e-5) loop.push(p); }
  return loop.length >= 3 ? loop : null;
}

// Cross-section of one shell in the cut plane: `path` runs along the faces that were
// against the mould (rim → floor → rim); closing it gives the whole section.
function shellSection(shell, matrix) {
  const { pts, brown } = shellProfile();
  const y0 = new THREE.Vector3(0, 0, 0).applyMatrix4(matrix).y, y1 = new THREE.Vector3(0, 1, 0).applyMatrix4(matrix).y;
  const sy = (y1 - y0) * shell.fill;
  const path = [];
  for (let j = pts.length - 1; j >= 1; j--) path.push({ u: -pts[j].x, y: y0 + sy * pts[j].y, b: brown[j] });
  for (let j = 0; j < pts.length; j++) path.push({ u: pts[j].x, y: y0 + sy * pts[j].y, b: brown[j] });
  return { shell, path, top: y0 + sy * CAKE_DIM.H, floor: y0, up: Math.sign(sy), cooked: cookedDepth(shell.done), thick: shell.height };
}

const css = (c, a = 1) => { const s = new THREE.Color().copy(c).convertLinearToSRGB(); return `rgba(${Math.round(s.r * 255)},${Math.round(s.g * 255)},${Math.round(s.b * 255)},${a})`; };
const hex = (h) => new THREE.Color(h).convertSRGBToLinear();
const X = (u) => (u * MM + FACE.w * MM / 2) * PX, Y = (y) => (FACE.h * MM - y * MM) * PX;

function trace(ctx, pts, close, sx = X, sy = Y) {
  ctx.beginPath();
  pts.forEach((p, i) => { const x = sx(p.u ?? p[0]), y = sy(p.y ?? p[1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
  if (close) ctx.closePath();
}

function paintShell(ctx, sec, rnd) {
  const done = sec.shell.done, mm = PX;
  const crumb = hex('#fbf0cf').lerp(hex('#f8e4ab'), THREE.MathUtils.smoothstep(done, 0.3, 1.0)).lerp(hex('#d9b068'), THREE.MathUtils.smoothstep(done, 1.1, 1.8));
  const raw = hex('#ecdba2'), gel = crumb.clone().lerp(hex('#c9a865'), 0.55);
  const box = { u0: -CAKE_DIM.R, u1: CAKE_DIM.R, y0: Math.min(sec.floor, sec.top), y1: Math.max(sec.floor, sec.top) };
  ctx.save();
  trace(ctx, sec.path, true); ctx.clip();
  ctx.fillStyle = css(crumb); ctx.fillRect(0, 0, TW, TH);
  // Faint moisture gradient: the crumb is a touch deeper toward the middle of the cake.
  const grad = ctx.createLinearGradient(0, Y(sec.floor), 0, Y(sec.top));
  grad.addColorStop(0, 'rgba(255,248,220,0.2)'); grad.addColorStop(1, 'rgba(190,140,60,0.1)');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, TW, TH);
  // Steam tunnels and pores: a griddle cake cooks from one face, so the cells run up from it.
  const area = (box.u1 - box.u0) * (box.y1 - box.y0) * 1e6;
  for (let k = 0; k < area * 0.8; k++) {
    const u = box.u0 + rnd() * (box.u1 - box.u0), y = box.y0 + rnd() * (box.y1 - box.y0);
    const big = rnd() < 0.06, r = (big ? 0.35 + rnd() * 0.4 : 0.07 + rnd() * rnd() * 0.3) * mm, stretch = 1.1 + rnd() * (big ? 2.2 : 1.3);
    const x = X(u), yy = Y(y), tilt = (rnd() - 0.5) * 0.5;
    ctx.fillStyle = `rgba(${165 + rnd() * 25 | 0},${118 + rnd() * 20 | 0},55,${0.14 + rnd() * 0.26})`;
    ctx.beginPath(); ctx.ellipse(x, yy, r, r * stretch, tilt, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(255,244,210,0.3)'; ctx.lineWidth = Math.max(1, r * 0.3);
    ctx.beginPath(); ctx.ellipse(x, yy + sec.up * r * 0.25, r, r * stretch, tilt, sec.up > 0 ? 0.3 : 3.44, sec.up > 0 ? 2.84 : 5.98); ctx.stroke();
  }
  for (let k = 0; k < area * 6; k++) {
    ctx.fillStyle = rnd() < 0.5 ? 'rgba(120,80,30,0.07)' : 'rgba(255,250,228,0.12)';
    ctx.fillRect(X(box.u0 + rnd() * (box.u1 - box.u0)), Y(box.y0 + rnd() * (box.y1 - box.y0)), 1 + rnd() * 2, 1 + rnd() * 2);
  }
  // Crust: the colour of the outside, fading into the crumb over a couple of millimetres.
  const depth = 0.5 + 0.45 * Math.min(done, 1.8);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const col = new THREE.Color();
  for (const [w, a] of [[2.6, 0.07], [1.8, 0.12], [1.1, 0.24], [0.65, 0.45], [0.32, 0.95]]) {
    ctx.lineWidth = 2 * w * depth * mm;
    for (let i = 0; i + 1 < sec.path.length; i++) {
      const p = sec.path[i], q = sec.path[i + 1], b = (p.b + q.b) / 2;
      bakeColor(done * (0.25 + 0.75 * b) * 1.05, col);
      ctx.strokeStyle = css(col, a * (0.55 + 0.45 * b));
      ctx.beginPath(); ctx.moveTo(X(p.u), Y(p.y)); ctx.lineTo(X(q.u), Y(q.y)); ctx.stroke();
    }
  }
  ctx.restore();

  // Whatever the heat has not reached is still batter: wet, smooth and paler.
  if (sec.cooked < sec.thick - 0.0004) {
    const layer = document.createElement('canvas'); layer.width = TW; layer.height = TH;
    const lc = layer.getContext('2d');
    // The setting front is soft: drawn blurred, and kept inside the section by the clip.
    const zone = (colour, shrink, blur) => {
      lc.globalCompositeOperation = 'source-over';
      lc.clearRect(0, 0, TW, TH);
      trace(lc, sec.path, true); lc.fillStyle = colour; lc.fill();
      lc.globalCompositeOperation = 'destination-out';
      lc.lineJoin = 'round'; lc.lineCap = 'butt'; lc.lineWidth = Math.max(1, 2 * (sec.cooked - shrink) * MM * mm);
      trace(lc, sec.path, false); lc.strokeStyle = '#000'; lc.stroke();
      ctx.save();
      trace(ctx, sec.path, true); ctx.clip();
      ctx.filter = `blur(${blur}px)`; ctx.drawImage(layer, 0, 0);
      ctx.restore();
    };
    zone(css(gel, 0.8), 0.0012, 9);
    zone(css(raw), 0, 5);
    // Sheen and a few bubbles in the wet layer.
    lc.globalCompositeOperation = 'source-atop';
    for (let k = 0; k < 60; k++) {
      const u = box.u0 + rnd() * (box.u1 - box.u0), y = box.y0 + rnd() * (box.y1 - box.y0), r = (0.1 + rnd() * 0.3) * mm;
      lc.strokeStyle = 'rgba(255,252,235,0.55)'; lc.lineWidth = 1.2;
      lc.beginPath(); lc.arc(X(u), Y(y), r, 0, 7); lc.stroke();
      lc.fillStyle = 'rgba(190,160,90,0.25)'; lc.beginPath(); lc.arc(X(u), Y(y), r, 0, 7); lc.fill();
    }
    lc.globalCompositeOperation = 'destination-in';
    lc.filter = 'blur(4px)'; lc.drawImage(layer, 0, 0); lc.filter = 'none';
    ctx.drawImage(layer, 0, 0);
  }
}

function paintFilling(ctx, loop, color, flavor, rnd) {
  const mm = PX;
  const us = loop.map((p) => p[0]), ys = loop.map((p) => p[1]);
  const u0 = Math.min(...us), u1 = Math.max(...us), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const dark = color.clone().multiplyScalar(0.55), light = color.clone().lerp(new THREE.Color(1, 1, 1), 0.35);
  // Moisture the filling has lent to the crumb around it.
  trace(ctx, loop, true);
  ctx.lineJoin = 'round'; ctx.strokeStyle = css(color, 0.22); ctx.lineWidth = 1.6 * mm; ctx.stroke();
  ctx.save();
  trace(ctx, loop, true); ctx.clip();
  ctx.fillStyle = css(color); ctx.fillRect(0, 0, TW, TH);
  const g = ctx.createLinearGradient(0, Y(y1), 0, Y(y0));
  g.addColorStop(0, css(light, 0.22)); g.addColorStop(1, css(dark, 0.22));
  ctx.fillStyle = g; ctx.fillRect(0, 0, TW, TH);
  const spot = () => [X(u0 + rnd() * (u1 - u0)), Y(y0 + rnd() * (y1 - y0))];
  const area = (u1 - u0) * (y1 - y0) * 1e6;
  if (flavor.bump === 'chunky') {
    const bean = flavor.id === 'redbean';
    for (let k = 0; k < area * 0.16 * flavor.chunk; k++) {
      const [x, y] = spot(), r = (bean ? 0.9 + rnd() * 0.8 : 0.35 + rnd() * 0.7) * mm, rot = rnd() * 3.14;
      const c = rnd() < 0.5 ? dark : color.clone().lerp(light, rnd() * 0.6);
      ctx.fillStyle = css(c, 0.8);
      ctx.beginPath(); ctx.ellipse(x, y, r * (bean ? 1.45 : 1.1), r, rot, 0, 7); ctx.fill();
      ctx.strokeStyle = css(light, 0.35); ctx.lineWidth = Math.max(1, 0.12 * mm);
      ctx.beginPath(); ctx.ellipse(x, y, r * (bean ? 1.2 : 0.9), r * 0.75, rot, 3.6, 5.4); ctx.stroke();
    }
  } else if (flavor.bump === 'fine') {
    for (let k = 0; k < area * 0.5; k++) {
      const [x, y] = spot(), r = (0.3 + rnd() * 0.9) * mm;
      ctx.fillStyle = css(rnd() < 0.5 ? dark : light, 0.16);
      ctx.beginPath(); ctx.ellipse(x, y, r * 1.4, r, rnd() * 3.14, 0, 7); ctx.fill();
    }
  } else {
    // A smooth cream: soft folds where the spoon turned it over.
    ctx.lineCap = 'round';
    for (let k = 0; k < 7; k++) {
      const [x, y] = spot(), len = (4 + rnd() * 9) * mm;
      ctx.strokeStyle = css(rnd() < 0.5 ? light : dark, 0.1); ctx.lineWidth = (0.5 + rnd() * 1.2) * mm;
      ctx.beginPath(); ctx.moveTo(x - len / 2, y); ctx.quadraticCurveTo(x, y + (rnd() - 0.5) * 3 * mm, x + len / 2, y + (rnd() - 0.5) * mm); ctx.stroke();
    }
  }
  ctx.restore();
  trace(ctx, loop, true);
  ctx.strokeStyle = css(dark, 0.35); ctx.lineWidth = 0.22 * mm; ctx.stroke();
}

// Emitter / wetness map at the film resolution: r = filling, g = raw batter of the
// first shell, b = raw batter of the second. Also returns the area of each (m²).
function buildMask(sections, loop, seam) {
  const w = FACE.nx, h = FACE.ny, s = w / (FACE.w * MM);
  const sx = (u) => (u * MM + FACE.w * MM / 2) * s, sy = (y) => (FACE.h * MM - y * MM) * s;
  const chan = (draw) => {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const c = cv.getContext('2d', { willReadFrequently: true });
    c.fillStyle = '#000'; c.fillRect(0, 0, w, h);
    draw(c);
    return c.getImageData(0, 0, w, h).data;
  };
  // Filling is pushed out hardest through the middle of the pocket and not at all along its rim.
  const fill = chan((c) => {
    if (!loop) return;
    const us = loop.map((p) => p[0]), ys = loop.map((p) => p[1]);
    const cx = sx((Math.min(...us) + Math.max(...us)) / 2), cy = sy((Math.min(...ys) + Math.max(...ys)) / 2);
    const rx = (Math.max(...us) - Math.min(...us)) / 2 * MM * s, ry = (Math.max(...ys) - Math.min(...ys)) / 2 * MM * s;
    c.save();
    trace(c, loop, true, sx, sy); c.clip();
    c.translate(cx, cy); c.scale(1, ry / rx);
    const g = c.createRadialGradient(0, 0, 0, 0, 0, rx);
    for (let k = 0; k <= 8; k++) { const v = Math.round(255 * (1 - (k / 8) ** 2)); g.addColorStop(k / 8, `rgb(${v},${v},${v})`); }
    c.fillStyle = g; c.fillRect(-rx * 2, -rx * 2, rx * 4, rx * 4);
    c.restore();
  });
  const body = chan((c) => {
    c.fillStyle = '#fff';
    for (const sec of sections) { trace(c, sec.path, true, sx, sy); c.fill(); }
    if (loop) { trace(c, loop, true, sx, sy); c.fill(); }
    if (seam) { trace(c, seam, true, sx, sy); c.fill(); }
  });
  const inLoop = chan((c) => { if (loop) { trace(c, loop, true, sx, sy); c.fillStyle = '#fff'; c.fill(); } });
  const wet = sections.map((sec) => chan((c) => {
    if (sec.cooked >= sec.thick - 0.0004) return;
    trace(c, sec.path, true, sx, sy); c.fillStyle = '#fff'; c.fill();
    c.lineJoin = 'round'; c.lineCap = 'butt'; c.lineWidth = 2 * sec.cooked * MM * s; c.strokeStyle = '#000';
    trace(c, sec.path, false, sx, sy); c.stroke();
  }));
  // What the films are fed from. The paste behind the face is under the most head at the bottom
  // of the pocket and slumps out there first, so the filling emitter leans low and central;
  // the upper face only weeps. This is what gathers the outflow into one tongue.
  let top = 0, bot = 0, mid = w / 2, half = w / 2;
  if (loop) {
    const us = loop.map((p) => p[0]), ys = loop.map((p) => p[1]);
    top = sy(Math.max(...ys)); bot = sy(Math.min(...ys));
    mid = sx((Math.min(...us) + Math.max(...us)) / 2); half = Math.max(1, (Math.max(...us) - Math.min(...us)) / 2 * MM * s);
  }
  const data = new Uint8Array(w * h * 4), emit = new Uint8Array(w * h * 4), sum = [0, 0, 0];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const src = (j * w + i) * 4, dst = ((h - 1 - j) * w + i) * 4;
    const f = fill[src];
    const v = [f, Math.min(wet[0]?.[src] ?? 0, 255 - inLoop[src]), Math.min(wet[1]?.[src] ?? 0, 255 - inLoop[src])];
    const low = bot > top ? Math.min(1, Math.max(0, (j + 0.5 - top) / (bot - top))) : 1, x = (i + 0.5 - mid) / half;
    const e = [Math.round(f * (0.12 + 0.88 * low * low * Math.exp(-2.5 * x * x))), v[1], v[2]];
    for (let k = 0; k < 3; k++) { data[dst + k] = v[k]; emit[dst + k] = e[k]; sum[k] += e[k] / 255; }
    data[dst + 3] = emit[dst + 3] = body[src];
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat), etex = new THREE.DataTexture(emit, w, h, THREE.RGBAFormat);
  for (const t of [tex, etex]) { t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; }
  const cell = (FACE.w / w) ** 2;
  return { tex, emit: etex, areas: { fill: sum[0] * cell, base: sum[1] * cell, lid: sum[2] * cell } };
}

export function capMaterial(map, mask, detail) {
  const m = new THREE.MeshStandardMaterial({ map, roughness: 0.88, metalness: 0, normalMap: detail, normalScale: new THREE.Vector2(0.9, 0.9) });
  m.userData.uniforms = { uMask: { value: mask }, uLevel: { value: new THREE.Vector3(0, 1, 1) } };   // cavity floor v, cavity top v, fraction still full
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, m.userData.uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vFaceUv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFaceUv = uv;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vFaceUv;\nuniform sampler2D uMask; uniform vec3 uLevel;\nfloat gWet;')
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        {
          vec3 k = texture2D(uMask, vFaceUv).rgb;
          float pocket = smoothstep(0.0, 0.1, k.r);
          gWet = max(pocket, max(k.g, k.b));
          // Where the filling has run out, the pocket it left is in shadow.
          float surface = mix(uLevel.x, uLevel.y, uLevel.z);
          float empty = pocket * smoothstep(surface - 0.01, surface + 0.02, vFaceUv.y) * (1.0 - uLevel.z);
          diffuseColor.rgb *= mix(1.0, 0.42, clamp(empty * 1.6, 0.0, 1.0));
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.3, gWet);')
      .replace('#include <normal_fragment_maps>', /* glsl */`
        {
          vec3 mapN = texture2D(normalMap, vNormalMapUv).xyz * 2.0 - 1.0;
          mapN.xy *= normalScale * (1.0 - 0.85 * gWet);
          normal = normalize(tbn * mapN);
        }`);
  };
  m.customProgramCacheKey = () => 'cut-face';
  return m;
}

// Cuts a cake in two along the vertical plane through its axis that contains `tangent`.
// `cake.group` must already stand where the halves are wanted; `rootInverse` takes world
// space into the frame the halves will live in (y up, origin on the cake's axis at its foot).
// Returns the two half groups with cut faces, plus what the fluid release needs to know.
export function cutCake(cake, rootInverse, tangent, detail) {
  const n = new THREE.Vector3().crossVectors(UP, tangent).normalize();
  cake.group.updateMatrixWorld(true);
  const rel = (o) => new THREE.Matrix4().multiplyMatrices(rootInverse, o.matrixWorld);
  const shells = [cake.base, cake.lid].filter(Boolean);
  const sections = shells.map((s) => shellSection(s, rel(s.group)));
  const sources = [];
  for (const s of shells) {
    sources.push({ mesh: s.body, shadow: true }, { mesh: s.top, shadow: false });
    if (s.skirt) sources.push({ mesh: s.skirt, shadow: true });
  }
  const dollop = cake.base.filling ?? null;
  const halves = [new THREE.Group(), new THREE.Group()];
  const disposables = [];
  const add = (side, geo, material, shadow) => {
    if (!geo) return;
    const m = new THREE.Mesh(geo, material);
    m.castShadow = shadow; m.receiveShadow = true;
    halves[side].add(m); disposables.push(geo);
  };
  for (const src of sources) {
    const { geos } = clipMesh(src.mesh, rel(src.mesh), n);
    add(0, geos[0], src.mesh.material, src.shadow); add(1, geos[1], src.mesh.material, src.shadow);
  }
  let loop = null;
  if (dollop) {
    const { geos, segs } = clipMesh(dollop, rel(dollop), n);
    add(0, geos[0], dollop.material, false); add(1, geos[1], dollop.material, false);
    loop = outline(segs, tangent);
  }

  // The cut face: one drawing of the cross-section, shown on both halves.
  const cv = document.createElement('canvas'); cv.width = TW; cv.height = TH;
  const ctx = cv.getContext('2d');
  const rnd = mulberry32(Math.round((cake.base.crustMat.userData.uniforms.uSeed.value || 0.37) * 1e6));
  ctx.fillStyle = '#e9cf8f'; ctx.fillRect(0, 0, TW, TH);
  for (const sec of sections) paintShell(ctx, sec, rnd);
  const gap = cake.gap ?? 0;
  if (sections.length === 2 && gap < 0.0006) {
    // Where the two shells closed on each other: fused in the middle, a visible line toward the rim.
    const y = sections[0].top, R = CAKE_DIM.R;
    ctx.lineCap = 'round';
    for (let k = 0; k < 60; k++) {
      const u = -R + (k / 60) * 2 * R, edge = THREE.MathUtils.smoothstep(Math.abs(u) / R, 0.55, 1);
      ctx.strokeStyle = `rgba(105,66,24,${0.2 + 0.5 * edge})`; ctx.lineWidth = (0.14 + 0.5 * edge) * PX;
      ctx.beginPath(); ctx.moveTo(X(u), Y(y) + (rnd() - 0.5) * 2); ctx.lineTo(X(u + 2 * R / 60), Y(y) + (rnd() - 0.5) * 2); ctx.stroke();
    }
  }
  const flavor = dollop ? FLAVORS.find((f) => f.id === dollop.userData.flavor) : null;
  // Filling held the shells apart: between their rims the cut shows it pressed thin, out to the edge.
  let seam = null;
  if (sections.length === 2 && gap > 1e-4 && loop) {
    const r = CAKE_DIM.R - 0.0006, y = sections[0].top;
    seam = [[-r, y], [r, y], [r, y + gap], [-r, y + gap]];
    trace(ctx, seam, true);
    const g = ctx.createLinearGradient(X(-r), 0, X(r), 0), c = dollop.material.color;
    g.addColorStop(0, css(c.clone().multiplyScalar(0.68))); g.addColorStop(0.25, css(c.clone().multiplyScalar(0.8)));
    g.addColorStop(0.75, css(c.clone().multiplyScalar(0.8))); g.addColorStop(1, css(c.clone().multiplyScalar(0.68)));
    ctx.fillStyle = g; ctx.fill();
  }
  if (loop) paintFilling(ctx, loop, dollop.material.color, flavor, rnd);
  const map = new THREE.CanvasTexture(cv);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const mask = buildMask(sections, loop, seam);
  const nmap = detail.clone(); nmap.repeat.set(FACE.w / 0.022, FACE.h / 0.022); nmap.needsUpdate = true;

  const polys = sections.map((s) => s.path.map((p) => [p.u, p.y]));
  if (seam) polys.push(seam);
  if (loop) polys.push(loop);
  const caps = [];
  halves.forEach((half, side) => {
    const out = side === 0 ? n.clone().negate() : n.clone();     // outward normal of this half's cut face
    const P = [], N = [], U = [];
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), e = new THREE.Vector3(), f = new THREE.Vector3();
    for (const poly of polys) {
      const contour = poly.map((p) => new THREE.Vector2(p[0], p[1]));
      for (const tri of THREE.ShapeUtils.triangulateShape(contour, [])) {
        const at = (i, v) => v.copy(tangent).multiplyScalar(poly[i][0]).addScaledVector(UP, poly[i][1]);
        at(tri[0], a); at(tri[1], b); at(tri[2], c);
        const order = e.subVectors(b, a).cross(f.subVectors(c, a)).dot(out) > 0 ? [0, 1, 2] : [0, 2, 1];
        for (const k of order) {
          const p = poly[tri[k]];
          P.push(tangent.x * p[0], p[1], tangent.z * p[0]); N.push(out.x, out.y, out.z);
          U.push(p[0] / FACE.w + 0.5, p[1] / FACE.h);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    const mat = capMaterial(map, mask.tex, nmap);
    const cap = new THREE.Mesh(geo, mat);
    cap.receiveShadow = true; cap.castShadow = true;
    half.add(cap); caps.push(cap);
    disposables.push(geo, mat);
  });
  disposables.push(map, mask.tex, mask.emit, nmap);

  const ys = loop ? loop.map((p) => p[1]) : [0, 0];
  return {
    halves, caps, normal: n, sections, loop, mask: mask.tex, emit: mask.emit, areas: mask.areas,
    cavity: { y0: Math.min(...ys), y1: Math.max(...ys) },
    dispose() { for (const d of disposables) d.dispose(); },
  };
}
