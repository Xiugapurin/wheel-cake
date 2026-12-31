// Plays the whole game with touches only, upright and sideways, and checks that every view and
// button fits screens of many shapes.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { heads, checkHeads } from './measure.mjs';

const url = process.env.URL ?? 'http://127.0.0.1:5183/?shot=1';
const prefix = process.argv[2] ?? 'shots/phone';
const parts = (process.env.ONLY ?? 'shapes,heads,upright,sideways').split(',');
const LIFT = 62;
const BUY = ['bubbletea', 'oreo', 'cheesepotato', 'lobster'];
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const errors = [];
let checks = 0;
const ok = (cond, label) => { checks++; assert.ok(cond, label); };

async function open(width, height) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage(), cdp = await ctx.newCDPSession(page);
  // iPhones have neither of these.
  await page.addInitScript(() => {
    const get = WebGL2RenderingContext.prototype.getExtension;
    WebGL2RenderingContext.prototype.getExtension = function (n) { return n === 'OES_texture_float_linear' || n === 'EXT_float_blend' ? null : get.call(this, n); };
  });
  const net = { bytes: 0, urls: [] };
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 500)); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await cdp.send('Network.enable');
  cdp.on('Network.loadingFinished', (e) => { net.bytes += e.encodedDataLength; });
  cdp.on('Network.requestWillBeSent', (e) => net.urls.push(new URL(e.request.url).pathname));
  await page.goto(url);
  const start = page.getByRole('button', { name: '開始' });
  await start.waitFor({ timeout: 120000 });
  const loaded = net.bytes;
  await start.tap();
  await page.waitForFunction(() => window.__ready === true);
  const G = (fn, arg) => page.evaluate(fn, arg);
  // Customers come when a part asks for one; their arrival is announced where the hints are.
  await G(() => { const s = window.__dbg.service; s.pause = 1e9; s.pace = 3; });
  const send = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, id) => ({ x: p.x, y: p.y, id })) });
  // Waits in game time, so a slow machine changes nothing.
  const rest = async (s) => { const t = await G(() => window.__game.time); await page.waitForFunction(([t, s]) => window.__game.time - t >= s, [t, s], { timeout: 120000 }); };
  // A new screen shape has arrived only once the camera has it.
  const settle = () => page.waitForFunction(() => { const r = window.__dbg.rig; return Math.abs(r.camera.aspect - innerWidth / innerHeight) < 1e-3 && r.focusPos.distanceTo(r.focusTarget) < 5e-4 && Math.abs(r.cur.dist - r.goal.dist) < 5e-4 && Math.abs(r.cur.el - r.goal.el) < 2e-3 && Math.abs(r.cur.az - r.goal.az) < 2e-3; });
  const tap = async (p) => { await send('touchStart', [p]); await page.waitForTimeout(50); await send('touchEnd', []); await rest(0.1); };
  const drag = async (pts, ms) => {
    await send('touchStart', [pts[0]]); await rest(0.25);
    for (const p of pts.slice(1)) { await send('touchMove', [p]); await page.waitForTimeout(ms / pts.length); }
    await send('touchEnd', []);
  };
  const press = async (name) => { await page.locator('#hud').getByRole('button', { name, exact: true }).tap(); await rest(0.05); await settle(); };
  const hint = () => G(() => { const b = document.getElementById('badge'); return b.classList.contains('on') ? b.textContent : null; });
  const at = (x, y, z) => G((v) => window.__game.worldScreen(...v), [x, y, z]);
  const cup = (i) => G((i) => window.__game.holeScreen(i), i);
  const tub = (i) => G((i) => { const g = window.__game, c = g.pans[i].getWorldPosition(new window.__dbg.THREE.Vector3()); return g.worldScreen(c.x, c.y - 0.02, c.z); }, i);
  // The game follows a turn with the resize event, which comes after the window has its new size.
  const turnedTo = (w, h) => page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h && Math.abs(window.__dbg.camera.aspect - w / h) < 1e-6, [w, h]);
  const choose = async (name) => { await page.getByRole('menuitem', { name, exact: true }).tap(); await rest(0.05); };
  const snap = () => G(() => window.__game.snapshot());
  const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 180000 });
  await settle();
  return { ctx, page, G, net, loaded, send, rest, settle, tap, drag, press, hint, at, cup, tub, snap, until, choose, turnedTo };
}
const below = (p) => ({ x: p.x, y: p.y + LIFT });
const line = (a, b, n) => Array.from({ length: n }, (_, i) => ({ x: a.x + (b.x - a.x) * i / (n - 1), y: a.y + (b.y - a.y) * i / (n - 1) }));

