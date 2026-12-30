const KEY = 'wheel-cake';
const EMPTY = { v: 1, coins: 0, owned: [], paint: {} };

// The player's purse and what they have bought, kept in the browser. Listeners are called after
// every change with what changed: { coins } | { bought } | { paint }.
export class Store {
  constructor() {
    this.listeners = new Set();
    let saved = null;
    // Private windows may refuse storage altogether; the game then simply forgets on reload.
    try { saved = JSON.parse(localStorage.getItem(KEY)); } catch { /* nothing usable */ }
    const ok = saved?.v === EMPTY.v ? saved : EMPTY;
    this.coins = Number.isFinite(ok.coins) ? Math.max(0, Math.round(ok.coins)) : 0;
    this.owned = new Set(Array.isArray(ok.owned) ? ok.owned : []);
    this.paint = { ...ok.paint };       // part -> colour id
  }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  _changed(what) {
    try { localStorage.setItem(KEY, JSON.stringify({ v: EMPTY.v, coins: this.coins, owned: [...this.owned], paint: this.paint })); } catch { /* see above */ }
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
