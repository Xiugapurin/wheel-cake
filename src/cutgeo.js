import * as THREE from 'three';
import { FACE, cookedDepth } from './ooze.js';
import { shellProfile, bakeColor, CAKE_DIM } from './cake.js';
import { FLAVORS } from './config.js';
import { makeFbm, mulberry32 } from './core/noise.js';
import { BODY, MIXES, NF, PIECES } from './filling/look.js';

const UP = new THREE.Vector3(0, 1, 0);
const MM = 1000;
const PX = 8;                                   // cross-section texture resolution, pixels per mm
const TW = Math.round(FACE.w * MM * PX), TH = Math.round(FACE.h * MM * PX);

const CARRIED = ['position', 'normal', 'uv', 'aBrown', 'aRest', 'aRestN', 'aTint', ...Array.from({ length: MIXES }, (_, k) => 'aMix' + k)];
class Grow {
  constructor(Type, n) { this.a = new Type(n); this.n = 0; }
  room(k) { if (this.n + k > this.a.length) { const b = new this.a.constructor(Math.max(this.a.length * 2, this.n + k)); b.set(this.a); this.a = b; } }
}

// Splits a mesh's geometry by the vertical plane through the origin with normal `n`,
// after moving it by `matrix`. Returns one geometry per side (index 0: n·p > 0) and the
// closed outlines [[x, y, z], ...] in which the surface crosses the plane.
function clipMesh(mesh, matrix, n) {
  const g = mesh.geometry, src = CARRIED.filter((k) => g.attributes[k]).map((k) => ({ k, at: 0, attr: g.attributes[k], size: g.attributes[k].itemSize }));
  let W = 0;
  for (const s of src) { s.at = W; W += s.size; }
  const count = g.attributes.position.count, V = new Float32Array(count * W), D = new Float32Array(count);
  for (const s of src) { const a = s.attr.array; for (let i = 0; i < count; i++) for (let c = 0; c < s.size; c++) V[i * W + s.at + c] = a[i * s.size + c]; }
  const e = matrix.elements, m = new THREE.Matrix3().getNormalMatrix(matrix).elements;
  for (let i = 0; i < count; i++) {
    const o = i * W, x = V[o], y = V[o + 1], z = V[o + 2], a = V[o + 3], b = V[o + 4], c = V[o + 5];
    V[o] = e[0] * x + e[4] * y + e[8] * z + e[12]; V[o + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; V[o + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
    const nx = m[0] * a + m[3] * b + m[6] * c, ny = m[1] * a + m[4] * b + m[7] * c, nz = m[2] * a + m[5] * b + m[8] * c, l = 1 / (Math.hypot(nx, ny, nz) || 1);
    V[o + 3] = nx * l; V[o + 4] = ny * l; V[o + 5] = nz * l;
    // Never exactly on the plane, so every triangle it meets is crossed along two edges.
    D[i] = V[o] * n.x + V[o + 1] * n.y + V[o + 2] * n.z || 1e-9;
  }
  const idx = g.index ? g.index.array : null, end = Math.min(idx ? idx.length : count, g.drawRange.start + g.drawRange.count);
  const verts = [new Grow(Float32Array, count * W * 0.7 | 0), new Grow(Float32Array, count * W * 0.7 | 0)], tris = [new Grow(Uint32Array, 4096), new Grow(Uint32Array, 4096)];
  const map = [new Int32Array(count).fill(-1), new Int32Array(count).fill(-1)];
  const keep = (s, i) => {
    if (map[s][i] < 0) { const v = verts[s]; v.room(W); v.a.set(V.subarray(i * W, i * W + W), v.n); map[s][i] = v.n / W; v.n += W; }
    return map[s][i];
  };
  const crossings = new Map(), rim = [];
  const cross = (a, b) => {
    const lo = Math.min(a, b), hi = Math.max(a, b), key = lo * count + hi;
    let c = crossings.get(key);
    if (c === undefined) {
      const t = D[lo] / (D[lo] - D[hi]), ids = [0, 0];
      for (const s of [0, 1]) { const v = verts[s]; v.room(W); for (let k = 0; k < W; k++) v.a[v.n + k] = V[lo * W + k] + (V[hi * W + k] - V[lo * W + k]) * t; ids[s] = v.n / W; v.n += W; }
      const o = ids[0] * W, a0 = verts[0].a;
      c = rim.length; rim.push({ ids, p: [a0[o], a0[o + 1], a0[o + 2]], next: [] });
      crossings.set(key, c);
    }
    return c;
  };
  const put = (s, a, b, c) => { const t = tris[s]; t.room(3); t.a[t.n++] = a; t.a[t.n++] = b; t.a[t.n++] = c; };
  for (let t = g.drawRange.start; t + 2 < end; t += 3) {
    const i = idx ? idx[t] : t, j = idx ? idx[t + 1] : t + 1, k = idx ? idx[t + 2] : t + 2, a = D[i] > 0, b = D[j] > 0, c = D[k] > 0;
    if (a === b && b === c) { const s = a ? 0 : 1; put(s, keep(s, i), keep(s, j), keep(s, k)); continue; }
    // One corner is alone on its side of the plane; turn the triangle so it comes first.
    const [p, q, r] = b === c ? [i, j, k] : a === c ? [j, k, i] : [k, i, j], s = D[p] > 0 ? 0 : 1, o = 1 - s, x = cross(p, q), y = cross(p, r);
    put(s, keep(s, p), rim[x].ids[s], rim[y].ids[s]);
    put(o, rim[x].ids[o], keep(o, q), keep(o, r)); put(o, rim[x].ids[o], keep(o, r), rim[y].ids[o]);
    rim[x].next.push(y); rim[y].next.push(x);
  }
  const geos = [0, 1].map((s) => {
    if (!tris[s].n) return null;
    const out = new THREE.BufferGeometry(), nv = verts[s].n / W, v = verts[s].a;
    for (const { k, at, size, attr } of src) {
      const a = new attr.array.constructor(nv * size);
      for (let i = 0; i < nv; i++) for (let c = 0; c < size; c++) a[i * size + c] = v[i * W + at + c];
      out.setAttribute(k, new THREE.BufferAttribute(a, size, attr.normalized));
    }
    out.setIndex(new THREE.BufferAttribute(tris[s].a.slice(0, tris[s].n), 1));
    return out;
  });
  const loops = [];
  for (const start of rim) {
    if (start.seen) continue;
    const loop = [];
    for (let at = start; at && !at.seen; at = at.next.map((i) => rim[i]).find((r) => !r.seen)) { at.seen = true; loop.push(at.p); }
    if (loop.length > 2) loops.push(loop);
  }
  return { geos, loops };
}

// Cross-section of one shell in the cut plane: `path` runs along the faces that were
// against the mould (rim → floor → rim); closing it gives the whole section. The shell may be
// upside down and a little tilted.
function shellSection(shell, matrix, tangent) {
  const { pts, brown } = shellProfile(), v = new THREE.Vector3();
  const across = tangent.clone().transformDirection(matrix.clone().invert()).setY(0).normalize();
  const at = (u, y, b) => { v.copy(across).multiplyScalar(u).setY(y * shell.fill).applyMatrix4(matrix); return { u: v.dot(tangent), y: v.y, b }; };
  const path = [];
  for (let j = pts.length - 1; j >= 1; j--) path.push(at(-pts[j].x, pts[j].y, brown[j]));
  for (let j = 0; j < pts.length; j++) path.push(at(pts[j].x, pts[j].y, brown[j]));
  const floor = at(0, 0, 0).y, top = at(0, CAKE_DIM.H, 0).y;
  return { shell, path, top, floor, up: Math.sign(top - floor), cooked: cookedDepth(shell.done), thick: shell.height };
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
  const us = sec.path.map((p) => p.u), ys = sec.path.map((p) => p.y);
  const box = { u0: Math.min(...us), u1: Math.max(...us), y0: Math.min(...ys), y1: Math.max(...ys) };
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

// What a filling looks like cut through (the face stands upright, out of the overhead light, so
// dark fillings are painted a little lighter than their skin): `mix(u, y)` gives the share of each
// flavour there. Returns where it painted loose pieces, and where a stretchy filling pulls strings.
const swirl = makeFbm(83, 4, 3, 0.55);
const wash = (ctx, x, y, r, inner, outer) => { const g = ctx.createRadialGradient(x - r * 0.25, y - r * 0.3, r * 0.1, x, y, r); g.addColorStop(0, inner); g.addColorStop(1, outer); return g; };
// Traces a closed outline through `n` points round (x, y), each pulled in at random by up to `rough`.
function blob(ctx, x, y, rx, ry, rot, n, rough, rnd, round) {
  const c = Math.cos(rot), s = Math.sin(rot), pts = Array.from({ length: n }, (_, i) => { const a = i / n * 2 * Math.PI, k = 1 - rough * rnd(), u = Math.cos(a) * rx * k, v = Math.sin(a) * ry * k; return [x + u * c - v * s, y + u * s + v * c]; });
  ctx.beginPath();
  if (!round) pts.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p)));
  else pts.forEach((p, i) => { const q = pts[(i + 1) % n], m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; if (!i) { const o = pts[n - 1]; ctx.moveTo((p[0] + o[0]) / 2, (p[1] + o[1]) / 2); } ctx.quadraticCurveTo(...p, ...m); });
  ctx.closePath();
}
// What the knife shows of each kind of loose piece, `rx` by `ry` pixels: how much of the face they
// cover, how one is drawn, how far inside the filling's edge its middle stays (`inset`, in half
// widths) and how close two may lie (`apart`, 1 where they just touch).
const SLICES = {
  pearl: { cover: 0.5, inset: 0.6, apart: 0.92, draw(ctx, x, y, rx, ry, rnd) {
    const r = rx * (0.72 + 0.28 * rnd());
    ctx.fillStyle = wash(ctx, x, y, r, '#5a3018', '#150904'); ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(255,226,190,0.4)'; ctx.lineWidth = r * 0.1; ctx.beginPath(); ctx.arc(x, y, r * 0.74, 3.7, 4.9); ctx.stroke();
  } },
  shard: { cover: 0.3, draw(ctx, x, y, rx, ry, rnd) {
    const k = 0.6 + 0.6 * rnd();
    blob(ctx, x, y, rx * k, ry * k * 0.75, rnd() * 3.14, 7, 0.4, rnd, false);
    ctx.fillStyle = 'rgba(20,14,12,0.35)'; ctx.fill(); ctx.strokeStyle = 'rgba(90,76,68,0.35)'; ctx.lineWidth = PX * 0.7; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.fillStyle = '#130c0a'; ctx.fill();
    for (let i = 0; i < 5; i++) { ctx.fillStyle = 'rgba(120,92,76,0.5)'; ctx.fillRect(x + (rnd() - 0.5) * rx * k, y + (rnd() - 0.5) * ry * k * 0.6, 1.5, 1.5); }
  } },
  crumb: { cover: 0.1, draw(ctx, x, y, rx, ry, rnd) { blob(ctx, x, y, rx, ry, rnd() * 3.14, 5, 0.5, rnd, false); ctx.fillStyle = '#1c1310'; ctx.fill(); } },
  meat: { cover: 0.42, draw(ctx, x, y, rx, ry, rnd) {
    const rot = (rnd() - 0.5) * 1.6, k = 0.75 + 0.4 * rnd();
    ctx.save();
    blob(ctx, x, y, rx * k, ry * k, rot, 9, 0.28, rnd, true);
    ctx.fillStyle = '#fff6ee'; ctx.fill(); ctx.clip();
    // Fibres across the meat, and the red the shell has left along one side.
    ctx.translate(x, y); ctx.rotate(rot); ctx.lineCap = 'round';
    for (let i = -4; i <= 4; i++) { ctx.strokeStyle = 'rgba(236,160,130,0.45)'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(i * rx * 0.24, -ry * 1.2); ctx.quadraticCurveTo(i * rx * 0.24 + rx * 0.14, 0, i * rx * 0.24, ry * 1.2); ctx.stroke(); }
    for (const [w, c] of [[0.95, 'rgba(240,120,80,0.35)'], [0.6, 'rgba(232,72,28,0.75)'], [0.32, '#d8380f']]) { ctx.strokeStyle = c; ctx.lineWidth = ry * w; ctx.beginPath(); ctx.moveTo(-rx * 1.2, -ry * 0.55); ctx.quadraticCurveTo(0, -ry * 1.15, rx * 1.2, -ry * 0.45); ctx.stroke(); }
    ctx.restore();
    ctx.strokeStyle = 'rgba(150,60,30,0.25)'; ctx.lineWidth = 1.2; blob(ctx, x, y, rx * k, ry * k, rot, 9, 0, rnd, true); ctx.stroke();
  } },
  cheese: { cover: 0.3, draw(ctx, x, y, rx, ry, rnd) {
    const tilt = (rnd() - 0.5) * 0.9, w = rx * (0.45 + 0.5 * rnd()), h = (1.3 + rnd() * 1.4) * PX;
    blob(ctx, x, y, w, h, tilt, 9, 0.3, rnd, true); ctx.fillStyle = wash(ctx, x, y, w, '#ffb23a', '#ee8b0c'); ctx.fill();
  } },
  herb: { cover: 0.02, draw(ctx, x, y, rx, ry, rnd) { ctx.fillStyle = rnd() < 0.5 ? '#3f7d24' : '#6da53a'; ctx.beginPath(); ctx.ellipse(x, y, rx, Math.max(ry, 2.5), rnd() * 3.14, 0, 7); ctx.fill(); } },
};
function* paintFilling(ctx, loops, flavors, mix, rnd) {
  const mm = PX, list = Object.keys(flavors).map((id) => FLAVORS.findIndex((f) => f.id === id)), solo = list.length === 1;
  const pts = loops.flat(), us = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const u0 = Math.min(...us), u1 = Math.max(...us), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const tone = FLAVORS.map((f) => { const c = new THREE.Color(f.color); c.multiplyScalar(1 + 0.6 * (1 - Math.max(c.r, c.g, c.b))); return { c, dark: c.clone().multiplyScalar(0.55), light: c.clone().lerp(new THREE.Color(1, 1, 1), 0.35) }; });
  const clip = () => { ctx.beginPath(); for (const l of loops) { l.forEach((p, i) => (i ? ctx.lineTo(X(p[0]), Y(p[1])) : ctx.moveTo(X(p[0]), Y(p[1])))); ctx.closePath(); } };

  // Shares on a millimetre grid, then drawn finer with noise breaking up the borders.
  const G = 0.00125, gw = Math.ceil((u1 - u0) / G) + 2, gh = Math.ceil((y1 - y0) / G) + 2, share = new Float32Array(gw * gh * NF), out = new Float32Array(NF);
  if (!solo) for (let j = 0; j < gh; j++) {
    for (let i = 0; i < gw; i++) { mix(u0 + i * G, y0 + j * G, out); share.set(out, (j * gw + i) * NF); }
    if (j % 8 === 7) yield;
  }
  const main = (u, y) => {
    if (solo) return list[0];
    const o = (Math.min(gh - 1, Math.max(0, Math.round((y - y0) / G))) * gw + Math.min(gw - 1, Math.max(0, Math.round((u - u0) / G)))) * NF;
    let b = list[0]; for (const f of list) if (share[o + f] > share[o + b]) b = f;
    return b;
  };
  const layer = document.createElement('canvas'), Q = 3;       // pixels per mm
  layer.width = Math.max(1, Math.ceil((u1 - u0) * MM * Q)); layer.height = Math.max(1, Math.ceil((y1 - y0) * MM * Q));
  const lc = layer.getContext('2d');
  if (solo) { lc.fillStyle = css(tone[list[0]].c); lc.fillRect(0, 0, layer.width, layer.height); } else {
    const img = lc.createImageData(layer.width, layer.height), k = 1 / (Q * MM), srgb = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055) * 255;
    const lut = Uint8Array.from({ length: 1025 }, (_, i) => srgb(i / 1024));
    for (let j = 0; j < layer.height; j++) {
      const y = y1 - (j + 0.5) * k, fy = Math.min(gh - 1.001, Math.max(0, (y - y0) / G)), gj = Math.floor(fy), ty = fy - gj;
      for (let i = 0; i < layer.width; i++) {
        const u = u0 + (i + 0.5) * k, fx = Math.min(gw - 1.001, Math.max(0, (u - u0) / G)), gi = Math.floor(fx), tx = fx - gi, o = (gj * gw + gi) * NF, s = o + gw * NF;
        let r = 0, g = 0, b = 0, sum = 1e-6;
        for (const f of list) {
          let w = (share[o + f] * (1 - tx) + share[o + NF + f] * tx) * (1 - ty) + (share[s + f] * (1 - tx) + share[s + NF + f] * tx) * ty;
          if (w <= 0.004) continue;
          w *= Math.exp(7 * (swirl(u * 24 + f * 0.37 + 9, y * 24 + f * 0.61 + 9) - 0.5)); w = w * w * w;
          const c = tone[f].c; r += c.r * w; g += c.g * w; b += c.b * w; sum += w;
        }
        const q = (j * layer.width + i) * 4;
        img.data[q] = lut[r / sum * 1024 | 0]; img.data[q + 1] = lut[g / sum * 1024 | 0]; img.data[q + 2] = lut[b / sum * 1024 | 0]; img.data[q + 3] = 255;
      }
      if (j % 32 === 31) yield;
    }
    lc.putImageData(img, 0, 0);
  }

  // Moisture the filling has lent to the crumb around it.
  const all = list.reduce((a, f) => a.add(tone[f].c.clone().multiplyScalar(flavors[FLAVORS[f].id])), new THREE.Color(0, 0, 0)).multiplyScalar(1 / Object.values(flavors).reduce((a, b) => a + b, 0));
  clip(); ctx.lineJoin = 'round'; ctx.strokeStyle = css(all, 0.22); ctx.lineWidth = 1.6 * mm; ctx.stroke();
  ctx.save();
  clip(); ctx.clip();
  ctx.drawImage(layer, X(u0), Y(y1), layer.width * PX / Q, layer.height * PX / Q);
  const g = ctx.createLinearGradient(0, Y(y1), 0, Y(y0));
  g.addColorStop(0, 'rgba(255,255,255,0.07)'); g.addColorStop(1, 'rgba(0,0,0,0.12)');
  ctx.fillStyle = g; ctx.fillRect(X(u0), Y(y1), (u1 - u0) * MM * PX, (y1 - y0) * MM * PX);
  yield;
  const area = (u1 - u0) * (y1 - y0) * 1e6, slices = [], strings = [], outline = new Path2D();
  for (const l of loops) { l.forEach((p, i) => (i ? outline.lineTo(X(p[0]), Y(p[1])) : outline.moveTo(X(p[0]), Y(p[1])))); outline.closePath(); }
  const metres = ([x, y]) => ({ u: (x / PX - FACE.w * MM / 2) / MM, y: (FACE.h * MM - y / PX) / MM });
  for (const f of list) {
    const flavor = FLAVORS[f], { c, dark, light } = tone[f];
    // Only where this flavour is what the knife went through.
    const spot = () => { const u = u0 + rnd() * (u1 - u0), y = y0 + rnd() * (y1 - y0); return main(u, y) === f ? [X(u), Y(y)] : null; };
    if (flavor.bump === 'chunky') {
      const bean = flavor.id === 'redbean';
      for (let k = 0; k < area * 0.16 * flavor.chunk; k++) {
        const at = spot(), r = (bean ? 0.9 + rnd() * 0.8 : 0.35 + rnd() * 0.7) * mm, rot = rnd() * 3.14;
        if (!at) continue;
        const [x, y] = at, tint = rnd() < 0.5 ? dark : c.clone().lerp(light, rnd() * 0.6);
        ctx.fillStyle = css(tint, 0.8);
        ctx.beginPath(); ctx.ellipse(x, y, r * (bean ? 1.45 : 1.1), r, rot, 0, 7); ctx.fill();
        ctx.strokeStyle = css(light, 0.35); ctx.lineWidth = Math.max(1, 0.12 * mm);
        ctx.beginPath(); ctx.ellipse(x, y, r * (bean ? 1.2 : 0.9), r * 0.75, rot, 3.6, 5.4); ctx.stroke();
      }
    } else if (flavor.bump === 'fine') {
      for (let k = 0; k < area * 0.5; k++) {
        const at = spot(), r = (0.3 + rnd() * 0.9) * mm;
        if (!at) continue;
        ctx.fillStyle = css(rnd() < 0.5 ? dark : light, 0.16);
        ctx.beginPath(); ctx.ellipse(at[0], at[1], r * 1.4, r, rnd() * 3.14, 0, 7); ctx.fill();
      }
    } else {
      // A smooth cream: soft folds where the spoon turned it over.
      ctx.lineCap = 'round';
      for (let k = 0; k < 7 * Math.max(1, area / 700); k++) {
        const at = spot(), len = (4 + rnd() * 9) * mm * (solo ? 1 : 0.4);
        if (!at) continue;
        const [x, y] = at;
        ctx.strokeStyle = css(rnd() < 0.5 ? light : dark, 0.1); ctx.lineWidth = (0.5 + rnd() * 1.2) * mm;
        ctx.beginPath(); ctx.moveTo(x - len / 2, y); ctx.quadraticCurveTo(x, y + (rnd() - 0.5) * 3 * mm, x + len / 2, y + (rnd() - 0.5) * mm); ctx.stroke();
      }
    }
    if (flavor.vein) {
      const { width, color } = flavor.vein, streak = new THREE.Color(color);
      ctx.lineCap = 'round';
      for (let k = 0; k < area * width * 0.6; k++) {
        const at = spot(), len = (3 + rnd() * 10) * mm * (solo ? 1 : 0.5), w = (0.4 + rnd() * 1.5) * mm, bend = (rnd() - 0.5) * 5 * mm, tilt = (rnd() - 0.5) * 3 * mm;
        if (!at) continue;
        for (const [fat, a] of [[1.7, 0.22], [1, 0.5], [0.45, 0.6]]) {
          ctx.strokeStyle = css(streak, a); ctx.lineWidth = w * fat;
          ctx.beginPath(); ctx.moveTo(at[0] - len / 2, at[1] - tilt); ctx.quadraticCurveTo(at[0], at[1] + bend, at[0] + len / 2, at[1] + tilt); ctx.stroke();
        }
      }
    }
    yield;
    for (const [kind, { slice, size, vary }] of (PIECES[flavor.id] ?? []).entries()) {
      if (!slice) continue;
      const { cover, draw, inset = 0, apart = 0.8 } = SLICES[slice], own = size[0] * size[2] * Math.PI * 1e6, there = [];
      for (let k = 0; k < area / own * cover * 8 && there.length < area / own * cover; k++) {
        const at = spot(), grow = 1 + (rnd() - 0.5) * vary, rx = size[0] * grow * MM * mm, ry = Math.max(size[1], size[2] * 0.8) * grow * MM * mm;
        if (!at || ![[0, 0], [inset, 0], [-inset, 0], [0, inset], [0, -inset]].every(([a, b]) => ctx.isPointInPath(outline, at[0] + a * rx, at[1] + b * ry)) || there.some((o) => Math.hypot(o[0] - at[0], o[1] - at[1]) < (o[2] + rx) * apart)) continue;
        there.push([...at, rx]); draw(ctx, ...at, rx, ry, rnd);
        slices.push({ f, kind, grow, ...metres(at) });
      }
      yield;
    }
    if (BODY[flavor.id].stretch) for (let k = 0; k < Math.min(10, area / 70); k++) { const at = spot(); if (at && ctx.isPointInPath(outline, ...at)) strings.push({ f, ...metres(at) }); }
  }
  ctx.restore();
  clip(); ctx.strokeStyle = 'rgba(30,14,6,0.3)'; ctx.lineWidth = 0.22 * mm; ctx.stroke();
  return { slices, strings };
}