// ---- every view and button on many screens ----
if (parts.includes('shapes')) {
  const P = await open(390, 664), { G, page } = P;
  const big = P.net.urls.filter((u) => /\/assets\/(textures|hdri)\//.test(u) && !/\/small\//.test(u));
  ok(!big.length, `a phone loads the small pictures only: ${big.slice(0, 3)}`);
  console.log(`loaded before the start button: ${(P.loaded / 1e6).toFixed(1)} MB`);
  ok(P.loaded < 10e6, 'under 10 MB to download');
  ok(await G(() => window.__game.sound.ctx?.state === 'running'), 'the start button turns the sound on');
  await G(() => { for (let k = 0; k < 3; k++) window.__dbg.spawnCake({ fillingMl: 40 }); });
  // The widest slip there is, with the six flavours one starts with and with all of them.
  const ask = async (flavors) => { await G((f) => window.__dbg.setOrder({ lines: f.map((flavor) => ({ flavor, n: 2 })), band: 'golden' }), flavors); await P.until(() => window.__game.service.state === 'waiting'); };
  await ask(['chocolate', 'redbean', 'custard']);
  for (const bought of [false, true]) for (const [w, h] of [[320, 454], [360, 560], [390, 664], [390, 844], [430, 932], [568, 232], [667, 331], [740, 320], [844, 340], [932, 430], [820, 1180], [1180, 820]]) {
    await page.setViewportSize({ width: w, height: h });
    await P.turnedTo(w, h);
    if (bought && w === 320) await G((ids) => { const s = window.__game.store; s.earn(1000); for (const id of ids) s.buy(`flavor:${id}`, 100); }, BUY);
    const coins = bought ? 88888 : 8888;
    await G((n) => { const s = window.__game.store; s.earn(n - s.coins); }, coins);
    if (bought && w === 320) await ask(['cheesepotato', 'lobster', 'chocolate']);
    const seen = [];
    for (const view of bought ? ['tubs', 'scoop'] : ['tubs', 'grill', 'plate', 'guest', 'board', 'scoop']) {
      await G((v) => {
        const g = window.__game;
        if (g.cutting.viewing) g.cutting.leave();
        if (g.mode === 'scoop') g._exitScoop(true);
        if (v === 'board') { g.cutting.take(g.tray[0]); } else if (v === 'scoop') { g.cutting.clear(); g._enterScoop(g.pans[8].visible ? 8 : 4); } else g.touch.show(v);
      }, view);
      await P.settle(); await P.rest(0.9);
      const r = await G(() => {
        const g = window.__game, { rig, camera, THREE: T } = window.__dbg, f = rig.framed, s = rig.stage.getBoundingClientRect();
        const pts = []; for (const i of [-0.5, 0.5]) for (const j of [-0.5, 0.5]) pts.push(g.worldScreen(f.at.x + i * f.w, f.at.y + (f.tall ? j * f.d : 0), f.at.z + (f.tall ? 0 : j * f.d)));
        const rect = (e) => { const b = e.getBoundingClientRect(); return { t: e.textContent || 'mute', x0: b.left, x1: b.right, y0: b.top, y1: b.bottom }; };
        const badge = document.getElementById('badge');
        return {
          out: Math.max(...pts.map((p) => Math.max(s.left - p.x, p.x - s.right, s.top - p.y, p.y - s.bottom))),
          fill: Math.max((Math.max(...pts.map((p) => p.x)) - Math.min(...pts.map((p) => p.x))) / s.width, (Math.max(...pts.map((p) => p.y)) - Math.min(...pts.map((p) => p.y))) / s.height),
          y: camera.position.y, ceiling: rig.ceiling, turned: rig.turned,
          buttons: [...document.querySelectorAll('#hud button')].filter((b) => b.offsetParent).map(rect), badge: badge.classList.contains('on') ? rect(badge) : null, slip: rect(document.getElementById('ticket')), lines: [...document.querySelectorAll('#ticket .ln, #ticket .dn')].map(rect),
          purse: { ...rect(document.getElementById('purse')), t: document.querySelector('#purse b').textContent },
          face: (() => { const h = g.service.guest.headPoint(new T.Vector3()); const p = g.worldScreen(h.x, h.y, h.z); return p.x > s.left && p.x < s.right && p.y > s.top && p.y < s.bottom; })(),
        };
      });
      const label = `${view}${bought ? ' with every flavour' : ''} on ${w}x${h}`;
      if (view === 'tubs') ok(await G(() => { const g = window.__game, f = window.__dbg.rig.framed, P = g.pans.filter((p) => p.visible).map((p) => p.position.x); return P.length === (g.store.owned.size ? 10 : 6) && Math.abs(Math.min(...P) - 0.079 - (f.at.x - f.w / 2)) < 1e-6 && Math.abs(Math.max(...P) + 0.079 - (f.at.x + f.w / 2)) < 1e-6; }), `${label}: frames the tubs there are`);
      ok(r.out < 1.5 && r.fill > 0.7, `${label}: fits the free part of the screen (${r.out.toFixed(1)} px over, fills ${(r.fill * 100).toFixed(0)} %)`);
      ok(r.y < r.ceiling, `${label}: the camera is under the awning (${r.y.toFixed(2)} m)`);
      ok(!r.turned, `${label}: the view is at rest`);
      for (const b of r.buttons) ok(b.x0 >= 0 && b.y0 >= 0 && b.x1 <= w && b.y1 <= h && b.x1 - b.x0 >= 40 && b.y1 - b.y0 >= 40, `${label}: button ${b.t} is on the screen and big enough (${JSON.stringify(b)})`);
      ok(r.slip.x0 >= 0 && r.slip.x1 <= w && r.slip.y0 >= 0 && r.slip.y1 <= h, `${label}: the order is on the screen (${JSON.stringify(r.slip)})`);
      ok(r.lines.every((l) => l.x0 >= r.slip.x0 && l.x1 <= r.slip.x1 && l.y0 >= r.slip.y0 && l.y1 <= r.slip.y1), `${label}: all of the order is on its slip (${JSON.stringify([r.slip, ...r.lines])})`);
      ok(r.purse.t === String(coins), `${label}: the purse shows ${coins} (${r.purse.t})`);
      ok(Math.max(r.purse.x0 - r.slip.x1, r.slip.x0 - r.purse.x1, r.purse.y0 - r.slip.y1, r.slip.y0 - r.purse.y1) >= 6, `${label}: the order and the purse stand apart (${JSON.stringify([r.slip, r.purse])})`);
      if (view === 'guest') ok(r.face, `${label}: the customer's face is in view`);
      const all = [...r.buttons, { ...r.slip, t: 'the order' }, ...(r.badge ? [r.badge] : [])];
      for (let i = 0; i < all.length; i++) for (let j = 0; j < i; j++) { const a = all[i], b = all[j]; ok(Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) < 1 || Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) < 1, `${label}: ${a.t} and ${b.t} do not overlap`); }
      if (r.badge) ok(r.badge.x0 >= 0 && r.badge.x1 <= w, `${label}: the line at the top fits (${JSON.stringify(r.badge)})`);
      seen.push(`${view} ${(r.fill * 100).toFixed(0)}%`);
      if (process.env.SHOTS) await page.screenshot({ path: `${prefix}-${w}x${h}-${view}${bought ? '-bought' : ''}.png` });
    }
    console.log(`${w}x${h}${bought ? ', everything bought' : ''}: ${seen.join('  ')}`);
  }
  await P.ctx.close();
}

