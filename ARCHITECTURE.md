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
| `src/player/`, `src/physics/`, `public/assets/characters/` | player | collision world, character, controller, glider, camera |
| `src/input/`, `src/ui/` | interface | keyboard/mouse/gamepad/touch, HUD, title & win screens |
| `src/game/`, `src/audio/` | gameplay | crystals, updrafts (visuals), progression, finale, synthesised audio |

`src/core/types.ts` is **the contract** and `src/core/level.ts` is the **single source of truth** for gameplay
positions (islands, bridges, updrafts, crystals, tower, spawn). Read both first. If you need a change there,
do not edit: put it in your final report (`contractRequests`).

Each module exports one `GameModule` (see `src/main.ts` for names and order). Init order = update order:
`input → game → player → world → city → ui → audio`. A module may be split into as many files as needed
inside its directory, but keeps the export name used by `main.ts`.

## Conventions
- Units: metres, Y up. Character ≈ 1.8 m. `yaw`: `object.rotation.y = yaw`, forward = (sin yaw, 0, cos yaw).
- `ctx.env.timeOfDay` 0 → 1 (midday → golden hour ≈ 0.7 → dusk 1). `game/` writes `timeOfDayTarget`, `world/` eases and
  applies it, everyone else reads it (lanterns, windows, UI tint…). Every visual must look good at 0, 0.7 and 1.
- **Bloom convention**: the post pipeline blooms HDR values above ~1. Things that should glow (crystals, lanterns, magic,
  sun) use emissive/colour intensities ≥ 2; ordinary lit surfaces must not exceed 1.
- Shadows: exactly one shadow-casting directional light (owned by `world/`). Set `castShadow`/`receiveShadow` on your meshes
  sensibly (big static things cast; tiny props and grass do not).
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
| triangles on screen | ≤ 300 k | ≤ 800 k |
| total download (dist/) | ≤ 15 MB | |
Use `InstancedMesh` / merged geometry for anything repeated, share materials, textures ≤ 1024².
`window.__game.info()` reports draw calls and triangles.

## Tools
- `npm run typecheck`, `npm run build` (typecheck + production bundle).
- `node tools/shot.mjs --out shots/<you>/name.png [--backend webgl|webgpu] [--device desktop|mobile|portrait] …`
  starts its own server, loads the game in headless Chromium, runs optional JS and saves screenshots. Read the header of
  the file for all options. Then **look at the PNG** (Read tool). Debug hooks: `__game.start()`, `.teleport(x,y,z,yaw)`,
  `.setTimeOfDay(t)`, `.cam(px,py,pz,tx,ty,tz)`, `.info()`, `.ctx`.
  A phone will use WebGPU when available and WebGL2 otherwise: **both backends must render correctly**.
- Assets (CC0, by Kay Lousberg): raw packs in `/home/user/cite-perchee/assets-src/` (not in git, read-only).
  `medieval-hexagon/Assets/gltf/**` (buildings in 4 colours + neutral, nature, props; miniature scale, one shared
  atlas texture `hexagons_medieval.png`) and `adventurers/` (5 rigged characters with ~75 animation clips each, weapons).
  Runtime files go under `public/assets/`. `@gltf-transform/*` and `sharp` are installed for build-time processing.
