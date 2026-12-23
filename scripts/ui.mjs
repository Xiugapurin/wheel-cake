// Checks the view keys, the cursor over each kind of clickable thing, the prompt bar in
// every state and the scoop badge, using real keyboard and mouse input.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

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
let checks = 0;
const ok = (cond, label) => { checks++; assert.ok(cond, label); };

// ---- view keys ----
const turn = {};
for (const k of ['w', 's', 'a', 'd', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
  await page.keyboard.press('r'); await page.waitForTimeout(200);
  const a = await rig(); await hold([k]); const b = await rig();
  turn[k] = { daz: +(b.az - a.az).toFixed(3), del: +(b.el - a.el).toFixed(3), pan: +Math.hypot(b.px - a.px, b.pz - a.pz).toFixed(3) };
}
console.log('turn', JSON.stringify(turn));
for (const [k, arrow, axis, sign] of [['w', 'ArrowUp', 'del', 1], ['s', 'ArrowDown', 'del', -1], ['a', 'ArrowLeft', 'daz', -1], ['d', 'ArrowRight', 'daz', 1]]) {
  const other = axis === 'del' ? 'daz' : 'del';
  ok(turn[k][axis] * sign > 0.2 && turn[k][other] === 0 && turn[k].pan === 0, `${k} turns the view`);
  ok(Math.sign(turn[k][axis]) === Math.sign(turn[arrow][axis]) && Math.abs(turn[k][axis] - turn[arrow][axis]) < 0.3 * Math.abs(turn[arrow][axis]), `${k} matches ${arrow}`);
}
const slide = {};
for (const k of ['w', 's', 'a', 'd', 'ArrowUp', 'ArrowLeft']) {
  await page.keyboard.press('r'); await page.waitForTimeout(200);
  const a = await rig(); await hold(['Shift', k]); const b = await rig();
  slide[k] = { daz: +(b.az - a.az).toFixed(3), del: +(b.el - a.el).toFixed(3), dx: +(b.px - a.px).toFixed(3), dz: +(b.pz - a.pz).toFixed(3) };
}
console.log('shift', JSON.stringify(slide));
ok(slide.w.dz < -0.1 && slide.s.dz > 0.1 && slide.a.dx < -0.1 && slide.d.dx > 0.1, 'Shift+WASD slides the look-at point');
ok(Object.values(slide).every((v) => v.daz === 0 && v.del === 0), 'Shift keeps the view angle');
ok(slide.ArrowUp.dz < -0.1 && slide.ArrowLeft.dx < -0.1, 'Shift+arrows slide too');
await page.keyboard.press('r'); await page.waitForTimeout(1200);

// ---- cursor ----
const seen = {};
const expectCursor = async (label, p, want) => { await hover(p); const c = await cursor(); seen[label] = c; ok(c === want, `cursor over ${label}: ${c}, expected ${want}`); };
const spots = await G(() => { const g = window.__game, T = window.__dbg.THREE, o = {}; for (const m of g.proxies) if (m.userData.tool !== 'fill') o[m.userData.tool] = m.position.toArray(); o.pans = g.pans.map((p) => p.getWorldPosition(new T.Vector3()).toArray()); o.plate = [g.gc.x, g.plateY, g.gc.z]; return o; });
await expectCursor('grill plate, no tool', await at(...spots.plate), 'default');
await expectCursor('street', { x: 40, y: 300 }, 'default');
for (const t of ['oil', 'batter', 'pick']) await expectCursor(`${t} on the counter`, await at(...spots[t]), 'grab');
for (let i = 0; i < 6; i++) await expectCursor(`filling pan ${i}`, await at(spots.pans[i][0], spots.pans[i][1] - 0.02, spots.pans[i][2]), 'grab');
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
for (const [k, v] of Object.entries(states)) console.log(`prompt(${k}): ${v}`);

console.log(`${checks} checks passed`);
console.log(errors.length ? 'ERRORS:\n' + [...new Set(errors)].join('\n') : 'console errors: 0');
await browser.close();
