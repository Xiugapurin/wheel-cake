const KEY = 'wheel-cake';
const EMPTY = { v: 1, coins: 0, served: 0, owned: [], paint: {} };
const count = (n) => (Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0);

// The player's purse, what they have bought and how many customers they have served, kept in the
// browser. Listeners are called after every change with what changed: { coins } | { bought } |
// { paint } | { served }.
export class Store {
  constructor() {
    this.listeners = new Set();
    let saved = null;
    // Private windows may refuse storage altogether; the game then simply forgets on reload.
    try { saved = JSON.parse(localStorage.getItem(KEY)); } catch { /* nothing usable */ }
    const ok = saved?.v === EMPTY.v ? saved : EMPTY;
    this.coins = count(ok.coins);
    this.served = count(ok.served);     // not in every save
    this.owned = new Set(Array.isArray(ok.owned) ? ok.owned : []);
    this.paint = { ...ok.paint };       // part -> colour id
  }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  _write({ coins, served, owned, paint }) {
    try { localStorage.setItem(KEY, JSON.stringify({ v: EMPTY.v, coins, served, owned: [...owned], paint })); return true; } catch { return false; }
  }
  // Leaves other progress for the page to start from the next time it loads; nothing that still
  // happens until then is saved. False when the browser keeps nothing.
  replace(progress) { return (this.replaced = this._write(progress)); }
  _changed(what) {
    if (!this.replaced) this._write(this);
    for (const fn of this.listeners) fn(what);
  }
  has(id) { return this.owned.has(id); }
  // Adds coins, or takes them away when negative; the purse never goes below empty. Returns the
  // amount that really moved.
  earn(n) {
    const was = this.coins;
    this.coins = Math.max(0, was + Math.round(n));
    if (this.coins !== was) this._changed({ coins: this.coins - was });
    return this.coins - was;
  }
  serve() { this.served++; this._changed({ served: this.served }); return this.served; }
  buy(id, price) {
    if (this.has(id) || this.coins < price) return false;
    this.coins -= price; this.owned.add(id);
    this._changed({ bought: id });
    return true;
  }
  setPaint(part, color) {
    if (this.paint[part] === color) return;
    this.paint[part] = color;
    this._changed({ paint: part });
  }
}
