// Records a ~85 s gameplay video through real mouse/keyboard input: orbit, oil, pour, scoop and
// fill, close the cakes and plate them with the skewer, cut one open on the board and eat it, then
// bag the other two and hand them to the customer.
// Usage: node scripts/record.mjs [out.mp4]      (URL=... to point at another build)
// Needs a real display: frames come from a headed Chrome window, because headless Chrome
// paces rAF irregularly and the video stutters.
import { chromium } from 'playwright';
import { choose } from './measure.mjs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';

const out = process.argv[2] ?? 'shots/video/gameplay.mp4';
const url = process.env.URL ?? 'http://127.0.0.1:5183/?ratio=1';
const W = 1920, H = 1080, FPS = Number(process.env.FPS ?? 60);
const frameDir = join(process.env.FRAMES ?? tmpdir(), 'wheel-cake-frames');
await rm(frameDir, { recursive: true, force: true });
await mkdir(frameDir, { recursive: true });
await mkdir(dirname(out), { recursive: true });

const browser = await chromium.launch({
  channel: 'chrome', headless: false,
  // A window partly off screen or behind another counts as occluded and gets throttled.
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', `--window-size=${W},${H + 90}`, '--window-position=0,0'],
});
const context = await browser.newContext({ viewport: { width: W, height: H } });
const page = await context.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
await page.goto(url);
await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
await page.waitForTimeout(2000);

// Playwright's own recordVideo is fixed at 25 fps and low bitrate; the raw CDP screencast
// delivers every composited frame with its timestamp.
const cdp = await context.newCDPSession(page);
const frames = [];
const writes = [];
cdp.on('Page.screencastFrame', (f) => {
  cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  const file = join(frameDir, `${String(frames.length).padStart(6, '0')}.jpg`);
  frames.push({ file, t: f.metadata.timestamp });
  writes.push(writeFile(file, Buffer.from(f.data, 'base64')));
});
await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: W, maxHeight: H, everyNthFrame: 1 });
const t0 = Date.now();
const marks = [];
const mark = (label) => { const s = ((Date.now() - t0) / 1000).toFixed(1); marks.push(`${s}s ${label}`); console.log(`${s}s ${label}`); };

const G = (fn, arg) => page.evaluate(fn, arg);
const pause = (ms) => page.waitForTimeout(ms);
const hole = (i) => G((i) => window.__game.holeScreen(i), i);
const stat = (i) => G((i) => { const s = window.__game.batter.stats[i]; return { fill: s.fill, done: s.done }; }, i);
const holeState = (i) => G((i) => { const g = window.__game, h = g.holes[i]; return { busy: !!h.busy, shell: !!h.shell, lid: !!h.shell?.lid, held: !!g.held, tray: g.tray.length }; }, i);
const waitFor = async (fn, label, max = 120000) => {
  const start = Date.now();
  for (;;) { if (await fn()) return; if (Date.now() - start > max) throw new Error('timeout waiting for ' + label); await pause(50); }
};
const move = async (p, steps = 24) => page.mouse.move(p.x, p.y, { steps });
const click = async (p, steps = 24) => { await move(p, steps); await pause(220); await page.mouse.down(); await pause(70); await page.mouse.up(); await pause(450); };
// Turns the view by dragging with the right button, evenly over `ms`.
const orbit = async (az, el, ms) => {
  const n = Math.round(ms / 16), x = W * 0.55, y = H * 0.45;
  await page.mouse.move(x, y); await page.mouse.down({ button: 'right' });
  for (let k = 1; k <= n; k++) { await page.mouse.move(x - az / 0.0055 * k / n, y + el / 0.0055 * k / n); await pause(16); }
  await page.mouse.up({ button: 'right' });
};
const panScreen = (i) => G((i) => { const v = new window.__dbg.THREE.Vector3(); window.__game.pans[i].getWorldPosition(v); return window.__game.worldScreen(v.x, v.y - 0.02, v.z); }, i);
const wheel = async (dy, n) => { for (let k = 0; k < n; k++) { await page.mouse.wheel(0, dy); await pause(60); } };

await page.mouse.move(W * 0.55, H * 0.45);
await G(() => window.__dbg.setOrder({ kind: 'shiba', lines: [{ flavor: 'redbean', n: 1 }, { flavor: 'taro', n: 1 }], band: 'light' }));
mark('orbit');
await orbit(-1.6, 0, 1000);
await orbit(0, -0.75, 600);
await orbit(3.25, 0, 2000);
await orbit(0, 0.5, 400);
await page.keyboard.press('r');
await pause(1400);

const LIDS = [8, 9, 10], BASES = [4, 5, 6];
mark('oil');
await page.keyboard.press('1');
await pause(400);
let p = await hole(8);
await move(p, 30); await pause(200); await page.mouse.down();
for (const i of [9, 10, 6, 5, 4]) { p = await hole(i); await move(p, 28); await pause(180); }
await page.mouse.up();
await pause(400);

mark('pour');
await wheel(-100, 5);
await pause(300);
await page.keyboard.press('2');
await pause(300);
const pourTo = async (i, level) => {
  const q = await hole(i);
  await move(q, 18); await pause(80); await page.mouse.down();
  await waitFor(async () => (await stat(i)).fill >= level, `fill ${i}`, 20000);
  await page.mouse.up(); await pause(100);
};
for (const i of [...LIDS, ...BASES]) await pourTo(i, 0.78);
await page.mouse.move(W * 0.62, H * 0.35, { steps: 30 });
await page.keyboard.press('Escape');
await pause(1000);
await page.keyboard.press('r');
await pause(900);

