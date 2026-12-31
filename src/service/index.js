import * as THREE from 'three';
import { flavorsOwned } from '../config.js';
import { LAYOUT } from '../layout.js';
import { SERVICE } from './config.js';
import { KINDS, Animals } from './animals.js';
import { PaperBag } from './bag.js';
import { Coins } from './coins.js';
import { ServiceSounds } from './sounds.js';
import { Loot } from './loot.js';
import { Ticket, Popover, BagTag, Verdict, Mark, Health, Till } from './ui.js';
import { makeOrder, orderSize, orderPrice, lookAt, judge } from './orders.js';
import { speak, wail, beg } from './speech.js';
import { Throws } from '../throw/index.js';

const { smoothstep } = THREE.MathUtils;
const SHOW = 3;                      // seconds a customer's health stays in sight after a hit
const REEL = 0.5;                    // seconds the last cake is felt before everything is dropped
const BEGS = 0.85;                   // and seconds until they run

// Serving at the glass, one customer after another:
//   away → coming → waiting → taking (the bag goes over) → peeking → judging → leaving → away
// Nothing here runs out of time; `waiting` lasts until the player hands a bag over. Whoever has no
// health left goes, from any of these, by way of `dropping` into `leaving`, and runs.
export class Service {
  constructor({ M, scene, store, prepare, phone }) {
    Object.assign(this, { M, scene, store });
    this.kinds = KINDS;
    this.state = 'away'; this.t = 0; this.pause = SERVICE.wait.first;
    this.pace = 1;                   // customers live this much faster; scripts turn it up
    this.served = store.served;
    this.order = null; this.next = null; this.result = null;
    this.guest = null; this.kind = null;
    this.prepare = prepare;
    this.animals = new Animals(phone ? 1 : KINDS.length, async (group) => { group.visible = false; scene.add(group); await prepare(group); });
    this.nextKind = this._pickKind();
    this.bags = [new PaperBag(M), new PaperBag(M)];
    for (const b of this.bags) { b.group.visible = false; scene.add(b.group); }
    this.coins = new Coins(scene);
    this.ticket = new Ticket(); this.pop = new Popover(); this.tag = new BagTag(); this.verdict = new Verdict();
    this.throws = new Throws(this); this.mark = new Mark();
    this.health = 100; this.hp = new Health(); this.till = new Till();
    this.rout = null;                // 'due' once their health is gone, 'on' from when they drop everything
    this._v = new THREE.Vector3();
  }
  // Everything the first customer needs, while the game is still loading.
  load() { return this.animals.now(this.nextKind); }
  attach(game) {
    this.game = game;
    this.sounds = new ServiceSounds(game.sound);
    this.loot = new Loot({ scene: this.scene, coins: this.coins, sounds: this.sounds, send: (at, n) => this._collect(at, n), there: () => this.guest });
    this.bag = this.bags[0]; this.bag.group.visible = true;
    this.bagReady = false;
    // Every later bag stands just where this one does, so the height map is right for all of them.
    this.bag.unfold(game.tweens, () => { this.bagReady = true; game.clearance = null; });
    game.addHoverProbe((ray) => (!game.tool && game.mode === 'grill' && this.bag.count && this._bagHit(ray) !== null ? true : null));
  }
  // Cakes that look out over the rim, as an upright cylinder (see Game._standing).
  get standing() { const { at: [x, y, z], w } = LAYOUT.bag; return this.bagReady && this.bag.count > 3 ? [{ x, z, r: w / 2, top: y + this.bag.top }] : []; }
  // What moves about and must not end up in the height map of the stall.
  get movable() { return [...this.bags.filter((b) => b !== this.bag).map((b) => b.group), ...[...this.animals.ready.values()].map((m) => m.group), this.coins.mesh, this.throws.root, this.loot.root]; }

