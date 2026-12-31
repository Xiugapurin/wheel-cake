// Throws cakes at customers with real mouse, keyboard and touch input. Parts, each from a fresh page:
//   fillings  what every kind of cake does: it hits, the customer reacts and says so, no two kinds alike,
//             and everything it made is let go of again
//   states    customers who walk in, wait, take the bag, tell what they think and leave; a miss; nobody there
//   back      every way of putting the cake back, and a view turned with a cake in hand
//   path      stepped without drawing: the cake against everything on the stall on every frame, and the
//             customer and all the bits against the glass, for every animal and kind (KINDS=cat,pig to pick)
//   chase     throwing until their health is gone: what each kind takes off, when and where the bar shows,
//             the drop and the exact coins, every odd moment for it, several lots of coins at once, and
//             stepped without drawing the escape of every animal, and the coins that fly off it, against
//             glass, stall and ground (KINDS)
//   phone     the same by finger, upright and sideways
// Usage: URL=http://127.0.0.1:5183/?shot=1 node scripts/throw.mjs [outPrefix]   (ONLY=fillings,back)
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { choose } from './measure.mjs';
import { OUCH, BEG } from '../src/service/speech.js';
import { CAKE_PRICE } from '../src/shop/catalog.js';

const prefix = process.argv[2] ?? 'shots/throw';
const url = process.env.URL ?? 'http://127.0.0.1:5183/?shot=1';
const parts = (process.env.ONLY ?? 'fillings,states,back,chase,path,phone').split(',');
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const errors = [];
let checks = 0;
const ok = (cond, label) => { checks++; assert.ok(cond, label); };
const FILLINGS = ['redbean', 'custard', 'taro', 'peanut', 'radish', 'chocolate', 'bubbletea', 'oreo', 'cheesepotato', 'lobster'];
const CAKES = { ...Object.fromEntries(FILLINGS.map((f) => [f, { flavor: f, fillingMl: 60 }])), mixed: { fill: { redbean: 25, custard: 25, taro: 25 } }, empty: { fillingMl: 0 }, burnt: { flavor: 'taro', fillingMl: 40, done: 1.9 }, raw: { flavor: 'custard', fillingMl: 40, done: 0.25 } };
const ONE = { lines: [{ flavor: 'redbean', n: 2 }], band: 'golden' };

// Gives the page `__solids(skip, low, high)`: everything that stands still in a box round the stall, as
// triangles in cells; `near(points)` is how near the nearest of it is, up to one cell away.
const installSolids = () => {
  window.__solids = (skip, low, high) => {
    const d = window.__dbg, T = d.THREE, w = new T.Vector3();
    const CELL = 0.05, cells = new Map(), key = (x, y, z) => `${Math.floor(x / CELL)},${Math.floor(y / CELL)},${Math.floor(z / CELL)}`, box = new T.Box3(new T.Vector3(...low), new T.Vector3(...high)), m = new T.Matrix4();
    let count = 0;
    const put = (o, mat) => { const p = o.geometry.attributes.position, ix = o.geometry.index, n = ix ? ix.count : p.count, at = (i) => new T.Vector3().fromBufferAttribute(p, ix ? ix.getX(i) : i).applyMatrix4(mat); for (let i = 0; i < n; i += 3) { const tri = new T.Triangle(at(i), at(i + 1), at(i + 2)), b = new T.Box3().setFromPoints([tri.a, tri.b, tri.c]); if (!b.intersectsBox(box)) continue; count++; b.intersect(box); for (let x = Math.floor(b.min.x / CELL); x <= Math.floor(b.max.x / CELL); x++) for (let y = Math.floor(b.min.y / CELL); y <= Math.floor(b.max.y / CELL); y++) for (let z = Math.floor(b.min.z / CELL); z <= Math.floor(b.max.z / CELL); z++) { const k = `${x},${y},${z}`; (cells.get(k) ?? cells.set(k, []).get(k)).push([tri, o]); } } };
    d.scene.updateMatrixWorld(true);
    const walk = (o) => { if (skip.has(o) || !o.visible) return; if (o.isMesh && o.material.visible !== false && !(o.material.transparent && o.material.opacity === 0)) { if (o.isInstancedMesh) for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m); put(o, m.premultiply(o.matrixWorld)); } else put(o, o.matrixWorld); } o.children.forEach(walk); };
    walk(d.scene);
    // How near the nearest solid thing is to any of the points, up to one cell away.
    const near = (points) => { let best = [CELL, null]; for (const p of points) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) for (const [tri, o] of cells.get(key(p.x + i * CELL, p.y + j * CELL, p.z + k * CELL)) ?? []) { const l = tri.closestPointToPoint(p, w).distanceTo(p); if (l < best[0]) best = [l, o]; } return best; };
    // Whether the straight line from `a` to `b` goes through any of it.
    const ray = new T.Ray(), hit = new T.Vector3(), crosses = (a, b) => {
      const l = a.distanceTo(b); if (l < 1e-7) return null; ray.origin.copy(a); ray.direction.subVectors(b, a).divideScalar(l);
      for (let x = Math.floor(Math.min(a.x, b.x) / CELL); x <= Math.floor(Math.max(a.x, b.x) / CELL); x++) for (let y = Math.floor(Math.min(a.y, b.y) / CELL); y <= Math.floor(Math.max(a.y, b.y) / CELL); y++) for (let z = Math.floor(Math.min(a.z, b.z) / CELL); z <= Math.floor(Math.max(a.z, b.z) / CELL); z++) for (const [tri, o] of cells.get(key((x + 0.5) * CELL, (y + 0.5) * CELL, (z + 0.5) * CELL)) ?? []) if (ray.intersectTriangle(tri.a, tri.b, tri.c, false, hit) && hit.distanceTo(a) <= l) return o;
      return null;
    };
    return { near, crosses, count };
  };
};

