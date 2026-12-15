# Coffres, pièces d'or et boutique « Chez Chouette »

Design and contract of the treasure feature. The player's request, verbatim intent: *« designer une boutique et des
coffres avec des pièces d'or qu'on récupère dedans. Et après, on peut dépenser les sous dans la boutique. »*

Status: **built and assembled** (branch `feature/boutique`): the four builders' work (economie, boutique-ui, echoppe,
effets — see [§ 12](#12-qui-construit-quoi)) is merged and tested end to end by `tools/scenarios/boutique.mjs`
(real input: chests on foot → shop → buy and wear → powers → reload → « Rejouer »; every chest; the world's total).
Assembly changes are listed in [§ 15](#15-assemblage). Data lives in `src/core/level.ts` (chests, coins, shop) and
`src/core/catalogue.ts` (items); if this document and those files ever disagree, **the files win**.

---

## 1. L'expérience

You wake up on the Place du Beffroi and a wooden chest glints five metres ahead. You run into it: it squashes, the
lid pops, ten real gold coins fountain up, hang, then chase your hero with a rising *ding-ding-ding* while a gold
counter slides in under the crystals and ticks up one by one. « Des pièces d'or ! Madame Chouette t'attend au
Marché. »

From then on La Cité Perchée is also a treasure hunt. **18 chests** refill at every run: wooden ones tucked behind
the things you walk past, golden ones on roofs, in a tree, on a rock needle under the rope bridge and under three
striped balloons hanging on the best glide lines, and two royal ones that ask for nerve. A chest never has a light
pillar (pillars are the language of crystals): it *glints*, it *hums* when you are close, and the sky itself helps —
every crystal darkens the day and makes the glints brighter.

On the Marché, the little curtained stage has become **« Chez Chouette »**. Madame Chouette, a plump owl with round
glasses and a red scarf, hoots when you step on her golden rug; one tap on « Boutique » and the world turns into a
fitting room: your own hero floats in front of the stage with the glider open, every card you tap dresses him at
once, and buying sends coins flying to the owl — « Chouette ! Elle te va trop bien ! ». She sells **glider sails**
(voiles), **wing-tip trails** (sillages) and four small **powers**; two treasures cannot be bought at all and are
worn straight out of a royal chest.

« Rejouer » empties the chests and brings the crystals back, but the purse, the purchases and the treasure notebook
stay — and after the finale you keep exploring the dusk city, when chests shine best.

Pillars of the design:
- **One thumb.** A chest opens by touching it. The shop opens with one big button next to the jump button. Nothing
  is hover-only, nothing is keyboard-only.
- **Crystals move the sky, coins dress the hero.** Two counters, two rewards, no coins for crystals (except the
  finale prize), no crystal gates on chests.
- **Fair powers.** Every chest is reachable with nothing bought; powers only make the city more forgiving.
- **Nothing is ever lost.** No coin loss on falling or quitting. The purse is credited the instant a chest is touched.
- **Fun with no save at all.** One sitting earns up to 461 pièces and can spend them in the same run.

## 2. Les coffres

### 2.1 Trois sortes

| Tier (`ChestTier`) | Name | Pays | Look | Where |
|---|---|---|---|---|
| `bois` × 7 | Coffre en bois | 10 | honey wood, iron bands, gold lock, 0.9 × 0.7 × 0.6 m | on the ground, found by walking around things |
| `dore` × 9 | Coffre doré | 25 | market-red lacquer, gold bands, ×1.1 | roofs, tree top, rock needle, tower bowl — 3 of them hang under a **red-and-cream striped balloon** (`airborne`) |
| `royal` × 2 | Coffre royal | 50 + one exclusive item | midnight blue and gold, glowing turquoise gem lock, ×1.3 | the deep needle below the Place, the lookout of la Vigie |

There is no chest or coin in the asset kit: both are procedural (chunky, bevelled, in the city palette, soft PBR,
no pure black, almost no metal — the gold is warm yellow with a fresnel rim and an emissive glint ≥ 2 at dusk).

### 2.2 Où ils sont

Every position was measured against the collision world of the running game and every route below was flown by a
bot through the real controller (`tools/scenarios/treasure.mjs`, 15 routes, all pass). `y` is the chest's base.

| id | Tier | Position (x, y, z) | Name (Carnet) | How to reach — verified | Riddle (Carnet, until found) |
|---|---|---|---|---|---|
| `k_bienvenue` | bois | 2, 60, 11 | Le coffre de bienvenue | 5 m in front of the spawn, in the first camera view, 5.2 m from the first crystal. Teaches chest → coins → purse in 15 s | Juste devant toi, au réveil. |
| `k_taverne` | bois | 24.2, 59.86, 5.2 | Derrière la taverne | walk round the tavern: a 3 m grass strip between its back wall and the rim; invisible from the plaza, visible from the market bridge | Je me cache derrière la maison qui sent bon la soupe. |
| `k_beffroi` | bois | −11.9, 60, −14.2 | Derrière le Beffroi | walk round the tower, between the firs | Fais le tour de la grande tour, côté sapins. |
| `k_toit_taverne` | doré | 19.9, 71.17, 3.4 | Le toit de la taverne | flat stone top by the chimney, 11 m above the plaza. Glide from the belfry top (east opening) or from the belfry updraft; the bunting from the belfry ends on this roof | Suis les fanions du Beffroi jusqu'à la cheminée qui fume. |
| `k_plongeon` | **royal** | 34.0, 25.2, 27.4 | Le Grand Plongeon | a natural rock needle 35 m **below** the plaza, between the Place and la Vigie (plank nest `p_plongeon`). Jump off the spawn terrace or off la Vigie, float down, fold the wing above it. Pickup radius 2.4 m. Gives **Voile Royale** | Tout en bas, entre la Place et la Vigie. Il faut oser plonger ! |
| `k_pont` | doré | 44.8, 41.87, −11.6 | Sous le pont de corde | a rock needle 2.4 m beside the bridge deck and 11.7 m below it, at ¾ of the span (plank nest `p_pont`). Hop over the hand rope (1.25 m, the jump is 2.2 m) and float down. Coin trail `t_pont` hangs from the rail to the chest. Radius 2.4 m | Les gens du Marché me marchent au-dessus de la tête. |
| `k_auvent` | bois | 62.0, 54.79, −25.2 | Sur l'auvent jaune | the yellow stall's awning; the crate stairs next to it already exist and led to nothing | Une caisse, deux caisses… et hop, sur le toit rayé ! |
| `k_toit_rouge` | doré | 60.8, 61.5, −29.0 | Le grand toit rouge | ridge of the tall red house, by the chimney. Too high from the plaza rim or the bridge (a glide arrives 7 m too low): come from the belfry top, east opening | Sur la plus haute maison du Marché. Viens par le ciel ! |
| `k_moulin` | bois | −70.5, 54, 23.3 | Derrière le moulin | the mill hides it from the bridge | Fais le tour des grandes ailes. |
| `k_chapeau` | doré | −64.3, 68.89, 23.2 | Le chapeau du moulin | the stone cap on top of the mill (walkable; the sails have no collider). Glide from the belfry top, west opening | Plus haut que les ailes qui tournent. |
| `k_kiosque` | bois | −21.4, 40.2, −78.6 | Sous le kiosque | centre of the garden pavilion, under its lamp | À l'ombre, sous la lanterne du jardin. |
| `k_cerisier` | doré | −33.3, 45.6, −62.7 | Dans le cerisier | flat top of the pink tree by the pond (canopy collider Ø 4 m). Jump-glide from the last stepping stone (arrives 3 m above it; coin trail `t_pierres` shows the line) or drift from the garden updraft | Dans l'arbre rose, près de l'étang. |
| `k_mage` | bois | 14.2, 35.98, 76.8 | Derrière la tour du mage | behind the crooked tower, on the rim | Le mage ne regarde jamais derrière sa tour. |
| `k_tour` | doré | 20.0, 48.0, 78.1 | Dans la tour brisée | the top of the broken tower is a bowl (floor 48.0, rim 49.0) under the floating roof and its heart of light. Rise in the Mage's updraft and slide 10 m sideways; coin trail `t_mage` | Entre le bas et le haut de la tour cassée. |
| `k_vigie` | **royal** | 44.8, 71.5, 38.8 | Le nid de la Vigie | the lookout deck is 3.4 m up, the ladder is decorative and a jump is 2.2 m: land on it from the air (Mage's updraft → 16 m to spare; belfry top, north opening → 3.5 m to spare). Gives **Sillage Comète** | L'échelle est trop courte. Il faut arriver par le ciel ! |
| `k_ballon_est` | doré, balloon | 24.5, 80.0, 24.1 | Le ballon de l'Est | on the line belfry top (north opening) → la Vigie; from it you look straight down on the Grand Plongeon. Radius 2.6 m, no collider: fly through | Du haut du Beffroi, vole vers la Vigie. |
| `k_ballon_sud` | doré, balloon | −17, 82.0, −44 | Le ballon du Sud | on the line belfry top (south opening) → Jardins, above the stepping stones | Du haut du Beffroi, vole vers les Jardins. |
| `k_ballon_retour` | doré, balloon | 15.5, 90.2, 48.8 | Le ballon du retour | on the line top of the Mage's updraft → Place du Beffroi: teaches the shortcut home | Monte dans le vent du Mage, puis rentre à la Place. |

Placement rules (checked by the scenario): ground under every chest (± 8 cm; perches: the rock is 15 cm below the
planks), nothing closer than 0.6 m sideways, ≥ 3 m from any crystal (closest: `k_vigie` 5.0 m, `k_bienvenue` 5.2 m),
≥ 1.5 m outside any updraft column (closest: 9.1 m), ≥ 3 m from any respawn point, ≥ 4.5 m from the shop rug, ≥ 4 m
from another chest, ≥ 6 m above the kill plane (`k_plongeon`: 11 m).

**The way back from a needle** (`k_pont`, `k_plongeon`) is to jump into the clouds: the controller ignores ground more
than 1.5 m below an island top, so the respawn is the island you came from. The first time, a toast says
« Pour repartir : saute dans les nuages ! ».

**Perches.** `level.perches` asks city/ for two small plank nests (2.6 m square, walkable top exactly at the `y`
given) on the two needles, whose natural tops are only ≈ 1.5 m wide.

### 2.3 Comment ils s'ouvrent

Touch to open, no button. Swept test (like the crystals) between the hero's chest (feet + 0.9 m) and the chest's
centre (base + 0.5 m): radius 1.7 m on the ground, 2.4 m on a needle, 2.6 m for a balloon. Works while walking,
falling or gliding, in phases `playing` and `won`. Ground chests are solid (box collider registered in `init()`),
balloons are not. The player is never frozen.

| t (s) | What happens |
|---|---|
| ≤ 14 m | « chant du coffre »: a soft two-note music box, louder when closer (heard through walls) |
| ≤ 3 m | the chest rattles and hops, the lid chatters open 5° on a slit of gold light |
| 0.00 | **contact** — `economy.inFlight += coins`, then `economy.openChest(id)`: the purse is credited now, quitting loses nothing. Squash to 0.8, three shakes, latch « clac », `navigator.vibrate(15)` in try/catch |
| 0.25 | **pop** — lid springs to 115° and settles at 100°, body stretches to 1.25, gold flash, ring of sparks, « ta-da » (3 / 5 / 8 notes by tier) |
| 0.25 → ≤ 1.15 | **fountain** — one 3D coin per pièce (10 / 25 / 50) spouts in a cone, 3 m up, spinning; spacing min(30 ms, 0.9 s ÷ n) |
| +0.55 each | **magnet** — each coin curves into the hero wherever he has run or flown to (0.35 s). Arrival = `economy.inFlight--`, event `coin:landed`, one « ding » one step higher on the pentatonic scale (≤ 14 per second), +1 on the counter, a tiny gold spark on the hero |
| ≈ 1.6 / 2.1 / 2.6 | last coin: small chord, the purse pill shines. The chest stays open, dim, silent: readable as « déjà ouvert » |

Extras: a balloon chest pops its balloon into red and cream confetti and the shell drops into the clouds while the
coins trail the gliding hero like a comet tail. A royal chest adds a turquoise flash and the reward card
« Coffre royal ! Tu gagnes la Voile Royale » — the item is worn at once, even in mid-flight (the wing re-pops in its
new colours). Coins are stateless on the GPU like the spark pool (birth position, velocity, start time; the last
45 % of the flight blends toward a hero-position uniform) — fallback if a backend misbehaves: 64 preallocated
instance matrices animated on the CPU.

### 2.4 Comment on les remarque

1. **Glint** — a four-point gold star flash of 0.5 s every 4–7 s (random phase per chest), with a minimum on-screen
   size so it still reads at 100 m; additive and depth-tested, so only with line of sight. Royal chests alternate
   gold and turquoise. Through the existing `Glows` / `SparkPool` (no new draw call).
2. **Dusk** — the flash interval halves and a soft gold halo fades in with `timeOfDay`: the crystals make the hunt
   easier without ever solving it. Chest signals stay clearly weaker than crystal signals (no pillar, ever).
3. **Sound** — the « chant du coffre » within 14 m.
4. **Balloons** are obvious by design; each one marks a route.
5. **Fils de pièces** — three short trails of loose coins, each teaching one trick (§ 3).
6. **Le Carnet** (shop tab, free) — the 18 riddles, grouped by island; a found chest shows its name and a tick.
7. **La Boussole à trésors** (30 pièces) — standing still for 2 s sends a string of gold sparkles toward the nearest
   closed chest (same mechanism as the crystal wisp, gold instead of cyan, every 4 s); `economy.compass` also feeds an
   optional HUD chip « 23 m ↑ ».
8. No HUD marker, no minimap. The win card says « Coffres 9/18 ».

## 3. Les pièces

| Source | Count | Each | Total |
|---|---|---|---|
| Coffres en bois | 7 | 10 | 70 |
| Coffres dorés (3 under balloons) | 9 | 25 | 225 |
| Coffres royaux | 2 | 50 | 100 |
| Pièces en l'air (three trails) | 16 | 1 | 16 |
| « Le Trésor de la Cité » (last crystal, `level.finalePrize`) | 1 | 50 | 50 |
| **A perfect run** | | | **461** |

Loose coins (`level.looseCoins`, pickup radius 1.5 m, spin and bob in the shader, a « ting » that climbs along the
trail):
- `t_pont` (6) — a string hanging just outside the hand rope, from rail height down to the needle: « saute ici ».
- `t_pierres` (5) — the glide line from the last stepping stone to the top of the cherry tree.
- `t_mage` (5) — from the Mage's updraft into the bowl of the broken tower.

Deliberately absent: coins lying everywhere (the request is coins *from chests*; few, big moments keep each coin
meaningful), any coin loss, time bonuses (they would set speed against treasure hunting), coins per crystal.
Reloading the page to re-open the welcome chest pays 10 pièces per ~20 s — about what playing pays; accepted.

**The coin**: a chunky 10-sided disc with a star stamped on it (≈ 40 triangles), one instanced pool of 80
(64 fountain + 16 loose) = 1 draw call ≈ 3.2 k triangles.

**The purse (HUD)**: a gold pill « ● 120 » under the crystal counter, at ≈ 70 % of its size (crystals stay the main
quest). Hidden until the first coin, then slides in for good. It shows `economy.coins − economy.inFlight`, pops on
every `coin:landed`, and a « +10 » chip floats off it per chest. In the shop the same number sits in the header, larger.

## 4. La boutique « Chez Chouette »

**Where** (`level.shop`): Quartier du Marché, on the existing wooden stage with the red and cream curtain — stage
centre (57.33, 52.76, −11.76), facing the maypole, 7 m to the left of the bridge arrival. No new building: the
crystal on the bridge already pulls every first session there within about 3 minutes.

**Dressing** (city/): a hanging sign « CHEZ CHOUETTE » on the beam; a big gold coin turning slowly on top of the frame
(≈ y 57.5) — the landmark seen from the Beffroi, glowing at dusk; a short counter with a brass scale, a coin chest
(the till) and three display items; two warm lanterns that light at dusk; the **golden rug** with a rune border on the
grass in front of the step (`shop.rug`, centre (59.66, 52, −14.64)). Nothing new casts a shadow on the low tier.

**Who**: **Madame Chouette**, a plump procedural owl (≈ 900 triangles, one mesh, transform-only animation) with round
glasses and a red market scarf, perched on the front corner of the stage on the bridge side (`shop.merchant`). She
bobs, blinks, turns her head to follow the hero within 12 m, hoots and flaps on `shop:near`, flaps on `shop:bought`,
tilts her head on `shop:refused`. The pun is the brand: « C'est chouette ! ».

**Entering**: within 2.4 m of the rug centre, on the ground and slower than 4 m/s → `shop:near` (leaves beyond 3.4 m).
Then:
- touch: a gold pill **« BOUTIQUE »** (bag icon, ≥ 64 px tall) above the jump button, 0.25 s after `shop:near`;
- a speech bubble above the owl, « Hou hou ! Viens voir ! », clickable too (not on touch screens: projected from
  the owl's head it can land right next to the jump button, and the prompt is the touch target);
- keyboard **E** (key chip shown on the pill), gamepad **Y** (`inputBridge.onInteract`).

It never opens by itself (players run past the stage all the time) and jump stays jump.

**While open** (`economy.shop.open`): not a pause — the world, the owl and the hero keep moving. ui/ blocks gameplay
input; game/ stops the run clock (shopping never costs record time); player/ moves the hero to `shop.fitting`
(hovering 0.6 m above the rug as in an updraft, glider open, slowly turning, trails streaming) and eases the camera
to `shop.camera` (landscape: hero in the left third, stage and owl behind, panel on the right) or
`shop.camera.portrait` (hero in the upper half, sheet below). Both framings were checked in the real game.
Closing (×, « Au revoir ! », Échap, gamepad B) folds the wing, gives the chase camera back and drops any try-on.

**Flow, one thumb**:
1. Tap a card → selected and *tried on the real hero at once*, even when it is too expensive (« Tu peux l'essayer ! »)
   → `economy.preview(id)`.
2. An owned voile / sillage: that same tap wears it (`economy.equip`). An owned power: the action button toggles it.
3. Not owned: the action button reads **« Acheter · 40 »**; it is armed 350 ms after the selection (against double
   taps). No confirmation dialog.
4. Buying (1.2 s): coins arc from the counter to the owl, the number rolls down, she flaps « Chouette ! », the wing
   re-pops in the new skin, confetti in its colours, the card is stamped « À toi ! », ka-ching, `vibrate(30)`.
   The item is worn / switched on automatically.
5. Not enough coins: nothing red, no buzzer. The price pill shows a small progress bar and the button reads
   **« Encore 12 pièces »**; tapping it gives a soft wobble and « Il te manque 12 pièces. Va ouvrir des coffres ! ».

## 5. Le catalogue

Source of truth: `src/core/catalogue.ts` (`CATALOGUE`, with palettes, trail styles and power effects as data).
Heroes are never sold. 13 things to buy once (840 pièces), 1 repeatable, 2 found only in royal chests, 2 starters.

### Pour quel héros ? Le Fidèle d'abord (et le Mage)
The family kept two heroes: **Le Fidèle** (`fidele`, the default — the player's own drawing as a procedural
character with its own 18-bone rig, `src/player/heroes/fidele/`) and the old **Mage** (`mage`). The `aventurier` and
`mini` heroes are dropped: no item, test or art targets them. Every cosmetic reaches both heroes **through shared
code only**, never through a hero directory:
- Voiles: both heroes build their wing through `HeroRig` (`heroes/shared/rig.ts`) → `createGlider()`
  (`heroes/shared/glider.ts`). `setGliderSkin(palette)` repaints the live glider and every glider created later, so a
  hero swap (« Changer de héros » in the pause menu) keeps the sail. Checked on the `hero/fidele` branch:
  `fidele/index.ts` owns no wing, it uses `HeroRig` (`gliderAmount`, `setGrips`, anchors).
- Sillages: `player/effects.ts` streams the ribbons from `hero.getAnchor('wingTipL' | 'wingTipR')`, which `HeroRig`
  answers from the shared glider for every hero; the running sparkles use `footL` / `footR`, which the Fidèle binds
  to its soles (`rig.setAnchor`).
- Fitting room: the pose is a `HeroFrame` like any other (`gliding` + `gliderAmount`, slow yaw), so the Fidèle's own
  animator plays its glide pose; nothing hero-specific is needed. The win `cheering` flag is cleared in free roam.
- Re-apply on `player:hero`: player/ repaints the new hero's glider and resets the trails when the hero changes.

### Voiles — colours of the shared procedural glider (same mesh, vertex colours + one glow uniform)
| id | Name | Description | Price | Rarity | Look (`palette`: 8 gores tip→tip, band, frame, keel, caps, glow) |
|---|---|---|---|---|---|
| `voile:cite` | Voile de la Cité | Les quatre couleurs des quartiers. | starter | base | today's wing: red, yellow, green, blue · cream band · honey wood |
| `voile:marche` | Voile du Marché | Rayée rouge et crème, comme les étals. | 40 | commun | red / cream stripes · gold band |
| `voile:nuage` | Voile Nuage | Blanche et bleu ciel, toute douce. | 60 | rare | white / sky blue · pale frame |
| `voile:dragon` | Voile Dragon | Rouge feu et or, nervures sombres. | 100 | épique | crimson → orange → gold toward the centre · dark plum band and ribs |
| `voile:cristal` | Voile Cristal | Elle brille comme les cristaux, le soir. | 160 | légendaire | magenta → violet → blue → cyan · band and ribs glow cyan: ×0.25 by day, ×1.0 at dusk (blooms) |
| `voile:royale` | Voile Royale | Bleu nuit et or. Introuvable en boutique ! | — (chest `k_plongeon`) | légendaire | midnight blue and gold · gold frame · gold glow at dusk |

### Sillages — the two wing-tip ribbons of `player/effects.ts` (+ sparkles shed by the tips)
| id | Name | Description | Price | Rarity | Effect (`style`) |
|---|---|---|---|---|---|
| `sillage:turquoise` | Sillage turquoise | Le sillage magique de tous les jours. | starter | base | today's ribbon |
| `sillage:or` | Sillage d'or | Deux rubans dorés qui scintillent. | 20 | commun | gold ribbon ×1.4 wide, ×1.1 long, 11 gold sparkles / s per tip |
| `sillage:petales` | Pétales de cerisier | Une pluie de pétales roses derrière toi. | 50 | rare | pink ribbon ×0.9, 14 pink / white petals / s per tip, falling slowly (1.6 s) |
| `sillage:arcenciel` | Sillage arc-en-ciel | Toutes les couleurs, en grand. | 90 | épique | hue runs along the ribbon, width ×1.6, length ×1.2 |
| `sillage:comete` | Sillage Comète | Une queue de comète. Introuvable en boutique ! | — (chest `k_vigie`) | légendaire | white-hot → orange, width ×1.3, length ×2, 20 embers / s per tip, also from the feet when running |

### Pouvoirs — permanent, switched on when bought, each can be switched off in the shop
| id | Name | Description | Price | Rarity | Exact effect (`effect`) |
|---|---|---|---|---|---|
| `pouvoir:boussole` | Boussole à trésors | Elle montre le coffre le plus proche. | 30 | commun | gold wisp toward the nearest closed chest after 2 s standing still, every 4 s; fills `economy.compass` |
| `pouvoir:bottes` | Bottes de vent | Tu cours plus vite. | 60 | rare | run speed × 1.15 (7 → 8.05 m/s), wind streaks at the feet |
| `pouvoir:plume` | Plume de nuage | Tu planes plus longtemps. | 90 | épique | glide sink × 0.75 (2.2 → 1.65 m/s; glide ratio 5.5 → 7.3) |
| `pouvoir:double-saut` | Double saut | Un deuxième saut, en plein ciel. | 140 | légendaire | 1 extra jump in the air (see below), with a cloud puff |

**Double saut, exactly.** In the air, wing closed, air jump unused: a press is the second jump (take-off speed
× 0.92, variable height as usual) instead of opening the wing. The next press opens the wing as today; keeping the
button held after the second jump opens it through the existing hold-to-glide. A press with the wing open still
closes it, and the unused air jump is kept. A press just above the ground stays a buffered ground jump. The air
jump is refilled on landing and when entering an updraft. Bought on purpose, one thumb, and it can be switched off.
`player:jump` carries `air: true`.

### Fête
| id | Name | Description | Price | Effect |
|---|---|---|---|---|
| `fete:feu` | Feu d'artifice | Un bouquet au-dessus du Marché. Encore ! | 10, repeatable | 5 rockets of the finale over the maypole (`level.shop.fireworks`). The endless sink once everything is owned |

## 6. L'économie

- **Income** — perfect run 461. A child's first 10 minutes (estimate): welcome chest 10 → behind the tavern 10 →
  on the bridge, the coin string 6 and the needle 25 → awning 10 = **about 60 pièces at the first visit to the owl**,
  which buys the Sillage d'or (20) and the Boussole (30), or the Voile du Marché (40). By the end of the session
  (one or two roofs, a balloon, the finale): 150–200 earned.
- **Prices** — 20, 30, 40, 50, 60, 60, 90, 90, 100, 140, 160 (+ 10 for fireworks): all multiples of ten so a child can
  do the sum (« il me manque 10 pièces : un coffre en bois ! »). At every step there is something pretty and
  something useful.
- **Catalogue 840** against 461 per perfect run: everything in about two perfect runs, or four to five ordinary
  sessions. Then fireworks keep every coin useful.
- **What brings the player back** — the item just out of reach (there is always one within 10–30 pièces); riddles not
  yet solved in the Carnet; two treasures that cannot be bought and are *worn*; chests full again, so the known ones
  become a route to optimise; the powers, which make the next crystal run faster (one record; powers are meant to
  improve it).
- **With the 12 crystals** — separate counters and rewards. The sky is the link (glints grow with `timeOfDay`), and
  the balloons sit on glide lines that also lead to crystals. The last crystal pays the largest single prize (50),
  so finishing always matters most.
- **Finale and after** — the win card gains « Pièces +185 · Coffres 9/18 » and « Le Trésor de la Cité +50 ». Its
  second button gives the controls back (`game.freeRoam`): the player explores the dusk city, opens the remaining
  chests and shops, the HUD (complete crystal counter, purse) comes back. « Rejouer » stays a page reload.
- All numbers live in `level.ts` / `catalogue.ts`; expect one tuning pass after the first family session.

## 7. Sauvegarde

One small document (`SaveData`, **version 1**):

```jsonc
{
  "v": 1,
  "earned": 345,              // lifetime pièces earned; the purse is earned − spent
  "spent": 120,
  "owned": ["sillage:or", "pouvoir:boussole", "voile:royale"],   // starters are implicit
  "equipped": { "voile": "royale", "sillage": "or" },
  "powersOff": [],            // owned powers the player switched off
  "found": ["k_bienvenue", "k_pont", "k_plongeon"]               // the Carnet (chests found at least once)
}
```

Not saved: crystals, the chests and coins taken in the current run, the clock. The existing keys (`cite-perchee:muet`,
`:record`, `:heros`) stay where they are.

`SaveStore` (`src/game/economy/save.ts`) is the only code that touches storage; nothing in it may throw:

| Layer | Role |
|---|---|
| memory | authoritative and synchronous — the game only ever reads this |
| session — `window.name` (prefixed JSON, left alone when the host already uses it) | the only layer that can carry the purse across the reload of « Rejouer » when storage is refused |
| local — `localStorage['cite-perchee:sauvegarde']` | the normal case |
| remote — the host adapter | optional, asynchronous, never awaited by gameplay |

- Boot: the richest of session and local (merged), else an empty save. Unknown versions and garbage are ignored.
- Writes: debounced 800 ms; immediate after a purchase, when the shop closes, on `pagehide` / `visibilitychange`.
- **Host slot**: `src/core/host-save.ts` exports `createHostSaveAdapter(): SaveAdapter | null` (returns null today;
  the lead wires `window.claude?.use("db")` there at publish time). `interface SaveAdapter { load(): Promise<object |
  null>; save(data: object): Promise<void> }`. `main.ts` calls `save.attach(adapter)` and moves on.
- **Late answer** (the host may resolve after the player has already earned or spent): every field is validated,
  then merged, never trusted blindly — `owned` and `found` are unions; `earned` and `spent` are
  max(base at boot, remote) **plus what this session added since boot**; what is worn stays this session's. The
  economy then emits `save:merged` (toast « Sauvegarde retrouvée ! », the purse animates to the merged value).
  A load that rejects or never resolves changes nothing.
- With no layer at all, one sitting still earns and spends 461 pièces.

## 8. Interface

Same glass / card / gold-button language as the HUD, the pause card and the win card (`src/ui/ui.css`); every target
≥ 44 px (the action button and the close button ≥ 56–64 px), safe-area padding, nothing hover-only, every state
readable from icon + colour + number alone (young readers).

**HUD (both orientations)** — the purse pill under the crystal counter, top left, clear of the joystick zone, the
timer and the pause button. Optional compass chip under it. Toasts through the existing `hud.toast`:
« Des pièces d'or ! / Madame Chouette t'attend au Marché » (first coin ever) · « Trésor 7/18 / Sous le pont de corde
· +25 » · « Coffre royal ! / Tu gagnes la Voile Royale » · « Pour repartir : saute dans les nuages ! » · « Tous les
trésors ! 18/18 » · « Sauvegarde retrouvée ! ».

**Prompt** — gold pill « BOUTIQUE » above the jump button (landscape: bottom right; portrait: centred above the
controls); the owl's tappable bubble, projected from `shop.merchant` each frame.

**Shop screen, landscape (phone 844 × 390)**
```
┌───────────────────────────────┬──────────────────────────────────────────┐
│ « Tu peux l'essayer ! »  (owl) │ ▓▓ CHEZ CHOUETTE ▓▓         ● 120    (×)  │  striped awning header, purse, close ≥ 56 px
│                               │ [ Voiles ] [ Sillages ] [ Pouvoirs ] [ Carnet ]   4 big icon tabs
│      the hero, hovering,      │ ┌────────┐ ┌────────┐                     │
│      glider open, turning     │ │ swatch │ │ swatch │   2-column grid,    │  cards ≥ 120 × 150 px, rarity frame,
│      (stage + owl behind)     │ │ Dragon │ │ Cristal│   vertical scroll   │  name, price pill ● 100 or ribbon
│                               │ │ ● 100  │ │ ● 160 ▂│                     │  « À toi » / « Porté ✓ »; ▂ = progress bar
│                               │ └────────┘ └────────┘                     │
│   3D area: 54 % of the width  │ [        ACHETER · 100        ]           │  one big action button, thumb zone
└───────────────────────────────┴──────────────────────────────────────────┘
```
**Portrait (390 × 844)** — the 3D area is the top 46 %; the panel is a bottom sheet of 54 %: header, tabs, one
horizontal scroll-snap carousel showing ≈ 2.4 cards, the action button at the bottom.

Card swatches are drawn from the catalogue data (a mini canopy with the 8 gore colours; two ribbons with the
head → tail gradient; an icon per power). Chest exclusives not yet found: a dark silhouette, « ??? », « Dans un
coffre royal ». **Carnet** tab: « 7/18 » at the top, then the 18 lines grouped by place (Place du Beffroi, Marché,
Moulin, Jardins, Rocher du Mage, la Vigie, Dans le ciel): the riddle until found, then the name with a tick and
the tier's coin value.

Action button states: « Acheter · 40 » · « Encore 12 pièces » (dimmed, wobbles) · « Porté ✓ » · « Activé ✓ » /
« Désactivé » (powers toggle) · « Lancer · 10 » (fireworks). Dragging on the 3D area spins the hero; tapping it does
nothing (closing is ×, « Au revoir ! », Échap, B).

Madame Chouette's lines (one line, in the 3D area): « Bonjour ! Moi, c'est Madame Chouette. Tu as des pièces ? »
(first visit) · « Hou hou ! Regarde mes trésors ! » · « Tu peux l'essayer ! » · « Chouette ! C'est à toi. » ·
« Elle te va trop bien ! » · « Il te manque 12 pièces. Va ouvrir des coffres ! » · « Tu as tout ! Un petit feu
d'artifice ? » · « Au revoir ! Reviens vite ! ».

**Win card** — one stat tile « Pièces +185 » and « Coffres 9/18 », the line « Le Trésor de la Cité +50 »; if chests
remain, « Il reste 9 coffres ! ». **Pause menu** — at most one added button, « Mon sac » (opens the shop panel in
wear-only mode, without the fitting room); first on the cut list. **Title screen** — untouched.

## 9. Sons (synthesised, `src/audio/`, all through events, all respecting mute)

| Cue | Trigger | Sound |
|---|---|---|
| Chant du coffre | a closed chest within 14 m (polled 10×/s like the ambience) | two-note music box every 2.5 s, volume by distance, one voice |
| Rattle | within 3 m | wooden chatter |
| Latch + pop | `chest:opened` | « clac », rising whine 0.25 s, pop, « ta-da » of 3 / 5 / 8 notes by tier; royal adds a short fanfare |
| Coin | `coin:landed` | « ding » climbing the G pentatonic, ≤ 14 per second, small chord when `left` reaches 0 |
| Loose coin | `coin:taken` | « ting », one step higher for each coin of the same trail taken within 2 s |
| Balloon | `chest:opened` of an airborne chest | soft pop + confetti rustle |
| Owl | `shop:near` true (at most every 20 s) | « hou-hou » |
| Shop | `shop:opened` / `shop:closed` | shop bell / small closing chime |
| Try on, wear | `loadout:changed` | soft tick (try on) / cloth swish (worn) |
| Purchase | `shop:bought` | ka-ching + rising sparkle; `fete:feu`: the finale's launch and burst sounds |
| Not enough | `shop:refused` | soft low « bop », never a buzzer |
| Air jump | `player:jump` with `air` | the jump, a fourth higher |
| Save found | `save:merged` | two-note twinkle |

## 10. Budget

Low tier (phone): **150 draw calls, 340 k triangles** (see ARCHITECTURE.md, Budgets). Everything new, all on
screen: **≤ 12 draw calls, ≤ 25 k triangles**, no per-frame allocation, nothing new casting a shadow on low.

| Part | Draw calls | Triangles |
|---|---|---|
| Chests: one instanced mesh (body, lid, balloon in one geometry; lid hinge and squash in the vertex shader from a per-instance open time), 18 × ≤ 330 | 1 | ≤ 6.0 k |
| Coins: one instanced pool of 80 | 1 | ≤ 3.2 k |
| Spare for economie (e.g. confetti) — glints, halos, wisps reuse `Glows` / `SparkPool` | 1 | ≤ 0.8 k |
| Stall dressing + rug + two plank nests (merged, `city-echoppe`) | 2 | ≤ 4.5 k |
| Madame Chouette (`city-chouette`) + the turning coin sign | 2 | ≤ 1.5 k |
| Trail sparkles (one small pool in `player/effects.ts`) — skins and ribbon styles add nothing | 1 | ≤ 1.0 k |
| **Total** | **8** | **≤ 17 k** |

Measured at assembly (low tier, WebGL, `budget` scenario, same viewpoints): worst view 80 draw calls / 278 k triangles
on master → **87 / 293 k** with the feature (+7 / +15 k, the wide view at dusk). The `boutique` scenario's `budget`
part (market from the bridge, wide, under, a chest opening, a balloon pop, the shop open with fireworks) peaks at
**87 / 297 k** (shop open, fireworks bursting) — under 150 / 340 k.

## 11. Tests

- `node tools/shot.mjs --script tools/scenarios/treasure.mjs --out shots/<dir>/x.png [--params "shots=1&only=placement,pickup,routes,wallet"]`
  — placement of every chest / coin / the rug / the shop cameras; every chest opens by touch; 15 routes flown with
  the real controller; wallet rules, shop clock, royal reward, save across a reload, finale prize. Must end with
  `treasure: all ok` on both backends, with and without `--dist`.
- Re-run after every merge: `routes`, `play`, `collect`, `touch`, `pause`, `hero-swap` (new colliders: 16 chests,
  two nests, the stall; controller changes), and `budget` with `q=low` (≤ 150 / 340 k with the market in view).
- New cases to add (builders): touch — the prompt, the tabs, a carousel swipe versus the look-drag zone, buy, close
  (844 × 390 and 390 × 844); storage — `localStorage` throwing → « Rejouer » keeps the purse through `window.name`;
  both throwing → the game plays normally; a host adapter that resolves late, null, garbage, or rejects; powers —
  the `routes` and `play` scenarios with every power on and with none; every skin and trail on **the Fidèle
  first** (`hero=fidele`, the default once the hero work is merged), then the Mage (`hero=mage`), at `timeOfDay` 0,
  0.7 and 1, on WebGL2 and WebGPU; a swap Fidèle → Mage → Fidèle in the shop and mid-glide keeps sail and trail
  (`hero-swap`).
- Debug hooks (`window.__game`): `economy`, `wallet()`, `giveCoins(n)`, `openChest(id | '*')`, `takeCoins()`,
  `gotoChest(id)`, `gotoShop()`, `buy(id)`, `equip(id)`, `preview(id)`, `setPower(key, on)`, `unlockAll()`,
  `shop(open)`, `shopCam('landscape' | 'portrait' | nothing)`, `resetSave()`, `mark(points)`.

## 12. Qui construit quoi

The contract already runs: `ctx.economy` works (wallet rules complete), chests are placeholder boxes that open by
touch, the purse and a bare shop panel exist, the shop prompt appears on the rug, E / Y / Esc are wired, the clock
stops while shopping, free roam after the win card works. Each builder replaces placeholders inside **its own files**.

| Builder | Owns (may create any file there) | Must not touch |
|---|---|---|
| **economie** | `src/game/economy/**` (state, SaveStore, chests, coins, hints, compass, fireworks hook) · `src/audio/**` · `tools/scenarios/treasure.mjs` | `src/game/index.ts` and the other game files (the wiring exists: `createTreasure(ctx, deps)` → `start`, `update`) |
| **boutique-ui** | `src/ui/shop/**` (+ `shop.css`) · additive lines in `src/ui/index.ts` (hooks exist), `src/ui/hud.ts`, `src/ui/win.ts`, `src/ui/pause.ts` (one button), `src/ui/icons.ts` (append) · a `tools/scenarios/shop.mjs` | `src/ui/title.ts`, `src/input/**`, existing rules of `ui.css` |
| **echoppe** | `src/city/**`: a new `echoppe.ts` (stall dressing on the stage, Madame Chouette, sign, lanterns, rug, the two plank nests of `level.perches`, colliders) called from `dressMarket` / `city/index.ts` | the stage's position (it is `level.shop.stage`), mesh names `city-<islandId>` |
| **effets** | `src/player/**` shared code: `heroes/shared/glider.ts` (`setGliderSkin(palette)`: repaints every live glider and the ones created later; glow uniform), `effects.ts` (`setTrailStyle(style)` + sparkles), `controller.ts` (reads `economy.loadout.mods`: run speed, glide sink, air jumps), `index.ts` / `camera.ts` (fitting-room pose and camera while `shop.open`, listens to `loadout:changed` and `player:hero`) | any `src/player/heroes/<key>/` directory, `heroes/types.ts` |

Cross-builder traffic goes only through `ctx.economy`, `ctx.level`, the catalogue and the events of
`core/types.ts` (`coins:changed`, `chest:opened`, `coin:taken`, `coin:landed`, `shop:near`, `shop:opened`,
`shop:closed`, `shop:bought`, `shop:refused`, `item:owned`, `loadout:changed`, `save:merged`). Needed contract
changes go in the builder's report, not in `src/core/`.

## 13. Risques connus

- `window.name` across the reload has not been tried inside the real host iframe. If the host clears it, « Rejouer »
  without storage loses the purse; the fix would be an in-place restart (game, world, ui, audio) — not in this scope.
- The two needles come from the seeded island generator (`src/world/islands.ts`): any change to island ids, radii
  or the generator moves them. The treasure scenario fails loudly when a chest loses its ground.
- New colliders (chests, nests, stall counter) sit near existing routes: re-run `routes` and `play`.
- Double saut changes a learned gesture for those who buy it; it can be switched off, and « Semelles à ressort »
  (jump height × 1.3, one scalar) is the fallback.
- Powers change tuned movement (faster on the stepping stones, floatier glide): scenarios must pass with all and none.
- Gold against the bright cloud sea at noon may be faint (bloom threshold 1.3), and many halos at dusk may clutter:
  check at `timeOfDay` 0, 0.7 and 1 on both backends. Chest signals must stay weaker than crystal signals.
- The chest hum on a phone speaker can irritate: quiet, one voice, off for opened chests, respects mute.
- Skins live in `heroes/shared/glider.ts`: a hero whose author builds a private wing instead of the shared one will
  not be repainted. The Fidèle and the Mage both use `HeroRig` / `createGlider()`; keep it that way.
- The Fidèle merge (default hero `fidele`, hero selector on the title screen, « Changer de héros » in the pause menu)
  lands on master in parallel: the pause edit stays one button, appended after theirs; the title screen is untouched.

## 14. Ce qu'on coupe d'abord (dans l'ordre)

1. « Mon sac » in the pause menu.
2. Feu d'artifice.
3. The compass HUD chip (keep the gold wisp).
4. The owl's projected speech bubble and line variations (keep the prompt, one greeting, one thank-you).
5. « Chant du coffre » and the rattle (keep the glint and the opening sequence).
6. Trail sparkles (petals, embers): ribbons only.
7. The fitting-room hover and turntable: the hero simply stands on the rug facing the shop camera; try-on still works.
8. Double saut (or replace with « Semelles à ressort »).
9. The three coin trails.
10. Balloons: their three chests move to the ground.
11. Exclusive items in royal chests (coins only).
12. Free roam after the win card.
13. The Carnet tab.

**Never cut**: touch-to-open with squash, pop, the coin fountain into the hero and the ticking purse; at least the
eleven ground and roof chests; Madame Chouette's stall with big cards, four voiles and three sillages; the SaveStore
with memory + session + local and the documented host adapter slot.

## 15. Assemblage

What changed when the four branches were put together (and why):
- **Ground chests are solid** — `game/economy` registers one box collider per ground chest (body + closed lid, four
  sides and a top, **no bottom face** so rays cast down from inside still find the real ground). The touch radius
  (1.7 m) is larger than the box, so a chest always opens before the hero bumps into it; before, the hero walked
  through the opening chest. Balloons stay fly-through. `treasure.mjs` placement probes start inside / above / just
  outside that box.
- **The rug stands on a 0.25 m stone dais** (city/: grass grows through anything lower); the placement check accepts it.
- **No owl-face blade sign** — the chase camera of a hero walking from the bridge onto the rug went right through it
  (a huge owl face filled the screen just as the « Boutique » prompt came up) and it hid Madame Chouette from the
  bridge. The board, the turning coin, the kites and the displayed gliders already mark the stall.
- **Drag to spin the hero** in the fitting room: `PlayerState.spinFitting(radians)` (contract addition, implemented by
  player/), called by the shop screen's 3D area (`ui/shop/screen.ts`, pointer drag; a tap still does nothing).
- **Sillage d'or** a little wider (×1.4) with more sparkles: at the starter width it read as two hairlines.
- `__game.gotoChest(id)` puts the hero 3.2 m above a balloon chest's height (a short glide drops into it).
- `tools/scenarios/routes.mjs`: the market-bridge route goes through the free lane north of the tavern (the straight
  line clipped stacked barrels and the 8-direction bot stayed stuck on them).
- `tools/shot.mjs` avoids two more ports Chromium refuses (6000, 6566).
- The owl's bubble does not take taps on touch screens (on a phone it was projected over the edge of the jump
  button: a thumb meant for « Sauter » opened the shop). The mouse can still click it.
- Shop screen: a royal item that is already owned when the screen first draws shows its real art (it kept the « ? »
  silhouette under its real name), and goes back to the « ? » if a wiped save hides it again.
- `tools/scenarios/boutique.mjs` — the end-to-end test of the whole feature with real input (keyboard bot on desktop,
  CDP touch on phones): chests on foot and by glider, the shop by taps, every item kind, drag-to-spin, the double jump,
  a glide with the bought skin and trail, reload, « Rejouer », « Recommencer », every chest of the spec table and the
  461-coin perfect run, the Fidèle and the Mage in the shop, low-tier budget from the market, a chest opening and
  the shop with fireworks. Parts: `walk,shop,fly,reload,replay,chests,heroes,budget`.
