// Checks the view keys, the cursor over each kind of clickable thing, the prompt bar in
// every state and the scoop badge, using real keyboard and mouse input.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { choose } from './measure.mjs';

const prefix = process.argv[2] ?? 'shots/ui';
const url = process.env.URL ?? 'http://127.0.0.1:5183/?shot=1';
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 500)); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
await page.route('**/@vite/client', (r) => r.fulfill({ contentType: 'application/javascript', body: 'export const createHotContext = () => ({ accept() {}, dispose() {}, prune() {}, on() {}, off() {}, invalidate() {}, send() {} }); export const updateStyle = () => {}; export const removeStyle = () => {}; export const injectQuery = (u) => u;' }));
await page.goto(url);
await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
await page.waitForTimeout(2500);

const G = (fn, arg) => page.evaluate(fn, arg);
const rig = () => G(() => { const r = window.__dbg.rig; return { az: r.goal.az, el: r.goal.el, px: r.panGoal.x, pz: r.panGoal.z }; });
const cursor = () => G(() => getComputedStyle(document.getElementById('c')).cursor);
const bar = () => G(() => ({ text: [...document.querySelectorAll('#prompts .p')].map((p) => `[${[...p.querySelectorAll('kbd')].map((k) => k.textContent).join(' ')}] ${p.querySelector('em').textContent}`).join('  '), glyphs: document.querySelectorAll('#prompts svg').length, labels: [...document.querySelectorAll('#prompts em')].map((e) => e.textContent) }));
const badge = () => G(() => { const b = document.getElementById('badge'); return { on: b.classList.contains('on'), text: b.textContent, opacity: +getComputedStyle(b).opacity }; });
const at = (x, y, z) => G(([x, y, z]) => window.__game.worldScreen(x, y, z), [x, y, z]);
const hover = async (p) => { await page.mouse.move(p.x, p.y, { steps: 8 }); await page.waitForTimeout(250); };
const click = async (p) => { await hover(p); await page.mouse.down(); await page.waitForTimeout(60); await page.mouse.up(); await page.waitForTimeout(700); };
// Holds keys for a span of game time, so the amount turned does not depend on the frame rate.
const hold = async (keys, ms = 500) => {
  for (const k of keys) await page.keyboard.down(k);
  const t0 = await G(() => window.__game.time);
  await page.waitForFunction(([t0, s]) => window.__game.time - t0 >= s, [t0, ms / 1000]);
  for (const k of [...keys].reverse()) await page.keyboard.up(k);
  await page.waitForTimeout(150);
};
// Turns the view by dragging with the right button.
const orbit = async (az, el) => {
  await page.mouse.move(720, 300); await page.mouse.down({ button: 'right' });
  await page.mouse.move(720 - az / 0.0055, 300 + el / 0.0055, { steps: 12 }); await page.mouse.up({ button: 'right' });
};
let checks = 0;
const ok = (cond, label) => { checks++; assert.ok(cond, label); };

ok(await G(() => !document.documentElement.classList.contains('touch') && !document.getElementById('hud')) && !(await page.locator('#start').isVisible()), 'a computer goes straight into the game, without the phone buttons');