  // ---------- who comes, and for what ----------
  _pickKind() {
    const others = KINDS.filter((k) => k !== this.kind), from = others.length ? others : KINDS;
    return from[Math.floor(Math.random() * from.length)];
  }
  // Fixes the next order, or changes the one being waited for: { lines: [{ flavor, n }], band, kind? }.
  setOrder(order) {
    if (this.state === 'coming' || this.state === 'waiting') {
      this.order = order;
      if (this.state === 'waiting') this.ticket.show(order);
      return;
    }
    this.next = order;
    if (order.kind) { this.nextKind = order.kind; this.animals.want(order.kind); }
    if (this.state === 'away') this.pause = 0;
  }
  _come() {
    const model = this.animals.ready.get(this.nextKind);
    // Still being made: they turn up a little later.
    if (!model) { this.animals.want(this.nextKind); return; }
    this.kind = this.nextKind;
    this.animals.use(this.kind);
    this.guest = model.guest; this.guest.enter();
    this.order = this.next ?? this.drawOrder();
    this.next = null;
    this.health = 100; this.rout = null; this.paid = 0; this.sore = Infinity;
    this._to('coming');
  }
  drawOrder(served = this.served) { return makeOrder(flavorsOwned(this.store).map((f) => f.id), served); }
  _to(state) { this.state = state; this.t = 0; }

  // ---------- the bag ----------
  _bagHit(ray) { return this.bagReady ? ray.intersectObject(this.bag.hit, false)[0]?.distance ?? null : null; }
  _at(x, y, z) {
    if (this.game.away) return null;
    const p = this._v.set(x, y, z).project(this.game.camera);
    return Math.abs(p.x) > 1 || Math.abs(p.y) > 1 || p.z > 1 ? null : this.game.worldScreen(x, y, z);
  }
  _overBag(up = 0.03) { const [x, y, z] = LAYOUT.bag.at; return this._at(x, y + LAYOUT.bag.h + up, z); }
  get canBag() { return this.bagReady && !this.bag.isFull; }
  get canHand() { return this.state === 'waiting' && this.bagReady && this.bag.count > 0 && this.bag.still; }
  get canPour() { return this.bagReady && this.bag.count > 0 && this.bag.still; }
  // Whether the hands are free for the bag, as with every other key.
  get _free() { return this.game._freeView() && !this.game.confirm.open && !this.game.away; }