async function open({ width = 1440, height = 900, touch = false } = {}) {
  const ctx = await browser.newContext(touch ? { viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width, height } });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 500)); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await page.goto(url);
  if (touch) { const b = page.getByRole('button', { name: '開始' }); await b.waitFor({ timeout: 120000 }); await b.tap(); }
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
  const G = (fn, arg) => page.evaluate(fn, arg), until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 60000 });
  await G(installSolids);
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
  // For parts that are about something else than running out of health.
  const heal = () => G(() => { window.__game.service.health = 100; });
  return { ctx, page, G, until, rest, state, settle, come, spawn, heal, cake, face, click, held, take, hits, last, struck, say, clean, shot };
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
    await P.spawn(o); await P.heal();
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
  await P.heal(); await P.state('leaving'); const speed = [];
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
    const m = new T.Matrix4(), skip = new Set([g.dyn, ...s.movable, ...s.bags.map((b) => b.group), g.steam.points]), { near, count } = window.__solids(skip, [-1.5, 0.79, -1.1], [1.3, 1.75, 0.5]);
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
      const n = t.landed.length; s.health = 100;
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

if (parts.includes('chase')) {
  // By mouse: what every kind of cake takes off, when the bar can be seen, and what happens at zero.
  const P = await open(), { page, G, until } = P;
  const now = () => G(() => { const s = window.__game.service, e = document.getElementById('hp'); return { health: s.health, bar: e.classList.contains('on'), wide: parseFloat(e.querySelector('.now').style.width), level: e.dataset.level, state: s.state, coins: s.store.coins, served: s.served, kind: s.kind }; });
  await P.come('cat'); ok(!(await now()).bar, 'nobody carries a health bar about for no reason');
  await P.spawn(CAKES.redbean); await P.take(); await P.rest(0.2); ok((await now()).bar && (await now()).wide === 100, 'with a cake in hand their health can be seen'); await P.shot('chase-full');
  await page.keyboard.press('Escape'); await until(() => window.__game.tray.length === 1 && !window.__game.tray[0].moving); ok(!(await now()).bar, 'and not once the cake is back');
  let n = 0, left = 100;
  const hit = async () => { await P.take(); await P.click(await P.face()); await P.struck(++n); };
  for (const [what, o, harm] of [['a whole cake', null, 34], ['a filled piece', { kind: 'open', flavor: 'redbean', fillingMl: 60 }, 20], ['a bare shell', { kind: 'shell' }, 17], ['a burnt cake', CAKES.burnt, 43], ['an undercooked cake', CAKES.raw, 34]]) {
    if (left <= harm) { await P.heal(); left = 100; }
    if (o) await P.spawn(o);
    await hit(); await P.rest(0.4); const s = await now(); left -= harm;
    ok(s.health === left && s.wide === left && s.bar && s.level === (left > 50 ? 'good' : left > 25 ? 'low' : 'last'), `${what} takes ${harm} (${JSON.stringify(s)})`);
    ok(s.state === 'waiting', `${what}: they stay`); await P.shot(`chase-${left}`);
  }
  const shown = await G(() => new Promise((done) => { const s = window.__game.service, out = [], look = () => { out.push([s.sore, document.getElementById('hp').classList.contains('on')]); if (s.sore > 3.4) done(out); else requestAnimationFrame(look); }; look(); }));
  ok(shown.every(([t, on]) => (t < 2.9 ? on : t > 3.1 ? !on : true)) && shown.some(([, on]) => on), `the bar stays for three seconds after a hit, and then goes (${JSON.stringify(shown.filter((_, i) => i % 10 === 0))})`);
  // Three cakes are enough, however good they are, and two never are.
  const count = await G((cakes) => { const s = window.__game.service, { state, health, rout, sore } = s, out = []; for (const list of cakes) { s.health = 100; s.rout = null; let n = 0; while (!s.rout) { s.struck(list[n % list.length], { closed: true, ml: 60 }); n++; } out.push(n); } Object.assign(s, { state, health, rout, sore }); s.verdict.quip(null); return out; }, [['redbean'], ['burnt'], ['custard', 'burnt'], ['raw'], ['empty'], ['mixed', 'lobster']]);
  ok(count.every((n) => n === 3), `three closed cakes and no fewer are too much for anybody (${count})`);
  await P.heal(); await P.spawn(CAKES.redbean, CAKES.custard, CAKES.redbean); for (const [k, rest] of [[1, 66], [2, 32]]) { await hit(); await P.rest(0.4); const s = await now(); ok(s.health === rest && s.state === 'waiting', `cake ${k} of three leaves ${rest} (${JSON.stringify(s)})`); }
  await G(() => { const s = window.__game.service, u = s.update.bind(s); window.__spray = { most: 0, gone: 0, geo: new Set() }; s.update = (dt) => { u(dt); const w = window.__spray, k = s.loot.bits.kinds.get('coin'); w.most = Math.max(w.most, k?.mesh.count ?? 0); if (k && !w.geo.has(k.mesh.geometry)) { w.geo.add(k.mesh.geometry); k.mesh.geometry.addEventListener('dispose', () => w.gone++); } }; });
  const before = await now(); await hit(); await P.state('dropping'); await P.rest(0.4); const said = await P.say(); await P.shot('chase-drop');
  ok(BEG.purse.some((l) => said.text.includes(l)) && said.fits, `with nothing left they beg (${said.text})`);
  ok(await G(() => !document.getElementById('ticket').classList.contains('on')), 'and the order goes with them');
  await until(() => document.querySelectorAll('.coin.fly').length > 1); await P.shot('chase-coins');
  await P.state('leaving'); await P.rest(0.7); const speed = await G(() => window.__game.service.guest.speed); ok(speed > 1.9, `they run (${speed.toFixed(2)} m/s)`);
  ok(!(await now()).bar, 'without a bar'); await P.state('away'); await until(() => !window.__game.service.loot.active && !window.__game.service.till.busy); const after = await now();
  ok(after.coins - before.coins === 24, `80 % of a price of 30 comes in, coin by coin (${after.coins - before.coins})`);
  ok(await G(() => document.querySelector('#purse b').textContent === String(window.__game.store.coins)) && await G(() => !document.querySelector('.coin.fly')), 'and the purse in the corner says so');
  ok(after.served === before.served, 'it does not count as a sale');
  const spray = await G(() => { const w = window.__spray, { loot } = window.__game.service; return { most: w.most, made: w.geo.size, gone: w.gone, left: loot.bits.items.length + loot.bits.kinds.size, there: !!loot.root.parent }; });
  ok(spray.most > 24 && spray.made === 1 && spray.gone === 1 && !spray.left && !spray.there, `coins fly off them, and nothing stays behind (${JSON.stringify(spray)})`);
  await P.state('coming'); const next = await now(); ok(next.kind !== 'cat' && next.health === 100, `somebody else comes, as usual (${JSON.stringify(next)})`);
  const heard = await G(() => window.__game.sound.stats.played); ok(['purse', 'coin', 'scurry'].every((k) => heard[k] > 0), `all of it is heard (${Object.keys(heard)})`);
  const tall = await G((lines) => { const v = window.__game.service.verdict, out = []; for (const l of lines) { v.quip(l); const p = v.el.querySelector('p'); if (p.offsetHeight > parseFloat(getComputedStyle(p).fontSize) * 2) out.push(l); } v.quip(null); return out; }, Object.values(BEG).flat().map((l) => '啾！' + l));
  ok(!tall.length, `everything they beg fits on one line (${tall})`);
  console.log(`chase: 5 kinds of hit, three cakes to the end, up to ${spray.most} coins off them, then "${said.text}" and ${after.coins - before.coins} coins`);
  await P.ctx.close();
}

