// The settings: the password that carries the player's progress to another browser, and the volumes,
// with real mouse, keyboard and touch input. Parts, which can run side by side:
//   codec     passwords by themselves, without a browser: known ones, round trips, slips of the pen
//   save      a password made in one browser typed into another, everything that is refused, cancelling, old saves
//   sound     what each slider does to what is heard, with mouse and keyboard, and after a reload
//   phone     button, window, password, sliders and mute by finger, on seven screens
// Usage: URL=http://127.0.0.1:5183/?shot=1 node scripts/settings.mjs [outPrefix]   (ONLY=codec,save)
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { FLAVORS_FOR_SALE, SPICES, PAINT_PARTS, ORIGINAL } from '../src/shop/catalog.js';
import { toPassword, fromPassword, GOODS, V1, MOST, LENGTH } from '../src/settings/password.js';

const url = process.env.URL ?? 'http://127.0.0.1:5183/?shot=1';
const prefix = process.argv[2] ?? 'shots/settings';
const parts = (process.env.ONLY ?? 'codec,save,sound,phone').split(',');
const errors = [];
let checks = 0;
const ok = (cond, label) => { checks++; assert.ok(cond, label); };
const same = (a, b, label) => { checks++; assert.deepEqual(a, b, label); };
const LETTERS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
// Passwords players may have written down. A change here means theirs no longer work.
const KNOWN = [
  ['8Y5T-F289-3X2T-RK53-ELY3-JHPS', { coins: 0, served: 0, owned: [], paint: {} }],
  ['KNUV-L3NX-D4L8-A33F-S46R-PM9H', { coins: 1234, served: 5, owned: ['flavor:oreo', 'spice:chili', 'paint:grill:copper', 'paint:lamp:pink'], paint: { grill: 'copper', lamp: 'pink' } }],
  ['26JJ-ZX35-AQDD-4PEK-RFAT-ZJML', { coins: 60, served: 1, owned: ['flavor:lobster', 'spice:cilantro', 'paint:awning:tartan'], paint: { awning: 'tartan' } }],
  ['9QYK-629R-HHTF-C5T3-DNQ4-CNK5', { coins: 1048575, served: 15, owned: GOODS, paint: { grill: 'mustard', pot: 'mint', rack: 'ivory', lamp: 'pink', awning: 'purple' } }],
];
const RICH = KNOWN[1], OTHER = KNOWN[2];
// One password for each reason to refuse it whose checksum is right all the same.
const FORGED = { version: 'TQXA-HMS3-5PZM-JFWP-HZZH-TGNE', look: 'XBJ6-UF7E-C6MR-YCXM-DFL8-B6DK', range: 'W3S3-M5VC-M2MP-B8FZ-XG4B-Z2ZN' };

