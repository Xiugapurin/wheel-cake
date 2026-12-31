// Drives bakes through real mouse/keyboard input, checks what each comes out as and saves
// screenshots. Each part starts from a fresh page; ONLY=cakes,thin picks some of them:
//   cakes    one normal cake, one with little batter and little filling, one stuffed with four flavours
//   pieces   an open shell with filling, a bare shell, filling alone, and two filled shells joined,
//            each to the plate, the board and the knife
//   thin     shells of a few millimetres, closed on filling and heaped far over their edge
//   bought   the flavours from the shop: bought while playing, scooped, mixed, spilled, baked and cut
//   joins    how a filled lid comes down, and a shell put down on loose filling
import { chromium } from 'playwright';
import { BOUGHT, choose, installMeasure, installTrack, worstJump } from './measure.mjs';

const prefix = process.argv[2] ?? 'shots/play';
const url = process.env.URL ?? 'http://127.0.0.1:5183/?shot=1';
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...(process.env.VIDEO ? { recordVideo: { dir: process.env.VIDEO, size: { width: 1440, height: 900 } } } : {}) });
const page = await context.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 500)); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
const view = (az, el, dist) => page.evaluate(([az, el, dist]) => { const r = window.__dbg.rig; r.goal = { az, el: el * Math.PI / 180, dist }; }, [az, el, dist]);

const hole = (i) => page.evaluate((i) => window.__game.holeScreen(i), i);
const snap = () => page.evaluate(() => window.__game.snapshot());
const prompt = () => page.evaluate(() => document.getElementById('prompts').innerText.replace(/\s+/g, ' '));
const failures = [];
const check = (ok, msg) => { if (!ok) { failures.push(msg); console.log('  FAIL', msg); } };
let n = 0, where = '';
const shot = async (label) => page.screenshot({ path: `${prefix}-${where}-${String(n++).padStart(2, '0')}-${label}.png` });
const click = async (p) => { await page.mouse.move(p.x, p.y, { steps: 6 }); await page.waitForTimeout(150); await page.mouse.down(); await page.waitForTimeout(60); await page.mouse.up(); await page.waitForTimeout(800); };
const waitFor = async (fn, label, max = 120000) => { const t0 = Date.now(); for (;;) { if (fn(await snap())) return; if (Date.now() - t0 > max) throw new Error('timeout waiting for ' + label); await page.waitForTimeout(400); } };
// Hold the batter over a cup until it reaches a fill level.
const pourTo = async (i, level) => { const p = await hole(i); await page.mouse.move(p.x, p.y, { steps: 6 }); await page.mouse.down(); await waitFor((s) => s.holes[i].fill >= level, `fill ${i}`, 20000); await page.mouse.up(); };
// Enter a pan, scrape back and forth `strokes` times over `reach` pixels, release.
const scoop = async (pan, strokes, reach = 120) => {
  const c = await page.evaluate((i) => { const v = new window.__dbg.THREE.Vector3(); window.__game.pans[i].getWorldPosition(v); return window.__game.worldScreen(v.x, v.y - 0.02, v.z); }, pan);
  await click(c);
  await page.waitForTimeout(1200);
  const q = await page.evaluate((i) => { const v = new window.__dbg.THREE.Vector3(); window.__game.pans[i].getWorldPosition(v); return window.__game.worldScreen(v.x, v.y - 0.02, v.z); }, pan);
  await page.mouse.move(q.x - reach, q.y - 40, { steps: 5 }); await page.mouse.down();
  for (let k = 0; k < strokes; k++) await page.mouse.move(q.x + (k % 2 ? -reach : reach), q.y - 40 + (k % 6) * 22, { steps: 14 });
  if (process.env.SHOTS !== '0' && strokes > 2) await shot('scooping');
  await page.mouse.up();
  // The spoon levels and lifts out before the view returns to the grill.
  await page.waitForFunction(() => { const g = window.__game, r = window.__dbg.rig; return g.mode === 'grill' && r.focusK < 0.002 && Math.abs(r.cur.dist - r.goal.dist) < 0.002; }, null, { timeout: 15000 });
  await page.waitForTimeout(300);
};

