// Pours short dabs with real mouse input and checks that the pointer, the aiming cross, the
// stream and the batter all meet: cup centre, cup edge and bare plate from several views,
// one quick drag, and cups with filling heaped in them. The landing point is measured from the
// batter height field itself. ONLY=spots,heaps picks parts: spots, drag, ride (the cross rising
// with the batter), heaps, pot (what the pot hides, and when there is no cross).
import { chromium } from 'playwright';

const prefix = process.argv[2] ?? 'shots/aim/aim';
const url = process.env.URL ?? 'http://127.0.0.1:5183/?shot=1';
const LIMIT = 2;                       // mm between the cross and where batter landed
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errors = [], failures = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 500)); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
await page.goto(url);
await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
await page.waitForTimeout(2500);

const G = (fn, arg) => page.evaluate(fn, arg);
const check = (ok, msg) => { if (!ok) { failures.push(msg); console.log('  FAIL', msg); } };

await G(() => {
  const g = window.__game, b = g.batter, d = window.__dbg, T = d.THREE;
  const NX = 224, NZ = 180, W = 350, D = 280;
  window.__aim = {
    field() { const f = new Float32Array(NX * NZ * 4); d.renderer.readRenderTargetPixels(b.a, 0, 0, NX, NZ, f); return f; },
    mark(trace = false) { this.before = this.field(); this.path = []; this.frames = []; this.trace = trace; },
    // Batter added since mark(), as plate-local cells in mm.
    added() {
      const f = this.field(), out = [];
      for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
        const h = f[(j * NX + i) * 4] - this.before[(j * NX + i) * 4];
        if (h > 0.02) out.push([((i + 0.5) / NX - 0.5) * W, ((j + 0.5) / NZ - 0.5) * D, h]);
      }
      return out;
    },
    cross() { const p = g.pourAim.point; return [(p.x - g.gc.x) * 1000, (p.z - g.gc.z) * 1000]; },
  };
  // Batter flows as soon as it is down, off the pile it lands on. To see where a frame's batter
  // comes down, the same step is run on a copy of the state with flow off (no neighbours to
  // flow to), then the real one goes ahead from the untouched original.
  let spare = null;
  const laid = (dt) => {
    spare ??= [b.a.clone(), b.b.clone()];
    d.renderer.copyTextureToTexture(b.a.texture, spare[0].texture);
    const keep = { a: b.a, b: b.b, _frame: b._frame, _touched: b._touched, _reading: b._reading }, texel = b.step.uniforms.uTexel.value, before = window.__aim.field();
    Object.assign(b, { a: spare[0], b: spare[1], _reading: true }); b.step.uniforms.uTexel.value = new T.Vector2(0, 0);
    update(dt);
    const at = centre(before, window.__aim.field());
    Object.assign(b, keep); b.step.uniforms.uTexel.value = texel;
    return at;
  };
  const centre = (f0, f1) => {
    const m = [0, 0, 0];
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) { const k = (j * NX + i) * 4, h = f1[k] - f0[k]; m[0] += h; m[1] += h * ((i + 0.5) / NX - 0.5) * W; m[2] += h * ((j + 0.5) / NZ - 0.5) * D; }
    return [m[1] / m[0], m[2] / m[0]];
  };
  // Where the cross was on every frame that poured, and where that frame's batter landed.
  const update = g.batter.update.bind(g.batter);
  g.batter.update = (dt) => {
    const a = window.__aim, on = g.batter.pour && a.path, land = on && a.trace ? laid(dt) : null;
    update(dt);
    if (!on) return;
    const now = a.cross(), prev = a.path.at(-1) ?? now;
    a.path.push(now);
    if (land) a.frames.push({ x: [0, 1].map((k) => (prev[k] + now[k]) / 2), land, step: Math.hypot(now[0] - prev[0], now[1] - prev[1]) });
  };
  const draw = g.pourAim.draw.bind(g.pourAim), v = new T.Vector3();
  window.__aim.streamGap = 0;
  g.pourAim.draw = (dt, o) => {
    draw(dt, o);
    if (o.pouring) window.__aim.streamGap = Math.max(window.__aim.streamGap, g.stream.updateMatrixWorld() ?? v.set(0, -1, 0).applyMatrix4(g.stream.matrixWorld).distanceTo(g.pourAim.cross.position) * 1000);
  };
});

