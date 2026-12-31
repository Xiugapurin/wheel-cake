// The player's progress as 24 letters that can be written down and typed in anywhere. Everything is
// in the letters themselves: nothing is looked up, and whoever knows this file can make any of them.

// None that is easily taken for another: no 0 and O, no 1 and I.
const LETTERS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export const LENGTH = 24;

// What each bit of a password of version 1 stands for. Passwords out there were made with these
// lists, so they never change, not even their order. New goods need a version of their own.
const words = (text) => text.split(' ');
export const V1 = {
  goods: words('flavor:bubbletea flavor:oreo flavor:cheesepotato flavor:lobster spice:chili spice:pepper spice:sesame spice:cilantro'),
  looks: {
    grill: words('original sunset aurora copper marble beetle red blue green cream mustard'),
    pot: words('original peach galaxy enamel celadon pearl white navy sky tomato mint'),
    rack: words('original ocean neon walnut carbon terrazzo teal ochre brick haze ivory'),
    lamp: words('original candy rainbow brass titanium teak bottle red black butter pink'),
    awning: words('original rainbow dusk neon satin tartan green blue orange yellow purple'),
  },
};
const PARTS = Object.entries(V1.looks);
const paint = (part, color) => `paint:${part}:${color}`;
export const GOODS = [...V1.goods, ...PARTS.flatMap(([part, colors]) => colors.slice(1).map((c) => paint(part, c)))];

// Bits of each field, first to last; the checksum follows them.
const FIELDS = [['version', 4], ['coins', 20], ['served', 4], ['owned', GOODS.length], ['looks', 18]];
const SUM = 16n, DATA = BigInt(FIELDS.reduce((n, [, bits]) => n + bits, 0));
const ones = (bits) => (1n << BigInt(bits)) - 1n;
export const MOST = { coins: Number(ones(20)), served: Number(ones(4)) };

// CRC-16/CCITT over the data bits.
function checksum(data) {
  let c = 0xffff;
  for (let i = DATA - 1n; i >= 0n; i--) { const flip = Number((data >> i) & 1n) ^ (c >> 15); c = ((c << 1) & 0xffff) ^ (flip ? 0x1021 : 0); }
  return BigInt(c);
}
// Spreads the checksum over all letters, so that one coin more does not look like nearly the same password.
const veil = (sum) => (sum * 0x9e3779b97f4a7c15f39cc0605cedc835n) & ones(DATA);

// { coins, served, owned: ids, paint: part -> colour } as groups of four letters. What does not fit
// is written as the most that does.
export function toPassword({ coins, served, owned, paint: worn }) {
  const has = new Set(owned), values = {
    version: 1, coins: Math.min(coins, MOST.coins), served: Math.min(served, MOST.served),
    owned: GOODS.reduce((n, id, i) => (has.has(id) ? n | (1n << BigInt(i)) : n), 0n),
    looks: PARTS.reduce((n, [part, colors]) => n * colors.length + Math.max(0, colors.indexOf(worn[part])), 0),
  };
  const data = FIELDS.reduce((n, [name, bits]) => (n << BigInt(bits)) | BigInt(values[name]), 0n), sum = checksum(data);
  let rest = ((data ^ veil(sum)) << SUM) | sum, text = '';
  for (let i = 0; i < LENGTH; i++) { text = LETTERS[Number(rest & 31n)] + text; rest >>= 5n; }
  return text.match(/.{4}/g).join('-');
}

// The progress a password stands for, or { wrong } with 'letter', 'length' (and how many there
// are), 'sum', 'version' or 'value'. Spaces, dashes and small or full-width letters are all fine.
export function fromPassword(typed) {
  const text = typed.normalize('NFKC').toUpperCase().replace(/[\s\p{Pd}_.,]/gu, '');
  if ([...text].some((c) => !LETTERS.includes(c))) return { wrong: 'letter' };
  if (text.length !== LENGTH) return { wrong: 'length', length: text.length };
  const all = [...text].reduce((n, c) => (n << 5n) | BigInt(LETTERS.indexOf(c)), 0n), sum = all & ones(SUM);
  let data = (all >> SUM) ^ veil(sum);
  if (checksum(data) !== sum) return { wrong: 'sum' };
  const v = {};
  for (const [name, bits] of [...FIELDS].reverse()) { v[name] = data & ones(bits); data >>= BigInt(bits); }
  if (v.version !== 1n) return { wrong: 'version' };
  const owned = GOODS.filter((_, i) => (v.owned >> BigInt(i)) & 1n), worn = {};
  let looks = Number(v.looks);
  for (const [part, colors] of [...PARTS].reverse()) { const color = colors[looks % colors.length]; looks = Math.floor(looks / colors.length); if (color !== colors[0]) worn[part] = color; }
  if (looks || Object.entries(worn).some(([part, color]) => !owned.includes(paint(part, color)))) return { wrong: 'value' };
  return { coins: Number(v.coins), served: Number(v.served), owned, paint: worn };
}
