// Buys things in the shop and uses them, with real mouse, keyboard and touch input: what the money
// does, that a colour reaches its own part of the stall and nothing else, and that spice sticks to
// the cakes all the way through a cut.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { PAINT_PARTS, SPICES, FLAVORS_FOR_SALE } from '../src/shop/catalog.js';

const url = process.env.URL ?? 'http://127.0.0.1:5183/?shot=1';
const prefix = process.argv[2] ?? 'shots/shop';
const parts = (process.env.ONLY ?? 'buy,colors,spices,crowd,phone').split(',');
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const errors = [];
let checks = 0;
const ok = (cond, label) => { checks++; assert.ok(cond, label); };
const JARS = SPICES.map((s) => s.id);

async function open({ save, touch = false, width = 1440, height = 900 }) {
  const ctx = await browser.newContext({ viewport: { width, height }, ...(touch ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) }), page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 500)); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  // Only before the first load: a reload has to find what the game itself has saved.
  await page.addInitScript((save) => { if (!sessionStorage.seeded) { sessionStorage.seeded = 1; localStorage.setItem('wheel-cake', JSON.stringify({ v: 1, coins: 0, owned: [], paint: {}, ...save })); } }, save);
  const G = (fn, arg) => page.evaluate(fn, arg);
  const ready = async () => {
    if (touch) { const b = page.getByRole('button', { name: '開始' }); await b.waitFor({ timeout: 120000 }); await b.tap(); }
    await page.waitForFunction(() => window.__ready === true, null, { timeout: 120000 });
    // A customer walking past would count as a change in the picture.
    await G(() => { window.__dbg.service.pause = 1e9; });
    await rest(1.5);
  };
  // Waits in game time, so a slow machine changes nothing.
  const rest = async (s) => { await page.waitForFunction(() => window.__game?.time > 0); const t = await G(() => window.__game.time); await page.waitForFunction(([t, s]) => window.__game.time - t >= s, [t, s], { timeout: 120000 }); };
  await page.goto(url); await ready();
  const at = (x, y, z) => G((v) => window.__game.worldScreen(...v), [x, y, z]);
  const state = () => G(() => { const s = window.__game.store; return { coins: s.coins, owned: [...s.owned], paint: { ...s.paint }, open: window.__game.shop.open, tool: window.__game.tool, purse: document.querySelector('#purse b').textContent }; });
  const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 120000 });
  const card = (id) => page.locator(`#shop [data-id="${id}"]`);
  const says = (id) => card(id).locator('.buy').textContent();
  // Waits until the camera has gone where the shop, or the game after it, sends it.
  const settle = () => until(() => { const r = window.__dbg.rig; return r.guest ? r.guestK > 0.999 && r.guestAt.distanceTo(r.guest.position) < 5e-4 : r.guestK < 1e-3; });
  return { ctx, page, G, rest, ready, at, state, until, card, says, settle, shot: (n) => page.screenshot({ path: `${prefix}-${n}.png` }) };
}