const setView = async (v) => {
  await G((v) => { const r = window.__dbg.rig; r.goal = v ? { az: v.az, el: v.el * Math.PI / 180, dist: v.dist } : { ...r.home }; r.cur = { ...r.goal }; r.panGoal.set(0, 0, 0); r.pan.set(0, 0, 0); }, v);
  await page.waitForTimeout(400);
};
// Screen position of a plate-local point (mm) at height y (mm) above the plate top.
const screen = (x, y, z) => G(([x, y, z]) => { const g = window.__game; return g.worldScreen(g.gc.x + x / 1000, g.plateY + y / 1000, g.gc.z + z / 1000); }, [x, y, z]);
const wipe = async () => { await page.keyboard.press('Escape'); await page.keyboard.press('x'); await page.waitForTimeout(150); await page.keyboard.press('2'); };
const settled = () => page.waitForFunction(() => window.__game.pourAim.ready && window.__game.pourAim.cross.material.uniforms.uAlpha.value > 0.95);
const pointer = () => G(() => { const p = window.__game.pourAim.cross.position; return window.__game.worldScreen(p.x, p.y, p.z); });

const VIEWS = {
  default: null,
  'top-down': { az: 0, el: 89, dist: 0.8 },
  'near-side': { az: 0, el: 26, dist: 0.8 },
  'from-right': { az: 1.1, el: 40, dist: 0.8 },
};
// Plate-local targets (mm). The cup is the second row, second column: centre (-41, 0). The
// near side of its floor is hidden behind the rim, so the edge spot is on the far side.
const spots = (az) => ({ 'cup centre': [-41, -14.4, 0], 'cup edge': [-41 - 25 * Math.sin(az), -14.4, -25 * Math.cos(az)], 'plate between cups': [0, 0, 44] });
const FILL_SPOT = [-41, -14.4, 0];
let worst = 0;
const only = process.env.ONLY?.split(','), part = async (name, fn) => { if (!only || only.includes(name)) await fn(); };
await part('spots', async () => {
  for (const [view, v] of Object.entries(VIEWS)) {
    await setView(v);
    for (const [spot, at] of Object.entries(spots(v?.az ?? 0))) {
      await wipe();
      const p = await screen(...at);
      await page.mouse.move(p.x, p.y, { steps: 6 });
      await settled();
      await page.screenshot({ path: `${prefix}-${view}-${spot.replaceAll(' ', '-')}.png` });
      const c = await pointer(), off = Math.hypot(c.x - p.x, c.y - p.y);
      check(off < 1.5, `${view}, ${spot}: the cross is under the pointer (${off.toFixed(2)} px off)`);
      await G(() => window.__aim.mark());
      await page.mouse.down();
      await page.waitForFunction(() => window.__aim.path.length >= 3);
      await page.mouse.up();
      const r = await G(() => {
        const a = window.__aim, cells = a.added(), m = cells.reduce((s, c) => s + c[2], 0), x = a.cross();
        return { x, land: [0, 1].map((k) => cells.reduce((s, c) => s + c[k] * c[2], 0) / m), ml: m * (350 / 224) * (280 / 180) / 1000 };
      });
      const d = Math.hypot(r.land[0] - r.x[0], r.land[1] - r.x[1]);
      worst = Math.max(worst, d);
      console.log(`${view.padEnd(10)} ${spot.padEnd(18)} cross (${r.x.map((n) => n.toFixed(1))})  landed (${r.land.map((n) => n.toFixed(1))}) mm  off ${d.toFixed(2)} mm  ${r.ml.toFixed(1)} ml  pointer ${off.toFixed(2)} px`);
      check(r.ml > 0.05, `${view}, ${spot}: batter was poured`);
      check(d <= LIMIT, `${view}, ${spot}: batter lands on the cross (${d.toFixed(2)} mm off)`);
    }
  }
});