const far = async () => { await view(-0.1, 52, 1.28); await page.evaluate(() => { window.__dbg.rig.panGoal.set(-0.25, 0, 0.05); }); await page.waitForTimeout(1500); };
const near = async () => { await view(0, 52, 0.85); await page.evaluate(() => { window.__dbg.rig.panGoal.set(0, 0, 0); }); await page.waitForTimeout(1500); };
const settled = (i) => waitFor((s) => s.holes[i].settled, `filling ${i} at rest`, 20000);
// Filling may fall and be pushed aside, but nothing throws it: `t` is what the tracker saw.
const calm = (t, label) => {
  console.log(`    ${label}, on every frame: at most ${t.up} m/s up, ${t.side} sideways, ${t.down} down${t.n ? `; ${t.high} mm above where it was let go` : ''}`);
  check(t.frames > 5, `${label}: enough frames (${t.frames})`);
  check(t.up < 0.25, `${label}: nothing flies up (${t.up} m/s)`);
  check(t.side < 0.6, `${label}: nothing is flung aside (${t.side} m/s)`);
  if (t.n) check(t.high < 2 && t.flung < 0.6, `${label}: it drops from where the spoon held it (${t.high} mm above, ${t.flung} m/s sideways or up as it leaves)`);
};
// Turns the spoon over a cup and checks that what was on it is what arrived there.
const deposit = async (i, label) => {
  const h = await hole(i); await page.mouse.move(h.x, h.y, { steps: 6 }); await page.waitForTimeout(150);
  const a = await snap(); await page.evaluate(() => window.__track.start()); await page.mouse.down(); await page.mouse.up(); await page.waitForFunction(() => !window.__game.tipping, null, { timeout: 15000 }); await page.waitForTimeout(700); await settled(i);
  calm(await page.evaluate(() => window.__track.stop()), label);
  const b = await snap(), got = b.holes[i].fillingMl - a.holes[i].fillingMl, all = (s) => s.spoonMl + s.dropsMl + s.goneMl + s.holes.reduce((m, h) => m + h.fillingMl + h.spillMl, 0), lost = all(a) - all(b);
  console.log(`  ${label}: spoon ${a.spoonMl} ml ${JSON.stringify(a.spoonFlavors)} → cup ${b.holes[i].fillingMl} ml ${JSON.stringify(b.holes[i].flavors)}, heap ${b.holes[i].heapMm} mm, beside it ${(a.spoonMl - got).toFixed(1)} ml`);
  // A cake carries about 330 ml; what goes on top of that slides off again.
  check(a.spoonMl > 1 && got > 0.7 * Math.min(a.spoonMl, 330 - a.holes[i].fillingMl) && Math.abs(lost) < 3, `${label}: ${a.spoonMl} ml on the spoon, ${got.toFixed(1)} ml in the cup, ${lost.toFixed(1)} ml unaccounted for`);
  check(b.spoonMl === 0 && b.tool === null, `${label}: the spoon is empty and put away`);
  return b.holes[i];
};
// Lifts whatever is in a cup and lays it on the display plate, clear of what is there.
const plate = async (dx = 0, dz = 0) => page.evaluate(([dx, dz]) => { const p = window.__game.trayHit.position; return window.__game.worldScreen(p.x + dx, p.y, p.z + dz); }, [dx, dz]);
const toPlate = async (i, label) => { const c = (await snap()).tray; await click(await hole(i)); check((await snap()).held, `${label} comes out on the pick`); await shot(`held-${label}`); await click(await plate(0.1, 0.17)); await waitFor((s) => s.tray === c + 1, `${label} on the plate`); await page.waitForTimeout(900); return (await snap()).trayCakes[c]; };
const cursor = () => page.evaluate(() => getComputedStyle(document.getElementById('c')).cursor);
const cakeAt = (i) => page.evaluate((i) => { const q = window.__game.tray[i].group.position; return window.__game.worldScreen(q.x, q.y + 0.03, q.z); }, i);
const leaveBoard = async () => { await page.keyboard.press('z'); await waitFor((s) => s.cutting.stage === 'empty', 'board cleared'); for (let k = 0; k < 3 && (await snap()).cutting.viewing; k++) { await page.keyboard.press('Escape'); await page.waitForTimeout(700); } await page.waitForTimeout(900); };
const only = process.env.ONLY?.split(',');
const part = async (name, fn) => {
  if (only && !only.includes(name)) return;
  console.log('==', name); where = name; n = 0;
  await page.goto(url);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
  await installMeasure(page); await installTrack(page);
  await view(0, 52, 0.85);
  await page.waitForTimeout(2500);
  await fn();
};

