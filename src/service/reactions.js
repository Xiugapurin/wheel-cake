import * as THREE from 'three';

const { smoothstep, clamp } = THREE.MathUtils;
// 0 … 1 … 0 between two moments, and an oscillation that dies away from `from` on.
const pulse = (t, a, b) => (t > a && t < b ? Math.sin((t - a) / (b - a) * Math.PI) : 0);
const hold = (t, a, b, ease = 0.12) => smoothstep(t, a, a + ease) * (1 - smoothstep(t, b - ease, b));
const ring = (t, from, turns, fade) => (t > from ? Math.sin((t - from) * turns * Math.PI * 2) * Math.exp(-(t - from) * fade) : 0);
const leap = (t, a, b) => { const k = clamp((t - a) / (b - a), 0, 1); return 4 * k * (1 - k); };

// What a customer does about being hit, on top of whatever they are doing: how long it takes and
// what is added at time `t` since the hit. Radians and metres; `hop` lifts both feet, `shove` moves
// away from the stall, `push` tips the head away from it, `arms` is [raised by, to the front, wave].
// `glad` is the moment they notice that it tastes good.
export const REACTIONS = {
  // Shakes the beans off like a wet dog.
  redbean: { last: 1.9, glad: 1.45, at: (t) => { const k = hold(t, 0.35, 1.35, 0.2); return { look: 0.42 * Math.sin(t * 25) * k, tilt: 0.1 * Math.sin(t * 25 + 1.2) * k, sway: 0.05 * Math.sin(t * 25 + 2) * k, arms: [0.5, 0, 0.25 * Math.sin(t * 25), k] }; } },
  // Stands there while it runs down, then has a taste.
  custard: { last: 2.4, glad: 1.35, at: (t) => ({ nod: 0.1 * hold(t, 0.4, 1.2, 0.3) + 0.09 * pulse(t, 1.4, 1.75) + 0.09 * pulse(t, 1.8, 2.15), tilt: 0.12 * hold(t, 1.3, 2.3, 0.25), arms: [1.15, 0.1, 0, hold(t, 0.1, 1.25, 0.25)] }) },
  // The cake holds fast; the head is dragged after it and springs back.
  taro: { last: 2.1, glad: 1.75, at: (t) => ({ nod: -0.12 * hold(t, 0.35, 0.95, 0.15) + 0.2 * ring(t, 0.98, 3.4, 4), tilt: 0.14 * ring(t, 0.98, 2.6, 3.4), sway: 0.05 * Math.sin(t * 30) * hold(t, 0.45, 0.98, 0.2), arms: [1.5, 0.45, 0.12 * Math.sin(t * 30), hold(t, 0.3, 1.05, 0.15)] }) },
  // Ah … ah … tchoo, twice.
  peanut: { last: 2.3, at: (t) => { const ah = smoothstep(t, 0.4, 0.85) * (t < 0.92 ? 1 : 0) + smoothstep(t, 1.2, 1.5) * (t < 1.56 ? 1 : 0), choo = Math.max(pulse(t, 0.92, 1.22), pulse(t, 1.56, 1.9)); return { nod: -0.3 * ah + 0.2 * choo, lean: -0.06 * ah, hop: 0.05 * Math.max(leap(t, 0.92, 1.14), leap(t, 1.56, 1.78)), shove: 0.05 * choo, tilt: 0.03 * Math.sin(t * 22) * ah, arms: [0.9 + 0.9 * choo, 0, 0, Math.max(ah * 0.6, choo)] }; } },
  // Puckers up: a shiver from the feet to the ears.
  radish: { last: 1.8, at: (t) => { const k = hold(t, 0.4, 1.4, 0.25); return { twist: 0.06 * Math.sin(t * 48) * k, tilt: 0.05 * Math.sin(t * 44) * k, squash: 0.05 * k, nod: -0.06 * k, hop: 0.035 * leap(t, 1.42, 1.62), arms: [0.35, 0.2, 0.08 * Math.sin(t * 48), k] }; } },
  // Slowly looks to one side and the other: is that me melting?
  chocolate: { last: 2.4, glad: 1.95, at: (t) => ({ look: 0.36 * (hold(t, 0.35, 1.0, 0.25) - hold(t, 1.0, 1.75, 0.25)), tilt: -0.1 * hold(t, 0.4, 1.0, 0.2) + 0.1 * hold(t, 1.05, 1.75, 0.2), nod: 0.04 * hold(t, 0.5, 1.8, 0.3), arms: [0.8, 0.2, 0, hold(t, 0.3, 1.7, 0.3)] }) },
  // Bobs along with the pearls.
  bubbletea: { last: 2.3, glad: 1.2, at: (t) => { const n = [[0.36, 0.74, 0.075], [0.78, 1.1, 0.055], [1.14, 1.42, 0.04], [1.46, 1.7, 0.025]], hop = n.reduce((a, [s, e, h]) => a + h * leap(t, s, e), 0), land = n.reduce((a, [, e]) => a + pulse(t, e - 0.02, e + 0.12), 0); return { hop, squash: 0.07 * land, tilt: 0.09 * Math.sin((t - 0.36) * 8.2) * hold(t, 0.36, 1.8, 0.15), arms: [0.7 + hop * 14, 0, 0, hold(t, 0.3, 1.8, 0.15)] }; } },
  // Leans back as it swells, and is blown over by the bang.
  oreo: { last: 2.4, glad: 2.0, at: (t) => { const grow = smoothstep(t, 0.15, 1.05) * (t < 1.1 ? 1 : 0); return { nod: -0.18 * grow - 0.2 * pulse(t, 1.1, 1.4), lean: -0.07 * grow, hop: 0.07 * leap(t, 1.1, 1.36), shove: 0.05 * hold(t, 1.1, 1.9, 0.2), tilt: 0.1 * ring(t, 1.36, 1.7, 1.8), arms: [1 + 0.6 * grow, 0, 0.1 * Math.sin(t * 34) * grow, hold(t, 0.2, 1.7, 0.2)] }; } },
  // Is hit again every time the cake comes back on its string.
  cheesepotato: { last: 2.6, glad: 2.15, at: (t) => { const bonk = [0.86, 1.5, 1.94].reduce((a, s, i) => a + pulse(t, s, s + 0.3) * (1 - i * 0.28), 0); return { push: 0.26 * bonk, hop: 0.045 * (leap(t, 0.86, 1.06) + 0.7 * leap(t, 1.5, 1.68)), look: -0.16 * hold(t, 0.3, 0.84, 0.15) - 0.12 * hold(t, 1.16, 1.48, 0.12), arms: [1.2, 0, 0.3 * Math.sin(t * 15), hold(t, 0.25, 2.1, 0.2)] }; } },
  // Something has got hold of a nose, and has to be shaken off.
  lobster: { last: 2.4, at: (t) => { const k = hold(t, 0.35, 1.5, 0.15); return { look: 0.34 * Math.sin(t * 15) * k, tilt: 0.13 * Math.sin(t * 15 + 0.7) * k, nod: -0.08 * k, shove: 0.05 * hold(t, 0.08, 1.7, 0.3), hop: 0.055 * Math.max(leap(t, 0.4, 0.64), leap(t, 0.72, 0.96), leap(t, 1.04, 1.28)), arms: [1.75, 0, 0.45 * Math.sin(t * 27), k] }; } },
  // Sees stars: head and body go round and round.
  mixed: { last: 2.6, at: (t) => { const k = hold(t, 0.3, 2.35, 0.35), a = t * 6.6; return { nod: 0.13 * Math.cos(a) * k - 0.05 * k, tilt: 0.2 * Math.sin(a) * k, sway: 0.055 * Math.sin(a - 0.8) * k, lean: -0.03 * k, arms: [0.95, 0, 0.25 * Math.sin(a), k] }; } },
  // Bonk, and once more when it comes down.
  empty: { last: 1.7, at: (t) => ({ squash: 0.13 * pulse(t, 0, 0.22) + 0.11 * pulse(t, 0.78, 1.0), nod: 0.14 * ring(t, 0.02, 4.4, 5) + 0.1 * ring(t, 0.8, 4.4, 5), tilt: 0.1 * ring(t, 0.8, 2.6, 2.6), arms: [0.8, 0, 0, hold(t, 0.75, 1.3, 0.12)] }) },
  // Stock-still in the soot; then two coughs.
  burnt: { last: 2.4, at: (t) => { const cough = pulse(t, 1.0, 1.24) + pulse(t, 1.42, 1.72); return { nod: 0.17 * cough - 0.05 * hold(t, 0.8, 1.0, 0.1), lean: 0, hop: 0.022 * (leap(t, 1.0, 1.16) + leap(t, 1.42, 1.6)), squash: 0.04 * cough, arms: [0.55, 0.5, 0, 0.8 * hold(t, 0.95, 1.8, 0.12)] }; } },
  // Goes stiff with disgust under a pancake.
  raw: { last: 2.4, at: (t) => { const k = hold(t, 0.12, 1.45, 0.2), ugh = hold(t, 1.5, 2.1, 0.12); return { nod: -0.17 * k, lean: -0.05 * k, tilt: 0.03 * Math.sin(t * 40) * k + 0.1 * Math.sin(t * 21) * ugh, look: 0.2 * Math.sin(t * 21) * ugh, arms: [1.5, 0, 0.1 * Math.sin(t * 40), k] }; } },
};

const NONE = { hop: 0, shove: 0, push: 0, nod: 0, look: 0, tilt: 0, lean: 0, sway: 0, twist: 0, squash: 0, arms: null };
// Everybody is knocked back a little first, however they take it afterwards.
export function react(kind, t) {
  const r = REACTIONS[kind], o = { ...NONE, ...r.at(t) }, jolt = Math.max(0, t / 0.08 * Math.exp(1 - t / 0.08));
  o.push += 0.24 * jolt;
  o.hop += 0.042 * leap(t, 0.02, 0.26);
  o.shove += 0.075 * smoothstep(t, 0.01, 0.2) * (1 - smoothstep(t, r.last - 0.6, r.last));
  return o;
}
