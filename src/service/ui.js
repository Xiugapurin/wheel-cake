import { FLAVORS } from '../config.js';
import { SERVICE } from './config.js';
import { orderSize } from './orders.js';

const make = (id, tag = 'div') => { const el = document.createElement(tag); el.id = id; document.body.append(el); return el; };
const flavor = (id) => FLAVORS.find((f) => f.id === id);

// The paper slip with what the customer wants.
export class Ticket {
  constructor() { this.el = make('ticket'); this.el.setAttribute('role', 'status'); }
  show(order) {
    const row = (l) => `<div class="ln"><i style="background:${flavor(l.flavor).color}"></i><span>${flavor(l.flavor).name}</span><b>×${l.n}</b></div>`;
    const swatch = ([id, b]) => `<i class="${id === order.band ? 'on' : ''}" style="background:${b.tint}"></i>`;
    this.el.innerHTML = `<div class="hd"><span>訂單</span><span>共 ${orderSize(order)} 個</span></div>${order.lines.map(row).join('')}
      <div class="dn"><span>焦度</span><b>${SERVICE.bands[order.band].name}</b></div><div class="sw">${Object.entries(SERVICE.bands).map(swatch).join('')}</div>`;
    this.el.classList.add('on');
  }
  hide() { this.el.classList.remove('on'); }
}

const CRY = 2.1;
const MARGIN = 8, STRIP = 108;       // the order lies across the top of an upright phone, down to STRIP
const topEdge = () => (document.documentElement.classList.contains('touch') && window.innerHeight > window.innerWidth ? STRIP : MARGIN);

// Keeps a floating element beside a point of the window: above it if there is room, else below or,
// with `side`, to its left at that distance (its right where the window ends), `down` below the point. An upright screen has no room
// to the left: there it stays above, over the hat if it has to.
function float(el, { x, y }, gap, side = 0, down = 0) {
  const w = el.offsetWidth, h = el.offsetHeight, W = window.innerWidth, H = window.innerHeight, least = topEdge(), above = y - gap - h;
  const beside = side && W > H, left = !beside ? x - w / 2 : x - side - w >= MARGIN ? x - side - w : x + side, top = beside ? y + down - h / 2 : above < least && !side ? y + gap : above;
  el.style.transform = `translate(${Math.round(Math.min(W - w - MARGIN, Math.max(MARGIN, left)))}px,${Math.round(Math.min(H - h - MARGIN, Math.max(least, top)))}px)`;
}

// A few choices at something in the scene: { at() -> screen point or null, items() -> [{ text, off, run }] }.
// It goes away by itself when `at` has nothing to point at any more.
export class Popover {
  constructor() {
    this.el = make('pop'); this.el.setAttribute('role', 'menu'); this.what = null; this.sig = '';
    // Keeps the keyboard with the game: a focused button would take the next Enter.
    this.el.addEventListener('mousedown', (e) => e.preventDefault());
  }
  get open() { return !!this.what; }
  show(what) { this.what = what; this.sig = ''; this.update(); }
  close() {
    if (!this.what) return false;
    this.what = null; this.el.classList.remove('on');
    return true;
  }
  update() {
    const p = this.what?.at();
    if (!p) { this.close(); return; }
    const items = this.what.items(), sig = JSON.stringify(items.map((i) => [i.text, !!i.off]));
    if (sig !== this.sig) {
      this.sig = sig;
      this.el.replaceChildren(...items.map((item, i) => {
        const b = document.createElement('button');
        b.type = 'button'; b.textContent = item.text; b.disabled = !!item.off; b.setAttribute('role', 'menuitem');
        b.addEventListener('click', () => { const run = this.what?.items()[i]?.run; this.close(); run?.(); });
        return b;
      }));
    }
    this.el.classList.add('on');
    float(this.el, p, 14);
  }
}

// How many cakes the bag holds, on a tag over it.
export class BagTag {
  constructor() { this.el = make('bag-tag'); this.n = -1; }
  update(n, p) {
    this.el.classList.toggle('on', n > 0 && !!p);
    if (n !== this.n) { this.n = n; this.el.textContent = `${n}/${SERVICE.bagHolds}`; }
    if (n > 0 && p) float(this.el, p, 6);
  }
}

// What the customer makes of it, next to their head.
export class Verdict {
  constructor() { this.el = make('say'); this.el.setAttribute('role', 'status'); this.on = false; this.said = ''; this.cry = null; this.mood = ''; }
  // `on` is about the verdict alone; the balloon is also there for what they cry out when hit.
  get open() { return this.on || !!this.cry; }
  show({ mood, lines }, coins) {
    this.on = true;
    const money = coins ? `<div class="money ${coins > 0 ? 'in' : 'out'}"><i class="coin"></i>${coins > 0 ? '+' : '−'}${Math.abs(coins)}</div>` : mood === 'upset' ? '<div class="money none">沒有錢可以賠</div>' : '';
    this.said = `<p>${lines.map((l) => `<span>${l}</span>`).join('<br>')}</p>${money}`; this.mood = mood;
    this._write();
  }
  hide() { this.on = false; this._write(); }
  // One line over whatever else is being said, for `CRY` seconds.
  quip(line) { this.cry = line; this.left = CRY; this._write(); }
  tick(dt) { if (this.cry && (this.left -= dt) <= 0) this.quip(null); }
  _write() {
    this.el.innerHTML = (this.cry ? `<p class="cry"><span>${this.cry}</span></p>` : '') + (this.on ? this.said : '');
    this.el.className = `${this.open ? 'on' : ''} ${this.on ? this.mood : ''}`;
  }
  // `p` is the middle of the head, `half` how far it reaches to either side and `up` to the top of its hat.
  update(p, half, up) { if (this.open) float(this.el, { x: p.x, y: p.y - up }, 8, half + 10, up + 10); }
}

