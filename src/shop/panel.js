import * as THREE from 'three';
import { FLAVORS_FOR_SALE, SPICES, PAINT_PARTS, ORIGINAL } from './catalog.js';
import { paintPart } from './paint.js';
import { jarPicture, tubPicture, finishPicture, swatch } from './pictures.js';
import { LAYOUT, tubsArea } from '../layout.js';
import { FLAVORS, GRILL, flavorsOwned } from '../config.js';

const DEG = Math.PI / 180;
const COIN = '<svg class="coin" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.500" fill="#c98f2c"/><circle cx="12" cy="11.300" r="9.600" fill="#f2c45a"/><circle cx="12" cy="11.300" r="7" fill="none" stroke="#c98f2c" stroke-width="1.300"/><path d="M12 7.800v7M9 11.300h6" stroke="#a8701c" stroke-width="1.700" stroke-linecap="round"/></svg>';
const TABS = [['paint', '設備外觀'], ['flavor', '餡料'], ['spice', '佐料']];
const make = (tag, cls, parent, text) => { const el = document.createElement(tag); if (cls) el.className = cls; if (tag === 'button') el.type = 'button'; if (text) el.textContent = text; parent?.append(el); return el; };

// What the camera shows while a page of the shop is open: the middle and size of a box, and the
// direction it is seen from (degrees round the stall, degrees up).
const [gx, gy, gz] = GRILL.center, L = LAYOUT, T = L.tray.center;
const box = (x, y, z, w, h, d, az, el) => ({ at: [x, y, z], size: [w, h, d], az, el });
const mid = (a) => (Math.min(...a) + Math.max(...a)) / 2;
const tubs = (az, el) => (store) => { const t = tubsArea(flavorsOwned(store)); return box(t.x, L.pans.rimY - 0.04, t.z, t.w, 0.1, t.d, az, el); };
const VIEWS = {
  grill: box(gx, gy - 0.1, gz + 0.03, GRILL.bodyW, 0.22, GRILL.bodyD + 0.06, 26, 27),
  pot: box(L.rests.batter[0], 0.87, L.rests.batter[2] - 0.05, 0.16, 0.15, 0.2, 12, 30),
  rack: tubs(8, 44), flavor: tubs(14, 50),
  lamp: box(L.lamp.pos[0], L.lamp.pos[1] - 0.005, L.lamp.pos[2], 0.24, 0.16, 0.24, 14, 14),
  awning: box(-0.02, 1.98, 0.1, 1.9, 0.5, 1.3, 24, 0),
  spice: box(mid(L.spices.x), 0.835, L.spices.z, 0.22, 0.075, 0.05, -10, 34),
};

// The shop: a purse with a button in the corner, and a sheet with three pages. While it is open it
// owns the keyboard and the pointer; the stall goes on working behind it.
export class Shop {
  constructor({ game, store, renderer, parent = document.body }) {
    Object.assign(this, { game, store, renderer });
    this.tab = 'paint'; this.part = PAINT_PARTS[0].part; this.tried = null; this.pictures = {};
    this.purse = make('button', '', parent); this.purse.id = 'purse';
    this.purse.setAttribute('aria-label', '商店');
    this.purse.innerHTML = `${COIN}<b></b><span class="go">商店<kbd>B</kbd></span>`;
    this.purse.addEventListener('click', () => { game.sound.start(); this.show(); });

    this.el = make('div', '', document.body); this.el.id = 'shop';
    this.el.setAttribute('role', 'dialog'); this.el.setAttribute('aria-modal', 'true'); this.el.setAttribute('aria-label', '商店');
    const sheet = this.sheet = make('section', 'sheet', this.el), head = make('header', '', sheet);
    make('h2', '', head, '商店');
    this.total = make('div', 'total', head); this.total.innerHTML = `${COIN}<b></b>`;
    const close = make('button', 'close', head); close.setAttribute('aria-label', '關閉'); close.innerHTML = '<kbd>Esc</kbd><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
    close.addEventListener('click', () => this.hide());
    this.tabs = make('nav', 'tabs', sheet);
    for (const [id, text] of TABS) { const b = make('button', '', this.tabs, text); b.dataset.id = id; b.addEventListener('click', () => this._turnTo(id)); }
    this.parts = make('nav', 'parts', sheet);
    for (const { part, name } of PAINT_PARTS) { const b = make('button', '', this.parts, name); b.dataset.id = part; b.addEventListener('click', () => this._pickPart(part)); }
    this.list = make('div', 'list', sheet);

    window.addEventListener('keydown', (e) => this._key(e), true);
    for (const type of ['pointermove', 'wheel']) window.addEventListener(type, (e) => { if (this.open) e.stopPropagation(); }, { capture: true, passive: true });
    window.addEventListener('resize', () => { if (this.open) this._look(); });
    store.on(() => { this._count(); if (this.open) this._draw(); });
    this._count();
  }
  get open() { return this.el.classList.contains('on'); }