// ---- every animal whole behind the 客人 tab ----
if (parts.includes('heads')) for (const [w, h] of [[390, 844], [390, 664], [844, 340]]) {
  const P = await open(w, h);
  await P.press('客人');
  checkHeads(await heads(P.page), `${w}x${h}`, ok);
  await P.ctx.close();
}

// ---- the whole game by finger ----
for (const [name, w, h] of [['upright', 390, 664], ['sideways', 844, 340]]) {
  if (!parts.includes(name)) continue;
  const P = await open(w, h), { G, page, snap, press, tap, drag, cup, rest } = P;
  const shot = (n) => page.screenshot({ path: `${prefix}-${name}-${n}.png` });
  ok(await G(() => window.__game.tool === null && !window.__dbg.rig.turned), `${name}: starts at the grill with an empty hand`);

  // Oil, along the back row.
  await press('油刷'); ok(await P.hint() === '長按拖曳抹油', `${name}: says how to oil`);
  let a = below(await cup(0)), z = below(await cup(3));
  await drag([...line(a, z, 14), ...line(z, a, 14)], 1500);
  await rest(0.3);
  let s = await snap(); console.log(`${name}: oil in the back row ${s.holes.slice(0, 4).map((h) => h.oil)}`);
  ok(s.holes.slice(0, 4).every((h) => h.oil > 0.05), `${name}: the brush oils the cups above the finger`);
  ok(await G(() => !window.__game.acting && !window.__dbg.rig.turned), `${name}: the brush stops with the finger, and the view stays`);

  // Two fingers with the pot in hand turn the view and spill nothing.
  await press('麵糊'); await rest(0.4);
  const c = await cup(5), pinch = (d, turn) => [{ x: c.x - d, y: c.y + turn }, { x: c.x + d, y: c.y + turn }];
  await P.send('touchStart', [pinch(30, 0)[0]]); await page.waitForTimeout(60); await P.send('touchStart', pinch(30, 0));
  for (let k = 1; k <= 12; k++) { await P.send('touchMove', pinch(30 + k * 3, k * 3)); await page.waitForTimeout(25); }
  await rest(0.5); await P.send('touchEnd', []); await rest(0.3);
  s = await snap();
  ok(s.holes.every((h) => h.fill === 0 && h.spillMm === 0), `${name}: a pinch pours nothing`);
  ok(await G(() => { const r = window.__dbg.rig; return r.goal.dist < r.focusHome.dist * 0.9 && r.goal.el > r.focusHome.el && r.turned; }), `${name}: a pinch zooms and turns`);
  await press('回正'); ok(await G(() => !window.__dbg.rig.turned), `${name}: and the view can be set straight`);
  ok(!(await page.locator('#hud').getByRole('button', { name: '回正' }).isVisible()), `${name}: the button for it goes away`);

  // Batter lands above the finger, in the cup that was aimed at.
  await G(() => {
    const g = window.__game, t = window.__pour = {};
    g.dom.addEventListener('pointerdown', () => { t.down = performance.now(); t.from = 0; });
    const watch = () => { if (g.pouring) t.from ||= performance.now(); requestAnimationFrame(watch); };
    watch();
  });
  for (const i of [0, 1, 4, 5, 8]) {
    const p = below(await cup(i));
    await P.send('touchStart', [p]);
    await P.until(() => window.__pour.from > 0);
    const wait = await G(() => window.__pour.from - window.__pour.down);
    ok(wait > 290, `${name}: nothing pours the moment a finger lands (${wait.toFixed(0)} ms)`);
    const off = await G((p) => { const g = window.__game, q = g.pourAim.point, s = g.worldScreen(q.x, q.y, q.z); return Math.hypot(s.x - p.x, s.y - p.y); }, { x: p.x, y: p.y - LIFT });
    ok(off < 1.5, `${name}: the cross is right above the finger (${off.toFixed(2)} px off)`);
    if (i === 5) await shot('pour');
    await P.until((i) => window.__game.batter.stats[i].fill > 0.7, i);
    await P.send('touchEnd', []); await rest(0.1);
    ok(await G(() => !window.__game.pouring), `${name}: it stops with the finger`);
  }
  s = await snap(); console.log(`${name}: batter ${s.holes.map((h) => h.fill)}`);
  ok(s.holes.every((h, i) => ([0, 1, 4, 5, 8].includes(i) ? h.fill > 0.6 : h.fill < 0.05)), `${name}: batter is in the five cups aimed at and nowhere else`);

  // Filling: two flavours on one spoon.
  await press('餡料'); ok(await G(() => window.__game.tool === null), `${name}: the pot is put down on the way to the tubs`);
  const scoop = async (i) => {
    await tap(await P.tub(i));
    // The view is sent on its way once more, so that this does not hang on how fast it gets there.
    const early = await G((i) => { const g = window.__game; g._enterScoop(i); g.touch._tap(innerWidth / 2, 4); return { mode: g.mode, over: g.touch._overTub() }; }, i);
    ok(early.mode === 'scoop' && !early.over, `${name}: a tap beside tub ${i} on the way there does not leave it (${JSON.stringify(early)})`);
    await P.settle();
    ok(await G((i) => window.__game.mode === 'scoop' && window.__game.pan === i, i), `${name}: a tap opens tub ${i}`);
    const m = below(await P.tub(i)), d = 55;
    await tap({ x: m.x, y: m.y - LIFT }); ok(await G(() => window.__game.mode === 'scoop'), `${name}: a tap in the tub does not close it`);
    await drag([...line({ x: m.x - d, y: m.y }, { x: m.x + d, y: m.y }, 14), ...line({ x: m.x + d, y: m.y - 25 }, { x: m.x - d, y: m.y - 25 }, 14)], 1400);
    if (i === 1) await shot('scoop');
    await P.until(() => window.__game.mode === 'grill'); await P.settle();
  };
  await scoop(1);
  let ml = await G(() => window.__game.spoon.ml); console.log(`${name}: one drag brings up ${ml.toFixed(0)} ml`);
  ok(ml > 25, `${name}: a drag fills the spoon`);
  ok(await G(() => window.__dbg.rig.station === 'grill'), `${name}: and the view goes back to the grill with it`);
  await press('餡料'); ok(await P.hint() === '可以再加一種餡料', `${name}: a loaded spoon can take more`);
  await scoop(0);
  ok(Object.keys((await snap()).spoonFlavors).length === 2, `${name}: two flavours on the spoon`);
  await tap(await cup(0)); await P.until(() => window.__game.snapshot().holes[0].fillingMl > 20); await rest(0.6);
  // What the cup cannot hold runs over to its neighbours.
  s = await snap(); ok(Object.keys(s.holes[0].flavors).length === 2 && s.holes.slice(1).every((h) => h.fillingMl < s.holes[0].fillingMl / 10), `${name}: a tap drops it in the cup under the finger (${s.holes.map((h) => h.fillingMl)})`);

  // Filling carried by a dragged spoon goes where the spoon is; in an empty cup it can be cleared.
  await press('餡料'); await scoop(3);
  a = below(await cup(6)); z = below(await cup(11));
  await drag(line(a, z, 14), 700);
  await P.until(() => window.__game.snapshot().holes[11].fillingMl > 5); await rest(0.8);
  ok(true, `${name}: letting go of a dragged spoon empties it where it is`);
  // A flavour bought while looking at the tubs is there at once, and works like the others.
  await press('餡料'); await G(() => { const s = window.__game.store; s.earn(500); s.buy('flavor:lobster', 320); }); await P.settle(); await shot('bought');
  await scoop(9); ok(Object.keys((await snap()).spoonFlavors).join() === 'lobster', `${name}: a flavour just bought can be scooped`);
  await tap(await cup(11)); await P.until(() => window.__game.snapshot().holes[11].flavors.lobster > 5); await rest(0.6);
  await press('清理'); await rest(0.5);
  ok((await snap()).holes[11].fillingMl === 0, `${name}: loose filling can be cleared`);
}
for (const [name, w, h] of [['upright', 390, 664], ['sideways', 844, 340]]) {
  if (!parts.includes(name)) continue;
  const P = await open(w, h), { G, page, snap, press, tap, drag, cup, rest } = P;
  const shot = (n) => page.screenshot({ path: `${prefix}-${name}-${n}.png` });
  await press('麵糊'); await rest(0.4);
  for (const i of [0, 1, 4, 5]) {
    await P.send('touchStart', [below(await cup(i))]);
    await P.until((i) => window.__game.batter.stats[i].fill > 0.75, i);
    await P.send('touchEnd', []);
  }
  await press('鐵籤'); await tap(await cup(0));
  ok(await P.hint() === '麵糊還沒凝固' && await G(() => !window.__game.held), `${name}: says why wet batter cannot be lifted`);
  await G(() => { const g = window.__game; g.selectTool('fill'); g.spoon.stock('custard', 45); });
  await tap(await cup(0)); await P.until(() => window.__game.snapshot().holes[0].fillingMl > 20);
  await P.until(() => [0, 1, 4, 5].every((i) => window.__game.batter.stats[i].done > 0.6));
  await press('鐵籤');
  await tap(await cup(1)); await rest(0.4); ok(await G(() => !!window.__game.held), `${name}: a tap lifts a shell`);
  await shot('lift');
  await tap(await cup(0)); await P.until(() => window.__game.holes[0].shell?.lid && !window.__game.holes[0].busy);
  ok(true, `${name}: a tap closes the cake`);
  // By dragging: the shell follows above the finger and closes where it is let go.
  await tap(await cup(5)); await rest(0.4);
  await drag(line(below(await cup(5)), below(await cup(4)), 14), 700);
  await P.until(() => window.__game.holes[4].shell?.lid && !window.__game.holes[4].busy);
  ok(true, `${name}: a dragged shell closes the cake it is let go over`);
  ok(await P.hint() === '點紅豆餅放到盤子', `${name}: says the cake can go to the plate`);
  await tap(await cup(0)); await tap(await cup(4));
  await P.until(() => window.__game.tray.length === 2 && window.__game.tray.every((c) => !c.moving));

  // Plate, board, knife.
  await press('盤子'); ok(await G(() => window.__game.tool === null), `${name}: the skewer is put down on the way to the plate`);
  const cake = (i) => G((i) => { const c = window.__game.tray[i]; return window.__game.worldScreen(c.x, c.y + c.h / 2, c.z); }, i);
  const onBoard = () => P.until(() => window.__game.cutting.item?.stage === 'whole');
  await tap(await cake(0)); await P.choose('放到砧板'); await onBoard(); await P.settle();
  ok(!(await page.locator('#hud .tabs').isVisible()), `${name}: no tabs at the board`);
  await press('放回'); await P.until(() => window.__game.tray.length === 2 && window.__game.tray.every((c) => !c.moving)); await P.settle();
  ok(await G(() => window.__dbg.rig.station === 'plate' && !window.__game.cutting.viewing), `${name}: a cake can go back to the plate`);
  await tap(await cake(0)); await P.choose('放到砧板'); await onBoard(); await P.settle();
  await press('返回'); await press('砧板'); ok(await G(() => window.__game.cutting.viewing), `${name}: the board can be left and seen again`);
  const it = () => G(() => window.__game.cutting.cakeScreen());
  await tap(await it()); await rest(0.4); ok(await G(() => window.__game.cutting.knifeState === 'held'), `${name}: a tap on the cake takes the knife`);
  await tap(await it()); await P.until(() => window.__game.cutting.item?.stage === 'cut'); await rest(1.2); await shot('cut');
  ok(true, `${name}: and another cuts it`);
  await press('吃掉'); await P.until(() => !window.__game.cutting.viewing); await P.settle();
  ok(await G(() => window.__dbg.rig.station === 'plate' && !window.__game.cutting.occupied), `${name}: eaten, and back to the plate`);

  // An open shell carried to the plate, across a change of view.
  await press('鐵板'); await press('鐵籤');
  await press('麵糊'); await rest(0.4); await P.send('touchStart', [below(await cup(2))]); await P.until(() => window.__game.batter.stats[2].fill > 0.6); await P.send('touchEnd', []);
  await P.until(() => window.__game.batter.stats[2].done > 0.4);
  await press('鐵籤'); await tap(await cup(2)); await rest(0.4); await press('盤子');
  ok(await G(() => !!window.__game.held), `${name}: what is on the skewer comes along`);
  const t = await G(() => { const q = window.__game.trayHit.position; return window.__game.worldScreen(q.x, q.y, q.z + 0.08); });
  await tap(t); await P.until(() => window.__game.tray.length === 2 && window.__game.tray.every((c) => !c.moving));
  ok(await G(() => window.__game.tool === null), `${name}: and the skewer is put down after it`);

  // Turning the phone round.
  await page.setViewportSize({ width: h, height: w }); await P.turnedTo(h, w); await P.settle();
  await press('鐵板');
  const inside = await G(() => { const s = window.__dbg.rig.stage.getBoundingClientRect(); return window.__game.holes.every((_, i) => { const p = window.__game.holeScreen(i); return p.x > s.left && p.x < s.right && p.y > s.top && p.y < s.bottom; }); });
  ok(inside, `${name}: every cup is in view after the phone is turned`);
  await shot('turned');
  await page.setViewportSize({ width: w, height: h }); await P.turnedTo(w, h); await P.settle();

  // A drag with an empty hand turns the view; clearing the plate asks first; sound.
  const m = await cup(5); await drag(line(m, { x: m.x + 70, y: m.y + 20 }, 10), 300);
  ok(await G(() => window.__dbg.rig.turned && !window.__dbg.rig.dragging), `${name}: an empty hand turns the view`);
  await press('盤子'); await press('回收'); ok(await page.getByRole('dialog').getByText('回收展示台上的紅豆餅？').isVisible(), `${name}: asks before clearing the plate`);
  await shot('ask');
  await page.getByRole('button', { name: '確定' }).tap(); await P.until(() => window.__game.tray.length === 0);
  await press('靜音'); ok(await G(() => !window.__game.sound.enabled), `${name}: sound off`);
  await press('開聲音'); ok(await G(() => window.__game.sound.enabled), `${name}: and on`);

  // A customer, from the tab they are behind to the coins they pay.
  const serving = (n) => P.until((n) => window.__game.service.bag.count === n && window.__game.service.bag.still, n);
  const box = (id) => G((id) => { const e = document.getElementById(id), r = e.getBoundingClientRect(); return { on: e.classList.contains('on'), text: e.innerText.replace(/\s+/g, ' ').trim(), x0: r.left, x1: r.right, y0: r.top, y1: r.bottom }; }, id);
  await press('鐵板');
  await G(() => { for (const flavor of ['custard', 'custard', 'taro']) window.__dbg.spawnCake({ flavor, fillingMl: 60 }); window.__dbg.setOrder({ lines: [{ flavor: 'custard', n: 2 }], band: 'golden' }); });
  await P.until(() => document.getElementById('badge').textContent === '客人來了');
  ok((await box('ticket')).on && await G(() => document.querySelector('#hud .tabs button:last-child').classList.contains('called')), `${name}: a customer shows by a ticket and a mark on their tab`);
  await shot('called');
  await press('盤子');
  await tap(await cake(0)); ok((await box('pop')).text === '裝袋 放到砧板 拿起來丟', `${name}: a tap on a cake offers bag and board`); await shot('choices');
  await tap(await P.at(0.62, 0.845, -0.02)); ok(!(await box('pop')).on && await G(() => window.__game.tray.length === 3 && !window.__game.service.bag.count), `${name}: a tap beside it closes that`);
  for (let k = 1; k <= 3; k++) { await tap(await cake(0)); await P.choose('裝袋'); await serving(k); }
  ok((await box('bag-tag')).text === '3/6', `${name}: three in the bag`);
  await press('客人'); await shot('customer');
  const onBag = () => G(() => { const v = new window.__dbg.THREE.Vector3(); window.__game.service.bag.hit.getWorldPosition(v); return window.__game.worldScreen(v.x, v.y + 0.04, v.z); });
  // The bag stands behind the tabs in this view; there is a button for it, and at the plate it can be tapped.
  if (h > w) { await press('盤子'); await tap(await onBag()); await P.choose('倒回展示台'); } else await press('倒回');
  await P.until(() => window.__game.tray.length === 3 && window.__game.tray.every((c) => !c.moving));
  ok(await G(() => window.__game.service.bag.count === 0), `${name}: and poured back`);
  await press('盤子');
  const custard = () => G(() => { const c = window.__game.tray.find((c) => c.base.filling.flavor === 'custard'); return window.__game.worldScreen(c.x, c.y + c.h / 2, c.z); });
  for (let k = 1; k <= 2; k++) { await tap(await custard()); await P.choose('裝袋'); await serving(k); }
  const purse = await G(() => window.__game.store.coins);
  await page.locator('#hud').getByRole('button', { name: '送出', exact: true }).tap();
  await P.until(() => window.__game.service.state === 'judging'); await G(() => { window.__dbg.service.pace = 1; }); await rest(0.5);
  const say = await box('say'), slip = await box('ticket'); await shot('paid');
  ok(await G(() => window.__dbg.rig.station === 'guest'), `${name}: the view goes along to the customer`);
  ok(say.on && say.text.endsWith('+39') && await G(() => window.__game.service.result.mood === 'happy') && await G(() => window.__game.store.coins) - purse === 39, `${name}: who pays with a tip (${say.text})`);
  ok(say.x0 >= 0 && say.x1 <= w && say.y0 >= 0 && say.y1 <= h && (say.y0 >= slip.y1 || say.x0 >= slip.x1), `${name}: what they say is on the screen and beside the order (${JSON.stringify([say, slip])})`);
  await P.until(() => window.__dbg.rig.station === 'plate'); ok(true, `${name}: and back to the plate`);
  await P.ctx.close();
}

console.log(`${checks} checks passed`);
console.log(errors.length ? 'ERRORS:\n' + [...new Set(errors)].join('\n') : 'console errors: 0');
await browser.close();
process.exit(errors.length ? 1 : 0);