// ---- passwords by themselves ----
if (parts.includes('codec')) {
  const catalog = [...FLAVORS_FOR_SALE, ...SPICES, ...PAINT_PARTS.flatMap((p) => p.colors)].map((g) => g.id);
  same([...GOODS].sort(), [...catalog].sort(), 'every one of the goods has its place in a password; new ones need a new version');
  for (const p of PAINT_PARTS) same([...V1.looks[p.part]].sort(), [ORIGINAL, ...p.colors.map((c) => c.color)].sort(), `${p.name}: so has every look`);
  for (const [text, progress] of KNOWN) { ok(toPassword(progress) === text, `the password for ${progress.coins} coins is still ${text} (${toPassword(progress)})`); same(fromPassword(text), progress, `${text} still means the same`); }
  const pick = (n) => Math.floor(Math.random() * n), any = () => {
    const owned = GOODS.filter(() => pick(2)), paint = {};
    for (const [part, colors] of Object.entries(V1.looks)) { const own = colors.slice(1).filter((c) => owned.includes(`paint:${part}:${c}`)); if (own.length && pick(4)) paint[part] = own[pick(own.length)]; }
    return { coins: pick(MOST.coins + 1), served: pick(MOST.served + 1), owned, paint };
  };
  for (let i = 0; i < 3000; i++) { const p = any(), text = toPassword(p); if (i < 50) ok(/^([2-9A-HJ-NP-Z]{4}-){5}[2-9A-HJ-NP-Z]{4}$/.test(text), `${text} is six groups of four`); same(fromPassword(text), p, `${text} brings back what went in`); }
  same(fromPassword(toPassword({ coins: 5e6, served: 200, owned: ['no such thing'], paint: { pot: 'no such colour' } })), { coins: MOST.coins, served: MOST.served, owned: [], paint: {} }, 'more than fits is written as the most that does');
  const [text, progress] = RICH, bare = text.replaceAll('-', '');
  for (const typed of [text.toLowerCase(), bare, ` ${bare.match(/.{3}/g).join(' ')}\n`, text.replaceAll('-', '–'), text.replaceAll('-', '--'), [...bare].map((c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0)).join('')]) same(fromPassword(typed), progress, `"${typed}" is read as well`);
  same(fromPassword(''), { wrong: 'length', length: 0 }, 'nothing at all'); same(fromPassword(bare.slice(1)), { wrong: 'length', length: LENGTH - 1 }, 'a letter short'); same(fromPassword(`${bare}2`), { wrong: 'length', length: LENGTH + 1 }, 'a letter too many');
  for (const c of ['0', 'O', '1', 'I', '餅', '!']) same(fromPassword(c + bare.slice(1)), { wrong: 'letter' }, `${c} is in no password`);
  for (let i = 0; i < LENGTH; i++) for (const c of LETTERS) if (c !== bare[i]) same(fromPassword(bare.slice(0, i) + c + bare.slice(i + 1)), { wrong: 'sum' }, `letter ${i + 1} wrong is noticed`);
  for (let i = 0; i < LENGTH - 1; i++) if (bare[i] !== bare[i + 1]) same(fromPassword(bare.slice(0, i) + bare[i + 1] + bare[i] + bare.slice(i + 2)), { wrong: 'sum' }, `letters ${i + 1} and ${i + 2} swapped are noticed`);
  same(fromPassword(FORGED.version), { wrong: 'version' }, 'a version from the future'); same(fromPassword(FORGED.look), { wrong: 'value' }, 'wearing a look that is not owned'); same(fromPassword(FORGED.range), { wrong: 'value' }, 'a look there is none of');
  console.log(`codec: ${GOODS.length} goods, ${checks} checks`);
}

const needsBrowser = parts.some((p) => p !== 'codec');
const browser = needsBrowser && await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });

