# Brief — player (`src/player/`, `src/physics/`, `public/assets/characters/`)
Goal: moving must feel great within 5 seconds — responsive, bouncy, and gliding off the belfry must be a joy.

1. **Collision world** `src/physics/` implementing `CollisionWorld` (types.ts) on `three-mesh-bvh`: `addStatic` collects
   meshes, `build()` merges them (world space) into one BVH, `raycast()` works; add what your controller needs
   (capsule shapecast / depenetration) as extra methods on your own class. Works with any geometry others register.
2. **Character**: choose the best hero from `/home/user/cite-perchee/assets-src/adventurers/Characters/gltf/*.glb` (inspect
   them and their clip names), strip unused clips at build time with gltf-transform into `public/assets/characters/hero.glb`
   (target ≤ 1.2 MB, no compression extensions — no WASM decoders), scale to ≈ 1.8 m, cast shadows, hide any attached
   weapons/props that look wrong. Animation state machine with cross-fades: idle, run, jump up, fall, land, glide.
   A procedural, colourful **glider** (cloth wing / hang-glider, team colours, pops open with a springy scale, slight flutter)
   — the glide pose can reuse a falling/hanging clip plus procedural lean.
3. **Controller** (kinematic capsule, fixed-timestep friendly): acceleration/deceleration with snappy turning, run ≈ 7 m/s,
   jump apex ≈ 2.2 m with variable height, coyote time, jump buffering, air control, slopes up to ~45° (bridges slope ~15°),
   step-up over small ledges, slides off steeper rock, no tunnelling at glide/fall speeds, no jitter standing still.
   **Glide**: pressing jump while airborne toggles the glider (holding also works for touch); forward speed ≈ 12 m/s, sink
   ≈ 2.2 m/s, banked turns, closes on landing. **Updrafts** (`level.updrafts`: vertical cylinders): inside one, vertical
   speed eases to `strength` upward and the glider auto-opens, emit `player:updraft` on entry, set `inUpdraft`.
   Fill every field of `ctx.player` each frame, maintain `lastIsland` (nearest island whose top you stand on), implement
   `teleport`/`respawn`. Falling below `level.killY`: emit `player:fall`, freeze ~0.6 s (the UI fades), respawn at the
   island's `respawn` point, emit `player:respawn`. Emit `player:jump`, `player:land` (with speed), `player:glide`.
   Ignore input while `controllable` is false (but still apply gravity/animation).
4. **Camera rig**: third-person spring arm (distance ≈ 6–7 m, slightly above the shoulder line), yaw/pitch from `ctx.input.look`,
   pitch clamped, smooth follow, collision avoidance (raycast so it never clips into buildings/rock), gentle auto-recentring behind
   the movement direction when there is no look input for a moment (essential on touch), pulls back and widens FOV a little while
   gliding, portrait-aware FOV (keep the horizontal view usable on a tall phone screen). Title phase (`game.phase === 'title'`):
   slow cinematic orbit showing the citadel and belfry; `'won'`: slow orbit around the player. Never fight `ctx.cameraOverride`.
5. Small juice if time allows: dust puff on landing, wind streaks or wing-tip trails while gliding, squash & stretch on jump.

Verify by driving the game: `tools/shot.mjs --keys` and `--eval` (e.g. teleport above the belfry, hold Space, burst of
screenshots while gliding; run across the bridge; walk into a wall; fall into the clouds). Check numbers through
`__game.info()` and custom `--eval` probes (positions over time) — prove jump height, glide ratio (must reach at least 5:1),
that updraft `u_tower` carries the player onto the belfry platform, and that from the platform a glide reaches the `watch`
island. Both backends.
