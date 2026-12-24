# La Cité Perchée — architecture & règles de travail

A small, very pretty 3D browser game: a medieval-fantasy city built on rock spires above a sea of clouds.
You run, jump and **glide** from island to island to collect 12 crystals. Each crystal moves the sky from
midday toward a golden dusk; the last one triggers a finale. Main inspiration: Fortnite's stylised look
(chunky shapes, saturated colours, soft light, strong atmosphere). It must run in **any browser, on phones first**.

## Stack
- three.js r187, `WebGPURenderer` from `three/webgpu` (WebGPU, automatic WebGL2 fallback; `?webgl=1` forces WebGL2).
  Materials are **node materials** (`MeshStandardNodeMaterial`, …) and shaders are **TSL** (`three/tsl`).
  TSL and the WebGPU renderer change between releases: **read the installed sources** (`node_modules/three/src/nodes`,
  `node_modules/three/examples/jsm/tsl`, `node_modules/three/examples/jsm/*`) instead of trusting memory.
  Never use `ShaderMaterial`/`onBeforeCompile`/GLSL strings or `WebGLRenderer`-only addons (EffectComposer, old postprocessing).
- TypeScript, Vite. Collision: `three-mesh-bvh` (pure JS).
- **No WebAssembly, no CDN, no external requests** (the game is hosted in a sandboxed iframe with a strict CSP):
  no Draco / meshopt / KTX2 / Rapier; fonts and everything else are bundled or generated in code. Only relative URLs
  (`ctx.assets.url()` / `import.meta.env.BASE_URL`).
- Sandbox rules: no `alert/confirm/prompt`; pointer lock, fullscreen and audio only from a click/tap handler inside
  try/catch and the game must stay fully playable when they are refused; `localStorage` only inside try/catch.

## Layout & ownership (one owner per directory — edit only what you own)
| Path | Owner | Role |
|---|---|---|
| `src/core/*`, `src/main.ts`, `index.html`, `tools/shot.mjs` | core (lead) | contract, level data, loop, debug hooks |
| `src/render/` | render | renderer, post-processing, adaptive resolution |
| `src/world/` | world | sky, sun, fog, cloud sea, islands, grass, waterfalls, bridges |
| `src/city/`, `tools/build-assets.mjs`, `public/assets/kit*` | city | buildings, belfry, windmill, props, lanterns, airships |
| `src/player/`, `src/physics/`, `public/assets/characters/` | player | collision world, controller, camera, effects, studio, hero contract + shared hero helpers |
| `src/player/heroes/<key>/` (`fidele`, `mage`) | one author per hero | the visual character: model, materials, animation (see "Heroes") |
| `src/input/`, `src/ui/`, `public/assets/ui/` | interface | keyboard/mouse/gamepad/touch, HUD, title & win screens, hero picker |
| `src/ui/shop/` | boutique-ui | purse pill, « Boutique » prompt, shop screen, Carnet (see "Treasure") |
| `src/game/`, `src/audio/` | gameplay | crystals, updrafts (visuals), progression, finale, synthesised sound effects, looped music of the Cité (`public/assets/audio/`) |
| `src/game/economy/` | economie | purse rules, SaveStore, chests, coins, hints (see "Treasure") |
| `src/core/catalogue.ts`, `src/core/host-save.ts` | core (lead) | shop items as data; the host-store adapter slot |

`src/core/types.ts` is **the contract** and `src/core/level.ts` is the **single source of truth** for gameplay
positions (islands, bridges, updrafts, crystals, tower, spawn, chests, loose coins, shop). Read both first. If you need a change there,
do not edit: put it in your final report (`contractRequests`).

Each module exports one `GameModule` (see `src/main.ts` for names and order). Init order = update order:
`input → game → player → world → city → ui → audio`. A module may be split into as many files as needed
inside its directory, but keeps the export name used by `main.ts`.

