# « La Nuit des Zombies » — design du deuxième monde

Request (the family, in French): *« Fais un nouveau monde où on peut choisir entre l'ancien et le nouveau. Et le
nouveau monde, c'est en mode zombie où on peut trouver des armes cachées et il faut survivre à l'attaque des zombies. »*
The players are a family with children who love Fortnite, Roblox and Brawl Stars. They play on phones and computers.

## The pitch
Night has fallen on a haunted hamlet floating above the clouds. Zombies rise from the graves, burst out of giant
pumpkins and climb over the edges of the islands. You start with your bare fists; **four weapons are hidden** around
the map. **Survive five waves until dawn.** Every zombie defeated drops gold coins that go into the same purse as in
the Cité: what you earn at night, you spend at Madame Chouette's shop. The hero, the glider sail, the trail and the
powers bought in the shop (double jump, wind boots…) come along.

**Tone: cartoon and funny, never gory or scary-for-real.** Blocky Roblox-like zombies (they match Le Fidèle, the
player's own blocky drawing), mint-green skin, ragged colourful clothes, glowing yellow-green eyes, arms stretched
forward, a wobbly comic walk, silly groans. No blood, no body parts: a defeated zombie spins, squashes and **pops into
a puff of green smoke and sparkles** with a coin or two. Hits flash white and knock zombies back; a big hit sends them
flying off the island with a comic tumble. The night is beautiful, not grim: deep blue-violet sky, a huge moon, stars,
warm lanterns and glowing jack-o'-lanterns, a low mint-green mist between the graves, fireflies.

## Choosing the world
- `src/core/worlds.ts`: `WorldKey` = `cite` | `zombies`, `WORLDS` (French names and lines), `chooseWorld()`
  (`?monde=` → `localStorage['cite-perchee:monde']` → `cite`), `switchWorld(key)` (stores + reloads the page).
- **Title screen**: a « Monde » plate with two big cards (picture + name + one line): « La Cité Perchée » and « La Nuit
  des Zombies ». Choosing the other world reloads the page into it (a short « Chargement… » is fine). The current
  world's card is highlighted. Same interaction rules as the hero picker (mouse, touch, keyboard Tab / ←→ / Entrée).
  The cards must not cover « Jouer », the hero plate or the control chips, in landscape and portrait.
- **Pause menu**: « Changer de monde » (the other world), asked twice like « Recommencer ».
- Picture of each world: `public/assets/ui/monde-cite.png`, `public/assets/ui/monde-zombies.png` (≤ 60 kB each,
  rendered from the game by a tool, like the hero portraits).

## The map (src/core/level-zombies.ts — `ZOMBIE_LEVEL`)
Same `LevelData` shape as the Cité + `zombies` (caches, spawns, potions, moon). Islands:
| id | name | role |
|---|---|---|
| `hameau` (0, 0) top 50, flat 26 | Le Hameau Maudit | spawn by the well; crooked houses with lit windows around a square; the blacksmith (sword); **La Tour du Guet** (`level.tower`, 20 m) with an updraft beside it (`u_guet`) up to its platform (crossbow) |
| `cimetiere` (54, −14) top 46, flat 15 | Le Vieux Cimetière | bridge from the hamlet; graves (zombies rise there), iron fence, dead trees, a crypt at the back (axe) |
| `potager` (−48, −26) top 48, flat 12 | Le Potager aux Citrouilles | bridge from the hamlet; giant pumpkins (zombies burst out), scarecrow, a heart potion |
| `chapelle` (−36, 38) top 56, flat 9 | La Chapelle en Ruine | no bridge: glide there from the top of the tower; the magic staff on the altar |

Bridges: `b_cimetiere`, `b_potager` (rope bridges as in the Cité, maybe with lanterns). No shop, no chests, no
crystals in this world (`LevelData.shop` is a placeholder that nobody builds or opens when `ctx.world === 'zombies'`).
The world team may move positions to fit the real geometry (keep ids and counts) and re-checks them against the
collision world.

## Night and dawn — `ctx.env.timeOfDay` in this world
In the zombie world `timeOfDay` keeps the rule "**1 = everything that glows glows the most**": **1 = deep night**
(moon, stars, lanterns and windows bright), **0.5 = the sky starts to pale** (violet → pink at the horizon),
**0 = sunrise** (soft pink-gold dawn, lanterns off). zombies/ writes `timeOfDayTarget` (1 at the start of the night, a
step toward 0 after each wave, 0 when dawn comes); world/ eases and draws it with a night palette of its own
(`ctx.world === 'zombies'`), and lights the night with a moon directional light (the one shadow light, direction from
`level.zombies.moon`) plus a cool ambient; lanterns, windows and pumpkins are the warm accents. Fog: blue-violet,
denser; mint mist lying low in the cemetery. Readability first: the hero and the zombies must always stand out
against the ground at night (rim light, eyes that glow).

## Survival rules (src/zombies/ — the zombies team)
- **5 waves.** Before each wave, a calm of 15 s (`stage: 'calme'`, `countdown`), 25 s before the first one (time to
  find the sword). Then `stage: 'vague'`: the wave's zombies appear a few at a time from the spawn points (graves,
  pumpkins, island edges), preferring the spawns of the player's island and its neighbours, never in sight within
  8 m of the hero. A wave ends when all its zombies are defeated. After wave 5: `stage: 'aube'`, the sun rises
  (timeOfDayTarget → 0), the remaining zombies (if any) crumble into sparkles, `phase = 'won'`, a victory card.