// Where a cake in hand would go: a ring at the pointer that closes in on a customer.
export class Mark {
  constructor() { this.el = make('mark'); this.sig = ''; }
  update(throws, g) {
    const on = !!throws.cake && throws.aim !== null && !g.away && !g.rig.dragging, sig = on ? `on ${throws.aim ? 'hot' : ''}` : '';
    if (sig !== this.sig) { this.sig = sig; this.el.className = sig; }
    if (on) { const r = g.dom.getBoundingClientRect(); this.el.style.transform = `translate(${r.left + (g.ndc.x + 1) / 2 * r.width}px,${r.top + (1 - g.ndc.y) / 2 * r.height}px)`; }
  }
}

const HEART = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21C5 15.500 2.500 12 2.500 8.300 2.500 5.400 4.700 3.500 7.200 3.500c2 0 3.800 1.100 4.800 3 1-1.900 2.800-3 4.800-3 2.500 0 4.700 1.900 4.700 4.800C21.500 12 19 15.500 12 21z" fill="#ff6b5e" stroke="#fff" stroke-width="1.600"/></svg>';
const UNDER = 9, APART = 6;          // px under the chin, and from what is already there

// How much more a customer will take, under their chin.
export class Health {
  constructor() {
    this.el = make('hp'); this.el.setAttribute('role', 'meter'); this.el.setAttribute('aria-label', '客人的體力'); this.el.setAttribute('aria-valuemin', 0); this.el.setAttribute('aria-valuemax', 100);
    this.el.innerHTML = `${HEART}<div><i class="was"></i><i class="now"></i></div>`; this.bars = [...this.el.querySelectorAll('i')]; this.left = null; this.on = false;
  }
  // `jaw` is where the chin is in the window, or null when there is nothing to show.
  update(left, jaw) {
    if (left !== this.left) {
      // A new customer comes with a full bar; it does not fill up in front of the player.
      this.el.classList.toggle('new', left > (this.left ?? 0)); this.left = left;
      for (const b of this.bars) b.style.width = `${left}%`;
      this.el.dataset.level = left > 50 ? 'good' : left > 25 ? 'low' : 'last'; this.el.setAttribute('aria-valuenow', left);
    }
    const on = !!jaw; if (on !== this.on) { this.on = on; this.el.classList.toggle('on', on); }
    if (!on) return;
    const w = this.el.offsetWidth, h = this.el.offsetHeight, x = Math.min(window.innerWidth - w - MARGIN, Math.max(MARGIN, jaw.x - w / 2)); let y = jaw.y + UNDER;
    // The order and the balloon come first: it goes further down, away from the face as well.
    for (const id of ['ticket', 'say']) { const e = document.getElementById(id); if (!e?.classList.contains('on')) continue; const r = e.getBoundingClientRect(); if (x < r.right + APART && x + w > r.left - APART && y < r.bottom + APART && y + h > r.top - APART) y = r.bottom + APART; }
    this.el.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
  }
}

const TRIP = 0.62, COIN = 22;        // seconds across the screen, and px wide on arrival
// Coins on their way across the screen into the purse in its corner.
export class Till {
  constructor() { this.list = []; }
  get busy() { return this.list.length > 0; }
  // From a point of the window, where a coin is `size` px wide.
  send({ x, y }, size, landed) {
    const el = document.querySelector('#purse .coin').cloneNode(true), W = window.innerWidth, H = window.innerHeight; el.classList.add('fly'); document.body.append(el);
    this.list.push({ el, landed, size, x: Math.min(W + COIN, Math.max(-COIN, x)), y: Math.min(H + COIN, Math.max(-COIN, y)), t: 0 }); this.update(0);
  }
  update(dt) {
    if (!this.busy) return;
    const r = document.querySelector('#purse .coin').getBoundingClientRect(), tx = (r.left + r.right) / 2, ty = (r.top + r.bottom) / 2;
    this.list = this.list.filter((c) => {
      c.t += dt; const k = Math.min(1, c.t / TRIP), e = k * k * (3 - 2 * k), up = Math.min(c.y, ty) - 0.12 * window.innerHeight, a = (1 - e) * (1 - e), b = 2 * e * (1 - e), d = e * e;
      const s = (c.size + (COIN - c.size) * e) / COIN, x = a * c.x + b * (c.x + (tx - c.x) * 0.35) + d * tx, y = a * c.y + b * up + d * ty;
      c.el.style.transform = `translate(${(x - COIN / 2).toFixed(1)}px,${(y - COIN / 2).toFixed(1)}px) scale(${s.toFixed(3)},${(s * Math.abs(Math.cos(k * Math.PI * 3))).toFixed(3)})`;
      if (k < 1) return true;
      c.el.remove(); c.landed(); return false;
    });
  }
}
