import { FLAVORS, GRILL } from './config.js';

// Shared world-space layout (metres). X = vendor's right, Y = up, +Z = vendor side,
// -Z = customer side. Everything the stall builders and the game both need to agree on.
const [gx, gy, gz] = GRILL.center;

export const LAYOUT = {
  // Stainless worktop of the cart. `y` is the top surface.
  counter: { y: 0.8, xMin: -0.9, xMax: 0.85, zMin: -0.425, zMax: 0.425, thick: 0.03 },
  // The grill body stands on the worktop; its plate top is at gy.
  grill: {
    center: [gx, gy, gz],
    xMin: gx - GRILL.bodyW / 2, xMax: gx + GRILL.bodyW / 2,
    zMin: gz - GRILL.bodyD / 2, zMax: gz + GRILL.bodyD / 2 + 0.06, // sloped control panel sticks out toward the vendor
  },
  // 1/6-size food pans (index = flavour index) left of the grill: two columns by three rows, and
  // beside them one more column for the flavours that have to be bought.
  pans: {
    w: 0.158, d: 0.172, h: 0.1, rimY: 0.9,
    centers: [
      [-0.79, -0.05], [-0.62, -0.05],
      [-0.79, 0.13], [-0.62, 0.13],
      [-0.79, 0.31], [-0.62, 0.31],
      [-0.44, -0.23], [-0.44, -0.05], [-0.44, 0.13], [-0.44, 0.31],
    ],
  },
  // Where the gas hose crosses the worktop on its way to the grill: behind the six pans, and out
  // between the first two of the column beside them.
  hose: { zIn: -0.1605, zOut: -0.14 },
  // Counter-top spots where the hand tools rest (the game builds the tools themselves).
  rests: {
    batter: [0.555, 0.8, 0.305],
    oil: [0.69, 0.8, 0.335],
    pick: [0.71, 0.8, 0.14],
    spoon: [-0.705, 0.905, 0.13],
  },
  // Finished cakes are laid on this tray (top surface at center.y); the game places the cakes.
  tray: { center: [0.52, 0.845, -0.17], w: 0.5, d: 0.42, nx: 6, nz: 5, pitch: 0.078 },
  // Cutting board in front of the vendor (center.y is its top surface) and the knife lying beside it.
  board: { center: [0.235, 0.822, 0.285], w: 0.28, d: 0.2, thick: 0.022 },
  knife: [0.418, 0.8, 0.285],
  // Spice jars in a row in front of the tray, in the order of the shop's list.
  spices: { x: [0.281, 0.329, 0.377, 0.425], z: 0.088, r: 0.0175, h: 0.066 },
  // Heat lamp hangs over the tray; nothing solid may sit lower than clearY above the tray
  // or between the tray and the grill, because cakes fly across in an arc.
  lamp: { pos: [0.52, 1.38, -0.17], clearY: 1.22 },
  // Glass sneeze guard along the customer edge; `far` is where its outer side ends, rail included.
  guard: { z: -0.41, yTop: 1.18, far: -0.426 },
  // Where a customer comes along the stall from the street, and where they stand at the glass. A
  // stout one keeps a little further back (see src/service/customer.js).
  customer: { x: 0.2, z: -0.64, street: { x: -4.6, z: -0.84 } },
  // Raised wooden walk along the customer side; `y` is its top. Steps of `tread` go down at xMin.
  platform: { y: 0.61, xMin: -1.75, xMax: 1.8, zMin: -1.05, zMax: -0.5, risers: 3, tread: 0.27 },
  // Across the street a pavement `h` high begins at `z`.
  kerb: { z: -3, h: 0.14 },
  // The bag stands open between grill and tray; change is given over the coin tray.
  bag: { at: [0.185, 0.8, -0.15], w: 0.134, d: 0.084, h: 0.138, yaw: -0.1 },
  coins: [0.075, 0.803, -0.315],
  canopy: { underside: 2.12, postX: [-0.9, 0.85], postZ: [-0.425, 0.425] },
  camera: { ceiling: 2.02 },
};

// Middle and size of the tubs that are out when the player has the flavours in `owned`: the whole
// extra column once there is one of it.
export function tubsArea(owned) {
  const { centers, w, d } = LAYOUT.pans, more = owned.some((f) => f.buy), out = centers.filter((_, i) => more || !FLAVORS[i].buy);
  const [[x, across], [z, deep]] = [0, 1].map((k) => { const v = out.map((c) => c[k]), lo = Math.min(...v), hi = Math.max(...v); return [(lo + hi) / 2, hi - lo]; });
  return { x, z, w: across + w, d: deep + d };
}