Lifecycle (`src/main.ts`): every `init()` → `ctx.collision.build()` → every `start()` → loop. Anything that needs
the finished collision world (e.g. `world/vegetation.ts`, which probes it so that no grass grows through a building
or under a rock) therefore runs in `start()`, not in `init()`.
**Pause is real**: while `isGamePaused()` (exported by `src/ui`) is true the loop skips `game`, `player`, `world`
and `city` and freezes `ctx.elapsed`; only `input`, `ui`, `audio` and the renderer keep running. A module that must
animate during the pause menu has to be left out of the `simulated` set in `main.ts`.

## Heroes (pluggable character models)
The character on screen is a **`HeroModel`** (`src/player/heroes/types.ts`, the hero contract — read its header):
only the *view*. Physics (capsule 1.75 m × Ø 0.76 m, speeds), camera, dust / trails / blob shadow and input are the
same for every hero. Each frame the player module turns the controller state into a `HeroFrame` (dt, position, yaw,
velocity, speed, grounded, airTime, gliding, inUpdraft, turnRate, one-shots jumped / landed / gliderOpened / warped,
cheering, timeOfDay) and calls `hero.update(frame)`; the effects then ask `hero.getAnchor('wingTipL' | 'footL' | …)`.
- Catalogue (display order): **`fidele` — « Le Fidèle »**, the player's own drawing (`docs/reference/heros-reference.png`)
  modelled in code: one procedural skinned mesh with its own 18-bone rig and hand-made animation, drawn twice (lit body
  + inverted-hull ink outline), a 512² canvas atlas for the face and cloth folds; 1.85 m, 2 draw calls, 11.7 k triangles
  (both passes). Its title pose is the drawing's pointing pose; the same pose is an idle flourish in play.
  Then **`mage` — « Le Mage »**, the original KayKit hero (glTF, 1 skinned mesh, 4.5 k triangles), kept as a choice.
  Then `farceur`, `sorciere`, `samourai`, `poupee` and **`canonnier` — « Le Canonnier »** (provisional name), from the
  player's other drawings, in code like Le Fidèle. Le Canonnier carries a gun in each hand: his bare-handed attack looks
  like a shot (muzzle flame + white darts, 8 extra bones) but is the same blow as everyone's; a found weapon takes his
  right hand and the blaster goes on his back; both guns do while he glides.
  **`aile` — « L’Ailé »** (provisional name), a drawing too, modelled in code on Le Fidèle's skeleton plus bones of its
  own (wings, tail, scythe, sun-wheel). `HeroInfo.wings`: he flies with his own wings. `aile/wings.ts` implements the
  `Glider` calls and is given to `HeroRig` in place of the shared glider, so the flight, the trails and the swap are
  everyone's; hints, touch button, sounds and the owl ask `heroHasWings(ctx)` (`core/wings.ts`) and never name a glider.
- Layout: `heroes/index.ts` = registry (`HEROES`, lazy `import()` per hero → one chunk each); `heroes/<key>/meta.ts`
  (key, French name, one-line French description — always loaded) and `heroes/<key>/index.ts`
  (`export async function createHero(ctx): Promise<HeroModel>` — lazy). Keys are the `HeroKey` union in
  `core/types.ts`. Adding a hero (or a future shop cosmetic): a directory, a key, one line in the registry, and a
  portrait (`node tools/hero-portraits.mjs --heroes <key>`).
- `heroes/shared/` is importable by any hero without pulling the Mage in: `glider.ts` (the procedural wing),
  `rig.ts` (`HeroRig`: placement, lean & bank, squash & stretch, step smoothing, glider mount, anchors),
  `clips.ts` (`ClipMachine`, the state machine for glTF clips named as tools/build-hero.mjs names them, and
  `buildGlideClip`), `adventurer-rig.ts` (`loadAdventurerRig`: the KayKit skeleton + clips of `hero.glb`, with or
  without the Mage's mesh — parent your own parts to its bones), `materials.ts` (`createRimLight`,
  `createHeroMaterial`), `dispose.ts`.
