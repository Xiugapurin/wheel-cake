// Geometry checks shared by the scripts: does filling stay inside the crusts and above whatever
// a piece stands on, and does what moves move smoothly. Everything is measured on the meshes
// that are drawn, in millimetres.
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
