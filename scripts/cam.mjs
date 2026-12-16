// Verifies the arrow keys sweep the camera between top-down and horizontal.
import { chromium } from 'playwright';
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(process.env.URL ?? 'http://127.0.0.1:5183/?shot=1&demo=1');
await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
await page.waitForTimeout(2500);
const el = () => page.evaluate(() => { const r = window.__dbg.rig; return { el: +(r.cur.el * 180 / Math.PI).toFixed(1), az: +r.cur.az.toFixed(2), dist: +r.effectiveDist.toFixed(2), camY: +window.__dbg.camera.position.y.toFixed(2) }; });
const hold = async (key, ms) => { await page.keyboard.down(key); await page.waitForTimeout(ms); await page.keyboard.up(key); await page.waitForTimeout(900); };
console.log('home', JSON.stringify(await el()));
await hold('ArrowUp', 4000); console.log('after Up', JSON.stringify(await el())); await page.screenshot({ path: 'shots/cam-top.png' });
await hold('ArrowDown', 2200); console.log('mid', JSON.stringify(await el())); await page.screenshot({ path: 'shots/cam-mid.png' });
await hold('ArrowDown', 5000); console.log('after Down', JSON.stringify(await el())); await page.screenshot({ path: 'shots/cam-side.png' });
await hold('ArrowRight', 1500); console.log('after Right', JSON.stringify(await el()));
await hold('-', 2500); console.log('zoom out', JSON.stringify(await el())); await page.screenshot({ path: 'shots/cam-wide.png' });
await page.mouse.move(700, 300); await page.mouse.down({ button: 'right' }); await page.mouse.move(500, 380, { steps: 10 }); await page.mouse.up({ button: 'right' }); await page.waitForTimeout(900);
console.log('right-drag', JSON.stringify(await el()));
await page.mouse.wheel(0, -900); await page.waitForTimeout(900); console.log('wheel in', JSON.stringify(await el()));
await browser.close();
