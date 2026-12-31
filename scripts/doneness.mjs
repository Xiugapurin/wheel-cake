// Checks what tells the player how done a cup is: the gauge at its rim and the word for it. Parts:
//   judge   on both sides of every threshold, for batter, single shells and closed cakes: gauge, word
//           and customer agree
//   sold    one cake of each level goes from its cup to a customer, who says what the word said
//   screens on a computer and on a phone held either way, with every cup full: each bead is in sight
//           and has the colour of its level, and the word hides neither cups nor buttons
//   touch   what a tap on a cup does with an empty hand and with each tool
// Usage: URL=http://127.0.0.1:5183/?shot=1 node scripts/doneness.mjs [outPrefix]   (ONLY=judge,touch)
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { choose } from './measure.mjs';
import { SERVICE } from '../src/service/config.js';

const prefix = process.argv[2] ?? 'shots/doneness';
const url = process.env.URL ?? 'http://127.0.0.1:5183/?shot=1';
const parts = (process.env.ONLY ?? 'judge,sold,screens,touch').split(',');
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const errors = [];
let checks = 0;
const ok = (cond, label) => { checks++; assert.ok(cond, label); };

const { bands, spoilt, judge: J } = SERVICE, BANDS = Object.keys(bands);
const NAME = { raw: spoilt.raw.name, burnt: spoilt.burnt.name, ...Object.fromEntries(BANDS.map((b) => [b, bands[b].name])) };
const TINT = { raw: spoilt.raw.tint, burnt: spoilt.burnt.tint, ...Object.fromEntries(BANDS.map((b) => [b, bands[b].tint])) };
const LEVELS = ['raw', ...BANDS, 'burnt'];
const EDGES = [J.raw, bands.golden.from, bands.dark.from, J.burnt];

async function open(width = 1440, height = 900, touch = false) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: touch ? 2 : 1, isMobile: touch, hasTouch: touch }), page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 500)); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await page.goto(url);
  if (touch) { const start = page.getByRole('button', { name: '開始' }); await start.waitFor({ timeout: 120000 }); await start.tap(); }
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
  const G = (fn, arg) => page.evaluate(fn, arg);
  await G(() => { window.__dbg.service.pause = 1e9; });
  const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 60000 });
  const rest = async (s) => { const t = await G(() => window.__game.time); await until(([t, s]) => window.__game.time - t >= s, [t, s]); };
  // On its way in the camera passes through the glare of the lamp in the metal, which washes out what is next to it.
  await until(() => { const e = window.__dbg.camera.matrixWorld.elements, was = window.__seen ?? [], still = e.every((v, i) => Math.abs(v - was[i]) < 1e-5); window.__seen = [...e]; return still; });
  // Puts finished shells and cakes into cups: [cup, done, lid's done or null, ml].
  const fill = (list) => G((list) => {
    const g = window.__game;
    for (const [i, done, lidDone, fillingMl] of list) {
      const c = window.__dbg.spawnCake({ kind: lidDone === null ? 'open' : 'whole', done, lidDone: lidDone ?? done, fillingMl, flavor: 'redbean' }), s = g.tray.pop().base, h = g.holes[i];
      g.tweens.list.length = 0; h.shell?.group.removeFromParent();
      h.shell = s; s.group.position.copy(h.pos); s.group.quaternion.identity();
    }
  }, list);
  const cup = (i) => G((i) => window.__game.holeScreen(i), i);
  const tag = () => G(() => { const e = document.getElementById('done-tag'), r = e.getBoundingClientRect(); return { on: e.classList.contains('on'), word: e.querySelector('b')?.textContent, sides: e.querySelector('span')?.textContent ?? '', x0: r.left, x1: r.right, y0: r.top, y1: r.bottom }; });
  return { ctx, page, G, until, rest, fill, cup, tag, shot: (name) => page.screenshot({ path: `${prefix}-${name}.png` }) };
}