- Choice: `?hero=<key>` → else `localStorage['cite-perchee:heros']` (ignored when that key no longer exists, or when
  storage is refused) → else **`fidele`** (`DEFAULT_HERO`). A hero that fails to load at boot logs an error and falls
  back to the default hero.
- Runtime swap: `ctx.player.setHero(key)` (also `__game.setHero(key)`, both return a promise) loads the new model,
  installs it in the same frame the old one is removed and disposed, keeps position / velocity / gliding, remembers
  the choice and emits `player:hero { key, previous }`. `ctx.player.hero` / `ctx.player.heroes` (catalogue).
- **Hero picker** (`src/ui/heroes.ts`): on the title screen, a « Héros » plate with one card per hero (portrait + name)
  at the bottom right (bottom centre in portrait), clear of « Jouer » and the control chips; in the pause menu,
  « Changer de héros » (a segmented choice with round portraits). Mouse, touch and keyboard (Tab, ←/→, Enter/Space).
  Swaps live through `ctx.player.setHero`; the cards follow `player:hero`. Portraits are cut-outs of the real models
  rendered by `tools/hero-portraits.mjs` into `public/assets/ui/heros-<key>.png` (palette PNG, ≤ 60 kB each).
- **Title close-up**: while the picker is used (a choice, keyboard focus, a mouse resting on it; 5–6 s after the last
  interaction) the UI sets `ctx.player.showcase` and the camera rig leaves its orbit to frame the hero from the front
  (`CameraRig.updateCloseUp`, sized by `metrics.height`): left third of a landscape screen, so Le Fidèle's pointing
  arm points into the picture; centre of a portrait screen, between the ribbon and « Jouer ».
- **Studio** (`src/player/studio.ts`, `__player.studio`): debug stage that hides the world, shows the hero alone on a
  neutral backdrop under the real sun / sky light / shadows / post-processing, and forces poses with synthetic
  `HeroFrame`s. `tools/hero-sheet.mjs` photographs it into a character sheet (see Tools).

## Treasure: chests, coins and the shop « Chez Chouette »
Full design, tables and test plan: **`docs/design/boutique.md`**. The short version of the contract:
- **Data** — `level.chests` (18, tiers `bois` 10 / `dore` 25 / `royal` 50 in `CHEST_TIERS`; `airborne` = hangs under a
  balloon, no collider; `reward` = an exclusive item), `level.looseCoins` (three trails), `level.perches` (plank nests
  city/ builds on two rock needles), `level.shop` (stage, merchant, rug + radii, fitting spot, cameras, clear radius,
  fireworks point), `level.finalePrize`. `src/core/catalogue.ts`: `CATALOGUE` — voiles (glider palettes), sillages
  (trail styles), pouvoirs (`PowerEffect`), fête — with French names, descriptions, prices. Item ids are
  `'<kind>:<key>'`. Heroes are never shop items.
- **State** — `ctx.economy` (`EconomyState`, created by `main.ts` before any `init()`, implemented in
  `src/game/economy/state.ts`): purse (`coins` = `earned` − `spent`), `inFlight` (credited coins still flying: the HUD
  shows `coins − inFlight`), chests `opened` / `found` / loose coins `taken`, `owned`, `loadout` (equipped voile and
  sillage, active powers, `mods { runSpeed, glideSink, airJumps }`), `look` (what to draw: the item tried on in the
  shop, else the equipped one), `shop { near, open }`, and the only ways to change any of it: `addCoins`, `openChest`,
  `takeCoin`, `canBuy`, `buy`, `equip`, `setPower`, `preview`, `setShopNear`, `openShop`, `closeShop`, `reset`.
  Every method saves and emits; nothing else writes the purse.
- **Events** — `coins:changed`, `chest:opened`, `coin:taken`, `coin:landed`, `shop:near`, `shop:opened`, `shop:closed`,
  `shop:bought`, `shop:refused`, `item:owned`, `loadout:changed`, `save:merged`; `player:jump` may carry `air`.
