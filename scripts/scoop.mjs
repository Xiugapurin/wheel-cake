// Drives the filling spoon with real mouse input and checks it against the stall: strokes in
// several directions, the pan corners, several camera angles, and the carry back to the grill.
// All ten tubs are out; ROWS=6 leaves the ones that have to be bought away.
// Every pose is ray-tested against the actual scene meshes for interpenetration. The `enter` part
// follows, frame by frame, how filling gets onto the spoon.
import { chromium } from 'playwright';
import { installEnter, withTubs } from './measure.mjs';
import { SPOON } from '../src/tools.js';

const prefix = process.argv[2] ?? 'shots/scoop';
const url = process.env.URL ?? 'http://127.0.0.1:5183/?shot=1';
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 500)); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
// Other people's saves must not reload the page half way through a run.
await page.route('**/@vite/client', (r) => r.fulfill({ contentType: 'application/javascript', body: 'export const createHotContext = () => ({ accept() {}, dispose() {}, prune() {}, on() {}, off() {}, invalidate() {}, send() {} }); export const updateStyle = () => {}; export const removeStyle = () => {}; export const injectQuery = (u) => u;' }));
if (process.env.ROWS !== '6') await withTubs(page);
await page.goto(url);
await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
await page.waitForTimeout(2000);

// Edges of the spoon's own meshes are cast against the triangles of everything else. A hit
// inside an edge means that part of the spoon is inside something.
await page.evaluate(() => {
  const T = window.__dbg.THREE, g = window.__game, S = g.tools.fill;
  const own = new Set(); S.holder.traverse((o) => own.add(o));
  const moving = new Set(); for (const o of [g.dyn, g.stream, ...g.drops.meshes]) o.traverse((c) => moving.add(c));
  for (const t of Object.values(g.tools)) t.holder.traverse((o) => moving.add(o));
  const soft = new Set(); for (const p of g.pans) { soft.add(p.userData.scoop.fill); for (const c of p.userData.scoop.chunks) soft.add(c); }
  // Static triangles near the worktop, bucketed on a 6 cm grid so each ray only meets a few.
  const box = new T.Box3(new T.Vector3(-1.3, 0.74, -0.9), new T.Vector3(1.3, 1.5, 1.0)), CELL = 0.06;
  const buckets = new Map(), names = [];
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3(), tb = new T.Box3(), m4 = new T.Matrix4();
  window.__dbg.scene.updateMatrixWorld(true);
  window.__dbg.scene.traverseVisible((o) => {
    if (!o.isMesh || own.has(o) || moving.has(o) || soft.has(o) || o.material.visible === false) return;
    const pos = o.geometry.attributes.position, idx = o.geometry.index;
    if (!pos) return;
    let n = o; while (n && !n.name) n = n.parent;
    const tag = names.push(n?.name || o.material.name || 'mesh') - 1;
    const count = idx ? idx.count : pos.count, inst = o.isInstancedMesh ? o.count : 1;
    for (let k = 0; k < inst; k++) {
      if (o.isInstancedMesh) { o.getMatrixAt(k, m4); m4.premultiply(o.matrixWorld); } else m4.copy(o.matrixWorld);
      for (let i = 0; i + 2 < count; i += 3) {
        a.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(m4);
        b.fromBufferAttribute(pos, idx ? idx.getX(i + 1) : i + 1).applyMatrix4(m4);
        c.fromBufferAttribute(pos, idx ? idx.getX(i + 2) : i + 2).applyMatrix4(m4);
        tb.setFromPoints([a, b, c]);
        if (!tb.intersectsBox(box)) continue;
        const key = Math.floor((a.x + b.x + c.x) / 3 / CELL) + ',' + Math.floor((a.z + b.z + c.z) / 3 / CELL);
        let bk = buckets.get(key); if (!bk) buckets.set(key, bk = { v: [], tag: [] });
        bk.v.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z); bk.tag.push(tag);
      }
    }
  });
  const mat = new T.MeshBasicMaterial({ side: T.DoubleSide });
  const solid = [];
  for (const bk of buckets.values()) {
    const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(bk.v, 3)); geo.computeBoundingSphere(); geo.computeBoundingBox();
    const m = new T.Mesh(geo, mat); m.userData.tag = bk.tag; m.updateMatrixWorld(); solid.push(m);
  }
  window.__solidTris = solid.reduce((n, m) => n + m.userData.tag.length, 0);
  const rc = new T.Raycaster();
  const edges = (mesh, max) => {
    const pos = mesh.geometry.attributes.position, idx = mesh.geometry.index, count = idx ? idx.count : pos.count, out = [];
    const step = Math.max(1, Math.floor(count / 3 / max)) * 3;
    for (let i = 0; i + 2 < count; i += step) {
      const p = [0, 1, 2].map((k) => new T.Vector3().fromBufferAttribute(pos, idx ? idx.getX(i + k) : i + k).applyMatrix4(mesh.matrixWorld));
      out.push([p[0], p[1]], [p[1], p[2]]);
    }
    return out;
  };
  window.__clip = () => {
    S.holder.updateMatrixWorld(true);
    // Only what the spoon's own box touches can be inside it.
    const own = new T.Box3().setFromObject(S.holder).expandByScalar(0.002), near = solid.filter((m) => m.geometry.boundingBox.intersectsBox(own));
    const dynamic = []; g.dyn.traverse((o) => { if (o.isMesh) dynamic.push(o); });
    const fills = g.pans.map((p) => p.userData.scoop.fill);
    const hits = [];
    S.holder.traverse((o) => {
      if (!o.isMesh) return;
      const part = o.parent === g.spoon.group ? 'heap' : o.material.color.r > o.material.color.b * 1.2 && o.material.metalness < 0.5 ? 'handle' : (o.geometry.type === 'LatheGeometry' ? 'bowl' : 'neck');
      for (const [p, q] of edges(o, part === 'bowl' ? 160 : 90)) {
        const d = q.clone().sub(p), len = d.length(); if (len < 1e-6) continue;
        rc.set(p, d.normalize()); rc.far = len; rc.near = 0;
        const h = rc.intersectObjects(near, false)[0] ?? rc.intersectObjects(dynamic, false)[0];
        if (h) { hits.push(`${part}>${h.object.userData.tag ? names[h.object.userData.tag[h.faceIndex]] : 'cake'}@${h.point.toArray().map((v) => v.toFixed(3)).join(',')}`); continue; }
        // Only the wooden handle is required to stay out of the filling.
        if (part === 'handle') { const f = rc.intersectObjects(fills, false)[0]; if (f) hits.push(`handle>filling@${f.point.toArray().map((v) => v.toFixed(3)).join(',')}`); }
      }
    });
    return [...new Set(hits.map((h) => h.split('@')[0]))].map((k) => hits.find((h) => h.startsWith(k + '@')));
  };
  // Runs every frame so a pose that is only wrong mid-motion is still caught.
  window.__clipLog = []; window.__clipOn = false; window.__frames = 0;
  const tick = () => { if (window.__clipOn) { window.__frames++; const h = window.__clip(); if (h.length) window.__clipLog.push(h.slice(0, 3).join(' | ')); } requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
});
console.log('static triangles indexed:', await page.evaluate(() => window.__solidTris));

