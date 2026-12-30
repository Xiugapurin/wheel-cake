// Animals in front of the stall. Needs `npx vite --host 127.0.0.1 --port 5197`; URL=... for another address, LIFT=0.05 for a higher step.
// node scripts/customers.mjs <folder> [cat,shiba,...] [game|moods|turn|body]
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const [out = 'shots/customers', ids = 'cat,shiba,rabbit,capybara,penguin,pig,sheep,koala', what = 'game'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto((process.env.URL ?? 'http://127.0.0.1:5197/') + '?shot=1');
await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
const view = (az, el, dist) => page.evaluate(([a, e, d]) => { const r = window.__dbg.rig; r.goal = { az: a, el: e * Math.PI / 180, dist: d }; r.cur = { ...r.goal }; }, [az, el, dist]);
for (const id of ids.split(',')) {
  const info = await page.evaluate(async ([id, lift]) => {
    const { makeAnimal, buildAnimal } = await import('/src/customers/animals.js'); const { THREE, scene } = window.__dbg;
    window.__c?.group.removeFromParent(); window.__c?.dispose();
    const t0 = performance.now(), c = window.__c = makeAnimal(id), ms = Math.round(performance.now() - t0);
    c.group.position.set(0.2, 0.61 + lift, -0.64); scene.add(c.group); c.group.updateMatrixWorld(true);
    const steps = []; { const g = buildAnimal(id); for (;;) { const a = performance.now(), r = g.next(); steps.push(performance.now() - a); if (r.done) { r.value.dispose(); break; } } } steps.sort((a, b) => b - a);
    let tris = 0, meshes = 0, drawn = 0; const shown = (o) => !o || (o.visible && shown(o.parent)); const mats = new Set();
    c.group.traverse((o) => { if (o.isMesh) { meshes++; if (shown(o)) drawn++; mats.add(o.material); tris += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3; } });
    const b = new THREE.Box3().setFromObject(c.group, true), s = b.getSize(new THREE.Vector3());
    return { id, ms, tris, meshes, drawn, steps: steps.length, longest: steps.slice(0, 3).map((x) => +x.toFixed(1)), mats: mats.size, belly: +new THREE.Box3().setFromObject(c.group.children[0], true).max.z.toFixed(3), w: +s.x.toFixed(3), h: +b.max.y.toFixed(3), low: +b.min.y.toFixed(3), front: +b.max.z.toFixed(3) };
  }, [id, Number(process.env.LIFT ?? 0)]);
  console.log(JSON.stringify(info));
  if (what === 'game') { await view(0, 36, 1.52); await page.waitForTimeout(900); await page.screenshot({ path: `${out}/${id}.png` }); }
  if (what === 'moods') { await view(0, 20, 1.5); await page.evaluate(() => { const c = window.__c; c.group.position.set(-0.3, 1.25 - c.parts.head.position.y, -0.75); }); for (const m of ['wait', 'happy', 'normal', 'upset']) { await page.evaluate((m) => window.__c.setMood(m), m); await page.waitForTimeout(500); await page.screenshot({ path: `${out}/${id}_${m}.png`, clip: { x: 270, y: 0, width: 520, height: 420 } }); } await page.evaluate(() => window.__c.setMood('wait')); }
  if (what === 'turn') for (const [i, a] of [0, 0.8, 1.57, 3.14].entries()) { await view(0, 20, 1.5); await page.evaluate((a) => { window.__c.group.rotation.y = a; window.__c.group.position.set(0.1, 0.2, -0.75); }, a); await page.waitForTimeout(500); await page.screenshot({ path: `${out}/${id}_turn${i}.png`, clip: { x: 420, y: 0, width: 700, height: 600 } }); }
}
if (what === 'body') {
  await page.evaluate(async (ids) => {
    const { makeAnimal } = await import('/src/customers/animals.js'), { scene, stall } = window.__dbg;
    window.__c.group.removeFromParent(); stall.group.children.slice(0, 2).forEach((g) => { g.visible = false; });
    for (const g of [...scene.children]) if (!g.isLight && g !== stall.group && !g.target && g.type !== 'Object3D') g.visible = false;
    const { THREE } = window.__dbg, b = new THREE.Box3(), z = new THREE.Vector3();
    stall.group.traverse((o) => { if (o.isMesh) { b.setFromObject(o).getSize(z); if (b.max.z > -1.1 && b.min.y > -0.5 && z.y > 0.02 && Math.max(z.x, z.z) < 3) o.visible = false; } });
    for (const e of document.body.children) if (!e.querySelector('canvas') && e.tagName !== 'CANVAS') e.style.display = 'none';
    ids.forEach((id, i) => { const c = makeAnimal(id); c.group.position.set((i - (ids.length - 1) / 2) * 0.56, 0.32, -0.75); scene.add(c.group); });
  }, ids.split(','));
  await view(0, 12, ids.split(',').length > 4 ? 2.6 : 1.9); await page.waitForTimeout(900); await page.screenshot({ path: `${out}/body.png` });
}
console.log('console errors:', errors.length ? errors.join('\n') : 0);
await browser.close();