if (parts.includes('chase')) {
  // The odd moments, stepped without drawing.
  const { ctx, G } = await open();
  const rows = await G(async ([cakes, prices]) => {
    const d = window.__dbg, g = window.__game, s = d.service, t = s.throws, T = d.THREE, DT = 1 / 60, rows = []; let from = '', purse = 0;
    s.pace = 1; g._updateFilling = () => {}; g.pointerSeen = true;
    const step = () => { g.tweens.update(DT); g.time += DT; if (s.state !== 'dropping') from = s.state; s.update(DT); }, run = (f, what) => { for (let i = 0; i < 6000 && !f(); i++) step(); if (!f()) throw new Error(`stuck at ${s.state}: ${what}`); };
    const drop = s.loot.drop.bind(s.loot); let drops = []; s.loot.drop = (guest, n, bag, ...more) => { purse = g.store.coins; drops.push({ n, bag: !!bag, holding: guest.holding, from, x: guest.group.position.x }); drop(guest, n, bag, ...more); };
    const lob = (o = cakes.redbean) => { d.spawnCake(o); const c = g.tray.at(-1); run(() => !c.moving, 'tray'); t.take(c); for (let i = 0; i < 12; i++) step(); const h = s.guest.headPoint(new T.Vector3()); h.project(d.camera); g.ndc.set(h.x, h.y); g.ray.setFromCamera(g.ndc, d.camera); const n = t.landed.length; t.fire(g.ray, null); run(() => t.landed.length > n, 'flight'); return t.landed.at(-1); };
    const come = async (kind, order = { lines: [{ flavor: 'redbean', n: 4 }], band: 'golden' }) => { if (s.guest) { if (!['leaving', 'dropping'].includes(s.state)) { s.guest.leave(); s._to('leaving'); } run(() => s.state === 'away' && !s.loot.active, 'away'); } run(() => !t.active, 'bits'); if (!s.animals.ready.has(kind)) await s.animals.now(kind); g.clearTray(); drops = []; s.setOrder({ ...order, kind }); run(() => s.state === 'coming', 'coming'); s.pause = 1e9; };
    const serve = (list) => { run(() => s.state === 'waiting', 'waiting'); for (const o of list) d.spawnCake(o); run(() => g.tray.every((c) => !c.moving), 'tray'); for (const c of [...g.tray]) s.put(c); run(() => s.canHand, 'bag'); s.handOver(); };
    // Follows them to the end: which way they go, how often they drop anything and what it brings.
    const end = (name, more = {}) => {
      const served = s.served, kind = s.kind, row = { name, back: 0, top: 0, wait: 0, ...more }; let was = null;
      for (let i = 0; i < 4000 && s.state !== 'away'; i++) { if (s.rout === 'due') row.wait += DT; if (s.state === 'leaving' && s.rout === 'on') { const { x } = s.guest.group.position; if (was !== null) row.back = Math.max(row.back, x - was); was = x; row.top = Math.max(row.top, s.guest.speed); } step(); }
      run(() => !s.loot.active && !s.till.busy, 'loot');
      Object.assign(row, { drops, earned: g.store.coins - purse, sale: s.served - served, state: s.state, next: s.nextKind !== kind, bags: s.bags.filter((b) => b.group.visible).length, given: !!s.given, ready: s.bagReady });
      rows.push(row); return row;
    };
    const last = () => { s.health = 1; };
    // Walking in: from the street, on the steps, and nearly there.
    for (const x of [-4.4, -3.2, -2.35, -1.95, -0.6]) { await come(x < -3 ? 'pig' : 'cat'); run(() => s.guest.group.position.x > x - 0.3, x); last(); lob(); end(`coming at ${x}`); }
    // The bag on its way; while they look into it; and after they have paid.
    await come('shiba'); serve([cakes.redbean]); last(); s.struck('redbean', { closed: true, ml: 60 }); end('the bag on its way', { was: 'taking' });
    await come('rabbit'); serve([cakes.redbean]); run(() => s.state === 'peeking', 'peeking'); last(); s.struck('redbean', { closed: true, ml: 60 }); end('looking into the bag');
    g.store.earn(500);
    for (const [name, list] of [['paid in full and a tip', Array(4).fill(cakes.redbean)], ['paid half', Array(4).fill({ flavor: 'redbean', fillingMl: 60, done: 1.8 })], ['paid back', Array(4).fill(cakes.taro)]]) { await come('koala'); serve(list); run(() => s.state === 'judging', 'judging'); const { paid } = s.result; last(); s.struck('redbean', { closed: true, ml: 60 }); const held = s.coins.inPaw; end(name, { paid, held }); }
    // On the way out, up to where the street ends.
    for (const x of [-0.3, -1.65, -2.1, -3.95, -4.4]) { await come('sheep'); run(() => s.state === 'waiting', 'waiting'); s.guest.leave(); s._to('leaving'); s.ticket.hide(); run(() => s.guest.group.position.x < x, x); last(); s.struck('redbean', { closed: true, ml: 60 }); end(`leaving at ${x}`); }
    // Hit again while they drop everything, and while they run.
    await come('penguin'); run(() => s.state === 'waiting', 'waiting'); last(); lob(); s.struck('lobster', { closed: true, ml: 60 }); run(() => s.state === 'dropping', 'dropping'); s.struck('mixed', { closed: true, ml: 60 }); run(() => s.state === 'leaving', 'leaving'); const more = lob(); end('hit again', { more: more.state, health: s.health });
    // Two animals in a row can still be served as ever.
    await come('cat'); serve(Array(4).fill(cakes.redbean)); purse = g.store.coins; end('served as ever');
    // Money going both ways at once: neither batch disturbs the other.
    const hand = (v) => v.set(0.05, 1.1, -0.6), landed = [0, 0, 0], sent = [], c = s.coins; let most = 0;
    c.fly(30, hand, () => landed[0]++); for (let i = 0; i < 40; i++) c.update(DT);
    c.fly(-18, hand, () => landed[1]++); c.spill(37, new T.Vector3(0.07, 0.86, -0.3), 0.1, (p, n) => sent.push(n));
    for (let i = 0; i < 400; i++) { c.update(DT); most = Math.max(most, c.mesh.count); }
    // Every order of one flavour, against everything a customer may have paid by then.
    const worth = [], was = [s.order, s.paid]; for (const [flavor, each] of Object.entries(prices)) for (let n = 1; n <= 6; n++) for (const share of [0, 0.5, 1, 1.3]) { const price = n * each; s.order = { lines: [{ flavor, n }], band: 'golden' }; s.paid = Math.round(price * share); worth.push({ flavor, n, price, paid: s.paid, left: s.left }); } [s.order, s.paid] = was;
    return { rows, worth, coins: { landed, sent, most, left: c.batches.length, shown: c.mesh.count } };
  }, [CAKES, CAKE_PRICE]);
  for (const r of rows.rows) console.log(`  ${r.name}: ${r.drops.map((d) => `${d.n} coins${d.bag ? ' and the bag' : ''} at ${d.x.toFixed(2)} from ${d.from}`).join('; ') || 'nothing dropped'} after ${r.wait.toFixed(2)} s, ${r.earned} earned, up to ${r.top.toFixed(2)} m/s`);
  const by = (name) => rows.rows.find((r) => r.name === name);
  for (const r of rows.rows.filter((r) => r.name !== 'served as ever')) {
    const all = `(${JSON.stringify(r)})`; ok(r.drops.length === 1, `${r.name}: drops everything once ${all}`);
    ok(r.earned === r.drops[0].n && r.earned === Math.max(0, 48 - Math.max(0, r.paid ?? 0)), `${r.name}: the coins are the price less what was paid ${all}`);
    ok(r.sale === 0 && r.state === 'away' && r.next, `${r.name}: no sale, and somebody else is next ${all}`);
    ok(r.back < 1e-6 && r.top > 1.5, `${r.name}: runs, and never back towards the stall ${all}`);
    ok(r.bags === 1 && r.ready && !r.given, `${r.name}: one bag is left, on the counter ${all}`);
    const { x } = r.drops[0]; ok(x > -1.63 || x < -2.7, `${r.name}: nothing is dropped on the steps ${all}`);
  }
  ok(by('the bag on its way').drops[0].bag && by('the bag on its way').drops[0].holding && by('the bag on its way').drops[0].from === 'peeking', `they wait for the bag before they drop it (${JSON.stringify(by('the bag on its way'))})`);
  ok(by('looking into the bag').drops[0].from === 'peeking', 'and never judge what they drop'); ok(['paid in full and a tip', 'paid half', 'paid back'].every((k) => by(k).held && by(k).drops[0].bag), 'money that is in a paw gets where it is going first');
  ok(by('paid in full and a tip').earned === 0 && by('paid half').earned === 18 && by('paid back').earned === 48, 'whoever has paid in full has only the bag to drop');
  // Chasing somebody off never brings more than serving them, whatever they ordered and have paid.
  const most = by('served as ever').earned; for (const r of rows.rows) ok(r.earned + Math.max(0, r.paid ?? 0) <= most, `${r.name}: worth no more than a sale, ${most} (${JSON.stringify(r)})`);
  ok(rows.worth.length > 200, 'every size of order'); for (const w of rows.worth) ok(w.paid + w.left <= Math.max(w.price, w.paid), `nobody is worth more chased off than served (${JSON.stringify(w)})`);
  ok(by('hit again').more === 'leaving' && by('hit again').health === 0, 'cakes thrown after somebody who runs hit, and change nothing');
  ok(!by('served as ever').drops.length && by('served as ever').earned === 78 && by('served as ever').sale === 1, `the next one pays as ever (${JSON.stringify(by('served as ever'))})`);
  const c = rows.coins; ok(c.landed[0] === 5 && c.landed[1] === 3 && c.sent.reduce((a, b) => a + b, 0) === 37 && c.most > 10 && !c.left && !c.shown, `three lots of coins at once all get there (${JSON.stringify(c)})`);
  await ctx.close();
}