const G = (fn, arg) => page.evaluate(fn, arg);
// Waits in game time, which runs slow while every frame is being ray-tested.
const wait = async (ms) => { const t0 = await G(() => window.__game.time); await page.waitForFunction(([t0, s]) => window.__game.time - t0 >= s, [t0, ms / 1000], { timeout: 120000 }); };
const panPt = (pan, x, z, y = -0.02) => G(([pan, x, z, y]) => { const v = new window.__dbg.THREE.Vector3(); window.__game.pans[pan].getWorldPosition(v); return window.__game.worldScreen(v.x + x, v.y + y, v.z + z); }, [pan, x, z, y]);
const pose = () => G(() => { const g = window.__game, h = g.tools.fill.holder, e = new window.__dbg.THREE.Euler().setFromQuaternion(h.quaternion, 'YZX'); const o = g.pan >= 0 ? g.pans[g.pan].getWorldPosition(new window.__dbg.THREE.Vector3()) : { x: 0, y: 0, z: 0 }; const d = (r) => +(r * 180 / Math.PI).toFixed(1); return { x: +(h.position.x - o.x).toFixed(4), y: +(h.position.y - o.y).toFixed(4), z: +(h.position.z - o.z).toFixed(4), yaw: d(e.y), pitch: d(e.z), roll: d(e.x), ml: +g.spoon.ml.toFixed(1) }; });
const view = (az, elDeg, dist) => G(([az, el, dist]) => { const r = window.__dbg.rig; r.goal = { az, el: el * Math.PI / 180, dist }; }, [az, elDeg, dist]);
let n = 0;
const shot = async (label) => { const f = `${prefix}-${String(n++).padStart(2, '0')}-${label}.png`; await page.screenshot({ path: f }); return f; };
const clips = async (label) => { const log = await G(() => { const l = [...new Set(window.__clipLog)]; window.__clipLog = []; return l; }); const now = await G(() => window.__clip()); const all = [...new Set([...log, ...now])]; console.log(`clip[${label}]:`, all.length ? all.slice(0, 6).join('\n   ') : 'none'); return all.length; };
const enter = async (pan) => { const c = await panPt(pan, 0, 0); await page.mouse.move(c.x, c.y, { steps: 5 }); await wait(150); await page.mouse.down(); await wait(60); await page.mouse.up(); await wait(1300); };
const leave = async () => { await page.keyboard.press('Escape'); await wait(1200); };
let bad = 0;
await G(() => { window.__clipOn = true; });