if (parts.includes('judge')) {
  const { ctx, G, fill, cup, page } = await open();
  await fill([[5, 1, 1, 60], [6, 1, null, 60]]);
  const p = await cup(5); await page.mouse.move(p.x, p.y, { steps: 3 });
  // What gauge and word make of a cup without letting it bake any further, and what a customer who
  // ordered each of the bands would make of the cake in it.
  const show = (list) => G(([list, bands]) => {
    const g = window.__game;
    return list.map(([kind, under, lid]) => {
      const i = { batter: 4, shell: 6, cake: 5 }[kind], h = g.holes[i], st = g.batter.stats[i];
      if (h.shell) h.shell.done = under; else Object.assign(st, { fill: 0.8, done: under });
      if (lid !== null) h.shell.lid.done = lid;
      g._cook(0); g.hover = i; g._tagDoneness();
      const a = g.gauges.state, tag = document.getElementById('done-tag');
      return { bead: a.getX(i), level: a.getZ(i), word: tag.classList.contains('on') ? tag.querySelector('b').textContent : null, said: lid === null ? null : bands.map((band) => window.__dbg.judge({ lines: [{ flavor: 'redbean', n: 1 }], band }, [{ base: h.shell, lid: h.shell.lid }])) };
    });
  }, [list, BANDS]);
  // A customer's opinion, from nothing but what they pay and complain about.
  const opinion = (r) => {
    const says = (what) => r.some((x) => x.notes.some(([n]) => n === what));
    if (says('burnt')) return ['burnt'];
    if (says('raw')) return ['raw'];
    const best = Math.max(...r.map((x) => x.score));
    return BANDS.filter((_, i) => r[i].score === best);
  };
  const near = EDGES.flatMap((e) => [-0.01, -1e-6, 0, 1e-6, 0.01].map((d) => e + d)), all = [0.05, 0.2, 0.45, 0.7, 1, 1.35, 1.6, 1.65, 1.9, 2.5, ...near];
  const cakes = [...all.map((d) => [d, d]), ...all.flatMap((d) => [[d, 1], [1, d], [d, 0.2], [d, 1.8]]), [1.3, 0.7], [0.7, 1.3], [1.2, 1.1], [0.84, 0.88]];
  const seen = await show([...cakes.map(([a, b]) => ['cake', a, b]), ...all.flatMap((d) => [['batter', d, null], ['shell', d, null]])]);
  const from = [0, ...EDGES], count = {};
  cakes.forEach(([a, b], k) => {
    const s = seen[k], id = LEVELS[s.level], said = opinion(s.said), what = `a cake of ${a} below and ${b} on top`;
    count[id] = (count[id] ?? 0) + 1;
    ok(said.includes(id), `${what}: shown as ${id}, the customer finds it ${said}`);
    ok(s.word === NAME[id], `${what}: the word is that of the gauge (${s.word}, ${id})`);
    ok(s.bead >= from[s.level] - 1e-6 && s.bead < (EDGES[s.level] ?? Infinity), `${what}: the bead is in ${id} (${s.bead})`);
  });
  // A hundredth either side of a threshold there is no doubt left.
  for (const [k, e] of EDGES.entries()) for (const [d, want] of [[-0.01, k], [0.01, k + 1]]) {
    const i = cakes.findIndex(([a, b]) => a === e + d && b === e + d), said = opinion(seen[i].said);
    ok(said.length === 1 && said[0] === LEVELS[want] && seen[i].level === want, `${e + d}: ${LEVELS[want]} to everyone (${said}, ${LEVELS[seen[i].level]})`);
  }
  seen.slice(cakes.length).forEach((s, k) => {
    const d = all[k >> 1], want = EDGES.filter((e) => d >= e).length;
    ok(s.level === want && s.word === NAME[LEVELS[want]] && Math.abs(s.bead - d) < 1e-3, `${k % 2 ? 'a shell' : 'batter'} at ${d} is ${LEVELS[want]} (${JSON.stringify(s)})`);
  });
  console.log(`judge: ${cakes.length} cakes, ${all.length * 2} half baked ones; ${LEVELS.map((l) => `${NAME[l]} ${count[l]}`).join('  ')}`);
  await ctx.close();
}

