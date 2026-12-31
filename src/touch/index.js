import * as THREE from 'three';

const LIFT = 62;                   // px a tool rides above the finger, which would hide it
const GLIDE = 180;                 // ms for it to come to a finger that has just landed
const SLACK = 10;                  // px a finger may wander and still be tapping
// How long a finger rests before the tool in hand starts to work (ms). A second finger may be
// about to land to turn the view, and batter cannot be taken back.
const REST = { oil: 110, batter: 300, fill: 140, spice: 140 };
const SAY = 1800;                  // ms a reply to a tap stays up

// Plays the game with fingers. One finger works the tool in hand, or turns the view when the hand
// is empty; two fingers always turn and zoom. A tap means what lies right under the finger.
export class Touch {
  constructor(game, hud) {
    this.game = game; this.hud = hud;
    this.fingers = new Map();        // pointer id -> { x, y }
    this.one = null;                 // the single finger at work: { id, x, y, x0, y0, t0, far, busy }
    this.pair = 0;                   // distance between two fingers, 0 when there are not two
    this.aim = null;                 // { x, y } in px that the tool is on its way to or follows
    this.said = null;
    this.jars = false;               // the buttons at the plate offer the spice jars
    this.asked = -1;                 // the cup whose doneness is shown in a word
    const dom = game.dom;
    dom.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') this._down(e); });
    dom.addEventListener('pointermove', (e) => { if (this.fingers.has(e.pointerId)) this._move(e); });
    dom.addEventListener('pointerup', (e) => { if (this.fingers.has(e.pointerId)) this._up(e); });
    dom.addEventListener('pointercancel', (e) => { if (this.fingers.has(e.pointerId)) this._up(e, true); });
    // Safari zooms the page on a pinch that starts on a button.
    document.addEventListener('gesturestart', (e) => e.preventDefault());
    hud.go = (id) => this.show(id);
    hud.mute.addEventListener('click', () => game.sound.setEnabled(!game.sound.enabled));
    hud.level.addEventListener('click', () => game.rig.reset());
  }