const only = process.env.ONLY?.split(',');
// CAMS=front,left takes only some of the directions `grid` looks from, so that it can run in halves.
const seen = (cams) => cams.filter(([name]) => !process.env.CAMS || process.env.CAMS.split(',').includes(name));
const run = async (name, fn) => { if (!only || only.includes(name)) { console.log('==', name); await fn(); } };

// One stroke, frame by frame.
await run('stroke', async () => {
  await enter(0);
  let a = await panPt(0, -0.035, 0.02); await page.mouse.move(a.x, a.y, { steps: 6 }); await wait(500);
  console.log('hover', JSON.stringify(await pose())); await shot('stroke-hover');
  await page.mouse.down(); await wait(300);
  console.log('pressed', JSON.stringify(await pose())); await shot('stroke-pressed');
  for (let i = 1; i <= 3; i++) { const b = await panPt(0, -0.035 + 0.07 * i / 3, 0.02 - 0.03 * i / 3); await page.mouse.move(b.x, b.y, { steps: 10 }); await wait(60); console.log('drag', i, JSON.stringify(await pose())); await shot(`stroke-drag${i}`); }
  await page.mouse.up(); await wait(250);
  console.log('lifted', JSON.stringify(await pose())); await shot('stroke-lifted');
  await wait(1200);
  bad += await clips('stroke'); await leave();
});

// Strokes in eight directions from the middle of a fresh pan.
await run('directions', async () => {
  const dirs = [['right', 1, 0], ['left', -1, 0], ['away', 0, -1], ['toward', 0, 1], ['away-right', 0.7, -0.7], ['toward-left', -0.7, 0.7], ['away-left', -0.7, -0.7], ['toward-right', 0.7, 0.7]];
  for (let i = 0; i < dirs.length; i++) {
    const [label, dx, dz] = dirs[i], pan = [1, 2, 3, 4][i % 4];
    await enter(pan);
    const a = await panPt(pan, -dx * 0.03, -dz * 0.03), b = await panPt(pan, dx * 0.012, dz * 0.012), c = await panPt(pan, dx * 0.03, dz * 0.03);
    await page.mouse.move(a.x, a.y, { steps: 5 }); await wait(350);
    await page.mouse.down(); await wait(120);
    await page.mouse.move(b.x, b.y, { steps: 14 }); await wait(50);
    console.log(label, JSON.stringify(await pose())); await shot(`dir-${label}`);
    await page.mouse.move(c.x, c.y, { steps: 8 });
    await G(() => { window.__game.spoon.empty(); });
    await page.mouse.up(); await wait(300);
    bad += await clips(label); await leave();
  }
});

