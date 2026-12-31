// Throws cakes at customers with real mouse, keyboard and touch input. Parts, each from a fresh page:
//   fillings  what every kind of cake does: it hits, the customer reacts and says so, no two kinds alike,
//             and everything it made is let go of again
//   states    customers who walk in, wait, take the bag, tell what they think and leave; a miss; nobody there
//   back      every way of putting the cake back, and a view turned with a cake in hand
//   path      stepped without drawing: the cake against everything on the stall on every frame, and the
//             customer and all the bits against the glass, for every animal and kind (KINDS=cat,pig to pick)
//   phone     the same by finger, upright and sideways
// Usage: URL=http://127.0.0.1:5183/?shot=1 node scripts/throw.mjs [outPrefix]   (ONLY=fillings,back)
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { choose } from './measure.mjs';
import { OUCH } from '../src/service/speech.js';

const prefix = process.argv[2] ?? 'shots/throw';
const url = process.env.URL ?? 'http://127.0.0.1:5183/?shot=1';
const parts = (process.env.ONLY ?? 'fillings,states,back,path,phone').split(',');
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const errors = [];
let checks = 0;
const ok = (cond, label) => { checks++; assert.ok(cond, label); };
const FILLINGS = ['redbean', 'custard', 'taro', 'peanut', 'radish', 'chocolate', 'bubbletea', 'oreo', 'cheesepotato', 'lobster'];
const CAKES = { ...Object.fromEntries(FILLINGS.map((f) => [f, { flavor: f, fillingMl: 60 }])), mixed: { fill: { redbean: 25, custard: 25, taro: 25 } }, empty: { fillingMl: 0 }, burnt: { flavor: 'taro', fillingMl: 40, done: 1.9 }, raw: { flavor: 'custard', fillingMl: 40, done: 0.25 } };
const ONE = { lines: [{ flavor: 'redbean', n: 2 }], band: 'golden' };

async function open({ width = 1440, height = 900, touch = false } = {}) {
  const ctx = await browser.newContext(touch ? { viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width, height } });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 500)); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await page.goto(url);
  if (touch) { const b = page.getByRole('button', { name: '開始' }); await b.waitFor({ timeout: 120000 }); await b.tap(); }
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
  const G = (fn, arg) => page.evaluate(fn, arg), until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 60000 });
  await G(() => { const s = window.__dbg.service; s.pace = 4; s.pause = 1e9; });
  await page.waitForTimeout(1200);
  const rest = async (s) => { const t = await G(() => window.__game.time); await until(([t, s]) => window.__game.time - t >= s, [t, s]); };
  const state = (s) => until((s) => window.__game.service.state === s, s);
  const settle = () => until(() => { const r = window.__dbg.rig; return Math.abs(r.cur.dist - r.goal.dist) + Math.abs(r.cur.el - r.goal.el) + Math.abs(r.cur.az - r.goal.az) < 3e-3 && (!r.focusTarget || r.focusPos.distanceTo(r.focusTarget) < 2e-3); });
  // Has a certain animal come up to the glass, and lets it live at its own pace from then on.
  const come = async (kind, order = ONE) => { await G(([o, kind]) => { window.__dbg.service.pace = 4; window.__dbg.setOrder({ ...o, kind }); }, [order, kind]); await until((k) => window.__game.service.kind === k && window.__game.service.state === 'waiting', kind); await G(() => { window.__dbg.service.pace = 1; window.__dbg.service.pause = 1e9; }); };
  const spawn = async (...list) => { await G((list) => { for (const o of list) window.__dbg.spawnCake(o); }, list); await until(() => window.__game.tray.every((c) => !c.moving)); };
  const cake = (i) => G((i) => { const g = window.__game, c = g.tray.at(i); return g.worldScreen(c.x, c.y + c.h * 0.5, c.z); }, i);
  // The middle of the face, or of the belly.
  const face = (up = -0.02) => G((up) => { const g = window.__game, h = g.service.guest.headPoint(new window.__dbg.THREE.Vector3()); return g.worldScreen(h.x, h.y + up, h.z); }, up);
  const click = async (p) => { await page.mouse.move(p.x, p.y, { steps: 4 }); await page.waitForTimeout(100); await page.mouse.down(); await page.waitForTimeout(40); await page.mouse.up(); await page.waitForTimeout(80); };
  const held = () => G(() => window.__game.tool === 'cake' && !!window.__game.service.throws.cake);
  const take = async (i = -1) => { await click(await cake(i)); await choose(page, '拿起來丟'); await until(() => window.__game.tool === 'cake'); };
  const hits = () => G(() => window.__game.service.throws.landed), last = () => G(() => window.__game.service.throws.landed.at(-1));
  const struck = async (n) => { await until((n) => window.__game.service.throws.landed.length >= n, n); return last(); };
  const say = () => G(() => { const e = document.getElementById('say'), r = e.getBoundingClientRect(); return { on: e.classList.contains('on'), text: e.innerText.replace(/\s+/g, ''), fits: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, rows: [...e.querySelectorAll('p')].map((p) => Math.round(p.offsetHeight / parseFloat(getComputedStyle(p).lineHeight || 24) || p.offsetHeight / 24)) }; });
  const clean = () => until(() => { const t = window.__game.service.throws; return !t.active && !t.root.parent && !t.root.children.length; });
  const shot = (name) => page.screenshot({ path: `${prefix}-${name}.png` });
  return { ctx, page, G, until, rest, state, settle, come, spawn, cake, face, click, held, take, hits, last, struck, say, clean, shot };
}

