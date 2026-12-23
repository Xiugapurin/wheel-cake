// What a cake sounds like under the knife. Shells crisp as they brown, so the crust class
// follows doneness (1 = golden, 1.7 = burnt); filling adds a wet layer of its own.
export const CRUSTS = [
  { id: 'raw', below: 0.5, crack: 0 },
  { id: 'soft', below: 0.85, crack: 0 },
  { id: 'golden', below: 1.2, crack: 0.3 },
  { id: 'crusty', below: 1.55, crack: 0.75 },
  { id: 'charred', below: Infinity, crack: 1 },
];
const HALF_WET = 60;               // ml of filling at which the wet layer is at half level

// shells: [{ done, fill }], none, one or two; returns the crust class (null without shells),
// how hard the crust cracks when the blade presses in, and the level of the wet layer (0..1).
export function cutTexture({ shells = [], fillingMl = 0 } = {}) {
  const wet = fillingMl > 0 ? fillingMl / (fillingMl + HALF_WET) : 0;
  if (!shells.length) return { crust: null, crack: 0, wet: wet && Math.max(0.6, wet) };
  const mass = shells.reduce((a, s) => a + s.fill, 0) || 1;
  const mean = shells.reduce((a, s) => a + s.done * s.fill, 0) / mass;
  // The crisper side is the one that is heard.
  const done = (mean + Math.max(...shells.map((s) => s.done))) / 2;
  const c = CRUSTS.find((k) => done < k.below);
  return { crust: c.id, crack: c.crack, wet };
}