// ---- money ----
if (parts.includes('buy')) {
  const P = await open({ save: { coins: 190 } }), { page, G, state, card, says } = P;
  let s = await state();
  ok(s.purse === '190' && !s.open, 'the purse shows the saved coins');
  await P.shot('closed');
  await page.keyboard.press('b'); await P.settle();
  ok((await state()).open, 'B opens the shop');
  await P.shot('open');
  // The keyboard and the pointer are the shop's.
  const before = await G(() => { const r = window.__dbg.rig; return JSON.stringify([r.goal, r.panGoal]); });
  for (const k of ['1', 'd', 'r', 'x', 'c']) await page.keyboard.press(k);
  await page.keyboard.down('w'); await P.rest(0.3); await page.keyboard.up('w');
  const spot = await G(() => window.__game.holeScreen(5)); await page.mouse.click(spot.x, spot.y);
  s = await state();
  ok(s.open && s.tool === null && await G(() => { const r = window.__dbg.rig; return JSON.stringify([r.goal, r.panGoal]); }) === before, 'keys and clicks do not reach the game behind it');
  const t0 = await G(() => window.__game.time); await P.rest(0.2); ok(await G(() => window.__game.time) > t0, 'the game goes on behind it');

  ok(await says('paint:grill:red') === '購買' && await says('grill-original') === '使用中', 'a colour within reach is for sale, the plain one is in use');
  await card('paint:grill:red').locator('.buy').click();
  s = await state();
  ok(s.coins === 70 && s.purse === '70' && s.paint.grill === 'red' && s.owned.join() === 'paint:grill:red', 'one click buys a colour and puts it on');
  ok(await says('paint:grill:red') === '使用中' && await says('grill-original') === '使用', 'and the labels follow');
  ok(await says('paint:grill:blue') === '金幣不足' && await card('paint:grill:blue').locator('.buy').isDisabled(), 'a colour out of reach says so');
  await card('paint:grill:blue').locator('.buy').click({ force: true });
  ok((await state()).coins === 70 && (await state()).owned.length === 1, 'and cannot be bought');
  await card('grill-original').locator('.buy').click();
  await card('paint:grill:red').locator('.buy').click();
  ok((await state()).coins === 70 && (await state()).paint.grill === 'red', 'going back and forth between owned colours is free');
  // Trying on a colour that is not bought ends with the page.
  await card('paint:grill:blue').locator('.pic').click();
  const worn = () => G(() => { let c = null; window.__dbg.scene.traverse((o) => { if (o.material?.userData?.paint === 'grill') c = o.material; }); const u = {}; c.onBeforeCompile({ uniforms: u, vertexShader: '', fragmentShader: '' }); return u.uCoatOn.value ? u.uTone.value[0].getHexString() : null; });
  const tried = await worn(); await page.keyboard.press('Escape'); const after = await worn();
  ok(tried !== after && (await state()).paint.grill === 'red' && !(await state()).open, 'a colour can be tried on, and comes off again');
  await P.settle();

  await page.locator('#purse').click(); await P.settle();
  await page.locator('#shop .tabs').getByRole('button', { name: '佐料' }).click(); await P.settle();
  ok(await G(() => window.__game.spices.owned.length) === 0, 'no jar on the counter yet');
  await card('spice:pepper').locator('.buy').click(); await P.rest(0.3);
  ok(await says('spice:pepper') === '已擁有' && (await state()).coins === 10 && await G(() => window.__game.spices.jars['spice:pepper'].holder.visible && !window.__game.spices.jars['spice:chili'].holder.visible), 'a bought jar, and only that one, stands on the counter');
  await P.shot('jar-bought');
  await page.locator('#shop .tabs').getByRole('button', { name: '餡料' }).click(); await P.settle();
  await P.shot('fillings');
  for (const f of FLAVORS_FOR_SALE) ok(await says(f.id) === '金幣不足', `${f.name} is out of reach`);
  await G(() => window.__game.store.earn(200));
  ok(await says(FLAVORS_FOR_SALE[0].id) === '購買' && await says(FLAVORS_FOR_SALE[3].id) === '金幣不足', 'coins earned while it is open count at once');
  await card(FLAVORS_FOR_SALE[0].id).locator('.buy').click();
  ok((await state()).owned.includes(FLAVORS_FOR_SALE[0].id) && (await state()).coins === 60, 'a filling can be bought');
  await P.rest(0.3); await P.settle();
  const tubs = await G(() => { const g = window.__game, shop = document.querySelector('#shop .sheet').getBoundingClientRect(); return g.pans.map((p) => { const s = g.worldScreen(p.position.x, p.position.y, p.position.z); return { out: p.visible, seen: s.x > 0 && s.x < shop.left && s.y > 0 && s.y < innerHeight }; }); });
  ok(tubs.map((t) => +t.out).join('') === '1111111000' && tubs.every((t) => t.seen), `its tub comes out at once, in the picture with all the others (${JSON.stringify(tubs)})`);
  await P.shot('filling-bought');
  await page.keyboard.press('b'); ok(!(await state()).open, 'B closes it as well'); await P.settle();

  const had = await state();
  await page.reload(); await P.ready();
  s = await state();
  ok(JSON.stringify([s.coins, s.owned, s.paint]) === JSON.stringify([had.coins, had.owned, had.paint]) && s.purse === '60', 'everything is still there after a reload');
  ok(await worn() === after && await G(() => window.__game.spices.jars['spice:pepper'].holder.visible), 'the grill is still red and the jar still on the counter');
  await P.shot('reloaded');
  await P.ctx.close();
}