if (parts.includes('sold')) {
  const { ctx, page, G, until, fill, cup, tag, rest } = await open();
  await G(() => { window.__dbg.service.pace = 4; });
  const click = async (p) => { await page.mouse.move(p.x, p.y, { steps: 5 }); await page.waitForTimeout(120); await page.mouse.down(); await page.waitForTimeout(50); await page.mouse.up(); await page.waitForTimeout(150); };
  for (const [level, done, note] of [['raw', 0.25, 'raw'], ['light', 0.6, 'light'], ['golden', 1, 'perfect'], ['dark', 1.4, 'dark'], ['burnt', 1.8, 'burnt']]) {
    await G(() => window.__dbg.setOrder({ lines: [{ flavor: 'redbean', n: 1 }], band: 'golden' }));
    await until(() => window.__game.service.state === 'waiting');
    await fill([[6, done, done, 60]]);
    const p = await cup(6); await page.mouse.move(p.x, p.y, { steps: 5 }); await rest(0.3);
    const t = await tag();
    ok(t.on && t.word === NAME[level], `${level}: the word at the cup is ${NAME[level]} (${JSON.stringify(t)})`);
    await page.keyboard.press('3'); await click(p); await page.keyboard.press('Escape');
    await until(() => window.__game.tray.length === 1 && !window.__game.tray[0].moving);
    ok(!(await tag()).on, `${level}: no word at an empty cup`);
    await click(await G(() => { const c = window.__game.tray[0]; return window.__game.worldScreen(c.x, c.y + c.h * 0.5, c.z); })); await choose(page, '裝袋');
    await until(() => window.__game.service.bag.count === 1 && window.__game.service.bag.still);
    await page.keyboard.press('Enter'); await until(() => window.__game.service.state === 'judging');
    const notes = await G(() => window.__game.service.result.notes.map(([n]) => n));
    console.log(`sold: ${t.word} → ${notes} ("${await G(() => document.querySelector('#say p').innerText.replace(/\s+/g, ' '))}")`);
    ok(notes.join() === note, `${level}: a customer who ordered ${NAME.golden} finds it ${note} (${notes})`);
  }
  await ctx.close();
}

