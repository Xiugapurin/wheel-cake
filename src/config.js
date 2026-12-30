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

export const FLAVORS = [
  { id: 'redbean', name: '紅豆', color: '#4f2320', sheen: '#7a2e28', rough: 0.42, bump: 'chunky', chunk: 1.0 },
  { id: 'custard', name: '奶油', color: '#f2d77a', sheen: '#fff0a8', rough: 0.22, bump: 'smooth', chunk: 0.15 },
  { id: 'taro', name: '芋頭', color: '#a892b0', sheen: '#c9b4d6', rough: 0.6, bump: 'fine', chunk: 0.5 },
  { id: 'peanut', name: '花生', color: '#c49a5a', sheen: '#e0c084', rough: 0.75, bump: 'chunky', chunk: 0.7 },
  { id: 'radish', name: '菜脯', color: '#9a6b2e', sheen: '#e0b15a', rough: 0.55, bump: 'chunky', chunk: 0.9 },
  { id: 'chocolate', name: '巧克力', color: '#3a2218', sheen: '#6b3a22', rough: 0.18, bump: 'smooth', chunk: 0.1 },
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
