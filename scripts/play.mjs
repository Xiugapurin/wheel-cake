// Drives full bakes through real mouse/keyboard input: one normal cake, one with little
// batter and little filling, one overfilled with a heaped spoon. Saves screenshots.
import { chromium } from 'playwright';

const prefix = process.argv[2] ?? 'shots/play';
const url = process.env.URL ?? 'http://127.0.0.1:5186/?shot=1';
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...(process.env.VIDEO ? { recordVideo: { dir: process.env.VIDEO, size: { width: 1440, height: 900 } } } : {}) });
const page = await context.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 500)); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
await page.goto(url);
await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
const view = (az, el, dist) => page.evaluate(([az, el, dist]) => { const r = window.__dbg.rig; r.goal = { az, el: el * Math.PI / 180, dist }; }, [az, el, dist]);
await view(0, 52, 0.85);
await page.waitForTimeout(2500);

const hole = (i) => page.evaluate((i) => window.__game.holeScreen(i), i);
const snap = () => page.evaluate(() => window.__game.snapshot());
const prompt = () => page.evaluate(() => document.getElementById('prompts').innerText.replace(/\s+/g, ' '));
let n = 0;
const shot = async (label) => page.screenshot({ path: `${prefix}-${String(n++).padStart(2, '0')}-${label}.png` });
const click = async (p) => { await page.mouse.move(p.x, p.y, { steps: 6 }); await page.waitForTimeout(150); await page.mouse.down(); await page.waitForTimeout(60); await page.mouse.up(); await page.waitForTimeout(800); };
const waitFor = async (fn, label, max = 120000) => { const t0 = Date.now(); for (;;) { if (fn(await snap())) return; if (Date.now() - t0 > max) throw new Error('timeout waiting for ' + label); await page.waitForTimeout(400); } };
// Hold the batter over a cup until it reaches a fill level.
const pourTo = async (i, level) => { const p = await hole(i); await page.mouse.move(p.x, p.y, { steps: 6 }); await page.mouse.down(); await waitFor((s) => s.holes[i].fill >= level, `fill ${i}`, 20000); await page.mouse.up(); };
// Enter a pan, scrape back and forth `strokes` times, release.
const scoop = async (pan, strokes) => {
  const c = await page.evaluate((i) => { const v = new window.__dbg.THREE.Vector3(); window.__game.pans[i].getWorldPosition(v); return window.__game.worldScreen(v.x, v.y - 0.02, v.z); }, pan);
  await click(c);
  await page.waitForTimeout(1200);
  const q = await page.evaluate((i) => { const v = new window.__dbg.THREE.Vector3(); window.__game.pans[i].getWorldPosition(v); return window.__game.worldScreen(v.x, v.y - 0.02, v.z); }, pan);
  await page.mouse.move(q.x - 120, q.y - 40, { steps: 5 }); await page.mouse.down();
  for (let k = 0; k < strokes; k++) await page.mouse.move(q.x + (k % 2 ? -120 : 120), q.y - 40 + k * 22, { steps: 14 });
  if (process.env.SHOTS !== '0' && strokes > 2) await shot('scooping');
  await page.mouse.up();
  // The spoon levels and lifts out before the view returns to the grill.
  await page.waitForFunction(() => { const g = window.__game, r = window.__dbg.rig; return g.mode === 'grill' && r.focusK < 0.002 && Math.abs(r.cur.dist - r.goal.dist) < 0.002; }, null, { timeout: 15000 });
  await page.waitForTimeout(300);
};

