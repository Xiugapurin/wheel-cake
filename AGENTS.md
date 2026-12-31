# Working on this repo

Notes for coding agents (and humans) who change the game and need to check their change actually works. Read `README.md` first for what the game is and how it plays.

## Setup

- Node.js 20+, then `npm ci`.
- The Playwright scripts launch the installed **Google Chrome** (`channel: 'chrome'`), not Playwright's bundled Chromium, so Chrome must be installed. They pass `--use-angle=metal`, which is macOS-only; on Linux/Windows remove that flag from the `chromium.launch` call (WebGL2 with a real GPU is still required: the batter and filling simulations run on the GPU).
- `scripts/record.mjs` also needs `ffmpeg` on `PATH`.

## Build and serve

```bash
npm run build                                          # → dist/
npx vite preview --host 127.0.0.1 --port 5183 --strictPort   # serves dist/ (keep running)
```

`npm run dev` serves the sources with live reload on the same port. `npm start` builds and opens a browser; use it for playing, not from automation. Every script defaults to `http://127.0.0.1:5183/`; set `URL=...` to point one elsewhere. Rebuild after every source change before running a script against `preview` — it serves `dist/`, not `src/`.

Every push to `main` builds the game and publishes it to https://xiugapurin.github.io/wheel-cake/ (`.github/workflows/pages.yml`). The site lives in a subfolder, so asset URLs must stay relative to `import.meta.env.BASE_URL`.

## Verifying a change

All scripts drive the game through real mouse and keyboard input and write screenshots under `shots/` (git-ignored). `ui.mjs`, `phone.mjs`, `play.mjs`, `cut.mjs`, `serve.mjs`, `throw.mjs`, `doneness.mjs`, `shop.mjs`, `aim.mjs` and `scoop.mjs` exit non-zero when a check fails or the page logged an error; every script prints a last line `console errors: 0` or the errors it saw, and `scoop.mjs` reports `poses with clipping: N`, which should be 0 and counts its other failed checks too. Look at the screenshots too: most of what matters here is visual, and a passing script only covers what it checked.