async function open({ save, touch = false, width = 1440, height = 900 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, permissions: ['clipboard-read', 'clipboard-write'], ...(touch ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) }), page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 500)); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  // Only before the first load: a reload has to find what the game itself has saved.
  if (save) await page.addInitScript((save) => { if (!sessionStorage.seeded) { sessionStorage.seeded = 1; localStorage.setItem('wheel-cake', JSON.stringify(save)); } }, save);
  const G = (fn, arg) => page.evaluate(fn, arg), until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 120000 });
  const rest = async (s) => { await until(() => window.__game?.time > 0); const t = await G(() => window.__game.time); await until(([t, s]) => window.__game.time - t >= s, [t, s]); };
  const ready = async () => {
    if (touch) { const b = page.getByRole('button', { name: '開始' }); await b.waitFor({ timeout: 120000 }); await b.tap(); }
    await until(() => window.__ready === true);
    await G(() => { window.__dbg.service.pause = 1e9; });
    await rest(0.5);
  };
  await page.goto(url); await ready();
  const box = page.locator('#settings'), field = box.getByPlaceholder('輸入密碼'), press = (name) => { const b = box.getByRole('button', { name, exact: true }); return touch ? b.tap() : b.click(); };
  const isOpen = () => G(() => window.__game.settings.open && getComputedStyle(document.getElementById('settings')).visibility === 'visible' && window.__game.away);
  const show = async () => { const b = page.getByRole('button', { name: '設定' }); await (touch ? b.tap() : b.click()); await until(() => getComputedStyle(document.getElementById('settings')).opacity === '1'); };
  const code = () => box.locator('.code').innerText().then((t) => t.replace(/\s/g, ''));
  const said = () => G(() => { const e = document.querySelector('#settings .said'), a = document.querySelector('#settings .ask'); return { said: e.offsetParent ? e.textContent : null, asks: a.offsetParent ? document.querySelector('#settings .holds').textContent : null }; });
  // Presses the button and waits for it to say how that went.
  const copies = async () => { await press('複製'); return until(() => { const t = document.querySelector('#settings .mine button').textContent; return t !== '複製' && t; }).then((h) => h.jsonValue()); };
  const saved = () => G(() => localStorage.getItem('wheel-cake'));
  // What the player has, and what of it can be seen on the stall.
  const has = () => G(() => {
    const g = window.__game, s = g.store, worn = {};
    window.__dbg.scene.traverse((o) => { const part = o.material?.userData?.paint; if (!part || worn[part] !== undefined || part === 'awning') return; const u = {}; o.material.onBeforeCompile({ uniforms: u, vertexShader: '', fragmentShader: '' }); worn[part] = u.uCoatOn ? !!u.uCoatOn.value : null; });
    return { coins: s.coins, served: g.service.served, owned: [...s.owned].sort(), paint: { ...s.paint }, purse: document.querySelector('#purse b').textContent, tubs: g.pans.filter((p) => p.visible).length, jars: Object.values(g.spices.jars).filter((j) => j.holder.visible).map((j) => j.id), worn };
  });
  // Waits for the page to start over.
  const reloads = async (fn) => { await G(() => { window.__old = true; }); await Promise.all([page.waitForEvent('load', { timeout: 120000 }), fn()]); await until(() => !window.__old); await ready(); };
  return { ctx, page, G, until, rest, ready, box, field, press, isOpen, show, code, copies, said, saved, has, reloads, shot: (n) => page.screenshot({ path: `${prefix}-${n}.png` }) };
}
const looksLike = (h, p, label) => {
  same([h.coins, h.served, h.owned, h.paint], [p.coins, p.served, [...p.owned].sort(), p.paint], `${label}: coins, customers served, goods and looks`);
  ok(h.purse === String(p.coins), `${label}: the purse says so (${h.purse})`);
  ok(h.tubs === 6 + p.owned.filter((id) => id.startsWith('flavor:')).length, `${label}: the tubs on the stall (${h.tubs})`);
  same(h.jars, p.owned.filter((id) => id.startsWith('spice:')), `${label}: the jars on the counter`);
  for (const part of ['grill', 'pot', 'rack', 'lamp']) ok(h.worn[part] === !!p.paint[part], `${label}: the ${part} looks it (${JSON.stringify(h.worn)})`);
};
const seed = ([, p]) => ({ v: 1, coins: p.coins, served: p.served, owned: p.owned, paint: p.paint });