  put(cake) {
    const g = this.game, at = g.tray.indexOf(cake);
    if (!this.canBag || at < 0 || cake.moving) return;
    g.tray.splice(at, 1);
    g._settleTray();
    this.sounds.rustle();
    this.bag.take(cake, g.tweens, () => this.sounds.rustle());
  }
  pourBack() {
    if (!this.canPour) return;
    const g = this.game;
    this.sounds.rustle();
    for (const c of this.bag.empty(g.dyn)) {
      // Back where it lay, unless something else lies there now.
      const { x, y, z } = c;
      g._fly(c, Math.abs((g._supportAt(c, x, z) ?? Infinity) - y) < 1e-4 ? { x, y, z } : null);
      const s = c.group.scale.x;
      g.tweens.add(0.5, (k) => c.group.scale.setScalar(s + (1 - s) * k));
    }
    const full = this.bag.full, bag = this.bag;
    g.tweens.add(0.35, (k) => bag.shape(full * (1 - k)));
  }
  handOver() {
    if (!this.canHand) return;
    const g = this.game, bag = this.bag, b = bag.group, guest = this.guest;
    this.pop.close();
    this.result = judge(this.order, bag.cakes.map(lookAt));
    this.result.lines = speak(this.result.notes);
    this.bagReady = false;
    this._to('taking');
    guest.do('reach'); guest.reachFor = b;
    this.sounds.rustle();
    const p0 = b.position.clone(), end = new THREE.Vector3(), over = new THREE.Vector3(), spin = b.rotation.y;
    // Up, over the rail of the glass with the whole bag above it, and straight down on the other
    // side to where the paws are: nobody's arms are long enough to come and get it.
    const { x } = LAYOUT.customer, { z, yTop } = LAYOUT.guard, down = guest.chute;
    const path = new THREE.CatmullRomCurve3([p0, new THREE.Vector3(p0.x, yTop - 0.05, z + 0.22), new THREE.Vector3(x, yTop + 0.05, z + 0.1), new THREE.Vector3(x, yTop + 0.055, z), new THREE.Vector3(x, yTop + 0.02, down), over, end], false, 'centripetal');
    g.tweens.add(1.7, (k) => {
      guest.hold.getWorldPosition(end); over.set(x, end.y + 0.05, down); path.updateArcLengths();
      path.getPointAt(k, b.position);
      guest.holding ||= k > 0.97;
      b.rotation.set(Math.sin(k * Math.PI) * -0.04 + guest.hold.rotation.x * smoothstep(k, 0.8, 1), spin * (1 - k), Math.sin(k * Math.PI * 2) * 0.05);
    }, () => {
      guest.hold.add(b); b.position.set(0, 0, 0); b.rotation.set(0, 0, 0);
      guest.do('peek');
      this.sounds.rustle();
      this._to('peeking');
      this._newBag();
    });
    g.touch?.guest(true);
  }
  _newBag() {
    const g = this.game;
    this.given = this.bag;
    this.bag = this.bags.find((b) => b !== this.given);
    this.bag.group.visible = true;
    this.bag.unfold(g.tweens, () => { this.bagReady = true; });
  }
  // A cake has hit the customer; `kind` is what it does (see src/throw/effects.js).
  struck(kind, seen) {
    const judging = this.state === 'judging', { harm } = SERVICE;
    this.guest.flinch(kind, !judging && this.rout !== 'on');
    this.verdict.quip(wail(kind, this.kind));
    if (this.rout) return;
    this.sore = 0;
    this.health = Math.max(0, this.health - (seen.closed ? harm[kind === 'burnt' ? 'burnt' : 'whole'] : seen.ml > 1 ? harm.piece : harm.shell));
    if (!this.health) this.rout = 'due';
  }
  // Not on the steps, not before a bag that is on its way has got there, nor with money in the paw.
  get _canDrop() { const { state, guest, coins } = this; return this.sore > REEL && guest.firm && state !== 'taking' && !coins.inPaw; }
  _drop() {
    const { guest } = this;
    this.rout = 'on'; this._to('dropping');
    this.verdict.hide(); this.verdict.quip(beg(!guest.holding ? 'purse' : this.left ? 'both' : 'bag', this.kind)); this.ticket.hide();
    guest.panic();
    // Whoever comes next is usually chosen when somebody reaches the glass.
    if (this.nextKind === this.kind) { this.nextKind = this._pickKind(); this.animals.want(this.nextKind); }
  }
  // What is in their purse: with what they have paid never more than a sale brings, so whoever has
  // paid in full has only the bag to give up.
  get left() { return Math.max(0, Math.round(orderPrice(this.order) * SERVICE.loot) - this.paid); }
  _letGo() {
    const { guest, given, left } = this, bag = guest.holding ? given : null;
    guest.do('drop'); guest.tosses = left > 0;
    this.loot.drop(guest, left, bag, () => this._emptied(bag));
  }
  // A coin has jumped out of a purse at `at` and goes on across the screen.
  _collect(at, n) {
    const g = this.game, p = this._v.copy(at).project(g.camera), q = p.z < 1 ? g.worldScreen(at.x, at.y, at.z) : { x: window.innerWidth / 2, y: window.innerHeight };
    const { camera } = g, wide = 0.027 * window.innerHeight / (2 * camera.position.distanceTo(at) * Math.tan(camera.fov * Math.PI / 360));
    this.till.send(q, wide, () => { this.store.earn(n); this.sounds.coin(); });
  }
  _emptied(bag) {
    for (const c of bag.empty(this.game.dyn)) { this.game.dyn.remove(c.group); c.base.dispose(); c.lid?.dispose(); }
    this.scene.add(bag.group); bag.group.visible = false; bag.shape(0);
    if (this.given === bag) this.given = null;
  }
  _judge() {
    const { result: r, guest, store } = this;
    // What a purse cannot pay is let go.
    r.paid = store.earn(r.coins); this.paid = Math.max(0, r.paid);
    this.served = store.serve();
    guest.mood(r.mood); guest.do(r.mood);
    this.verdict.show(r, r.paid);
    this.sounds.verdict(r.mood);
    if (r.paid) this.coins.fly(r.paid, (v) => guest.handPoint(v), () => this.sounds.coin());
    this._to('judging');
  }
  _goneHome() {
    this.throws.release(this.guest); this.verdict.quip(null);
    if (this.given && !this.loot.drops.length) this._emptied(this.given);
    if (this.rout) this.game.touch?.guest(false);
    this.guest.group.visible = false; this.guest = null;
    this.order = null;
    this.pause = this.next ? 0 : SERVICE.wait.next;
    this._to('away');
  }