- **Who does what** — game/economy: chests, coins, hints, proximity (`setShopNear`), compass, fireworks; ui/shop: purse,
  prompt, shop screen (calls `openShop` / `preview` / `buy` / `equip` / `setPower` / `closeShop`); city/: the stall,
  Madame Chouette, the rug, the nests (reads `level.shop`, `level.perches`, listens to `shop:*`); player/ (shared code
  only, never a hero directory): glider colours from `look.voile`, trails from `look.sillage`, `loadout.mods` in the
  controller, the fitting-room pose and `level.shop.camera` while `shop.open`, `ctx.player.spinFitting(radians)` (the
  shop screen's 3D area turns the posed hero with a drag); audio/: one cue per event. Ground chests are solid (one box
  collider each, registered by game/economy, no bottom face); balloons are fly-through.
- **The shop is not a pause.** While `ctx.economy.shop.open` the world keeps animating; ui/ blocks gameplay input,
  game/ stops `runTime`, player/ ignores the controller. `isGamePaused()` stays false. Interact = the on-screen
  button, **E**, gamepad **Y** (`inputBridge.onInteract`, set by ui/).
- **Free roam** — dismissing the win card sets `ctx.game.freeRoam`: `phase` stays `'won'` but controls and the chase
  camera come back, chests still open, the shop still works.
- **Saving** — `SaveStore` (`src/game/economy/save.ts`) is the only code that touches storage for the economy:
  memory (authoritative, synchronous) → `window.name` (survives the reload of « Rejouer » when storage is refused) →
  `localStorage['cite-perchee:sauvegarde']` → the optional host adapter (`SaveAdapter { load(): Promise<object|null>;
  save(object): Promise<void> }`, returned by `createHostSaveAdapter()` in `src/core/host-save.ts`: **null today, the
  lead wires it at publish time**; never awaited, merged when it answers → `save:merged`). `SaveData` is version 1.
  The game must stay fully enjoyable with no layer working. Crystals, opened chests and the clock are never saved.
- **Budget of the whole feature**: ≤ 12 draw calls and ≤ 25 k triangles on screen, no per-frame allocation, nothing
  new casting shadows on the low tier. Chest and coin signals stay weaker than crystal signals: **no light pillar**.

## Worlds: « La Cité Perchée », « La Nuit des Zombies » and « L'Arène du Cimetière »
One world per page (`src/core/worlds.ts`: `?monde=cite|zombies|arene` → `localStorage['cite-perchee:monde']` →
`cite`; switching reloads). `ctx.world` says which; `ctx.level` is `LEVEL`, `ZOMBIE_LEVEL`
(`src/core/level-zombies.ts`) or `ARENE_LEVEL` (`src/core/level-arene.ts`). Both zombie worlds (`isZombieWorld`) run
`src/zombies/` in the slot of `game/` (waves, zombies, weapons, hearts, `ctx.zombies`); world/, city/, player/, ui/,
input/, audio/ branch on `isZombieWorld(ctx.world)` or `ctx.world`. Full design and test plan:
**`docs/design/zombies.md`**; the arena (fenced cemetery, endless waves, giants, falling crates, barrels, difficulty
and record — `src/core/arena-prefs.ts`): **`docs/design/arene.md`**, test `arene` (env `ARENE_PARTS`). The boss of both, Cornéclair, is
`src/zombies/boss/`: test `boss` (env `BOSS_PARTS`, run it with `monde=zombies` and with `monde=arene`).
Weapons: `public/assets/zombies.glb` (built by `tools/build-zombies.mjs`). Tests: `zombies` (env `ZOMBIES_PARTS`),
`zombies-map`, `zombies-hud`, `world-picker` (`--title`); world pictures: `node tools/world-cards.mjs`.
In the zombie world `timeOfDay` 1 = deep night, 0 = sunrise. The purse, the items and the hero are shared.

