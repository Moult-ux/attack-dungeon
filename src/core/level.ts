/**
 * LEVEL DATA — single source of truth for everything gameplay-relevant.
 * Units: metres, Y up. The character is ~1.8 m tall. The sea of clouds lies at y = CLOUD_Y.
 * Owned by core — module agents must not edit this file (report needed changes instead).
 */

import type { ItemId } from './catalogue';

export type Vec3 = readonly [x: number, y: number, z: number];

export interface Island {
  id: string;
  name: string;
  /** Centre of the top surface (x, z). */
  x: number; z: number;
  /** Height of the walkable top. */
  topY: number;
  /** GUARANTEED: the top is flat (y = topY, solid, walkable) within this radius. */
  flatRadius: number;
  /** Approximate outer radius of the rock (the rim between flatRadius and radius may be irregular). */
  radius: number;
  /** Where the player (re)appears on this island. */
  respawn: Vec3;
  /** Art-direction hint for dressing. */
  theme: 'citadel' | 'market' | 'mill' | 'garden' | 'mage' | 'watch' | 'rock'
    // « La Nuit des Zombies » (src/core/level-zombies.ts)
    | 'hameau' | 'cimetiere' | 'potager' | 'chapelle'
    // « L'Arène des Zombies » (src/core/level-arene.ts)
    | 'arene';
}

export interface Bridge { id: string; from: Vec3; to: Vec3; width: number }

/** Vertical column of rising air. Lifts the player and auto-opens the glider. */
export interface Updraft { id: string; base: Vec3; radius: number; height: number; /** target upward speed, m/s */ strength: number }

export interface Crystal { id: string; position: Vec3; /** floating in open air (reach it by gliding) */ airborne: boolean }

export interface Tower {
  /** Centre of the base (on the citadel plateau). */
  base: Vec3;
  /** Radius of the shaft. */
  radius: number;
  /** Height of the walkable top platform above base. */
  height: number;
  /** Radius of the walkable top platform (solid, flat, with a low parapet). */
  platformRadius: number;
}

// ---------------------------------------------------------------- treasure & shop (design: docs/design/boutique.md)
export type ChestTier = 'bois' | 'dore' | 'royal';

/** What each tier pays and how it is called. One coin of the fountain = one pièce. */
export const CHEST_TIERS: Record<ChestTier, { name: string; coins: number }> = {
  bois: { name: 'Coffre en bois', coins: 10 },
  dore: { name: 'Coffre doré', coins: 25 },
  royal: { name: 'Coffre royal', coins: 50 },
};

/**
 * A treasure chest. Opened by touching it (no button); full again at every new run.
 * Every position below was measured against the collision world and every route flown with the real controller
 * (tools/scenarios/treasure.mjs re-checks them: run it after any change to islands, colliders or this list).
 */
export interface Chest {
  id: string;
  tier: ChestTier;
  /** Name in the Carnet once found, e.g. « Sous le pont de corde ». */
  name: string;
  /** Riddle shown in the Carnet until the chest has been found once. */
  riddle: string;
  /** Island the chest belongs to for the Carnet grouping (an island id), or 'ciel' for the balloons. */
  place: string;
  /** Centre of the chest's base: on solid ground, or the base of a chest hanging in the sky (`airborne`). */
  position: Vec3;
  /** Facing of the lock: front = (sin yaw, 0, cos yaw). */
  yaw: number;
  /** Hangs under a striped balloon in open air: fly through it. No collider. */
  airborne: boolean;
  /** Pickup radius (m) around the chest's centre (base + 0.5 m), measured from the hero's chest; swept test. */
  radius: number;
  /** Royal chests also give this item the first time (owned for ever, equipped at once). */
  reward?: ItemId;
}

/** A gold coin floating in the air: +1 pièce. Coins come in short trails that teach a route to a chest. */
export interface LooseCoin { id: string; trail: string; position: Vec3 }

/** Small plank nest built by city/ on a natural rock needle so that a chest (and a hero) can stand there. */
export interface Perch {
  id: string;
  /** Centre of the walkable plank top. */
  position: Vec3;
  /** Half-width of the square plank deck. */
  half: number;
}

