// Geometry checks shared by the scripts: does filling stay inside the crusts and above whatever
// a piece stands on, does what moves move smoothly, and does filling that comes onto the spoon
// or into a cup behave like something with weight. Millimetres, millilitres, metres per second.

// Everything in the shop that can be scooped, and a page or context that starts with it bought.
export const BOUGHT = ['bubbletea', 'oreo', 'cheesepotato', 'lobster'];
export const withTubs = (target) => target.addInitScript((ids) => { localStorage.setItem('wheel-cake', JSON.stringify({ v: 1, coins: 0, owned: ids.map((id) => `flavor:${id}`), paint: {} })); }, BOUGHT);
export const installMeasure = (page) => page.evaluate(() => {
  const g = window.__game, T = window.__dbg.THREE, rc = new T.Raycaster(), v = new T.Vector3(), down = new T.Vector3(0, -1, 0), up = new T.Vector3(0, 1, 0), at = new T.Vector3();
  const r = (x, n = 1) => +x.toFixed(n);
  // Share of a crust's flat face that has filling in front of it, seen square on from outside.
  const through = (shell, pile, dir) => {
    if (!shell?.isShell || !pile?.mesh) return 0;
    const c = shell.group.getWorldPosition(new T.Vector3());
    let n = 0, over = 0;
    for (let i = 0; i < 25; i++) for (let j = 0; j < 25; j++) {
      const x = (i / 24 - 0.5) * 0.057, z = (j / 24 - 0.5) * 0.057;
      if (Math.hypot(x, z) > 0.0285) continue;
      rc.set(at.set(c.x + x, c.y - dir.y * 0.3, c.z + z), dir);
      const a = rc.intersectObject(shell.body, false)[0], b = rc.intersectObject(pile.mesh, false)[0];
      if (!a) continue;
      n++; if (b && b.distance < a.distance - 5e-5) over++;
    }
    return n ? r(over / n, 3) : 0;
  };
  window.__measure = {
    // `piece`: anything with base, lid and group; `foot`: height of the surface it stands on.
    fit({ base, lid, group }, foot = null) {
      group.updateWorldMatrix(true, true);
      const pile = base.filling, c = group.getWorldPosition(new T.Vector3()), y0 = foot ?? c.y, pos = pile?.mesh?.geometry.attributes.position;
      let low = Infinity, under = 0;
      if (pos) for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(pile.mesh.matrixWorld); low = Math.min(low, v.y); if (v.y < y0 - 1e-4) under++; }
      return { throughLid: through(lid, pile, down), throughBase: through(base, pile, up), low: pos ? r((low - y0) * 1000, 2) : 0, under: pos ? r(under / pos.count, 3) : 0 };
    },
    // Runs every frame's animation in eight parts and records fn() after each, so the motion is
    // looked at just as closely however slow the frames are. Ends with stop().
    record(fn) {
      const w = g.tweens, log = []; let t = 0;
      w.update = (dt) => { for (let k = 0; k < 8; k++) { Object.getPrototypeOf(w).update.call(w, dt / 8); t += dt / 8; const x = fn(); if (x !== null) log.push([t, ...x]); } };
      window.__measure.stop = () => { delete w.update; return log; };
    },
  };
});
// The worst jump in a recorded height (m, column `k` of [time, …] rows): a step whose speed is
// out of all proportion to the steps on either side of it. Returns { mm, ratio }.
export function worstJump(log, k = 1) {
  const speed = log.slice(1).map((e, i) => ({ mm: (e[k] - log[i][k]) * 1000, v: Math.abs(e[k] - log[i][k]) * 1000 / Math.max(1e-3, e[0] - log[i][0]) }));
  let worst = { mm: 0, ratio: 0 };
  speed.forEach((s, i) => { const near = Math.max(speed[i - 1]?.v ?? 0, speed[i + 1]?.v ?? 0, 150), ratio = s.v / near; if (Math.abs(s.mm) > 1 && ratio > worst.ratio) worst = { mm: +s.mm.toFixed(1), ratio: +ratio.toFixed(1) }; });
  return worst;
}

