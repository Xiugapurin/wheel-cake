// Cuts cakes open on the board through real mouse/keyboard input and checks that what runs
// out follows doneness (raw > properly done > over-done), that the knife then goes back to its
// rest clear of the halves, and that the sound matches the crust. Then takes every other kind of
// piece (stuffed, mixed, open, bare shell, filling alone, empty) through the board: click, send
// back, cut, eat. `fit` measures filling against crust and surface over a sweep of shells and
// amounts. Saves a frame sequence per cake.
// Usage: URL=http://127.0.0.1:5183/?shot=1 node scripts/cut.mjs [outPrefix]   (ONLY=raw,done,... to pick cases; BAKE=1 adds a cake baked through normal play)
import { chromium } from 'playwright';
import { cutTexture } from '../src/texture.js';
import { BOUGHT, choose, installMeasure } from './measure.mjs';

const prefix = process.argv[2] ?? 'shots/cut/cut';
const url = process.env.URL ?? 'http://127.0.0.1:5183/?shot=1';
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: Number(process.env.DPR ?? 1), ...(process.env.VIDEO ? { recordVideo: { dir: process.env.VIDEO, size: { width: 1440, height: 900 } } } : {}) });
const page = await context.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 500)); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
await page.goto(url);
await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
await installMeasure(page);
await page.waitForTimeout(2500);

const snap = () => page.evaluate(() => window.__game.snapshot());
const cutting = async () => (await snap()).cutting;
const prompt = () => page.evaluate(() => document.getElementById('prompts').innerText.replace(/\s+/g, ' '));
const cursor = () => page.evaluate(() => document.getElementById('c').style.cursor);
const shot = (label) => page.screenshot({ path: `${prefix}-${label}.png` });
const close = async (label) => { const c = await page.evaluate(() => window.__game.cutting.cakeScreen()); await page.screenshot({ path: `${prefix}-${label}.png`, clip: { x: Math.max(0, c.x - 300), y: Math.max(0, c.y - 210), width: 600, height: 420 } }); };
const click = async (p) => { await page.mouse.move(p.x, p.y, { steps: 8 }); await page.waitForTimeout(180); await page.mouse.down(); await page.waitForTimeout(60); await page.mouse.up(); };
const waitFor = async (fn, label, max = 30000) => { const t0 = Date.now(); for (;;) { const s = await snap(); if (fn(s)) return s; if (Date.now() - t0 > max) throw new Error('timeout waiting for ' + label); await page.waitForTimeout(40); } };
// Turns the view by dragging with the right button.
const orbit = async (az, el) => {
  await page.mouse.move(720, 450); await page.mouse.down({ button: 'right' });
  await page.mouse.move(720 - az / 0.0055, 450 + el / 0.0055, { steps: 12 }); await page.mouse.up({ button: 'right' });
};
const check = (ok, msg) => { if (!ok) { failures.push(msg); console.log('  FAIL', msg); } };
const failures = [];
// While the knife travels back: how far its lowest point over the cake and over the board stays
// above each (mm). Each frame's move is taken in eight parts so the whole path is looked at,
// whatever the frame rate.
const watchKnife = () => page.evaluate(() => {
  const c = window.__game.cutting, v = new window.__dbg.THREE.Vector3(), w = window.__knife = { cake: Infinity, board: Infinity, landed: false };
  const look = () => {
    c.holder.updateMatrixWorld(true);
    c.knife.traverse((o) => {
      const p = o.isMesh && o.visible ? o.geometry.attributes.position : null;
      if (p) for (let i = 0; i < p.count; i += 3) {
        v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
        const dx = v.x - c.center.x, dz = v.z - c.center.z;
        if (Math.hypot(dx, dz) < 0.05) w.cake = Math.min(w.cake, (v.y - c.center.y - c.item.cake.h) * 1000);
        if (Math.abs(dx) < 0.14 && Math.abs(dz) < 0.1) w.board = Math.min(w.board, (v.y - c.center.y) * 1000);
      }
    });
    if (c.holder.position.distanceTo(c.rest.pos) < 0.002) { w.landed = true; delete c._poseKnife; }
  };
  c._poseKnife = function (dt) {
    const pose = Object.getPrototypeOf(this)._poseKnife;
    if (this.item?.stage !== 'cut' || this.knifeState !== 'rest') return pose.call(this, dt);
    for (let k = 0; k < 8 && !w.landed; k++) { pose.call(this, dt / 8); look(); }
  };
});
// Whether anything of the knife stands between the camera and the open cake.
const knifeInView = () => page.evaluate(() => {
  const T = window.__dbg.THREE, c = window.__game.cutting, cam = window.__dbg.camera.position, ray = new T.Raycaster(), to = new T.Vector3();
  for (let x = -0.05; x <= 0.05; x += 0.01) for (let y = 0; y <= 0.04; y += 0.01) {
    to.set(c.center.x + x, c.center.y + y, c.center.z).sub(cam); ray.far = to.length(); ray.set(cam, to.normalize());
    if (ray.intersectObject(c.holder, true).length) return true;
  }
  return false;
});
const heard = () => page.evaluate(() => window.__game.sound.stats.cut);
const ooze = () => page.evaluate(() => { const s = window.__game.sound; return { flow: window.__game.cutting.ooze.flow, time: s.ctx.currentTime - s.oozeFrom, level: s.loops.ooze.gain.gain.value }; });
const AFTER = [0.3, 1, 3, 8];