const VIEWS = [['computer', 1440, 900, false], ['upright', 390, 664, true], ['sideways', 844, 340, true]];
if (parts.includes('screens')) for (const [name, w, h, touch] of VIEWS) {
  const { ctx, page, G, rest, fill, cup, tag, shot } = await open(w, h, touch);
  const done = [0.2, 0.65, 1, 1.4, 1.75];
  for (const [kind, lid, shift] of [['cakes', true, 0], ['cakes', true, 2], ['cakes', true, 4], ['shells', false, 1], ['shells', false, 3]]) {
    await G(() => { for (const h of window.__game.holes) { h.shell?.group.removeFromParent(); h.shell = null; } });
    const list = Array.from({ length: 12 }, (_, i) => { const d = done[(i + shift) % 5]; return [i, d, lid ? d : null, lid ? 45 : 0]; });
    await fill(list); await rest(0.8);
    const png = (await page.screenshot()).toString('base64');
    const rows = await G(async (png) => {
      const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob()), cv = new OffscreenCanvas(bmp.width, bmp.height), k = bmp.width / innerWidth, ctx = cv.getContext('2d');
      ctx.drawImage(bmp, 0, 0);
      return window.__game.holes.map((h, i) => { const p = window.__game.beadScreen(i), d = ctx.getImageData(Math.floor(p.x * k) - 1, Math.floor(p.y * k) - 1, 3, 3).data; return { x: p.x, y: p.y, rgb: [0, 1, 2].map((c) => { let s = 0; for (let j = 0; j < 9; j++) s += d[j * 4 + c]; return s / 9; }), level: window.__game.gauges.state.getZ(i) }; });
    }, png);
    let worst = 0, which;
    rows.forEach((r, i) => {
      const id = LEVELS[(i + shift) % 5], off = (tint) => Math.hypot(...[1, 3, 5].map((c, k) => parseInt(tint.slice(c, c + 2), 16) - r.rgb[k]));
      ok(LEVELS[r.level] === id, `${name}, ${kind}: cup ${i} is ${id}`);
      const mine = off(TINT[id]), other = Math.min(...LEVELS.filter((l) => l !== id).map((l) => off(TINT[l])));
      if (mine / other > worst) { worst = mine / other; which = `${id} in cup ${i}, ${r.rgb.map(Math.round)}`; }
      ok(mine < other * 0.6, `${name}, ${kind}: the bead of cup ${i} is in sight and looks ${id} (${r.rgb.map(Math.round)}, ${mine.toFixed(0)} from it and ${other.toFixed(0)} from the next)`);
    });
    await shot(`${name}-${kind}-${shift}`);
    console.log(`${name}, ${kind}: every bead in its colour (at most ${(worst * 100).toFixed(0)} % of the way to another: ${which})`);
  }
  // The word for each cup in turn, against everything that must stay in sight.
  await fill(Array.from({ length: 12 }, (_, i) => [i, 1.4, i % 2 ? 1.4 : 0.6, 45]));
  for (let i = 0; i < 12; i++) {
    const p = await cup(i);
    if (touch) await page.touchscreen.tap(p.x, p.y); else await page.mouse.move(p.x, p.y, { steps: 3 });
    await rest(0.15);
    const t = await tag(), blocked = await G(() => {
      const g = window.__game, rect = (e) => { const b = e.getBoundingClientRect(); return [e.textContent, b.left, b.right, b.top, b.bottom]; };
      const cups = g.holes.map((h, i) => { const q = Array.from({ length: 16 }, (_, k) => g.worldScreen(h.pos.x + 0.034 * Math.cos(k * Math.PI / 8), g.plateY, h.pos.z + 0.034 * Math.sin(k * Math.PI / 8))); return [`cup ${i}`, Math.min(...q.map((p) => p.x)), Math.max(...q.map((p) => p.x)), Math.min(...q.map((p) => p.y)), Math.max(...q.map((p) => p.y))]; });
      return [...cups, ...[...document.querySelectorAll('#hud button, #prompts .p, #purse')].filter((e) => e.offsetParent).map(rect)];
    });
    ok(t.on && /./.test(t.sides) === (i % 2 === 0), `${name}: the word for cup ${i}, with both sides where they differ (${JSON.stringify(t)})`);
    ok(t.x0 >= 0 && t.y0 >= 0 && t.x1 <= w && t.y1 <= h, `${name}: on the screen (${JSON.stringify(t)})`);
    for (const [what, x0, x1, y0, y1] of blocked) ok(Math.min(t.x1, x1) - Math.max(t.x0, x0) < 1 || Math.min(t.y1, y1) - Math.max(t.y0, y0) < 1.5, `${name}: the word for cup ${i} leaves ${what} in sight (${JSON.stringify(t)}, ${[x0, x1, y0, y1].map(Math.round)})`);
    if (i === 6) await shot(`${name}-word`);
  }
  if (!touch) { await page.mouse.move(400, 250, { steps: 3 }); await rest(0.15); ok(!(await tag()).on, `${name}: it goes with the pointer`); }
  await ctx.close();
}

