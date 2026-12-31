import { CAKE_PRICE } from '../shop/catalog.js';
import { cakeDoneness } from '../cutting.js';
import { SERVICE } from './config.js';

const J = SERVICE.judge, P = SERVICE.pay;
const clamp01 = (x) => Math.min(1, Math.max(0, x));

export const orderSize = (order) => order.lines.reduce((n, l) => n + l.n, 0);
export const orderPrice = (order) => order.lines.reduce((sum, l) => sum + l.n * CAKE_PRICE[l.flavor], 0);

// An order: { lines: [{ flavor, n }], band }, from the flavour ids the player can make.
export function makeOrder(flavors, served, rnd = Math.random) {
  const stage = SERVICE.orders.findLast((s) => served >= s.served), int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const n = int(...stage.cakes), kinds = int(1, Math.min(stage.flavors, n, flavors.length)), left = [...flavors];
  const lines = Array.from({ length: kinds }, () => ({ flavor: left.splice(int(0, left.length - 1), 1)[0], n: 1 }));
  for (let k = kinds; k < n; k++) lines[int(0, kinds - 1)].n++;
  lines.sort((a, b) => b.n - a.n);
  return { lines, band: stage.bands[int(0, stage.bands.length - 1)] };
}

// What a customer can tell about a piece from the plate.
export function lookAt(cake) {
  const pile = cake.base.filling, shells = [cake.base, cake.lid].filter((s) => s?.isShell);
  return { closed: shells.length === 2, doneness: cakeDoneness(cake), shells: shells.map((s) => ({ done: s.done, fill: s.fill })), flavors: pile?.flavors ?? {}, ml: pile?.ml ?? 0 };
}

const bad = (done) => done < J.raw || done >= J.burnt;
function rate(cake, flavor, band) {
  const { from, to } = SERVICE.bands[band], d = cake.doneness, off = d < from ? d - from : d > to ? d - to : 0;
  const batter = cake.shells.reduce((a, s) => a + s.fill, 0), sound = cake.shells.reduce((a, s) => a + (bad(s.done) ? 0 : s.fill), 0);
  const [none, enough, most, far] = J.ml, ml = cake.ml;
  const marks = {
    flavor: ml > 1 ? clamp01((cake.flavors[flavor] ?? 0) / ml / J.pure) : 0,
    // A golden average of one raw and one burnt side is not a golden cake.
    doneness: batter && !bad(d) ? clamp01(1 - Math.abs(off) / J.fade) * sound / batter : 0,
    amount: ml < enough ? clamp01((ml - none) / (enough - none)) : 1 - (1 - J.much) * clamp01((ml - most) / (far - most)),
  };
  const sum = J.flavor * marks.flavor + J.doneness * marks.doneness + J.amount * marks.amount;
  return { ...marks, off, score: 100 * sum * (cake.closed ? 1 : J.open) };
}

// Hands every ordered cake the bagged one that suits it best over all, trying each subset of the
// bag once. Returns the pairs; `cake` is null where nothing is left.
function match(wanted, cakes, band) {
  const table = wanted.map((f) => cakes.map((c) => rate(c, f, band))), memo = new Map();
  const best = (i, used) => {
    if (i === wanted.length) return { sum: 0, pairs: [] };
    const key = i * 64 + used;
    if (memo.has(key)) return memo.get(key);
    const rest = best(i + 1, used);
    let top = { sum: rest.sum, pairs: [{ cake: null, mark: null }, ...rest.pairs] };
    cakes.forEach((cake, k) => {
      if (used >> k & 1) return;
      const r = best(i + 1, used | 1 << k), mark = table[i][k];
      // A useless cake is still a cake handed over.
      if (r.sum + mark.score + 1e-3 > top.sum) top = { sum: r.sum + mark.score + 1e-3, pairs: [{ cake, mark }, ...r.pairs] };
    });
    memo.set(key, top);
    return top;
  };
  return best(0, 0).pairs;
}

// A cake nobody would mind being given: closed, filled, and neither raw nor burnt.
const treat = (cake) => cake.closed && cake.ml > 1 && !cake.shells.some((s) => bad(s.done));

// Judges what is in the bag (a list of lookAt()) against the order: { score, mood, coins, notes },
// where `coins` is what changes hands and `notes` says why, as [what, count] for speak().
export function judge(order, cakes) {
  const wanted = order.lines.flatMap((l) => Array(l.n).fill(l.flavor)), n = wanted.length, pairs = match(wanted, cakes, order.band), got = pairs.filter((p) => p.cake);
  const missing = n - got.length, spare = cakes.filter((c) => !got.some((p) => p.cake === c)), treats = spare.filter(treat).length;
  let score = Math.round(pairs.reduce((a, p) => a + (p.mark?.score ?? 0), 0) / n);
  // Something on top makes anyone happy who got what they asked for, more or less.
  const gift = treats > 0 && score >= P.half;
  if (gift) score = Math.max(score, P.tip);

  const lost = [], note = (what, points, count) => { if (points / n >= 5) lost.push([points, what, count]); };
  const over = (list, f) => list.reduce((a, p) => a + 100 * f(p), 0);
  const closed = got.filter((p) => p.cake.closed), open = got.length - closed.length;
  note('missing', missing * 100, missing);
  note(open === got.length ? 'unmade' : 'open', open * 75, open);
  const plain = closed.filter((p) => p.cake.ml > 1);
  note('flavor', over(plain.filter((p) => p.mark.flavor < 0.5), (p) => J.flavor * (1 - p.mark.flavor)));
  note('mixed', over(plain.filter((p) => p.mark.flavor >= 0.5), (p) => J.flavor * (1 - p.mark.flavor)));
  note('empty', over(closed.filter((p) => p.cake.ml <= 1), () => J.flavor + J.amount));
  note('little', over(plain.filter((p) => p.cake.ml < J.ml[1]), (p) => J.amount * (1 - p.mark.amount)));
  note('much', over(plain.filter((p) => p.cake.ml > J.ml[2]), (p) => J.amount * (1 - p.mark.amount)));
  const crust = (test) => over(closed.filter(test), (p) => J.doneness * (1 - p.mark.doneness)), some = (p, f) => f(p.cake.doneness) || p.cake.shells.some((s) => f(s.done));
  const burnt = (p) => some(p, (d) => d >= J.burnt), raw = (p) => !burnt(p) && some(p, (d) => d < J.raw), fine = (p) => !burnt(p) && !raw(p);
  note('burnt', crust(burnt));
  note('raw', crust(raw));
  note('dark', crust((p) => fine(p) && p.mark.off > 0));
  note('light', crust((p) => fine(p) && p.mark.off < 0));
  lost.sort((a, b) => b[0] - a[0]);

  const price = orderPrice(order), mood = score >= P.tip ? 'happy' : score >= P.half ? 'normal' : 'upset';
  const coins = score >= P.tip ? Math.round(price * (1 + P.tipRate)) : score >= P.full ? price : score >= P.half ? Math.round(price / 2) : -Math.round(price * P.claim);
  const notes = gift ? [['extra', treats], ['thanks']] : mood !== 'happy' && lost.length ? lost.slice(0, 2).map(([, what, count]) => [what, count]) : [['perfect']];
  return { score, mood, price, coins, notes };
}