## Conventions
- Units: metres, Y up. Character ≈ 1.8 m (Le Fidèle 1.85 m, camera pivot 1.5 m). `yaw`: `object.rotation.y = yaw`, forward = (sin yaw, 0, cos yaw).
- `ctx.env.timeOfDay` 0 → 1 (midday → golden hour ≈ 0.7 → dusk 1). `game/` writes `timeOfDayTarget`, `world/` eases and
  applies it, everyone else reads it (lanterns, windows, UI tint…). Every visual must look good at 0, 0.7 and 1.
- **Bloom convention**: the post pipeline blooms HDR values above `LOOK.bloomThreshold` = 1.3 (the sunlit cloud sea
  and the horizon sit at 1.0–1.36, so a threshold of 1 veiled every wide view). Things that should glow (crystals,
  lanterns, magic, sun) use emissive/colour intensities ≥ 2; ordinary lit surfaces must not exceed 1.
- **Look knobs** live in `src/render/look.ts` (`LOOK`: bloom threshold/knee/strength, contrast, vibrance, vignette,
  each with a dusk value; `DEFAULT_EXPOSURE`). Try values without rebuilding: `?look=bloomThreshold:1.1,vibrance:0.2`,
  `?exposure=`, `?bloom=`, `?tm=`.
- Shadows: exactly one shadow-casting directional light (owned by `world/`). Set `castShadow`/`receiveShadow` on your meshes
  sensibly (big static things cast; tiny props and grass do not). **Caster LOD**: `world/index.ts` switches `castShadow`
  off on the big merged meshes of islands the player is far from (> island radius + 40 m). It finds them by name:
  `world:rock:<islandId>` and `city-<islandId>` — keep those names if you rename or re-merge meshes, otherwise the
  low tier goes back over its triangle budget (the shadow pass re-draws every caster).
- Collision: register simple proxy meshes with `ctx.collision.addStatic()` during `init()`; never dense render meshes.
- No per-frame allocations in `update()` (reuse vectors). Respect `ctx.quality` (`density`, `tier`, `postFX`, `shadows`).
- All user-facing text is in **French**.

## Art direction (shared visual bible)
- Stylised, chunky, sunlit, optimistic. Soft stylised PBR, **not** hard cel-shading: smooth gradients, high roughness,
  almost no metal, no pure black anywhere, shadows tinted blue-violet, warm sun.
- Strong aerial perspective: distant things fade into a pale blue haze; island feet dissolve into the cloud sea.
- Palette — sky zenith `#3f8fe8`, horizon `#bfe6ff`; clouds white with peach/lavender undersides; grass `#6cc24a` with
  yellow-green tips; rock warm beige-grey `#a89a8a` cooling to violet in shade; wood warm honey; plaster cream;
  roofs: the KayKit team colours (blue = citadel, red = market, yellow = mill, green = garden); magic = turquoise + gold;
  crystals = cyan with a magenta core.
- Dusk (timeOfDay 1): violet-blue zenith, orange-pink horizon, low sun, first stars, lanterns and windows glowing warm,
  crystals and magic glowing strongly.
- Motion everywhere, cheaply: swaying grass and banners, drifting clouds, turning mill sails, circling airship, falling water.

## Budgets (phone first — the test machine renders in software, so judge by counts, not by fps)
| | low (phone) | high (desktop) |
|---|---|---|
| draw calls | ≤ 150 | ≤ 300 |
| triangles on screen | ≤ 340 k | ≤ 800 k |
| total download (dist/) | ≤ 15 MB | |
Use `InstancedMesh` / merged geometry for anything repeated, share materials, textures ≤ 1024².
`window.__game.info()` reports draw calls and triangles **of the whole last frame** (shadow pass and post included),
plus `tier`, `backend`, `pixelRatio`, `postFX`, `timeOfDay`; `__game.breakdown()` gives scene-graph triangles per
mesh-name prefix (`world`, `city`, `hero`, `fx`…). Measured at integration (WebGL2, 960×540, worst of 19 viewpoints):
low 80 draw calls / 278 k triangles, medium 84 / 391 k, high 84 / 452 k; `dist/` 3.0 MB. With Le Fidèle as the hero
(`budget.mjs`, low tier, 1280×720): WebGL2 81 / 287 k, WebGPU 81 / 309 k (the hero itself: 2 draw calls, 11.7 k
triangles + the 1.3 k glider). The low-tier triangle limit was raised from 300 k to 340 k after the test on a real
phone showed headroom.
The treasure feature may spend 12 draw calls / 25 k triangles of the low-tier budget (see "Treasure").
`node tools/shot.mjs --script tools/scenarios/budget.mjs --params "q=low"` re-measures.