if (parts.includes('chase')) {
  // Every animal, frame by frame: everything they drop and do against the glass, the stall and themselves.
  const { ctx, G } = await open();
  const rows = await G(async ([cakes, only]) => {
    const d = window.__dbg, g = window.__game, s = d.service, T = d.THREE, DT = 1 / 60, TOP = 1.18, NEAR = -0.396, FAR = -0.426, v = new T.Vector3(), w = new T.Vector3(), rows = [];
    s.pace = 1; g._updateFilling = () => {};
    const step = () => { g.tweens.update(DT); g.time += DT; s.update(DT); }, run = (f, what) => { for (let i = 0; i < 6000 && !f(); i++) step(); if (!f()) throw new Error(`stuck at ${s.state}: ${what}`); };
    const { near, crosses } = window.__solids(new Set([g.dyn, ...s.movable, ...s.bags.map((b) => b.group), g.steam.points]), [-4.8, -0.05, -2.2], [1.6, 1.5, 0.1]);
    const RIM = Array.from({ length: 12 }, (_, i) => [Math.cos(i / 6 * Math.PI) * 0.0135, 0, Math.sin(i / 6 * Math.PI) * 0.0135]), shot = new T.Raycaster(), cm = new T.Matrix4(), mid = new T.Vector3(), local = new T.Vector3();
    const under = (o, root) => { for (; o; o = o.parent) if (o === root) return true; return false; }, points = (root, every, fn) => root.traverse((o) => { if (!o.isMesh || !o.material.visible) return; const n = o.geometry.attributes.position.count; for (let k = 0; k < n; k += every) fn(o.getVertexPosition(k, v).applyMatrix4(o.matrixWorld), o, k); });
    for (const kind of only ?? [...s.kinds]) for (const [where, x, bag] of [['waiting', null, false], ['judging', null, true], ['judging', null, 'paid'], ['leaving', -0.25, true], ['leaving', -1.2, true], ['leaving', -1.2, 'paid'], ['leaving', -2.9, false], ['coming', -3.2, false]]) {
      await new Promise((r) => setTimeout(r));
      if (s.guest) run(() => s.state === 'away' && !s.loot.active, 'away'); if (!s.animals.ready.has(kind)) await s.animals.now(kind);
      s.setOrder({ kind, lines: [{ flavor: 'redbean', n: 4 }], band: 'golden' }); run(() => s.state === 'coming', 'coming'); s.pause = 1e9; const guest = s.guest, { group } = guest;
      if (where !== 'coming') run(() => s.state === 'waiting', 'waiting');
      if (bag) { g.clearTray(); for (let k = 0; k < 4; k++) d.spawnCake(bag === 'paid' ? cakes.redbean : { flavor: 'redbean', fillingMl: 60, done: 1.8 }); run(() => g.tray.every((c) => !c.moving), 'tray'); for (const c of [...g.tray]) s.put(c); run(() => s.canHand, 'bag'); s.handOver(); run(() => s.state === (where === 'judging' ? 'judging' : 'leaving'), where); if (where === 'judging') run(() => !s.coins.inPaw, 'paid'); } else if (where === 'leaving') { guest.leave(); s._to('leaving'); s.ticket.hide(); }
      if (x !== null) run(() => (where === 'coming' ? group.position.x > x : group.position.x < x), x);
      s.health = 1; s.struck('redbean', { closed: true, ml: 60 }); run(() => s.loot.active, 'dropping');
      const row = { kind, where: `${where}${x === null ? '' : ` at ${x}`}${bag === 'paid' ? ', paid in full' : ''}`, bag, purseless: !s.loot.drops[0].mesh, glass: Infinity, purse: Infinity, paper: Infinity, coin: Infinity, stall: Infinity, into: -1, bagIn: -1, slip: 0, way: 0, top: 0, rise: 0, drop: 0, sink: 0, frames: 0, high: 0, shed: 0, spray: Infinity, ground: 0, skin: -1, limb: 0, lasts: 0, hop: 0 };
      const been = new Map();
      let soles = new Map(), last = null, y = null; const purse = s.loot.drops[0].mesh, sack = bag ? s.loot.drops[0].bag.group : null, inv = new T.Matrix4(), low = (k, q, at) => { if (q < row[k]) { row[k] = q; row[`${k}At`] = `${at} ${s.state} ${s.t.toFixed(2)} s`; } }, high = (k, q, at) => { if (q > row[k]) { row[k] = q; row[`${k}At`] = `${at} ${s.state} ${s.t.toFixed(2)} s`; } };
      while (s.state !== 'away' || s.loot.active) {
        step(); row.frames++;
        // three bends a skin by a matrix that only updateMatrixWorld brings up to date.
        d.scene.updateMatrixWorld(true);
        const flying = purse?.parent && purse.visible && s.loot.drops[0]?.from, fell = sack && s.loot.drops[0]?.bag?.from && s.loot.drops[0].t - s.loot.drops[0].bag.at > 0.08;
        if (purse?.parent && purse.visible) { const pts = []; points(purse, 3, (p) => { if (p.y < TOP + 0.006) low('purse', Math.max(p.z - NEAR, FAR - p.z), 'purse'); pts.push(p.clone()); }); const t = s.loot.drops[0].t; if (flying && t < s.loot.drops[0].down - 0.03) low('stall', near(pts)[0], near(pts)[1]?.name || 'stall'); }
        if (sack && s.loot.drops.length) points(sack, 5, (p) => { if (p.y < TOP) low('paper', Math.max(p.z - NEAR, FAR - p.z), 'bag'); });
        const m = s.coins.mesh; for (let i = 0; i < m.count; i++) { m.getMatrixAt(i, inv); if (Math.hypot(...inv.elements.slice(0, 3)) < 0.1) continue; v.setFromMatrixPosition(inv); if (v.z < NEAR + 0.013 && v.z > FAR - 0.013) low('coin', v.y - TOP, 'coin'); }
        // The coins that fly off them: whole coins, as they are drawn, against glass, ground, stall and skin.
        const shower = s.loot.bits.kinds.get('coin')?.mesh, list = s.loot.bits.items.filter((b) => b.wait <= 0);
        if (shower) {
          row.shed = Math.max(row.shed, shower.count); row.lasts++;
          if (shower.count !== list.length) throw new Error('coins and what is drawn of them differ');
          for (let i = 0; i < shower.count; i++) {
            shower.getMatrixAt(i, cm); mid.setFromMatrixPosition(cm); const pts = RIM.map((p) => new T.Vector3(...p).applyMatrix4(cm)), old = been.get(list[i]), at = `coin at ${mid.toArray().map((q) => q.toFixed(3))}`;
            for (const p of pts) low('spray', FAR - p.z, at);
            const solid = pts.map((p) => crosses(mid, p)).find(Boolean) ?? (old && crosses(old, mid)); if (solid) { row.ground++; row.groundAt ??= `${at} ${s.state} ${s.t.toFixed(2)} s: ${solid.name || solid.parent?.name}`; }
            if (old) high('hop', old.distanceTo(mid), at); been.set(list[i], mid.clone());
            if (!s.guest) continue;
            for (const part of Object.values(guest.skin)) { const back = cm.clone().copy(part.mesh.matrixWorld).invert(), k = part.mesh.matrixWorld.getMaxScaleOnAxis(); for (const p of [mid, ...pts]) high('skin', part.depth(local.copy(p).applyMatrix4(back)) * k, at); }
            // Arms and legs as they are drawn: how far a rim reaches into one, and that no coin is inside.
            for (const [o, name] of [...guest.arms.map((a) => [a.o, 'arm']), ...guest.legs.map((l) => [l.o, 'foot'])]) {
              if (o.getWorldPosition(local).distanceTo(mid) > 0.32) continue;
              for (const p of pts) { shot.set(mid, local.subVectors(p, mid).normalize()); shot.far = mid.distanceTo(p); const [first] = shot.intersectObject(o, true); if (first) high('limb', shot.far - first.distance, `${name}, ${at}`); }
            }
          }
        }
        if (!s.guest) continue;
        const now = new Map(), bagInv = fell ? sack.matrixWorld.clone().invert() : null, purseInv = flying && s.loot.drops[0].t > 0.55 ? purse.matrixWorld.clone().invert() : null;
        points(group, 2, (p, o, k) => {
          if (sack && under(o, sack)) return;
          if (p.y < TOP && p.y > 0.8 && p.x > -0.93) low('glass', FAR - p.z, guest.arms.some((a) => under(o, a.o)) ? 'arm' : under(o, guest.head.o) ? 'head' : 'body');
          if (bagInv) { w.copy(p).applyMatrix4(bagInv); high('bagIn', Math.min(0.067 - Math.abs(w.x), 0.042 - Math.abs(w.z), 0.138 - w.y, w.y), guest.arms.some((a) => under(o, a.o)) ? 'arm' : under(o, guest.head.o) ? 'head' : guest.legs.some((l) => under(o, l.o)) ? 'leg' : 'body'); }
          if (purseInv) { w.copy(p).applyMatrix4(purseInv); high('into', (1 - Math.hypot(w.x / 0.052, (w.y - 0.04) / 0.046, w.z / 0.035)) * 0.035, guest.arms.some((a) => under(o, a.o)) ? 'arm' : under(o, guest.head.o) ? 'head' : 'body'); }
          if (guest.legs.some((l) => under(o, l.o))) { if (!guest.air) high('sink', guest.floor - p.y, 'foot'); if (!guest.air && p.y < guest.floor + 0.0015) now.set(o.uuid + k, p.clone()); }
        });
        // What touches the ground now and did a moment ago has not moved.
        for (const leg of guest.legs) { let least = Infinity; leg.o.traverse((o) => { for (const [k, p] of now) if (k.startsWith(o.uuid) && soles.has(k)) least = Math.min(least, Math.hypot(p.x - soles.get(k).x, p.z - soles.get(k).z)); }); if (least < Infinity) { row.slip += least; row.stood = (row.stood ?? 0) + 1; } }
        soles = now; const at = group.position; if (last) row.way += Math.hypot(at.x - last.x, at.z - last.z); last = at.clone(); row.top = Math.max(row.top, guest.speed);
        if (y !== null) { high('rise', (at.y - y) / DT, 'up'); high('drop', (y - at.y) / DT, 'down'); } y = at.y;
      }
      rows.push(row);
    }
    return rows;
  }, [CAKES, process.env.KINDS?.split(',') ?? null]);
  const mm = (x) => (x * 1000).toFixed(0), low = (k, s = 1) => rows.reduce((a, b) => (b[k] * s < a[k] * s ? b : a)), say = (k, s) => { const r = low(k, s); return `${mm(r[k])} (${r.kind}, ${r.where}, ${r[`${k}At`]})`; };
  console.log(`escapes: ${rows.length}, ${rows.reduce((n, r) => n + r.frames, 0)} frames. In mm from the glass: animals ${say('glass')}, purse ${say('purse')}, bag ${say('paper')}, coins over it ${say('coin')}; purse ${say('stall')} from the stall and ${say('into', -1)} into a body, bag ${say('bagIn', -1)}; feet slide ${mm(Math.max(...rows.map((r) => r.slip / r.way / 2)))} a metre and sink ${say('sink', -1)}; up to ${Math.max(...rows.map((r) => r.shed))} coins fly off, ${say('spray')} from the glass, ${say('skin', -1)} into a skin and ${mm(low('limb', -1).limb)} into a limb, for ${(low('lasts', -1).lasts / 60).toFixed(1)} s; ${Math.min(...rows.map((r) => r.top)).toFixed(2)} m/s at least; up ${low('rise', -1).rise.toFixed(1)} and down ${low('drop', -1).drop.toFixed(1)} m/s at most`);
  for (const r of rows) {
    const who = `${r.kind}, ${r.where}`, all = `(${JSON.stringify(r)})`;
    ok(r.purseless === (r.bag === 'paid'), `${who}: a purse, unless there is nothing left to put in it ${all}`);
    ok(r.glass > 0 && r.purse > 0 && r.paper > 0 && r.coin > 0, `${who}: nothing goes through the glass ${all}`);
    ok(r.stall > 0.004, `${who}: the purse clears everything on the stall ${all}`);
    ok(r.into < 0.006 && r.bagIn < 0.012, `${who}: nor does it or the bag go through anybody ${all}`);
    ok(r.stood > 10 && r.slip / r.way / 2 < 0.03 && r.sink < 0.004, `${who}: running feet stand still, on the ground ${all}`);
    ok(r.top > 2 && r.rise < 1.6 && r.drop < 4, `${who}: fast, and without a jolt ${all}`);
    ok(r.bag === 'paid' ? r.shed === 0 : r.shed > 24 && r.lasts > 120 && r.lasts < 270, `${who}: coins fly off whoever has any left, and are gone within four seconds ${all}`);
    ok(r.spray > 0 && !r.ground && r.skin < 0.001 && r.limb < 0.001, `${who}: none goes through glass, ground, stall or anybody ${all}`);
    ok(r.hop < 0.25, `${who}: nor does any jump about ${all}`);
  }
  await ctx.close();
}