// ---- view keys ----
const slide = {};
for (const k of ['w', 's', 'a', 'd', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
  await page.keyboard.press('r'); await page.waitForTimeout(200);
  const a = await rig(); await hold([k]); const b = await rig();
  slide[k] = { daz: +(b.az - a.az).toFixed(3), del: +(b.el - a.el).toFixed(3), dx: +(b.px - a.px).toFixed(3), dz: +(b.pz - a.pz).toFixed(3) };
}
console.log('slide', JSON.stringify(slide));
for (const [k, arrow, axis, sign] of [['w', 'ArrowUp', 'dz', -1], ['s', 'ArrowDown', 'dz', 1], ['a', 'ArrowLeft', 'dx', -1], ['d', 'ArrowRight', 'dx', 1]]) {
  const other = axis === 'dx' ? 'dz' : 'dx';
  for (const key of [k, arrow]) ok(slide[key][axis] * sign > 0.1 && slide[key][other] === 0 && slide[key].daz === 0 && slide[key].del === 0, `${key} moves the camera and keeps its angle: ${JSON.stringify(slide[key])}`);
}
await page.keyboard.press('r'); await page.waitForTimeout(200);
const facing = await rig(); await orbit(Math.PI / 2, 0); const side = await rig();
ok(Math.abs(side.az - facing.az - Math.PI / 2) < 0.05 && side.px === 0 && side.pz === 0, 'dragging turns the view and leaves the camera where it is');
await page.waitForTimeout(1500);
{ const a = await rig(); await hold(['w']); const b = await rig(); ok(b.px - a.px < -0.1 && Math.abs(b.pz - a.pz) < 0.04, 'W goes the way the camera faces, also from the side'); }
await page.keyboard.press('r'); await page.waitForTimeout(1200);

// ---- cursor ----
const seen = {};
const expectCursor = async (label, p, want) => { await hover(p); const c = await cursor(); seen[label] = c; ok(c === want, `cursor over ${label}: ${c}, expected ${want}`); };
const spots = await G(() => { const g = window.__game, T = window.__dbg.THREE, o = {}; for (const m of g.proxies) if (m.userData.tool !== 'fill') o[m.userData.tool] = m.position.toArray(); o.pans = g.pans.map((p) => p.getWorldPosition(new T.Vector3()).toArray()); o.plate = [g.gc.x, g.plateY, g.gc.z]; return o; });
await expectCursor('grill plate, no tool', await at(...spots.plate), 'default');
await expectCursor('street', { x: 40, y: 300 }, 'default');
for (const t of ['oil', 'batter', 'pick']) await expectCursor(`${t} on the counter`, await at(...spots[t]), 'grab');
for (let i = 0; i < 6; i++) await expectCursor(`filling pan ${i}`, await at(spots.pans[i][0], spots.pans[i][1] - 0.02, spots.pans[i][2]), 'grab');
// The tubs for flavours nobody has bought are not there: not drawn, not clicked, not in the way of
// anything that falls.
const hidden = (await G(() => window.__game.pans.map((p, i) => [p.visible, i]))).filter(([v]) => !v).map(([, i]) => i);
ok(hidden.length === 4 && await G(() => !window.__dbg.scene.getObjectByName('more-tubs').visible), `the four tubs of the shop are away (${hidden})`);
for (const i of hidden) await expectCursor(`where tub ${i} would be`, await at(spots.pans[i][0], spots.pans[i][1] - 0.02, spots.pans[i][2]), 'default');
await expectCursor('gap between counter and street', { x: 1400, y: 40 }, 'default');
console.log('cursor', JSON.stringify(seen));

// ---- prompt bar and badge ----
const states = {};
const record = async (label) => { const b = await bar(); states[label] = b.text; ok(b.glyphs === 0, `no mouse glyph in "${label}"`); ok(b.labels.every((t) => [...t].length >= 2 && [...t].length <= 5), `labels are 2-5 characters in "${label}": ${b.labels}`); ok(!/點|拖|按|滾輪|放開/.test(b.text), `no mouse wording in "${label}"`); };
await hover(await at(...spots.plate));
await record('no tool');
ok(!(await badge()).on, 'no badge outside the scoop view');
for (const [key, label] of [['1', 'oil brush'], ['2', 'batter pot'], ['3', 'pick']]) {
  await page.keyboard.press(key); await page.waitForTimeout(300);
  await record(label);
  ok(await cursor() === 'none', `the ${label} itself is the cursor`);
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
}
await hold(['d'], 300); await record('no tool, view turned'); await page.keyboard.press('r'); await page.waitForTimeout(1200);
await click(await at(spots.pans[1][0], spots.pans[1][1] - 0.02, spots.pans[1][2]));
await page.waitForTimeout(900);
await record('scoop view, empty spoon');
let b = await badge(); console.log('badge', JSON.stringify(b));
ok(b.on && b.opacity > 0.9 && b.text === '長按拖曳挖餡', 'badge shown in the scoop view');
ok(await cursor() === 'none', 'the spoon is the cursor in the scoop view');
await page.screenshot({ path: `${prefix}-badge.png` });
const pan1 = spots.pans[1];
let p = await at(pan1[0] - 0.03, pan1[1] - 0.02, pan1[2]); await page.mouse.move(p.x, p.y, { steps: 5 }); await page.mouse.down();
p = await at(pan1[0] + 0.03, pan1[1] - 0.02, pan1[2]); await page.mouse.move(p.x, p.y, { steps: 14 }); await page.waitForTimeout(150);
await record('scoop view, scraping');
ok((await badge()).on, 'badge stays while scraping');
await page.mouse.up(); await page.waitForTimeout(1500);
await record('spoon loaded, back at the grill');
b = await badge();
ok(!b.on && b.opacity < 0.05, 'badge gone after leaving the scoop view');
ok((await G(() => window.__game.spoon.ml)) > 1, 'spoon carries filling');
await page.screenshot({ path: `${prefix}-loaded.png` });
await page.keyboard.press('Escape'); await page.waitForTimeout(500);
await click(await at(spots.pans[1][0], spots.pans[1][1] - 0.02, spots.pans[1][2])); await page.waitForTimeout(600);
await page.keyboard.press('Escape'); await page.waitForTimeout(600);
ok(!(await badge()).on && (await G(() => window.__game.tool)) === null, 'Esc leaves the scoop view and removes the badge');

// ---- pressing before the view has got to the tub ----
for (const i of [0, 5]) {
  const [x, y, z] = spots.pans[i], tub = await at(x, y - 0.02, z), dig = () => G(() => { const g = window.__game; return { mode: g.mode, digs: g.scraping, there: !g.arriving }; });
  await hover(tub); await page.mouse.down(); await page.mouse.up();
  await page.waitForFunction(() => { const g = window.__game; if (g.mode !== 'scoop') return false; g._scoopFrame(); return !g._overPan(); });
  const early = await dig(); await page.mouse.down(); const now = await dig();
  ok(!early.there && now.mode === 'scoop' && !now.digs, `tub ${i}: a press while it slides away does not leave (${JSON.stringify([early, now])})`);
  await page.waitForFunction(() => !window.__game.arriving); await page.waitForTimeout(200);
  ok((await dig()).mode === 'scoop', `tub ${i}: nor does holding on until the view is there`);
  const to = await at(x, y - 0.02, z); await page.mouse.move(to.x, to.y, { steps: 6 }); await page.waitForFunction(() => window.__game.scraping);
  await page.mouse.up(); ok(!(await dig()).digs, `tub ${i}: digging starts over the filling and ends with the press`);
  // A filled spoon goes back by itself.
  await page.waitForFunction(() => { const g = window.__game; return g.leave <= 0 || g.mode === 'grill'; }); await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await page.waitForFunction(() => window.__game.mode === 'grill' && !window.__game.tool && window.__dbg.rig.settled);
  await hover(tub); await page.mouse.down(); await page.mouse.up(); await page.waitForFunction(() => { const g = window.__game; return g.mode === 'scoop' && !g.arriving; });
  ok(await G(() => { const g = window.__game; g._scoopFrame(); return !g._overPan(); }), `tub ${i}: the pointer is beside it by then`);
  await page.mouse.down(); await page.mouse.up(); ok((await dig()).mode === 'grill', `tub ${i}: and now a click there leaves as ever`);
  await page.waitForTimeout(900);
}
await page.waitForTimeout(900);
// Far more than the bowl holds: still digging, and never told to stop.
await click(await at(pan1[0], pan1[1] - 0.02, pan1[2])); await page.waitForTimeout(900);
const loads = [];
p = await at(pan1[0] - 0.04, pan1[1] - 0.02, pan1[2] - 0.04); await page.mouse.move(p.x, p.y, { steps: 5 }); await page.mouse.down();
for (let k = 0; k < 8; k++) {
  p = await at(pan1[0] + (k % 2 ? -0.045 : 0.045), pan1[1] - 0.02, pan1[2] - 0.04 + 0.02 * (k % 5)); await page.mouse.move(p.x, p.y, { steps: 14 });
  loads.push(await G(() => { const g = window.__game; return +(g.spoon.ml + g.drops.fallen).toFixed(1); }));
  const now = await badge(); ok(now.on && now.text === '長按拖曳挖餡', `badge says the same with ${loads.at(-1)} ml dug`);
}
console.log('dug so far (ml)', loads.join(' '));
ok(loads.every((v, i) => i === 0 || v > loads[i - 1]), 'every stroke brings up more filling');
ok(loads.at(-1) > 200 && await G(() => window.__game.drops.fallen) > 10, 'an overloaded spoon sheds filling');
await record('scoop view, overloaded');
await page.screenshot({ path: `${prefix}-overloaded.png` });
await page.mouse.up(); await page.waitForTimeout(400); await page.keyboard.press('Escape'); await page.waitForTimeout(900);
// Whatever lies on the plate can be picked up, however little of a cake it is.
for (const o of [{ kind: 'whole', fillingMl: 40 }, { kind: 'whole', fillingMl: 0 }, { kind: 'open', fillingMl: 60 }, { kind: 'shell' }, { kind: 'filling', flavor: 'taro', fillingMl: 50 }]) {
  const i = await G((o) => window.__dbg.spawnCake(o), o); await page.waitForFunction((i) => !window.__game.tray[i].moving, i); await page.waitForTimeout(200);
  const c = await G((i) => { const c = window.__game.tray[i]; return [c.x, c.y + c.h * 0.5, c.z]; }, i);
  await expectCursor(`${o.kind} with ${o.fillingMl ?? 0} ml on the plate`, await at(...c), 'grab');
}
await G(() => window.__game.clearTray()); await page.waitForTimeout(900);

// ---- what a click on a crowded plate takes ----
// Heaps in front of low pieces: the piece drawn under the pointer is the one that is taken.
await G(() => { for (const [kind, flavor, fillingMl] of [['open', 'custard', 320], ['whole', 'redbean', 60], ['shell'], ['whole', 'custard', 180], ['shell'], ['filling', 'taro', 60], ['open', 'peanut', 320], ['whole', 'custard', 60], ['open', 'radish', 250], ['shell'], ['whole', 'taro', 40], ['filling', 'redbean', 30], ['open', 'chocolate', 300], ['shell'], ['whole', 'redbean', 60]]) window.__dbg.spawnCake({ kind, flavor, fillingMl }); });
await page.waitForFunction(() => window.__game.tray.length === 15 && window.__game.tray.every((c) => !c.moving)); await page.keyboard.press('r'); await page.waitForTimeout(1500);
const crowd = await G(() => {
  const g = window.__game, T = window.__dbg.THREE, W = innerWidth, H = innerHeight, at = g.tray.map((c) => g.worldScreen(c.x, c.y, c.z)), per = g.tray.map(() => ({ seen: 0, wrong: 0 })), spots = [];
  const owner = (o) => { while (o && !o.userData.trayItem) o = o.parent; return g.tray.indexOf(o?.userData.trayItem); };
  let near = 0;
  for (let x = Math.min(...at.map((p) => p.x)) - 40; x < Math.max(...at.map((p) => p.x)) + 40; x += 5) for (let y = Math.min(...at.map((p) => p.y)) - 70; y < Math.max(...at.map((p) => p.y)) + 30; y += 5) {
    g.ray.setFromCamera(new T.Vector2(x / W * 2 - 1, 1 - y / H * 2), g.camera);
    const hits = g.ray.intersectObjects(g.tray.map((c) => c.group), true), pick = g.tray.indexOf(g._pickCake());
    if (!hits.length) { if (pick >= 0) near++; continue; }
    const i = owner(hits[0].object); per[i].seen++;
    if (pick !== i) per[i].wrong++;
    // Where the round outline of a heap nearer the camera covers this piece without hiding it.
    const c = g.tray[i], front = g.tray.some((f) => { if (f === c || f.h < c.h + 0.015) return false; const o = g.ray.ray.origin, d = g.ray.ray.direction; for (let y0 = f.y; y0 < f.y + f.h; y0 += 0.004) { const t = (y0 - o.y) / d.y; if (t < hits[0].distance && Math.hypot(o.x + d.x * t - f.x, o.z + d.z * t - f.z) < f.r) return true; } return false; });
    if (front) spots.push({ x, y, i });
  }
  return { per, near, spots };
});
const wrong = crowd.per.map((p) => p.wrong / Math.max(1, p.seen));
console.log(`crowded plate: share of each piece's visible area that takes another one: ${wrong.map((w) => (w * 100).toFixed(0)).join(' ')} %; ${crowd.near} near misses still take something`);
ok(wrong.every((w) => w === 0), `the piece drawn under the pointer is taken (${wrong.map((w) => w.toFixed(2))})`);
ok(crowd.near > 0, 'a near miss beside a piece still counts');
ok(crowd.spots.length > 3, 'the plate is crowded enough to tell');
{
  const spot = crowd.spots[crowd.spots.length >> 1];
  await expectCursor('a low piece behind a heap', spot, 'grab');
  await G((i) => { window.__wanted = window.__game.tray[i]; }, spot.i);
  await page.mouse.down(); await page.waitForTimeout(60); await page.mouse.up(); await page.waitForTimeout(300); await choose(page, '放到砧板'); await page.waitForTimeout(1400);
  ok(await G(() => window.__game.cutting.item?.cake === window.__wanted), 'clicking a low piece behind a heap brings that piece to the board');
  await page.screenshot({ path: `${prefix}-picked-behind-a-heap.png` });
}

// ---- prompts while the knife cuts ----
{
  await page.keyboard.press('4'); await page.waitForTimeout(500);
  await record('knife in hand');
  const c = await G(() => window.__game.cutting.cakeScreen()); await page.mouse.move(c.x, c.y, { steps: 8 }); await page.waitForTimeout(500);
  await page.mouse.down(); await page.waitForTimeout(60); await page.mouse.up(); await page.waitForTimeout(500);
  ok(await G(() => window.__game.cutting.knifeState === 'busy'), 'the knife is cutting');
  await record('while cutting'); ok(!/Esc/.test((await bar()).text), 'no Esc prompt while Esc does nothing');
  await page.keyboard.press('1'); await page.waitForTimeout(250);
  ok(await G(() => window.__game.cutting.knifeState === 'busy' && window.__game.tool === 'oil'), 'a tool picked up during the cut');
  await record('while cutting, brush picked up'); ok(!/Esc/.test((await bar()).text), 'no Esc prompt while cutting with a tool in hand');
  await page.waitForFunction(() => window.__game.cutting.knifeState === 'rest'); await page.waitForTimeout(400);
  await record('after the cut, brush in hand'); ok((await bar()).text.match(/Esc/g)?.length === 1, 'one Esc prompt once it works again');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300); ok(await G(() => window.__game.tool === null), 'and Esc puts the brush down');
}
await G(() => { window.__game.cutting.clear(); window.__game.clearTray(); }); await page.waitForTimeout(1200);