// Oil the six cups we use.
const A = [4, 5, 6], B = [8, 9, 10];     // bases on the middle row, lids on the front row
await page.keyboard.press('1');
console.log('prompt(oil):', await prompt());
let p = await hole(4); await page.mouse.move(p.x, p.y, { steps: 4 }); await page.mouse.down();
for (const i of [5, 6, 10, 9, 8]) { p = await hole(i); await page.mouse.move(p.x, p.y, { steps: 18 }); await page.waitForTimeout(250); }
await page.mouse.up();
await shot('oiled');
// Batter: normal, scant, overfilled (bases); matching lids.
await page.keyboard.press('2');
console.log('prompt(batter):', await prompt());
await pourTo(4, 0.85); await pourTo(8, 0.85);
await pourTo(5, 0.4); await pourTo(9, 0.4);
await shot('pouring');
await pourTo(6, 1.02); p = await hole(6); await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.waitForTimeout(1300); await page.mouse.up();
await pourTo(10, 0.9);
await page.keyboard.press('Escape');
await page.waitForTimeout(1500);
await shot('poured');
console.log('after pour', JSON.stringify((await snap()).holes.map((h) => [h.fill, h.spillMm])));
// Filling: a normal scoop, a small one, a heaped one.
await view(-0.1, 52, 1.28); await page.evaluate(() => { window.__dbg.rig.panGoal.set(-0.25, 0, 0.05); }); await page.waitForTimeout(1500);
await scoop(0, 4); console.log('spoon normal', (await snap()).spoonMl, '|', await prompt()); await click(await hole(4));
await scoop(1, 1); console.log('spoon small', (await snap()).spoonMl); await click(await hole(5));
await scoop(5, 12); console.log('spoon heaped', (await snap()).spoonMl); await click(await hole(6));
await view(0, 52, 0.85); await page.evaluate(() => { window.__dbg.rig.panGoal.set(0, 0, 0); }); await page.waitForTimeout(1500);
await shot('filled');
console.log('fillings', JSON.stringify((await snap()).holes.slice(4, 7).map((h) => h.fillingMl)));
// Lids on once they have set and coloured.
await waitFor((s) => s.holes[10].done >= 0.75, 'lids golden');
await page.keyboard.press('3');
await page.mouse.move((await hole(8)).x, (await hole(8)).y, { steps: 5 }); await page.waitForTimeout(300);
console.log('prompt(pick over lid):', await prompt());
for (let k = 0; k < 3; k++) { await click(await hole(B[k])); if (k === 0) await shot('lifted'); await click(await hole(A[k])); }
await shot('closed');
await waitFor((s) => s.holes[4].done >= 1.0, 'bases golden');
for (const i of A) await click(await hole(i));
await page.keyboard.press('Escape');
await page.waitForTimeout(1200);
const s = await snap();
console.log('tray', JSON.stringify(s.trayCakes));
// With empty hands the cursor is a grab hand over a finished cake and an arrow elsewhere,
// and the prompt bar holds key caps only.
const cursor = () => page.evaluate(() => getComputedStyle(document.getElementById('c')).cursor);
const cakeAt = (i) => page.evaluate((i) => { const q = window.__game.tray[i].group.position; return window.__game.worldScreen(q.x, q.y + 0.03, q.z); }, i);
const c0 = await cakeAt(0); await page.mouse.move(c0.x, c0.y, { steps: 6 }); await page.waitForTimeout(300);
const overCake = await cursor();
const p0 = await hole(0); await page.mouse.move(p0.x, p0.y, { steps: 6 }); await page.waitForTimeout(300);
const overPlate = await cursor();
console.log('cursor over a finished cake:', overCake, '| over the empty grill:', overPlate);
if (overCake !== 'grab' || overPlate !== 'default') throw new Error('cursor does not show what can be picked up');
if (await page.evaluate(() => document.querySelectorAll('#prompts svg').length)) throw new Error('mouse glyph in the prompt bar');
// Look at the three cakes side by side, then take the heaped one to the board and cut it.
await page.evaluate(() => { const T = window.__dbg.THREE, c = window.__game.tray[1].group.position; window.__dbg.rig.focus(new T.Vector3(c.x, c.y + 0.02, c.z), 0.36, 20, -0.25); });
await page.waitForTimeout(1800);
await shot('three-cakes');
const tp = await page.evaluate(() => { const c = window.__game.tray[2]; const q = c.group.position; return window.__game.worldScreen(q.x, q.y + 0.03, q.z); });
await page.mouse.move(tp.x, tp.y, { steps: 6 }); await page.waitForTimeout(150); await page.mouse.down(); await page.waitForTimeout(80);
const pressed = await cursor();
await page.mouse.up(); await page.waitForTimeout(800);
console.log('cursor while pressing the cake:', pressed);
if (pressed !== 'grabbing') throw new Error('expected a grabbing cursor while pressing a cake');
// The click sent it to the cutting board: pick up the knife and cut it open.
await waitFor((s) => s.cutting.stage === 'whole', 'cake on the board');
await page.waitForTimeout(1300);
await click(await page.evaluate(() => window.__game.cutting.knifeScreen()));
await waitFor((s) => s.cutting.knife === 'held', 'knife in hand');
const onBoard = await page.evaluate(() => window.__game.cutting.cakeScreen());
await page.mouse.move(onBoard.x, onBoard.y, { steps: 10 }); await page.waitForTimeout(500);
await click(onBoard);
await waitFor((s) => s.cutting.stage === 'cut' && s.cutting.flow.sinceOpen >= 3, 'cake cut open');
await shot('cut');
console.log('cut', JSON.stringify((await snap()).cutting));
console.log('audio', JSON.stringify(await page.evaluate(() => { const a = window.__game.sound; return { state: a.ctx?.state, ...a.stats, loops: Object.keys(a.loops), shots: Object.fromEntries(Object.entries(a.shots).map(([k, v]) => [k, v.length])) }; })));
console.log(errors.length ? 'ERRORS:\n' + [...new Set(errors)].join('\n') : 'console errors: 0');
await context.close();
await browser.close();
