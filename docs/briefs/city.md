# Brief — city (`src/city/`, `tools/build-assets.mjs`, `public/assets/kit*`)
Goal: a charming, dense, readable little medieval-fantasy city on top of the spires — the place you want to explore.

1. **Asset pipeline** `tools/build-assets.mjs` (run by `npm run assets`, output committed): pick the models you use from
   `/home/user/cite-perchee/assets-src/medieval-hexagon/Assets/gltf/**` and pack them into ONE `public/assets/kit.glb`
   (named root nodes, one shared atlas texture embedded once, no compression extensions — no WASM decoders allowed).
   Inspect the models first (sizes, origins, what is a separate node — e.g. windmill sails). They are miniature scale: decide
   one global scale so that doors fit a 1.8 m character (roughly, chunky is good) and stick to it.
2. **Dressing** per island (`level.islands`, flat within `flatRadius` at `topY`), using instancing/merging:
   - `citadel` (blue roofs): ring of houses, tavern, church/blacksmith around a cobbled plaza with a **fountain** at its centre
     (procedural, with a little animated water), crates, barrels, flags, street lanterns.
   - **Belfry** from `level.tower` (solid shaft, walkable flat top platform at `base.y + height` with radius `platformRadius`,
     a crenellated low parapet with wide openings so the player can run off and glide, a bell / beacon on a small frame above —
     the gameplay module lights the beacon at the end; expose nothing, it will add its own light there). It must read as THE landmark.
   - `market` (red): stalls/tents, market building, stage, lots of props. `mill` (yellow): **windmill with turning sails**, grain,
     lumber, a house. `garden` (green): trees, well, small pavilion or arches, pond with waterlilies. `mage`: a strange tall
     tower with big glowing crystals and floating runes/stones. `watch`: small watchtower/flag, a telescope or brazier.
   - Waving **banners/flags** (TSL vertex sway with `env.wind`), **lanterns and windows** that light up with `env.timeOfDay`
     (emissive ≥ 2 at dusk for bloom; no extra shadow lights — at most a handful of cheap non-shadow point lights on `high`).
   - One or two **airships** (procedural: balloon, hull, propeller, pennants) circling the archipelago, slow and majestic.
3. **Collision**: simple boxes/cylinders per building and big prop (invisible proxies). The belfry top platform and parapet are
   solid. Keep these clear and walkable: 3 m around every crystal, updraft column, respawn point and the spawn; 4 m around
   bridge ends (`level.bridges[*].from/to`); a ring path around the plaza; do not block the view from spawn to the belfry.
   Roofs do not need to be walkable, but a crate stack that lets the player hop onto one low roof is a welcome bonus.

Budgets with all your content on screen: ≤ 60 draw calls, ≤ 250 k triangles on `low` (instancing is mandatory).
Verify with screenshots: plaza at player height (from spawn toward the belfry), each island from a flattering `--cam`, top of
the belfry, at timeOfDay 0 and 1, both backends, plus one mobile `q=low`.