// ---- progress ----
if (parts.includes('save')) {
  // Somebody plays, sells once, and takes the password along.
  const A = await open({ save: { ...seed(RICH), coins: RICH[1].coins - 39, served: RICH[1].served - 1 } });
  await A.G(() => { const s = window.__dbg.service; s.pace = 4; window.__dbg.setOrder({ lines: [{ flavor: 'redbean', n: 2 }], band: 'golden', kind: 'cat' }); for (let i = 0; i < 2; i++) window.__dbg.spawnCake({ flavor: 'redbean', fillingMl: 60 }); });
  await A.until(() => window.__game.service.state === 'waiting' && window.__game.tray.every((c) => !c.moving));
  await A.G(() => { const s = window.__game.service; for (const c of [...window.__game.tray]) s.put(c); });
  await A.until(() => window.__game.service.canHand); await A.page.keyboard.press('Enter'); await A.until(() => window.__game.service.state === 'judging');
  await A.shot('button'); await A.show(); ok(await A.isOpen(), 'the gear opens the settings');
  ok(await A.code() === RICH[0], `the password shows what there is now, the sale included (${await A.code()})`);
  ok(await A.copies() === '已複製', 'copying says that it worked');
  const copied = await A.G(() => navigator.clipboard.readText()); ok(copied === RICH[0], `and the password is on the clipboard (${copied})`);
  await A.shot('open');
  await A.G(() => window.__game.store.earn(1)); ok(await A.code() !== RICH[0] && await A.box.getByRole('button', { name: '複製' }).isVisible(), 'coins earned meanwhile change it at once'); await A.G(() => window.__game.store.earn(-1));
  // The keyboard and the pointer are the window's.
  await A.page.locator('#settings h2').click();
  const before = await A.G(() => { const r = window.__dbg.rig; return JSON.stringify([r.goal, r.panGoal]); });
  for (const k of ['1', 'b', 'd', 'r', 'x', 'm', '5']) await A.page.keyboard.press(k);
  await A.page.mouse.move(720, 450); await A.page.mouse.wheel(0, 200); await A.rest(0.2);
  ok(await A.G(() => { const r = window.__dbg.rig, g = window.__game; return JSON.stringify([r.goal, r.panGoal]) + g.tool + g.shop.open + g.sound.enabled; }) === `${before}nullfalsetrue`, 'keys and wheel do not reach the game');
  const t0 = await A.G(() => window.__game.time); await A.rest(0.2); ok(await A.G(() => window.__game.time) > t0, 'which goes on behind it');
  // Three ways out.
  await A.page.keyboard.press('Escape'); ok(!await A.isOpen() && !await A.G(() => window.__game.away), 'Esc closes it');
  await A.page.keyboard.press('1'); ok(await A.G(() => window.__game.tool) === 'oil', 'and the keys are the game\'s again');
  await A.show(); await A.press('關閉'); ok(!await A.isOpen(), 'so does the cross'); await A.show(); await A.page.mouse.click(40, 450); ok(!await A.isOpen(), 'and a click beside it');
  ok(await A.G(() => window.__game.tool) === 'oil', 'what was in hand still is'); await A.page.keyboard.press('Escape');
  await A.page.keyboard.press('b'); ok(await A.G(() => window.__game.shop.open), 'the shop opens as ever'); ok(!await A.page.locator('#gear').isVisible(), 'without a gear on top of it'); await A.page.keyboard.press('Escape');
  await A.ctx.close();

  // Somebody else, who has other things, types it in.
  const B = await open({ save: seed(OTHER) }); looksLike(await B.has(), OTHER[1], 'at first');
  await B.show(); ok(await B.code() === OTHER[0], `their own password (${await B.code()})`);
  const was = await B.saved(), wrong = async (typed, says) => { await B.field.fill(''); await B.field.click(); await B.page.keyboard.type(typed); await B.page.keyboard.press('Enter'); const s = await B.said(); ok(s.said?.includes(says) && !s.asks, `"${typed}" is refused: ${says} (${JSON.stringify(s)})`); ok(await B.saved() === was && await B.isOpen(), `"${typed}" changes nothing`); };
  const bare = RICH[0].replaceAll('-', '');
  await wrong('', '現在是 0 個'); await wrong(bare.slice(0, 20), '現在是 20 個'); await wrong(`${bare}22`, '現在是 26 個'); await wrong(`0${bare.slice(1)}`, '沒有 0、O、1、I');
  await wrong(`${bare[0] === '2' ? '3' : '2'}${bare.slice(1)}`, '打錯'); await B.shot('wrong'); await wrong(bare[1] + bare[0] + bare.slice(2), '打錯');
  await wrong(FORGED.version, '較新的遊戲'); await wrong(FORGED.look, '不成立'); await wrong(FORGED.range, '不成立');
  await B.page.keyboard.type('2'); ok(!(await B.said()).said, 'typing on takes the complaint away');
  // The right one asks first; no leaves everything alone.
  await B.field.fill(''); await B.page.evaluate((t) => navigator.clipboard.writeText(t), `  ${RICH[0].toLowerCase()} \n`); await B.field.click(); await B.page.keyboard.press('ControlOrMeta+v'); await B.press('讀取');
  let s = await B.said(); ok(s.asks === '這組密碼有 1,234 金幣、4 件商品。' && !s.said, `a pasted one says what it holds (${JSON.stringify(s)})`); await B.shot('asks');
  ok(await B.saved() === was, 'and nothing has happened yet'); await B.press('取消'); s = await B.said(); ok(!s.asks && await B.saved() === was && await B.field.inputValue() === '', 'no means no');
  await B.field.click(); await B.page.keyboard.type(bare); await B.page.keyboard.press('Enter'); await B.page.keyboard.type('2'); ok((await B.said()).asks, 'the field is left once it has been read');
  await B.page.keyboard.press('Escape'); await B.show(); ok(!(await B.said()).asks && await B.saved() === was, 'closing is a no as well'); looksLike(await B.has(), OTHER[1], 'after all that');
  // Yes.
  await B.G(() => { for (let i = 0; i < 3; i++) window.__dbg.spawnCake({ flavor: 'lobster', fillingMl: 60 }); });
  await B.field.click(); await B.page.keyboard.type(bare.toLowerCase()); await B.page.keyboard.press('Enter');
  await B.reloads(() => B.press('套用')); looksLike(await B.has(), RICH[1], 'after yes'); await B.shot('applied');
  ok(await B.G(() => { const f = new Set(Array.from({ length: 200 }, () => window.__game.service.drawOrder()).flatMap((o) => o.lines.map((l) => l.flavor))), n = Math.max(...Array.from({ length: 200 }, () => window.__game.service.drawOrder().lines.length)); return f.has('oreo') && !f.has('lobster') && n === 3; }), 'customers ask for what there is now, and as much as at that point');
  await B.show(); ok(await B.code() === RICH[0], 'the password is the one that was typed'); await B.page.keyboard.press('Escape');
  await B.reloads(() => B.page.reload()); looksLike(await B.has(), RICH[1], 'after one more reload'); await B.ctx.close();

  // Saves from before the count was kept, and none at all.
  const C = await open({ save: { v: 1, coins: 77, owned: ['spice:pepper', 'paint:pot:navy'], paint: { pot: 'navy' } } });
  looksLike(await C.has(), { coins: 77, served: 0, owned: ['spice:pepper', 'paint:pot:navy'], paint: { pot: 'navy' } }, 'an old save'); await C.ctx.close();
}