await part('drag', async () => {
  // A quick drag along the bare strip between two rows, checked frame by frame.
  await setView(null);
  await wipe();
  const a = await screen(-120, 0, 44), b = await screen(120, 0, 44);
  await page.mouse.move(a.x, a.y, { steps: 6 });
  await settled();
  await G(() => window.__aim.mark(true));
  await page.mouse.down();
  await page.waitForFunction(() => window.__aim.path.length >= 1);
  await page.mouse.move(b.x, b.y, { steps: 26 });
  await page.mouse.up();
  const drag = await G(() => {
    const { path, frames } = window.__aim, cells = window.__aim.added(), xs = path.map((p) => p[0]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), wet = new Set(cells.filter((c) => c[2] > 0.3).map((c) => Math.round(c[0] / 4)));
    let gaps = 0; for (let k = Math.ceil(x0 / 4); k <= Math.floor(x1 / 4); k++) if (!wet.has(k)) gaps++;
    return { x0, x1, frames: frames.length, step: Math.max(...frames.map((f) => f.step)), off: Math.max(...frames.map((f) => Math.hypot(f.land[0] - f.x[0], f.land[1] - f.x[1]))), gaps };
});
await page.screenshot({ path: `${prefix}-drag.png` });
worst = Math.max(worst, drag.off);
console.log(`drag: ${(drag.x1 - drag.x0).toFixed(0)} mm in ${drag.frames} frames, up to ${drag.step.toFixed(1)} mm a frame; batter lands within ${drag.off.toFixed(2)} mm of the cross on every frame`);
check(drag.x1 - drag.x0 > 200, 'the drag crossed the plate');
check(drag.off <= LIMIT, `batter follows the cross while dragging (${drag.off.toFixed(2)} mm off)`);
check(drag.gaps === 0, `the trail has no gaps (${drag.gaps})`);
const gap = await G(() => window.__aim.streamGap);
console.log(`stream end to cross: ${gap.toFixed(3)} mm at most`);
check(gap < 0.5, 'the stream ends at the cross');
});

await part('ride', async () => {
  // Batter piles up under the stream; the cross rides on it instead of staying at the cup floor.
  // Its height is read back from the GPU a few frames late, so each frame's cross is matched
  // to the latest batter surface it agrees with; once the pour stops it must agree outright.
  await setView(null);
  await wipe();
  const q = await screen(...FILL_SPOT);
  await page.mouse.move(q.x, q.y, { steps: 6 }); await settled();
  await G((limit) => {
    const g = window.__game, d = window.__dbg, px = new Float32Array(4), draw = g.pourAim.draw, past = [], w = window.__ride = { lag: 0, frames: 0, rise: 0, off: 0 };
    g.pourAim.draw = (dt, o) => {
      draw(dt, o);
      if (!w.frames && !o.pouring) return;
      const c = g.pourAim.cross.position, x = (c.x - g.gc.x) * 1000, z = (c.z - g.gc.z) * 1000, r = Math.min(...g.batter.cups.map((p) => Math.hypot(x - p.x, z - p.y)));
      d.renderer.readRenderTargetPixels(g.batter.a, Math.floor((x / 350 + 0.5) * 224), Math.floor((z / 280 + 0.5) * 180), 1, 1, px);
      past.unshift(px[0] - 15 * (1 - d.THREE.MathUtils.smoothstep(r, 28.5, 34))); past.length = Math.min(8, past.length);
      const y = (c.y - g.plateY) * 1000;
      w.off = Math.abs(past[0] - y);
      if (++w.frames <= 3 || !o.pouring) return;
      const k = past.findIndex((h) => Math.abs(h - y) <= limit);
      w.lag = Math.max(w.lag, k < 0 ? 99 : k); w.rise = Math.max(w.rise, y + 15);
    };
  }, LIMIT);
  await page.mouse.down();
  await page.waitForFunction(() => window.__ride.frames >= 24);
  await page.screenshot({ path: `${prefix}-pouring.png` });
  await page.mouse.up();
  await page.waitForTimeout(600);
  const ride = await G(() => window.__ride);
  console.log(`filling a cup: the cross rises ${ride.rise.toFixed(0)} mm with the batter, at most ${ride.lag} frames behind, and rests ${ride.off.toFixed(2)} mm from its surface`);
  check(ride.rise > 5 && ride.lag <= 4 && ride.off <= LIMIT, `the cross rides on the batter (${JSON.stringify(ride)})`);
});

