import { COOK } from '../config.js';

// Everything about serving customers that is worth tuning.
export const SERVICE = {
  // Who may come. Kinds the models do not know are skipped, so any part of the list works.
  guests: ['cat', 'shiba', 'rabbit', 'capybara', 'penguin', 'pig', 'sheep', 'koala'],
  walk: 0.9, leave: 0.5,             // m/s up to the glass and away from it again; faster and such short legs only blur
  flee: 2.2,                         // m/s of somebody who is running for it
  // What a hit takes off the 100 everybody comes with: by a closed cake, a filled piece, a bare
  // shell, and a closed cake that is burnt. Three closed ones are too much for anybody.
  harm: { whole: 34, piece: 20, shell: 17, burnt: 43 },
  loot: 0.8,                         // of the order's price: what somebody chased off leaves, less what they have paid
  hand: { happy: [0.05, 1.45], normal: [0.05, 1.45], upset: [0.1, 2.4] },   // seconds of an answer in which a paw is held out for the money
  wait: { first: 2, next: 3 },       // seconds nobody stands there
  bagHolds: 6,
  // What is ordered once `served` customers have been; the last line that applies counts.
  orders: [
    { served: 0, cakes: [1, 2], flavors: 1, bands: ['golden'] },
    { served: 2, cakes: [1, 3], flavors: 2, bands: ['light', 'golden', 'dark'] },
    { served: 5, cakes: [2, 4], flavors: 3, bands: ['light', 'golden', 'dark'] },
    { served: 9, cakes: [1, 6], flavors: 3, bands: ['light', 'golden', 'dark'] },
  ],
  // Doneness on the game's own scale. `tint` is the top crust as it comes out on the screen under
  // the lamp at 0.7, 1.0 and 1.35.
  bands: {
    light: { name: '香軟', from: 0.45, to: 0.85, tint: '#fab251' },
    golden: { name: '金黃', from: 0.85, to: 1.17, tint: '#de7433' },
    dark: { name: '酥脆', from: 1.17, to: 1.6, tint: '#94512a' },
  },
  // What lies below and above them, which nobody orders.
  spoilt: { raw: { name: '未熟', tint: '#f7eccb' }, burnt: { name: '烤焦', tint: '#2a1a14' } },
  judge: {
    // The wrong flavour alone has to end below `half`, and a burnt cake below `full`.
    flavor: 0.51, doneness: 0.31, amount: 0.18,
    pure: 0.92,                      // share of the wanted filling that counts as all of it
    fade: 0.4,                       // doneness outside the band at which nothing is left
    raw: 0.4, burnt: COOK.burntAt,
    ml: [4, 25, 170, 340],           // too little | enough .. enough | far too much
    much: 0.35,                      // what a cake with far too much filling keeps for its amount
    open: 0.25,                      // a piece that is not a closed cake
  },
  pay: { tip: 90, full: 70, half: 50, tipRate: 0.3, claim: 0.5 },
};