// Watches the spoon's load on every frame from start() to stop() and keeps the worst of each:
//   over    how far the pile stands above what its volume, or the tub beside it, can hold up (mm)
//   up      fastest a portion climbed both against the spoon and against the tub (m/s)
//   air     portions touching neither pile, bowl nor tub, on the worst frame
//   born    how far above the tub's surface a new portion's middle was on its first frame (mm)
//   extra   filling that came onto the spoon without leaving the tub in the same frame (ml)
//   lead    where new filling came in along the stroke, by volume: 1 at the leading rim, -1 at the trailing one
export const installEnter = (page, S) => page.evaluate((S) => {
  const g = window.__game, T = window.__dbg.THREE, bowl = 2 / 3 * Math.PI * S.a * S.b * S.depth * 1e6;
  const surf = (s, Y, x, z) => {
    const fx = Math.min(s.nx - 1e-4, Math.max(0, (x / s.hx * 0.5 + 0.5) * s.nx)), fz = Math.min(s.nz - 1e-4, Math.max(0, (z / s.hz * 0.5 + 0.5) * s.nz)), i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, w = s.nx + 1;
    return (Y[j * w + i] * (1 - u) + Y[j * w + i + 1] * u) * (1 - v) + (Y[(j + 1) * w + i] * (1 - u) + Y[(j + 1) * w + i + 1] * u) * v;
  };
  // Highest the surface is within `r` of a point.
  const near = (s, Y, x, z, r) => { let m = surf(s, Y, x, z); for (let k = 0; k < 8; k++) m = Math.max(m, surf(s, Y, x + r * Math.cos(k * Math.PI / 4), z + r * Math.sin(k * Math.PI / 4))); return m; };
  const heights = (s) => { const a = s.fill.geometry.attributes.position.array, Y = new Float32Array(a.length / 3); for (let k = 0; k < Y.length; k++) Y[k] = a[k * 3 + 1]; return Y; };
  window.__enter = {
    // A full, level tub and an empty spoon.
    fresh(pan, keep = false) {
      const s = g.pans[pan].userData.scoop, p = s.fill.geometry.attributes.position;
      for (let v = 0; v < p.count; v++) p.setY(v, s.level[v]);
      p.needsUpdate = true; for (const c of s.chunks) { c.instanceMatrix.array.set(c.userData.rest); c.instanceMatrix.needsUpdate = true; }
      if (!keep) g.spoon.empty();
    },
    start() {
      const w = this.worst = { frames: 0, over: -Infinity, top: 0, topMl: 0, up: 0, air: 0, born: -Infinity, extra: 0, lead: 0, bornMl: 0, into: 0 };
      const update = g.update.bind(g), last = new Map(), v = new T.Vector3(), at = new T.Vector3();
      let t0 = g.time, c0 = null, first = true;
      const go = { x: 0, z: 0 };
      // Where each new portion came in. The bowl takes it along for the rest of that frame, over
      // ground that may lie lower, so at the end of a long frame that can no longer be told.
      const rig = g.spoonRig, load0 = g.spoon, came0 = new Map(), step = {};
      rig._look = (s, out, x, y, z, X, N, Z) => { Object.assign(step, { x, y, z, X, N, Z }); return Object.getPrototypeOf(rig)._look.call(rig, s, out, x, y, z, X, N, Z); };
      load0.feed = (...a) => {
        const n = load0.parts.length;
        Object.getPrototypeOf(load0).feed.apply(load0, a);
        const p = load0.parts[n];
        if (p) came0.set(p, { v: p.v, ly: p.y, x: step.x + p.x * step.X.x + p.y * step.N.x + p.z * step.Z.x, y: step.y + p.x * step.X.y + p.y * step.N.y + p.z * step.Z.y, z: step.z + p.x * step.X.z + p.y * step.N.z + p.z * step.Z.z });
      };
      g.update = (dt) => {
        came0.clear();
        const s = g.pan >= 0 ? g.pans[g.pan].userData.scoop : null, before = s ? heights(s) : null;
        update(dt);
        const h = g.tools.fill.holder, time = g.time - t0, load = g.spoon, parts = load.parts; t0 = g.time;
        if (!s || g.pan < 0 || time <= 0) { last.clear(); return; }
        const o = g.pans[g.pan].getWorldPosition(new T.Vector3()), after = heights(s), cell = (2 * s.hx / s.nx) * (2 * s.hz / s.nz) * 1e6;
        const c = h.position, X = new T.Vector3(1, 0, 0).applyQuaternion(h.quaternion), N = new T.Vector3(0, 1, 0).applyQuaternion(h.quaternion), Z = new T.Vector3(0, 0, 1).applyQuaternion(h.quaternion);
        if (c0) { const dx = c.x - c0.x, dz = c.z - c0.z, l = Math.hypot(dx, dz); if (l > 3e-4) { go.x = dx / l; go.z = dz / l; } }
        c0 = c.clone();
        const ml = parts.reduce((a, p) => a + p.v, 0);
        // The tub's surface beside the bowl, in the spoon's own frame.
        let tub = -Infinity;
        for (let k = 0; k < 12; k++) { const a = k / 6 * Math.PI, u = 1.35 * S.a * Math.cos(a), w2 = 1.35 * S.b * Math.sin(a); const px = c.x - o.x + X.x * u + Z.x * w2, pz = c.z - o.z + X.z * u + Z.z * w2; tub = Math.max(tub, (surf(s, before, px, pz) + o.y - (c.y + X.y * u + Z.y * w2)) / N.y); }
        const holds = 1.5 * Math.max(0, ml - bowl) * 1e-6 / (Math.PI * S.a * S.b * 1.44);
        const over = (load.top - Math.max(holds * 1.2 + 0.007, tub + 0.007)) * 1000;
        if (parts.length && load.mesh && over > w.over) { w.over = over; }
        if (load.mesh && load.top * 1000 > w.top) { w.top = load.top * 1000; w.topMl = ml; }
        if (load.mesh && load.walls.length) {
          const a = load.mesh.geometry.attributes.position.array;
          for (const { n, d } of load.walls) for (let k = 0; k < a.length; k += 3) w.into = Math.max(w.into, (d - a[k] * n.x - a[k + 1] * n.y - a[k + 2] * n.z) * 1000);
        }
        // What was gained: portions may join each other, and shed ones leave over the rim.
        let air = 0, came = ml; for (const [p, was] of last) came -= parts.includes(p) || !was.loose ? was.v : 0;
        for (const p of parts) {
          at.set(p.x, p.y, p.z).applyQuaternion(h.quaternion).add(c);
          let was = last.get(p);
          const px = at.x - o.x, pz = at.z - o.z, entry = came0.get(p) ?? { v: p.v, ly: p.y, x: px, y: at.y - o.y, z: pz };
          if (!was) {
            if (!first) {
              const above = (entry.y - Math.max(near(s, before, entry.x, entry.z, 0.006), near(s, after, entry.x, entry.z, 0.006))) * 1000;
              was = { ...entry, y: entry.y + o.y };
              w.born = Math.max(w.born, above);
              const u = (at.x - c.x) * go.x + (at.z - c.z) * go.z, e = Math.hypot(S.a * (X.x * go.x + X.z * go.z), S.b * (Z.x * go.x + Z.z * go.z)) || S.a;
              w.lead += u / e * p.v; w.bornMl += p.v;
            }
          }
          if (was) {
            const up = Math.min((at.y - was.y) / time, (p.y - was.ly) / time);
            // One that is still gathering filling shifts as it gathers; that is not climbing.
            if (!p.loose && was.v > 0.7 * p.v && up > w.up) w.up = up;
          }
          last.set(p, { y: at.y, ly: p.y, v: p.v, loose: p.loose });
          if (p.loose) continue;
          const e = Math.hypot(p.x / S.a, p.z / S.b), metal = e < 1 ? -S.depth * Math.sqrt(1 - e * e) : 0;
          const held = p.y - p.r * 1.3 <= metal || at.y - p.r * 1.3 <= o.y + near(s, after, px, pz, p.r + 0.003) || parts.some((q) => q !== p && Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z) < (q.r + p.r) * 1.05);
          if (!held) air++;
        }
        for (const p of last.keys()) if (!parts.includes(p)) last.delete(p);
        w.air = Math.max(w.air, air);
        let lost = 0; for (let k = 0; k < before.length; k++) lost += Math.max(0, before[k] - after[k]);
        if (!first && came > 0) w.extra = Math.max(w.extra, came - lost * cell);
        first = false; w.frames++;
      };
      this.off = () => { delete g.update; delete rig._look; delete load0.feed; };
    },
    stop() { this.off(); const w = this.worst, r = (x) => +x.toFixed(2); return { frames: w.frames, over: r(w.over), top: r(w.top), topMl: r(w.topMl), up: r(w.up), air: w.air, born: r(w.born), extra: r(w.extra), into: r(w.into), lead: r(w.bornMl ? w.lead / w.bornMl : 0), ml: r(g.spoon.ml) }; },
  };
}, S);

