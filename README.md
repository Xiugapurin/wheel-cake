# Wheel Cake Stall

A relaxing 3D browser game about baking wheel cakes at a night-market stall. Animals come to the glass one at a time with an order, and wait for as long as it takes: there are no timers and no way to lose. Serve them, or ignore them and just bake.

[![Gameplay preview](docs/media/preview.gif)](docs/media/gameplay.mp4)

**[Play it in your browser](https://xiugapurin.github.io/wheel-cake/)** — on a computer with a mouse and keyboard, or on a phone or tablet, held either way.

## Running

Requires Node.js 20 or later.

```bash
npm install
npm start        # builds, then opens http://127.0.0.1:5183
```

For development use `npm run dev` (same port, live reload on save).

Changing the code? `AGENTS.md` covers the test and measurement scripts (Playwright, driving the game with real input), debug hooks, URL parameters and project conventions.

## Controls

The bar at the bottom of the screen lists only the keys that do something right now. Anything you can click (tools on the counter, the filling tubs, cakes on the display tray) turns the cursor into a hand on hover; while holding a tool, the tool itself is the cursor. Full list:

| Action | Input |
|---|---|
| Move the camera along the stall | W A S D, or the arrow keys |
| Turn the view: around the stall, and between top-down and side | Right-drag, or left-drag on empty space |
| Zoom | Mouse wheel, or + − |
| Reset view | R |
| Pick up a tool | 1 oil brush, 2 batter pot, 3 skewer, or click the tool on the counter |
| Oil the griddle | Hold the brush and press-drag over the griddle; release to stop |
| Pour batter | Hold the batter pot and press-drag over the griddle; a cross marks where the batter will land. Where and how much is up to you |
| Scoop filling | Click a filling tub to zoom in, then press-drag to scrape. The spoon digs in along the drag direction; the longer you scrape, the deeper it goes and the more comes up. There is no limit, but an overloaded spoon sheds filling over its rim until it can carry the rest. Release to carry it back to the griddle; clicking another tub on the way adds that flavour on top |
| Add filling | With a loaded spoon, click a cup: on batter, on a baked shell, on filling already there, or straight into an empty cup. Add as many spoonfuls of as many flavours as you like |
| Lift a shell / close a cake / move to the tray | Click a cup with the skewer. A shell comes out with whatever filling is on it, and filling without a shell comes out on its own; click the display tray to lay it down as it is, or another shell to close the two into a cake |
| See how done a cup is | Every cup with batter in it has a gauge at its right rim (see Doneness below); point at the cup for the word |
| Bag a cake | With no tool in hand, click anything on the display tray (a cake, a single shell, a lump of filling) and choose 裝袋. The paper bag beside the tray holds six; click it to pour everything back onto the tray |
| Serve a customer | Enter, or click the bag and choose 送出 |
| Cut a cake | Click it on the display tray and choose 放到砧板; press 4 (or click the knife) to pick up the knife, then click the cake. The knife goes back to its place after the cut |
| Throw a cake at a customer | Click anything on the display tray and choose 拿起來丟, or press 5 to take the last one; then click whoever is there, on their way in, waiting or already leaving. The ring at the pointer closes in when it is on them. Esc, a right click or a click on the tray puts the cake back where it lay |
| Eat a cake | Z while a cake is on the board |
| Put a cake back on the tray | Click an uncut cake on the board while not holding the knife |
| Put down the tool / leave the board | Esc |
| Sprinkle spice | Click a jar in front of the display tray, then press-drag over the tray; the longer you shake, the more comes out. Spice stays on the cakes |
| Open and close the shop | B, or the purse in the top right corner; Esc closes it too |
| Clear the griddle / clear the display tray (asks first) / mute | X / C / M |
| Settings: the password that holds your progress, and the volumes | The gear in the top right corner; Esc closes it |

### On a phone or tablet

The camera moves between four stations, 餡料 (tubs), 鐵板 (griddle), 盤子 (plate and bag) and 客人 (the customer; a dot means someone is waiting), on the tabs at the bottom; everything the keyboard does has a button, and the line at the top says what a finger does here.

| Action | Fingers |
|---|---|
| Tap | What a click does: open a tub, empty the spoon into a cup, lift, close, plate, bag, cut |
| Tap a cup with an empty hand, or where the tool in hand has nothing to do | Says how done it is; the same cup again takes the word away |
| Press and drag with a tool in hand | Works the tool, which rides just above the finger so that it stays in view. The batter starts after a third of a second, leaving time to aim. A shell or a loaded spoon is put to use where it is let go |
| 丟餅, at the customer, or 拿起來丟 at a cake on the plate | Takes a cake in hand; tap the customer, or press and drag, aiming with the ring above the finger, and let go. The view follows someone who is walking away. 放回, or going to another station, puts it back |
| 佐料, at the plate | Offers the spice jars you own; with one in hand, press and drag over the cakes |
| The purse, top right | Opens the shop |
| Drag with an empty hand, or two fingers at any time | Turns the view; pinching zooms. 回正 sets it straight again |

Sound starts with the 開始 button. Phones load half-size pictures (about 9 MB in all) and draw without ambient occlusion.

## Doneness

The arc beside a cup runs from raw at the near end to burnt at the far end, in the colours the ticket uses: 未熟, 香軟, 金黃, 酥脆, 烤焦. The bead shows where the cup is now and is filled with the colour of its level. In a closed cake it shows what a customer will find: both shells together, or the spoilt one if either is raw or burnt; a thin white mark shows the lower shell, which goes on baking. The word under the grill names both shells when they differ. Steam tells the same from afar: more and more of it up to golden, then brownish, and dark smoke once a cup burns.

## Customers

The ticket shows how many cakes of which flavours a customer wants (one to six, up to three flavours, only fillings you have) and how dark: 香軟, 金黃 or 酥脆. The first orders are small. Once the bag is handed over, they look at each cake: about half of what counts is the right filling, a third the crust, the rest how much filling there is. A piece that is not a closed cake counts for little, a missing one for nothing. A good cake more than they asked for makes them happy, whatever its filling, unless the order itself went wrong; a spoilt one on top changes nothing.

| They think | They pay |
|---|---|
| 90 of 100 or better | The full price and a 30 % tip |
| 70 or better | The full price |
| 50 or better | Half |
| Less | Nothing, and they ask for half the price back, or whatever is left in your purse |

## Throwing cakes

Anything on the display tray can be thrown over the glass at a customer, whenever one is in sight. What happens then depends on what is in it:

| Cake | What it does |
|---|---|
| 紅豆 | A hail of beans, shaken off like water |
| 奶油 | A thick mask that slides down the face |
| 芋頭 | The shell sticks to the face and comes off on long strings |
| 花生 | A cloud of powder, and two sneezes |
| 菜脯 | Shreds go up like confetti and come down on the head |
| 巧克力 | Runs down to the chin at once |
| 珍奶 | Pearls bounce on the head and all over the ground |
| OREO | Marshmallow swells up like bubble gum and bursts |
| 起司薯泥 | Goes off on a string of cheese and comes back, twice |
| 龍蝦沙拉 | A small lobster gets hold of the nose |
| Several flavours | A wheel of colours, and stars round the head |
| No filling | Knocks on the head, hops up and knocks again |
| Burnt | Goes up in soot and leaves a black face |
| Undercooked | Lands like a pancake; batter drips off in strings |

The customer cries out, wears it for a few seconds and goes on with what they were doing. Order, verdict and payment stay as they are; the cake is gone. A miss ends on the ground out there.

Only so much of it, though. Every customer has a health bar, shown under the chin while you hold a cake to throw and for three seconds after a hit. Three closed cakes empty it, burnt or not; a closed cake takes 34 %, a burnt one 43 %, a filled piece 20 % and a bare shell 17 %. When it is empty coins fly off them, for show only, and they toss you their purse (into the coin tray if they are in front of it, else down at their feet), let go of the bag if they have one, and run. The purse holds 80 % of the price of their order less what they have already paid, so chasing somebody off never brings more than serving them; whoever has paid in full has only the bag to drop, and no coins to lose. It does not count as a sale, nobody asks for their money back, and the next customer comes as usual.

## Shop

Coins buy three kinds of things: new looks (gradients, colours that move, wood, stone, hammered metal, plain paint) for the grill, the batter pot, the filling tubs, the heat lamp and the awning; more fillings; and jars of chili powder, black pepper, sesame and cilantro. Click a look's swatch to try it on, 購買 to buy it; a look you own can be put on and taken off for free at any time. Coins and purchases are kept in the browser.

## How it works

The batter is a fluid simulated live over the whole griddle. It spreads from the centre of a cup outwards, and if you pour too much it runs over the rim onto the plate and into neighbouring cups; thin batter left on the plate cooks like a crêpe. What you get depends on what you actually did:

- The amount of batter sets the thickness of each shell; batter that overflowed the rim becomes a skirt around the cake
- Filling is made of small portions that pile up, slump and mix, each keeping its flavour. The amount sets the gap between the two shells; too much bulges out of the seam in lobes and tips the lid, and what a cake cannot hold at all slides off onto the plate, where it sizzles, browns and chars until you clear it
- A cut shows every flavour where it actually ended up
- The side of the shell touching the brass cup browns over time, from raw to golden, dark brown and finally burnt; a cake burnt right through crumbles to ash under the knife
- What flows out when you cut a cake depends on how cooked it is: the rawer it is, the thinner and faster the filling and uncooked batter run down the cut face and spread on the board; a well-baked custard only bulges slowly; an overcooked one has set solid. Red bean and taro are thick to begin with and barely move

Rendering is capped at 60 fps and drops to 30 fps while nothing is happening, to save power. Add `?q=low` to the URL to cap the resolution at 1× and turn off ambient occlusion for slower machines; `?fps=N` changes the frame cap.

## Project layout

- `src/main.js`: renderer, lights, post-processing, main loop
- `src/game.js`: tools, cup state, interaction
- `src/batter.js`: batter fluid simulation (GPU height field) and its rendering
- `src/doneness.js`: how done each cup is, by the customers' thresholds: the gauge at its rim, the word, and what its steam looks like
- `src/cake.js`: cake shells built from the simulation, baking shader
- `src/filling/`: filling. `pile.js` moves and closes heaps, `surface.js` draws the skin round them, `look.js` holds the material and loose pieces, `load.js` is what rides on the spoon, `spills.js` what fell off it, `morsels.js` the loose pieces and strings of a cut cake
- `src/cutting.js`: cutting board, knife and the cutting flow
- `src/ash.js`: a burnt cake falling apart, and the heap it leaves
- `src/cutgeo.js`: splits a cake along the cut plane and draws the cross-section
- `src/ooze.js`: rheology of fillings and raw batter, viscoplastic film flow on the cut face and board (GPU height field)
- `src/knife.js`: cutting board and knife models
- `src/service/`: serving customers. `index.js` is the sequence from arriving to leaving, `orders.js` makes and judges orders, `speech.js` is what customers say, `customer.js` moves an animal, `bag.js`, `coins.js` and `ui.js` (ticket, choices at a cake, verdict, health bar, coins on their way to the purse in the corner) are what it says; `loot.js` is what somebody who is chased off leaves behind, `reactions.js` is how they take being hit, `config.js` holds every number worth tuning and the list of animals
- `src/throw/`: throwing cakes. `index.js` is the hand, the aim and the flight, `path.js` the curve over the glass and round the posts, `effects.js` what each kind of cake does where it hits, `skin.js` filling that sticks to a head or the ground and runs down it, `bits.js` everything that flies about, `props.js` strings, lobster and bubble
- `src/customers/`: the animals themselves
- `src/ui.js`: bottom key bar, top badges, confirm dialog
- `src/shop/`: coins and purchases. `store.js` keeps them, `catalog.js` lists what is for sale, `panel.js` is the purse and the shop, `paint.js` repaints the equipment, `finish.js` draws gradients, moving colours and materials, `spices.js` holds the jars and what falls out of them, `grains.js` the pieces themselves, `pictures.js` the shop's pictures
- `src/touch/`: phones and tablets. `index.js` turns fingers into what the mouse does, `views.js` fits the stations to the screen, `hud.js` holds the buttons
- `src/spoon.js`: filling spoon pose, scooping, scrape marks and how a dug tub levels out
- `src/clearance.js`: top-down height map of the stall that keeps the held spoon from passing through anything
- `src/grill.js`: the griddle (aluminium plate, brass cups, body, flames)
- `src/tools.js`: oil brush, batter pot, filling spoon, skewer
- `src/stall/`: cart, awning and signs, surroundings and backdrop
- `src/layout.js`, `src/config.js`: shared sizes and positions
- `scripts/`: Playwright scripts that play through the game for testing, measurement and screenshots
- `docs/reference.md`: real-world dimensions and sources the models are based on

## Assets

All models are procedural geometry. Textures and HDRIs come from Poly Haven and ambientCG, all CC0; sounds are CC0 recordings from Freesound. Sources and authors are listed in `public/assets/ASSETS.md`.
