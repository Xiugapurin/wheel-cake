// Serves customers through real mouse and keyboard input, one for each way it can end, and checks
// what the tray, the bag, the ticket and the purse do on the way. Parts, each from a fresh page:
//   choices  the popover at a cake, filling the bag to the brim, pouring it back, clearing the tray
//   glass    every animal taking the bag in every mood: nothing goes through the pane, step by step
//   sales    happy, half pleased, upset with and without money to pay for it, open and mixed cakes
// Usage: URL=http://127.0.0.1:5183/?shot=1 node scripts/serve.mjs [outPrefix]   (ONLY=choices,glass)
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { choose } from './measure.mjs';

const prefix = process.argv[2] ?? 'shots/serve';
const url = process.env.URL ?? 'http://127.0.0.1:5183/?shot=1';
const parts = (process.env.ONLY ?? 'choices,glass,sales').split(',');
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const errors = [];
let checks = 0;
const ok = (cond, label) => { checks++; assert.ok(cond, label); };

async function open() {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 500)); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await page.goto(url);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
  const G = (fn, arg) => page.evaluate(fn, arg), snap = () => G(() => window.__game.service.snapshot());
  await G(() => { window.__dbg.service.pace = 4; });
  await page.waitForTimeout(1500);
  const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 60000 });
  // Waits in game time: with slow frames the game runs behind the clock.
  const rest = async (s) => { const t = await G(() => window.__game.time); await until(([t, s]) => window.__game.time - t >= s, [t, s]); };
  const state = (s) => until((s) => window.__game.service.state === s, s);
  const still = () => until(() => window.__game.tray.every((c) => !c.moving) && window.__game.service.bag.still);
  const click = async (p) => { await page.mouse.move(p.x, p.y, { steps: 5 }); await page.waitForTimeout(120); await page.mouse.down(); await page.waitForTimeout(50); await page.mouse.up(); await page.waitForTimeout(150); };
  const cake = (i) => G((i) => { const c = window.__game.tray[i]; return window.__game.worldScreen(c.x, c.y + c.h * 0.5, c.z); }, i);
  const bag = () => G(() => { const p = new window.__dbg.THREE.Vector3(); window.__game.service.bag.hit.getWorldPosition(p); return window.__game.worldScreen(p.x, p.y, p.z); });
  const spawn = async (list) => { await G((list) => { for (const o of list) window.__dbg.spawnCake(o); }, list); await still(); };
  const put = async (n) => { for (let k = 0; k < n; k++) { const was = (await snap()).bag; await click(await cake(0)); await choose(page, '裝袋'); await until((n) => window.__game.service.bag.count === n, was + 1); await still(); } };
  const seen = (id) => G((id) => { const e = document.getElementById(id), r = e.getBoundingClientRect(); return { on: e.classList.contains('on'), text: e.innerText.replace(/\s+/g, ' ').trim(), off: [...e.querySelectorAll('button')].filter((b) => b.disabled).map((b) => b.textContent), fits: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight }; }, id);
  const bar = () => G(() => document.getElementById('prompts').innerText.replace(/\s+/g, ' '));
  const shot = (name) => page.screenshot({ path: `${prefix}-${name}.png` });
  return { page, G, snap, until, rest, state, still, click, cake, bag, spawn, put, seen, bar, shot };
}