// Follows every portion of filling, wherever it is, from start() to stop(), and keeps the worst of
//   up, side, down   how fast one moved from one frame to the next, off the spoon (m/s)
//   flung            how fast one went sideways or up in the frame it left the spoon (m/s)
//   high             how far any of the filling rose above where it was let go (mm)
export const installTrack = (page) => page.evaluate(() => {
  const g = window.__game, T = window.__dbg.THREE;
  const places = () => {
    const out = new Map(), v = new T.Vector3(), put = (parts, group, where) => { group.updateWorldMatrix(true, false); for (const p of parts) { v.set(p.x, p.y, p.z).applyMatrix4(group.matrixWorld); out.set(p, { x: v.x, y: v.y, z: v.z, where }); } };
    put(g.spoon.parts, g.spoon.group, 'spoon');
    for (const h of g.holes) { for (const q of [h.filling, h.shell?.filling]) if (q) put(q.parts, q.group, 'cup'); if (h.spill) put(h.spill.parts, h.spill.group, 'spill'); }
    const f = g.held?.shell.filling; if (f) put(f.parts, f.group, 'held');
    for (const d of g.drops.items) out.set(d.p, { x: d.pos.x, y: d.pos.y, z: d.pos.z, where: 'drop' });
    return out;
  };
  window.__track = {
    start() {
      const w = this.worst = { frames: 0, up: 0, side: 0, down: 0, flung: 0, high: -Infinity, n: 0 }, update = g.update.bind(g), gone = new Map();
      let was = places();
      g.update = (dt) => {
        update(dt);
        const now = places();
        if (dt > 0) for (const [p, a] of now) {
          const b = was.get(p);
          if (!b || a.where === 'spoon' || a.where === 'held') continue;
          const dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z, side = Math.hypot(dx, dz);
          if (b.where === 'spoon') { if (a.where === 'cup') w.flung = Math.max(w.flung, Math.hypot(side, Math.max(0, dy)) / dt); gone.set(p, b.y); w.n++; continue; }
          w.up = Math.max(w.up, dy / dt); w.down = Math.max(w.down, -dy / dt); w.side = Math.max(w.side, side / dt);
          if (gone.has(p)) w.high = Math.max(w.high, (a.y - gone.get(p)) * 1000);
        }
        was = now; w.frames++;
      };
      this.off = () => { delete g.update; };
    },
    stop() { this.off(); const o = {}; for (const [k, x] of Object.entries(this.worst)) o[k] = +x.toFixed(2); return o; },
  };
});