/**
 * The shop « Chez Chouette »: the little curtained stage of the Marché, run by Madame Chouette the owl.
 * city/ builds it from these numbers, ui/ shows the prompt and the screen, player/ poses the hero and the camera.
 */
export interface Shop {
  island: string;
  name: string;
  merchantName: string;
  /** Centre of the stage deck (walkable top, 5.2 × 3.4 m) and its facing (front = toward the square). */
  stage: { position: Vec3; yaw: number };
  /** Where the merchant perches (feet), on the front edge of the stage, and where she looks by default. */
  merchant: { position: Vec3; yaw: number };
  /**
   * The golden rug on the grass in front of the stage. Standing within `radius` of it (on the ground, slowly) makes
   * the « Boutique » prompt appear; the prompt goes away beyond `leaveRadius`.
   */
  rug: { position: Vec3; radius: number; leaveRadius: number };
  /** Fitting room: while the shop is open the hero hovers here with the glider open, facing `yaw`. */
  fitting: { position: Vec3; yaw: number };
  /** Camera of the shop screen in landscape (the UI panel covers the right side) and in portrait (bottom sheet). */
  camera: { position: Vec3; target: Vec3; portrait: { position: Vec3; target: Vec3 } };
  /** Nothing else (chest, coin, crystal, respawn) may sit within this distance of the rug. */
  clearRadius: number;
  /** Centre of the bouquet of the « Feu d’artifice » item. */
  fireworks: Vec3;
}

// ---------------------------------------------------------------- « La Nuit des Zombies » (docs/design/zombies.md)
/** Weapons of the zombie world. `poings` (bare fists) is always owned; the four others are hidden in caches. */
export type WeaponKey = 'poings' | 'epee' | 'hache' | 'arbalete' | 'baton';

/** A hidden weapon: a glinting weapon rack / chest. Touch it to take the weapon (kept until the end of the run). */
export interface WeaponCache {
  id: string;
  weapon: Exclude<WeaponKey, 'poings'>;
  /** Island id. */
  island: string;
  /** Feet point of the cache (on solid ground). */
  position: Vec3;
  /** Facing of the cache's front. */
  yaw: number;
  /** French: where it is once found, e.g. « En haut de la Tour du Guet ». */
  name: string;
  /** French: a hint shown by the HUD before it is found, e.g. « Là où le guetteur surveille la nuit… ». */
  hint: string;
  /** Pickup radius (m) around position + 0.8 m. */
  radius: number;
  /**
   * « L'Arène » only: the cache is a crate that falls from the sky at the start of the calm before this wave (1 = the
   * very first calm); until then it is not there (not drawn, not pickable, no hint). Absent = there from the start.
   */
  wave?: number;
}

/** Where zombies come from. `tombe`: rises out of a grave; `bord`: climbs over the island's edge; `citrouille`: bursts out of a giant pumpkin. */
export interface ZombieSpawn { id: string; /** `ciel`: falls from the sky (the arena's giant), `foudre`: in a bolt of lightning (the boss); both never in level data */ kind: 'tombe' | 'bord' | 'citrouille' | 'ciel' | 'foudre'; island: string; position: Vec3; /** facing when it appears */ yaw: number }

/** A heart potion on a little stand: +1 heart. Back at the start of every wave. */
export interface HeartPickup { id: string; island: string; position: Vec3 }

export interface ZombieLevel {
  caches: WeaponCache[];
  spawns: ZombieSpawn[];
  potions: HeartPickup[];
  /** Where a moon hangs (direction FROM the scene toward the moon, any length): world/ lights the night with it. */
  moon: Vec3;
  /** « L'Arène » only: explosive barrels (feet points). Hit one: it blows up a moment later and throws the zombies away. */
  barrels?: Vec3[];
}

export interface LevelData {
  cloudY: number;
  /** Below this the player has fallen: fade out and respawn. */
  killY: number;
  spawn: { position: Vec3; yaw: number };
  islands: Island[];
  bridges: Bridge[];
  updrafts: Updraft[];
  crystals: Crystal[];
  tower: Tower;
  chests: Chest[];
  looseCoins: LooseCoin[];
  perches: Perch[];
  shop: Shop;
  /** Pièces credited when the 12th crystal is taken (« Le Trésor de la Cité »). */
  finalePrize: number;
  /** Only in « La Nuit des Zombies »: caches, zombie spawns, potions, the moon. Absent in the Cité. */
  zombies?: ZombieLevel;
}