if (parts.includes('fillings')) {
  const P = await open(), { page, G, until } = P;
  await P.come('cat');
  // A face is only handed to the graphics card when it is first pulled, so counting starts after one throw.
  const seen = {}; let before = 0;
  // Keeps how the head and the body move, and what is in the air, from one step to the next.
  await G(() => {
    const s = window.__game.service, T = window.__dbg.THREE, u = s.update.bind(s);
    window.__watch = { on: false, rows: [], bits: new Set(), props: 0, most: 0 };
    s.update = (dt) => { u(dt); const w = window.__watch, g = s.guest; if (!w.on || !g) return; const h = g.hurt; if (h) w.rows.push([h.t, g.head.o.rotation.x, g.head.o.rotation.y, g.head.o.rotation.z, g.group.position.y - g.floor]); for (const k of s.throws.bits.kinds.keys()) w.bits.add(k); w.props = Math.max(w.props, ...s.throws.hits.map((x) => x.props.length)); w.most = Math.max(w.most, s.throws.bits.items.length); };
  });
  let n = 0;
  for (const [kind, o] of Object.entries(CAKES)) {
    await P.spawn(o);
    await G(() => { Object.assign(window.__watch, { on: true, rows: [], bits: new Set(), props: 0, most: 0 }); window.__played = { ...window.__game.sound.stats.played }; });
    await P.take(); ok(await G(() => window.__game.tray.length === 0), `${kind}: the cake is off the tray`);
    const at = await P.face(); await page.mouse.move(at.x, at.y, { steps: 6 }); await page.waitForTimeout(150);
    ok(await G(() => document.getElementById('mark').className === 'on hot'), `${kind}: the ring closes in on the customer`);
    await P.click(at);
    const hit = await P.struck(++n);
    ok(hit.kind === kind && hit.on === 'head' && hit.state === 'waiting', `${kind}: it hits the head as what it is (${JSON.stringify(hit)})`);
    await P.rest(0.5); const said = await P.say(); await P.shot(`hit-${kind}`);
    ok(said.on && said.fits && OUCH[kind].some((l) => said.text.includes(l.replace(/\s+/g, ''))), `${kind}: the customer says so (${said.text})`);
    ok(await G(() => window.__game.service.guest.shown === 'upset'), `${kind}: and looks it`);
    ok(kind === 'empty' || await G(() => { const h = window.__game.service.throws.hits[0], p = h.splat.h; return p.some((v) => v > 0.001) && !!h.splat.mesh.parent; }), `${kind}: some of it sticks to the face`);
    await until(() => !window.__game.service.guest.hurt);
    ok(await G(() => window.__game.service.guest.shown === 'wait' && window.__game.service.state === 'waiting' && document.getElementById('ticket').classList.contains('on')), `${kind}: then they go on waiting for their order`);
    seen[kind] = await G(() => { const w = window.__watch, p = window.__game.sound.stats.played; w.on = false; return { heard: Object.keys(p).filter((k) => p[k] > (window.__played[k] ?? 0)), rows: w.rows, bits: [...w.bits].sort().join(), props: w.props, most: w.most }; });
    await P.clean(); await P.rest(0.1); before ||= await G(() => window.__dbg.renderer.info.memory.geometries);
  }
  // Two kinds are alike when the head goes the same way at every moment.
  const at = (rows, t) => rows.reduce((a, b) => (Math.abs(b[0] - t) < Math.abs(a[0] - t) ? b : a)), far = (a, b) => { let m = 0; for (let t = 0.3; t < 1.7; t += 0.05) { const p = at(a, t), q = at(b, t); m = Math.max(m, Math.abs(p[1] - q[1]), Math.abs(p[2] - q[2]), Math.abs(p[3] - q[3]), Math.abs(p[4] - q[4]) * 4); } return m; };
  let least = [Infinity]; const names = Object.keys(seen);
  names.forEach((a, i) => names.slice(0, i).forEach((b) => { const d = far(seen[a].rows, seen[b].rows); if (d < least[0]) least = [d, a, b]; ok(d > 0.08, `${a} and ${b} are taken differently (${d.toFixed(3)})`); }));
  ok(new Set(names.map((k) => seen[k].bits)).size === names.length, `no two throw off the same bits (${names.map((k) => `${k}: ${seen[k].bits}`).join('; ')})`);
  for (const k of names) ok(seen[k].heard.includes('whoosh') && seen[k].heard.some((s) => /^hit-|^bonk$/.test(s)), `${k} is heard flying and hitting (${seen[k].heard})`);
  for (const k of ['taro', 'oreo', 'cheesepotato', 'lobster']) ok(seen[k].props > 0, `${k} brings a thing of its own`);
  const after = await G(() => window.__dbg.renderer.info.memory.geometries);
  console.log(`fillings: ${n} kinds hit; the two most alike are ${least[1]} and ${least[2]} (${least[0].toFixed(2)}); at most ${Math.max(...names.map((k) => seen[k].most))} bits at once; geometries ${before} after the first, ${after} after the last`);
  ok(after <= before, `everything a throw made is let go of (${before} → ${after})`);
  const tall = await G((lines) => { const v = window.__game.service.verdict, out = []; for (const l of lines) { v.quip(l); const p = v.el.querySelector('p'); if (p.offsetHeight > parseFloat(getComputedStyle(p).fontSize) * 2) out.push(l); } v.quip(null); return out; }, Object.values(OUCH).flat().map((l) => '啾！' + l));
  ok(!tall.length, `every cry fits on one line (${tall})`);
  await P.ctx.close();
}