// Clicks one of the choices that a click on the display tray or the bag offers.
export const choose = async (page, text) => {
  const item = page.getByRole('menuitem', { name: text, exact: true });
  await item.waitFor({ state: 'visible', timeout: 5000 });
  const b = await item.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 4 });
  await page.mouse.down(); await page.waitForTimeout(40); await page.mouse.up();
};

// Serves every animal in every mood without drawing, from standing at the glass to walking off, and
// returns for each how the worst moment looked in the view as it is, in px: `head` from the edge of
// the picture (or of what the buttons leave free on a phone) to the whole head with ears and hat,
// `rail` from the face to the top rail of the glass, `slip` and `say` from the face to the order and
// to what the customer says.
export const heads = (page) => page.evaluate(async () => {
  const d = window.__dbg, g = window.__game, s = d.service, T = d.THREE, v = new T.Vector3(), cam = d.camera, rows = [];
  const step = () => { g.tweens.update(1 / 30); s.update(1 / 30); }, run = (f) => { for (let i = 0; i < 3000 && !f(); i++) step(); if (!f()) throw new Error(`stuck at ${s.state}`); };
  g._updateFilling = () => {}; s.pace = 1;
  if (s.state === 'coming') run(() => s.state === 'waiting');
  if (s.state === 'waiting') { s.guest.leave(); s.state = 'leaving'; s.t = 0; }
  const box = (roots) => {
    const b = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
    for (const root of roots) root.traverseVisible((o) => { const p = o.isMesh && o.geometry.attributes.position; for (let i = 0; p && i < p.count; i += 2) { o.getVertexPosition(i, v).applyMatrix4(o.matrixWorld).project(cam); const x = (v.x + 1) / 2 * innerWidth, y = (1 - v.y) / 2 * innerHeight; b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y); } });
    return b;
  };
  const apart = (a, id) => { const e = document.getElementById(id), r = e.getBoundingClientRect(); return e.classList.contains('on') ? Math.max(a.x0 - r.right, r.left - a.x1, a.y0 - r.bottom, r.top - a.y1) : Infinity; };
  const free = d.rig.stage?.getBoundingClientRect() ?? { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
  for (const kind of s.kinds) for (const mood of ['happy', 'normal', 'upset']) {
    await new Promise((r) => setTimeout(r));
    if (!s.animals.ready.has(kind)) await s.animals.now(kind);
    g.store.earn(200 - g.store.coins); s.pause = 1e9;
    run(() => s.state === 'away'); s.setOrder({ kind, lines: [{ flavor: 'redbean', n: 5 }], band: 'golden' }); run(() => s.state === 'waiting');
    const row = { kind, mood, head: Infinity, rail: Infinity, slip: Infinity, say: Infinity }, p = s.guest.model.parts;
    const least = (k, x) => { if (x < row[k]) { row[k] = x; row[`${k}At`] = `${s.state} ${s.t.toFixed(2)}`; } };
    const look = () => {
      s.draw(); s.guest.group.updateMatrixWorld(true); cam.updateMatrixWorld();
      const h = box([p.head]), f = box([...p.face.eyes, ...Object.values(p.face.mouths)]);
      least('head', Math.min(h.x0 - free.left, free.right - h.x1, h.y0 - free.top, free.bottom - h.y1));
      least('rail', g.worldScreen(s.guest.group.position.x, 1.186, -0.418).y - f.y1);
      least('slip', apart(f, 'ticket')); least('say', apart(f, 'say'));
    };
    for (let i = 0; i < 150; i++) { step(); look(); }
    for (let k = 0; k < 5; k++) d.spawnCake({ flavor: mood === 'upset' ? 'taro' : 'redbean', fillingMl: 50, done: mood === 'normal' ? 1.8 : 1 });
    run(() => g.tray.every((c) => !c.moving)); for (const c of [...g.tray]) s.put(c); run(() => s.canHand);
    const show = g.touch?.guest; if (show) g.touch.guest = () => {};
    s.handOver();
    while (s.state !== 'leaving') { step(); if (s.state !== 'leaving') look(); }
    if (show) g.touch.guest = show;
    row.said = s.result.mood; rows.push(row);
  }
  return rows;
});
export const checkHeads = (rows, where, ok) => {
  const low = (k) => rows.reduce((a, b) => (b[k] < a[k] ? b : a)), say = (k) => { const r = low(k); return `${r[k].toFixed(0)} px (${r.kind}, ${r[`${k}At`]} s)`; };
  console.log(`${where}: ${rows.length} customers, heads at least ${say('head')} inside the view, faces ${say('rail')} over the rail, ${say('slip')} from the order and ${say('say')} from what they say`);
  for (const r of rows) {
    const who = `${where}: ${r.kind}, ${r.mood}`, all = JSON.stringify(r);
    ok(r.said === r.mood && r.head > 0, `${who}: the whole head is in view ${all}`);
    ok(r.rail > 0, `${who}: the rail is clear of the face ${all}`);
    ok(r.slip > 0 && r.say > 0, `${who}: nothing covers the face ${all}`);
  }
};
