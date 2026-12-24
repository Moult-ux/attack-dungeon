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
wave, without end**; a **Giant** comes every fifth wave and **Cornéclair**, the boss with the lightning horns, every tenth. You start bare-handed; at the start of some calms a **crate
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
- Spawns: 11 graves (`tombe`). The giant's spawn is `ciel` (it falls from the sky onto the floor), the boss's is `foudre`
  (in a bolt of lightning); neither is in level data.
- Caches: 4 crates with a `wave` field (épée 1, hache 3, arbalète 5, bâton 7): the crate falls at the start of the
  calm before that wave. 2 heart potions (back every wave). 6 barrels (`level.zombies.barrels`, r 17.5).

## Rules (src/zombies — tuning in tuning.ts `ARENA`)
- Endless waves, first calm 15 s, then 10 s. Each wave has more zombies and new kinds join: `normal`, `rapide`,
  `costaud`, **`sauteur`** (from wave 3: leaps at the hero from 3–7 m and lands on him), **`geant`** (waves 5, 15, 25…:
  one giant with a few others; tougher each time; two from wave 20, so at 25, 35…), **`foudre`** (waves 10, 20, 30…:
  the boss instead of the giant). Zombies get a little faster as waves go by
  (capped). It stays night.
- **Giant**: 2.5× size, slow, many hit points (a bar at the top of the screen), barely pushed back. Every few seconds
  when close it raises its arms and slams the ground: a shockwave ring that takes a heart and throws the hero back
  unless he is in the air (jump!). Arrives from the sky with a slam.
- **Boss** (`src/zombies/boss/`, numbers in tuning.ts `BOSS`): see « Cornéclair » below.
- **Barrels**: hit by any weapon (melee or projectile) → a short fuse (flashing) → boom: zombies within 4.5 m are hurt
  hard and thrown away; other barrels nearby go off too; the hero is pushed but never hurt. Back every calm.
- **Difficulty** (chosen on the title screen, remembered): Facile (7 hearts, fewer and slower zombies, weaker giant),
  Normal (5 hearts), Difficile (4 hearts, more and faster zombies, tougher giant).
- **Record** per difficulty: the best wave reached. Shown on the title screen and on the end card (« Nouveau record ! »).
- Coins: as at night (+ boss 60, giant 25, sauteur 2), + 10 per wave survived.

## UI
- Title: a third world card « L'Arène du Cimetière »; ribbon « Des vagues sans fin… »; a difficulty choice; the record.
- HUD: as at night + the health bar of the giant or the boss (with its name), banners « Le Géant arrive ! », « Cornéclair
  arrive ! », « Une caisse tombe du ciel ! ».
- Pause « Changer de monde »: one button per other world.

## Cornéclair — the boss of both zombie worlds
Request (the family, about a drawing of a blue horned creature with lightning): *« Tu vas l'intégrer comme boss dans
les 2 jeux de zombies. Donc lui c'est un ennemi, c'est pas un personnage jouable. »* The name is **provisional**
(`BOSS.name`): the family chooses.

- **Look** (`boss/body.ts`, `atlas.ts`, `model.ts`): from the drawing — ridged blue body, three-toed clawed feet, dark
  hood with two tall horns and lightning between them, half-hidden bone mask with one huge eye and a fanged mouth, framed
  panel of woven ribbons on the belly, thin left arm, enormous dark right arm wrapped in cords with hooked claws. One
  skinned geometry + its ink hull (2 draw calls, ~12 k triangles together), 11 bones posed in code. Bolts and ground
  marks are two pooled effects of one draw call each (`boss/lightning.ts`).
- **When** (`BOSS.every`, `WAVES`): the last wave of the night, won only once he is beaten; waves 10, 20, 30… of the
  arena instead of the giant. Other zombies come with him, at most `BOSS.company` − 1 on the map at once.
- **Health**: 100 in the night; 130 in the arena, +35 % each time he comes back, × difficulty (0.7 / 1 / 1.35).
- **Attacks** — one heart each, always announced; touching him does not hurt:
  - *claw*: he draws the big arm back for 1.2 s, a red fan on the ground shows what it will rake (4.1 m, ±60°) and he
    stops turning a moment before the blow. Step back or run round him. Then he pants: strike.
  - *lightning*: his horns charge (0.6 s), a yellow circle appears under the hero and 2–4 more around (difficulty), they
    fill up and the bolts fall 1.15 s later. Leave the circles. In the arena a bolt lights the barrels it falls near.
  - below 35 % of his health he is angry: 30 % faster, attacks a little closer together, two volleys in a row.
- **Never stuck**: when he cannot come near the hero (another island, a wall in the way, too far) he leaves in a bolt and
  comes back in a marked circle near the hero. Thrown into the void, he comes back the same way.
- **Light** stays soft: every bolt pops, holds and fades (about half a second); nothing flashes the whole screen.
- **Tests**: `tools/scenarios/boss.mjs` (both worlds); its `duree` part measures the time to beat him with each weapon.