if (parts.includes('states')) {
  const P = await open(), { page, G, until } = P;
  let n = 0;
  const throwAt = async (up) => { await P.take(); const a = await P.face(up); await page.mouse.move(a.x, a.y, { steps: 3 }); const b = await P.face(up); await page.mouse.move(b.x, b.y); await page.mouse.down(); await page.mouse.up(); return P.struck(++n); };
  // On the way in: hit, knocked back, and still on the way.
  await P.spawn(...Array.from({ length: 10 }, () => CAKES.redbean));
  await G(() => { window.__dbg.service.pace = 4; window.__dbg.setOrder({ lines: [{ flavor: 'redbean', n: 2 }], band: 'golden', kind: 'shiba' }); });
  await until(() => window.__game.service.state === 'coming' && window.__game.service.guest.group.position.x > -1.1); await G(() => { window.__dbg.service.pace = 1; window.__dbg.service.pause = 1e9; });
  let hit = await throwAt(0); await P.rest(0.4); await P.shot('coming');
  ok(hit.state === 'coming' && hit.on !== 'ground', `a customer who is walking in is hit (${JSON.stringify(hit)})`);
  await P.state('waiting'); ok(await G(() => document.getElementById('ticket').classList.contains('on')), 'and comes up to the glass all the same');
  // A belly behind the glass cannot be hit: it goes for what is above the rail.
  hit = await throwAt(-0.32); ok(hit.state === 'waiting' && hit.on === 'head', `a throw at the belly behind the glass ends up in the face (${JSON.stringify(hit)})`);
  // While the bag goes over and while they judge.
  await until(() => !window.__game.service.guest.hurt);
  await G(() => { const s = window.__game.service, g = window.__game; for (const c of g.tray.slice(0, 2)) s.put(c); }); await until(() => window.__game.service.bag.count === 2 && window.__game.service.bag.still);
  await P.take(); await page.keyboard.press('Escape'); await P.rest(1);
  await page.keyboard.press('Enter'); await P.state('taking');
  hit = await throwAt(0); console.log(`bag on its way: ${JSON.stringify(hit)}`); ok(['taking', 'peeking', 'judging'].includes(hit.state), 'a customer with their paws full is hit');
  await P.state('judging'); await P.rest(0.3); const verdict = await P.say(), mood = await G(() => [window.__game.service.result.mood, window.__game.service.guest.shown]);
  ok(mood[0] === mood[1], `the face tells what the order was worth (${mood})`);
  hit = await throwAt(0); await P.rest(0.3); const both = await P.say(); await P.shot('judging');
  ok(hit.state === 'judging' && OUCH.redbean.some((l) => both.text.includes(l)) && await G(() => window.__game.service.result.lines.every((l) => document.getElementById('say').innerText.includes(l))) && both.fits, `the balloon holds the verdict and the cry (${verdict.text} → ${both.text})`);
  ok(await G(() => window.__game.service.guest.shown === window.__game.service.result.mood), 'and the face goes on telling the verdict');
  // On the way out, twice; it still ends with nobody there.
  await P.state('leaving'); const speed = [];
  await until(() => window.__game.service.guest.group.position.x < -0.1);
  await until(() => !window.__game.service.guest.hurt);
  for (let k = 0; k < 6; k++) { speed.push(await G(() => window.__game.service.guest.speed)); await P.rest(0.1); }
  hit = await throwAt(0); await P.rest(0.3); await P.shot('leaving');
  ok(hit.state === 'leaving' && hit.on !== 'ground', `a customer who is leaving is hit (${JSON.stringify(hit)})`);
  ok(Math.max(...speed) < 0.6 && Math.max(...speed) > 0.35, `they leave at a stroll (${speed.map((v) => v.toFixed(2))} m/s)`);
  await G(() => { window.__dbg.service.pace = 4; }); await P.state('away'); await G(() => { window.__dbg.service.pause = 1e9; });
  ok(await G(() => !document.getElementById('say').classList.contains('on')), 'nothing hangs in the air after them');
  // Nobody there: it goes to pieces on the ground.
  await P.take(); await P.click({ x: 560, y: 330 }); hit = await P.struck(++n); await P.rest(0.25); await P.shot('miss');
  ok(hit.on === 'ground' && hit.at[2] < -0.5, `with nobody there it lands on the ground beyond the glass (${JSON.stringify(hit)})`);
  await P.clean(); ok(await G(() => window.__game.service.state === 'away'), 'and that is all');
  // Beside somebody it misses, and they do not mind.
  await P.come('rabbit'); await P.take(); const a = await P.face(); await P.click({ x: a.x - 430, y: a.y + 60 }); hit = await P.struck(++n);
  ok(hit.on === 'ground' && await G(() => !window.__game.service.guest.hurt), `a throw well beside a customer misses (${JSON.stringify(hit)})`);
  // Also when the hand is still in front of them as the pointer jumps aside and lets go at once.
  await P.clean(); await P.take(); const b = await P.face(); await page.mouse.move(b.x, b.y); await P.rest(0.6);
  await page.mouse.move(b.x - 430, b.y + 60); await page.mouse.down(); await page.mouse.up(); hit = await P.struck(++n);
  ok(hit.on === 'ground', `a throw past somebody does not cross in front of them (${JSON.stringify(hit)})`);
  console.log(`states: ${n} throws`);
  await P.ctx.close();
}