const island = (id: string, name: string, theme: Island['theme'], x: number, z: number, topY: number, flatRadius: number, radius: number, respawnOffset: readonly [number, number] = [0, 0]): Island =>
  ({ id, name, theme, x, z, topY, flatRadius, radius, respawn: [x + respawnOffset[0], topY, z + respawnOffset[1]] });

const islands: Island[] = [
  island('citadel', 'Place du Beffroi', 'citadel', 0, 0, 60, 24, 28, [6, 14]),
  island('market', 'Quartier du Marché', 'market', 64, -20, 52, 14, 17, [-6, 2]),
  island('mill', 'Île du Moulin', 'mill', -60, 28, 54, 12, 15, [5, -2]),
  island('garden', 'Jardins Suspendus', 'garden', -26, -72, 40, 14, 17, [2, 4]),
  island('mage', 'Rocher du Mage', 'mage', 24, 74, 36, 10, 13, [0, -3]),
  island('watch', 'La Vigie', 'watch', 48, 42, 68, 6, 8),
  // Stepping stones: a parkour descent from the citadel's south rim toward the gardens.
  island('step1', 'Pierre 1', 'rock', -9, -33, 57, 2.6, 3.6),
  island('step2', 'Pierre 2', 'rock', -14, -42, 54, 2.6, 3.6),
  island('step3', 'Pierre 3', 'rock', -19, -51, 50.5, 2.6, 3.6),
];

const byId = (id: string) => islands.find((i) => i.id === id)!;

/** Point on the flat rim of island `a`, facing island `b` (inset so the bridge end rests on solid ground). */
function rimToward(a: Island, b: Island, inset = 1.5): Vec3 {
  const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
  const r = a.flatRadius - inset;
  return [a.x + (dx / d) * r, a.topY, a.z + (dz / d) * r];
}
const bridge = (id: string, a: string, b: string, width = 3): Bridge =>
  ({ id, from: rimToward(byId(a), byId(b)), to: rimToward(byId(b), byId(a)), width });
const mid = (a: Vec3, b: Vec3, up = 0): Vec3 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + up, (a[2] + b[2]) / 2];

const bridges: Bridge[] = [
  bridge('b_market', 'citadel', 'market'),
  bridge('b_mill', 'citadel', 'mill'),
];

const tower: Tower = { base: [-8, 60, -8], radius: 4.5, height: 30, platformRadius: 6 };

const updrafts: Updraft[] = [
  // Magic lift beside the belfry: the way up to the launch platform (top at y = 90).
  { id: 'u_tower', base: [0.6, 60, -8], radius: 2.2, height: 35, strength: 12 },
  // Ways back up from the two low islands.
  // (Kept 6 m to the side of the line step3 → garden centre: a running jump off the last stone lands around
  // (-22, -60.5) and must not be scooped up by the column.)
  { id: 'u_garden', base: [-17.4, 40, -65], radius: 3, height: 42, strength: 14 },
  { id: 'u_mage', base: [21, 36, 66], radius: 3, height: 58, strength: 14 },
];

const crystals: Crystal[] = [
  { id: 'c_plaza', position: [5, 61.3, 7], airborne: false },
  { id: 'c_tower', position: [-8, 91.4, -8], airborne: false },
  { id: 'c_bridge', position: mid(bridges[0].from, bridges[0].to, 0.6), airborne: false },
  { id: 'c_market', position: [70, 53.3, -26], airborne: false },
  { id: 'c_air_market', position: [30, 73, -14], airborne: true },
  { id: 'c_mill', position: [-65, 55.3, 33], airborne: false },
  { id: 'c_air_mill', position: [-34, 76, 10], airborne: true },
  { id: 'c_step', position: [-14, 55.4, -42], airborne: false },
  { id: 'c_garden', position: [-30, 41.3, -77], airborne: false },
  { id: 'c_mage', position: [27, 37.3, 79], airborne: false },
  { id: 'c_air_watch', position: [36, 84, 55], airborne: true },
  { id: 'c_watch', position: [48, 69.3, 42], airborne: false },
];