// ---- filling that falls on finished cakes ----
{
  await G(() => { for (let k = 0; k < 8; k++) window.__dbg.spawnCake({ flavor: 'custard', fillingMl: 60 }); }); await page.waitForTimeout(1300);
  await click(await G(() => { const c = window.__game.tray[7]; return window.__game.worldScreen(c.x, c.y + c.h * 0.5, c.z); })); await choose(page, '放到砧板'); await page.waitForTimeout(1600); await page.keyboard.press('Escape'); await page.waitForTimeout(1200);
  // Far more on the spoon than it can hold, held right over a cake.
  const pour = async (p) => { await page.mouse.move(p.x, p.y, { steps: 6 }); await G(() => { const g = window.__game; if (g.tool !== 'fill') g.selectTool('fill'); g.spoon.stock('chocolate', 390); }); await page.waitForTimeout(2600); };
  const resting = () => G(() => {
    const g = window.__game, T = window.__dbg.THREE, rc = new T.Raycaster(), all = [...g.tray, g.cutting.item?.cake].filter(Boolean), landed = g.drops.items.filter((d) => d.down >= 0);
    // Inside a piece: something of it is above the blob's own top.
    const inside = landed.filter((d) => all.some((c) => { rc.set(new T.Vector3(d.pos.x, 1.3, d.pos.z), new T.Vector3(0, -1, 0)); const h = rc.intersectObject(c.group, true)[0]; return h && h.point.y > d.y + d.p.r; }));
    return { landed: landed.length, inside: inside.length };
  });
  await pour(await G(() => { const c = window.__game.tray[1]; return window.__game.worldScreen(c.x, c.y + c.h, c.z); })); const plate = await resting();
  await page.screenshot({ path: `${prefix}-shed-on-the-plate.png` });
  await pour(await G(() => window.__game.cutting.cakeScreen())); const board = await resting();
  console.log(`shed over the display plate: ${plate.landed} blobs at rest, ${plate.inside} inside a cake; then over the board: ${board.landed} at rest, ${board.inside} inside`);
  ok(plate.landed > 5 && board.landed > plate.landed, 'blobs come to rest beside the cakes');
  ok(plate.inside === 0 && board.inside === 0, 'no blob ends up inside a cake');
  await page.screenshot({ path: `${prefix}-shed-on-the-board.png` });
  await page.keyboard.press('Escape'); await page.waitForTimeout(600);
  await G(() => { window.__game.cutting.clear(); window.__game.clearTray(); }); await page.waitForTimeout(1200);
}

