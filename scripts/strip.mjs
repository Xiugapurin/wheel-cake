// Strips of consecutive moments of a throw, stepped by hand so that no frame is missed (screenshots
// only; needs ffmpeg). T are seconds before and after the hit; writes shots/strip/KIND-ANIMAL-VIEW-STATE.png.
// Usage: KIND=lobster,taro ANIMAL=penguin VIEW=desk|up|side STATE=waiting|coming|leaving WALKED=90 AT=0,-0.02
//        CAM=az,el,dist CLIP=560,0,560,460 T=0.04,0.16,0.32,0.55 COLS=6 W=330 node scripts/strip.mjs
// AT is where it is aimed, in metres from the face: far enough off it is a miss. BACK=1 puts the cake
// back on the tray instead (T from the moment it is let go of), TOUCH=1 throws it with a finger.
// CHASE=1 makes it the cake that takes the last of their health; BAG=1 has them served first, so that
// they are hit with the bag in their paws (STATE=waiting: while they judge it); BAG=half the same with
// cakes they pay half for, so that there is still something in the purse.
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const OUT = 'shots/strip/';
mkdirSync(OUT, { recursive: true });
const errors = [];
async function open(kind = 'desk') {
  const url = process.env.URL ?? 'http://127.0.0.1:5183/?shot=1';
  const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const V = { desk: [1440, 900], up: [390, 844], side: [844, 390] }[kind], phone = kind !== 'desk';
  const c = await b.newContext(phone ? { viewport: { width: V[0], height: V[1] }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: V[0], height: V[1] } });
  const p = await c.newPage();
  p.on('console', (m) => { if (m.type() === 'error') { errors.push(m.text()); console.log('ERR', m.text().slice(0, 600)); } });
  p.on('pageerror', (e) => { errors.push(e.message); console.log('PAGEERR', e.message, e.stack?.slice(0, 500)); });
  await p.goto(url);
  if (phone) { const s = p.getByRole('button', { name: '開始' }); await s.waitFor({ timeout: 60000 }); await s.tap(); }
  await p.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
  await p.waitForTimeout(1200);
  const G = (f, a) => p.evaluate(f, a);
  // Steps the game by hand: the page's own loop is frozen, each step is drawn on demand.
  const freeze = () => G(() => {
    const d = window.__dbg, g = window.__game;
    const u = g.update.bind(g), tw = g.tweens.update.bind(g.tweens), ru = d.rig.update.bind(d.rig);
    let on = false; g.update = (dt) => { if (on) u(on); }; g.tweens.update = (dt) => { if (on) tw(on); }; d.rig.update = (dt) => { if (on) ru(on); };
    window.__step = (dt) => { on = dt; d.rig.update(dt); g.tweens.update(dt); g.update(dt); g.steam.update(dt, d.renderer); on = false; };
    const su = g.steam.update.bind(g.steam); g.steam.update = (dt, r) => { if (on) su(on, r); };
  });
  const step = async (n, dt = 1 / 60) => { await G(([n, dt]) => { for (let i = 0; i < n; i++) window.__step(dt); }, [n, dt]); await G(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); };
  return { b, p, G, step, freeze };
}
function tile(files, out, cols, crop = null, width = 480) {
  const args = ['-v', 'error', '-y']; for (const f of files) args.push('-i', f);
  const n = files.length, rows = Math.ceil(n / cols);
  const pre = files.map((_, i) => `[${i}:v]${crop ? `crop=${crop.join(':')},` : ''}scale=${width}:-1[a${i}]`).join(';');
  let w = width, layout = files.map((_, i) => `${i % cols ? Array(i % cols).fill('w0').join('+') : '0'}_${Math.floor(i / cols) ? Array(Math.floor(i / cols)).fill('h0').join('+') : '0'}`).join('|');
  args.push('-filter_complex', n > 1 ? `${pre};${files.map((_, i) => `[a${i}]`).join('')}xstack=inputs=${n}:layout=${layout}:fill=black[o]` : `${pre};[a0]null[o]`, '-map', '[o]', '-frames:v', '1', out);
  execFileSync('ffmpeg', args);
}
const kinds = (process.env.KIND ?? 'redbean').split(','), animal = process.env.ANIMAL ?? 'cat', view = process.env.VIEW ?? 'desk', state = process.env.STATE ?? 'waiting';
const T = (process.env.T ?? '-0.55,-0.4,-0.25,-0.1,0.03,0.1,0.2,0.35,0.5,0.7,0.9,1.15,1.4,1.7,2.1,2.6').split(',').map(Number), cols = +(process.env.COLS ?? 4), tag = process.env.TAG ?? '';
const SPEC = { mixed: { fill: { redbean: 25, custard: 25, taro: 25 } }, empty: { fillingMl: 0 }, burnt: { done: 1.9, fillingMl: 40 }, raw: { done: 0.25, fillingMl: 40, flavor: 'custard' } };
const { b, p, G, step, freeze } = await open(view), cdp = await p.context().newCDPSession(p);
// A throw past somebody leaves the hand only once that has got there.
const away = () => G(() => { const { air } = window.__game.service.throws; for (let i = 0; i < 120 && !air.length; i++) window.__step(1 / 60); const f = air[0]; return [f.last + 0.11 - f.t, !!f.aim.guest]; });
const lift = async () => { await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); return away(); };
if (process.env.CAM) await G((c) => { const [az, el, dist] = c.split(',').map(Number), r = window.__dbg.rig; r.goal = { az: az * Math.PI / 180, el: el * Math.PI / 180, dist }; r.cur = { ...r.goal }; }, process.env.CAM);
await G((a) => { window.__dbg.service.pace = 4; window.__dbg.setOrder({ lines: [{ flavor: 'redbean', n: 2 }], band: 'golden', kind: a }); }, animal);
await p.waitForFunction((a) => window.__game.service.kind === a && window.__game.service.state === 'waiting', animal, { timeout: 90000 });
await G(() => { window.__dbg.service.pace = 1; window.__game.service.pop.close(); });
await freeze();
const reach = async (f, a) => { for (let i = 0; i < 400 && !(await G(f, a)); i++) await G(() => { for (let k = 0; k < 6; k++) window.__step(1 / 60); }); };
if (process.env.BAG) {
  await G((o) => { for (let k = 0; k < 2; k++) window.__dbg.spawnCake({ flavor: 'redbean', fillingMl: 60, ...o }); }, process.env.BAG === 'half' ? { done: 1.8 } : {}); await step(60);
  await G(() => { const g = window.__game; for (const c of [...g.tray]) g.service.put(c); }); await step(120);
  await G(() => window.__game.service.handOver()); await reach((s) => window.__game.service.state === s, state === 'leaving' ? 'leaving' : 'judging');
}
if (state === 'coming') {
  await G((a) => { const s = window.__game.service; s._to('leaving'); s.guest.leave(); s.ticket.hide(); window.__dbg.setOrder({ lines: [{ flavor: 'redbean', n: 2 }], band: 'golden', kind: a }); }, animal);
  await reach(() => window.__game.service.state === 'coming'); await reach((x) => window.__game.service.guest.group.position.x > x, +(process.env.FROM ?? -1.1));
}
for (const kind of kinds) {
  await G(([kind, o]) => { window.__game.clearTray(); window.__dbg.spawnCake(o ?? { flavor: kind, fillingMl: 60 }); }, [kind, SPEC[kind]]);
  await step(60);
  if (state === 'leaving' && !process.env.BAG) await G(() => { const s = window.__dbg.service; s._to('leaving'); s.guest.leave(); s.ticket.hide(); });
  if (state === 'leaving') await step(+(process.env.WALKED ?? 90));
  if (process.env.CHASE) await G(() => { const s = window.__game.service; s.health = Math.min(s.health, 10); });
  await G(() => window.__game.service.throws.take(window.__game.tray[window.__game.tray.length - 1]));
  await step(40);
  const at = await G(([dx, dy]) => { const g = window.__game, h = g.service.guest.headPoint(new window.__dbg.THREE.Vector3()); return g.worldScreen(h.x + dx, h.y + dy, h.z); }, (process.env.AT ?? '0,-0.02').split(',').map(Number));
  await G((at) => { const g = window.__game; g.pointerSeen = true; g._setNdc({ clientX: at.x, clientY: at.y }); }, at);
  await step(8);
  if (process.env.TOUCH) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y }] }); await step(3); }
  const fly = process.env.BACK ? await G(() => { window.__game.selectTool(null); return [0, false]; }) : process.env.TOUCH ? await lift() : await G(() => { const g = window.__game; g.ray.setFromCamera(g.ndc, g.camera); g.service.throws.fire(g.ray); }).then(away);
  let now = -fly[0]; const files = []; let k = 0;
  for (const t of T) { const n = Math.max(0, Math.round((t - now) * 60)); await step(n); now += n / 60; const f = `${OUT}f-${tag}${kind}-${view}-${state}-${k++}.png`; await p.screenshot({ path: f, ...(process.env.CLIP ? { clip: Object.fromEntries(process.env.CLIP.split(',').map((v, i) => [['x', 'y', 'width', 'height'][i], +v])) } : {}) }); files.push(f); }
  tile(files, `${OUT}${tag}${kind}-${animal}-${view}-${state}${process.env.BACK ? '-back' : process.env.TOUCH ? '-touch' : ''}${process.env.BAG ? `-bag${process.env.BAG}` : ''}${process.env.CHASE ? '-chase' : ''}.png`, cols, null, +(process.env.W ?? 480));
  console.log(kind, fly, JSON.stringify(await G(() => window.__game.service.throws.landed.at(-1))));
  if (state === 'waiting' && !process.env.CHASE && !process.env.BAG) await step(420, 1 / 30); else break;
}
await b.close();