// ---- colours ----
if (parts.includes('colors')) {
  // With a bought tub, so that the column it stands in is there to be painted as well.
  const P = await open({ save: { coins: 9999, owned: ['flavor:lobster'] }, width: 1100, height: 700 }), { page, G } = P;
  await page.keyboard.press('b');
  await G(() => {
    const { THREE: T, scene } = window.__dbg, W = innerWidth, H = innerHeight, cv = document.createElement('canvas'), c = cv.getContext('2d', { willReadFrequently: true });
    cv.width = W; cv.height = H;
    window.__look = () => { c.drawImage(document.getElementById('c'), 0, 0, W, H); return c.getImageData(0, 0, W, H).data; };
    // Which pixels show the part: the stall drawn in white where it is that part, in black elsewhere.
    const { renderer } = window.__dbg, rt = new T.WebGLRenderTarget(W, H), [yes, no] = [0xffffff, 0x000000].map((color) => new T.MeshBasicMaterial({ color, side: T.DoubleSide })), px = new Uint8Array(W * H * 4);
    window.__mask = (part) => {
      const S = 5, out = [], undo = [], bg = scene.background;
      scene.traverseVisible((o) => {
        if (!o.material) return;
        const all = [o.material].flat(), was = o.material, seen = o.visible;
        undo.push(() => { o.material = was; o.visible = seen; });
        if (!o.isMesh || all.every((m) => m.transparent || m.visible === false)) o.visible = false;
        else o.material = all.some((m) => m.userData.paint === part) ? yes : no;
      });
      scene.background = null; renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, window.__game.camera); renderer.readRenderTargetPixels(rt, 0, 0, W, H, px); renderer.setRenderTarget(null); scene.background = bg;
      for (const f of undo) f();
      for (let y = S; y < H; y += S) for (let x = S; x < W; x += S) out.push([x, y, px[((H - 1 - y) * W + x) * 4] > 100]);
      const on = new Set(out.filter((p) => p[2]).map(([x, y]) => `${x},${y}`));
      // Edges are blends of both sides, and shading and glow spill over them.
      const near = (x, y, want) => { for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) if (on.has(`${x + i * S},${y + j * S}`) !== want && x + i * S > 0 && y + j * S > 0 && x + i * S < W && y + j * S < H) return true; return false; };
      return { in: out.filter(([x, y, p]) => p && !near(x, y, true)), out: out.filter(([x, y, p]) => !p && !near(x, y, false)) };
    };
    window.__mean = (d, pts) => pts.reduce((a, [x, y]) => { for (let k = 0; k < 3; k++) a[k] += d[(y * W + x) * 4 + k] / pts.length; return a; }, [0, 0, 0]);
    // How much of a set of pixels differs from both earlier looks; flames and neon move by themselves.
    // A side in deep shadow is nearly black in any colour and says nothing.
    window.__lit = (a, now, pts) => pts.filter(([x, y]) => { const i = (y * W + x) * 4; return Math.max(a[i], a[i + 1], a[i + 2], now[i], now[i + 1], now[i + 2]) > 34; });
    window.__moved = (a, b, now, pts, by) => pts.filter(([x, y]) => { const i = (y * W + x) * 4, d = (p, q) => Math.max(Math.abs(p[i] - q[i]), Math.abs(p[i + 1] - q[i + 1]), Math.abs(p[i + 2] - q[i + 2])); return Math.min(d(a, now), d(b, now)) > by + d(a, b); }).length / pts.length;
  });
  // The glow round the bare lamp's highlights is the lens's and goes with them.
  await G(() => { for (const p of window.__dbg.composer.passes) if ('strength' in p) p.strength = 0; });
  for (const { part, name, colors: every } of PAINT_PARTS) {
    const colors = every.filter((c) => !c.retired);
    ok(colors.filter((c) => c.kind).length > colors.filter((c) => !c.kind).length, `${name}: more finishes than plain colours`);
    ok(await page.locator('#shop .item').count() === colors.length + 1, `${name}: nothing retired is for sale`);
    await page.locator('#shop .parts').getByRole('button', { name }).click(); await P.settle(); await P.rest(0.4);
    await G((part) => { window.__m = window.__mask(part); window.__a = window.__look(); }, part); await P.rest(0.3);
    await G(() => { window.__b = window.__look(); });
    const line = [], means = [];
    await G(() => { window.__seen = []; });
    for (const c of colors) {
      const card = P.card(c.id).locator('.buy'); await card.scrollIntoViewIfNeeded(); await card.click(); await P.rest(0.5);
      const r = await G(() => { const now = window.__look(), m = window.__m; return { n: m.in.length, in: window.__moved(window.__a, window.__b, now, window.__lit(window.__a, now, m.in), 9), out: window.__moved(window.__a, window.__b, now, m.out, 26), mean: window.__mean(now, m.in), apart: window.__seen.map((was) => m.in.reduce((a, [x, y]) => { const i = (y * innerWidth + x) * 4; return a + Math.hypot(now[i] - was[i], now[i + 1] - was[i + 1], now[i + 2] - was[i + 2]) / m.in.length; }, 0)), kept: window.__seen.push(now) }; });
      await page.screenshot({ path: `${prefix}-${part}-${c.color}.png` });
      ok(r.n > 60, `${name} fills a good part of the picture (${r.n})`);
      // The cream stripes of the cloth stay cream.
      ok(r.in > (part === 'awning' ? 0.45 : 0.85), `${name} ${c.name}: it changes (${(r.in * 100).toFixed(0)} % of it)`);
      ok(r.out < 0.012, `${name} ${c.name}: nothing else does (${(r.out * 100).toFixed(2)} % of the rest)`);
      // Plain colours are compared by their average; a pattern may average out to any of them, so it is
      // compared pixel by pixel.
      means.forEach((m, i) => ok((c.kind || m.kind ? r.apart[i] : Math.hypot(...m.mean.map((v, k) => v - r.mean[k]))) > 12, `${name} ${c.name} can be told from ${m.name} (${r.apart[i].toFixed(1)})`));
      means.push({ mean: r.mean, kind: c.kind, name: c.name });
      if (c.kind === 'flow') {
        await P.rest(3);
        const drift = await G(() => { const now = window.__look(), was = window.__seen.at(-1); return window.__moved(was, was, now, window.__lit(was, now, window.__m.in), 9); });
        ok(drift > 0.3, `${name} ${c.name}: its colours move by themselves (${(drift * 100).toFixed(0)} %)`);
      }
      line.push(`${c.name} ${(r.in * 100).toFixed(0)}/${(r.out * 100).toFixed(2)}%`);
    }
    console.log(`${name} (share of it / of the rest that changes): ${line.join('  ')}`);
  }
  await page.reload(); await P.ready();
  ok(JSON.stringify((await P.state()).paint) === JSON.stringify(Object.fromEntries(PAINT_PARTS.map((p) => [p.part, p.colors.filter((c) => !c.retired).at(-1).color]))), 'all five colours are kept');
  await P.shot('all-painted');
  await P.ctx.close();
  // A look that has left the shop stays with whoever bought it.
  const Q = await open({ save: { coins: 500, owned: ['paint:grill:mustard'], paint: { grill: 'mustard' } } });
  await Q.page.keyboard.press('b'); await Q.settle();
  ok(await Q.says('paint:grill:mustard') === '使用中' && await Q.card('paint:grill:green').count() === 0, 'a retired colour that was bought is still worn and listed, the others are not');
  await Q.card('paint:grill:marble').locator('.buy').click(); await Q.card('paint:grill:mustard').locator('.buy').click();
  ok((await Q.state()).paint.grill === 'mustard' && (await Q.state()).coins === 260, 'and can be put on again for nothing');
  await Q.ctx.close();
}