## Tools
- `npm run typecheck`, `npm run build` (typecheck + production bundle).
- `node tools/shot.mjs --out shots/<you>/name.png [--backend webgl|webgpu] [--device desktop|mobile|portrait] …`
  starts its own server, loads the game in headless Chromium, runs optional JS and saves screenshots. Read the header of
  the file for all options. Then **look at the PNG** (Read tool). Debug hooks: `__game.start()`, `.teleport(x,y,z,yaw)`,
  `.setTimeOfDay(t)`, `.cam(px,py,pz,tx,ty,tz)` (no argument = back to the chase camera), `.info()`, `.breakdown()`,
  `.frame` (frames rendered), `.frozen = true` (stops the loop), `.ctx`, `.hero()` / `.heroes()` / `.setHero(key)`
  (promise); also `__player.state()`, `__player.hero` (the `HeroModel`), `__player.studio`, `__player.autopilot` and
  `__gameplay.collectAll()` / `.collect(id)`. `--params "hero=<key>"` starts with that hero.
  Treasure hooks on `__game`: `.economy`, `.wallet()`, `.giveCoins(n)`, `.openChest(id | '*')`, `.takeCoins()`,
  `.gotoChest(id)`, `.gotoShop()`, `.buy(id)`, `.equip(id)`, `.preview(id)`, `.setPower(key, on)`, `.unlockAll()`,
  `.shop(open)`, `.shopCam('landscape' | 'portrait')` (no argument = chase camera), `.resetSave()`,
  `.mark(points, size, color)` (debug markers); `.info()` also reports `coins`, `chests`, `shopNear`, `shopOpen`.
  The tool always adds `?sync=1`: the loop then waits for the GPU to finish each frame before starting the next
  (WebGPU `queue.onSubmittedWorkDone`, WebGL `readPixels`). Without it the software GPU falls ~30 s behind the page and
  every screenshot or timing is stale. Game time is clamped to 1/20 s per frame, so scenarios wait in **frames**
  (`frames(n)`), never in milliseconds.
  The tool also fails a run on any console error/warning, any request leaving the origin, any `.wasm` request and any
  `WebAssembly.*` call.
- `node tools/hero-portraits.mjs [--heroes fidele,mage]` re-renders the picker portraits (studio pose, black and white
  flat backdrops → difference matte → transparent PNG). Run it after changing a hero's look.
