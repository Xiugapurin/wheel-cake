// Animals in front of the stall. Needs `npx vite --host 127.0.0.1 --port 5197`; URL=... for another address.
// node scripts/customers.mjs <folder> [cat,shiba,...] [game|moods|turn]
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const [out = 'shots/customers', ids = 'cat,shiba,bear,rabbit,capybara,frog', what = 'game'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto((process.env.URL ?? 'http://127.0.0.1:5197/') + '?shot=1');
await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
const view = (az, el, dist) => page.evaluate(([a, e, d]) => { const r = window.__dbg.rig; r.goal = { az: a, el: e * Math.PI / 180, dist: d }; r.cur = { ...r.goal }; }, [az, el, dist]);
for (const id of ids.split(',')) {
  const info = await page.evaluate(async (id) => {
    const { makeAnimal } = await import('/src/customers/animals.js'); const { THREE, scene } = window.__dbg;
    window.__c?.group.removeFromParent(); window.__c?.dispose();
    const t0 = performance.now(), c = window.__c = makeAnimal(id), ms = Math.round(performance.now() - t0);
    c.group.position.set(0.2, 0, -0.64); scene.add(c.group); c.group.updateMatrixWorld(true);
    let tris = 0, meshes = 0; const mats = new Set();
    c.group.traverse((o) => { if (o.isMesh) { meshes++; mats.add(o.material); tris += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3; } });
    const b = new THREE.Box3().setFromObject(c.group, true), s = b.getSize(new THREE.Vector3());
    return { id, ms, tris, meshes, mats: mats.size, w: +s.x.toFixed(3), h: +b.max.y.toFixed(3), low: +b.min.y.toFixed(3), front: +b.max.z.toFixed(3) };
  }, id);
  console.log(JSON.stringify(info));
  if (what === 'game') { await view(0, 36, 1.52); await page.waitForTimeout(900); await page.screenshot({ path: `${out}/${id}.png` }); }
  if (what === 'moods') { await view(0, 36, 1.52); for (const m of ['wait', 'happy', 'normal', 'upset']) { await page.evaluate((m) => window.__c.setMood(m), m); await page.waitForTimeout(500); await page.screenshot({ path: `${out}/${id}_${m}.png`, clip: { x: 670, y: 0, width: 370, height: 300 } }); } }
  if (what === 'turn') for (const [i, a] of [0, 0.8, 1.57, 3.14].entries()) { await view(0, 20, 1.5); await page.evaluate((a) => { window.__c.group.rotation.y = a; window.__c.group.position.set(0.1, 0.2, -0.75); }, a); await page.waitForTimeout(500); await page.screenshot({ path: `${out}/${id}_turn${i}.png`, clip: { x: 420, y: 0, width: 700, height: 600 } }); }
}
console.log('console errors:', errors.length ? errors.join('\n') : 0);
await browser.close();