// ---- spices ----
const spawn = (P, n, o = {}) => P.G(([n, o]) => { for (let i = 0; i < n; i++) window.__dbg.spawnCake({ fillingMl: 30, ...o }); }, [n, o]).then(() => P.until(() => window.__game.tray.every((c) => !c.moving)));
const total = (P) => P.G(() => window.__game.tray.map((c) => ({ ...c.spices })));
if (parts.includes('spices')) {
  const P = await open({ save: { owned: JARS } }), { page, G, at } = P;
  const cursor = () => G(() => getComputedStyle(document.getElementById('c')).cursor);
  const jar = (id) => G((id) => { const j = window.__game.spices.jars[id].rest.pos; return window.__game.worldScreen(j.x, j.y - 0.03, j.z); }, id);
  const cake = (i) => G((i) => { const c = window.__game.tray[i]; return window.__game.worldScreen(c.x, c.y + c.h, c.z); }, i);
  await spawn(P, 13); await spawn(P, 1, { kind: 'open', fillingMl: 60 }); await spawn(P, 1, { kind: 'shell' });
  await page.mouse.move(720, 500); await P.rest(0.5);
  const about = async (p, ms, r = 10) => { for (let k = 0; k * 60 < ms; k++) { await page.mouse.move(p.x + Math.cos(k * 1.1) * r, p.y + Math.sin(k * 1.1) * r * 0.7); await page.waitForTimeout(60); } };
  const look = () => G(() => { const cv = document.createElement('canvas'), c = cv.getContext('2d'); cv.width = innerWidth; cv.height = innerHeight; c.drawImage(document.getElementById('c'), 0, 0, cv.width, cv.height); const out = window.__game.tray.map((k) => { const p = window.__game.worldScreen(k.x, k.y + k.h, k.z), d = c.getImageData(p.x - 14, p.y - 8, 28, 16).data; return [...d]; }); return out; });
  const clean = await look();
  // The longest straight row of cakes that are not among the first four.
  const row = await G(() => { const rows = {}; window.__game.tray.forEach((c, i) => { if (i > 3 && c.lid) (rows[c.z.toFixed(2)] ??= []).push(i); }); return Object.values(rows).sort((a, b) => b.length - a.length)[0].sort((a, b) => window.__game.tray[a].x - window.__game.tray[b].x); });
  ok(row.length >= 3, 'three cakes in a row to drag across');

  let i = 0;
  for (const { id, spice, name } of SPICES) {
    let p = await jar(id); await page.mouse.move(p.x, p.y, { steps: 5 }); await P.rest(0.2);
    ok(await cursor() === 'grab', `${name}: the jar can be picked up`);
    await page.mouse.down(); await page.mouse.up(); await P.rest(0.1);
    ok((await P.state()).tool === id && await cursor() === 'none', `${name}: a click takes it in hand`);
    ok(await G(() => document.getElementById('badge').textContent === '在盤子上長按拖曳撒佐料' && /放下/.test(document.getElementById('prompts').textContent)), `${name}: says what to do with it`);
    // It has no business over the grill or the board.
    for (const q of [await G(() => window.__game.holeScreen(6)), await G(() => window.__game.cutting.boardScreen())]) { await page.mouse.move(q.x, q.y, { steps: 5 }); await page.mouse.down(); await P.rest(0.5); ok(await G(() => !window.__game.acting && !window.__game.spices.air.length), `${name}: nothing falls away from the tray`); await page.mouse.up(); await P.rest(0.1); }
    await page.keyboard.press('r');
    p = await cake(i); await page.mouse.move(p.x, p.y, { steps: 5 }); await P.rest(0.5);
    await page.mouse.down(); await about(p, 900); const first = (await total(P))[i][spice] ?? 0;
    if (i < 4) await P.shot(`shaking-${spice}`);
    await about(p, 700); await page.mouse.up(); await P.rest(0.4);
    const now = (await total(P))[i][spice]; ok(first > 3 && now > first, `${name}: more shaking gives more (${first}, then ${now})`);
    await P.rest(0.4); ok((await total(P))[i][spice] === now, `${name}: it stops with the button`);
    // Dragged across the next ones in the row behind.
    const a = await cake(row[0]), b = await cake(row.at(-1)); await page.mouse.move(a.x, a.y, { steps: 5 }); await P.rest(0.4); await page.mouse.down();
    for (let k = 0; k <= 24; k++) { await page.mouse.move(a.x + (b.x - a.x) * k / 24, a.y + (b.y - a.y) * k / 24); await page.waitForTimeout(50); }
    await page.mouse.up(); await P.rest(0.4);
    const all = await total(P);
    ok(row.every((k) => all[k][spice] > 0), `${name}: a drag sprinkles one cake after another`);
    // Back in a flick: down, over all of them and up again within a few frames.
    await page.mouse.move(b.x, b.y); await P.rest(0.4); await page.mouse.down(); await page.mouse.move(a.x, a.y, { steps: 4 }); await page.mouse.up(); await P.rest(0.6);
    const more = await total(P);
    ok(row.every((k) => more[k][spice] > all[k][spice]), `${name}: however fast, no cake is passed over (${row.map((k) => more[k][spice] - all[k][spice])})`);
    await page.keyboard.press('Escape'); await P.until((id) => window.__game.spices.jars[id].standing, id);
    ok((await P.state()).tool === null && await G((id) => { const j = window.__game.spices.jars[id]; return j.holder.position.distanceTo(j.rest.pos) < 1e-6; }, id), `${name}: Esc puts it back in its place`);
    i++;
  }
  // On an open cake and on a bare shell too.
  for (const [k, id, spice] of [[13, 'spice:sesame', 'sesame'], [14, 'spice:cilantro', 'cilantro']]) {
    let p = await jar(id); await page.mouse.move(p.x, p.y, { steps: 4 }); await page.mouse.down(); await page.mouse.up();
    p = await cake(k); await page.mouse.move(p.x, p.y, { steps: 4 }); await P.rest(0.5); await page.mouse.down(); await about(p, 900, 5); await page.mouse.up(); await P.rest(0.3); await page.keyboard.press('Escape');
    ok((await total(P))[k][spice] > 2, `${spice} on ${k === 13 ? 'an open cake' : 'a bare shell'}`);
  }
  await page.mouse.move(720, 500); await P.rest(1);
  // Cakes lie anywhere, so which of them nothing has fallen on is only known now.
  const bare = await G(() => window.__game.tray.findIndex((c, i) => i > 3 && c.lid && !Object.values(c.spices ?? {}).some((n) => n > 0))); ok(bare > 3, 'a cake is left that nothing has fallen on');
  const spiced = await look(), diff = (k) => { let n = 0; for (let j = 0; j < clean[k].length; j += 4) if ([0, 1, 2].some((c) => Math.abs(clean[k][j + c] - spiced[k][j + c]) > 30)) n++; return n * 4 / clean[k].length; };
  console.log(`changed on the tops of the four sprinkled cakes: ${[0, 1, 2, 3].map((k) => (diff(k) * 100).toFixed(0) + '%').join(' ')}, on a clean one ${(diff(bare) * 100).toFixed(0)}%`);
  for (const k of [0, 1, 2, 3]) ok(diff(k) > 0.04 && diff(k) > diff(bare) * 3, `${SPICES[k].name} shows on the cake from the default view (${diff(k).toFixed(3)})`);
  const paper = await G(() => window.__game.spices.paper.list.length); ok(paper > 5, `a little falls beside, onto the paper (${paper} pieces)`);
  // Every piece lies on its cake: a ray from just above it meets the cake right there.
  const float = await G(() => {
    const { THREE: T } = window.__dbg, ray = new T.Raycaster(), v = new T.Vector3(), out = [];
    for (const c of window.__game.tray) for (const p of (c.base.grains?.list ?? []).filter((_, i) => i % 9 === 0)) {
      c.group.localToWorld(v.set(p.x, p.y, p.z)); ray.set(new T.Vector3(v.x, v.y + 0.004, v.z), new T.Vector3(0, -1, 0));
      out.push(Math.abs((ray.intersectObject(c.group, true)[0]?.distance ?? 1) - 0.004));
    }
    return { n: out.length, off: out.filter((d) => d > 0.0025).length };
  });
  console.log(`${float.n} pieces looked at, ${float.off} more than 2.5 mm off the surface`);
  ok(float.off < float.n * 0.03, 'spice lies on the cakes, neither in the air nor inside');
  await P.shot('sprinkled');

  // Plate, board, plate, board, knife.
  const click = async (p) => { await page.mouse.move(p.x, p.y, { steps: 5 }); await P.rest(0.1); await page.mouse.down(); await page.mouse.up(); };
  await G(() => { const g = window.__game, c = window.__kept = g.tray[3]; window.__had = { spices: JSON.stringify(c.spices), n: c.base.grains.list.length }; });
  const same = () => G(() => { const c = window.__kept; return JSON.stringify(c.spices) === window.__had.spices && c.base.grains.list.length === window.__had.n && c.base.grains.mesh.parent === c.group; });
  await G(() => window.__game.cutting.take(window.__kept)); await P.until(() => window.__game.cutting.item?.stage === 'whole'); await P.rest(1);
  ok(await same(), 'the spice comes along to the board'); await P.shot('board');
  await click(await G(() => window.__game.cutting.cakeScreen())); await P.until(() => !window.__game.cutting.item && window.__game.tray.every((c) => !c.moving));
  ok(await same() && await G(() => window.__game.tray.includes(window.__kept)), 'and back to the tray');
  await G(() => window.__game.cutting.take(window.__kept)); await P.until(() => window.__game.cutting.item?.stage === 'whole'); await P.rest(1);
  await page.keyboard.press('4'); await P.rest(0.5); await click(await G(() => window.__game.cutting.cakeScreen()));
  await P.until(() => window.__game.cutting.item?.stage === 'cut'); await P.rest(0.8);
  const halves = await G(() => { const mat = window.__kept.base.grains.mesh.material; return window.__game.cutting.item.cut.halves.map((h) => h.children.filter((m) => m.material === mat).reduce((a, m) => a + m.geometry.attributes.position.count, 0)); });
  ok(halves.every((n) => n > 0) && halves[0] + halves[1] === await G(() => window.__kept.base.grains.nv), `both halves keep theirs (${halves})`);
  await P.shot('cut');
  await page.keyboard.press('z'); await P.rest(0.8); ok(await G(() => !window.__game.cutting.occupied), 'a sprinkled cake can be eaten');
  await page.keyboard.press('Escape'); await P.rest(1);
  await page.keyboard.press('c'); await page.keyboard.press('Enter'); await P.until(() => !window.__game.tray.length);
  ok(await G(() => window.__game.spices.paper.list.length) === 0, 'clearing the tray clears the paper');
  const heard = await G(() => window.__game.sound.stats.played.shake ?? 0); ok(heard > 10, `the jar is heard (${heard} shakes)`);
  await P.ctx.close();
}

