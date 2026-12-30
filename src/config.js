// All lengths in metres. Cup size, depth and pitch follow docs/reference.md; the plate is a
// 12-cup (4 x 3) version of the same grill.
export const GRILL = {
  rows: 3,            // holes along Z
  cols: 4,            // holes along X
  holeR: 0.034,
  holeFloorR: 0.031,  // cups taper slightly toward the floor
  holeDepth: 0.015,
  pitchX: 0.082,
  pitchZ: 0.088,
  plateW: 0.35,
  plateD: 0.28,
  slab: 0.008,
  bodyW: 0.37, bodyD: 0.30, bodyH: 0.225, feet: 0.015,
  // Plate-top centre in world space; the stall is built around this point.
  center: [-0.12, 1.04, 0.12],
};

export const COOK = {
  secondsToGolden: 48,   // time for doneness to reach 1.0
  setAt: 0.22,           // doneness at which a shell is firm enough to lift
  burntAt: 1.7,
  pourSeconds: 1.3,      // hold time to fill a hole
};

// The index of a flavour is the index of its tub. `vein` runs through a filling in streaks of its
// own colour, `width` the share of the surface they take up; `buy` is the shop item that unlocks it.
export const FLAVORS = [
  { id: 'redbean', name: '紅豆', color: '#4f2320', sheen: '#7a2e28', rough: 0.42, bump: 'chunky', chunk: 1.0 },
  { id: 'custard', name: '奶油', color: '#f2d77a', sheen: '#fff0a8', rough: 0.22, bump: 'smooth', chunk: 0.15 },
  { id: 'taro', name: '芋頭', color: '#a892b0', sheen: '#c9b4d6', rough: 0.6, bump: 'fine', chunk: 0.5 },
  { id: 'peanut', name: '花生', color: '#c49a5a', sheen: '#e0c084', rough: 0.75, bump: 'chunky', chunk: 0.7 },
  { id: 'radish', name: '菜脯', color: '#9a6b2e', sheen: '#e0b15a', rough: 0.55, bump: 'chunky', chunk: 0.9 },
  { id: 'chocolate', name: '巧克力', color: '#3a2218', sheen: '#6b3a22', rough: 0.18, bump: 'smooth', chunk: 0.1 },
  { id: 'bubbletea', name: '珍奶', color: '#c79c78', sheen: '#e8cba6', rough: 0.2, bump: 'smooth', chunk: 0.15, vein: { color: '#8a5530', width: 0.045 }, buy: 'flavor:bubbletea' },
  { id: 'oreo', name: 'OREO', color: '#f3eee6', sheen: '#ffffff', rough: 0.42, bump: 'smooth', chunk: 0.4, vein: { color: '#948e8c', width: 0.028 }, buy: 'flavor:oreo' },
  { id: 'cheesepotato', name: '起司薯泥', color: '#fae6a6', sheen: '#fff3c4', rough: 0.6, bump: 'fine', chunk: 0.5, vein: { color: '#ee8a10', width: 0.06 }, buy: 'flavor:cheesepotato' },
  { id: 'lobster', name: '龍蝦沙拉', color: '#f5c0a6', sheen: '#ffe6d6', rough: 0.25, bump: 'smooth', chunk: 0.55, vein: { color: '#ec8a62', width: 0.03 }, buy: 'flavor:lobster' },
];
// The fillings the player can use, given what has been bought.
export const flavorsOwned = (store) => FLAVORS.filter((f) => !f.buy || store.has(f.buy));

export function holePositions() {
  const { rows, cols, pitchX, pitchZ } = GRILL;
  const out = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    out.push({ row: r, col: c, x: (c - (cols - 1) / 2) * pitchX, z: (r - (rows - 1) / 2) * pitchZ });
  }
  return out;
}