// Centre and the four corners, hovering and digging.
await run('corners', async () => {
  const spots = [['centre', 0, 0], ['far-left', -1, -1], ['far-right', 1, -1], ['near-left', -1, 1], ['near-right', 1, 1]];
  for (const [label, sx, sz] of spots) {
    await enter(5);
    const a = await panPt(5, sx * 0.075, sz * 0.082), b = await panPt(5, sx * 0.075 - sx * 0.012, sz * 0.082 - sz * 0.004);
    await page.mouse.move(a.x, a.y, { steps: 8 }); await wait(500);
    console.log(label, 'hover', JSON.stringify(await pose())); await shot(`corner-${label}-hover`);
    await page.mouse.down(); await wait(200);
    await page.mouse.move(b.x, b.y, { steps: 8 }); await page.mouse.move(a.x, a.y, { steps: 8 }); await wait(250);
    console.log(label, 'dig', JSON.stringify(await pose())); await shot(`corner-${label}-dig`);
    await G(() => { window.__game.spoon.empty(); });
    await page.mouse.up(); await wait(300);
    bad += await clips(label); await leave();
  }
});

// The same stroke seen from round the pan and from low and high.
await run('angles', async () => {
  const cams = [['front-60', 0, 60, 0.4], ['left-35', -1.4, 35, 0.42], ['right-35', 1.4, 35, 0.42], ['back-45', 3.0, 45, 0.45], ['top-88', 0.5, 88, 0.42], ['low-14', -0.6, 14, 0.45], ['low-right-10', 0.9, 10, 0.5], ['quarter-25', 2.2, 25, 0.45]];
  for (const [label, az, el, dist] of cams) {
    await enter(2);
    await view(az, el, dist); await wait(1100);
    const a = await panPt(2, -0.03, 0.025), b = await panPt(2, 0.01, -0.01), c = await panPt(2, 0.035, -0.03);
    await page.mouse.move(a.x, a.y, { steps: 6 }); await wait(350);
    await page.mouse.down(); await wait(150);
    await page.mouse.move(b.x, b.y, { steps: 12 }); await wait(60);
    console.log(label, JSON.stringify(await pose())); await shot(`cam-${label}`);
    await page.mouse.move(c.x, c.y, { steps: 8 });
    // Sweep right round every wall from this angle as well.
    for (const [x, z] of [[0.08, -0.09], [0.08, 0.09], [-0.08, 0.09], [-0.08, -0.09], [0, 0]]) { const p = await panPt(2, x, z); await page.mouse.move(p.x, p.y, { steps: 14 }); await wait(80); }
    await page.mouse.up(); await wait(250);
    await shot(`cam-${label}-loaded`);
    bad += await clips(label); await leave();
  }
});

// The column beside the grill, with the gas hose and the grill's handle close by: hovering, digging
// and along the walls of every tub; neighbours take turns with the six directions it is seen from.
await run('column', async () => {
  const cams = [['front', 0, 60, 0.4], ['left', -1.4, 35, 0.42], ['right', 1.4, 40, 0.42], ['back', 3.0, 45, 0.45], ['top', 0.5, 88, 0.42], ['low', -0.6, 14, 0.45]];
  for (const pan of [6, 7, 8, 9]) for (const [cam, az, el, dist] of cams.filter((_, i) => i % 2 === pan % 2)) {
    const name = await G((i) => window.__game.pans[i].userData.scoop.flavor, pan);
    await enter(pan);
    await view(az, el, dist); await wait(900);
    for (const [label, sx, sz] of [['far-right', 1, -1], ['near-right', 1, 1], ['near-left', -1, 1], ['far-left', -1, -1]]) {
      const a = await panPt(pan, sx * 0.045, sz * 0.082), b = await panPt(pan, sx * 0.075, sz * 0.082);
      await page.mouse.move(a.x, a.y, { steps: 6 }); await wait(250);
      await page.mouse.down(); await wait(100); await page.mouse.move(b.x, b.y, { steps: 8 }); await wait(100);
      if (label === 'near-right') await shot(`column-${name}-${cam}`);
      await page.mouse.up(); await G(() => { window.__game.leave = 0; window.__game.spoon.empty(); }); await wait(200);
    }
    console.log(name, cam, JSON.stringify(await pose()));
    bad += await clips(`${name} ${cam}`); await leave();
  }
});