// Clicks tray cake `i`, changes the view, picks up the knife, cuts, and samples the flow at fixed times after the halves open.
async function cut(label, i) {
  const at = await page.evaluate((i) => { const c = window.__game.tray[i], p = c.group.position; return window.__game.worldScreen(p.x, p.y + c.h * 0.5, p.z); }, i);
  await page.mouse.move(at.x, at.y, { steps: 8 }); await page.waitForTimeout(200);
  check(await cursor() === 'grab', `${label}: grab cursor over the cake on the plate (got ${await cursor()})`);
  await click(at); await choose(page, '放到砧板');
  await waitFor((s) => s.cutting.stage === 'whole', `${label} on the board`);
  await page.waitForTimeout(1300);
  check((await cutting()).viewing, `${label}: cutting view`);
  await shot(`${label}-0-board`);
  // The camera still answers to a drag, the keyboard and the wheel here.
  const cam0 = await page.evaluate(() => ({ ...window.__dbg.rig.cur }));
  await orbit(-0.3, 0.2); await page.mouse.wheel(0, -120);
  await page.waitForTimeout(700);
  const cam1 = await page.evaluate(() => ({ ...window.__dbg.rig.cur }));
  check(Math.abs(cam1.az - cam0.az) > 0.1 && Math.abs(cam1.el - cam0.el) > 0.05 && cam1.dist < cam0.dist - 0.01, `${label}: view changes in the cutting view ${JSON.stringify([cam0, cam1])}`);
  await shot(`${label}-1-view`);
  const slid = () => page.evaluate(() => window.__dbg.rig.panGoal.x), x0 = await slid();
  await page.keyboard.down('d'); await page.waitForFunction((x) => window.__dbg.rig.panGoal.x > x + 0.02, x0, { timeout: 10000 }); await page.keyboard.up('d');
  await page.keyboard.press('r'); await page.waitForTimeout(700);
  check(await slid() === 0, `${label}: R brings the view back over the board`);

  const k = await page.evaluate(() => window.__game.cutting.knifeScreen());
  await page.mouse.move(k.x, k.y, { steps: 8 }); await page.waitForTimeout(200);
  check(await cursor() === 'grab', `${label}: grab cursor over the knife (got ${await cursor()})`);
  await click(k);
  await waitFor((s) => s.cutting.knife === 'held', `${label} knife in hand`);
  const c = await page.evaluate(() => window.__game.cutting.cakeScreen());
  await page.mouse.move(c.x, c.y, { steps: 12 }); await page.waitForTimeout(700);
  console.log(`  prompt with knife: ${await prompt()}`);
  await shot(`${label}-2-knife`);
  await watchKnife();
  await page.mouse.down(); await page.waitForTimeout(60); await page.mouse.up();
  const t0 = Date.now();
  for (const ms of [450, 800, 1150, 1500]) { await page.waitForTimeout(Math.max(0, ms - (Date.now() - t0))); await shot(`${label}-3-cut${ms}`); }
  const out = { label, flow: {} };
  for (const t of AFTER) {
    const s = await waitFor((s) => (s.cutting.flow?.sinceOpen ?? 0) >= t, `${label} +${t}s`, 40000);
    await page.waitForTimeout(250);
    out.flow[t] = (await cutting()).flow;
    await shot(`${label}-4-after${t}s`);
    if (t === 1 || t === 8) await close(`${label}-4-close${t}s`);
    if (t !== 1) continue;
    out.cake = s.cutting.cake; out.sound = await heard();
    await page.mouse.move(c.x + 260, c.y - 40, { steps: 10 });
    await page.waitForFunction(() => window.__knife.landed);
    const back = await page.evaluate(() => window.__knife), rest = (await cutting());
    console.log(`  knife back on its rest by itself, at least ${back.cake.toFixed(1)} mm above the cake and ${back.board.toFixed(1)} mm above the board on the way`);
    check(back.cake > 3 && back.board > 3, `${label}: the knife clears the halves and the board (${JSON.stringify(back)})`);
    check(rest.knife === 'rest' && rest.viewing, `${label}: knife at rest, still in the cutting view`);
    check(!await knifeInView(), `${label}: nothing of the knife in front of the open cake`);
    const bar = await prompt();
    console.log(`  prompt after the cut: ${bar}`);
    check(/返回/.test(bar) && /刀子/.test(bar) && /吃掉/.test(bar) && !/放下/.test(bar), `${label}: prompts of an empty hand (${bar})`);
  }
  const f = out.flow;
  console.log(`  ${label}: doneness ${out.cake.doneness}  filling μ=${out.cake.viscosity} Pa·s τy=${out.cake.yieldStress} Pa  batter μ=${out.cake.batterViscosity} Pa·s (${out.cake.rawBatterMl} ml raw)`);
  for (const t of AFTER) console.log(`    +${t}s: released ${f[t].releasedMl} ml, spread ${f[t].spreadCm2} cm² (board ${f[t].boardAreaCm2}, faces ${f[t].faceAreaCm2}), front ${f[t].frontMm} mm, on board ${f[t].boardMl} ml`);
  // Look at the cut from the other side and from above.
  await page.mouse.wheel(0, -200);
  await orbit(0.8, 0); await page.waitForTimeout(700); await close(`${label}-5-side`);
  await orbit(0, 0.75); await page.waitForTimeout(700); await close(`${label}-6-top`);
  await orbit(-1.45, -1.1); await page.waitForTimeout(800); await close(`${label}-7-low`);
  // It can be picked up again, and Esc puts it down before it leaves the view.
  await page.keyboard.press('4');
  await waitFor((s) => s.cutting.knife === 'held', `${label} knife picked up with 4`);
  await page.keyboard.press('Escape');
  await waitFor((s) => s.cutting.knife === 'rest', `${label} knife down`);
  check((await cutting()).viewing, `${label}: still in the cutting view after putting the knife down`);
  await page.waitForTimeout(250);
  await page.keyboard.press('Escape');
  await waitFor((s) => !s.cutting.viewing, `${label} left the view`);
  await page.waitForTimeout(900);
  return out;
}
const spawn = async (o) => {
  const i = await page.evaluate((o) => window.__dbg.spawnCake(o), o);
  await page.waitForFunction((i) => window.__game.tray[i] && !window.__game.tray[i].moving, i, { timeout: 20000 });
  await page.waitForTimeout(300);
  return i;
};