if (parts.includes('back')) {
  const P = await open(), { page, G, until } = P;
  await P.come('koala'); await P.spawn(CAKES.redbean, CAKES.custard, CAKES.taro);
  const lie = () => G(() => window.__game.tray.map((c) => [c.x, c.y, c.z, c.base.filling?.flavor].map((v) => (typeof v === 'number' ? v.toFixed(4) : v)).join()).sort().join(' ')), was = await lie();
  const back = async (how, label) => { await P.take(1); ok(await P.held() && await G(() => window.__game.tray.length === 2), `${label}: the cake is in hand`); await P.rest(0.3); await how(); await until(() => window.__game.tray.length === 3 && window.__game.tray.every((c) => !c.moving)); ok(await lie() === was && !(await P.held()) && await G(() => !document.getElementById('mark').classList.contains('on')), `${label}: it lies where it lay`); };
  await back(() => page.keyboard.press('Escape'), 'Esc');
  const right = async (dx) => { await page.mouse.move(700, 300); await page.mouse.down({ button: 'right' }); await page.mouse.move(700 + dx, 300 + dx / 4, { steps: 6 }); await page.mouse.up({ button: 'right' }); };
  await back(() => right(0), 'a right click');
  await back(async () => { const p = await G(() => window.__game.worldScreen(0.66, 0.845, -0.02)); await P.click(p); }, 'a click on the tray');
  await back(async () => { await page.keyboard.press('1'); await until(() => window.__game.tool === 'oil'); }, 'taking up the brush');
  await page.keyboard.press('Escape');
  await back(async () => { await page.keyboard.press('b'); await page.waitForTimeout(700); await page.keyboard.press('b'); await until(() => window.__dbg.rig.guestK < 1e-3); }, 'the shop');
  // Turning the view keeps the cake in hand.
  await P.take(1); await right(120); await P.rest(0.3);
  ok(await P.held() && await G(() => Math.abs(window.__dbg.rig.goal.az) > 0.3), 'dragging with the right button turns the view and keeps the cake'); await page.keyboard.press('r'); await P.settle();
  ok(/Esc 放回/.test(await G(() => document.getElementById('prompts').innerText.replace(/\s+/g, ' '))) && await G(() => document.getElementById('badge').textContent === '點客人，丟過去！'), 'the screen says what can be done with it');
  await page.keyboard.press('Escape'); await until(() => window.__game.tray.length === 3 && window.__game.tray.every((c) => !c.moving));
  // A key takes one, and one click throws it.
  await page.keyboard.press('5'); ok(await P.held(), '5 takes a cake in hand'); await P.rest(0.3); await P.click(await P.face());
  ok((await P.struck(1)).on === 'head' && await G(() => window.__game.tray.length === 2 && window.__game.tool === null), 'and a click throws it');
  console.log('back: every way of putting it back');
  await P.ctx.close();
}

