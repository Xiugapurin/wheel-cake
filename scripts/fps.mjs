// Usage: node scripts/fps.mjs "ratio=1.5" "ratio=2" ...  Prints uncapped frame rate per URL query.
import { chromium } from 'playwright';
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
for (const q of process.argv.slice(2)) {
  const page = await browser.newPage({ viewport: { width: 1512, height: 982 }, deviceScaleFactor: 2 });
  await page.goto('http://127.0.0.1:5183/?demo=1&' + q);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
  await page.waitForTimeout(5000);
  const r = await page.evaluate(async () => {
    const ts = []; await new Promise((res) => { const f = (t) => { ts.push(t); ts.length < 240 ? requestAnimationFrame(f) : res(); }; requestAnimationFrame(f); });
    const total = ts[ts.length - 1] - ts[0];
    const R = window.__dbg.renderer;
    return { fps: +(1000 * (ts.length - 1) / total).toFixed(1), px: [R.domElement.width, R.domElement.height] };
  });
  console.log(q.padEnd(34), JSON.stringify(r));
  await page.close();
}
await browser.close();