// ---- volumes ----
if (parts.includes('sound')) {
  const P = await open(), { page, G, until } = P;
  await page.mouse.click(720, 60); await until(() => window.__game.sound.loops.market && window.__game.sound.shots.eat);
  // At the gain nodes, once they have come to rest.
  const gains = async (out, back, effects, label) => {
    await until(([o, b, e]) => { const s = window.__game.sound, near = (n, v) => Math.abs(n.gain.value - v) < 0.002; return near(s.out, o) && near(s.background, b) && near(s.master, e); }, [out, back, effects]).catch(() => {});
    const g = await G(() => { const s = window.__game.sound; return [s.out, s.background, s.master].map((n) => +n.gain.value.toFixed(3)); });
    ok([out, back, effects].every((v, i) => Math.abs(g[i] - v) < 0.004), `${label}: ${[out, back, effects]} at the nodes (${g})`);
  };
  await gains(1, 1, 1, 'as loud as ever to begin with');
  // How loud each lot really is, tapped behind its slider.
  await G(() => { const s = window.__game.sound; window.__tap = Object.fromEntries(['background', 'master', 'out'].map((n) => { const a = s.ctx.createAnalyser(); a.fftSize = 32768; s[n].connect(a); return [n, a]; })); });
  const level = (n) => G(async (n) => { const a = window.__tap[n], d = new Float32Array(a.fftSize); await new Promise((r) => setTimeout(r, 1000 * a.fftSize / a.context.sampleRate + 100)); a.getFloatTimeDomainData(d); return Math.sqrt(d.reduce((s, v) => s + v * v, 0) / d.length); }, n);
  ok(await level('background') > 1e-3 && await level('master') < 1e-5, 'the market and the flame are background, and nothing else is heard yet');
  await P.show(); const slider = (id) => page.locator(`#settings [data-id=${id}]`), says = (id) => slider(id).locator('xpath=following-sibling::b').textContent();
  ok(await says('background') === '100%' && await says('effects') === '100%', 'both sliders say 100 %'); ok(!await page.locator('#settings .sound .note').isVisible(), 'nothing about being muted');
  // Dragged, with the button still down.
  const at = async (id, k) => { const r = await slider(id).boundingBox(); return [r.x + 13 + (r.width - 26) * k, r.y + r.height / 2]; };
  await page.mouse.move(...await at('background', 1)); await page.mouse.down(); await page.mouse.move(...await at('background', 0.5), { steps: 8 });
  const v = parseInt(await says('background')); ok(Math.abs(v - 50) <= 1, `half way is half (${v}%)`); await gains(1, (v / 100) ** 2, 1, 'while it is dragged');
  await page.mouse.move(...await at('background', 0), { steps: 8 }); await page.mouse.move(30, 450, { steps: 4 }); await page.mouse.up();
  ok(await P.isOpen(), 'letting go outside does not close the window'); ok(await says('background') === '0%', 'down to nothing'); await gains(1, 0, 1, 'background off'); ok(await level('background') < 1e-5, 'and silent');
  const played = () => G(() => window.__game.sound.stats.played.clink ?? 0), clinks = await played();
  await page.mouse.click(...await at('effects', 0.3)); const e = parseInt(await says('effects')); ok(Math.abs(e - 30) <= 1, `a click on the track goes there (${e}%)`); await gains(1, 0, (e / 100) ** 2, 'effects down'); ok(await played() === clinks + 1, 'with something to judge it by');
  await page.keyboard.press('ArrowRight'); ok(await says('effects') === `${e + 1}%`, 'the arrow keys move it'); await P.shot('sound');
  // Muting and the sliders.
  await page.keyboard.press('Escape'); await page.keyboard.press('m'); await gains(0, 0, ((e + 1) / 100) ** 2, 'M mutes and leaves the sliders alone'); await page.keyboard.press('m'); await gains(1, 0, ((e + 1) / 100) ** 2, 'and back');
  await page.keyboard.press('m'); await P.show(); ok(await page.locator('#settings .sound .note').isVisible(), 'muted, the window says so'); await page.mouse.click(...await at('background', 0.8)); ok(await G(() => window.__game.sound.enabled) && !await page.locator('#settings .sound .note').isVisible(), 'and turning something up is heard');
  const b = parseInt(await says('background')); await gains(1, (b / 100) ** 2, ((e + 1) / 100) ** 2, 'both');
  await P.reloads(() => page.reload()); await page.mouse.click(720, 60); await until(() => window.__game.sound.loops.market); await gains(1, (b / 100) ** 2, ((e + 1) / 100) ** 2, 'after a reload'); await P.show(); ok(await says('background') === `${b}%` && await says('effects') === `${e + 1}%`, 'the sliders too');
  ok((await P.has()).coins === 0, 'and progress is none of their business'); await P.ctx.close();
}