  // Called from a tap: only then may a phone start playing sound.
  begin() {
    this.game.sound.start();
    // Baking takes longer than many phones wait before they switch the screen off.
    const stay = () => navigator.wakeLock?.request('screen').catch(() => {});
    stay();
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.game.sound.pause(); else { this.game.sound.start(); stay(); }
    });
  }

  // ---------- views ----------
  show(station) {
    this.game.rig.show(station);
    this._tidy();
  }
  // Watches the bag being handed over, and goes back to where the player was once the customer has
  // had their say; a view chosen in the meantime stays.
  guest(on) {
    const rig = this.game.rig;
    if (on) { this.before = rig.station; this.show('guest'); return; }
    // With a cake in hand they are still being looked at.
    if (this.before && rig.station === 'guest' && !rig.turned && !this.game.service.throws.active) this.show(this.before);
    this.before = null;
  }
  // A cake is thrown from where one sees whom it is for.
  throwing() { this.jars = false; this.aim = null; if (this.game.rig.station !== 'guest') this.game.rig.show('guest'); }
  // Where a cake waits in the hand while no finger aims it, as the pointer would be: low in the middle.
  get home() { const r = this.hud.stage.getBoundingClientRect(); return { x: (r.left + r.right) / window.innerWidth - 1, y: 1 - 2 * (r.bottom - r.height * 0.13) / window.innerHeight }; }
  greet() { this._say('客人來了'); }
  _say(text) { this.said = { text, till: performance.now() + SAY }; }
  // Away from the grill a tool only stands in the way, unless it is carrying something.
  // The spices are the plate's, a cake to throw is the customer's, everything else is the grill's.
  _tidy() {
    const g = this.game;
    const at = g.spices.holding ? 'plate' : g.tool === 'cake' ? 'guest' : 'grill';
    if (g.rig.station !== at && g.tool && g.tool !== 'fill' && !g.held) g.selectTool(null);
    if (g.rig.station !== 'plate') this.jars = false;
    if (g.rig.station !== 'grill') this.asked = -1;
  }

  // ---------- fingers ----------
  get _full() { return !!this.game.tool || this.game.cutting.knifeState === 'held'; }
  _px() { const n = this.game.ndc; return { x: (n.x + 1) / 2 * window.innerWidth, y: (1 - n.y) / 2 * window.innerHeight }; }
  _aimAt(x, y) { this.from = this._px(); this.aim = { x, y }; this.since = performance.now(); }
  _point(x, y) { this.game._setNdc({ clientX: x, clientY: y }); }

  _down(e) {
    const f = { x: e.clientX, y: e.clientY };
    this.fingers.set(e.pointerId, f);
    if (this.fingers.size === 1) {
      this.one = { ...f, id: e.pointerId, x0: f.x, y0: f.y, t0: performance.now(), far: false, busy: false };
      if (this._full) this._aimAt(f.x, f.y - LIFT);
    } else {
      this.game._up(); this.one = null;
      this._hold();
    }
  }
  _hold() { const m = this._spread(); this.pair = m.apart; this.game.rig.startDrag(m.x, m.y); }
  _spread() {
    const [a, b] = [...this.fingers.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, apart: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
  }
  _move(e) {
    const f = this.fingers.get(e.pointerId), o = this.one, rig = this.game.rig;
    f.x = e.clientX; f.y = e.clientY;
    if (this.pair) {
      const m = this._spread();
      rig.moveDrag(m.x, m.y); rig.zoom(this.pair / m.apart);
      this.pair = m.apart;
    } else if (o) {
      o.x = f.x; o.y = f.y;
      if (!o.far && Math.hypot(f.x - o.x0, f.y - o.y0) > SLACK) { o.far = true; if (!this._full) rig.startDrag(f.x, f.y); }
      if (rig.dragging) rig.moveDrag(f.x, f.y);
    }
  }
  _up(e, lost = false) {
    const g = this.game, o = this.one;
    this.fingers.delete(e.pointerId);
    g.sound.start();
    if (this.pair) {
      if (this.fingers.size < 2) { this.pair = 0; g.rig.endDrag(); } else this._hold();
      return;
    }
    if (o?.busy && g.spices.holding) this._follow(true);
    this.one = null;
    if (!o) return;
    const turning = g.rig.dragging;
    g._up();
    if (o.busy || turning || lost) return;
    if (!o.far) this._tap(o.x, o.y);
    else if (this._full) this._drop();
  }

  // What was carried here is put to use where the tool is.
  _drop() {
    const g = this.game;
    this._follow(true);
    g._updateCursor();
    if (g.mode === 'scoop') return;
    if (g.tool === 'cake') g.service.throws.fire(g.ray);
    else if (g.cutting.knifeState === 'held') g.cutting.pointerDown(g.ray);
    else g._use(g._pickScene());
    this._tidy();
  }
  // Whether a tap on a cup has nothing to do there, so that it can ask how done it is.
  _asks(h) {
    const g = this.game;
    return g.tool === 'pick' ? g._pickIntent(h).kind === 'none' : g.tool === 'fill' ? !g._takes(h) : !g.service.pop.open;
  }
  _tap(x, y) {
    const g = this.game, c = g.cutting, had = g.tool, { x: nx, y: ny } = g.ndc, last = this.asked;
    this.asked = -1;
    this._point(x, y);
    g._updateCursor();
    if (g.mode === 'scoop' && this._overTub()) { g.ndc.set(nx, ny); return; }
    if (g.mode === 'grill' && !c.viewing && g.hover >= 0 && g.hover !== last && this._asks(g.holes[g.hover])) this.asked = g.hover;
    if (had === 'pick') { const why = g.hover >= 0 && g._pickIntent(g.holes[g.hover]).why; if (why) this._say(why); }
    // There is no pointer to show that a cake on the board goes back to the plate when tapped.
    if (c.viewing && c.knifeState === 'rest' && c._overCake(g.ray)) c.pickUpKnife();
    else g._click();
    if (g.tool === had && (had === 'oil' || had === 'batter' || g.spices.holding)) g.ndc.set(nx, ny);
    else this.aim = null;
    if (g.tool !== had && ['oil', 'batter', 'pick'].includes(g.tool)) g.rig.show('grill');
    if (g.spices.holding) { this.jars = true; if (g.rig.station !== 'plate') g.rig.show('plate'); }
    this._tidy();
  }
  _overTub() { this.game._scoopFrame(); return this.game._overPan(); }

  // Keeps the tool over the finger, gliding there first.
  _follow(now = false) {
    if (!this.aim) return;
    const o = this.one, a = this.aim, k = now ? 1 : THREE.MathUtils.smoothstep(performance.now() - this.since, 0, GLIDE);
    if (o) { a.x = o.x; a.y = o.y - LIFT; }
    this._point(this.from.x + (a.x - this.from.x) * k, this.from.y + (a.y - this.from.y) * k);
    if (k === 1 && !o) this.aim = null;
  }

  // Before the game's own update, which reads the pointer.
  update() {
    const g = this.game, o = this.one, s = g.service;
    g.rig.track(s.guest && (s.throws.active || g.rig.trail) ? s.guest.headPoint(this._at ??= new THREE.Vector3()) : null);
    this._follow();
    const wait = REST[g.spices.holding ? 'spice' : g.tool];
    if (!o || o.busy || !wait || performance.now() - o.t0 < wait) return;
    if (g.mode === 'scoop') {
      // A finger on the far side of the tub aims past its edge; the spoon stops at the wall.
      const { x, y } = g.ndc;
      this._point(o.x, o.y);
      const on = this._overTub();
      g.ndc.set(x, y);
      if (on || this._overTub()) { g._dig(); o.busy = true; }
    } else if (g.spices.holding) {
      // A finger that set off at once has passed something already: the spice starts where it landed.
      const { x, y } = g.ndc;
      this._point(o.x0, o.y0 - LIFT); o.busy = g._press();
      g.ndc.set(x, y);
      if (!o.busy) o.busy = g._press();
    } else if (g.tool !== 'fill') o.busy = g._press();
  }

  // How far down the picture is free, on a screen of any shape.
  get lowest() { return this.hud.stage.getBoundingClientRect().bottom + 14; }

  // ---------- buttons ----------
  // Takes a tool up into the middle of the view.
  _take(id) {
    const g = this.game, r = this.hud.stage.getBoundingClientRect();
    g.selectTool(g.tool === id ? null : id);
    if (g.tool) this._aimAt((r.left + r.right) / 2, (r.top + r.bottom) / 2);
  }
  _acts() {
    const g = this.game, c = g.cutting, loaded = g.tool === 'fill' && g.spoon.ml > 1;
    const down = { text: loaded ? '倒掉' : g.held || g.tool === 'cake' ? '放回' : '放下', off: !g.tool, run: () => g.selectTool(null) };
    if (g.mode === 'scoop') return [{ text: '返回', run: () => g._exitScoop(false) }, ...(loaded ? [{ text: '倒掉', run: () => g._exitScoop(true) }] : [])];
    if (c.viewing) {
      const whole = c.item?.stage === 'whole', busy = c.busy;
      return [
        { text: '返回', off: busy, run: () => c.leave() },
        { text: '刀子', off: busy || !whole, on: c.knifeState === 'held', run: () => { if (c.knifeState === 'held') c.escape(); else c.pickUpKnife(); } },
        { text: '放回', off: busy || !whole, run: () => { c.clear(); c.leave(); } },
        { text: c.item?.ash ? '清掉' : '吃掉', off: busy || !c.item, on: c.item?.stage === 'cut', run: () => this._eat() },
      ];
    }
    const at = g.rig.station, s = g.service, give = { text: '送出', on: s.canHand, off: !s.canHand, run: () => s.handOver() };
    if (at === 'guest') return g.tool ? [down] : [...(s.bag.count ? [give, { text: '倒回', off: !s.canPour, run: () => s.pourBack() }] : []), ...(g.tray.length ? [{ text: '丟餅', run: () => s.throws.next() }] : [])];
    if (at === 'tubs') return g.tool ? [down] : [];
    if (at === 'plate') {
      const owned = g.spices.owned;
      if (this.jars && (!g.tool || g.spices.holding)) return [{ text: '返回', run: () => { this.jars = false; g.selectTool(null); } }, ...owned.map(({ id, name }) => ({ text: name, on: g.tool === id, run: () => this._take(id) }))];
      if (g.tool) return [down];
      return [...(owned.length ? [{ text: '佐料', run: () => { this.jars = true; if (owned.length === 1) this._take(owned[0].id); } }] : []), ...(g.tray.length ? [{ text: '回收', run: () => g._askClearTray() }] : []), ...(c.occupied ? [{ text: '砧板', run: () => c.enter() }] : []), ...(s.bag.count ? [give] : [])];
    }
    const tool = (id, text) => ({ text, on: g.tool === id, run: () => this._take(id) });
    return [tool('oil', '油刷'), tool('batter', '麵糊'), tool('pick', '鐵籤'), !g.tool && g.messy ? { text: '清理', run: () => g._wipe() } : down];
  }
  _eat() {
    const g = this.game, c = g.cutting;
    if (c.eat()) g.tweens.add(0.7, () => {}, () => { if (!c.occupied) c.leave(); });
  }

  // One line at the top: what a finger does here.
  _hint() {
    const g = this.game, c = g.cutting, at = g.rig.station;
    if (this.said) { if (performance.now() < this.said.till) return this.said.text; this.said = null; }
    if (g.mode === 'scoop') return '長按拖曳挖餡';
    if (c.viewing) {
      if (c.knifeState === 'held') return '點紅豆餅切開';
      return c.item?.stage === 'whole' ? '點紅豆餅拿刀子' : null;
    }
    if (at === 'tubs') return g.held ? null : g.tool ? '可以再加一種餡料' : '點一種餡料';
    if (at === 'plate' && this.jars) return g.spices.holding ? '長按拖曳撒佐料' : '選一罐佐料';
    if (at === 'plate') return g.held ? '點盤子放下' : g.tray.length && !g.tool ? '點紅豆餅，裝袋或切開' : null;
    if (g.tool === 'cake') return g.service.guest ? '點客人，丟過去！' : '點哪裡就丟哪裡';
    if (at === 'guest') return g.service.state !== 'waiting' || g.tool || g.service.bag.count ? null : '到盤子把紅豆餅裝袋';
    if (g.tool === 'oil') return '長按拖曳抹油';
    if (g.tool === 'batter') return '長按倒麵糊，倒在手指上方';
    if (g.tool === 'fill') return '點一格放餡料';
    if (g.tool === 'pick') return g.held ? '點一格蓋上，或放到盤子' : g.holes.some((h) => h.shell?.lid) ? '點紅豆餅放到盤子' : '點一格挑起餅殼';
    return g.baking ? '點一格看焦度' : null;
  }
  draw() {
    const g = this.game, close = g.mode === 'scoop' || g.cutting.viewing;
    this.hud.set({ acts: this._acts(), tab: close ? null : g.rig.station, muted: !g.sound.enabled, turned: g.rig.turned, called: g.service.state === 'waiting' });
    g.badge.set(this._hint());
  }
}
