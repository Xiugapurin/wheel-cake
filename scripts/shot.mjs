// Usage: node scripts/shot.mjs <outPrefix> [az,elDeg,dist ...]
// Loads the running dev server in headed-GPU Chrome and saves one PNG per view.
import { chromium } from 'playwright';

const [, , prefix = 'shots/s', ...views] = process.argv;
const url = process.env.URL ?? 'http://127.0.0.1:5183/?shot=1';
const browser = await chromium.launch({
  channel: 'chrome', headless: true,
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: Number(process.env.DPR ?? 1) });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`); });
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
await page.goto(url);
try { await page.waitForFunction(() => window.__ready === true, null, { timeout: 45000 }); }
catch (e) { console.log('NOT READY\n' + [...new Set(errors)].slice(0, 15).join('\n')); await browser.close(); process.exit(1); }
await page.waitForTimeout(Number(process.env.WAIT ?? 1500));
const list = views.length ? views : ['0,52,1.05'];
let n = 0;
for (const v of list) {
  const [az, el, dist] = v.split(',').map(Number);
  await page.evaluate(([az, el, dist]) => {
    const r = window.__dbg.rig;
    r.goal = { az, el: el * Math.PI / 180, dist }; r.cur = { ...r.goal };
  }, [az, el, dist]);
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${prefix}-${n++}.png` });
}
const info = await page.evaluate(() => ({ fps: window.__dbg.fps, gl: window.__dbg.renderer.getContext().getParameter(window.__dbg.renderer.getContext().VERSION), calls: window.__dbg.renderer.info.render.calls, tris: window.__dbg.renderer.info.render.triangles }));
console.log(JSON.stringify(info));
if (errors.length) console.log('CONSOLE:\n' + [...new Set(errors)].slice(0, 25).join('\n'));
await browser.close();
