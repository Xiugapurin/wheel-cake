// Serves customers through real mouse and keyboard input, one for each way it can end, and checks
// what the tray, the bag, the ticket and the purse do on the way. Parts, each from a fresh page:
//   choices  the popover at a cake, filling the bag to the brim, pouring it back, clearing the tray
//   glass    every animal in every mood, step by step: nothing goes through the pane or a body, the bag
//            stays in the paws, feet do not slide (KINDS=cat,pig to pick)
//   heads    every animal in the view the game starts with, on two screens: the whole head in the picture
//   sales    happy, half pleased, upset with and without money to pay for it, open and mixed cakes
// Usage: URL=http://127.0.0.1:5183/?shot=1 node scripts/serve.mjs [outPrefix]   (ONLY=choices,glass)
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { choose, heads, checkHeads } from './measure.mjs';
import { SAID } from '../src/service/speech.js';

const prefix = process.argv[2] ?? 'shots/serve';
const url = process.env.URL ?? 'http://127.0.0.1:5183/?shot=1';
const parts = (process.env.ONLY ?? 'choices,glass,heads,sales').split(',');
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const errors = [];
let checks = 0;
const ok = (cond, label) => { checks++; assert.ok(cond, label); };

async function open(width = 1440, height = 900) {
  const page = await (await browser.newContext({ viewport: { width, height } })).newPage();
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
  ok(pop.on && pop.fits && pop.text === '裝袋 放到砧板 拿起來丟' && !pop.off.length, `a cake offers the bag and the board (${JSON.stringify(pop)})`);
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
  // Runs the game's own steps without drawing, and holds what the picture would show, skinned
  // arms included, against the pane and its rail, against head and belly, and against the ground.
  const rows = await G(async (kinds) => {
    const d = window.__dbg, g = window.__game, s = d.service, T = d.THREE, v = new T.Vector3(), w = new T.Vector3(), TOP = 1.18, NEAR = -0.396, FAR = -0.426, DT = 1 / 60, rows = [];
    s.pace = 1;
    const step = () => { g.tweens.update(DT); s.update(DT); };
    const run = (state) => { for (let i = 0; i < 3000 && s.state !== state; i++) step(); return s.state === state; };
    // three bends a skin by a matrix that only updateMatrixWorld brings up to date.
    const root = (o) => { o.updateWorldMatrix(true, false); o.updateMatrixWorld(true); };
    const each = (o, fn, every = 2) => { root(o); o.traverse((o) => { if (!o.isMesh || !o.material.visible) return; const n = o.geometry.attributes.position.count; for (let i = 0; i < n; i += every) fn(o.getVertexPosition(i, v).applyMatrix4(o.matrixWorld), o, i); }); };
    const part = (guest, o) => { for (; o; o = o.parent) for (const [k, list] of Object.entries({ arm: guest.arms, leg: guest.legs, ear: guest.ears, head: [guest.head], tail: [guest.tail], bag: [{ o: guest.hold }] })) if (list.some((j) => j?.o === o)) return k; return 'body'; };
    g._updateFilling = () => {};
    const ray = new T.Raycaster(), hits = [];
    // How deep a point is inside a round mesh, seen from its middle.
    const inside = (mesh, middle, p) => { w.subVectors(p, middle); const far = w.length(); ray.set(middle, w.normalize()); ray.near = 0; ray.far = 1; hits.length = 0; mesh.raycast(ray, hits); return hits.length ? Math.max(...hits.map((h) => h.distance)) - far : -1; };
    for (const kind of kinds ?? [...s.kinds]) for (const mood of ['happy', 'normal', 'upset']) {
      await new Promise((r) => setTimeout(r));
      if (s.state === 'waiting') s.guest.leave(), s.state = 'leaving', s.t = 0;
      if (!run('away')) throw new Error('nobody leaves');
      if (!s.animals.ready.has(kind)) await s.animals.now(kind);
      g.store.earn(200 - g.store.coins);
      s.setOrder({ kind, lines: [{ flavor: 'redbean', n: 5 }], band: 'golden' });
      if (!run('coming')) throw new Error(`${kind} does not come`);
      const guest = s.guest, { group } = guest, skin = (root) => root.getObjectsByProperty('isMesh', true).filter((o) => o.material.map).sort((a, b) => b.geometry.attributes.position.count - a.geometry.attributes.position.count)[0];
      // The rays start inside, so back faces have to count.
      const shell = (o) => { const m = new T.Mesh(o.geometry, new T.MeshBasicMaterial({ side: T.DoubleSide })); m.matrixWorld = o.matrixWorld; return m; };
      const solid = [[shell(skin(guest.head.o)), guest.head.o, guest.skull, 'head'], [shell(skin(group.children[0])), group, guest.body, 'belly']];
      const row = { kind: s.kind, mood, frames: 0, glass: Infinity, bag: Infinity, coin: Infinity, head: -1, belly: -1, squash: -1, held: 0, slip: 0, way: 0, jump: 0 };
      const max = (k, x, at) => { if (x > row[k]) { row[k] = x; row[`${k}At`] = `${at} in ${guest.act} at ${guest.since.toFixed(2)} s`; } };
      const paws = guest.arms.map((a) => { const o = a.o.children.find((c) => c.isSkinnedMesh), { skinIndex: I, skinWeight: W } = o.geometry.attributes, list = []; for (let i = 0; i < I.count; i++) if (W.getZ(i) > 0.9) list.push(i); return { o, list, was: null }; });
      let soles = new Map(), last = null, bag = null, coins = 0;
      const look = () => {
        row.frames++;
        const now = new Map(), { floor } = guest;
        root(group); const back = solid.map(([, frame]) => frame.matrixWorld.clone().invert());
        each(group, (p, o, i) => {
          if (p.y < TOP && p.y > 0.8 && FAR - p.z < row.glass) { row.glass = FAR - p.z; row.at = `${guest.act} ${guest.since.toFixed(2)} s, ${part(guest, o)}`; }
          if (!guest.air && p.y < floor + 0.0015 && part(guest, o) === 'leg') now.set(o.uuid + i, p.clone());
        });
        // What touches the ground now and did a moment ago has not moved.
        for (const leg of guest.legs) { let least = Infinity; leg.o.traverse((o) => { for (const [k, p] of now) if (k.startsWith(o.uuid) && soles.has(k)) least = Math.min(least, Math.hypot(p.x - soles.get(k).x, p.z - soles.get(k).z)); }); if (least < Infinity) row.slip += least; }
        if (last) row.way += Math.hypot(group.position.x - last.x, group.position.z - last.z); last = group.position.clone();
        soles = now;
        for (const q of paws) {
          const at = new T.Vector3(), worst = solid.map(() => [-1, null]);
          for (const i of q.list) {
            q.o.getVertexPosition(i, v).applyMatrix4(q.o.matrixWorld); at.add(v);
            solid.forEach(([, , hull], k) => { const x = hull.depth(w.copy(v).applyMatrix4(back[k])); if (x > worst[k][0]) worst[k] = [x, v.clone()]; });
          }
          worst.forEach(([x, p], k) => { if (x > -0.005) max(solid[k][3], inside(solid[k][0], solid[k][1].localToWorld(solid[k][2].middle.clone()), p), 'a paw'); });
          at.divideScalar(q.list.length);
          if (q.was) max('jump', at.distanceTo(q.was) / DT, 'paw');
          q.was = at;
        }
        if (bag) {
          let lo = Infinity, hi = -Infinity;
          each(bag.group, (p) => {
            if (p.y < TOP) { lo = Math.min(lo, p.z); hi = Math.max(hi, p.z); }
            solid.forEach(([, , hull, name], k) => max('squash', hull.depth(w.copy(p).applyMatrix4(back[k])), `${name} by the bag`));
          }, 3);
          if (hi > -Infinity) row.bag = Math.min(row.bag, Math.max(lo - NEAR, FAR - hi));
          // The nearest part of each paw to the paper, for those that hold it.
          if (guest.holding && (s.state !== 'taking')) paws.forEach((q, k) => { if (k === 0 && guest.since < 2.9 && s.state === 'judging' || k === 1 && s.state === 'judging' && s.result.mood === 'happy' && guest.since < 3.4) return; let near = Infinity; for (const i of q.list) { q.o.getVertexPosition(i, v).applyMatrix4(q.o.matrixWorld); bag.group.worldToLocal(v); near = Math.min(near, Math.hypot(Math.max(0, Math.abs(v.x) - 0.069), Math.max(0, Math.abs(v.z) - 0.045), Math.max(0, v.y - 0.138, -v.y))); } max('held', near, `paw ${k}`); });
        }
        const m = s.coins.mesh, o = new T.Object3D(), hand = guest.handPoint(new T.Vector3());
        for (let i = 0; i < m.count; i++) {
          m.getMatrixAt(i, o.matrix); v.setFromMatrixPosition(o.matrix); if (Math.hypot(...o.matrix.elements.slice(0, 3)) < 0.1) continue;
          coins = Math.max(coins, m.count);
          if (v.z < NEAR && v.z > FAR) row.coin = Math.min(row.coin, v.y - TOP);
          solid.forEach(([, , hull, name], k) => max('squash', hull.depth(w.copy(v).applyMatrix4(back[k])), `${name} by a coin`));
          if (v.z < -0.5) row.near = Math.min(row.near ?? Infinity, v.distanceTo(hand));
        }
      };
      while (s.state !== 'waiting') { step(); look(); }
      // They look about at random while they wait; as far as they ever turn, whiskers come nearest to the pane.
      for (const to of [-0.275, 0.275]) for (let i = 0; i < 110; i++) { guest.glance = 9; guest.glanceTo = to; step(); look(); }
      for (let k = 0; k < 5; k++) d.spawnCake({ flavor: mood === 'upset' ? 'taro' : 'redbean', fillingMl: 50, done: mood === 'normal' ? 1.8 : 1 });
      for (let i = 0; i < 60; i++) step();
      for (const c of [...g.tray]) s.put(c);
      for (let i = 0; i < 90; i++) step();
      bag = s.bag; soles = new Map(); last = null; for (const q of paws) q.was = null;
      s.handOver();
      while (s.state !== 'leaving' || group.position.x > -1.2) { step(); look(); }
      row.said = s.result.mood; row.coins = coins; rows.push(row);
    }
    return rows;
  }, process.env.KINDS?.split(',') ?? null);
  const mm = (x) => (x * 1000).toFixed(0);
  for (const r of rows) console.log(`  ${r.kind.padEnd(9)}${r.mood.padEnd(7)}${r.frames} steps: animal ${mm(r.glass)} mm behind the glass (${r.at}), bag ${mm(r.bag)}, ${r.coins} coins ${mm(r.coin)} over it and ${mm(r.near)} from the paw; paws ${mm(r.belly)} into the belly (${r.bellyAt ?? 'never near'}) and ${mm(r.head)} into the head (${r.headAt ?? 'never near'}), bag or coin ${mm(r.squash)} (${r.squashAt}); ${mm(r.held)} between paw and paper (${r.heldAt ?? 'always touching'}); feet slide ${mm(r.slip / r.way / 2)} mm a metre; paws up to ${r.jump.toFixed(1)} m/s (${r.jumpAt})`);
  ok(rows.length === 3 * new Set(rows.map((r) => r.kind)).size && rows.length >= 3, 'everyone came in every mood');
  for (const r of rows) {
    ok(r.said === r.mood, `${r.kind}: ${r.mood} (${r.said})`);
    const all = `(${JSON.stringify(r)})`, who = `${r.kind}, ${r.mood}`;
    ok(r.glass > 0 && r.bag > 0 && r.coin > 0.014, `${who}: nothing goes through the glass ${all}`);
    // Bellies are soft: a paw may rest in the fur, with its middle outside.
    ok(r.belly < 0.03 && r.head < 0.008, `${who}: no paw goes into belly or head ${all}`);
    ok(r.squash < 0.014, `${who}: neither do the bag and the coins ${all}`);
    ok(r.held < 0.01, `${who}: both paws are at the bag whenever they have nothing else to do ${all}`);
    ok(r.coins > 0 && r.near < 0.01, `${who}: money leaves from or comes to an open paw ${all}`);
    ok(r.slip / r.way / 2 < 0.03, `${who}: the feet stand still under the body ${all}`);
    ok(r.jump < 3, `${who}: no paw jumps from one pose to the next ${all}`);
  }
  await page.context().close();
}