if (parts.includes('choices')) {
  const { page, G, snap, until, rest, state, still, click, cake, bag, spawn, put, seen, bar, shot } = await open();
  // The first customer starts gently, and every later order keeps to the rules.
  await state('waiting');
  await page.waitForTimeout(500);
  const first = (await snap()).order, slip = await seen('ticket');
  console.log('first order', JSON.stringify(first), '|', slip.text);
  ok(first.lines.length === 1 && first.lines[0].n <= 2 && first.band === 'golden', 'the first order is one or two golden cakes of one flavour');
  ok(slip.on && slip.fits && /金黃/.test(slip.text) && slip.text.includes(`×${first.lines[0].n}`), 'and the ticket says so');
  const drawn = await G(() => [0, 2, 5, 9, 30].flatMap((served) => Array.from({ length: 300 }, () => window.__game.service.drawOrder(served))));
  const size = (o) => o.lines.reduce((a, l) => a + l.n, 0);
  ok(drawn.every((o) => size(o) >= 1 && size(o) <= 6 && o.lines.length <= 3 && new Set(o.lines.map((l) => l.flavor)).size === o.lines.length && o.lines.every((l) => l.n > 0)), 'orders are 1-6 cakes of 1-3 different flavours');
  ok(Math.max(...drawn.map(size)) === 6 && Math.max(...drawn.map((o) => o.lines.length)) === 3 && new Set(drawn.map((o) => o.band)).size === 3, 'and all of that range is used');
  ok(!drawn.some((o) => o.lines.some((l) => ['bubbletea', 'oreo', 'cheesepotato', 'lobster'].includes(l.flavor))), 'nobody asks for a filling that has not been bought');

  // The popover changes nothing until something is chosen.
  await spawn([{ flavor: 'redbean', fillingMl: 60 }, { flavor: 'custard', fillingMl: 90, done: 1.3 }, { flavor: 'taro', fillingMl: 40, done: 0.7 }, { kind: 'open', flavor: 'peanut', fillingMl: 80 }, { kind: 'shell' }, { fill: { redbean: 40, chocolate: 40 } }, { flavor: 'radish', fillingMl: 60 }]);
  const all = () => G(() => { const g = window.__game; return JSON.stringify([g.tray.length, g.service.bag.count, g.tool, g.mode, g.cutting.item && 1, g.rig.goal]); });
  const before = await all();
  await click(await cake(1)); let pop = await seen('pop'); await shot('choices');
  ok(pop.on && pop.fits && pop.text === '裝袋 放到砧板' && !pop.off.length, `a cake offers the bag and the board (${JSON.stringify(pop)})`);
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  ok(!(await seen('pop')).on && await all() === before, 'Esc closes it and changes nothing');
  await click(await cake(1)); await click(await G(() => { const p = window.__game.proxies.find((m) => m.userData.tool === 'batter').position; return window.__game.worldScreen(p.x, p.y, p.z); }));
  ok(!(await seen('pop')).on && await all() === before, 'a click elsewhere closes it and does not pick up what lies there');
  ok(!/送出/.test(await bar()), 'nothing to hand over yet');

  // Pepper on the first cake: with the jar in hand a click offers nothing, and what is on the cake stays on it.
  await G(() => { const s = window.__game.store; s.earn(60); s.buy('spice:pepper', 60); });
  await click(await G(() => { const p = window.__game.spices.jars['spice:pepper'].rest.pos; return window.__game.worldScreen(p.x, p.y - 0.03, p.z); }));
  const under = await cake(0); await page.mouse.move(under.x, under.y, { steps: 5 }); await page.mouse.down(); await until(() => (window.__game.tray[0].spices?.pepper ?? 0) > 12); await page.mouse.up();
  ok(await G(() => !!window.__game.spices.holding) && !(await seen('pop')).on, 'no choices while a jar is in hand');
  await page.keyboard.press('Escape'); await page.waitForTimeout(1200);
  const pepper = () => G(() => { const g = window.__game, all = [...g.tray, ...g.service.bag.cakes].filter((c) => c.spices); return JSON.stringify(all.map((c) => [c.spices, c.base.grains.list.length, c.base.grains.mesh.parent === c.group])); });
  const sprinkled = await pepper();

  // To the brim, and back.
  const pieces = () => G(() => window.__game.tray.map((c) => [c.base.done, c.base.filling?.ml ?? 0, c.h, c.x, c.z, !!c.lid].map((v) => (typeof v === 'number' ? +v.toFixed(4) : v)).join()).sort());
  const laid = await pieces();
  await put(3); ok((await seen('bag-tag')).text === '3/6' && /Enter 送出/.test(await bar()), `the bag says how many are in it, and Enter is offered (${(await seen('bag-tag')).text})`); await shot('half-full');
  await put(3); ok((await seen('bag-tag')).text === '6/6', 'six cakes in the bag'); await shot('full');
  await click(await cake(0)); pop = await seen('pop');
  ok(pop.off.join() === '裝袋', `a full bag takes no seventh (${JSON.stringify(pop)})`);
  const q = await page.getByRole('menuitem', { name: '裝袋' }).boundingBox(); await page.mouse.click(q.x + 10, q.y + 10); await page.waitForTimeout(200);
  ok((await snap()).bag === 6, 'not even when its button is clicked'); await page.keyboard.press('Escape');
  ok(await pepper() === sprinkled && /true/.test(sprinkled), `the pepper goes into the bag with its cake (${sprinkled})`);
  await page.keyboard.press('b'); await page.waitForTimeout(500); await page.keyboard.press('Enter'); await page.waitForTimeout(400);
  ok(await G(() => window.__game.shop.open) && (await snap()).bag === 6 && (await snap()).state === 'waiting', 'Enter hands nothing over while the shop is open'); await shot('shop-open');
  await page.keyboard.press('b'); await until(() => window.__dbg.rig.guestK < 1e-3);
  // Clearing the tray asks first; the Enter that answers does not reach the bag.
  await page.keyboard.press('c'); await page.waitForTimeout(300); await page.keyboard.press('Enter'); await page.waitForTimeout(900);
  const kept = await snap(); ok(kept.bag === 6 && kept.state === 'waiting' && await G(() => window.__game.tray.length) === 0, `clearing the tray leaves the bag alone (${JSON.stringify(kept)})`);
  await click(await bag()); pop = await seen('pop'); await shot('bag-choices');
  ok(pop.text === '送出 倒回展示台', `the bag offers to be handed over or poured back (${pop.text})`);
  await choose(page, '倒回展示台'); await page.waitForTimeout(300); await still(); await page.waitForTimeout(500);
  const back = await pieces(); ok(back.length === 6 && back.every((p) => laid.includes(p)), `the cakes lie on the tray as they did\n${laid.join('\n')}\n→\n${back.join('\n')}`);
  ok(await pepper() === sprinkled, 'pepper and all');
  ok(await G(() => window.__game.tray.every((c) => c.group.parent === window.__game.dyn && Math.abs(c.group.scale.x - 1) < 1e-6)), 'at their own size');
  ok((await snap()).bag === 0 && !(await seen('bag-tag')).on, 'and the bag is empty'); await shot('poured-back');
  // A cake from the bag can still go to the board.
  await click(await cake(0)); await choose(page, '放到砧板'); await rest(1);
  ok(await G(() => window.__game.cutting.item?.stage === 'whole' && window.__game.cutting.viewing), 'the other choice brings it to the board');
  await page.context().close();
}