// Emitter / wetness map at the film resolution: r = filling, g = raw batter of the
// first shell, b = raw batter of the second. Also returns the area of each (m²).
function* buildMask(sections, loops) {
  const w = FACE.nx, h = FACE.ny, s = w / (FACE.w * MM);
  const sx = (u) => (u * MM + FACE.w * MM / 2) * s, sy = (y) => (FACE.h * MM - y * MM) * s;
  const chan = (draw) => {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const c = cv.getContext('2d', { willReadFrequently: true });
    c.fillStyle = '#000'; c.fillRect(0, 0, w, h);
    draw(c);
    return c.getImageData(0, 0, w, h).data;
  };
  const pts = loops.flat(), us = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), any = pts.length > 0;
  const pocket = (c) => { c.beginPath(); for (const l of loops) { l.forEach((p, i) => (i ? c.lineTo(sx(p[0]), sy(p[1])) : c.moveTo(sx(p[0]), sy(p[1])))); c.closePath(); } };
  // Filling is pushed out hardest through the middle of the pocket and not at all along its rim.
  const fill = chan((c) => {
    if (!any) return;
    const cx = sx((Math.min(...us) + Math.max(...us)) / 2), cy = sy((Math.min(...ys) + Math.max(...ys)) / 2);
    const rx = (Math.max(...us) - Math.min(...us)) / 2 * MM * s, ry = (Math.max(...ys) - Math.min(...ys)) / 2 * MM * s;
    c.save();
    pocket(c); c.clip();
    c.translate(cx, cy); c.scale(1, ry / rx);
    const g = c.createRadialGradient(0, 0, 0, 0, 0, rx);
    for (let k = 0; k <= 8; k++) { const v = Math.round(255 * (1 - (k / 8) ** 2)); g.addColorStop(k / 8, `rgb(${v},${v},${v})`); }
    c.fillStyle = g; c.fillRect(-rx * 2, -rx * 2, rx * 4, rx * 4);
    c.restore();
  });
  const body = chan((c) => {
    c.fillStyle = '#fff';
    for (const sec of sections) { trace(c, sec.path, true, sx, sy); c.fill(); }
    if (any) { pocket(c); c.fill(); }
  });
  yield;
  const inLoop = chan((c) => { if (any) { pocket(c); c.fillStyle = '#fff'; c.fill(); } });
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
  yield;
  if (any) {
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
  const m = new THREE.MeshStandardMaterial({ map, alphaTest: 0.5, roughness: 0.88, metalness: 0, normalMap: detail, normalScale: new THREE.Vector2(0.9, 0.9) });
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
// Where everything stands is taken down now; the work itself is a generator, several frames
// long, that ends with the two half groups and what the fluid release needs to know.
export function cutCake(cake, rootInverse, tangent, detail) {
  const at = new Map();
  cake.group.updateMatrixWorld(true);
  cake.group.traverse((o) => at.set(o, new THREE.Matrix4().multiplyMatrices(rootInverse, o.matrixWorld)));
  return cutWork(cake, (o) => at.get(o), tangent, detail);
}
function* cutWork(cake, rel, tangent, detail) {
  const n = new THREE.Vector3().crossVectors(UP, tangent).normalize();
  const shells = [cake.base, cake.lid].filter((s) => s?.isShell);
  const sections = shells.map((s) => shellSection(s, rel(s.group), tangent));
  const sources = [];
  for (const s of shells) {
    sources.push({ mesh: s.body, shadow: true }, { mesh: s.top, shadow: false });
    if (s.skirt) sources.push({ mesh: s.skirt, shadow: true });
  }
  const pile = cake.base.filling?.mesh ? cake.base.filling : null;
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
  const { grains } = cake.base;
  if (grains) grains.split(rel(grains.mesh), n).forEach((geo, side) => add(side, geo, grains.mesh.material, false));
  yield;
  let loops = [];
  if (pile) {
    const cut = clipMesh(pile.mesh, rel(pile.mesh), n);
    add(0, cut.geos[0], pile.mesh.material, true); add(1, cut.geos[1], pile.mesh.material, true);
    loops = cut.loops.map((l) => l.map((p) => [p[0] * tangent.x + p[2] * tangent.z, p[1]]));
    // All wound the same way, so overlapping outlines add up instead of cancelling.
    for (const l of loops) if (l.reduce((a, p, i) => { const q = l[(i + 1) % l.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) < 0) l.reverse();
  }
  yield;

  // The cut face: one drawing of the cross-section, shown on both halves.
  const cv = document.createElement('canvas'); cv.width = TW; cv.height = TH;
  const ctx = cv.getContext('2d');
  const rnd = mulberry32(Math.round((shells[0]?.crustMat.userData.uniforms.uSeed.value || 0.37) * 1e6));
  ctx.fillStyle = '#e9cf8f'; ctx.fillRect(0, 0, TW, TH);
  for (const sec of sections) { paintShell(ctx, sec, rnd); yield; }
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
  let inside = { slices: [], strings: [] };
  if (loops.length) {
    const bins = pile.bins(), back = rel(pile.mesh).clone().invert(), p = new THREE.Vector3();
    inside = yield* paintFilling(ctx, loops, pile.flavors, (u, y, out) => { p.copy(tangent).multiplyScalar(u).setY(y).applyMatrix4(back); bins.marbled(p.x, p.y, p.z, out); }, rnd);
  }
  // Everything outside the cake is cut away.
  ctx.globalCompositeOperation = 'destination-in';
  ctx.beginPath();
  for (const l of [...sections.map((sec) => sec.path.map((p) => [p.u, p.y])), ...loops]) {
    const turn = l.reduce((a, p, i) => { const q = l[(i + 1) % l.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) < 0 ? [...l].reverse() : l;
    turn.forEach((p, i) => (i ? ctx.lineTo(X(p[0]), Y(p[1])) : ctx.moveTo(X(p[0]), Y(p[1])))); ctx.closePath();
  }
  ctx.fill();
  yield;
  const map = new THREE.CanvasTexture(cv);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const mask = yield* buildMask(sections, loops);
  const nmap = detail.clone(); nmap.repeat.set(FACE.w / 0.022, FACE.h / 0.022); nmap.needsUpdate = true;

  // The face is one flat card cut out along the outlines, however tangled they are.
  const outer = [...sections.map((sec) => sec.path.map((p) => [p.u, p.y])), ...loops].flat(), us = outer.map((p) => p[0]), vs = outer.map((p) => p[1]);
  const u0 = Math.min(...us) - 5e-4, u1 = Math.max(...us) + 5e-4, y0 = Math.max(0, Math.min(...vs) - 5e-4), y1 = Math.max(...vs) + 5e-4;
  const caps = halves.map((half, side) => {
    const out = side === 0 ? n.clone().negate() : n.clone();     // outward normal of this half's cut face
    const P = [], N = [], U = [], corners = [[u0, y0], [u1, y0], [u1, y1], [u0, y1]];
    for (const [u, y] of corners) { P.push(tangent.x * u, y, tangent.z * u); N.push(out.x, out.y, out.z); U.push(u / FACE.w + 0.5, y / FACE.h); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    // Counter-clockwise seen from outside: UP × tangent is this half's normal or its opposite.
    geo.setIndex(side === 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]);
    const mat = capMaterial(map, mask.tex, nmap);
    const cap = new THREE.Mesh(geo, mat);
    cap.receiveShadow = true; cap.castShadow = true;
    half.add(cap);
    disposables.push(geo, mat);
    return cap;
  });
  disposables.push(map, mask.tex, mask.emit, nmap);

  const ys = loops.length ? loops.flat().map((p) => p[1]) : [0, 0];
  return {
    halves, caps, normal: n, sections, ...inside, loops, map, mask: mask.tex, emit: mask.emit, areas: mask.areas,
    cavity: { y0: Math.min(...ys), y1: Math.max(...ys) },
    dispose() { for (const d of disposables) d.dispose(); },
  };
}