if (parts.includes('heads')) for (const [w, h] of [[1440, 900], [1280, 720]]) {
  const { page, until } = await open(w, h);
  await until(() => { const { cur, goal } = window.__dbg.rig; return Math.abs(cur.dist - goal.dist) + Math.abs(cur.el - goal.el) + Math.abs(cur.az - goal.az) < 1e-3; });
  checkHeads(await heads(page), `${w}x${h}`, ok);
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
    ok(s.result.notes.map(([what, n]) => what + (n ?? '')).join() === expect.notes, `${name}: finds ${expect.notes} (${JSON.stringify(s.result.notes)})`);
    ok(say.on && say.fits && s.result.lines.length === s.result.notes.length && [...s.result.lines, expect.money].every((t) => say.text.includes(t)), `${name}: says ${s.result.lines} and ${expect.money} (${say.text})`);
    ok(s.bagReady || await until(() => window.__game.service.bagReady).then(() => true), `${name}: the next bag stands open`);
    return s;
  };
  await serve('happy', { lines: [{ flavor: 'redbean', n: 2 }, { flavor: 'custard', n: 1 }], band: 'golden' }, [...cakes('redbean', 2), ...cakes('custard', 1)], { expect: { mood: 'happy', coins: 59, notes: 'perfect', money: '+59' } });

  // Between customers the bag can be filled, but there is nobody to take it.
  await until(() => { const s = window.__game.service; if (s.state !== 'away') return false; s.pause = 1e9; return true; });
  await spawn(cakes('taro', 2, { done: 1.35 })); await put(2);
  ok(!(await seen('ticket')).on && !/送出/.test(await bar()), 'no order and nothing to hand over between customers');
  await page.keyboard.press('Enter'); await page.waitForTimeout(300); ok((await snap()).bag === 2, 'Enter keeps the bag here');
  await click(await bag()); ok((await seen('pop')).off.join() === '送出', 'and its button is dead'); await page.keyboard.press('Escape');
  await serve('full-price', { lines: [{ flavor: 'taro', n: 2 }], band: 'golden' }, [], { byClick: true, expect: { mood: 'normal', coins: 30, notes: 'dark', money: '+30' } });
  await serve('half-price', { lines: [{ flavor: 'custard', n: 2 }], band: 'golden' }, cakes('custard', 2, { done: 1.8 }), { expect: { mood: 'normal', coins: 15, notes: 'burnt', money: '+15' } });
  await serve('upset', { lines: [{ flavor: 'redbean', n: 2 }], band: 'golden' }, cakes('peanut', 2), { expect: { mood: 'upset', coins: -15, notes: 'flavor', money: '−15' } });
  await G(() => { const s = window.__game.store; s.earn(5 - s.coins); });
  await serve('short-of-money', { lines: [{ flavor: 'redbean', n: 3 }], band: 'dark' }, cakes('redbean', 1), { expect: { mood: 'upset', coins: -5, notes: 'missing2', money: '−5' } });
  await serve('empty-purse', { lines: [{ flavor: 'redbean', n: 1 }], band: 'golden' }, [{ kind: 'open', flavor: 'redbean', fillingMl: 60 }], { expect: { mood: 'upset', coins: 0, notes: 'unmade1', money: '沒有錢可以賠' } });
  const s = await serve('mixed-and-open', { lines: [{ flavor: 'redbean', n: 2 }], band: 'golden' }, [{ fill: { redbean: 45, custard: 25 } }, { kind: 'open', flavor: 'redbean', fillingMl: 60 }], { expect: { mood: 'normal', coins: 15, notes: 'open1,mixed', money: '+15' } });
  ok(s.served === 7, `seven served (${s.served})`);
  ok(kinds.every((k, i) => i === 0 || k !== kinds[i - 1]), `nobody comes twice running (${kinds})`);

  // More than was asked for.
  const two = { lines: [{ flavor: 'redbean', n: 2 }], band: 'golden' };
  await serve('one-more', two, cakes('redbean', 3), { expect: { mood: 'happy', coins: 39, notes: 'extra1,thanks', money: '+39' } });
  await serve('a-bagful', two, cakes('redbean', 6), { expect: { mood: 'happy', coins: 39, notes: 'extra4,thanks', money: '+39' } });
  await serve('another-flavour-on-top', two, [...cakes('redbean', 2), ...cakes('taro', 1)], { expect: { mood: 'happy', coins: 39, notes: 'extra1,thanks', money: '+39' } });
  await serve('one-more-makes-up', two, cakes('redbean', 3, { done: 1.35 }), { expect: { mood: 'happy', coins: 39, notes: 'extra1,thanks', money: '+39' } });
  await serve('burnt-on-top', two, [...cakes('redbean', 2), ...cakes('redbean', 1, { done: 1.8 })], { expect: { mood: 'happy', coins: 39, notes: 'perfect', money: '+39' } });
  await serve('wrong-with-more', two, cakes('peanut', 3), { expect: { mood: 'upset', coins: -15, notes: 'flavor', money: '−15' } });

  const tall = await G((said) => {
    const v = window.__game.service.verdict, out = [];
    for (const line of said) { v.show({ mood: 'normal', lines: [line] }, 5); const p = v.el.querySelector('p'); if (p.offsetHeight > parseFloat(getComputedStyle(p).fontSize) * 2) out.push(line); }
    v.hide(); return out;
  }, Object.values(SAID).flat().map((s) => s.replace('{n}', '六')));
  ok(!tall.length, `everything they say fits on one line (${tall})`);
  await still();
  await page.context().close();
}

console.log(`${checks} checks passed`);
console.log(errors.length ? 'ERRORS:\n' + [...new Set(errors)].join('\n') : 'console errors: 0');
await browser.close();
process.exit(errors.length ? 1 : 0);