if (parts.includes('glass')) {
  const { page, G } = await open();
  await page.waitForFunction(() => window.__game.service.state === 'waiting');
  // Runs the game's own steps without drawing, and holds every vertex against the pane and its rail.
  const rows = await G(async () => {
    const d = window.__dbg, g = window.__game, s = d.service, T = d.THREE, v = new T.Vector3(), TOP = 1.18, NEAR = -0.396, FAR = -0.426, rows = [];
    s.pace = 1;
    const step = () => { g.tweens.update(1 / 60); s.update(1 / 60); };
    const each = (root, fn) => { root.updateWorldMatrix(true, true); root.traverse((o) => { const p = o.isMesh && o.material.visible ? o.geometry.attributes.position : null; if (p) for (let i = 0; i < p.count; i += 2) fn(v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld), o); }); };
    const part = (o) => { for (; o; o = o.parent) for (const [k, list] of Object.entries({ arm: s.guest.arms, leg: s.guest.legs, ear: s.guest.ears, head: [s.guest.head], tail: [s.guest.tail], bag: [{ o: s.guest.hold }] })) if (list.some((j) => j?.o === o)) return k; return 'body'; };
    const run = (state) => { for (let i = 0; i < 3000 && s.state !== state; i++) step(); return s.state === state; };
    g._updateFilling = () => {};
    const kinds = [...s.kinds];
    for (const kind of kinds) for (const mood of ['happy', 'normal', 'upset']) {
      await new Promise((r) => setTimeout(r));
      if (s.state === 'waiting') s.guest.leave(), s.state = 'leaving', s.t = 0;
      if (!run('away')) throw new Error('nobody leaves');
      if (!s.animals.ready.has(kind)) await s.animals.now(kind);
      s.setOrder({ kind, lines: [{ flavor: 'redbean', n: 5 }], band: 'golden' });
      if (!run('waiting')) throw new Error(`${kind} does not come`);
      for (let k = 0; k < 5; k++) d.spawnCake({ flavor: mood === 'upset' ? 'taro' : 'redbean', fillingMl: 50, done: mood === 'normal' ? 1.8 : 1 });
      for (let i = 0; i < 60; i++) step();
      for (const c of [...g.tray]) s.put(c);
      for (let i = 0; i < 90; i++) step();
      const row = { kind: s.kind, mood, frames: 0, paw: Infinity, bag: Infinity, coin: Infinity, raised: 0, held: 0 };
      const bag = s.bag; s.handOver();
      while (s.state !== 'leaving' || s.t < 1) {
        step(); row.frames++;
        each(s.guest.group, (p, o) => { if (p.y < TOP && p.y > 0.8 && FAR - p.z < row.paw) { row.paw = FAR - p.z; row.at = `${s.guest.act} ${s.guest.since.toFixed(2)} s, ${part(o)}`; } });
        let lo = Infinity, hi = -Infinity;
        each(bag.group, (p) => { if (p.y < TOP) { lo = Math.min(lo, p.z); hi = Math.max(hi, p.z); } });
        if (hi > -Infinity) row.bag = Math.min(row.bag, Math.max(lo - NEAR, FAR - hi));
        const up = s.guest.arms.map((a) => a.hand.getWorldPosition(new T.Vector3()));
        if (s.state === 'taking') row.raised = Math.max(row.raised, Math.min(...s.guest.arms.map((a, i) => up[i].y - a.o.getWorldPosition(v).y)));
        if (s.state === 'peeking' && s.t > 1) row.held = Math.max(...up.map((h) => h.distanceTo(bag.group.localToWorld(v.set(0, 0.05, 0)))));
        for (const o = new T.Object3D(), m = s.coins.mesh, i = { n: 0 }; i.n < m.count; i.n++) { m.getMatrixAt(i.n, o.matrix); v.setFromMatrixPosition(o.matrix); if (v.z < NEAR && v.z > FAR && o.matrix.elements[5] !== 0) row.coin = Math.min(row.coin, v.y - TOP); }
      }
      row.said = s.result.mood; rows.push(row);
    }
    return rows;
  });
  for (const r of rows) console.log(`  ${r.kind.padEnd(9)}${r.mood.padEnd(7)}${r.frames} steps: animal ${(r.paw * 1000).toFixed(0)} mm behind the glass (${r.at}), bag ${(r.bag * 1000).toFixed(0)} mm clear, coins ${(r.coin * 1000).toFixed(0)} mm over it, paws raised ${(r.raised * 1000).toFixed(0)} mm over the shoulders, then ${(r.held * 1000).toFixed(0)} mm from the middle of the bag`);
  ok(rows.length === 3 * new Set(rows.map((r) => r.kind)).size && rows.length >= 3, 'everyone came in every mood');
  for (const r of rows) {
    ok(r.said === r.mood, `${r.kind}: ${r.mood} (${r.said})`);
    ok(r.paw > 0 && r.bag > 0 && r.coin > 0.002, `${r.kind}, ${r.mood}: nothing goes through the glass (${JSON.stringify(r)})`);
    ok(r.raised > 0.05 && r.held < 0.18, `${r.kind}: raises both paws to the bag and holds it between them (${JSON.stringify(r)})`);
  }
  await page.context().close();
}