// ---- clearing the grill ----
{
  await page.keyboard.press('r'); await page.keyboard.press('x'); await page.waitForTimeout(1000);
  await record('clean grill'); ok(!/清理鐵板/.test((await bar()).text), 'no X prompt over a clean grill');
  await click(await at(pan1[0], pan1[1] - 0.02, pan1[2])); await page.waitForTimeout(900);
  let q = await at(pan1[0] - 0.03, pan1[1] - 0.02, pan1[2]); await page.mouse.move(q.x, q.y, { steps: 5 }); await page.mouse.down();
  q = await at(pan1[0] + 0.03, pan1[1] - 0.02, pan1[2]); await page.mouse.move(q.x, q.y, { steps: 14 }); await page.mouse.up(); await page.waitForTimeout(1800);
  q = await G(() => window.__game.holeScreen(5)); await click(q); await page.waitForTimeout(900);
  await record('filling loose in a cup'); ok(/清理鐵板/.test((await bar()).text), 'X is offered while filling lies loose in a cup');
  await G(() => window.__dbg.spawnCake({ fillingMl: 30 })); await page.waitForTimeout(1000);
  ok(/\[C\].*\[X\]/.test((await bar()).text), 'after the C prompt');
  await page.keyboard.press('x'); await page.waitForTimeout(500);
  ok(await G(() => window.__game.holes.every((h) => !h.filling && !h.spill)) && !/清理鐵板/.test((await bar()).text), 'X clears it and the prompt goes');
}
// ---- buying a filling while playing ----
{
  const [tub, other] = [hidden[1], hidden[2]], drop = (i) => G((i) => {
    const g = window.__game, T = window.__dbg.THREE, o = g.pans[i].position; g.spoon.stock('chocolate', 12); const parts = g.spoon.take(); g.spoon.empty();
    for (const p of parts) g._fall(p, new T.Vector3(o.x, 1.05, o.z), new T.Vector3()); return g.drops.count;
  }, i), lie = () => G(() => window.__game.drops.items.filter((d) => d.down >= 0).map((d) => +d.y.toFixed(3)));
  await G(() => { window.__game.drops.items.length = 0; });
  await drop(tub); await page.waitForTimeout(900);
  let y = await lie(); console.log(`filling dropped where a tub is missing lies at ${y}`);
  ok(y.length > 0 && y.every((v) => v < 0.83), `it falls to the worktop (${y})`);
  await G(() => { window.__game.drops.items.length = 0; });
  await G((i) => { const g = window.__game, id = g.pans[i].userData.scoop.flavor; g.store.earn(500); g.store.buy(`flavor:${id}`, 100); }, tub);
  await page.waitForTimeout(500);
  await expectCursor('the tub just bought', await at(spots.pans[tub][0], spots.pans[tub][1] - 0.02, spots.pans[tub][2]), 'grab');
  await expectCursor('a well with a lid on', await at(spots.pans[other][0], spots.pans[other][1], spots.pans[other][2]), 'default');
  await drop(other); await page.waitForTimeout(900);
  y = await lie(); ok(y.length > 0 && y.every((v) => v > 0.89 && v < 0.93), `filling comes to rest on the lid (${y})`);
  await page.screenshot({ path: `${prefix}-one-bought.png` });
  await click(await at(spots.pans[tub][0], spots.pans[tub][1] - 0.02, spots.pans[tub][2])); await page.waitForTimeout(600);
  ok(await G((i) => window.__game.mode === 'scoop' && window.__game.pan === i, tub), 'a click opens it');
  await page.keyboard.press('Escape'); await page.waitForTimeout(500);
}
for (const [k, v] of Object.entries(states)) console.log(`prompt(${k}): ${v}`);

console.log(`${checks} checks passed`);
console.log(errors.length ? 'ERRORS:\n' + [...new Set(errors)].join('\n') : 'console errors: 0');
await browser.close();
process.exit(errors.length ? 1 : 0);
