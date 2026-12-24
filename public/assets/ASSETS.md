# Assets

All assets are CC0 1.0 (public domain) from Poly Haven (https://polyhaven.com/license) and ambientCG (https://docs.ambientcg.com/license/). Textures are stored as WebP (`cwebp -m 6 -sharp_yuv`, quality 82 for `color`, 90 for `normal`, 85 for the rest) at the resolution listed below.

`small/` holds half-size copies of the textures and of the backdrop HDRI, made by `npm run small`, for phones.

Conventions inside every texture folder: `color.webp` (sRGB), `normal.webp` (OpenGL convention, +Y up), `roughness.webp`, `ao.webp`, `metalness.webp`, `height.webp` (linear). Only the maps the source provides are present.

Sets marked "1K (from 2K)" were downloaded at 2K and downscaled to 1024 px to keep the total under budget; re-download the 2K original from the source URL if more detail is needed.

## HDRIs (`hdri/`)

| File | Source id | Source URL | License | Resolution | Notes |
|---|---|---|---|---|---|
| `hdri/cobblestone_street_night_2k.hdr` | cobblestone_street_night | https://polyhaven.com/a/cobblestone_street_night | CC0 | 2K (2048x1024) | Narrow street at night, warm sodium street lamps, close building fronts. Best match for a stall on a street |
| `hdri/golden_bay_2k.hdr` | golden_bay | https://polyhaven.com/a/golden_bay | CC0 | 2K | Blue-hour dusk, deep blue sky with warm lamps and lit shopfronts |
| `hdri/shanghai_bund_2k.hdr` | shanghai_bund | https://polyhaven.com/a/shanghai_bund | CC0 | 2K | Extra: East Asian city at night, neon skyline glow, open promenade |

## Textures (`textures/<name>/`)

| Folder | Use | Source | Source id | Source URL | License | Resolution | Maps |
|---|---|---|---|---|---|---|---|
| `stainless_brushed` | cart worktop, grill body | ambientCG | Metal009 | https://ambientcg.com/a/Metal009 | CC0 | 2K | color, normal, roughness, metalness, height |
| `metal_scratched` | used steel trays, tools | ambientCG | Metal038 | https://ambientcg.com/a/Metal038 | CC0 | 1K (from 2K) | color, normal, roughness, metalness, height |
| `cast_iron` | bar burners, dark rough metal | ambientCG | Metal046B | https://ambientcg.com/a/Metal046B | CC0 | 1K (from 2K) | color, normal, roughness, metalness, height |
| `aluminium_cast` | grill plate slab (pale grey pitted cast metal; source is tagged "impure iron") | ambientCG | Metal052C | https://ambientcg.com/a/Metal052C | CC0 | 2K | color, normal, roughness, metalness, height |
| `copper_aged` | seasoned copper / brass cups (dirty, brown) | ambientCG | Metal047B | https://ambientcg.com/a/Metal047B | CC0 | 2K | color, normal, roughness, metalness, height |
| `copper_clean` | new copper, light smudges; tint toward yellow for brass | ambientCG | Metal058A | https://ambientcg.com/a/Metal058A | CC0 | 1K (from 2K) | color, normal, roughness, metalness, height |
| `asphalt` | road | Poly Haven | asphalt_02 | https://polyhaven.com/a/asphalt_02 | CC0 | 2K | color, normal, roughness, ao, height |
| `pavement_slabs` | sidewalk, rectangular concrete slabs | Poly Haven | concrete_pavement | https://polyhaven.com/a/concrete_pavement | CC0 | 1K (from 2K) | color, normal, roughness, ao, height |
| `pavement_pavers` | sidewalk, interlocking pavers, stained | Poly Haven | concrete_pavers | https://polyhaven.com/a/concrete_pavers | CC0 | 1K (from 2K) | color, normal, roughness, ao, height |
| `wood_planks` | counter shelf, crates | Poly Haven | wood_planks | https://polyhaven.com/a/wood_planks | CC0 | 2K | color, normal, roughness, ao, height |
| `wood_board` | cutting board, tool handles (oak) | Poly Haven | oak_wood_planks | https://polyhaven.com/a/oak_wood_planks | CC0 | 1K | color, normal, roughness, ao, height |
| `tarp_woven` | blue/white woven plastic tarp for the awning | ambientCG | Fabric015 | https://ambientcg.com/a/Fabric015 | CC0 | 1K | color, normal, roughness, height (source opacity map not copied) |
| `canvas_fabric` | plain awning canvas; pale beige albedo, tint in the material | Poly Haven | cotton_jersey | https://polyhaven.com/a/cotton_jersey | CC0 | 1K | color, normal, roughness, ao, metalness (all black, ignore), height |
| `cardboard` | boxes | ambientCG | Cardboard004 | https://ambientcg.com/a/Cardboard004 | CC0 | 1K | color, normal, roughness, height |
| `kraft_paper` | paper bags | ambientCG | Paper005 | https://ambientcg.com/a/Paper005 | CC0 | 1K | color, normal, roughness, height |
| `rubber` | tyres / caster treads, hose | ambientCG | Rubber004 | https://ambientcg.com/a/Rubber004 | CC0 | 1K | color, normal, roughness, height |
| `painted_metal` | gas cylinder; white worn paint, tint grey in the material | ambientCG | Metal016 | https://ambientcg.com/a/Metal016 | CC0 | 1K | color, normal, roughness, metalness, height |
| `painted_metal_rusty` | cylinder foot ring, weathered parts (grey-blue paint with rust patches) | ambientCG | PaintedMetal014 | https://ambientcg.com/a/PaintedMetal014 | CC0 | 1K | color, normal, roughness, ao, metalness, height |
| `plastic_red` | red stools, buckets | ambientCG | Plastic007 | https://ambientcg.com/a/Plastic007 | CC0 | 1K | color, normal, roughness, height |
| `cake_crumb_sponge` | hero stand-in: porous ochre surface (a cleaning sponge) usable as cake crumb / batter micro-detail | ambientCG | Sponge001 | https://ambientcg.com/a/Sponge001 | CC0 | 1K (from 2K) | color, normal, roughness, ao, height |
| `bread_crust_atlas` | hero reference: photoscanned bread crust. NOT tileable; it is the UV atlas of a 3D model. Use for colour sampling or as a detail-normal source | ambientCG | 3DBread006 (LQ-1K-JPG) | https://ambientcg.com/a/3DBread006 | CC0 | 1K | color, normal, ao |

## Baked surface: what exists and what does not

Neither source has a tileable bread, pancake, pastry or sponge-cake material. Searched ambientCG for bread, pancake, pastry, sponge, waffle, cake, dough, cookie, crust, toast, biscuit, bun, croissant, bakery, baked and food, and all Poly Haven texture tags for food/bake terms.

What does exist (all CC0):

- ambientCG photoscanned 3D models with UV-atlas textures: 3DBread001–013, 3DPastry001–003, 3DCake001, 3DCookie001; atlases CookieSet001/003 and FoodCrossSectionSet004/005 (sliced bread); materials Pizza001–004.
- Poly Haven models: `croissant`, `hamburger_buns`, `carrot_cake`, `strawberry_chocolate_cake`; textures `flour` and `macro_flour`.

Recommendation: build the cake surface procedurally (browning gradient, ring pattern and pale side band from `docs/reference.md` section 4) and use `cake_crumb_sponge/normal.webp` or `bread_crust_atlas/normal.webp` only as fine detail.

## Useful CC0 models not downloaded

Poly Haven: `propane_tank`, `small_lpg_tank`, `lightbulb_01`, `pull_chain_light_socket`, `wooden_cutting_board`, `CoffeeCart_01` (https://polyhaven.com/a/<id>).

## Audio (Freesound, CC0)

Files in `audio/`, listed in `audio/manifest.json`. Source audio is the Freesound HQ mp3 preview of each sound; every sound page was checked to state "Creative Commons 0". Loops are normalised to about -23 LUFS, one-shots to -3 dBFS peak (mono, except `market.mp3` which is stereo). The `cut-*` files are bread being cut unless listed as stand-ins below; they start between two knife strokes and are peak-limited so that every class is about equally loud.

| File | Freesound id | Title | Author | URL | License | Stretch used (source seconds, output length) |
|---|---|---|---|---|---|---|
| `sizzle.mp3` | 534484 | pan fry1.wav | Vital_Sounds | https://freesound.org/people/Vital_Sounds/sounds/534484/ | CC0 1.0 | 4.00–20.00 s (16.00 s) |
| `burner.mp3` | 352869 | Gas Flame | PotatokingXII | https://freesound.org/people/PotatokingXII/sounds/352869/ | CC0 1.0 | 26.00–38.00 s (12.00 s) |
| `market.mp3` | 623986 | 2022-03-13-muzha-market-ambience-zoom-h5-clippy.wav | ilmari_freesound | https://freesound.org/people/ilmari_freesound/sounds/623986/ | CC0 1.0 | 140.00–181.00 s (41.00 s) |
| `pour.mp3` | 117602 | Crepe Making | mefrancis13 | https://freesound.org/people/mefrancis13/sounds/117602/ | CC0 1.0 | 24.40–30.40 s (6.00 s), low rumble filtered out |
| `ooze.mp3` | 803188 | Squelching Slime | letaidye | https://freesound.org/people/letaidye/sounds/803188/ | CC0 1.0 | 3.14–10.34 s at 0.72 speed mixed with 14.32–20.32 s at 0.6 speed (10.00 s), rumble and highs filtered out, ticks compressed |
| `hiss-1.mp3` | 540080 | Sizzler | magnuswaker | https://freesound.org/people/magnuswaker/sounds/540080/ | CC0 1.0 | 0.00–1.10 s (1.10 s) |
| `hiss-2.mp3` | 235597 | Water_Sizzle_TwoDrops.wav | tcrocker68 | https://freesound.org/people/tcrocker68/sounds/235597/ | CC0 1.0 | 4.88–6.08 s (1.20 s) |
| `hiss-3.mp3` | 167345 | droplet_sizzle.mp3 | willy_ineedthatapp_com | https://freesound.org/people/willy_ineedthatapp_com/sounds/167345/ | CC0 1.0 | 0.01–0.46 s (0.45 s) |
| `plop-1.mp3` | 172489 | Punching Dough.flac | qubodup | https://freesound.org/people/qubodup/sounds/172489/ | CC0 1.0 | 3.14–3.46 s (0.32 s), lows only |
| `plop-2.mp3` | 172489 | Punching Dough.flac | qubodup | https://freesound.org/people/qubodup/sounds/172489/ | CC0 1.0 | 5.09–5.41 s (0.32 s), lows only |
| `plop-3.mp3` | 172489 | Punching Dough.flac | qubodup | https://freesound.org/people/qubodup/sounds/172489/ | CC0 1.0 | 8.99–9.31 s (0.32 s), lows only |
| `thud-1.mp3` | 415231 | hot dog bun.wav | jimmyfisher | https://freesound.org/people/jimmyfisher/sounds/415231/ | CC0 1.0 | 0.26–0.74 s (0.48 s) |
| `thud-2.mp3` | 415231 | hot dog bun.wav | jimmyfisher | https://freesound.org/people/jimmyfisher/sounds/415231/ | CC0 1.0 | 6.20–6.61 s (0.42 s) |
| `thud-3.mp3` | 415231 | hot dog bun.wav | jimmyfisher | https://freesound.org/people/jimmyfisher/sounds/415231/ | CC0 1.0 | 7.24–7.52 s (0.29 s) |
| `tick-1.mp3` | 702325 | smallmetalhit5.wav | MMMaellon | https://freesound.org/people/MMMaellon/sounds/702325/ | CC0 1.0 | 0.00–0.23 s (0.23 s) |
| `tick-2.mp3` | 788755 | Spoons clinging into place metal | Sadiquecat | https://freesound.org/people/Sadiquecat/sounds/788755/ | CC0 1.0 | 0.00–0.22 s (0.22 s) |
| `tick-3.mp3` | 185611 | Metal tick 1 | kubawolanin | https://freesound.org/people/kubawolanin/sounds/185611/ | CC0 1.0 | 0.00–0.15 s (0.15 s) |
| `clink-1.mp3` | 741353 | Metal Clank (Putting a Spoon into a Pan) | Mish7913 | https://freesound.org/people/Mish7913/sounds/741353/ | CC0 1.0 | 0.17–0.80 s (0.63 s) |
| `clink-2.mp3` | 418520 | put_down_a_fork.wav | 14FPanskaKremenakova_Marie | https://freesound.org/people/14FPanskaKremenakova_Marie/sounds/418520/ | CC0 1.0 | 2.03–2.28 s (0.25 s) |
| `clink-3.mp3` | 199454 | Utensil Hit FF383.aif | martinimeniscus | https://freesound.org/people/martinimeniscus/sounds/199454/ | CC0 1.0 | 0.64–0.90 s (0.27 s) |
| `cut-raw-1.mp3` | 837964 | Wet Sourdough Starter Kneading | marlonnnnnn | https://freesound.org/people/marlonnnnnn/sounds/837964/ | CC0 1.0 | 12.07–13.21 s (1.14 s) |
| `cut-raw-2.mp3` | 837964 | Wet Sourdough Starter Kneading | marlonnnnnn | https://freesound.org/people/marlonnnnnn/sounds/837964/ | CC0 1.0 | 18.85–19.99 s (1.14 s) |
| `cut-soft-1.mp3` | 272223 | bread slice serrated knife cut and rip | spanrucker | https://freesound.org/people/spanrucker/sounds/272223/ | CC0 1.0 | 2.44–3.58 s (1.14 s) |
| `cut-soft-2.mp3` | 142299 | bread slicing.wav | fryzu82 | https://freesound.org/people/fryzu82/sounds/142299/ | CC0 1.0 | 2.76–3.90 s (1.14 s) |
| `cut-golden-1.mp3` | 476275 | cutting bread.wav | thomas_tamica | https://freesound.org/people/thomas_tamica/sounds/476275/ | CC0 1.0 | 9.10–10.24 s (1.14 s) |
| `cut-golden-2.mp3` | 272223 | bread slice serrated knife cut and rip | spanrucker | https://freesound.org/people/spanrucker/sounds/272223/ | CC0 1.0 | 6.66–7.80 s (1.14 s) |
| `cut-crusty-1.mp3` | 487030 | Bread Knife Cutting Sourdough Bread | RobertWedderburn | https://freesound.org/people/RobertWedderburn/sounds/487030/ | CC0 1.0 | 0.50–1.64 s (1.14 s) |
| `cut-crusty-2.mp3` | 487030 | Bread Knife Cutting Sourdough Bread | RobertWedderburn | https://freesound.org/people/RobertWedderburn/sounds/487030/ | CC0 1.0 | 3.05–4.19 s (1.14 s) |
| `cut-crusty-3.mp3` | 429493 | Cortando pão // Cutting Bread (Studio) | Cabelin_Brabo | https://freesound.org/people/Cabelin_Brabo/sounds/429493/ | CC0 1.0 | 7.94–9.08 s (1.14 s) |
| `cut-charred-1.mp3` (strokes) | 508053 | Knife Scraping Toast | ibiles1 | https://freesound.org/people/ibiles1/sounds/508053/ | CC0 1.0 | 16.15–17.29 s (1.14 s) |
| `cut-charred-1.mp3` (crunch, mixed in) | 443469 | Crisp Crunch.m4a | Yin_Yang_Jake007 | https://freesound.org/people/Yin_Yang_Jake007/sounds/443469/ | CC0 1.0 | 3.16–4.30 s (1.14 s) |
| `cut-charred-2.mp3` (strokes) | 508053 | Knife Scraping Toast | ibiles1 | https://freesound.org/people/ibiles1/sounds/508053/ | CC0 1.0 | 13.43–14.57 s (1.14 s) |
| `cut-charred-2.mp3` (crunch, mixed in) | 543462 | 200088_RossJuterbock_Breaking Crackerbread.wav | RossJuterbock | https://freesound.org/people/RossJuterbock/sounds/543462/ | CC0 1.0 | 14.89–16.03 s (1.14 s) |
| `cut-wet-1.mp3` | 837964 | Wet Sourdough Starter Kneading | marlonnnnnn | https://freesound.org/people/marlonnnnnn/sounds/837964/ | CC0 1.0 | 9.57–10.71 s (1.14 s) |
| `cut-wet-2.mp3` | 837964 | Wet Sourdough Starter Kneading | marlonnnnnn | https://freesound.org/people/marlonnnnnn/sounds/837964/ | CC0 1.0 | 16.35–17.49 s (1.14 s) |
| `crack-1.mp3` | 443469 | Crisp Crunch.m4a | Yin_Yang_Jake007 | https://freesound.org/people/Yin_Yang_Jake007/sounds/443469/ | CC0 1.0 | 0.59–0.95 s (0.36 s) |
| `crack-2.mp3` | 543462 | 200088_RossJuterbock_Breaking Crackerbread.wav | RossJuterbock | https://freesound.org/people/RossJuterbock/sounds/543462/ | CC0 1.0 | 9.86–10.22 s (0.36 s) |
| `brush-1.mp3` | 409608 | Pincel en lienzo | Pipe98x | https://freesound.org/people/Pipe98x/sounds/409608/ | CC0 1.0 | 0.70–1.27 s (0.57 s) |
| `brush-2.mp3` | 409608 | Pincel en lienzo | Pipe98x | https://freesound.org/people/Pipe98x/sounds/409608/ | CC0 1.0 | 0.07–0.55 s (0.48 s) |
| `eat-1.mp3` | 320675 | eating a croissant 01.wav | inbeeld | https://freesound.org/people/inbeeld/sounds/320675/ | CC0 1.0 | 0.35–1.25 s (0.90 s) |
| `eat-2.mp3` | 365550 | Eating a sandwich.mp3 | Caitlin_100 | https://freesound.org/people/Caitlin_100/sounds/365550/ | CC0 1.0 | 1.40–2.40 s (1.00 s) |

Stand-ins, since no closer CC0 recording was found: `ooze.mp3` is oatmeal being stirred (not filling running out), `plop-*` are fists landing in dough (not filling landing), `cut-raw-*` and `cut-wet-*` are wet sourdough starter being kneaded (not batter or filling being cut), `cut-charred-*` are a knife scraping toast mixed with a rice cracker or crackerbread breaking (not a burnt cake), `crack-*` are the same two crackers, `brush-*` are paint-brush strokes on canvas, `eat-*` are a croissant and a sandwich being eaten, `market.mp3` is a Taipei daytime traditional market (Muzha Market), not a night market.
