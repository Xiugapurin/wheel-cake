// Pours batter with real mouse input and captures the spread, an overfill and a pour between cups.
import { chromium } from 'playwright';
const prefix = process.argv[2] ?? 'shots/pour';
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 600)); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
await page.goto(process.env.URL ?? 'http://127.0.0.1:5186/?shot=1');
await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
await page.evaluate(() => { const r = window.__dbg.rig; r.goal = { az: 0.15, el: 48 * Math.PI / 180, dist: 0.62 }; r.cur = { ...r.goal }; });
await page.waitForTimeout(1500);
const hole = (i) => page.evaluate((i) => window.__game.holeScreen(i), i);
const snap = () => page.evaluate(() => window.__game.snapshot());
let n = 0;
const shot = async (label) => page.screenshot({ path: `${prefix}-${String(n++).padStart(2, '0')}-${label}.png` });
await page.keyboard.press('2');
let p = await hole(5);
await page.mouse.move(p.x, p.y, { steps: 5 }); await page.mouse.down();
for (const ms of [250, 350, 500, 700]) { await page.waitForTimeout(ms); await shot('spread'); }
await page.mouse.up();
console.log('hole5', JSON.stringify((await snap()).holes[5]));
// Overfill the next cup.
p = await hole(6); await page.mouse.move(p.x, p.y, { steps: 5 }); await page.mouse.down();
await page.waitForTimeout(4500); await shot('overfill'); await page.mouse.up();
// Drag across the bare plate between two cups.
const a = await hole(1), b = await hole(2);
await page.mouse.move(a.x, a.y - 60, { steps: 4 }); await page.mouse.down();
await page.mouse.move(b.x, b.y - 60, { steps: 30 }); await page.waitForTimeout(300); await page.mouse.up();
await page.waitForTimeout(1500); await shot('between');
await page.keyboard.press('Escape');
await page.waitForTimeout(12000); await shot('cooking');
const s = await snap();
console.log(JSON.stringify(s.holes.map((h) => [h.fill, h.done, h.spillMm])));
console.log(errors.length ? 'ERRORS:\n' + [...new Set(errors)].join('\n') : 'console errors: 0');
await browser.close();