if (parts.includes('path')) {
  const { ctx, page, G } = await open();
  await page.waitForTimeout(500);
  const out = await G(async ([cakes, only]) => {
    const d = window.__dbg, g = window.__game, s = d.service, t = s.throws, T = d.THREE, DT = 1 / 60, TOP = 1.18, FAR = -0.426, END = [-0.93, 0.88], v = new T.Vector3(), w = new T.Vector3(), rows = [], paths = [];
    s.pace = 1; g._updateFilling = () => {};
    // ---- everything solid of the stall round the way of a cake, as triangles in cells ----
    const CELL = 0.05, cells = new Map(), key = (x, y, z) => `${Math.floor(x / CELL)},${Math.floor(y / CELL)},${Math.floor(z / CELL)}`, skip = new Set([g.dyn, ...s.movable, ...s.bags.map((b) => b.group), g.steam.points]), box = new T.Box3(new T.Vector3(-1.5, 0.79, -1.1), new T.Vector3(1.3, 1.75, 0.5)), m = new T.Matrix4();
    let count = 0;
    const put = (o, mat) => { const p = o.geometry.attributes.position, ix = o.geometry.index, n = ix ? ix.count : p.count, at = (i) => new T.Vector3().fromBufferAttribute(p, ix ? ix.getX(i) : i).applyMatrix4(mat); for (let i = 0; i < n; i += 3) { const tri = new T.Triangle(at(i), at(i + 1), at(i + 2)), b = new T.Box3().setFromPoints([tri.a, tri.b, tri.c]); if (!b.intersectsBox(box)) continue; count++; b.intersect(box); for (let x = Math.floor(b.min.x / CELL); x <= Math.floor(b.max.x / CELL); x++) for (let y = Math.floor(b.min.y / CELL); y <= Math.floor(b.max.y / CELL); y++) for (let z = Math.floor(b.min.z / CELL); z <= Math.floor(b.max.z / CELL); z++) { const k = `${x},${y},${z}`; (cells.get(k) ?? cells.set(k, []).get(k)).push([tri, o]); } } };
    d.scene.updateMatrixWorld(true);
    const walk = (o) => { if (skip.has(o) || !o.visible) return; if (o.isMesh && o.material.visible !== false && !(o.material.transparent && o.material.opacity === 0)) { if (o.isInstancedMesh) for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m); put(o, m.premultiply(o.matrixWorld)); } else put(o, o.matrixWorld); } o.children.forEach(walk); };
    walk(d.scene);
    // How near the nearest solid thing is to any of the points, up to one cell away.
    const near = (points) => { let best = [CELL, null]; for (const p of points) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) for (const [tri, o] of cells.get(key(p.x + i * CELL, p.y + j * CELL, p.z + k * CELL)) ?? []) { const l = tri.closestPointToPoint(p, w).distanceTo(p); if (l < best[0]) best = [l, o]; } return best; };
    const rim = (c) => { const list = []; for (const [r, n] of [[c.r, 16], [c.r * 0.55, 8], [0, 1]]) for (let i = 0; i < n; i++) for (const y of [0, c.h / 2, c.h]) { const a = i / n * Math.PI * 2; list.push(new T.Vector3(Math.cos(a) * r, y, Math.sin(a) * r).applyMatrix4(c.group.matrixWorld)); } return list; };
    const under = (o, root) => { for (; o; o = o.parent) if (o === root) return true; return false; };
    // A picture of nothing: the way it is thrown must not depend on being drawn.
    const step = () => { g.tweens.update(DT); g.time += DT; s.update(DT); };
    const run = (f, what) => { for (let i = 0; i < 6000 && !f(); i++) step(); if (!f()) throw new Error(`stuck at ${s.state}: ${what}`); };
    const spawn = (o) => { d.spawnCake(o); run(() => g.tray.every((c) => !c.moving), 'tray'); };
    const aim = (x, y, z) => { v.set(x, y, z).project(d.camera); g.ndc.set(v.x, v.y); g.pointerSeen = true; };
    // Takes a cake up, waits until it is over where it is thrown from, throws it, and looks at every step.
    const lob = (label, at) => {
      const row = { label, solid: Infinity, skin: -1, high: 0, past: 0, over: Infinity, jump: 0, frames: 0 }, c = g.tray.at(-1), home = c.group.position.clone(); let was = null, tested = 0;
      const look = () => {
        if (!c.group.parent || t.hits.some((h) => h.cake === c)) return; c.group.updateWorldMatrix(true, true); row.frames++;
        const pts = rim(c), mid = pts.at(-2);
        if (home.distanceTo(c.group.position) > 0.03) { const [l, o] = near(pts); tested++; if (l < row.solid) { row.solid = l; row.at = `${o?.name || o?.parent?.name || 'stall'} at ${mid.toArray().map((x) => x.toFixed(2))}`; } }
        for (const p of pts) if (Math.abs(p.z + 0.411) < 0.018) { row.past++; if (p.x > END[0] && p.x < END[1]) row.over = Math.min(row.over, p.y - 1.186); } if (Math.abs(mid.z + 0.411) < 0.05) row.high = Math.max(row.high, ...pts.map((p) => p.y));
        if (s.guest && t.air.length) for (const part of Object.values(s.guest.skin)) { const inv = part.mesh.matrixWorld.clone().invert(); for (const p of pts) row.skin = Math.max(row.skin, part.depth(p.clone().applyMatrix4(inv)) * 1.15); }
        if (was) row.jump = Math.max(row.jump, was.distanceTo(mid) / DT); was = mid.clone();
      };
      const n = t.landed.length;
      t.take(c); for (let i = 0; i < 45; i++) { aim(...at()); step(); look(); }
      aim(...at()); g.ray.setFromCamera(g.ndc, d.camera); t.fire(g.ray, null);
      for (let i = 0; i < 120 && t.landed.length === n; i++) { step(); look(); }
      if (t.landed.length === n) throw new Error(`${label}: never lands`);
      Object.assign(row, { hit: t.landed.at(-1), tested }); paths.push(row); return row;
    };
    const kinds = only ?? [...s.kinds], head = () => { const h = s.guest.headPoint(new T.Vector3()); return [h.x, h.y - 0.02, h.z]; };
    for (const kind of kinds) {
      await new Promise((r) => setTimeout(r));
      if (s.guest) { s.guest.leave(); s.state = 'leaving'; s.t = 0; } run(() => s.state === 'away', 'away');
      if (!s.animals.ready.has(kind)) await s.animals.now(kind);
      s.setOrder({ kind, lines: [{ flavor: 'redbean', n: 2 }], band: 'golden' }); run(() => s.state === 'coming', 'coming');
      const parts = [], guest = s.guest, group = guest.group;
      for (const x of [-3.4, -1.9, -0.85]) { run(() => group.position.x > x, 'way in'); spawn(cakes.custard); lob(`${kind} coming at ${x}`, head); }
      run(() => s.state === 'waiting' && !guest.hurt && !t.active, 'waiting');
      for (const [name, o] of Object.entries(cakes)) {
        await new Promise((r) => setTimeout(r));
        spawn(o); lob(`${kind} waiting, ${name}`, head);
        const row = { kind, name, glass: Infinity, bits: Infinity, paw: 0, nan: 0 };
        for (let i = 0; i < 170; i++) {
          step(); if (i % 2) continue;
          group.updateMatrixWorld(true); t.root.updateMatrixWorld(true);
          group.traverse((o) => { if (!o.isMesh || !o.material.visible) return; const n = o.geometry.attributes.position.count; for (let k = 0; k < n; k += 3) { o.getVertexPosition(k, v).applyMatrix4(o.matrixWorld); if (v.y < TOP && v.y > 0.8 && FAR - v.z < row.glass) { row.glass = FAR - v.z; row.at = `${guest.arms.some((a) => under(o, a.o)) ? 'arm' : under(o, guest.head.o) ? 'head' : 'body'} ${(guest.hurt?.t ?? 9).toFixed(2)} s at ${v.toArray().map((x) => x.toFixed(2))}`; } } });
          // Crusts on their way down against the arms, which are in full swing by then.
          for (const b of t.bits.items) {
            if (!b.object?.parent || b.down || b.wait > 0) continue; const c = t.hits.flatMap((h) => [h.cake.base, h.cake.lid]).find((c) => c?.group === b.object); if (!c) continue;
            const inv = b.object.matrixWorld.clone().invert(), half = c.height / 2, wide = Math.max(...b.points.map((p) => Math.hypot(p.x, p.z)));
            for (const a of guest.arms) a.o.traverse((o) => { if (!o.isMesh) return; const n = o.geometry.attributes.position.count; for (let k = 0; k < n; k += 2) { o.getVertexPosition(k, v).applyMatrix4(o.matrixWorld).applyMatrix4(inv).sub(b.mid); const deep = Math.min(wide * 0.94 - Math.hypot(v.x, v.z), half - Math.abs(v.y)); if (deep > row.paw) { row.paw = deep; row.pawAt = `${(guest.hurt?.t ?? 9).toFixed(2)} s`; } } });
          }
          t.root.traverse((o) => { if (!o.isMesh || !o.visible) return; const p = o.geometry.attributes.position, n = o.isInstancedMesh ? o.count : 1; for (let q = 0; q < n; q++) { if (o.isInstancedMesh) { o.getMatrixAt(q, m); } else m.copy(o.matrixWorld); for (let k = 0; k < p.count; k += o.isInstancedMesh ? 5 : 2) { v.fromBufferAttribute(p, k).applyMatrix4(m); if (!Number.isFinite(v.x + v.y + v.z)) row.nan++; else if (v.y < TOP && v.y > 0.8 && FAR - v.z < row.bits) { row.bits = FAR - v.z; row.bitsAt = `${o.name || (t.hits.some((h) => [h.cake.base, h.cake.lid].some((c) => c && under(o, c.group))) ? 'shell' : 'thing')} ${(guest.hurt?.t ?? 9).toFixed(2)} s at ${v.toArray().map((x) => x.toFixed(2))}`; } } } });
        }
        rows.push(row); run(() => !guest.hurt && !t.active, 'over');
      }
      // From low down, from the sides and from above.
      const { rig } = d, home = { ...rig.goal }, turn = (o) => { rig.goal = { ...o }; rig.cur = { ...o }; rig.update(1e-4); d.camera.updateMatrixWorld(true); };
      for (const [az, el] of [[0, 8], [0.7, 12], [-0.7, 12], [0, 80]]) { turn({ az, el: el * Math.PI / 180, dist: home.dist }); spawn(cakes.redbean); lob(`${kind} waiting, seen from ${az}, ${el}`, head); run(() => !guest.hurt && !t.active, 'over'); }
      turn(home);
      guest.leave(); s.state = 'leaving'; s.t = 0;
      for (const x of [-0.2, -0.45, -0.75, -1.2, -2.4]) { run(() => group.position.x < x, 'way out'); spawn(cakes.redbean); lob(`${kind} leaving at ${x}`, head); }
    }
    // Misses all over the street.
    if (s.guest) run(() => s.state === 'away', 'gone'); s.pause = 1e9;
    for (const [x, y, z] of [[-2.5, 0, -1.4], [-0.9, 0.61, -0.8], [0.2, 0.61, -0.7], [0.9, 0.61, -0.8], [1.6, 0, -1.6], [0.5, 0, -3], [2.4, 0.4, -3], [-0.4, 1.5, -5], [-1.1, 0.14, -6.5], [-2.1, 0.14, -4.3], [-1.9, 0.41, -0.8]]) {
      spawn(cakes.taro); const row = lob(`street ${x}, ${z}`, () => [x, y, z]), [a, b, c] = row.hit.at, down = new T.Raycaster(new T.Vector3(a, b + 0.02, c), new T.Vector3(0, -1, 0));
      row.air = down.intersectObjects(d.scene.children.filter((o) => !skip.has(o) && o !== t.root), true).find((h) => h.object.visible)?.distance ?? Infinity;
    }
    return { rows, paths, count };
  }, [CAKES, process.env.KINDS?.split(',') ?? null]);
  const mm = (x) => (x * 1000).toFixed(0), low = (list, k, s = 1) => list.reduce((a, b) => (b[k] * s < a[k] * s ? b : a)), P = out.paths, thrown = P.filter((r) => !r.label.startsWith('street'));
  const a = low(P, 'solid'), b = low(P, 'over'), c = low(P, 'high', -1), e = low(P, 'skin', -1), f = low(P, 'jump', -1);
  console.log(`path: ${P.length} throws, ${P.reduce((n, r) => n + r.frames, 0)} frames against ${out.count} triangles: nearest ${mm(a.solid)} mm (${a.label}: ${a.at}); ${mm(b.over)} mm over the rail (${b.label}); up to ${c.high.toFixed(2)} m there (${c.label}); ${mm(e.skin)} mm into a skin (${e.label}); ${f.jump.toFixed(1)} m/s (${f.label})`);
  const g1 = low(out.rows, 'glass'), g2 = low(out.rows, 'bits'), g3 = low(out.rows, 'paw', -1);
  console.log(`reactions: ${out.rows.length}; animals ${mm(g1.glass)} mm behind the glass (${g1.kind}, ${g1.name}, ${g1.at}), what flies about ${mm(g2.bits)} (${g2.kind}, ${g2.name}, ${g2.bitsAt}); crusts up to ${mm(g3.paw)} into an arm (${g3.kind}, ${g3.name}, ${g3.pawAt})`);
  ok(out.count > 5000 && P.every((r) => r.tested > 20 && r.past > 0), 'every way was looked at, across the plane of the glass and all');
  ok(P.filter((r) => /waiting|at -0\.2/.test(r.label)).every((r) => r.over < Infinity), 'only what is thrown further down the street may go past the end of the glass instead of over it');
  for (const r of P) { ok(r.solid > 0.004, `${r.label}: clear of everything on the stall (${JSON.stringify(r)})`); ok(r.over > 0.004 && r.high < 1.56, `${r.label}: over the rail and under the sign (${JSON.stringify(r)})`); ok(r.jump < 9, `${r.label}: no jump (${JSON.stringify(r)})`); }
  for (const r of thrown) ok(r.hit.on !== 'ground' && r.skin < 0.012, `${r.label}: hits, and goes off on the skin (${JSON.stringify(r)})`);
  for (const r of P.filter((r) => r.label.startsWith('street'))) ok(r.hit.on === 'ground' && r.air < 0.07, `${r.label}: comes down on something, not in the air (${JSON.stringify(r)})`);
  for (const r of out.rows) ok(r.glass > 0 && r.bits > 0 && !r.nan, `${r.kind}, ${r.name}: nothing goes through the glass (${JSON.stringify(r)})`);
  for (const r of out.rows) ok(r.paw < 0.006, `${r.kind}, ${r.name}: no crust goes through an arm (${JSON.stringify(r)})`);
  await ctx.close();
}