// Centre and the four corners, mid-stroke, each seen from four sides of the pan.
await run('grid', async () => {
  const cams = [['front', 0, 55, 0.42], ['left', -1.4, 35, 0.42], ['right', 1.3, 30, 0.45], ['low-back', 2.6, 18, 0.45]];
  const spots = [['centre', 0, 0], ['far-left', -1, -1], ['far-right', 1, -1], ['near-left', -1, 1], ['near-right', 1, 1]];
  for (const [cam, az, el, dist] of seen(cams)) {
    for (const [label, sx, sz] of spots) {
      await enter(4);
      await view(az, el, dist); await wait(900);
      const a = await panPt(4, sx * 0.075 - (sx || 1) * 0.03, sz * 0.082), b = await panPt(4, sx * 0.075, sz * 0.082);
      await page.mouse.move(a.x, a.y, { steps: 6 }); await wait(300);
      await page.mouse.down(); await wait(120);
      await page.mouse.move(b.x, b.y, { steps: 12 }); await wait(120);
      console.log(cam, label, JSON.stringify(await pose())); await shot(`grid-${cam}-${label}`);
      await G(() => { window.__game.spoon.empty(); });
      await page.mouse.up(); await wait(250);
      bad += await clips(`${cam} ${label}`); await leave();
    }
  }
});

// A full spoon carried back and dropped into a cup.
await run('carry', async () => {
  await view(0, 34, 1.6); await wait(800);
  // The spoon is at rest while the batter is poured; testing it then only slows the pour down.
  await G(() => { window.__clipOn = false; });
  await page.keyboard.press('2');
  const h = await G(() => window.__game.holeScreen(5));
  await page.mouse.move(h.x, h.y, { steps: 5 }); await page.mouse.down();
  await page.waitForFunction(() => window.__game.snapshot().holes[5].fill > 0.8, null, { timeout: 20000 }); await page.mouse.up();
  await page.keyboard.press('Escape'); await wait(600);
  await G(() => { window.__clipOn = true; });
  await enter(0);
  const a = await panPt(0, -0.04, -0.03); await page.mouse.move(a.x, a.y, { steps: 5 }); await page.mouse.down();
  for (let k = 0; k < 10; k++) { const p = await panPt(0, k % 2 ? -0.04 : 0.04, -0.03 + k * 0.007); await page.mouse.move(p.x, p.y, { steps: 12 }); }
  console.log('heaped', JSON.stringify(await pose())); await shot('carry-heaped-in-pan');
  await page.mouse.up(); await wait(350); await shot('carry-lifting');
  await wait(1300);
  const steps = [[1, 'over-grill-edge'], [5, 'over-cup']];
  for (const [i, label] of steps) { const p = await G((i) => window.__game.holeScreen(i), i); await page.mouse.move(p.x, p.y, { steps: 30 }); await wait(700); await shot(`carry-${label}`); }
  await view(0.9, 12, 0.6); await wait(1200);
  const p5 = await G(() => window.__game.holeScreen(5)); await page.mouse.move(p5.x, p5.y, { steps: 10 }); await wait(700);
  console.log('carry', JSON.stringify(await pose())); await shot('carry-side-view');
  bad += await clips('carry');
  await page.mouse.down(); await wait(60); await page.mouse.up(); await wait(1500);
  await shot('carry-dropped');
  console.log('filling in cup', (await G(() => window.__game.snapshot())).holes[5].fillingMl);
  bad += await clips('return to rest');
});