if (parts.includes('chase')) for (const [name, o] of [['1440x900', {}], ['1280x720', { width: 1280, height: 720 }], ['upright', { width: 390, height: 844, touch: true }], ['small', { width: 390, height: 664, touch: true }], ['sideways', { width: 844, height: 390, touch: true }]]) {
  // The bar for every animal from the street to the glass and back: clear of face, order, balloon and buttons.
  const { ctx, page, G } = await open(o);
  const rows = await G(async ([cakes, only]) => {
    const d = window.__dbg, g = window.__game, s = d.service, t = s.throws, T = d.THREE, DT = 1 / 30, v = new T.Vector3(), rows = [], { camera: cam, rig } = d;
    s.pace = 1; g._updateFilling = () => {};
    const step = () => { rig.update(DT); g.tweens.update(DT); g.time += DT; g.touch?.update(); s.update(DT); cam.updateMatrixWorld(); }, run = (f, what) => { for (let i = 0; i < 6000 && !f(); i++) step(); if (!f()) throw new Error(`stuck at ${s.state}: ${what}`); };
    const rect = (e) => { const r = e.getBoundingClientRect(); return { x0: r.left, x1: r.right, y0: r.top, y1: r.bottom }; }, apart = (a, b) => Math.max(a.x0 - b.x1, b.x0 - a.x1, a.y0 - b.y1, b.y0 - a.y1), hp = document.getElementById('hp');
    if (g.touch) { g.touch.show('guest'); for (let i = 0; i < 90; i++) step(); }
    for (const kind of only ?? [...s.kinds]) {
      await new Promise((r) => setTimeout(r));
      if (s.guest) run(() => s.state === 'away' && !s.loot.active, 'away'); if (!s.animals.ready.has(kind)) await s.animals.now(kind);
      s.setOrder({ kind, lines: [{ flavor: 'redbean', n: 2 }, { flavor: 'custard', n: 2 }, { flavor: 'taro', n: 1 }], band: 'golden' }); run(() => s.state === 'coming', 'coming'); s.pause = 1e9;
      const row = { kind, face: Infinity, ticket: Infinity, say: Infinity, buttons: Infinity, seen: 0, hidden: 0, off: 0 }, p = s.guest.model.parts, least = (k, x) => { if (x < row[k]) { row[k] = x; row[`${k}At`] = `${s.state} ${s.t.toFixed(2)} s at ${s.guest.group.position.x.toFixed(2)}`; } };
      const look = () => {
        s.draw(); if (g.touch) g.touch.draw(); s.guest.group.updateMatrixWorld(true);
        const f = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity }; for (const root of [...p.face.eyes, ...Object.values(p.face.mouths)]) root.traverseVisible((o) => { const q = o.isMesh && o.geometry.attributes.position; for (let i = 0; q && i < q.count; i += 2) { v.fromBufferAttribute(q, i).applyMatrix4(o.matrixWorld).project(cam); const x = (v.x + 1) / 2 * innerWidth, y = (1 - v.y) / 2 * innerHeight; f.x0 = Math.min(f.x0, x); f.x1 = Math.max(f.x1, x); f.y0 = Math.min(f.y0, y); f.y1 = Math.max(f.y1, y); } });
        const h = s.guest.headPoint(new T.Vector3()).project(cam), inside = Math.abs(h.x) < 0.98 && Math.abs(h.y) < 0.98, on = hp.classList.contains('on');
        if (!on) { if (inside) row.hidden++; return; } row.seen++;
        const b = rect(hp); if (b.x0 < 0 || b.x1 > innerWidth || b.y0 < 0 || b.y1 > innerHeight) row.off++;
        least('face', apart(b, f)); for (const id of ['ticket', 'say']) { const e = document.getElementById(id); if (e.classList.contains('on')) least(id, apart(b, rect(e))); }
        for (const e of document.querySelectorAll('#hud button')) if (e.offsetParent) least('buttons', apart(b, rect(e)));
      };
      const hold = () => { g.clearTray(); d.spawnCake(cakes.redbean); run(() => !g.tray[0].moving, 'tray'); t.take(g.tray[0]); };
      hold(); let n = 0; const cry = () => { if (n++ % 90 === 20) s.verdict.quip('嘎！膨…膨起來了！'); };
      while (s.state !== 'waiting' || s.t < 1.5) { step(); cry(); look(); }
      g.selectTool(null); for (const o of [cakes.redbean, cakes.custard, cakes.taro]) d.spawnCake(o); run(() => g.tray.every((c) => !c.moving), 'tray'); for (const c of [...g.tray]) s.put(c); run(() => s.canHand, 'bag'); s.handOver(); hold();
      while (s.state !== 'leaving' || s.guest.group.position.x > -2.2) { step(); cry(); look(); }
      g.selectTool(null); for (let i = 0; i < 40; i++) step(); rows.push(row);
    }
    return rows;
  }, [CAKES, process.env.KINDS?.split(',') ?? null]);
  const low = (k) => { const r = rows.reduce((a, b) => (b[k] < a[k] ? b : a)); return `${r[k].toFixed(0)} px (${r.kind}, ${r[`${k}At`]})`; };
  console.log(`bar on ${name}: at least ${low('face')} from the face, ${low('ticket')} from the order, ${low('say')} from the balloon${o.touch ? `, ${low('buttons')} from the buttons` : ''}`);
  for (const r of rows) { const all = `(${JSON.stringify(r)})`; ok(r.seen > 60 && !r.hidden && !r.off, `${name}, ${r.kind}: the bar is there, and on the screen, whenever the head is ${all}`); ok(r.face > 2 && r.ticket > 2 && r.say > 2 && r.buttons > 2, `${name}, ${r.kind}: it covers neither face, order, balloon nor button ${all}`); }
  await ctx.close();
}