const only = process.env.ONLY?.split(',');
const want = (k) => !only || only.includes(k);
const CASES = { raw: 0.3, done: 1.0, over: 1.65 };
const results = {};
for (const [label, done] of Object.entries(CASES)) {
  if (!want(label)) continue;
  console.log(`custard, doneness ${done}`);
  const i = await spawn({ done, flavor: 'custard', fillingMl: 34 });
  results[label] = await cut(label, i);
}
if (results.raw && results.done && results.over) {
  for (const t of [3, 8]) {
    const a = results.raw.flow[t], b = results.done.flow[t], c = results.over.flow[t];
    check(a.spreadCm2 > b.spreadCm2 && b.spreadCm2 > c.spreadCm2, `spread at +${t}s ordered raw > done > over (${a.spreadCm2} / ${b.spreadCm2} / ${c.spreadCm2})`);
    check(a.releasedMl > b.releasedMl && b.releasedMl > c.releasedMl, `released at +${t}s ordered raw > done > over (${a.releasedMl} / ${b.releasedMl} / ${c.releasedMl})`);
    check(a.frontMm >= b.frontMm && b.frontMm >= c.frontMm, `front at +${t}s ordered (${a.frontMm} / ${b.frontMm} / ${c.frontMm})`);
  }
  check(results.raw.sound.crust === 'raw' && results.done.sound.crust === 'golden' && results.over.sound.crust === 'charred', 'the cut sounds like the crust');
  check(results.raw.cake.viscosity < results.done.cake.viscosity && results.done.cake.viscosity < results.over.cake.viscosity, 'viscosity rises with doneness');
  console.log(`spread +3s  raw/done/over: ${results.raw.flow[3].spreadCm2} / ${results.done.flow[3].spreadCm2} / ${results.over.flow[3].spreadCm2} cm²`);
  console.log(`spread +8s  raw/done/over: ${results.raw.flow[8].spreadCm2} / ${results.done.flow[8].spreadCm2} / ${results.over.flow[8].spreadCm2} cm²`);
}
if (want('redbean')) {
  console.log('red bean, doneness 1.0');
  results.redbean = await cut('redbean', await spawn({ done: 1.0, flavor: 'redbean', fillingMl: 34 }));
  if (results.done) check(results.redbean.flow[8].releasedMl < results.done.flow[8].releasedMl, 'red bean paste moves less than custard at the same doneness');
}
// The flavours from the shop: what they do when opened, and what is seen of their pieces.
for (const flavor of BOUGHT) {
  if (!want(flavor)) continue;
  console.log(`${flavor}, doneness 1.0`);
  results[flavor] = await cut(flavor, await spawn({ done: 1.0, flavor, fillingMl: 45 }));
}
if (BOUGHT.every((f) => results[f])) {
  const ran = Object.fromEntries(BOUGHT.map((f) => [f, results[f].flow[8].releasedMl]));
  console.log(`  released +8s: ${JSON.stringify(ran)} ml`);
  check(ran.bubbletea > ran.oreo && ran.oreo > ran.lobster && ran.lobster > ran.cheesepotato && ran.cheesepotato < 0.3, `milk tea runs, marshmallow and salad creep, the mash stands (${JSON.stringify(ran)})`);
}
if (want('heaped')) {
  console.log('custard, heaped spoon, doneness 0.88');
  results.heaped = await cut('heaped', await spawn({ done: 0.95, lidDone: 0.8, flavor: 'custard', fillingMl: 64 }));
}
if (process.env.BAKE) {
  // One custard cake made the ordinary way: oil, pour, fill, close, bake, plate. Then cut it.
  console.log('custard, baked through normal play');
  const hole = (i) => page.evaluate((i) => window.__game.holeScreen(i), i);
  const tap = async (p) => { await click(p); await page.waitForTimeout(800); };
  const pourTo = async (i, level) => { const p = await hole(i); await page.mouse.move(p.x, p.y, { steps: 6 }); await page.mouse.down(); await waitFor((s) => s.holes[i].fill >= level, `fill ${i}`, 30000); await page.mouse.up(); };
  await page.evaluate(() => { const r = window.__dbg.rig; r.goal = { az: 0, el: 52 * Math.PI / 180, dist: 0.85 }; r.panGoal.set(0, 0, 0); });
  await page.waitForTimeout(1500);
  await page.keyboard.press('1');
  let p = await hole(5); await page.mouse.move(p.x, p.y, { steps: 4 }); await page.mouse.down(); await page.waitForTimeout(400);
  p = await hole(9); await page.mouse.move(p.x, p.y, { steps: 18 }); await page.waitForTimeout(400); await page.mouse.up();
  await page.keyboard.press('2');
  await pourTo(5, 0.85); await pourTo(9, 0.85);
  await page.keyboard.press('Escape');
  await page.evaluate(() => { const r = window.__dbg.rig; r.goal = { az: -0.1, el: 52 * Math.PI / 180, dist: 1.28 }; r.panGoal.set(-0.25, 0, 0.05); });
  await page.waitForTimeout(1500);
  const pan = () => page.evaluate(() => { const v = new window.__dbg.THREE.Vector3(); window.__game.pans[1].getWorldPosition(v); return window.__game.worldScreen(v.x, v.y - 0.02, v.z); });
  await tap(await pan()); await page.waitForTimeout(1200);
  const q = await pan();
  await page.mouse.move(q.x - 120, q.y - 40, { steps: 5 }); await page.mouse.down();
  for (let k = 0; k < 5; k++) await page.mouse.move(q.x + (k % 2 ? -120 : 120), q.y - 40 + k * 22, { steps: 14 });
  await page.mouse.up(); await page.waitForTimeout(1800);
  console.log(`  spoon ${(await snap()).spoonMl} ml`);
  await tap(await hole(5));
  await page.evaluate(() => { const r = window.__dbg.rig; r.goal = { az: 0, el: 52 * Math.PI / 180, dist: 0.85 }; r.panGoal.set(0, 0, 0); });
  await waitFor((s) => s.holes[9].done >= 0.75, 'lid golden', 240000);
  await page.keyboard.press('3');
  await tap(await hole(9)); await tap(await hole(5));
  await waitFor((s) => s.holes[5].done >= 1.0, 'base golden', 240000);
  await tap(await hole(5));
  await page.keyboard.press('Escape');
  await page.evaluate(() => { const r = window.__dbg.rig; r.goal = { ...r.home }; });
  await waitFor((s) => s.tray >= 1, 'cake on the plate');
  await page.waitForFunction(() => window.__game.tray.every((c) => !c.moving));
  await page.waitForTimeout(1200);
  results.baked = await cut('baked', (await snap()).tray - 1);
  console.log(`  baked cake: ${JSON.stringify(results.baked.cake)}`);
}
// Every kind of piece the plate can hold, taken through the board by clicking.
const PIECES = {
  mixed: { o: { fill: { redbean: 60, custard: 50, taro: 40 } }, shells: 2 },
  stuffed: { o: { fill: { chocolate: 100, peanut: 100, custard: 100 } }, shells: 2 },
  empty: { o: { fillingMl: 0 }, shells: 2 },
  open: { o: { kind: 'open', fill: { redbean: 60, custard: 60 } }, shells: 1 },
  raw_open: { o: { kind: 'open', done: 0.3, fill: { custard: 90 } }, shells: 1 },
  heap: { o: { kind: 'open', fill: { radish: 160, taro: 160 } }, shells: 1 },
  shell: { o: { kind: 'shell' }, shells: 1 },
  raw_shell: { o: { kind: 'shell', done: 0.3 }, shells: 1 },
  filling: { o: { kind: 'filling', fill: { peanut: 50, chocolate: 40 } }, shells: 0 },
  raw_boba: { o: { done: 0.3, fill: { bubbletea: 70 } }, shells: 2, rides: true },
  shop_mix: { o: { fill: { bubbletea: 60, oreo: 60, cheesepotato: 60, lobster: 60 } }, shells: 2, rides: true },
  shop_open: { o: { kind: 'open', fill: { lobster: 80, oreo: 60 } }, shells: 1, rides: true },
  shop_filling: { o: { kind: 'filling', fill: { cheesepotato: 60, bubbletea: 40 } }, shells: 0, rides: true },
};
const finite = (v) => (typeof v === 'number' ? Number.isFinite(v) : v && typeof v === 'object' ? Object.values(v).every(finite) : true);
for (const [label, { o, shells, rides = false }] of Object.entries(PIECES)) {
  if (!want(label) && !want('pieces')) continue;
  const i = await spawn(o), before = (await snap()).tray, piece = (await snap()).trayCakes[i], ml = Object.values(o.fill ?? {}).reduce((a, b) => a + b, 0);
  const onPlate = (i) => page.evaluate((i) => { const c = window.__game.tray[i]; return window.__game.worldScreen(c.x, c.y + c.h * 0.5, c.z); }, i);
  const p = await onPlate(i); await page.mouse.move(p.x, p.y, { steps: 8 }); await page.waitForTimeout(250);
  check(await cursor() === 'grab', `${label}: grab hand on the plate`);
  await click(p); await choose(page, '放到砧板'); await waitFor((s) => s.cutting.stage === 'whole', `${label} on the board`); await page.waitForTimeout(1300);
  // Back to the plate by clicking it, and over again.
  await click(await page.evaluate(() => window.__game.cutting.cakeScreen()));
  await waitFor((s) => s.cutting.stage === 'empty' && s.tray === before, `${label} sent back`); await page.waitForTimeout(900);
  await page.keyboard.press('Escape'); await page.waitForTimeout(1100);
  await click(await onPlate(before - 1)); await choose(page, '放到砧板'); await waitFor((s) => s.cutting.stage === 'whole', `${label} on the board again`); await page.waitForTimeout(1300);
  await close(`piece-${label}-whole`);
  await page.keyboard.press('4'); await waitFor((s) => s.cutting.knife === 'held', `${label}: knife in hand`);
  const c = await page.evaluate(() => window.__game.cutting.cakeScreen()); await page.mouse.move(c.x, c.y, { steps: 10 }); await page.waitForTimeout(600);
  const knife = await page.evaluate(() => { const k = window.__game.cutting; return { blade: k.holder.position.y - k.center.y, h: k.item.cake.h }; });
  check(knife.blade > knife.h + 0.01, `${label}: the knife waits above the piece (${(knife.blade * 1000).toFixed(0)} over ${(knife.h * 1000).toFixed(0)} mm)`);
  await page.mouse.down(); await page.mouse.up();
  await waitFor((s) => s.cutting.stage === 'cut', `${label} cut`);
  await page.mouse.move(c.x + 330, c.y - 60, { steps: 8 });
  await waitFor((s) => (s.cutting.flow?.sinceOpen ?? 0) >= 2, `${label} +2s`, 40000);
  const s = (await cutting()), f = await page.evaluate(() => { const c = window.__game.cutting.item.cut; return { outlines: c.loops.length, solid: c.halves.every((h) => h.children.length > 1), extent: c.loops.flat().reduce((a, p) => Math.max(a, Math.abs(p[0]) / 0.064, p[1] / 0.104), 0) }; });
  await close(`piece-${label}-cut`);
  console.log(`  ${label}: h ${s.cake.h} mm r ${piece.r} mm, ${s.cake.fillingMl} ml ${JSON.stringify(s.cake.flavors)}, released ${s.flow.releasedMl} ml, outlines ${f.outlines}`);
  check(s.cake.shells === shells && Math.abs(s.cake.fillingMl - ml) < Math.max(3, ml * 0.1), `${label}: ${s.cake.shells} shells and ${s.cake.fillingMl} ml on the board`);
  const ride = await page.evaluate(() => {
    const it = window.__game.cutting.item, n = (r) => (r.meshes ?? r.sets.map((s) => s.mesh)), bad = it.riders.flatMap(n).some((m) => [...(m.instanceMatrix ?? m.geometry.attributes.position).array].some((v) => !Number.isFinite(v)));
    return { pieces: it.riders[0].all.length, strings: it.riders[1].sets.length, low: Math.min(0, ...it.riders[0].all.map((p) => p.y)), bad, ran: it.riders[0].all.filter((p) => p.p).length };
  });
  if (rides) console.log(`  ${label}: ${ride.pieces} loose pieces on the faces, ${ride.ran} of them down on the board, ${ride.strings} flavours pulling strings`);
  check(rides === ride.pieces > 0 && !ride.bad && ride.low >= 0, `${label}: loose pieces stand on the faces (${JSON.stringify(ride)})`);
  check(finite(s), `${label}: every number is finite (${JSON.stringify(s)})`);
  check((ml > 0) === (f.outlines > 0) && f.solid, `${label}: the cut shows the filling (${JSON.stringify(f)})`);
  check(f.extent < 1, `${label}: the cut face has room for the whole piece (${f.extent.toFixed(2)})`);
  await page.keyboard.press('z'); await waitFor((s) => s.cutting.stage === 'empty', `${label} eaten`);
  for (let k = 0; k < 3 && (await cutting()).viewing; k++) { await page.keyboard.press('Escape'); await page.waitForTimeout(600); }
  await page.waitForTimeout(900);
  check((await snap()).tray === before - 1, `${label}: gone from the plate`);
  check(await page.evaluate(() => { let n = 0; window.__game.cutting.board.traverse((o) => { if (o.isMesh && o.material.customProgramCacheKey?.() === 'filling') n++; }); return n; }) === 0, `${label}: nothing of it is left on the board`);
}
if (want('fit')) {
  // Any shells with any filling: none of it in front of a crust, none below what the piece stands on.
  console.log('filling against crusts and plate');
  const rows = await page.evaluate(() => {
    const g = window.__game, rows = [], FL = ['custard', 'redbean', 'taro', 'chocolate', 'bubbletea', 'oreo', 'cheesepotato', 'lobster'];
    let k = 0;
    for (const kind of ['whole', 'open']) for (const fill of [0.18, 0.3, 0.4, 0.5, 0.65, 0.9]) for (const ml of [15, 40, 90, 180, 300]) {
      window.__dbg.spawnCake({ kind, flavor: FL[(k++ * 3) % 8], baseFill: fill, lidFill: fill, fillingMl: ml });
      // Taken straight off again: only its shape matters here.
      const c = g.tray.pop(); c.moving = false; g.tweens.list.pop();
      c.group.position.set(0, 3, 0); c.group.quaternion.identity();
      rows.push({ kind, fill, ml, r: c.r * 1000, h: c.h * 1000, ...window.__measure.fit(c) });
      c.group.removeFromParent(); c.base.dispose(); c.lid?.dispose();
    }
    return rows;
  });
  for (const kind of ['whole', 'open']) for (const fill of [...new Set(rows.map((r) => r.fill))]) {
    const of = rows.filter((r) => r.kind === kind && r.fill === fill);
    console.log(`  ${kind.padEnd(5)} shells ${fill}: through lid ${of.map((r) => (r.throughLid * 100).toFixed(0)).join('/')}%  through base ${of.map((r) => (r.throughBase * 100).toFixed(0)).join('/')}%  lowest ${of.map((r) => r.low.toFixed(1)).join('/')} mm   (${of.map((r) => r.ml).join('/')} ml)`);
  }
  for (const r of rows) {
    check(r.throughLid === 0 && r.throughBase === 0, `${r.kind}, shells ${r.fill}, ${r.ml} ml: filling stays behind the crusts (${r.throughLid} / ${r.throughBase})`);
    check(r.low > -0.2, `${r.kind}, shells ${r.fill}, ${r.ml} ml: nothing below the plate (${r.low} mm)`);
  }
  // On top of another cake it stands on that cake, not in it.
  await page.evaluate(() => { for (let k = 0; k < 30; k++) window.__dbg.spawnCake({ fillingMl: 20 }); for (const o of [{ fillingMl: 280, baseFill: 0.4, lidFill: 0.4 }, { fillingMl: 180, flavor: 'chocolate', baseFill: 0.4, lidFill: 0.4 }, { kind: 'open', fillingMl: 200, baseFill: 0.4 }]) window.__dbg.spawnCake(o); });
  await page.waitForTimeout(1500);
  const stacked = await page.evaluate(() => { const t = window.__game.tray; return t.slice(-3).map((c) => ({ up: +((c.y - 0.845) * 1000).toFixed(1), at: [c.x, c.y, c.z], ...window.__measure.fit(c, c.y) })); });
  console.log(`  stacked ${stacked.map((c) => c.up).join('/')} mm up: lowest filling ${stacked.map((c) => c.low).join('/')} mm above the cake below`);
  check(stacked.every((c) => c.up > 20) && stacked.every((c) => c.low > -0.2), `filling of a stacked cake stays above the one below (${JSON.stringify(stacked)})`);
  await page.evaluate(([x, y, z]) => window.__dbg.rig.focus(new window.__dbg.THREE.Vector3(x, y, z), 0.34, 8, 0), stacked[0].at); await page.waitForTimeout(1500); await shot('fit-stacked');
  await page.evaluate(() => { window.__dbg.rig.unfocus(); window.__game.clearTray(); }); await page.waitForTimeout(1500);
}
if (want('sound')) {
  // One quick cut per crust class, with the filling running from none to heaped.
  console.log('cut sounds');
  const missed = await page.evaluate(() => window.__game.sound.stats.failed);
  check(!missed.length, `all sound files load (${missed})`);
  for (const [crust, done, fillingMl, runs] of [['raw', 0.3, 0, true], ['soft', 0.7, 15, true], ['golden', 1.0, 30, true], ['crusty', 1.35, 64, false], ['charred', 1.7, 100, false]]) {
    const i = await spawn({ done, flavor: 'custard', fillingMl });
    await click(await page.evaluate((i) => { const c = window.__game.tray[i], p = c.group.position; return window.__game.worldScreen(p.x, p.y + c.h * 0.5, p.z); }, i)); await choose(page, '放到砧板');
    await waitFor((s) => s.cutting.stage === 'whole', `${crust} cake on the board`);
    await page.waitForTimeout(1000);
    await page.keyboard.press('4');
    const c = await page.evaluate(() => window.__game.cutting.cakeScreen());
    await page.mouse.move(c.x, c.y, { steps: 8 }); await page.waitForTimeout(400);
    const cracks = await page.evaluate(() => window.__game.sound.stats.played.crack ?? 0);
    await page.mouse.down(); await page.waitForTimeout(60); await page.mouse.up();
    await waitFor((s) => s.cutting.stage === 'cut', `${crust} cake cut`);
    const s = await heard(), cracked = (await page.evaluate(() => window.__game.sound.stats.played.crack ?? 0)) - cracks;
    console.log(`  doneness ${done}, ${fillingMl} ml: ${s.layers.join(' + ')}, wet ${s.wet.toFixed(2)}, crack ${s.crack}`);
    check(s.crust === crust && s.layers.includes(crust), `doneness ${done} sounds ${crust} (${JSON.stringify(s)})`);
    check(s.layers.includes('wet') === (fillingMl > 0 && crust !== 'charred'), `wet layer only with filling, and none in ash (${JSON.stringify(s)})`);
    check(cracked === (s.crack > 0 ? 1 : 0), `the crust cracks only when crisp (${crust}: ${cracked})`);
    const o = await ooze();
    console.log(`  running ${o.flow.toFixed(2)} ml/s, heard at ${o.level.toFixed(3)}`);
    check(runs ? o.flow > 0.05 && o.level > 0.01 : o.flow < 0.05 && o.level < 0.01, `what runs out is heard, and only that (${crust}: ${JSON.stringify(o)})`);
    if (crust === 'raw' || crust === 'golden') {
      await page.waitForFunction(() => { const s = window.__game.sound; return s.ctx.currentTime - s.oozeFrom >= 2.3; }, null, { timeout: 20000 });
      const late = await ooze();
      console.log(`  after ${late.time.toFixed(1)} s running ${late.flow.toFixed(2)} ml/s, heard at ${late.level.toFixed(3)}`);
      check(late.flow > 0.05 && late.level < 0.01, `two seconds of ooze are heard, however long it runs (${crust}: ${JSON.stringify(late)})`);
    }
    await page.keyboard.press('z');
    await waitFor((s) => s.cutting.stage === 'empty', 'board eaten');
    await page.keyboard.press('Escape');
    await waitFor((s) => !s.cutting.viewing, 'left the view');
    await page.waitForTimeout(900);
    const quiet = await page.waitForFunction(() => window.__game.cutting.ooze.flow === 0 && window.__game.sound.loops.ooze.gain.gain.value < 0.01, null, { timeout: 5000 }).then(() => true, () => false);
    check(quiet, `the ooze falls silent once the cake is eaten (${crust}: ${JSON.stringify(await ooze())})`);
  }
  // Cakes with a part missing.
  const only = cutTexture({ shells: [], fillingMl: 20 }), one = cutTexture({ shells: [{ done: 1.4, fill: 0.8 }], fillingMl: 0 }), mixed = cutTexture({ shells: [{ done: 0.9, fill: 0.8 }, { done: 1.7, fill: 0.8 }], fillingMl: 200 });
  check(only.crust === null && only.wet > 0.5, `filling alone is only wet (${JSON.stringify(only)})`);
  check(one.crust === 'crusty' && one.wet === 0, `one bare shell (${JSON.stringify(one)})`);
  check(mixed.crust === 'crusty' && mixed.wet > 0.7, `one burnt side (${JSON.stringify(mixed)})`);
  check(cutTexture({ shells: [], fillingMl: 0 }).wet === 0, 'nothing at all is silent');
}
if (want('ash')) {
  // Burnt right through, it falls to ash; anything short of that is cut in two.
  console.log('burnt cakes');
  const CASES = {
    burnt: { o: { done: 1.8, flavor: 'redbean', fillingMl: 45 }, ash: true }, just: { o: { done: 1.7, flavor: 'custard', fillingMl: 30 }, ash: true }, stuffed: { o: { done: 2.2, fill: { chocolate: 100, taro: 120 } }, ash: true },
    bare: { o: { kind: 'shell', done: 1.9 }, ash: true }, open: { o: { kind: 'open', done: 1.9, fill: { bubbletea: 60 } }, ash: true },
    dark: { o: { done: 1.6, fillingMl: 30 }, ash: false }, half: { o: { done: 1.9, lidDone: 1.0, fillingMl: 30 }, ash: false }, filling: { o: { kind: 'filling', done: 2, fill: { peanut: 60 } }, ash: false },
  };
  for (const [label, { o, ash }] of Object.entries(CASES)) {
    const i = await spawn(o), before = (await snap()).tray;
    await click(await page.evaluate((i) => { const c = window.__game.tray[i]; return window.__game.worldScreen(c.x, c.y + c.h * 0.5, c.z); }, i)); await choose(page, '放到砧板');
    await waitFor((s) => s.cutting.stage === 'whole', `${label} on the board`); await page.waitForTimeout(1200);
    await page.keyboard.press('4'); const c = await page.evaluate(() => window.__game.cutting.cakeScreen()); await page.mouse.move(c.x, c.y, { steps: 8 }); await page.waitForTimeout(400);
    const heardBefore = await page.evaluate(() => window.__game.sound.stats.played.crumble ?? 0);
    await page.mouse.down(); await page.waitForTimeout(60); await page.mouse.up(); await page.mouse.move(c.x + 330, c.y - 60, { steps: 8 });
    await waitFor((s) => s.cutting.stage === 'cut', `${label} cut`); await page.waitForTimeout(900);
    const s = await cutting(), r = await page.evaluate(() => {
      const it = window.__game.cutting.item, a = it.ash, B = window.__game.cutting.board.children[0].geometry; if (!a) return { ash: false, halves: it.cut.halves.length };
      B.computeBoundingBox(); const b = B.boundingBox; let low = Infinity, sunk = 0, out = 0, n = 0;
      for (const m of a.group.children) { const at = m.geometry.attributes.aTo, look = m.geometry.attributes.aLook; if (!at) continue; for (let i = 0; i < at.count; i++) { n++; const x = at.getX(i), y = at.getY(i), z = at.getZ(i); low = Math.min(low, y); if (Math.abs(y - a.at(x, z)) > 1e-5) sunk++; if (Math.abs(x) + look.getW(i) > b.max.x || Math.abs(z) + look.getW(i) > b.max.z) out++; } }
      return { ash: true, n, low, sunk, out, cakeLeft: !!a.cake, heap: +(a.height * 1000).toFixed(1), shown: a.heap.visible && a.heap.position.y === 0 };
    });
    const crumbled = await page.evaluate(() => window.__game.sound.stats.played.crumble ?? 0) - heardBefore, bar = await prompt();
    await close(`ash-${label}`); console.log(`  ${label}: ${JSON.stringify(r)}`);
    check(r.ash === ash, `${label}: ${ash ? 'falls to ash' : 'is cut in two'}`);
    if (ash) {
      check(s.ash === 2 && !s.flow && r.n > 4000 && !r.cakeLeft && r.shown, `${label}: nothing but ash is left (${JSON.stringify([s, r])})`);
      check(r.low >= 0 && r.sunk === 0 && r.out === 0, `${label}: every piece lies on the heap or the board (${JSON.stringify(r)})`);
    }
    check(crumbled === (ash ? 1 : 0), `${label}: heard crumbling only when it does (${crumbled})`);
    check(ash ? /清掉/.test(bar) && !/吃掉/.test(bar) : /吃掉/.test(bar), `${label}: ash is not offered as food (${bar})`);
    await waitFor((s) => s.cutting.knife === 'rest', `${label}: knife back`);
    await page.keyboard.press('z'); await waitFor((s) => s.cutting.stage === 'empty', `${label} cleared`);
    const clean = await page.waitForFunction(() => !window.__dbg.scene.getObjectByName('ash'), null, { timeout: 10000 }).then(() => true, () => false);
    check(clean && (await snap()).tray === before - 1, `${label}: the board is clean again`);
    await page.keyboard.press('Escape'); await waitFor((s) => !s.cutting.viewing, 'left the view'); await page.waitForTimeout(900);
  }
}
if (want('z')) {
  // Z eats whatever is on the board.
  const before = (await snap()).tray;
  const i = await spawn({ done: 1.0, flavor: 'chocolate', fillingMl: 30 });
  const at = await page.evaluate((i) => { const c = window.__game.tray[i], p = c.group.position; return window.__game.worldScreen(p.x, p.y + c.h * 0.5, p.z); }, i);
  await click(at); await choose(page, '放到砧板');
  await waitFor((s) => s.cutting.stage === 'whole', 'whole cake on the board');
  await page.keyboard.press('z');
  await waitFor((s) => s.cutting.stage === 'empty', 'board eaten');
  await page.waitForTimeout(1000);
  check((await snap()).tray === before, 'an eaten cake does not come back to the plate');
  await page.keyboard.press('Escape'); await page.waitForTimeout(600);
  // The next cake, clicked while a runny one is still being eaten, comes to a clean board.
  for (const o of [{ done: 0.3, flavor: 'custard', fillingMl: 60 }, { done: 1, fillingMl: 20 }]) await spawn(o);
  const first = (await snap()).tray - 2, onPlate = (i) => page.evaluate((i) => { const c = window.__game.tray[i]; return window.__game.worldScreen(c.x, c.y + c.h * 0.5, c.z); }, i);
  await click(await onPlate(first)); await choose(page, '放到砧板'); await waitFor((s) => s.cutting.stage === 'whole', 'runny cake on the board'); await page.waitForTimeout(1300);
  await page.keyboard.press('4'); await page.waitForTimeout(300);
  const c = await page.evaluate(() => window.__game.cutting.cakeScreen()); await page.mouse.move(c.x, c.y, { steps: 8 }); await page.waitForTimeout(400); await page.mouse.down(); await page.mouse.up();
  await waitFor((s) => s.cutting.stage === 'cut' && s.cutting.flow.sinceOpen >= 2.5 && s.cutting.flow.boardMl > 1, 'a puddle on the board');
  // Turned toward the display plate, so the other cake can be clicked from here.
  await page.evaluate(() => { const r = window.__dbg.rig; r.goal = { az: 0.2, el: 0.7, dist: 0.8 }; }); await page.waitForTimeout(1500);
  const next = await onPlate((await snap()).tray - 1); await page.mouse.move(next.x, next.y, { steps: 6 }); await page.waitForTimeout(250);
  await click(next); await page.waitForTimeout(150);
  await page.keyboard.press('z'); await page.waitForTimeout(80); await choose(page, '放到砧板');
  await waitFor((s) => s.cutting.stage === 'whole', 'the next cake on the board'); await page.waitForTimeout(600);
  const left = await page.evaluate(() => { const o = window.__game.cutting.ooze; return { shown: o.boardMesh.visible, ml: +(o.board.stats.volume * 1e6).toFixed(1) }; });
  console.log(`  next cake while eating a runny one: ${left.shown ? `${left.ml} ml of the old one still on the board` : 'clean board'}`);
  check(!left.shown, `the old puddle is gone when the next cake arrives (${JSON.stringify(left)})`);
  await shot('next-cake-on-a-clean-board');
  await page.keyboard.press('Escape'); await page.waitForTimeout(600);
}
console.log(errors.length ? 'ERRORS:\n' + [...new Set(errors)].join('\n') : 'console errors: 0');
console.log(failures.length ? `FAILED (${failures.length}):\n  ` + failures.join('\n  ') : 'all checks passed');
await context.close();
await browser.close();
process.exit(failures.length || errors.length ? 1 : 0);