// A grill covered in heaps and spilled filling: the loaded spoon is swept across it, and put away
// from several places so that its way back leads over all of it. What lies there is at rest, so
// every vertex of the spoon is held against a height map of it, on every frame at full speed.
await run('over', async () => {
  await G(() => { window.__clipOn = false; });
  await view(0, 34, 1.6); await wait(800);
  const to = async (i, steps) => { const p = await G((i) => window.__game.holeScreen(i), i); await page.mouse.move(p.x, p.y, { steps }); };
  const stock = (ml) => G((ml) => { const g = window.__game, sp = g.spoon; if (g.tool !== 'fill') g.selectTool('fill'); sp.empty(); if (ml) sp.stock('chocolate', ml); }, ml);
  for (const i of [4, 5, 2]) { await to(i, 5); await stock(390); await wait(2200); await page.mouse.down(); await page.mouse.up(); await wait(1800); }
  await wait(1500);
  console.log('on the grill', await G(() => window.__game.holes.map((h) => `${h.i}: ${Math.round((h.filling?.top ?? 0) * 1000)}/${Math.round((h.spill?.top ?? 0) * 1000)}`).join('  ')), 'mm (heap/spill)');
  await G(() => {
    const g = window.__game, T = window.__dbg.THREE, C = 0.002, map = new Map(), v = new T.Vector3(), key = (x, z) => Math.floor(x / C) * 4096 + Math.floor(z / C);
    g.dyn.updateMatrixWorld(true);
    g.dyn.traverse((o) => { if (!o.isMesh) return; const p = o.geometry.attributes.position; for (let k = 0; k < p.count; k++) { v.fromBufferAttribute(p, k).applyMatrix4(o.matrixWorld); const q = key(v.x, v.z); if (v.y > (map.get(q) ?? -9)) map.set(q, v.y); } });
    window.__over = { frames: 0, deep: -9, at: null };
    const tick = () => {
      const S = g.tools.fill.holder, r = window.__over; r.frames++; S.updateMatrixWorld(true);
      S.traverse((o) => { if (!o.isMesh) return; const p = o.geometry.attributes.position; for (let k = 0; k < p.count; k++) { v.fromBufferAttribute(p, k).applyMatrix4(o.matrixWorld); const d = (map.get(key(v.x, v.z)) ?? -9) - v.y; if (d > r.deep) { r.deep = d; r.at = [o.parent === g.spoon.group ? 'load' : o.geometry.type, ...v.toArray().map((q) => +q.toFixed(3))]; } } });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const judge = async (what) => {
    const r = await G(() => { const r = window.__over; window.__over = { frames: 0, deep: -9, at: null }; return r; }), mm = +(r.deep * 1000).toFixed(1);
    console.log(`  ${what.padEnd(34)} ${String(r.frames).padStart(4)} frames, ${mm > 0 ? `${mm} mm into it at ${r.at}` : r.deep < -1 ? 'never above any' : `${-mm} mm clear`}`);
    if (mm > 0 || r.frames < 10) { bad++; console.log(`    FAIL ${what}: the spoon stays clear of what lies on the grill`); }
  };
  for (const [ml, label] of [[0, 'empty'], [110, 'loaded']]) {
    await to(7, 3); await stock(ml); await wait(900); await judge(`${label}, picked up`);
    for (const [i, steps] of [[4, 3], [7, 2], [0, 2], [11, 2], [4, 6], [3, 4]]) { await to(i, steps); await wait(350); await judge(`${label}, swept to cup ${i}`); }
    await shot(`over-${label}`);
  }
  for (const i of [3, 7, 11, 6, 1]) { await to(i, 4); await stock(0); await wait(900); await judge(`picked up to cup ${i}`); await page.keyboard.press('Escape'); await wait(1300); await judge(`put away from cup ${i}`); }
});

// How filling gets onto the spoon, looked at on every single frame of real strokes: it has to come
// in where it lay in the tub, never through the air, never upward by itself. Not ray-tested.
await run('enter', async () => {
  await G(() => { window.__clipOn = false; window.__clipLog = []; });
  await installEnter(page, SPOON);
  const FL = await G(() => window.__game.pans.map((p) => p.userData.scoop.flavor));
  // Waits for frames that were really drawn: how many fit into a given time varies a lot.
  const drawn = (n) => G((n) => new Promise((done) => { const f = () => (n-- > 0 ? requestAnimationFrame(f) : done()); f(); }), n);
  const go = async (pan, pts, steps, frames = 0) => { for (const [x, z] of pts) { const p = await panPt(pan, x, z); await page.mouse.move(p.x, p.y, { steps }); if (frames) await drawn(frames); } };
  const L = 0.036, circle = Array.from({ length: 14 }, (_, k) => [0.014 * Math.cos(k * 0.9), 0.014 * Math.sin(k * 0.9)]);
  const STROKES = {
    sideways: [[-L, 0], [[L, 0]], 26], forward: [[0, L], [[0, -L]], 26], backward: [[0, -L], [[0, L]], 26],
    reversal: [[-L, -0.01], [[L, -0.01], [-L, 0.01], [L, 0.01]], 14], circles: [[0.014, 0], circle, 3], dab: [[0, 0], [[0.008, 0]], 4],
    press: [[0, 0], [], 1, 12], fast: [[-L, 0.01], [[L, -0.01]], 3], 'very fast': [[-L, 0.01], [[L, -0.01], [-L, 0.02], [L, 0]], 1, 1],
    wall: [[-0.05, 0.055], [[0.05, 0.055]], 26], corner: [[0.02, -0.03], [[0.06, -0.066], [0.045, -0.066], [0.06, -0.05]], 14],
    'round the walls': [[-0.03, 0.025], [[0.08, -0.09], [0.08, 0.09], [-0.08, 0.09], [-0.08, -0.09], [0.08, -0.09]], 14],
  };
  // Which strokes each flavour gets; between them every flavour is dragged slowly at least once.
  const PLAN = [['redbean', 'sideways', 'reversal'], ['custard', 'sideways', 'circles', 'press', 'very fast'], ['taro', 'sideways', 'corner', 'round the walls'], ['peanut', 'sideways', 'dab', 'wall'], ['radish', 'sideways', 'forward', 'fast'], ['chocolate', 'sideways', 'backward'],
    ['bubbletea', 'sideways', 'circles', 'very fast'], ['oreo', 'sideways', 'corner', 'fast'], ['cheesepotato', 'sideways', 'forward', 'round the walls'], ['lobster', 'sideways', 'reversal', 'wall']].filter(([f]) => process.env.ROWS !== '6' || FL.indexOf(f) < 6);
  const judge = (what, r) => {
    console.log(`  ${what.padEnd(26)} ${String(r.frames).padStart(3)} frames  ${String(r.ml).padStart(6)} ml  peak ${r.top} mm at ${r.topMl} ml, ${r.over} over  up ${r.up} m/s  in the air ${r.air}  born ${r.born} mm above the tub  unaccounted ${r.extra} ml  into the walls ${r.into} mm  lead ${r.lead}`);
    const bad1 = [[r.frames > 5, 'enough frames'], [r.over <= 0, `the pile stands no higher than ${r.topMl} ml can (${r.over} mm over)`], [r.up < 0.25, `nothing climbs by itself (${r.up} m/s)`], [r.air === 0, `nothing hangs in the air (${r.air})`], [r.born < 2, `filling starts inside the tub (${r.born} mm above it)`], [r.extra < 0.5, `it comes out of the tub (${r.extra} ml more than was dug)`], [r.into < 0.05, `it stays inside the tub's walls (${r.into} mm into them)`]];
    for (const [ok, msg] of bad1) if (!ok) { bad++; console.log(`    FAIL ${what}: ${msg}`); }
  };
  const stroke = async (pan, name, keep = false) => {
    const [from, to, steps, frames] = STROKES[name];
    await G(([pan, keep]) => window.__enter.fresh(pan, keep), [pan, keep]);
    await go(pan, [from], 5); await page.waitForTimeout(350);
    await G(() => window.__enter.start());
    await page.mouse.down(); await page.waitForTimeout(120);
    if (to.length) await go(pan, to, steps, frames); else await drawn(frames);
    await page.waitForTimeout(120); await drawn(3);
    await page.mouse.up(); await page.waitForTimeout(180); await drawn(3);
    const r = await G(() => window.__enter.stop());
    // Straight back down, so the view stays in the tub for the next one.
    await G(() => { window.__game.leave = 0; });
    return r;
  };
  for (const [flavor, ...names] of PLAN) {
    if (process.env.FLAVORS && !process.env.FLAVORS.split(',').includes(flavor)) continue;
    const pan = FL.indexOf(flavor);
    await enter(pan);
    for (const name of names) {
      const r = await stroke(pan, name); judge(`${flavor}, ${name}`, r);
      if (name === 'sideways' && r.lead < 0.25) { bad++; console.log(`    FAIL ${flavor}: filling comes in over the leading edge (${r.lead})`); }
    }
    if (flavor === 'chocolate') {
      // Topped up over what is already there, then with frames as slow as they get.
      await G(() => { window.__game.spoon.empty(); window.__game.spoon.stock?.('custard', 60); });
      judge('chocolate onto custard', await stroke(pan, 'sideways', true));
      await G(() => { const busy = () => { if (!window.__slow) return; const t = performance.now(); while (performance.now() - t < 48); requestAnimationFrame(busy); }; window.__slow = true; requestAnimationFrame(busy); });
      judge('chocolate, slow frames', await stroke(pan, 'reversal'));
      await G(() => { window.__slow = false; });
    }
    await leave();
  }
});

// How much comes up, what an overloaded spoon does, and whether the pan recovers. Not ray-tested,
// so it runs at full speed.
await run('amount', async () => {
  await G(() => { window.__clipOn = false; window.__clipLog = []; });
  await page.keyboard.press('Escape'); await page.keyboard.press('r'); await wait(1200);
  const fail = (ok, msg) => { if (!ok) { bad++; console.log('  FAIL', msg); } };
  const level = (pan) => G((pan) => { const s = window.__game.pans[pan].userData.scoop, p = s.fill.geometry.attributes.position; let low = 0; for (let v = 0; v < p.count; v++) low = Math.max(low, s.level[v] - p.getY(v)); return +(low * 1000).toFixed(1); }, pan);
  const state = () => G(() => { const s = window.__game.snapshot(); return { ml: s.spoonMl, flavors: s.spoonFlavors, shed: s.shedMl, drops: s.drops }; });
  await enter(3);
  let a = await panPt(3, -0.04, 0.01); await page.mouse.move(a.x, a.y, { steps: 6 }); await wait(400); await page.mouse.down(); await wait(120);
  a = await panPt(3, 0.04, 0.01); await page.mouse.move(a.x, a.y, { steps: 24 }); await wait(200);
  const one = await state(); console.log('one 8 cm stroke', JSON.stringify(one)); await shot('amount-one-stroke');
  fail(one.ml > 55, `one stroke fills the bowl (${one.ml} ml)`);
  for (let k = 0; k < 7; k++) { a = await panPt(3, k % 2 ? 0.045 : -0.045, -0.045 + 0.018 * (k % 6)); await page.mouse.move(a.x, a.y, { steps: 12 }); }
  const over = await state(); console.log('overloaded', JSON.stringify(over)); await shot('amount-overloaded');
  fail(over.ml > 130 && over.shed > one.shed, `an overloaded spoon sheds (${over.ml} ml, ${over.shed} ml shed)`);
  await page.mouse.up(); await wait(2600);
  const rest = await state(); console.log('after a moment', JSON.stringify(rest));
  fail(rest.shed > over.shed && rest.ml < over.ml && rest.ml > 100, `it goes on until the bowl can hold the rest (${over.ml} → ${rest.ml} ml)`);
  const dug = await level(3);
  await enter(0); a = await panPt(0, -0.03, 0); await page.mouse.move(a.x, a.y, { steps: 5 }); await wait(300); await page.mouse.down(); a = await panPt(0, 0.03, 0); await page.mouse.move(a.x, a.y, { steps: 14 }); await wait(150);
  const two = await state(); console.log('second flavour on top', JSON.stringify(two)); await shot('amount-two-flavours');
  fail(two.flavors.peanut > 60 && two.flavors.redbean > 3, 'the next pan adds to what the spoon already carries');
  await page.mouse.up(); await wait(400); await leave(); await wait(9000);
  const healed = await level(3); console.log(`pan dug ${dug} mm deep, ${healed} mm left after a rest`);
  fail(dug > 15 && healed < dug * 0.5, 'a dug pan fills itself up again');
  await wait(9000); fail((await state()).drops < over.drops + 8, 'what fell on the counter does not pile up for ever'); console.log('drops left', (await state()).drops);
});

console.log('frames checked', await G(() => window.__frames), '| poses with clipping:', bad);
console.log(errors.length ? 'ERRORS:\n' + [...new Set(errors)].join('\n') : 'console errors: 0');
await browser.close();
process.exit(bad || errors.length ? 1 : 0);