if (parts.includes('phone')) for (const [name, width, height] of [['upright', 390, 844], ['sideways', 844, 390]]) {
  const P = await open({ width, height, touch: true }), { page, G, until } = P, cdp = await P.ctx.newCDPSession(page);
  const send = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, id) => ({ x: p.x, y: p.y, id })) });
  const tap = async (p) => { await send('touchStart', [p]); await page.waitForTimeout(50); await send('touchEnd', []); await P.rest(0.1); };
  const button = (text) => page.locator('#hud').getByRole('button', { name: text, exact: true }), press = async (text) => { await button(text).tap(); await P.rest(0.05); await P.settle(); };
  const station = () => G(() => window.__dbg.rig.station);
  await P.spawn(...Array.from({ length: 6 }, () => CAKES.custard)); await P.come('penguin');
  await press('盤子'); await tap(await P.cake(0));
  ok(await page.getByRole('menuitem').allInnerTexts().then((t) => t.join(' ')) === '裝袋 放到砧板 拿起來丟', `${name}: a tap on a cake offers to throw it`);
  await page.getByRole('menuitem', { name: '拿起來丟' }).tap(); await P.rest(0.4); await P.settle();
  ok(await P.held() && await station() === 'guest', `${name}: with the cake in hand the view goes to the customer`);
  const hand = await G(() => { const g = window.__game, p = g.service.throws.hand, q = g.worldScreen(p.x, p.y, p.z), r = window.__dbg.rig.stage.getBoundingClientRect(); return { x: q.x, y: q.y, in: q.x > r.left && q.x < r.right && q.y > r.top && q.y < innerHeight - 70 }; }); await P.shot(`${name}-in-hand`);
  ok(hand.in, `${name}: and the cake can be seen (${JSON.stringify(hand)})`);
  await press('放回'); await until(() => window.__game.tray.length === 6 && window.__game.tray.every((c) => !c.moving)); ok(!(await P.held()), `${name}: a button puts it back`);
  // Out of the customer's view, with one tap to take one and one to throw it.
  await press('客人'); await press('丟餅'); await P.rest(0.4); ok(await P.held(), `${name}: 丟餅 takes the next one`);
  await tap(await P.face()); ok((await P.struck(1)).on === 'head', `${name}: a tap on the face throws it there`); await P.rest(0.4); const said = await P.say(); await P.shot(`${name}-hit`);
  ok(said.on && said.fits, `${name}: the cry is on the screen (${JSON.stringify(said)})`);
  // Aimed by dragging: it flies when the finger is lifted, at what the ring above it shows.
  await press('丟餅'); const a = await P.face(), from = { x: a.x + 60, y: a.y + 170 };
  await send('touchStart', [{ x: Math.min(width - 90, from.x), y: Math.min(height - 80, from.y) }]); await P.rest(0.2);
  for (let k = 1; k <= 8; k++) { await send('touchMove', [{ x: from.x + (a.x - from.x) * k / 8, y: Math.min(height - 60, from.y) + (a.y + 62 - Math.min(height - 60, from.y)) * k / 8 }]); await page.waitForTimeout(25); }
  await P.rest(0.15); ok(await G(() => document.getElementById('mark').className === 'on hot'), `${name}: a ring above the finger shows that it will hit`); await P.shot(`${name}-aim`);
  await send('touchEnd', []); ok((await P.struck(2)).on === 'head', `${name}: letting go throws it`);
  // Two fingers turn the view and throw nothing.
  await until(() => !window.__game.service.guest.hurt); await press('丟餅'); const c = { x: width / 2, y: height / 2 };
  await send('touchStart', [{ x: c.x - 30, y: c.y }]); await page.waitForTimeout(40); await send('touchStart', [{ x: c.x - 30, y: c.y }, { x: c.x + 30, y: c.y }]); for (let k = 1; k < 6; k++) { await send('touchMove', [{ x: c.x - 30, y: c.y + k * 6 }, { x: c.x + 30, y: c.y + k * 6 }]); await page.waitForTimeout(25); } await send('touchEnd', []); await P.rest(0.2);
  ok(await P.held() && await G(() => window.__game.service.throws.landed.length === 2 && window.__dbg.rig.turned), `${name}: two fingers only turn the view`); await press('回正');
  await press('盤子'); ok(!(await P.held()), `${name}: at another station the cake goes back`); await until(() => window.__game.tray.every((c) => !c.moving));
  // Somebody on their way out stays in the picture for as long as there is a cake for them.
  await press('客人'); await G(() => { const s = window.__game.service; s._to('leaving'); s.guest.leave(); s.ticket.hide(); }); await P.rest(0.3); await button('丟餅').tap();
  const seen = []; for (let k = 0; k < 14; k++) { await P.rest(0.25); seen.push(await G(() => { const g = window.__game, h = g.service.guest.headPoint(new window.__dbg.THREE.Vector3()), p = g.worldScreen(h.x, h.y, h.z), r = window.__dbg.rig.stage.getBoundingClientRect(), at = g.service.throws.hand, c = g.worldScreen(at.x, at.y, at.z); return { x: h.x, in: p.x > r.left && p.x < r.right && p.y > r.top && p.y < r.bottom, cake: [...document.querySelectorAll('#hud button')].filter((b) => b.offsetParent).reduce((m, b) => { const q = b.getBoundingClientRect(); return Math.min(m, Math.max(q.left - c.x, c.x - q.right, q.top - c.y, c.y - q.bottom)); }, Infinity) }; })); }
  await P.shot(`${name}-after-them`);
  ok(seen.at(-1).x < -1 && seen.every((q) => q.in), `${name}: the view follows a customer who leaves (${seen.map((q) => `${q.x.toFixed(1)}${q.in ? '' : '!'}`)})`);
  ok(seen.every((q) => q.cake > 30), `${name}: with the cake in sight, clear of every button (${seen.map((q) => q.cake.toFixed(0))} px)`);
  await tap(await P.face()); const hit = await P.struck(3); await P.rest(0.3); await P.shot(`${name}-leaving`);
  ok(hit.state === 'leaving' && hit.on !== 'ground', `${name}: and they can be hit from there (${JSON.stringify(hit)})`);
  await G(() => { window.__dbg.service.pace = 4; }); await P.state('away'); await P.settle();
  ok(await G(() => !window.__dbg.rig.trail && !window.__dbg.rig.turned && Math.abs(window.__dbg.rig.goal.az) < 1e-6), `${name}: then the view goes back to where customers stand`);
  console.log(`${name}: thrown by finger, followed to x ${seen.at(-1).x.toFixed(1)}`);
  await P.ctx.close();
}

console.log(`${checks} checks passed`);
console.log(errors.length ? 'ERRORS:\n' + [...new Set(errors)].join('\n') : 'console errors: 0');
await browser.close();
process.exit(errors.length ? 1 : 0);