await part('heaps', async () => {
  // Filling heaped in a cup: the cross lies on the heap, and the pot rides over it and over tall cakes.
  await setView(null);
  await wipe(); await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  const tub = await G(() => { const p = window.__game.pans[0].getWorldPosition(new window.__dbg.THREE.Vector3()); return window.__game.worldScreen(p.x, p.y - 0.02, p.z); });
  await page.mouse.click(tub.x, tub.y);
  await page.waitForFunction(() => window.__game.mode === 'scoop'); await page.waitForTimeout(1300);
  const mid = await G(() => { const p = window.__game.pans[0].getWorldPosition(new window.__dbg.THREE.Vector3()); return window.__game.worldScreen(p.x, p.y - 0.02, p.z); });
  await page.mouse.move(mid.x, mid.y, { steps: 6 }); await page.mouse.down();
  for (let k = 0; k < 3; k++) await page.mouse.move(mid.x + (k % 2 ? -120 : 120), mid.y - 30 + k * 25, { steps: 14 });
  await page.mouse.up();
  await page.waitForFunction(() => window.__game.mode === 'grill' && window.__game.spoon.ml > 60, null, { timeout: 10000 });
  await page.waitForTimeout(1300);
  const cup = await screen(41, 0, 0);
  await page.mouse.click(cup.x, cup.y);
  await page.waitForFunction(() => window.__game.holes[6].filling?.asleep, null, { timeout: 15000 });
  await G(() => { for (let k = 0; k < 3; k++) window.__dbg.spawnCake({ fill: { custard: 150, redbean: 150 } }); });
  await page.waitForTimeout(1200);
  await page.keyboard.press('2');
  for (const [name, at] of Object.entries({ 'on the heap': [41, 10, 0], 'beside the heap': [-41, -14.4, 0], 'by the display plate': [160, 0, -100] })) {
    const t = await screen(...at);
    await page.mouse.move(t.x, t.y, { steps: 6 }); await settled(); await page.waitForTimeout(500);
    await page.screenshot({ path: `${prefix}-heap-${name.replaceAll(' ', '-')}.png` });
    const r = await G(() => {
      const g = window.__game, T = window.__dbg.THREE, h = g.holes[6], v = new T.Vector3(), holder = g.tools.batter.holder, c = g.pourAim.cross.position, s = window.__game.worldScreen(c.x, c.y, c.z);
      let clear = Infinity;
      const meshes = [h.filling.mesh]; for (const k of g.tray) k.group.traverse((o) => { if (o.isMesh) meshes.push(o); });
      for (const p of g.tools.batter.obj.userData.probes) {
        v.copy(p.p).applyQuaternion(holder.quaternion).add(holder.position);
        for (const m of meshes) { const pos = m.geometry.attributes.position, w = new T.Vector3(); for (let i = 0; i < pos.count; i += 3) clear = Math.min(clear, w.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld).distanceTo(v) - p.r); }
      }
      return { above: (c.y - g.plateY) * 1000, screen: s, clear: clear * 1000 };
    });
    const off = Math.hypot(r.screen.x - t.x, r.screen.y - t.y);
    console.log(`${name}: cross ${r.above.toFixed(1)} mm above the plate, ${off.toFixed(2)} px from the pointer; the pot clears filling and cakes by ${r.clear.toFixed(1)} mm`);
    check(off < 1.5, `${name}: the cross is under the pointer (${off.toFixed(2)} px)`);
    check(r.clear > 0, `${name}: the pot is clear of filling and cakes (${r.clear.toFixed(1)} mm)`);
    if (name === 'on the heap') check(r.above > 5, `the cross lies on the heap (${r.above.toFixed(1)} mm)`);
  }
  await page.keyboard.press('Escape'); await page.waitForTimeout(200); await page.keyboard.press('x'); await page.waitForTimeout(300); await page.keyboard.press('2');
});

await part('pot', async () => {
  // From the default view the pot must not hide the place it is aimed at.
  await setView(null);
  await wipe();
  const hidden = [];
  for (let i = 0; i < 12; i++) {
    const p = await G((i) => window.__game.holeScreen(i), i);
    await page.mouse.move(p.x, p.y, { steps: 4 });
    await settled(); await page.waitForTimeout(250);
    if (await G(() => {
      const g = window.__game, T = window.__dbg.THREE, cam = window.__dbg.camera, to = g.pourAim.point.clone().sub(cam.position), far = to.length();
      const ray = new T.Raycaster(cam.position.clone(), to.normalize(), 0, far);
      return ray.intersectObject(g.tools.batter.holder, true).length > 0;
    })) hidden.push(i);
  }
  console.log(`cups hidden behind the pot from the default view: ${hidden.length ? hidden : 'none'}`);
  check(!hidden.length, `the pot hides cups ${hidden}`);

  await page.mouse.move(1150, 420, { steps: 6 }); await page.waitForTimeout(500);
  check(await G(() => !window.__game.pourAim.cross.visible), 'no cross while the pointer is off the plate');
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  const c5 = await G(() => window.__game.holeScreen(5)); await page.mouse.move(c5.x, c5.y); await page.waitForTimeout(400);
  check(await G(() => !window.__game.pourAim.cross.visible), 'no cross without the pot');
});

if (worst) console.log(`largest landing offset ${worst.toFixed(2)} mm`);
console.log(errors.length ? 'ERRORS:\n' + [...new Set(errors)].join('\n') : 'console errors: 0');
console.log(failures.length ? `FAILED (${failures.length}):\n  ` + failures.join('\n  ') : 'all checks passed');
await browser.close();
process.exit(failures.length || errors.length ? 1 : 0);