if (parts.includes('touch')) for (const [name, w, h] of VIEWS.filter((v) => v[3])) {
  const { ctx, page, G, until, rest, fill, cup, tag, shot } = await open(w, h, true);
  const tap = async (i) => { const p = await cup(i); await page.touchscreen.tap(p.x, p.y); await rest(0.2); };
  const press = async (text) => { await page.locator('#hud').getByRole('button', { name: text, exact: true }).tap(); await rest(0.6); };
  const hint = () => G(() => { const b = document.getElementById('badge'); return b.classList.contains('on') ? b.textContent : null; });
  await tap(5); ok(!(await tag()).on && await hint() === null, `${name}: nothing to say about an empty grill`);
  await fill([[0, 1, null, 0], [1, 1, null, 0], [4, 1.4, 1.4, 45], [5, 0.6, 0.6, 45]]);
  await rest(0.2); ok(await hint() === '點一格看焦度', `${name}: says what a tap does (${await hint()})`);
  ok(!(await tag()).on, `${name}: no word until asked`);
  await tap(5); let t = await tag(); ok(t.on && t.word === NAME.light, `${name}: a tap shows the word (${JSON.stringify(t)})`); await shot(`${name}-tap`);
  await G(() => { window.__game.holes[5].shell.lid.done = 1.1; window.__game.holes[5].shell.done = 1.1; }); await rest(0.2);
  ok((await tag()).word === NAME.golden, `${name}: which keeps up with the cake`);
  await tap(4); ok((await tag()).word === NAME.dark, `${name}: another cup, another word`);
  await tap(4); ok(!(await tag()).on, `${name}: a second tap takes it away`);
  await tap(5); await press('盤子'); ok(!(await tag()).on, `${name}: so does leaving the grill`);
  await press('鐵板'); await rest(0.6); ok(!(await tag()).on, `${name}: and it does not come back by itself`);
  for (const tool of ['油刷', '麵糊']) {
    await press(tool); await tap(5); ok((await tag()).word === NAME.golden && (await tag()).on, `${name}: with ${tool} in hand a tap asks as well`);
    ok(await G(() => window.__game.batter.stats.every((s) => s.fill < 0.01) && !window.__game.acting), `${name}: and does nothing else`); await tap(5);
  }
  // Where a tap has something to do it does just that.
  await press('鐵籤'); await tap(1); await until(() => !!window.__game.held);
  ok(!(await tag()).on, `${name}: the skewer lifts a shell without a word`);
  await tap(0); await until(() => window.__game.holes[0].shell?.lid && !window.__game.holes[0].busy); ok(!(await tag()).on, `${name}: closes a cake`);
  await tap(4); await until(() => window.__game.tray.length === 1 && !window.__game.tray[0].moving); ok(!(await tag()).on, `${name}: and brings one to the plate`);
  await G(() => { const g = window.__game; g.selectTool('fill'); g.spoon.stock('redbean', 30); }); await fill([[8, 1, null, 0]]); await rest(0.5);
  await tap(8); await until(() => window.__game.snapshot().holes[8].fillingMl > 10); ok(!(await tag()).on, `${name}: a spoon is emptied`);
  // Batter too wet to lift: the reason, and how far it is.
  await press('麵糊'); const q = await cup(10), cdp = await ctx.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: q.x, y: q.y + 62 }] }); await until(() => window.__game.batter.stats[10].fill > 0.6);
  ok(!(await tag()).on, `${name}: no word while pouring`); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await press('鐵籤'); await tap(10); t = await tag(); ok(t.on && t.word === NAME.raw && await hint() === '麵糊還沒凝固', `${name}: wet batter is ${NAME.raw} (${JSON.stringify(t)}, ${await hint()})`);
  console.log(`touch, ${name}: the word comes only where a tap has nothing else to do`);
  await ctx.close();
}

console.log(`${checks} checks passed`);
console.log(errors.length ? 'ERRORS:\n' + [...new Set(errors)].join('\n') : 'console errors: 0');
await browser.close();
process.exit(errors.length ? 1 : 0);