- `tools/scenarios/*.mjs` are scripted checks run with `--script` (add `--dist` to test the production build):
  `tour` (fixed cameras × times of day), `moments` (what the player sees from each island), `play` (keyboard bot:
  spawn → tower updraft → belfry → glide to another island → fall → respawn), `routes` (bridges, stepping stones,
  updraft returns on foot), `collect` (crystal/updraft sanity checks, 12 crystals → finale → win card), `touch`
  (CDP multi-touch: joystick, jump, look drag, pause), `pause`, `budget`, `hitch`, `hero` (in-game pictures of the
  hero given by `hero=<key>`: chase camera at spawn, face close-up, running, jumping, gliding, optional `tod=0,1`),
  `hero-swap` (runtime swaps on the ground / running / mid-glide / concurrent / through the studio: state kept, one
  hero in the scene, no GPU leak; ten Fidèle ↔ Mage swaps), `hero-picker` (run with `--title`, any `--device`: title
  cards, close-up, « Jouer » unobstructed, pause menu swap, remembered choice, obsolete saved key and refused
  localStorage → Le Fidèle), `treasure` (every chest / coin / the rug / the shop cameras against the collision
  world, touch-to-open, 15 routes flown by the real controller, purse and shop rules, save across a reload;
  `--params "shots=1&only=placement,pickup,routes,wallet"`), `boutique` (the whole treasure loop through REAL input —
  keyboard bot on desktop, CDP joystick and taps with `--device mobile` (touch walks only the last leg to each chest:
  CDP round trips lag a few frames, too much for the 1 m lanes the keyboard run follows): three chests on foot and the needle under the
  rope bridge, the prompt, buying and wearing one item of each kind with real taps, the Double saut, a glide with the
  new sail, reload, « Rejouer », free roam, every chest paying what the spec says, a perfect run = 461 pièces; parts
  `walk,shop,fly,reload,replay,chests,heroes,budget`). `routes` takes `powers=all` (every shop power on).
  `bot.mjs` is the shared in-page keyboard bot. Run them after any change to level data, colliders or the controller.
- `node tools/hero-sheet.mjs --hero <key> --out shots/<dir>/<name>.png [--backend webgl|webgpu] [--tod 0|0.7|1]`
  renders the character sheet of a hero in the studio: turnaround in the idle pose (face, ¾ face, profile, ¾ back,
  back) and a row of poses (running mid-stride, jumping, falling, gliding with the wing open, cheering), labelled,
  each row at one scale; the ten cells are also saved in `<name>.cells/`. Real in-game shading; only the vignette is
  off. `--time "run=0.7"` changes how long a pose is simulated before the picture (or set `HeroModel.sheet`).
  A phone will use WebGPU when available and WebGL2 otherwise: **both backends must render correctly**.
- Assets (CC0, by Kay Lousberg): raw packs in `/home/user/cite-perchee/assets-src/` (not in git, read-only).
  `medieval-hexagon/Assets/gltf/**` (buildings in 4 colours + neutral, nature, props; miniature scale, one shared
  atlas texture `hexagons_medieval.png`) and `adventurers/` (5 rigged characters with ~75 animation clips each, weapons).
  Runtime files go under `public/assets/`. `@gltf-transform/*` and `sharp` are installed for build-time processing.

## Installable app (PWA)

The plain build (`npm run build` → `dist/`) is an installable app that plays offline. `tools/vite-pwa.mjs` (a Vite plugin)
adds the manifest, the icons (`public/icons/`, made by `tools/pwa-icons.mjs`), the iOS tags and a `_headers` file
(Netlify, Cloudflare Pages), then writes `dist/sw.js`, a service worker that stores **every** file of the build at the
first visit and serves them from the cache from then on: instant start, no network needed. `src/core/pwa.ts` registers
it (production build, top-level page only) and, once installed, asks the browser to keep the storage.

Updates: a new deploy changes `sw.js` (its version is a hash of all files); the browser downloads it in the background,
and the next launch switches to it with one reload at boot, never mid-game. The old cache is then deleted.

The artifact build (`npm run build:artifact`) has none of this: a sandboxed iframe cannot install an app.
The save of the installed app is its own `localStorage` (the cloud save only exists inside claude.ai).

The page is stored as `./`, never as `index.html`: Cloudflare redirects `/index.html` to `/`, and a browser refuses a
redirected response for a page (`net::ERR_FAILED`). The first version did that: the app opened once, then never again. Such
an install heals after the next deploy: its first launch still fails, but the new service worker first mends the stored page
(`mendOlder`), so the next launch opens even if the download of the new files was cut short.

Check: `npm run build && node tools/pwa-check.mjs`. Real relaunches against a server that redirects like Cloudflare
(`vite preview` does not): install, second launch, offline in every world, update, repair of a broken install.