// ---- a crowded tray ----
if (parts.includes('crowd')) {
  const P = await open({ save: { owned: JARS } }), { G } = P;
  await spawn(P, 30, { fillingMl: 25 }); await P.rest(1.5);
  // Time to draw a frame and have the GPU finish it.
  const cost = () => G(async () => {
    const { composer, renderer } = window.__dbg, gl = renderer.getContext(), px = new Uint8Array(4), t = [];
    for (let i = 0; i < 40; i++) { const t0 = performance.now(); composer.render(0.016); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); t.push(performance.now() - t0); await new Promise((r) => setTimeout(r, 4)); }
    return t.sort((a, b) => a - b)[20];
  });
  const plain = await cost();
  const work = await G((ids) => {
    const g = window.__game, s = g.spices, t = [];
    for (const c of g.tray) for (const id of ids) {
      const j = s.jars[id], at = j.holder.position.clone(); j.holder.position.set(c.x, c.y + c.h + 0.04, c.z);
      for (let i = 0; i < 260; i++) { const t0 = performance.now(); s._drop(j); s._settle(s.air.pop() ?? { to: at, grains: [] }); t.push(performance.now() - t0); }
      j.holder.position.copy(at);
    }
    t.sort((a, b) => a - b);
    return { mean: t.reduce((a, v) => a + v, 0) / t.length, p99: t[Math.floor(t.length * 0.99)], full: g.tray.map((c) => c.spices), verts: g.tray.reduce((a, c) => a + c.base.grains.nv, 0) };
  }, JARS);
  await P.rest(0.5);
  const heavy = await cost();
  console.log(`30 cakes: ${plain.toFixed(1)} ms a frame plain, ${heavy.toFixed(1)} ms with ${work.verts} vertices of spice; one throw takes ${work.mean.toFixed(3)} ms (99 %: ${work.p99.toFixed(2)})`);
  ok(work.full.every((c) => c.chili <= 140 && c.pepper <= 130 && c.sesame <= 90 && c.cilantro <= 56 && c.chili > 80), 'a cake takes a lot of spice, but not without end');
  ok(heavy < plain * 1.35 + 1, 'thirty sprinkled cakes draw about as fast as plain ones');
  ok(work.mean < 1, 'and sprinkling costs little');
  await P.shot('crowd');
  await P.ctx.close();
}

