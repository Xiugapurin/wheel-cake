// Measures rendering load for one build in two scenes: the idle free view, and batter cooking on the plate.
// Usage: node scripts/perf.mjs <baseUrl> [query]      e.g. node scripts/perf.mjs http://127.0.0.1:5183/ "ratio=1.5&fps=0"
// Reports, per scene over a fixed wall-clock window:
//   renders/s   composer.render calls per second (frames actually drawn)
//   gpu ms/s    with GPUQ=1: GPU time per wall-clock second, from EXT_disjoint_timer_query_webgl2 around
//               each rAF callback (its polling adds sync points, and on ANGLE/Metal it over-reads when the GPU is saturated)
//   gpu ms/f    the same per drawn frame
//   gpu util %  macOS IOAccelerator "Device Utilization %", sampled every 250 ms (whole machine)
//   gap p50/p95 wall-clock ms between drawn frames;  render cpu p50: ms spent in composer.render
//   main ms/s   renderer main-thread task time per second (CDP Performance.TaskDuration)
//   gpu-proc    GPU process CPU time per second (CDP SystemInfo.getProcessInfo)
// Headless, rAF runs unthrottled (--disable-frame-rate-limit): use it with fps=0 and a fixed ratio to compare
// the cost of a frame. Headless pacing is not representative of a real display (ticks stall after frames
// that draw nothing), so measure frames actually drawn on a real display with HEADED=1 (opens a window).
// HZ=<n> swaps rAF for a timer-paced one; kept for experiments, it suffers from the same headless stalls.
import { chromium } from 'playwright';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const [, , base = 'http://127.0.0.1:5183/', query = ''] = process.argv;
const WINDOW = Number(process.env.WINDOW ?? 6000);
const shotDir = process.env.SHOTS;
const headed = !!process.env.HEADED;
const browser = await chromium.launch({ channel: 'chrome', headless: !headed, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', ...(headed ? [] : ['--disable-gpu-vsync', '--disable-frame-rate-limit'])] });
const bcdp = await browser.newBrowserCDPSession();

async function gpuProcCpu() {
  try {
    const { processInfo } = await bcdp.send('SystemInfo.getProcessInfo');
    return processInfo.filter((p) => p.type === 'GPU').reduce((a, p) => a + p.cpuTime, 0);
  } catch { return NaN; }
}

const page = await browser.newPage({ viewport: { width: 1512, height: 982 }, deviceScaleFactor: 2 });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
await page.addInitScript(([hz, gpuq]) => {
  const P = window.__perf = { renders: 0, gpuNs: 0, gpuFrames: 0, pending: [], ext: null, gl: null, disjoint: 0 };
  let raf = window.requestAnimationFrame.bind(window);
  if (hz) {
    const period = 1000 / hz, queue = [];
    const pump = () => {
      const now = performance.now(), list = queue.splice(0);
      for (const cb of list) cb(now);
      setTimeout(pump, period - (performance.now() % period));
    };
    setTimeout(pump, period);
    raf = (cb) => { queue.push(cb); return queue.length; };
  }
  window.requestAnimationFrame = (cb) => raf((t) => {
    const gl = P.gl ?? (P.gl = window.__dbg?.renderer.getContext());
    if (gl && P.ext === null) P.ext = (gpuq && gl.getExtension('EXT_disjoint_timer_query_webgl2')) || false;
    let q = null;
    if (P.ext && P.on) { q = gl.createQuery(); gl.beginQuery(P.ext.TIME_ELAPSED_EXT, q); }
    cb(t);
    if (q) { gl.endQuery(P.ext.TIME_ELAPSED_EXT); P.pending.push(q); }
    if (gl && P.ext) {
      if (gl.getParameter(P.ext.GPU_DISJOINT_EXT)) { P.disjoint++; }
      while (P.pending.length && gl.getQueryParameter(P.pending[0], gl.QUERY_RESULT_AVAILABLE)) {
        const done = P.pending.shift();
        P.gpuNs += gl.getQueryParameter(done, gl.QUERY_RESULT); P.gpuFrames++;
        gl.deleteQuery(done);
      }
    }
  });
}, [Number(process.env.HZ ?? 0), !!process.env.GPUQ]);
const sep = base.includes('?') ? '&' : '?';
await page.goto(base + (query ? sep + query : ''));
await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
await page.evaluate(() => {
  const c = window.__dbg.composer, r = c.render.bind(c);
  c.render = (...a) => {
    const P = window.__perf, t = performance.now();
    P.renders++;
    if (P.on) { P.gaps.push(t - P.lastRender); P.cpu.push(0); }
    P.lastRender = t;
    const out = r(...a);
    if (P.on) P.cpu[P.cpu.length - 1] = performance.now() - t;
    return out;
  };
});
const cdp = await page.context().newCDPSession(page);
await cdp.send('Performance.enable');
const metric = async (name) => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === name)?.value ?? NaN;

const view = () => page.evaluate(() => { const r = window.__dbg.rig; r.goal = { az: 0, el: 52 * Math.PI / 180, dist: 1.05 }; r.cur = { ...r.goal }; });

async function gpuUtil() {
  try {
    const { stdout } = await promisify(execFile)('ioreg', ['-r', '-d', '1', '-c', 'IOAccelerator']);
    const m = stdout.match(/"Device Utilization %"=(\d+)/);
    return m ? Number(m[1]) : NaN;
  } catch { return NaN; }
}

async function measure(label) {
  const util = [];
  let sampling = true;
  const sampler = (async () => { while (sampling) { util.push(await gpuUtil()); await new Promise((r) => setTimeout(r, 250)); } })();
  await page.evaluate(() => { const P = window.__perf; P.renders = 0; P.gpuNs = 0; P.gpuFrames = 0; P.gaps = []; P.cpu = []; P.on = true; });
  const t0 = Date.now(), task0 = await metric('TaskDuration'), g0 = await gpuProcCpu();
  await page.waitForTimeout(WINDOW);
  sampling = false; await sampler;
  const P = await page.evaluate(() => { const P = window.__perf; P.on = false; const pct = (a, q) => { const s = [...a].sort((x, y) => x - y); return +(s[Math.floor(q * (s.length - 1))] ?? 0).toFixed(1); };
    return { renders: P.renders, gpuNs: P.gpuNs, gpuFrames: P.gpuFrames, ext: !!P.ext, disjoint: P.disjoint, gap: [pct(P.gaps, 0.5), pct(P.gaps, 0.95)], cpu: pct(P.cpu, 0.5) }; });
  const secs = (Date.now() - t0) / 1000, task1 = await metric('TaskDuration'), g1 = await gpuProcCpu();
  const info = await page.evaluate(() => { const R = window.__dbg.renderer; return { ratio: R.getPixelRatio(), px: `${R.domElement.width}x${R.domElement.height}` }; });
  const out = {
    scene: label, 'renders/s': +(P.renders / secs).toFixed(1),
    'gpu ms/s': P.ext ? +(P.gpuNs / 1e6 / secs).toFixed(1) : 'n/a',
    'gpu ms/f': P.ext && P.renders ? +(P.gpuNs / 1e6 / P.renders).toFixed(2) : 'n/a',
    'main ms/s': +((task1 - task0) * 1000 / secs).toFixed(1),
    'gpu-proc ms/s': +((g1 - g0) * 1000 / secs).toFixed(1),
    'gpu util %': +(util.reduce((a, b) => a + b, 0) / util.length).toFixed(0),
    'gap p50/p95': P.gap.join('/'), 'render cpu p50': P.cpu,
    ...info,
  };
  console.log(JSON.stringify(out));
  return out;
}

await view();
await page.waitForTimeout(4000);
if (shotDir) await page.screenshot({ path: `${shotDir}-idle.png` });
await measure('idle');

// Oil and fill three cups, then measure while they cook.
await page.keyboard.press('2');
for (const i of [4, 5, 6]) {
  const p = await page.evaluate((i) => window.__game.holeScreen(i), i);
  await page.mouse.move(p.x, p.y, { steps: 6 });
  await page.mouse.down();
  await page.waitForFunction((i) => window.__game.snapshot().holes[i].fill >= 0.8, i, { timeout: 20000 });
  await page.mouse.up();
}
await page.keyboard.press('Escape');
await page.mouse.move(40, 40);
await page.waitForTimeout(1500);
if (shotDir) await page.screenshot({ path: `${shotDir}-batter.png` });
await measure('batter');
if (errors.length) console.log('CONSOLE:\n' + [...new Set(errors)].join('\n'));
await browser.close();