mark('scoop');
const scoop = async (pan, strokes, dest) => {
  await click(await panScreen(pan), 26);
  await pause(1100);
  const q = await panScreen(pan);
  await move({ x: q.x - 120, y: q.y - 40 }, 14); await page.mouse.down();
  for (let k = 0; k < strokes; k++) await page.mouse.move(q.x + (k % 2 ? -120 : 120), q.y - 40 + k * 22, { steps: 22 });
  await page.mouse.up();
  await page.waitForFunction(() => { const g = window.__game, r = window.__dbg.rig; return g.mode === 'grill' && r.focusK < 0.002 && Math.abs(r.cur.dist - r.goal.dist) < 0.002; }, null, { timeout: 15000 });
  await click(await hole(dest), 26);
  await pause(250);
};
await scoop(0, 3, 4);   // red bean
await scoop(1, 4, 5);   // custard
await scoop(2, 3, 6);   // taro

mark('wait for the lids to colour');
await wheel(-100, 4);
await page.mouse.move(W * 0.5, H * 0.3, { steps: 40 });
await waitFor(async () => (await stat(10)).done >= 0.45, 'lids colour');
mark('close');
await page.keyboard.press('3');
await pause(400);
// Each click is retried until the game shows it took, so a click that lands mid-tween is not lost.
const act = async (i, ok, label) => {
  for (let k = 0; k < 4; k++) {
    await waitFor(async () => !(await holeState(i)).busy, `${label} idle`, 5000);
    await click(await hole(i));
    try { await waitFor(async () => ok(await holeState(i)), label, 1500); return; } catch {}
  }
  throw new Error('click did not take: ' + label);
};
for (let k = 0; k < 3; k++) {
  await act(LIDS[k], (s) => s.held, `lift ${LIDS[k]}`);
  await pause(150);
  await act(BASES[k], (s) => !s.held && s.lid, `close ${BASES[k]}`);
  await pause(200);
}
await page.mouse.move(W * 0.5, H * 0.3, { steps: 40 });
await orbit(-0.97, 0, 600);
await pause(400);
await orbit(0.97, 0, 600);
await waitFor(async () => (await stat(4)).done >= 0.6 || (await G(() => window.__game.holes[4].shell?.done ?? 0)) >= 0.6, 'bases colour', 30000).catch(() => {});
mark('to the tray');
for (const i of BASES) { const n = (await holeState(i)).tray; await act(i, (s) => s.tray > n, `tray ${i}`); await pause(200); }
await page.keyboard.press('Escape');
await page.keyboard.press('r');
await page.mouse.move(W * 0.6, H * 0.5, { steps: 30 });
await page.waitForFunction(() => window.__game.tray.length >= 3 && window.__game.tray.every((c) => !c.moving), null, { timeout: 20000 });
await pause(700);

mark('cut');
// The custard cake was the second one plated.
const custard = await G(() => { const c = window.__game.tray[window.__game.tray.length - 2], q = c.group.position; return window.__game.worldScreen(q.x, q.y + c.h * 0.5, q.z); });
await click(custard, 30); await pause(500); await choose(page, '放到砧板');
await page.waitForFunction(() => window.__game.snapshot().cutting.stage === 'whole', null, { timeout: 20000 });
await pause(1400);
await click(await G(() => window.__game.cutting.knifeScreen()), 30);
await page.waitForFunction(() => window.__game.snapshot().cutting.knife === 'held', null, { timeout: 10000 });
const board = await G(() => window.__game.cutting.cakeScreen());
await move(board, 30); await pause(600);
await page.mouse.down(); await pause(70); await page.mouse.up();
await page.waitForFunction(() => (window.__game.snapshot().cutting.flow?.sinceOpen ?? 0) >= 2.5, null, { timeout: 20000 });
await page.mouse.move(board.x + 360, board.y + 160, { steps: 30 });
await wheel(-100, 3);
await orbit(-0.5, 0, 300);
await pause(2200);

mark('eat');
await page.keyboard.press('z');
await page.waitForFunction(() => window.__game.snapshot().cutting.stage === 'empty', null, { timeout: 20000 });
await pause(1200);
await page.keyboard.press('Escape');
await pause(1200);

mark('serve');
for (let k = 0; k < 2; k++) {
  await click(await G(() => { const c = window.__game.tray[0]; return window.__game.worldScreen(c.x, c.y + c.h * 0.5, c.z); }), 30);
  await pause(300); await choose(page, '裝袋'); await pause(1300);
}
await page.mouse.move(W * 0.5, H * 0.8, { steps: 30 });
await page.keyboard.press('Enter');
await page.waitForFunction(() => window.__game.service.state === 'away', null, { timeout: 30000 });
await pause(600);
mark('end');

await cdp.send('Page.stopScreencast');
await Promise.all(writes);
await context.close();
await browser.close();

// Screencast frames arrive only when something is drawn, so each one is held until the next.
const list = [];
for (let i = 0; i < frames.length; i++) {
  const d = i + 1 < frames.length ? frames[i + 1].t - frames[i].t : 1 / FPS;
  list.push(`file '${frames[i].file}'`, `duration ${d.toFixed(6)}`);
}
list.push(`file '${frames.at(-1).file}'`);
const listFile = join(frameDir, 'list.txt');
await writeFile(listFile, list.join('\n'));
execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', listFile,
  '-vf', `fps=${FPS},scale=${W}:${H}:in_range=pc:out_range=tv,format=yuv420p`, '-c:v', 'libx264', '-preset', 'slow', '-crf', process.env.CRF ?? '22',
  '-movflags', '+faststart', out], { stdio: 'inherit' });
console.log(`frames captured: ${frames.length} over ${(frames.at(-1).t - frames[0].t).toFixed(1)} s`);
console.log(marks.join('\n'));
console.log(errors.length ? 'ERRORS:\n' + [...new Set(errors)].join('\n') : 'console errors: 0');
await rm(frameDir, { recursive: true, force: true });