// ---- by finger ----
if (parts.includes('phone')) {
  for (const [name, width, height] of [['upright', 390, 844], ['sideways', 844, 390]]) {
    const P = await open({ save: { coins: 400 }, touch: true, width, height }), { page, G, state, card } = P, cdp = await P.ctx.newCDPSession(page);
    const send = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, id) => ({ ...p, id })) });
    const press = async (text) => { await page.locator('#hud').getByRole('button', { name: text, exact: true }).tap(); await P.rest(0.6); };
    await P.shot(`${name}-closed`);
    await page.locator('#purse').tap(); await P.settle();
    ok((await state()).open, `${name}: a tap opens the shop`);
    const fits = async (label) => {
      const r = await page.evaluate(() => { const list = document.querySelector('#shop .list').getBoundingClientRect(); return [...document.querySelectorAll('#shop button')].filter((b) => b.offsetParent).map((b) => { const q = b.getBoundingClientRect(); return { t: b.textContent || b.getAttribute('aria-label'), x0: q.left, x1: q.right, y0: q.top, w: q.width, h: q.height, listed: !!b.closest('.list'), low: list.bottom }; }); });
      for (const b of r) ok(b.x0 >= 0 && b.x1 <= width && b.w >= 40 && b.h >= 40 && (b.listed || (b.y0 >= 0 && b.y0 + b.h <= height)), `${name}, ${label}: ${b.t} is big enough and on the screen (${JSON.stringify(b)})`);
    };
    await fits('colours');
    const l = await page.locator('#shop .list').boundingBox(), sx = l.x + l.width / 2, sy = l.y + l.height - 30;
    await send('touchStart', [{ x: sx, y: sy }]); for (let n = 1; n <= 10; n++) { await send('touchMove', [{ x: sx, y: sy - n * 9 }]); await page.waitForTimeout(16); } await send('touchEnd', []); await P.rest(0.4);
    ok(await G(() => document.querySelector('#shop .list').scrollTop) > 30 && (await state()).coins === 400, `${name}: a finger scrolls the list and buys nothing`);
    await card('paint:grill:blue').locator('.buy').scrollIntoViewIfNeeded(); await card('paint:grill:blue').locator('.buy').tap(); await P.rest(0.5); await P.shot(`${name}-colour`);
    ok((await state()).paint.grill === 'blue' && (await state()).coins === 280, `${name}: a tap buys a colour`);
    await page.locator('#shop .tabs').getByRole('button', { name: '佐料' }).tap(); await P.settle(); await fits('jars');
    for (const { id } of SPICES) { const b = card(id).locator('.buy'); await b.scrollIntoViewIfNeeded(); await b.tap(); }
    await P.rest(0.4); await P.shot(`${name}-jars`);
    ok((await state()).coins === 20 && await G(() => window.__game.spices.owned.length) === 4, `${name}: and the jars`);
    await page.getByRole('button', { name: '關閉' }).tap(); await P.settle(); ok(!(await state()).open, `${name}: the shop closes`);

    await spawn(P, 8); await press('盤子'); await press('佐料');
    const row = await page.locator('#hud .acts button').evaluateAll((all) => all.map((b) => { const q = b.getBoundingClientRect(); return { t: b.textContent, x0: q.left, x1: q.right, y0: q.top, y1: q.bottom }; }));
    ok(row.length === 5 && row.every((b) => b.x0 >= 0 && b.x1 <= width && b.y0 >= 0 && b.y1 <= height && b.x1 - b.x0 >= 40 && b.y1 - b.y0 >= 40), `${name}: a button for every jar (${JSON.stringify(row)})`);
    for (const [k, { id, spice, name: text }] of SPICES.entries()) {
      await press(text); ok((await state()).tool === id, `${name}: ${text} in hand`);
      const c = await G((i) => { const c = window.__game.tray[i], p = window.__game.worldScreen(c.x, c.y + c.h, c.z); return { x: p.x, y: p.y + 62 }; }, k);
      await send('touchStart', [c]);
      for (let n = 0; n < 24; n++) { await send('touchMove', [{ x: c.x + Math.cos(n) * 9, y: c.y + Math.sin(n) * 6 }]); await page.waitForTimeout(50); if (n === 16 && !k) await P.shot(`${name}-shaking`); }
      await send('touchEnd', []); await P.rest(0.4);
      const n = (await total(P))[k][spice]; ok(n > 3, `${name}: ${text} lands above the finger (${n})`);
    }
    ok(await G(() => !window.__dbg.rig.turned), `${name}: the view stays where it is`);
    await P.shot(`${name}-sprinkled`);
    await press('返回'); ok((await state()).tool === null && await page.locator('#hud').getByRole('button', { name: '佐料', exact: true }).isVisible(), `${name}: and the jar goes back`);
    // A jar can also be tapped where it stands, and leaving the plate puts it down.
    await press('佐料'); await press('芝麻'); await press('鐵板'); ok((await state()).tool === null, `${name}: leaving the plate puts the jar down`);
    await P.ctx.close();
  }
}

console.log(`${checks} checks passed`);
console.log(errors.length ? 'ERRORS:\n' + [...new Set(errors)].join('\n') : 'console errors: 0');
await browser.close();
process.exit(errors.length ? 1 : 0);