| Script | What it checks | Run |
|---|---|---|
| `scripts/ui.mjs` | view keys, hover cursor on every clickable kind, the bottom prompt bar in every state, the scoop badge, what a click on a crowded plate takes, where shed filling comes to rest, tubs that are not bought and one that is | `node scripts/ui.mjs` |
| `scripts/phone.mjs` | the phone version, with touches only: `shapes` (download size; every view and button fits twelve screen shapes), `heads` (every animal in every mood behind the 客人 tab on three screens: the whole head in view, the face clear of rail, order and speech), `upright` and `sideways` (oiling, pouring, scooping, closing, plating, cutting, eating, clearing, pinching and turning the phone, then serving a customer) | `node scripts/phone.mjs` (`ONLY=upright,sideways` to pick parts; `SHOTS=1` saves every view of `shapes`) |
| `scripts/play.mjs` | bakes end to end, in parts that each start from a fresh page: `cakes` (one stroke of filling, a dab, stuffed with four flavours), `pieces` (an open shell, a bare shell, filling alone and two filled shells joined, to the plate, the board and the knife), `thin` (shells of a few millimetres under far too much filling), `joins` (a filled lid coming down, a shell put under loose filling), `bought` (the flavours from the shop, bought while playing and taken all the way to the knife) | `node scripts/play.mjs` (`ONLY=thin,joins` to pick parts, which can run side by side) |
| `scripts/aim.mjs` | the pot's aiming cross: pointer, cross, stream and landed batter agree within 2 mm from several views and in a drag | `node scripts/aim.mjs` (`ONLY=spots,heaps`; parts: spots, drag, ride, heaps, pot) |
| `scripts/cut.mjs` | cutting cakes on the board; ooze follows doneness (raw > done > over-done); the knife returns clear of the halves; the cut sound matches the crust; the ooze is heard only while something runs out, for two seconds at most; a cake burnt right through falls to ash (`ash`); every other kind of piece through plate, board and knife | `node scripts/cut.mjs` (`ONLY=raw,done,over,sound,ash` to pick cases, `ONLY=pieces` for the kinds of piece, `ONLY=fit` for filling against crust and plate over a sweep of shells and amounts, `BAKE=1` adds a normally baked cake) |
| `scripts/shop.mjs` | the shop: `buy` (prices, not enough coins, trying on, what is left after a reload), `colors` (every look for sale changes its own part of the picture and nothing else, can be told from the others, and moves if it should; one screenshot each), `spices` (the jars in hand, sprinkling, and the spice following a cake to the board and into both halves), `crowd` (30 sprinkled cakes against 30 plain ones), `phone` (all of it by touch) | `node scripts/shop.mjs` (`ONLY=buy,colors` to pick parts, which can run side by side) |
| `scripts/settings.mjs` | the settings: `codec` (passwords by themselves, no browser, under a second: known ones still mean the same, round trips, every wrong letter and swap refused, every one of the goods has its place), `save` (a password made in one browser typed into another, everything that is refused, cancelling, old saves), `sound` (what each slider does at the gain nodes, muting, after a reload), `phone` (button and window on seven screens, by finger) | `node scripts/settings.mjs` (`ONLY=codec,save` to pick parts, which can run side by side) |
| `scripts/scoop.mjs` | spoon strokes, tub corners and camera angles, ray-tested against the scene for interpenetration, with every flavour bought (`ROWS=6` leaves the shop's four away); `column` goes round the tubs beside the grill; how much a stroke brings up, shedding, and tubs recovering; `enter` follows on every frame how filling gets onto the spoon: from inside the tub, over the leading edge, never through the air or upward by itself, no higher than its volume can stand, and inside the tub's walls; `over` sweeps the spoon across a grill covered in heaps and spilled filling and puts it away from there | `node scripts/scoop.mjs` (`ONLY=amount,enter,over` skips the slow ray tests; `FLAVORS=custard,taro` narrows `enter`; `ONLY=grid CAMS=front,left` and `CAMS=right,low-back` run `grid` in two halves) |
| `scripts/serve.mjs` | customers: `choices` (what a click on a cake or the bag offers, a full bag, pouring it back, clearing the tray around it), `glass` (every animal in every mood from the street and back, stepped without drawing, about two minutes: nothing goes through the pane, also with the head turned as far as it goes, no paw, bag or coin into a head or belly, the bag stays between the paws, feet do not slide; `KINDS=cat,pig` picks animals), `heads` (as in `phone.mjs`, in the view the game starts with), `sales` (each way a sale can end, also with too little money, between customers, with open and mixed cakes, with cakes nobody asked for; everything customers say fits its balloon) | `node scripts/serve.mjs` (`ONLY=choices,glass` to pick parts, which can run side by side) |
| `scripts/throw.mjs` | throwing a cake at a customer: `fillings` (each of the 14 kinds hits, is heard, said and taken differently, and leaves nothing behind in memory), `states` (customers coming in, with their paws full, judging and leaving; a miss; nobody there), `back` (every way of putting it back, key 5), `chase` (throwing until their health is gone: what each kind takes off, that it takes three closed cakes, when the bar shows, the drop and the exact coins; the odd moments, stepped: on the steps, with the bag on its way, with money in a paw, at the end of the street, hit again while running; three lots of coins at once; then for every animal, frame by frame, purse, bag, coins and body against glass, stall and each other, the coins that fly off them against all of that, the ground and every limb, and the running feet against the ground; the bar clear of face, order, balloon and buttons on five screens; and how many of the flying coins can be seen on three, and what they cost; `KINDS` as below), `path` (stepped without drawing, about two minutes: the cake against every solid part of the stall on every frame, from the usual view and from low, side and top ones, the animals and all that flies about against the glass, crusts against arms, and misses against the ground they should end on; `KINDS=cat,pig` picks animals), `phone` (all of it by touch, upright and sideways, and the view following someone who leaves) | `node scripts/throw.mjs` (`ONLY=path,phone` to pick parts, which can run side by side) |
| `scripts/strip.mjs` | one picture of consecutive moments of a throw, stepped by hand so that none is missed (screenshots only; needs `ffmpeg`): any cake, animal and view, waiting, coming or leaving, the last cake somebody can take (`CHASE=1`), with the bag in their paws (`BAG=1`), a miss (`AT`), put back (`BACK=1`), by finger (`TOUCH=1`) | `KIND=lobster,taro ANIMAL=penguin node scripts/strip.mjs` (all options at the top of the file) |
| `scripts/doneness.mjs` | the gauge and the word at a cup: `judge` (on both sides of every threshold, for batter, shells and closed cakes, gauge, word and customer agree), `sold` (a cake of each level from its cup to a customer), `screens` (computer, phone upright and sideways, every cup full: each bead in sight and in the colour of its level, the word clear of cups and buttons), `touch` (what a tap on a cup does with an empty hand and with each tool) | `node scripts/doneness.mjs` (`ONLY=judge,touch` to pick parts, which can run side by side) |
| `scripts/customers.mjs` | the animal models by themselves, without the game's movements (screenshots only; needs the dev server) | `node scripts/customers.mjs shots/customers cat,shiba moods` |
| `scripts/pour.mjs` | batter spread, overfill, pouring between cups (screenshots only) | `node scripts/pour.mjs` |
| `scripts/cam.mjs` | dragging sweeps the camera top-down ↔ side (screenshots only) | `node scripts/cam.mjs` |
| `scripts/shot.mjs` | one PNG per camera view `az,elDeg,dist` | `node scripts/shot.mjs shots/x 0,40,0.6` |
| `scripts/perf.mjs` | frames drawn/s, GPU utilisation, main-thread time, idle vs. batter cooking | `HEADED=1 node scripts/perf.mjs http://127.0.0.1:5183/` |
| `scripts/fps.mjs` | uncapped frame rate per URL query | `node scripts/fps.mjs "ratio=1.5" "ratio=2"` |
| `scripts/record.mjs` | ~85 s gameplay video | `node scripts/record.mjs shots/video/gameplay.mp4` |

`scripts/measure.mjs` holds the geometry and smoothness measurements that `play.mjs`, `cut.mjs` and `scoop.mjs` share, and `choose()`, which clicks one of the choices at a cake or the bag. `play.mjs` uses it to follow every portion of filling, frame by frame, whenever the spoon is emptied or a lid comes down.

Baseline for most gameplay changes: `ui.mjs`, `phone.mjs`, `play.mjs`, `cut.mjs` and `serve.mjs` pass with no console errors. Add `throw.mjs` when touching the animals, how they move or anything in `src/throw/`, `doneness.mjs` when touching the grill, the steam, baking or how customers judge, `aim.mjs` when touching the pot, the batter or the grill, and `scoop.mjs` when touching the spoon, `clearance.js` or anything on the counter.

Headless Chrome paces `requestAnimationFrame` irregularly and stalls after a frame that draws nothing. Frame-rate and video measurements are only meaningful headed on a real display (`perf.mjs` with `HEADED=1`, `record.mjs`). When a timing-sensitive check fails, find out what the screen actually showed rather than widening a wait.

## Hooks for scripts

- `window.__ready` — true once textures are loaded and shaders compiled.
- `window.__game` — the `Game` instance (`tool`, cup state, `spoon`, …).
- `window.__dbg` — `scene`, `camera`, `rig`, `renderer`, `composer`, `stall`, `grill`, `batter`, `cutting`, `fps`, `idle`, `jobStats` and `skinStats` (longest single slices of filling and cutting work, in ms), `THREE`, and `spawnCake(opts)` to place a finished cake, or any part of one, without baking it (options in `src/cutting.js`); `service` (`snapshot()`, `pace` to make customers quicker, `pause = 1e9` while nobody is there to keep them away) and `setOrder({ lines: [{ flavor: 'redbean', n: 2 }], band: 'golden', kind: 'cat' })`, which changes the order being waited for or fixes the next one and brings that customer at once; `judge(order, cakes)`, what a customer would say to these cakes.

URL parameters:

| Param | Effect |
|---|---|
| `shot` | keeps the drawing buffer for screenshots and pins the resolution |
| `ratio=N` | fixed pixel ratio |
| `fps=N` | frame cap (default 60; `0` = uncapped and no idle throttling) |
| `q=low` | pixel ratio ≤ 1, no ambient occlusion |
| `q=phone` | what a phone gets, on a computer: half-size pictures, smaller shadow map, no ambient occlusion (`q=high` gives a phone the full set) |
| `noao`, `ao=N` | disable ambient occlusion / set its resolution scale (default 0.5) |
| `nosmaa`, `msaa=N` | disable SMAA / set MSAA samples |
| `tm=aces\|agx\|neutral` | tone mapping |

To start with things already bought, set the save (format in `src/shop/store.js`) before the page loads; `withTubs` in `scripts/measure.mjs` does it for all fillings.

## Conventions

- Sheet metal and cloth that can be repainted goes through `coat` or `dye` in `src/shop/paint.js`; a material shared with anything else needs its own clone first. Ids in `src/shop/catalog.js` are what players have saved and never change. A look nobody should be sold any more gets `retired`, never deletion: whoever bought it keeps it.
- A password is the whole of a player's progress in 24 letters (`src/settings/password.js`), and people have them written down. The lists in `V1` and the order of the fields never change. New goods, or anything else worth keeping, need a version 2 beside it, with version 1 still read; `ONLY=codec node scripts/settings.mjs` fails while something in the catalogue has no place.
- Every sound goes through `sound.master`, the volume of the effects, unless it is heard all the time whatever the player does: then its loop belongs in `BACKGROUND` in `src/audio.js`.
- Gradients, moving colours, wood, stone and hammered metal are finishes in `src/shop/finish.js`, one shader branch per `kind`; a new look of an existing kind is a line in the catalogue. They work from positions in metres, not texture coordinates, so they fit any part.
- Work longer than a few milliseconds (filling skins, cut faces) is a generator queued through `src/core/jobs.js`, so it is spread over frames; do the same with anything new of that size. What nobody is waiting for goes through `enqueueIdle`, behind everything else: a cut runs the whole ordinary queue at once.
- A filling is described in one place each: colours in `src/config.js`, loose pieces, relief and stretch in `src/filling/look.js`, flow in `src/ooze.js`, the slope a dug tub holds in `src/spoon.js`, its tub's place in `src/layout.js`. A tub that is not bought is an invisible group; three's raycaster ignores visibility, so anything that looks through `game.pans` has to check it.
- Everything visible is procedural geometry. Textures, HDRIs and sounds must be CC0 (or self-made); add each new file with its source URL, author and licence to `public/assets/ASSETS.md`. Store textures as WebP (settings in `ASSETS.md`): every player downloads them before the game starts. After adding, changing or removing textures run `npm run manifest` to regenerate `src/assets-manifest.json` and `npm run small` (needs `cwebp`) for the half-size copies phones load from `public/assets/small/`.
- Comments explain only a non-obvious *why* (a hidden constraint, an invariant, a counter-intuitive choice). No comments that restate the code, narrate history ("used to", "changed to") or cite who asked for something.
- A phone or tablet (`pointer: coarse`) runs the same game through `src/touch/`. Anything new that is done with a key or by hovering needs a button there, and new input goes through `Game._press`, `_click` or `_use` so that both work.
- In-game text is Traditional Chinese (Taiwan). The cake is 紅豆餅 everywhere in the game.
- An animal's arm is a `SkinnedMesh` on three joints, and elbow and hand hold no mesh. Read its vertices with `eachVertex` in `src/service/hull.js`: the position attribute alone is an arm hanging straight down. Arms are moved by where the paw has to be (`src/service/arms.js`), feet by where they stand (`src/service/gait.js`, with a second way of stepping for running, in which both feet are off the ground most of the time); neither is posed by joint angles.
- What sticks to an animal is looked up by direction from the middle of its head or torso (`skins` in `src/customers/animals.js`, `Skin` in `src/throw/skin.js`), which works because both are regular grids round a middle. A species whose head is not would need another way.
- Being hit is added on top of whatever a customer is doing (`flinch` in `customer.js`, curves in `src/service/reactions.js`) and changes neither `state` nor the order nor what is paid, until `health` is gone: then `rout` is `'due'`, and `'on'` once they drop everything, which waits until nothing is half done (`_canDrop` in `src/service/index.js`). What a hit takes off is `harm` in `config.js`; a script that throws many cakes at one customer sets `service.health = 100` in between. A new kind of hit is a recipe in `src/throw/effects.js`, a reaction, a list of cries in `speech.js` and a case in `hitKind`.
- Whatever a hit makes is made when it happens and disposed of when it is over; `throw.mjs` counts geometries. Things that a recipe moves by itself go through `behindGlass`, everything else through `Bits`, which keeps it out of the glass, heads and arms.
- Customers come one at a time and wait for as long as it takes: no timers and no way to lose. The purse stops at zero.
- What the player is told about doneness and what customers think of it come from the same numbers, `bands`, `spoilt` and `judge` in `src/service/config.js`; never write a threshold anywhere else.
- A colour that has to match one in the page (a swatch, a tag) goes through `beforeToneMapping` in `src/core/tone.js` before a shader puts it out.
- Sizes and positions shared between modules live in `src/layout.js` and `src/config.js`; don't duplicate the numbers.