- Suggested waves (tune for fun, aim: a child finishes the night in 8–12 minutes, dies sometimes on wave 4–5):
  1: 6 normal · 2: 10 normal + 2 rapides · 3: 12 normal + 4 rapides + 1 costaud · 4: 14 + 6 + 2 · 5: 14 + 7 + 3 **+ the boss**.
  At most 12 zombies alive at once on the low tier, 18 above.
- **The boss, Cornéclair** (provisional name; `src/zombies/boss/`, numbers in tuning.ts `BOSS`): comes in a bolt of
  lightning during the last wave, after the first six zombies. Dawn only comes once he is beaten. Claw and lightning,
  always announced, one heart each; 100 hit points; 60 coins. Design: docs/design/arene.md, « Cornéclair ».
- **Zombies**: `normal` (walks 2.6 m/s, 3 fist hits, 2 sword hits), `rapide` (small, runs 4.6 m/s, 1 sword hit),
  `costaud` (big and slow 1.8 m/s, many hits, knocks the hero back further). They walk toward the hero, cross bridges
  (no jumping between islands, except a costaud's short hop is fine), push each other apart, cannot climb the
  tower or reach the chapel except through its two edge spawns. A zombie that falls off an island is defeated.
- **Hearts**: 5. A zombie touching the hero takes 1 heart (costaud: 2), then the hero is invincible 1.2 s (blinks)
  and is knocked back. Falling into the clouds: respawn on the island, −1 heart. 3 heart potions on stands, back at
  the start of every wave (+1 heart, never above the max). 0 hearts: `phase = 'lost'`, card « Les zombies t'ont eu ! »
  with « Réessayer » (`ctx.zombies.restart()`: same page, new night) and the stats.
- **Weapons** (`src/core/weapons.ts` for names; tuning in src/zombies/): hidden in 4 caches (`level.zombies.caches`),
  each a glinting weapon rack with a soft glow that can be seen from afar but not from everywhere. Touch it → the
  weapon is taken **and put in hand**, a big « Épée trouvée ! » moment. Kept until the end of the run.
  - Poings: short reach, pushes back, weak (fun but you want a weapon).
  - Épée (near the spawn, the blacksmith): quick slashes in a front arc.
  - Hache (crypt of the cemetery): slower, a spinning strike all around, huge knock-back.
  - Arbalète (top of the watchtower): bolts at the nearest zombie in front (auto-aim cone ~35°, 25 m), fast cadence.
  - Bâton magique (chapel): fireballs with a small area burst; the strongest.
  Infinite ammunition (no reloading to manage), a cadence shown by `ready`.
- **Aiming is automatic** (phones first): melee hits what is in front of the hero; the hero turns toward the nearest
  zombie within reach when striking. Ranged weapons pick the nearest zombie in a cone in front of the *camera* (or
  the hero when not moving the camera), else shoot straight ahead.
- **Coins**: each zombie defeated drops 1 pièce (costaud 3, the boss 60), +10 per wave survived, +50 at dawn
  (`ctx.economy.addCoins(n, 'zombie', position)`); the coins fly to the purse as in the Cité.
- **Shop powers apply** (they live in `ctx.economy.loadout.mods`, used by the shared controller): double jump to
  escape, wind boots to run, cloud feather to glide longer. Sail and trail are drawn as in the Cité.
- The **hero** holds the weapon in hand (a KayKit weapon model attached to the hand anchor) and plays a strike / shoot
  pose; this is shared hero code plus a small attack pose in each hero (`fidele`, `mage`).

## Controls
| | keyboard / mouse | gamepad | touch |
|---|---|---|---|
| attack | left click (while playing; the click that grabs the pointer does not attack), **F** | X or RT | a big round « attaque » button next to « saut » (shows the weapon's icon and its readiness ring) |
| change weapon | 1–5, Q (next), wheel | LB / RB | tap the weapon bar |
`InputState.attackHeld / attackPressed / weaponCycle / weaponSlot` (one-shots reset by main.ts each frame).
Holding attack repeats at the weapon's cadence.

## HUD (in this world, instead of crystals / chests / purse prompts)
- Top left: hearts (5 hearts, a lost heart pops; low-heart pulse).
- Top centre: « Vague 2 / 5 » + « 7 zombies » left, or during the calm « Prochaine vague dans 12 s » / « Prépare-toi ! ».
  Big banners: « Vague 1 ! », « Vague terminée ! », « Dernière vague ! », « L'aube se lève ! ».
- Bottom (centre on desktop, above the buttons on phones): the weapon bar — one slot per weapon (owned ones lit,
  unknown ones as « ? » silhouettes), the one in hand highlighted; tap / click to choose.
- A small hint line with an arrow toward the nearest cache not found yet (`ctx.zombies.hint`): « Le forgeron a laissé
  quelque chose près de son enclume… ».
- The purse pill stays (coins earned at night).
- Victory card « Tu as survécu à la nuit ! » (zombies defeated, time, coins earned, weapons found) with « Rejouer »
  (new night) and « Retour à la Cité » (switchWorld('cite')). Defeat card « Les zombies t'ont eu ! » (« Réessayer »,
  « Retour à la Cité »).

## Budgets (phone first — same machine limits as the Cité)
Whole frame, low tier: **≤ 150 draw calls, ≤ 340 k triangles** with 12 zombies on screen and every effect going.
- Zombies: drawn with **InstancedMesh** (one instanced mesh per body part / material, or one merged skinned-free
  instanced body with per-instance pose matrices): **≤ 10 draw calls for all zombies** (both passes); blob shadows
  instanced; zombies cast real shadows only on high tier. No per-frame allocation.
- Weapons projectiles / sparks / smoke: pooled, one or two draw calls.
- The hamlet dressing must stay under the Cité's numbers (it is smaller).

## Ownership for this feature
| Path | Team |
|---|---|
| `src/core/*`, `src/main.ts`, this document | lead |
| `src/core/level-zombies.ts` (positions only), `src/world/`, `src/city/`, `tools/build-assets.mjs`, `public/assets/kit*` | **monde** (the map, the night) |
| `src/zombies/`, `src/audio/`, `src/player/` (weapon in hand, attack pose plumbing), `src/player/heroes/*` (attack pose only), `public/assets/zombies*` | **zombies** (rules, zombies, weapons, combat) |
| `src/input/`, `src/ui/`, `public/assets/ui/monde-*` | **interface** (world picker, HUD, cards, attack button) |
Every module branches on `ctx.world` where the two worlds differ; **the Cité must stay exactly as it is** (its tests
must still pass: `boutique`, `treasure`, `collect`, `play`, `hero-picker`, `touch`).
