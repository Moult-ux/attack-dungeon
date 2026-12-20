# « L'Arène du Cimetière » — design of the third world

Request (the family, in French, by voice): *« Fais un niveau zombie en mode arène. »* After a round of questions,
*« Limite le nombre de vagues »*, then, correcting it: *« Cimetière. Pas de limite au nombre de vagues. »* So: the
arena is a **cemetery closed by high fences**, and the waves **never end** — hold on as long as you can, beat your
record. The rest of the proposal was accepted: weapon crates falling from the sky, a giant every five waves,
explosive barrels, a jumping zombie, three difficulty levels. Players: children who love Fortnite, Roblox and Brawl
Stars, on phones and computers.

## The pitch
A haunted cemetery on ONE round island floating above the clouds, at night under a huge moon, closed all around by a
tall wrought-iron fence (nobody falls, nothing is thrown into the void). Zombies rise out of the graves, **wave after
wave, without end**; a **Giant** comes every fifth wave. You start bare-handed; at the start of some calms a **crate
falls from the sky** with a new weapon in it. Six red **barrels** explode when hit. When the last heart goes, the card
says how far you got (« Tu as tenu jusqu'à la vague 12 ! ») and whether it is a new record. Same tone as La Nuit des
Zombies: cartoon, funny, never gory.

## World key and level
- `WorldKey` `arene` (src/core/worlds.ts); `isZombieWorld(k)` is true for `zombies` and `arene`: every shared
  « zombie » branch (weapons, hearts HUD, attack button, night atmosphere, audio) uses it.
- Level: `src/core/level-arene.ts` (`ARENE_LEVEL`): island `arene` at (0, 0), top 50, flat radius 24, radius 28,
  theme `arene`. The fence ring is `ARENA_FENCE_RADIUS` (22.5) with locked gates at `ARENA_GATE_ANGLES`; an invisible
  wall on the same ring keeps everyone in. `level.tower` is the central monument: a round dais (radius 3.2, ~0.35 m
  high) and a mausoleum spire (radius 1.1, 7 m).
- Spawns: 11 graves (`tombe`). The giant's spawn is `ciel`: it falls from the sky onto the floor (not in level data).
- Caches: 4 crates with a `wave` field (épée 1, hache 3, arbalète 5, bâton 7): the crate falls at the start of the
  calm before that wave. 2 heart potions (back every wave). 6 barrels (`level.zombies.barrels`, r 17.5).

## Rules (src/zombies — tuning in tuning.ts `ARENA`)
- Endless waves, first calm 15 s, then 10 s. Each wave has more zombies and new kinds join: `normal`, `rapide`,
  `costaud`, **`sauteur`** (from wave 3: leaps at the hero from 3–7 m and lands on him), **`geant`** (waves 5, 10, 15…:
  one giant with a few others; tougher each time; two from wave 20). Zombies get a little faster as waves go by
  (capped). It stays night.
- **Giant**: 2.5× size, slow, many hit points (a bar at the top of the screen), barely pushed back. Every few seconds
  when close it raises its arms and slams the ground: a shockwave ring that takes a heart and throws the hero back
  unless he is in the air (jump!). Arrives from the sky with a slam.
- **Barrels**: hit by any weapon (melee or projectile) → a short fuse (flashing) → boom: zombies within 4.5 m are hurt
  hard and thrown away; other barrels nearby go off too; the hero is pushed but never hurt. Back every calm.
- **Difficulty** (chosen on the title screen, remembered): Facile (7 hearts, fewer and slower zombies, weaker giant),
  Normal (5 hearts), Difficile (4 hearts, more and faster zombies, tougher giant).
- **Record** per difficulty: the best wave reached. Shown on the title screen and on the end card (« Nouveau record ! »).
- Coins: as at night (+ giant 25, sauteur 2), + 10 per wave survived.

## UI
- Title: a third world card « L'Arène du Cimetière »; ribbon « Des vagues sans fin… »; a difficulty choice; the record.
- HUD: as at night + the giant's health bar, banner « Le Géant arrive ! », « Une caisse tombe du ciel ! ».
- Pause « Changer de monde »: one button per other world.