  // ---------- choosing ----------
  // A click with an empty hand, on what Game._pickScene() found. True when it was used.
  click(p) {
    const g = this.game, bag = this.bag.count && p.hole < 0 ? this._bagHit(g.ray) : null;
    if (bag !== null && !(p.trayItem && p.trayItem.group.position.distanceTo(g.camera.position) < bag)) {
      this.pop.show({ at: () => (this.canPour || this.bag.count ? this._bagAt() : null), items: () => [{ text: '送出', off: !this.canHand, run: () => this.handOver() }, { text: '倒回展示台', off: !this.canPour, run: () => this.pourBack() }] });
      return true;
    }
    const c = p.trayItem;
    if (!c) return false;
    this.pop.show({
      at: () => (!g.tool && g.mode === 'grill' && g.tray.includes(c) && !c.moving ? this._at(c.x, c.y + c.h, c.z) : null),
      items: () => [{ text: '裝袋', off: !this.canBag, run: () => this.put(c) }, { text: '放到砧板', off: g.cutting.busy, run: () => g.cutting.take(c) }, { text: '拿起來丟', run: () => this.throws.take(c) }],
    });
    return true;
  }
  _bagAt() { const g = this.game; return this.bagReady && !g.tool && g.mode === 'grill' ? this._overBag(0) : null; }
  enter() { if (this._free) this.handOver(); }
  prompts() { return this.canHand && this._free ? [{ keys: ['Enter'], text: '送出' }] : []; }

  // ---------- frame ----------
  update(dt) {
    const fast = this.state === 'taking' ? 1 : this.pace;
    this.t += dt * fast; this.sore += dt * fast;
    for (let left = dt * fast; left > 0 && this.guest; left -= 0.05) this.guest.update(Math.min(0.05, left));
    const g = this.game, guest = this.guest;
    if (this.state === 'away' && this.t >= this.pause) this._come();
    else if (this.rout === 'due') { if (this._canDrop) this._drop(); else if (this.state === 'leaving' && guest.gone) this._goneHome(); }
    else if (this.state === 'dropping') { if (guest.act === 'turn') { if (guest.faces) this._letGo(); } else if (guest.since > BEGS) { this._to('leaving'); guest.flee(); this.sounds.scurry(); } }
    else if (this.state === 'coming' && guest.arrived) {
      guest.do('wait'); this._to('waiting');
      this.ticket.show(this.order); this.sounds.hello();
      g.touch?.greet();
      this.nextKind = this._pickKind(); this.animals.want(this.nextKind);
    } else if (this.state === 'peeking' && this.t > 1.15) this._judge();
    else if (this.state === 'judging' && this.t > 3.6) {
      this._to('leaving'); guest.leave(); this.ticket.hide();
    } else if (this.state === 'leaving') {
      if (this.verdict.on && this.t > 1.1) { this.verdict.hide(); g.touch?.guest(false); }
      if (guest.gone) this._goneHome();
    }
    this.throws.update(dt * fast);
    this.loot.update(dt * fast);
    this.coins.update(dt * fast);
    this.till.update(dt * fast);
    this.verdict.tick(dt);
  }
  // After the camera has been placed: what floats over the scene.
  draw() {
    const g = this.game, close = g.mode === 'scoop' || g.cutting.viewing;
    this.pop.update();
    this.tag.update(this.bag.count, close || !this.bagReady || this.pop.open ? null : this._overBag(0.034));
    this.mark.update(this.throws, g);
    if (this.verdict.open && this.guest) {
      const h = this.guest.headPoint(this._v).clone(), edge = h.clone().add(new THREE.Vector3(this.guest.wide, 0, 0).applyQuaternion(g.camera.quaternion));
      const p = g.worldScreen(h.x, h.y, h.z), q = g.worldScreen(edge.x, edge.y, edge.z), half = Math.hypot(q.x - p.x, q.y - p.y);
      this.verdict.update(p, half, half * this.guest.tall / this.guest.wide);
    }
    // It keeps clear of the balloon, so that has to be where it belongs first.
    this._drawHealth(close);
  }
  _drawHealth(close) {
    const { guest, throws } = this;
    let at = null;
    if (guest && !close && this.state !== 'away' && !(this.rout === 'on' && this.state === 'leaving') && (throws.cake && !this.rout || this.sore < SHOW)) {
      const h = this._at(...guest.headPoint(new THREE.Vector3()).toArray());
      if (h) at = { x: h.x, y: Math.max(...guest.jaw().map((p) => this.game.worldScreen(p.x, p.y, p.z).y)) };
    }
    this.hp.update(this.health, at);
  }
  snapshot() {
    return { state: this.state, kind: this.kind, order: this.order, size: this.order ? orderSize(this.order) : 0, bag: this.bag.count, bagReady: this.bagReady && this.bag.still, served: this.served, health: this.health, rout: this.rout, result: this.result && { ...this.result }, coins: this.store.coins };
  }
}