await part('cakes', async () => {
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
  // Filling: one stroke, a dab, and a cake that gets three spoonfuls, the last one with two flavours on it.
  await far();
  await scoop(0, 1); console.log('prompt(loaded spoon):', await prompt());
  const one = await deposit(4, 'one stroke');
  await scoop(1, 1, 22); const dab = await deposit(5, 'a dab');
  check(one.fillingMl > 50 && dab.fillingMl < one.fillingMl * 0.6, `amounts follow the scraping (${one.fillingMl} / ${dab.fillingMl} ml)`);
  const layers = [];
  await scoop(0, 2); layers.push(await deposit(6, 'first spoonful'));
  await scoop(1, 2); layers.push(await deposit(6, 'second spoonful'));
  await scoop(2, 1, 60); const first = (await snap()).spoonFlavors;
  await scoop(5, 1, 60); const both = (await snap()).spoonFlavors;
  check(first.taro > 1 && both.taro > first.taro * 0.8 && both.chocolate > 1, `changing pans adds to the spoon (${JSON.stringify(first)} → ${JSON.stringify(both)})`);
  await shot('two-flavours-on-the-spoon');
  layers.push(await deposit(6, 'third spoonful'));
  check(Object.keys(layers[2].flavors).length === 4, `all four flavours are in the cake (${JSON.stringify(layers[2].flavors)})`);
  check(layers[0].fillingMl < layers[1].fillingMl && layers[1].fillingMl < layers[2].fillingMl + 1 && layers[0].heapMm < layers[2].heapMm, 'every spoonful makes the heap bigger');
  // Straight into an empty cup.
  await scoop(2, 1, 80); const alone = await deposit(3, 'filling in an empty cup');
  check(alone.fill < 0.06 && alone.fillingMl > 10, 'filling lies in a cup without batter');
  await near();
  await shot('filled');
  // Lids on once they have set and coloured.
  await waitFor((s) => s.holes[10].done >= 0.75, 'lids golden');
  await page.keyboard.press('3');
  await page.mouse.move((await hole(8)).x, (await hole(8)).y, { steps: 5 }); await page.waitForTimeout(300);
  console.log('prompt(pick over lid):', await prompt());
  for (let k = 0; k < 3; k++) {
    await click(await hole(B[k])); if (k === 0) await shot('lifted');
    await page.evaluate(() => window.__track.start()); await click(await hole(A[k]));
    await waitFor((s) => s.holes[A[k]].lid && !s.holes[A[k]].busy, 'lid down');
    calm(await page.evaluate(() => window.__track.stop()), ['closing one stroke of filling', 'closing a dab', 'closing a full cake'][k]);
  }
  await waitFor((s) => A.every((i) => s.holes[i].lid && !s.holes[i].busy), 'cakes closed');
  await page.waitForTimeout(600);
  await shot('closed');
  {
    const [a, b, c] = A.map((i) => i), h = (await snap()).holes;
    console.log('gaps', h[a].gap, h[b].gap, h[c].gap, 'mm');
    check(h[c].gap > h[a].gap && h[a].gap > h[b].gap, `more filling holds the shells further apart (${h[b].gap} < ${h[a].gap} < ${h[c].gap} mm)`);
  }
  await waitFor((s) => s.holes[4].done >= 1.0, 'bases golden');
  for (const i of A) await click(await hole(i));
  const loose = await toPlate(3, 'filling');
  check(loose.shells === 0 && loose.fillingMl > 10, `filling on its own makes a piece (${JSON.stringify(loose)})`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(1200);
  const s = await snap();
  console.log('tray', JSON.stringify(s.trayCakes));
  check(s.trayCakes[2].h > s.trayCakes[0].h && s.trayCakes[0].h > s.trayCakes[1].h && s.trayCakes[2].r > s.trayCakes[1].r, 'the stuffed cake is the tallest and widest');
  {
    // Nothing on the plate stands inside anything else.
    const sunk = await page.evaluate(() => { const t = window.__game.tray, out = []; t.forEach((a, i) => t.forEach((b, j) => { if (j > i && Math.hypot(a.x - b.x, a.z - b.z) < a.r + b.r && a.y < b.y + b.h - 1e-4 && b.y < a.y + a.h - 1e-4) out.push([i, j]); })); return out; });
    check(sunk.length === 0, `cakes stand clear of each other (${JSON.stringify(sunk)})`);
  }
  // With empty hands the cursor is a grab hand over a finished cake and an arrow elsewhere,
  // and the prompt bar holds key caps only.
  const c0 = await cakeAt(0); await page.mouse.move(c0.x, c0.y, { steps: 6 }); await page.waitForTimeout(300);
  const overCake = await cursor();
  const p0 = await hole(0); await page.mouse.move(p0.x, p0.y, { steps: 6 }); await page.waitForTimeout(300);
  const overPlate = await cursor();
  console.log('cursor over a finished cake:', overCake, '| over the empty grill:', overPlate);
  if (overCake !== 'grab' || overPlate !== 'default') throw new Error('cursor does not show what can be picked up');
  for (let i = 0; i < 4; i++) { const c = await cakeAt(i); await page.mouse.move(c.x, c.y, { steps: 6 }); await page.waitForTimeout(250); check(await cursor() === 'grab', `grab hand over piece ${i} on the plate`); }
  if (await page.evaluate(() => document.querySelectorAll('#prompts svg').length)) throw new Error('mouse glyph in the prompt bar');
  // Look at the three cakes side by side, then take the heaped one to the board and cut it.
  await page.evaluate(() => { const T = window.__dbg.THREE, c = window.__game.tray[1].group.position; window.__dbg.rig.focus(new T.Vector3(c.x, c.y + 0.02, c.z), 0.42, 20, -0.25); });
  await page.waitForTimeout(1800);
  await shot('three-cakes');
  const tp = await page.evaluate(() => { const c = window.__game.tray[2]; const q = c.group.position; return window.__game.worldScreen(q.x, q.y + 0.03, q.z); });
  await page.mouse.move(tp.x, tp.y, { steps: 6 }); await page.waitForTimeout(150); await page.mouse.down();
  // The cursor follows with the next frame that is drawn, however long that takes.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  const pressed = await cursor();
  await page.mouse.up(); await page.waitForTimeout(800);
  await choose(page, '放到砧板'); await page.waitForTimeout(800);
  console.log('cursor while pressing the cake:', pressed);
  if (pressed !== 'grabbing') throw new Error('expected a grabbing cursor while pressing a cake');
  // It went to the cutting board: pick up the knife and cut it open.
  await waitFor((s) => s.cutting.stage === 'whole', 'cake on the board');
  await page.waitForTimeout(1300);
  await click(await page.evaluate(() => window.__game.cutting.knifeScreen()));
  await waitFor((s) => s.cutting.knife === 'held', 'knife in hand');
  const onBoard = await page.evaluate(() => window.__game.cutting.cakeScreen());
  await page.mouse.move(onBoard.x, onBoard.y, { steps: 10 }); await page.waitForTimeout(500);
  await click(onBoard);
  await waitFor((s) => s.cutting.stage === 'cut' && s.cutting.flow.sinceOpen >= 3, 'cake cut open');
  await shot('cut');
  {
    const c = (await snap()).cutting;
    console.log('cut', JSON.stringify(c));
    check(c.cake.shells === 2 && Object.keys(c.cake.flavors).length === 4, 'the stuffed cake is cut open with all its flavours');
  }
  console.log('audio', JSON.stringify(await page.evaluate(() => { const a = window.__game.sound; return { state: a.ctx?.state, ...a.stats, loops: Object.keys(a.loops), shots: Object.fromEntries(Object.entries(a.shots).map(([k, v]) => [k, v.length])) }; })));
});

await part('pieces', async () => {
  await page.keyboard.press('2');
  for (const i of [4, 5, 6, 7]) await pourTo(i, 0.7);
  await page.keyboard.press('Escape');
  await far();
  await scoop(2, 1, 80); await deposit(3, 'filling in an empty cup');
  await scoop(3, 1, 60); await deposit(4, 'on the shell to stay open');
  await scoop(0, 1, 60); await deposit(6, 'on one shell'); await scoop(1, 1, 60); await deposit(7, 'on the other shell');
  await near();
  await waitFor((s) => [4, 5, 6, 7].every((i) => s.holes[i].done >= 0.6), 'shells set');
  await page.keyboard.press('3');
  const before = (await snap()).holes;
  await click(await hole(7)); await click(await hole(6));
  await waitFor((s) => s.holes[6].lid && !s.holes[6].busy, 'two filled shells joined'); await page.waitForTimeout(600);
  const joined = (await snap()).holes[6];
  check(Math.abs(joined.fillingMl - before[6].fillingMl - before[7].fillingMl) < 3 && joined.flavors.redbean > 1 && joined.flavors.custard > 1, `two filled shells close with both fillings (${before[6].fillingMl} + ${before[7].fillingMl} → ${joined.fillingMl} ml)`);
  await shot('joined');
  const pieces = [['open', await toPlate(4, 'open')], ['shell', await toPlate(5, 'shell')]];
  await toPlate(3, 'filling');
  check(pieces[0][1].shells === 1 && pieces[0][1].fillingMl > 10, 'an open shell keeps its filling on the plate');
  check(pieces[1][1].shells === 1 && pieces[1][1].fillingMl === 0, 'a bare shell can be plated');
  await page.keyboard.press('Escape'); await page.waitForTimeout(500);
  // X clears what fell on the grill and what lies loose in a cup.
  await far(); await scoop(1, 4); { const h = await hole(1); await page.mouse.move(h.x, h.y, { steps: 6 }); await page.waitForTimeout(200); await page.mouse.down(); await page.mouse.up(); } await page.waitForTimeout(1500); await near();
  check((await snap()).holes[1].fillingMl > 20, 'filling in the cup before clearing the grill');
  await page.keyboard.press('x'); await page.waitForTimeout(700);
  { const h = (await snap()).holes; check(h.every((c) => c.spillMl === 0 && (c.solid || c.fillingMl === 0)), 'X clears loose filling off the grill'); check(h[6].lid, 'X leaves a finished cake alone'); }
  await page.keyboard.press('3'); await click(await hole(6)); await page.keyboard.press('Escape'); await waitFor((s) => s.tray === 4, 'the joined cake on the plate'); await page.waitForTimeout(900);

  // Every piece goes to the board and back, then is cut and eaten.
  await page.evaluate(() => { const r = window.__dbg.rig; r.goal = { ...r.home }; }); await page.waitForTimeout(1500);
  const at = (i) => page.evaluate((i) => { const c = window.__game.tray[i]; return window.__game.worldScreen(c.x, c.y + c.h * 0.5, c.z); }, i);
  const kinds = (await snap()).trayCakes.map((c) => (c.shells === 2 ? 'cake' : c.shells === 1 ? (c.fillingMl ? 'open' : 'shell') : 'filling'));
  console.log('pieces on the plate', kinds.join(', '));
  check(['cake', 'open', 'shell', 'filling'].every((k) => kinds.includes(k)), 'every kind of piece is on the plate');
  for (const kind of ['shell', 'open', 'filling', 'cake']) {
    const count = (await snap()).tray, list = (await snap()).trayCakes, i = list.findIndex((c) => (c.shells === 2 ? 'cake' : c.shells === 1 ? (c.fillingMl ? 'open' : 'shell') : 'filling') === kind);
    await click(await at(i)); await choose(page, '放到砧板'); await waitFor((s) => s.cutting.stage === 'whole', `${kind} on the board`); await page.waitForTimeout(1300);
    await click(await page.evaluate(() => window.__game.cutting.cakeScreen()));
    await waitFor((s) => s.tray === count && s.cutting.stage === 'empty', `${kind} back on the plate`); await page.waitForTimeout(900);
    await page.keyboard.press('Escape'); await page.waitForTimeout(1200);
    await click(await at(count - 1)); await choose(page, '放到砧板'); await waitFor((s) => s.cutting.stage === 'whole', `${kind} on the board again`); await page.waitForTimeout(1300);
    await page.keyboard.press('4'); await waitFor((s) => s.cutting.knife === 'held', 'knife in hand');
    const c = await page.evaluate(() => window.__game.cutting.cakeScreen()); await page.mouse.move(c.x, c.y, { steps: 8 }); await page.waitForTimeout(400); await page.mouse.down(); await page.mouse.up();
    await waitFor((s) => s.cutting.stage === 'cut' && s.cutting.flow.sinceOpen >= 1.5, `${kind} cut open`); await shot(`cut-${kind}`);
    await leaveBoard();
    check((await snap()).tray === count - 1, `${kind} is eaten`);
  }
});

// Holds the pot over a cup for just long enough to reach a thin layer.
const pourThin = async (i, level) => { const p = await hole(i); await page.mouse.move(p.x, p.y, { steps: 6 }); await page.waitForTimeout(500); await page.mouse.down(); await page.waitForFunction(([i, level]) => window.__game.batter.stats[i].fill >= level, [i, level], { polling: 'raf', timeout: 20000 }); await page.mouse.up(); };
// Looks at a spot from close by, runs fn, and goes back to where the view was.
const closeup = async (label, x, y, z, dist, el) => {
  await page.evaluate(([x, y, z, dist, el]) => window.__dbg.rig.focus(new window.__dbg.THREE.Vector3(x, y, z), dist, el, 0), [x, y, z, dist, el]); await page.waitForTimeout(1500);
  await shot(label);
  await page.evaluate(() => window.__dbg.rig.unfocus()); await page.waitForTimeout(1200);
};
const cupAt = (i) => page.evaluate((i) => window.__game.holes[i].pos.toArray(), i);

await part('thin', async () => {
  await page.keyboard.press('2');
  await pourThin(5, 0.24); await pourThin(6, 0.24); await pourThin(7, 0.12);
  await page.keyboard.press('Escape');
  await far();
  await scoop(1, 1, 70); await deposit(5, 'on a thin shell');
  await scoop(5, 4); await deposit(7, 'a heap on a thinner shell'); await scoop(1, 4); await deposit(7, 'and more');
  await near();
  await waitFor((s) => [5, 6, 7].every((i) => s.holes[i].done >= 0.7), 'thin shells golden');
  await page.keyboard.press('3');
  await click(await hole(6)); await click(await hole(5));
  await waitFor((s) => s.holes[5].lid && !s.holes[5].busy && s.holes[5].settled, 'thin cake closed'); await page.waitForTimeout(600);
  await page.keyboard.press('Escape');
  const fits = async (what, f) => {
    console.log(`  ${what}: filling in front of ${(f.throughLid * 100).toFixed(1)}% of the lid and ${(f.throughBase * 100).toFixed(1)}% of the base; lowest ${f.low} mm above what it stands on, ${(f.under * 100).toFixed(1)}% below`);
    check(f.throughLid === 0 && f.throughBase === 0, `${what}: no filling comes through a crust (${JSON.stringify(f)})`);
    check(f.low > -0.2, `${what}: nothing is below the surface it stands on (${f.low} mm)`);
  };
  const cup = (i) => page.evaluate((i) => { const h = window.__game.holes[i], s = h.shell; return { fit: window.__measure.fit({ base: s, lid: s.lid, group: s.group }), fill: [s.fill, s.lid?.fill] }; }, i);
  const c5 = await cup(5); console.log('thin cake', JSON.stringify(c5.fill)); await fits('thin cake in its cup', { ...c5.fit, low: 0, under: 0 });
  { const [x, y, z] = await cupAt(5); await closeup('thin-cake-on-the-grill', x, y + 0.01, z, 0.24, 35); }
  await page.keyboard.press('3'); await click(await hole(5)); await waitFor((s) => s.tray === 1, 'thin cake on the plate');
  await click(await hole(7)); await shot('held-heap-on-a-thin-shell'); await click(await plate(0.1, 0.17)); await waitFor((s) => s.tray === 2 && s.trayCakes.every((c) => c.settled), 'heap on the plate'); await page.waitForTimeout(900);
  await page.keyboard.press('Escape');
  const plated = (i) => page.evaluate((i) => { const c = window.__game.tray[i]; return { fit: window.__measure.fit(c, c.y), at: [c.x, c.y, c.z], h: c.h, shell: c.base.height }; }, i);
  for (const [i, what] of [[0, 'thin cake'], [1, 'heap on a thin shell']]) {
    const c = await plated(i); await fits(`${what} on the plate`, c.fit);
    await closeup(`${what.replaceAll(' ', '-')}-on-the-plate`, c.at[0], c.at[1] + c.h * 0.45, c.at[2], 0.26, i ? 12 : 35);
  }
  await page.evaluate(() => { const r = window.__dbg.rig; r.goal = { ...r.home }; }); await page.waitForTimeout(1500);
  for (const what of ['heap on a thin shell', 'thin cake']) {
    const i = (await snap()).tray - 1;
    await click(await page.evaluate((i) => { const c = window.__game.tray[i]; return window.__game.worldScreen(c.x, c.y + c.h * 0.5, c.z); }, i)); await choose(page, '放到砧板');
    await waitFor((s) => s.cutting.stage === 'whole', `${what} on the board`); await page.waitForTimeout(1300);
    const c = await page.evaluate(() => { const k = window.__game.cutting, c = k.item.cake; return { fit: window.__measure.fit(c, k.center.y), h: c.h, at: k.center.toArray() }; });
    await fits(`${what} on the board`, c.fit);
    await closeup(`${what.replaceAll(' ', '-')}-on-the-board`, c.at[0], c.at[1] + c.h * 0.45, c.at[2], 0.26, 12);
    await page.keyboard.press('4'); await waitFor((s) => s.cutting.knife === 'held', 'knife in hand');
    const q = await page.evaluate(() => window.__game.cutting.cakeScreen()); await page.mouse.move(q.x, q.y, { steps: 8 }); await page.waitForTimeout(400); await page.mouse.down(); await page.mouse.up();
    await waitFor((s) => s.cutting.stage === 'cut' && s.cutting.flow.sinceOpen >= 1.2, `${what} cut open`); await shot(`${what.replaceAll(' ', '-')}-cut`);
    await leaveBoard();
  }
});

await part('bought', async () => {
  const tubs = () => page.evaluate(() => window.__game.pans.map((p) => p.visible));
  check((await tubs()).filter(Boolean).length === 6, 'six tubs before anything is bought');
  await page.evaluate((ids) => { const s = window.__game.store; s.earn(1000); for (const id of ids) s.buy(`flavor:${id}`, 100); }, BOUGHT);
  await page.waitForTimeout(500);
  check((await tubs()).every(Boolean), 'all ten tubs as soon as they are bought');
  await page.keyboard.press('2');
  for (const i of [4, 5, 6, 7, 8, 9, 10, 11]) await pourTo(i, 0.75);
  await page.keyboard.press('Escape');
  await far();
  const heaps = {};
  for (const [k, id] of BOUGHT.entries()) { await scoop(6 + k, 2); heaps[id] = await deposit(4 + k, id); check(Object.keys(heaps[id].flavors).join() === id && heaps[id].fillingMl > 40, `${id} arrives in the cup as itself (${JSON.stringify(heaps[id].flavors)})`); }
  await scoop(6, 1, 60); await scoop(9, 1, 60);
  const mixed = (await snap()).spoonFlavors; check(mixed.bubbletea > 1 && mixed.lobster > 1, `two new flavours on one spoon (${JSON.stringify(mixed)})`);
  await deposit(3, 'two flavours in an empty cup');
  // Held over the plate and overloaded, it sheds onto the metal and browns there.
  await page.evaluate(() => { const g = window.__game; g.selectTool('fill'); g.spoon.stock('oreo', 230); });
  { const p = await page.evaluate(() => { const h = window.__game.holes, a = h[0].pos, b = h[5].pos; return window.__game.worldScreen((a.x + b.x) / 2, 1.04, (a.z + b.z) / 2); }); await page.mouse.move(p.x, p.y, { steps: 6 }); }
  await page.waitForTimeout(3500);
  const spilt = (await snap()).holes.reduce((a, h) => a + h.spillMl, 0); console.log(`  shed over the plate: ${spilt.toFixed(0)} ml lie on it`);
  check(spilt > 5, 'an overloaded spoon sheds a new flavour onto the plate');
  await page.keyboard.press('Escape'); await near(); await shot('heaps');
  await waitFor((s) => [8, 9, 10, 11].every((i) => s.holes[i].done >= 0.75), 'lids golden');
  await page.keyboard.press('3');
  for (const i of [4, 5, 6, 7]) { await click(await hole(i + 4)); await click(await hole(i)); await waitFor((s) => s.holes[i].lid && !s.holes[i].busy, `cake ${i} closed`); }
  const closed = (await snap()).holes;
  // Some of what was shed over the plate has fallen into these cups as well, so only their own filling counts.
  for (const [k, id] of BOUGHT.entries()) check(closed[4 + k].gap > 0 && Math.abs((closed[4 + k].flavors[id] ?? 0) - heaps[id].flavors[id]) < 25, `${id} stays between the shells (${JSON.stringify(heaps[id].flavors)} → ${JSON.stringify(closed[4 + k].flavors)})`);
  await waitFor((s) => [4, 5, 6, 7].every((i) => s.holes[i].done >= 1), 'bases golden'); await shot('closed');
  for (const i of [4, 5, 6, 7]) await click(await hole(i));
  await page.keyboard.press('Escape'); await waitFor((s) => s.tray === 4, 'four cakes on the plate'); await page.waitForTimeout(900);
  await page.evaluate(() => { const r = window.__dbg.rig; r.goal = { ...r.home }; }); await page.waitForTimeout(1500);
  for (let n = 0; n < 4; n++) {
    await page.evaluate(() => window.__game.cutting.take(window.__game.tray[0])); await waitFor((s) => s.cutting.stage === 'whole', 'cake on the board'); await page.waitForTimeout(1300);
    await page.keyboard.press('4'); await waitFor((s) => s.cutting.knife === 'held', 'knife in hand');
    const c = await page.evaluate(() => window.__game.cutting.cakeScreen()); await page.mouse.move(c.x, c.y, { steps: 8 }); await page.waitForTimeout(400); await page.mouse.down(); await page.mouse.up();
    await waitFor((s) => s.cutting.stage === 'cut' && s.cutting.flow.sinceOpen >= 2.5, 'cut open');
    const { flavor } = (await snap()).cutting.cake; check(flavor === BOUGHT[n], `the ${n + 1}. cake holds ${flavor}`); await shot(`cut-${flavor}`);
    await leaveBoard();
  }
  await page.goto(url); await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
  check((await tubs()).every(Boolean), 'the tubs are still there after a reload');
  await page.evaluate(() => localStorage.clear());
});

await part('joins', async () => {
  await page.keyboard.press('2');
  for (const i of [4, 5, 6, 7]) await pourTo(i, 0.7);
  await pourTo(11, 0.7);
  await page.keyboard.press('Escape');
  await far();
  await scoop(0, 3); await deposit(5, 'on the lid for an empty shell');
  await scoop(1, 3); await deposit(7, 'on the lid for a filled shell'); await scoop(2, 2); await deposit(6, 'on that shell');
  await scoop(2, 1, 90); await deposit(3, 'in an empty cup');
  await near();
  await waitFor((s) => [4, 5, 6, 7, 11].every((i) => s.holes[i].done >= 0.3 && s.holes[i].settled), 'shells set');
  await page.keyboard.press('3');
  for (const [from, to, what] of [[5, 4, 'a filled lid onto an empty shell'], [7, 6, 'a filled lid onto a filled shell']]) {
    await click(await hole(from));
    const t = await hole(to); await page.mouse.move(t.x, t.y, { steps: 6 }); await page.waitForTimeout(400);
    // Height of the lid over its cup from the moment it is let go until it lies still.
    await page.evaluate((to) => { const g = window.__game, lid = g.held.shell, v = new window.__dbg.THREE.Vector3(); window.__measure.record(() => (g.held ? null : [lid.group.getWorldPosition(v).y - g.holes[to].pos.y])); }, to);
    await page.mouse.down(); await page.mouse.up();
    await waitFor((s) => s.holes[to].lid && !s.holes[to].busy, `${what} closed`); await page.waitForTimeout(300);
    const log = await page.evaluate(() => window.__measure.stop()), jump = worstJump(log);
    console.log(`  ${what}: ${log.length} steps, ${(Math.max(...log.map((e) => e[1])) * 1000).toFixed(0)} → ${(log.at(-1)[1] * 1000).toFixed(0)} mm; most abrupt step ${jump.mm} mm at ${jump.ratio}x the speed of the steps beside it`);
    check(log.length > 60, `${what}: enough steps to judge (${log.length})`);
    check(jump.ratio < 2.5, `${what}: the lid comes down without a jump (${JSON.stringify(jump)})`);
    await shot(what.replaceAll(' ', '-'));
  }
  // A shell put down where filling lies loose ends up under it without passing through.
  await click(await hole(11));
  const t = await hole(3); await page.mouse.move(t.x, t.y, { steps: 6 }); await page.waitForTimeout(400);
  await page.evaluate(() => {
    const g = window.__game, h = g.holes[3], s = g.held.shell, V = window.__dbg.THREE.Vector3, v = new V(), c = new V();
    window.__measure.record(() => {
      if (g.held) return null;
      const pile = s.filling ?? h.filling, pos = pile.mesh.geometry.attributes.position;
      s.group.updateWorldMatrix(true, false); s.group.getWorldPosition(c); pile.mesh.updateWorldMatrix(true, false);
      // How deep the filling reaches into the shell, taken as a cylinder a little inside its crust.
      let deep = 0, sum = 0;
      for (let i = 0; i < pos.count; i += 2) { v.fromBufferAttribute(pos, i).applyMatrix4(pile.mesh.matrixWorld); sum += v.y; if (Math.hypot(v.x - c.x, v.z - c.z) < 0.031 && v.y > c.y) deep = Math.max(deep, c.y + s.height - v.y); }
      return [sum / Math.ceil(pos.count / 2) - h.pos.y, deep];
    });
  });
  await page.mouse.down(); await page.mouse.up(); await page.waitForTimeout(260); await shot('shell-going-under-loose-filling');
  await waitFor((s) => s.holes[3].solid && !s.holes[3].busy && s.holes[3].settled, 'shell under the loose filling'); await page.waitForTimeout(300);
  const log = await page.evaluate(() => window.__measure.stop()), jump = worstJump(log), deep = Math.max(...log.map((e) => e[2])) * 1000;
  console.log(`  a shell put down on loose filling: ${log.length} steps; filling at most ${deep.toFixed(1)} mm inside the shell on the way, most abrupt step ${jump.mm} mm at ${jump.ratio}x`);
  check(deep < 5, `the shell does not pass through the filling (${deep.toFixed(1)} mm deep)`);
  check(jump.ratio < 2.5, `the filling does not jump (${JSON.stringify(jump)})`);
  check((await snap()).holes[3].fillingMl > 10, 'the filling lies on the shell');
  await shot('shell-under-loose-filling');
});

console.log(errors.length ? 'ERRORS:\n' + [...new Set(errors)].join('\n') : 'console errors: 0');
console.log(failures.length ? `FAILED (${failures.length}):\n  ` + failures.join('\n  ') : 'all checks passed');
await context.close();
await browser.close();
process.exit(failures.length || errors.length ? 1 : 0);
