# Brief — world (`src/world/`)
Goal: the "wow" of the first second — rock spires rising out of a luminous sea of clouds under a huge stylised sky.

Deliver `worldModule`:
- **Sky**: dome with a TSL gradient (zenith → horizon), sun disc + glow, soft stylised high clouds; stars and a warm horizon
  band at dusk. Everything driven by `ctx.env.timeOfDay` (ease it toward `timeOfDayTarget`, ~2–3 s). Write `env.sunDirection`.
- **Light**: one directional sun (the only shadow caster) + hemisphere/ambient fill, colours and angles by timeOfDay
  (midday crisp → golden hour long warm shadows → dusk soft violet with enough fill to play). Shadow camera follows the player
  (`ctx.player.position`) with a tight ortho box (≈ 60–80 m) and texel snapping; `quality.shadowMapSize`; no shimmering, no acne.
- **Fog / haze**: distance + height fog that matches the sky colour at every timeOfDay (TSL `fogNode`), so far islands read as
  pale silhouettes and island feet melt into the clouds.
- **Cloud sea** at `level.cloudY`: thick, soft, slowly drifting stylised clouds to the horizon (layered displaced planes and/or
  instanced puffs — your choice), lit by the sun colour, pink/orange at dusk. Plus a few big drifting cloud puffs at island
  height and far floating rocks/spires on the horizon for depth.
- **Islands** from `level.islands`: procedural stylised rock spires — a walkable top that is exactly flat at `topY` within
  `flatRadius` (guaranteed by the contract), an irregular grassy rim/overhang out to ~`radius`, then chunky faceted rock
  tapering down into the clouds (strata, ledges, vertex-colour gradient warm → violet toward the bottom, hanging roots/vines
  welcome). Tops: grass with painted variation (paths/dirt patches hints are fine), the citadel top is mostly a cobbled plaza
  in its centre (r ≲ 14) with grass toward the rim. `theme: 'rock'` islands are small bare stepping stones.
- **Vegetation**: instanced grass tufts and flowers swaying with `env.wind` (write `env.wind`), density × `quality.density`,
  none on the plaza, bridges ends or steep rock. No shadows cast by grass.
- **Waterfalls**: at least two (e.g. off the citadel rim and the garden island) — scrolling stylised TSL water sheets falling
  into the clouds with mist at the bottom; a small stream/pond feeding them is a bonus.
- **Bridges** from `level.bridges`: sagging suspended rope bridges (planks, ropes, posts at both ends, slight sway is optional
  but the collider must not move). Collider: a walkable ramp following the plank line exactly from `from` to `to`, plus invisible
  side walls ~1.2 m high so a phone player does not fall off by accident.
- **Collision**: register low-poly proxies — island tops (solid discs covering at least `flatRadius`, matching what is visible
  at the rim) and rock sides so the player cannot walk through a spire.
- Ambient life if budget allows: a flock of birds, drifting pollen/leaves.

Stay inside the budgets with everything of yours on screen: ≤ 45 draw calls and ≤ 150 k triangles on `low`.
Verify with screenshots: wide shots (`--cam`) of the whole archipelago, a player-height view on the plaza, a view from under,
each at timeOfDay 0, 0.7 and 1, on both backends, and one `--device mobile --params q=low`.