// ---------------------------------------------------------------- treasure
const R_GROUND = 1.7, R_PERCH = 2.4, R_AIR = 2.6;
const chest = (id: string, tier: ChestTier, place: string, position: Vec3, yaw: number, name: string, riddle: string, o: { airborne?: boolean; radius?: number; reward?: ItemId } = {}): Chest =>
  ({ id, tier, place, position, yaw, name, riddle, airborne: !!o.airborne, radius: o.radius ?? (o.airborne ? R_AIR : R_GROUND), reward: o.reward });

/** Plank nests on two natural rock needles (tops measured at y = 25.05 and 41.72). */
const perches: Perch[] = [
  { id: 'p_plongeon', position: [34.0, 25.2, 27.4], half: 1.3 },
  { id: 'p_pont', position: [44.8, 41.87, -11.6], half: 1.3 },
];

const chests: Chest[] = [
  // --- Place du Beffroi
  chest('k_bienvenue', 'bois', 'citadel', [2, 60, 11], 0.93, 'Le coffre de bienvenue', 'Juste devant toi, au réveil.'),
  chest('k_taverne', 'bois', 'citadel', [24.2, 59.86, 5.2], 1.36, 'Derrière la taverne', 'Je me cache derrière la maison qui sent bon la soupe.'),
  chest('k_beffroi', 'bois', 'citadel', [-11.9, 60, -14.2], -2.58, 'Derrière le Beffroi', 'Fais le tour de la grande tour, côté sapins.'),
  chest('k_toit_taverne', 'dore', 'citadel', [19.9, 71.17, 3.4], -1.96, 'Le toit de la taverne', 'Suis les fanions du Beffroi jusqu’à la cheminée qui fume.'),
  chest('k_plongeon', 'royal', 'citadel', [34.0, 25.2, 27.4], -2.25, 'Le Grand Plongeon', 'Tout en bas, entre la Place et la Vigie. Il faut oser plonger !', { radius: R_PERCH, reward: 'voile:royale' }),
  // --- under the rope bridge to the market
  chest('k_pont', 'dore', 'market', [44.8, 41.87, -11.6], -2.4, 'Sous le pont de corde', 'Les gens du Marché me marchent au-dessus de la tête.', { radius: R_PERCH }),
  // --- Quartier du Marché
  chest('k_auvent', 'bois', 'market', [62.0, 54.79, -25.2], 0.35, 'Sur l’auvent jaune', 'Une caisse, deux caisses… et hop, sur le toit rayé !'),
  chest('k_toit_rouge', 'dore', 'market', [60.8, 61.5, -29.0], -0.9, 'Le grand toit rouge', 'Sur la plus haute maison du Marché. Viens par le ciel !'),
  // --- Île du Moulin
  chest('k_moulin', 'bois', 'mill', [-70.5, 54, 23.3], -1.9, 'Derrière le moulin', 'Fais le tour des grandes ailes.'),
  chest('k_chapeau', 'dore', 'mill', [-64.3, 68.89, 23.2], 1.57, 'Le chapeau du moulin', 'Plus haut que les ailes qui tournent.'),
  // --- Jardins Suspendus
  chest('k_kiosque', 'bois', 'garden', [-21.4, 40.2, -78.6], -0.6, 'Sous le kiosque', 'À l’ombre, sous la lanterne du jardin.'),
  chest('k_cerisier', 'dore', 'garden', [-33.3, 45.6, -62.7], 0.9, 'Dans le cerisier', 'Dans l’arbre rose, près de l’étang.'),
  // --- Rocher du Mage
  chest('k_mage', 'bois', 'mage', [14.2, 35.98, 76.8], -1.5, 'Derrière la tour du mage', 'Le mage ne regarde jamais derrière sa tour.'),
  chest('k_tour', 'dore', 'mage', [20.0, 48.0, 78.1], 3.0, 'Dans la tour brisée', 'Entre le bas et le haut de la tour cassée.'),
  // --- La Vigie
  chest('k_vigie', 'royal', 'watch', [44.8, 71.5, 38.8], -2.36, 'Le nid de la Vigie', 'L’échelle est trop courte. Il faut arriver par le ciel !', { reward: 'sillage:comete' }),
  // --- balloons: each hangs on a natural glide line and shows a shortcut
  chest('k_ballon_est', 'dore', 'ciel', [24.5, 80.0, 24.1], -2.2, 'Le ballon de l’Est', 'Du haut du Beffroi, vole vers la Vigie.', { airborne: true }),
  chest('k_ballon_sud', 'dore', 'ciel', [-17, 82.0, -44], 0.3, 'Le ballon du Sud', 'Du haut du Beffroi, vole vers les Jardins.', { airborne: true }),
  chest('k_ballon_retour', 'dore', 'ciel', [15.5, 90.2, 48.8], 0.3, 'Le ballon du retour', 'Monte dans le vent du Mage, puis rentre à la Place.', { airborne: true }),
];

