# Brief — gameplay (`src/game/`, `src/audio/`)
Goal: every pickup is a small reward, the sky answers the player's progress, and the finale is a moment people screenshot.

1. **Game state** (`gameModule`): implement `ctx.game.start()` (title → playing, `player.controllable = true`, emit `game:start`),
   `runTime`, crystal collection (distance test against the player's chest: position + 0.9 m, radius ≈ 1.7 m), emit
   `crystal:collected`, drive `env.timeOfDayTarget` from progress (0 at the start → ≈ 0.75 at 11/12 → 1 during the finale).
2. **Crystals** from `level.crystals`: gorgeous faceted gems (cyan shell, magenta core, HDR emissive ≥ 2 for bloom, fresnel rim),
   bobbing and turning, soft additive glow sprite and a faint light shaft or ground ring so they read from afar; airborne ones
   get a floating ring/halo that suggests "fly through me". Pickup: burst of shards/sparkles spiralling up, quick scale punch.
   All instanced / pooled — a handful of draw calls in total.
3. **Updrafts** from `level.updrafts` (the player module applies the physics — you make them visible and inviting): rising
   spiral ribbons / streaks and drifting leaves or sparkles in the column, a glowing rune circle on the ground, turquoise + gold,
   TSL-animated, readable against sky and at dusk.
4. **Guidance**: a subtle beacon/arrow or sparkle trail toward the nearest uncollected crystal when the player has been idle or
   lost for a while (optional but valuable), and a tall soft light pillar on uncollected crystals at distance.
5. **Finale** when the last crystal is taken: timeOfDay → 1, a beam of light and a bright beacon ignite on top of the belfry
   (`level.tower`), stylised **fireworks** burst over the citadel for ~12 s (instanced particles, HDR colours), dozens of
   floating **sky lanterns** rise slowly from the islands, then emit `game:win` with the time (set `phase = 'won'`,
   `player.controllable` may stay true so the player can keep flying around under the fireworks).
6. **Audio** (`audioModule`, WebAudio only, **synthesised — no audio files**): unlocked on the first user gesture (listen for
   `game:start` and a first pointerdown, in try/catch); soft wind ambience whose intensity follows altitude/gliding; a rising
   pentatonic chime per crystal (pitch climbs with the count); whoosh on glide open/close; soft thump on landing; updraft
   shimmer; a short fanfare + firework pops for the finale; master volume modest; honours `window` `cite:mute` CustomEvent
   (`detail: boolean`) and pauses when the page is hidden.

Budgets with all your content on screen: ≤ 25 draw calls, ≤ 40 k triangles (finale included).
Verify with screenshots: a crystal up close, an airborne ring, each updraft, at timeOfDay 0 and 1; the finale as a `--burst`
sequence (trigger it by teleporting onto crystals through `--eval`, or by collecting through your own code path), both backends,
one mobile `q=low`. Prove with an `--eval` probe that teleporting to each of the 12 crystals collects it and ends in `phase 'won'`.