if (parts.includes('chase')) for (const [name, o] of [['1440x900', {}], ['upright', { width: 390, height: 844, touch: true }], ['sideways', { width: 844, height: 390, touch: true }]]) {
  // The coins that fly off every animal: plain to see, not in front of the face, and cheap.
  const { ctx, G } = await open(o);
  const rows = await G(async (only) => {
    const d = window.__dbg, g = window.__game, s = d.service, T = d.THREE, DT = 1 / 60, rows = [], { camera: cam, rig } = d, m = new T.Matrix4(), p = new T.Vector3(), q = new T.Vector3(), a = new T.Vector3(), b = new T.Vector3(), inv = new T.Matrix4();
    s.pace = 1; g._updateFilling = () => {};
    const step = () => { rig.update(DT); g.tweens.update(DT); g.time += DT; g.touch?.update(); s.update(DT); cam.updateMatrixWorld(); }, run = (f, what) => { for (let i = 0; i < 6000 && !f(); i++) step(); if (!f()) throw new Error(`stuck at ${s.state}: ${what}`); };
    if (g.touch) { g.touch.show('guest'); for (let i = 0; i < 90; i++) step(); }
    const upd = s.loot.update.bind(s.loot); let costs = []; s.loot.update = (dt) => { const t = performance.now(); upd(dt); if (s.loot.bits.busy) costs.push(performance.now() - t); };
    for (const kind of only ?? [...s.kinds]) {
      await new Promise((r) => setTimeout(r)); costs = [];
      if (s.guest) run(() => s.state === 'away' && !s.loot.active, 'away'); if (!s.animals.ready.has(kind)) await s.animals.now(kind);
      s.setOrder({ kind, lines: [{ flavor: 'redbean', n: 4 }], band: 'golden' }); run(() => s.state === 'waiting', 'waiting'); s.pause = 1e9;
      s.health = 1; s.struck('redbean', { closed: true, ml: 60 }); run(() => s.loot.active, 'dropping');
      const row = { kind, seen: 0, long: 0, face: 0 }, skins = Object.values(s.guest.skin);
      while (s.state === 'dropping') {
        step(); const shower = s.loot.bits.kinds.get('coin')?.mesh; let seen = 0, over = 0; if (!shower) continue;
        const h = s.guest.headPoint(new T.Vector3()), far = h.distanceTo(cam.position), size = s.guest.wide * 0.5, face = h.clone().project(cam), edge = q.copy(h).add(p.set(size, 0, 0)).project(cam).x - face.x;
        for (let i = 0; i < shower.count; i++) {
          shower.getMatrixAt(i, m); p.setFromMatrixPosition(m); const l = p.distanceTo(cam.position); q.copy(p).project(cam);
          if (Math.abs(q.x) > 0.97 || Math.abs(q.y) > 0.97) continue;
          if (skins.some((k) => { inv.copy(k.mesh.matrixWorld).invert(); const hit = k.meet(a.copy(cam.position).applyMatrix4(inv), b.subVectors(p, cam.position).normalize().transformDirection(inv), new T.Vector3(), null); return hit && k.mesh.localToWorld(hit).distanceTo(cam.position) < l; })) continue;
          seen++; if (l < far && Math.hypot(q.x - face.x, (q.y - face.y) / cam.aspect) < edge) over++;
        }
        row.seen = Math.max(row.seen, seen); if (seen >= 6) row.long += DT; row.face = Math.max(row.face, over);
      }
      run(() => !s.loot.active, 'loot'); costs.sort((x, y) => x - y); row.cost = costs[costs.length >> 1]; row.worst = costs[Math.floor(costs.length * 0.99)]; rows.push(row);
    }
    return rows;
  }, process.env.KINDS?.split(',') ?? null);
  console.log(`coins on ${name}: ${rows.map((r) => `${r.kind} ${r.seen}, six or more for ${r.long.toFixed(1)} s, ${r.face} before the face`).join('; ')}; ${Math.max(...rows.map((r) => r.cost)).toFixed(2)} ms a frame, 99 %: ${Math.max(...rows.map((r) => r.worst)).toFixed(2)}`);
  for (const r of rows) ok(r.seen >= 10 && r.long > 0.4 && r.face <= 3, `${name}, ${r.kind}: plenty of coins can be seen, and the face as well (${JSON.stringify(r)})`);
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