/** `n` coins evenly spaced from `a` to `b` (both included). */
const trail = (id: string, a: Vec3, b: Vec3, n: number): LooseCoin[] =>
  Array.from({ length: n }, (_, i) => {
    const t = n > 1 ? i / (n - 1) : 0;
    return { id: `${id}_${i + 1}`, trail: id, position: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t] as const };
  });

const looseCoins: LooseCoin[] = [
  // "Jump over the rope here": a string of coins hanging from rail height down to the needle under the bridge.
  ...trail('t_pont', [44.8, 54.4, -11.6], [44.8, 44.4, -11.6], 6),
  // The glide line from the last stepping stone to the top of the cherry tree.
  ...trail('t_pierres', [-22.5, 53.4, -53.8], [-32.3, 50.6, -61.9], 5),
  // From the Mage's updraft into the bowl of the broken tower.
  ...trail('t_mage', [20.9, 54.6, 69.0], [20.1, 51.0, 76.8], 5),
];

// The stage: polar (129°, 10.6 m) on the market island, facing the maypole (see city/islands.ts dressMarket).
const market = byId('market');
const STAGE_X = market.x + Math.cos((129 * Math.PI) / 180) * 10.6, STAGE_Z = market.z + Math.sin((129 * Math.PI) / 180) * 10.6;
const STAGE_YAW = Math.atan2(market.x - STAGE_X, market.z - STAGE_Z);
/**
 * Point in the stage's frame: `f` metres in front of the stage centre (toward the square), `r` metres to the RIGHT
 * of someone standing on the square and facing the stage, `up` metres above the grass.
 */
const stagePoint = (f: number, r: number, up: number): Vec3 =>
  [STAGE_X + Math.sin(STAGE_YAW) * f + Math.cos(STAGE_YAW) * r, market.topY + up, STAGE_Z + Math.cos(STAGE_YAW) * f - Math.sin(STAGE_YAW) * r];

const shop: Shop = {
  island: 'market',
  name: 'Chez Chouette',
  merchantName: 'Madame Chouette',
  stage: { position: [STAGE_X, market.topY + 0.76, STAGE_Z], yaw: STAGE_YAW },
  // Front corner of the deck on the bridge side: the first thing seen when arriving, and in the shop screen she sits
  // between the hero (left third of the picture) and the panel (right 46 %).
  merchant: { position: stagePoint(1.0, 1.3, 0.76), yaw: STAGE_YAW },
  rug: { position: stagePoint(3.7, 0, 0), radius: 2.4, leaveRadius: 3.4 },
  fitting: { position: stagePoint(3.7, 0, 0), yaw: STAGE_YAW },
  // Between the rug and the maypole (9.5 m in front of the stage is the limit: the pole stands at 10.6 m).
  camera: {
    position: stagePoint(9.3, 1.4, 2.4), target: stagePoint(3.7, 2.2, 1.5),
    portrait: { position: stagePoint(9.6, 0.3, 3.2), target: stagePoint(3.7, 0, -1.0) },
  },
  clearRadius: 4.5,
  fireworks: [market.x, market.topY + 30, market.z],
};

export const LEVEL: LevelData = {
  cloudY: 0,
  killY: 14,
  // Facing the plaza and the belfry.
  spawn: { position: [6, 60, 14], yaw: Math.atan2(-14, -22) },
  islands, bridges, updrafts, crystals, tower,
  chests, looseCoins, perches, shop,
  finalePrize: 50,
};

export const islandById = byId;