  _key(e) {
    const k = e.key.toLowerCase();
    if (!this.open) {
      if (k !== 'b' || e.repeat || e.metaKey || e.ctrlKey || e.altKey || !this.game.time) return;
      e.preventDefault(); e.stopImmediatePropagation(); this.show();
      return;
    }
    e.stopImmediatePropagation();
    // The browser moves between the buttons and presses them.
    if (['tab', 'enter', ' '].includes(k) || e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    if (!e.repeat && (k === 'escape' || k === 'b')) this.hide();
  }

  show() {
    const g = this.game;
    if (this.open || g.confirm.open) return;
    g._up(); g.rig.keys.clear();
    // A tool in hand would hang in the picture; what it carries stays in hand.
    if (g.tool && g.tool !== 'fill' && !g.held) g.selectTool(null);
    g.away = true;
    this.el.classList.add('on'); document.body.classList.add('shopping');
    this._draw(); this._look();
    this.list.scrollTop = 0;
  }
  hide() {
    if (!this.open) return;
    this._try(null);
    this.el.classList.remove('on'); document.body.classList.remove('shopping');
    this.game.away = false; this.game.rig.showcase(null);
    if (this.el.contains(document.activeElement)) document.activeElement.blur();
  }
  _turnTo(tab) {
    if (this.tab === tab) return;
    this._try(null); this.tab = tab; this._draw(); this._look();
    this.list.scrollTop = 0;
  }
  _pickPart(part) {
    if (this.part === part) return;
    this._try(null); this.part = part; this._draw(); this._look();
    this.list.scrollTop = 0;
  }

  // ---------- goods ----------
  // Lets the stall wear a colour that is not bought (yet); null goes back to the player's own.
  _try(item) {
    if (this.tried) paintPart(this.tried.part, this.store.paint[this.tried.part]);
    this.tried = item;
    if (item) paintPart(item.part, item.color);
  }
  _goods() {
    const { store } = this;
    if (this.tab === 'paint') {
      const p = PAINT_PARTS.find((q) => q.part === this.part), now = store.paint[p.part] ?? ORIGINAL;
      const own = [{ id: `${p.part}-${ORIGINAL}`, part: p.part, color: ORIGINAL, name: '原色', owned: true, ...p.original }, ...p.colors.map((c) => ({ ...c, owned: store.has(c.id) })).filter((c) => c.owned || !c.retired)];
      return own.map((c) => ({ ...c, used: c.color === now, picture: () => (c.kind ? finishPicture({ renderer: this.renderer, scene: this.game.scene }, c, p.original) : swatch(c, c.color === ORIGINAL && !c.thin)) }));
    }
    return this.tab === 'flavor'
      ? FLAVORS_FOR_SALE.map((f) => ({ ...f, owned: store.has(f.id), picture: () => tubPicture({ renderer: this.renderer, scene: this.game.scene }, this.game.pans[FLAVORS.findIndex((g) => g.id === f.flavor)]) }))
      : SPICES.map((s) => ({ ...s, owned: store.has(s.id), picture: () => jarPicture({ renderer: this.renderer, scene: this.game.scene }, this.game.spices.jars[s.id].holder) }));
  }
  _count() {
    for (const el of [this.purse, this.total]) {
      const b = el.querySelector('b'), text = String(this.store.coins);
      if (b.textContent === text) continue;
      const first = !b.textContent;
      b.textContent = text;
      if (!first) b.animate([{ transform: 'scale(1.35)', color: '#ffe08a' }, { transform: 'none' }], { duration: 380, easing: 'ease-out' });
    }
  }
  _draw() {
    for (const b of this.tabs.children) b.classList.toggle('on', b.dataset.id === this.tab);
    for (const b of this.parts.children) b.classList.toggle('on', b.dataset.id === this.part);
    this.parts.hidden = this.tab !== 'paint';
    const goods = this._goods(), page = this.tab + (this.tab === 'paint' ? this.part : '');
    // The same page is kept and only relabelled: a button replaced under a finger loses its tap.
    if (this.page !== page) {
      this.page = page; this.list.replaceChildren(); this.list.dataset.page = this.tab;
      for (const it of goods) {
        const card = make('div', 'item', this.list);
        card.dataset.id = it.id;
        const pic = make('button', 'pic', card);
        pic.append(this.pictures[it.id] ??= it.picture());
        pic.setAttribute('aria-label', it.name);
        make('span', 'name', card, it.name);
        const price = make('span', 'price', card); price.innerHTML = `${COIN}<span></span>`;
        const go = make('button', 'buy', card);
        pic.addEventListener('click', () => this._tap(it.id)); go.addEventListener('click', () => this._buy(it.id));
      }
    }
    goods.forEach((it, i) => {
      const card = this.list.children[i], go = card.querySelector('.buy'), short = !it.owned && this.store.coins < it.price;
      go.textContent = it.used ? '使用中' : it.owned ? (it.part ? '使用' : '已擁有') : short ? '金幣不足' : '購買';
      go.disabled = short || it.used || (it.owned && !it.part);
      const price = card.querySelector('.price'); price.classList.toggle('paid', it.owned); price.lastChild.textContent = it.owned ? (it.part ? '已擁有' : '') : it.price;
      card.classList.toggle('owned', !!it.owned); card.classList.toggle('used', !!it.used); card.classList.toggle('tried', this.tried?.id === it.id);
      card.querySelector('.pic').tabIndex = it.part ? 0 : -1;
    });
  }
  _find(id) { return this._goods().find((it) => it.id === id); }
  _wear(it) { this._try(null); this.store.setPaint(it.part, it.color); this._draw(); this.game.sound.tick(); }
  // The picture: puts on a colour that is owned, tries on one that is not.
  _tap(id) {
    const it = this._find(id);
    if (!it.part) return;
    if (it.owned) this._wear(it); else { this._try(this.tried?.id === id ? null : it); this._draw(); }
  }
  _buy(id) {
    const it = this._find(id);
    if (!it.owned) {
      if (!this.store.buy(it.id, it.price)) return;
      this.game.sound.clink();
      // The first bought tub brings a whole new column with it.
      if (this.tab === 'flavor') this._look();
    }
    if (it.part) this._wear(it);
  }

  // ---------- view ----------
  // Frames what is for sale in the part of the window the sheet leaves free.
  _look() {
    const view = VIEWS[this.tab === 'paint' ? this.part : this.tab], v = typeof view === 'function' ? view(this.store) : view, { camera, rig } = this.game, W = window.innerWidth, H = window.innerHeight;
    // Where the sheet comes to rest, not where it is while it slides in.
    const { offsetLeft: left, offsetTop: top } = this.sheet, pad = 18, free = top < H * 0.2 ? { x0: pad, x1: left - pad, y0: pad, y1: H - pad } : { x0: pad, x1: W - pad, y0: pad, y1: top - pad };
    const cam = camera.clone(), at = new THREE.Vector3().fromArray(v.at), to = at.clone(), half = new THREE.Vector3().fromArray(v.size).multiplyScalar(0.5), p = new THREE.Vector3();
    const az = v.az * DEG, el = v.el * DEG, back = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)), right = new THREE.Vector3(Math.cos(az), 0, -Math.sin(az)), up = new THREE.Vector3().crossVectors(back, right);
    let dist = 1.5;
    for (let n = 0; n < 20; n++) {
      cam.position.copy(to).addScaledVector(back, dist); cam.up.set(0, 1, 0); cam.lookAt(to); cam.updateMatrixWorld();
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (let i = 0; i < 8; i++) {
        p.set(i & 1 ? half.x : -half.x, i & 2 ? half.y : -half.y, i & 4 ? half.z : -half.z).add(at).project(cam);
        const x = (p.x + 1) / 2 * W, y = (1 - p.y) / 2 * H;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
      const px = 2 * dist * Math.tan(cam.fov / 2 * DEG) / H;
      to.addScaledVector(right, ((x0 + x1) / 2 - (free.x0 + free.x1) / 2) * px).addScaledVector(up, -((y0 + y1) / 2 - (free.y0 + free.y1) / 2) * px);
      dist = Math.max(0.2, dist * Math.max((x1 - x0) / (free.x1 - free.x0), (y1 - y0) / (free.y1 - free.y0)) * 1.04);
    }
    rig.showcase({ position: to.clone().addScaledVector(back, dist), target: to });
  }
}