if (parts.includes('sales')) {
  const { page, G, snap, state, still, click, bag, spawn, put, seen, bar, shot, until } = await open();
  const kinds = [];
  const cakes = (flavor, n, o = {}) => Array.from({ length: n }, () => ({ flavor, fillingMl: 60, ...o }));
  const serve = async (name, order, list, { byClick = false, expect }) => {
    await G((o) => window.__dbg.setOrder(o), order);
    await state('waiting');
    await spawn(list); await put(list.length);
    const purse = (await snap()).coins;
    if (byClick) { await click(await bag()); await choose(page, '送出'); } else await page.keyboard.press('Enter');
    await state('judging'); await page.waitForTimeout(250);
    const s = await snap(), say = await seen('say'), mood = await G(() => window.__game.service.guest.face); await shot(name);
    kinds.push(s.kind);
    console.log(`${name}: ${s.kind}, ${s.result.score} points, ${mood}, "${say.text}", purse ${purse} → ${s.coins}`);
    ok(mood === expect.mood && s.result.mood === expect.mood, `${name}: the customer is ${expect.mood} (${mood})`);
    ok(s.coins - purse === expect.coins, `${name}: ${s.coins - purse} coins, expected ${expect.coins}`);
    ok(say.on && say.fits && expect.say.every((t) => say.text.includes(t)), `${name}: says ${expect.say} (${say.text})`);
    ok(s.bagReady || await until(() => window.__game.service.bagReady).then(() => true), `${name}: the next bag stands open`);
    return s;
  };
  await serve('happy', { lines: [{ flavor: 'redbean', n: 2 }, { flavor: 'custard', n: 1 }], band: 'golden' }, [...cakes('redbean', 2), ...cakes('custard', 1)], { expect: { mood: 'happy', coins: 59, say: ['剛剛好', '+59'] } });

  // Between customers the bag can be filled, but there is nobody to take it.
  await until(() => { const s = window.__game.service; if (s.state !== 'away') return false; s.pause = 1e9; return true; });
  await spawn(cakes('taro', 2, { done: 1.35 })); await put(2);
  ok(!(await seen('ticket')).on && !/送出/.test(await bar()), 'no order and nothing to hand over between customers');
  await page.keyboard.press('Enter'); await page.waitForTimeout(300); ok((await snap()).bag === 2, 'Enter keeps the bag here');
  await click(await bag()); ok((await seen('pop')).off.join() === '送出', 'and its button is dead'); await page.keyboard.press('Escape');
  await serve('full-price', { lines: [{ flavor: 'taro', n: 2 }], band: 'golden' }, [], { byClick: true, expect: { mood: 'normal', coins: 30, say: ['烤太焦', '+30'] } });
  await serve('half-price', { lines: [{ flavor: 'custard', n: 2 }], band: 'golden' }, cakes('custard', 2, { done: 1.8 }), { expect: { mood: 'normal', coins: 15, say: ['烤焦了', '+15'] } });
  await serve('upset', { lines: [{ flavor: 'redbean', n: 2 }], band: 'golden' }, cakes('peanut', 2), { expect: { mood: 'upset', coins: -15, say: ['口味不對', '−15'] } });
  await G(() => { const s = window.__game.store; s.earn(5 - s.coins); });
  await serve('short-of-money', { lines: [{ flavor: 'redbean', n: 3 }], band: 'dark' }, cakes('redbean', 1), { expect: { mood: 'upset', coins: -5, say: ['少兩個', '−5'] } });
  await serve('empty-purse', { lines: [{ flavor: 'redbean', n: 1 }], band: 'golden' }, [{ kind: 'open', flavor: 'redbean', fillingMl: 60 }], { expect: { mood: 'upset', coins: 0, say: ['沒有做好', '沒有錢可以賠'] } });
  const s = await serve('mixed-and-open', { lines: [{ flavor: 'redbean', n: 2 }], band: 'golden' }, [{ fill: { redbean: 45, custard: 25 } }, { kind: 'open', flavor: 'redbean', fillingMl: 60 }], { expect: { mood: 'normal', coins: 15, say: ['沒蓋好'] } });
  ok(s.served === 7, `seven served (${s.served})`);
  ok(kinds.every((k, i) => i === 0 || k !== kinds[i - 1]), `nobody comes twice running (${kinds})`);
  await still();
  await page.context().close();
}

console.log(`${checks} checks passed`);
console.log(errors.length ? 'ERRORS:\n' + [...new Set(errors)].join('\n') : 'console errors: 0');
await browser.close();
process.exit(errors.length ? 1 : 0);