// ---- by finger ----
if (parts.includes('phone')) {
  const P = await open({ touch: true, width: 390, height: 844, save: seed(OTHER) }), { page, G, until } = P, cdp = await P.ctx.newCDPSession(page);
  const send = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y]) => ({ x, y, id: 0 })) });
  await G(() => { for (let i = 0; i < 2; i++) window.__dbg.spawnCake({ flavor: 'redbean', fillingMl: 60 }); window.__dbg.setOrder({ lines: [{ flavor: 'chocolate', n: 2 }, { flavor: 'redbean', n: 2 }, { flavor: 'custard', n: 2 }], band: 'golden', kind: 'pig' }); window.__game.store.earn(88828); });
  await until(() => window.__game.service.state === 'waiting');
  for (const [w, h] of [[390, 844], [390, 664], [320, 454], [844, 390], [667, 331], [568, 232], [820, 1180]]) {
    const name = `${w}x${h}`; await page.setViewportSize({ width: w, height: h }); await until(([w, h]) => innerWidth === w && Math.abs(window.__dbg.camera.aspect - w / h) < 1e-6, [w, h]);
    // Turned, so that the button for that is there as well.
    await G(() => { window.__game.touch.show('guest'); }); await P.rest(1); await send('touchStart', [[w * 0.45, h * 0.5]]); for (let i = 1; i <= 8; i++) await send('touchMove', [[w * 0.45 + i * 6, h * 0.5]]); await send('touchEnd', []); await P.rest(0.3);
    const seen = await G(() => [...document.querySelectorAll('#hud button, #ticket, #badge.on')].filter((e) => e.offsetParent !== null || getComputedStyle(e).position === 'fixed').map((e) => { const r = e.getBoundingClientRect(); return { what: e.getAttribute('aria-label') ?? (e.id || e.textContent), x0: r.left, x1: r.right, y0: r.top, y1: r.bottom }; }));
    ok(['設定', '靜音', '回正', '商店', 'ticket'].every((t) => seen.some((s) => s.what === t)), `${name}: all of them are there (${seen.map((s) => s.what)})`);
    for (let i = 0; i < seen.length; i++) for (let j = 0; j < i; j++) { const a = seen[i], b = seen[j]; ok(Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) < 1 || Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) < 1, `${name}: ${a.what} and ${b.what} do not overlap`); }
    const gear = seen.find((s) => s.what === '設定'); ok(gear.x0 >= 0 && gear.x1 <= w && gear.x1 - gear.x0 >= 40 && gear.y1 - gear.y0 >= 40, `${name}: the gear is big enough for a finger`); await P.shot(`${name}-button`);
    await P.show(); ok(await P.isOpen(), `${name}: a tap opens it`);
    const fits = await G(() => { const s = document.querySelector('#settings .sheet').getBoundingClientRect(), b = document.querySelector('#settings .body'), wide = [...document.querySelectorAll('#settings .sheet *')].filter((e) => e.offsetParent && e.getBoundingClientRect().width).every((e) => { const r = e.getBoundingClientRect(); return r.left >= s.left - 1 && r.right <= s.right + 1; }); return { in: s.left >= 0 && s.top >= 0 && s.right <= innerWidth && s.bottom <= innerHeight, wide, side: b.scrollWidth <= b.clientWidth, scrolls: b.scrollHeight > b.clientHeight + 1, small: [...document.querySelectorAll('#settings button, #settings input')].filter((e) => e.offsetParent && e.getBoundingClientRect().height < 40).length }; });
    ok(fits.in && fits.wide && fits.side && !fits.small, `${name}: the window fits, sideways nothing is cut off, everything is big enough (${JSON.stringify(fits)})`); await P.shot(`${name}-open`);
    if (fits.scrolls) {
      const r = await page.locator('#settings .note').first().boundingBox(), x = r.x + 40, y = Math.min(h - 40, r.y + r.height / 2);
      await send('touchStart', [[x, y]]); for (let i = 1; i <= 12; i++) { await send('touchMove', [[x, y - i * 12]]); await page.waitForTimeout(16); } await send('touchEnd', []);
      ok(await G(() => document.querySelector('#settings .body').scrollTop) > 20, `${name}: a finger scrolls it`); await page.locator('#settings [data-id=effects]').scrollIntoViewIfNeeded(); await P.shot(`${name}-end`);
    }
    await page.touchscreen.tap(w / 2, 5); await P.rest(0.1); ok(!await P.isOpen(), `${name}: a tap beside it closes it`);
    await page.locator('#hud').getByRole('button', { name: '回正' }).tap(); await P.rest(0.2);
  }
  // A password, a slider and the mute button.
  await page.setViewportSize({ width: 390, height: 844 }); await until(() => innerWidth === 390); await P.rest(0.3); await P.show();
  ok(await P.copies() === '已複製' && await G(() => navigator.clipboard.readText()) === await P.code(), 'copied by finger');
  const r = await page.locator('#settings [data-id=background]').boundingBox(), y = r.y + r.height / 2; await send('touchStart', [[r.x + r.width - 13, y]]); for (let i = 1; i <= 10; i++) await send('touchMove', [[r.x + r.width - 13 - (r.width - 26) * 0.06 * i, y]]); const v = await G(() => window.__game.sound.volume.background); await send('touchEnd', []);
  ok(Math.abs(v - 0.4) < 0.03, `a finger drags the slider (${v})`); await P.press('關閉'); ok(!await P.isOpen(), 'the cross takes a finger');
  const node = (n) => G((n) => window.__game.sound[n].gain.value, n);
  await page.getByRole('button', { name: '靜音' }).tap(); await until(() => window.__game.sound.out.gain.value < 0.01); await page.getByRole('button', { name: '開聲音' }).tap(); await until(() => window.__game.sound.out.gain.value > 0.99); ok(Math.abs(await node('background') - v * v) < 0.01, 'the mute button works, and leaves the slider alone');
  await P.show(); await P.field.tap(); await page.keyboard.type(RICH[0].toLowerCase()); await P.press('讀取'); ok((await P.said()).asks?.includes('1,234'), 'a password typed on a phone'); await P.shot('phone-asks');
  await P.reloads(() => P.press('套用')); looksLike(await P.has(), RICH[1], 'on a phone'); ok(await G(() => window.__game.sound.volume.background) === v, 'the volumes are this phone\'s own'); await P.ctx.close();
}

if (browser) await browser.close();
console.log(`${checks} checks passed`);
console.log('console errors:', errors.length ? errors : 0);
if (errors.length) process.exitCode = 1;
