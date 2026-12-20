/**
 * LEVEL DATA of « L'Arène des Zombies » — single source of truth for its gameplay positions.
 * Same shape as the other worlds (`LevelData`) plus `zombies` (caches, spawns, potions, barrels, moon).
 * Design: docs/design/arene.md. Units: metres, Y up; sea of clouds at y = 0.
 *
 * The map: ONE big round island floating above the clouds, a haunted cemetery closed all around by a high wrought-iron
 * fence (nobody gets out: no falling, no throwing zombies into the void). A low round stone dais in the middle carries a
 * mausoleum spire (`level.tower`). Zombies rise out of the graves, wave after wave, without end; crates with weapons
 * fall from the sky during some calms.
 *
 * Owner: the world team (positions may be tuned against the real geometry; keep every id and every count).
 */
import type { Island, LevelData, Shop, Tower, Vec3, ZombieLevel, ZombieSpawn } from './level';

const RAD = Math.PI / 180;

export const ARENA: Island = {
  id: 'arene', name: 'L’Arène', theme: 'arene', x: 0, z: 0, topY: 50, flatRadius: 24, radius: 28, respawn: [0, 50, 10],
};
const A = ARENA;

/** Point at polar (deg, r) on the arena floor (angle from +X toward +Z). */
const polar = (deg: number, r: number, up = 0): Vec3 => [A.x + Math.cos(deg * RAD) * r, A.topY + up, A.z + Math.sin(deg * RAD) * r];
const facingCentre = (p: Vec3) => Math.atan2(A.x - p[0], A.z - p[2]);

/**
 * The centre of the cemetery: a round stone dais (radius `platformRadius`, 0.35 m high) and on it a mausoleum spire
 * (radius `radius`, `height` m). Called "tower" because `LevelData` needs one (the camera frames it on
 * the title screen); there is nothing to climb.
 */
const tower: Tower = { base: [A.x, A.topY, A.z], radius: 1.1, height: 7, platformRadius: 3.2 };

/** Spawns placed one by one at polar (deg, r), facing the centre. */
function spots(prefix: string, kind: ZombieSpawn['kind'], at: readonly (readonly [number, number])[]): ZombieSpawn[] {
  return at.map(([deg, r], i) => {
    const position = polar(deg, r);
    return { id: `${prefix}${i + 1}`, kind, island: A.id, position, yaw: facingCentre(position) };
  });
}

/** The closed fence ring (on the flat floor): a tall wrought-iron fence plus an invisible wall nobody gets over. */
export const ARENA_FENCE_RADIUS = 22.5;
/** Where locked gates (stone pillars, a bigger arch of iron) stand in the fence. */
export const ARENA_GATE_ANGLES: readonly number[] = [0, 90, 180, 270];

const crate = (id: string, weapon: 'epee' | 'hache' | 'arbalete' | 'baton', deg: number, r: number, wave: number, hint: string) => {
  const position = polar(deg, r);
  return { id, weapon, island: A.id, position, yaw: facingCentre(position), radius: 1.8, wave, name: 'Tombée du ciel', hint };
};

const zombies: ZombieLevel = {
  caches: [
    crate('w_epee', 'epee', 40, 10, 1, 'Une caisse est tombée du ciel ! Va vite l’ouvrir.'),
    crate('w_hache', 'hache', 200, 12.5, 3, 'Une nouvelle caisse est tombée ! Une arme t’attend dedans.'),
    crate('w_arbalete', 'arbalete', 300, 13, 5, 'Une caisse ! Prends-la avant le Géant…'),
    crate('w_baton', 'baton', 140, 14, 7, 'La dernière caisse est tombée : l’arme la plus forte !'),
  ],
  spawns: [
    // Graves: an outer ring near the fence and a few closer in (the stone stands just behind each point, outward).
    ...spots('s_tombe', 'tombe', [[22, 18.5], [68, 18.5], [112, 18.5], [158, 18.5], [202, 18.5], [248, 18.5], [292, 18.5], [338, 18.5],
      [0, 11.5], [120, 11.5], [240, 11.5]]),
  ],
  potions: [
    { id: 'h_est', island: A.id, position: polar(0, 16.5) },
    { id: 'h_ouest', island: A.id, position: polar(180, 16.5) },
  ],
  barrels: [15, 75, 135, 195, 255, 315].map((deg) => polar(deg, 17.5)),
  moon: [0.24, 0.375, -0.896],
};

/** Not used in this world (no shop): see level-zombies.ts. Points at a harmless spot of the floor. */
const P = (x: number, z: number, up = 0): Vec3 => [x, A.topY + up, z];
const shop: Shop = {
  island: A.id, name: '', merchantName: '',
  stage: { position: P(0, -20, 0.76), yaw: 0 }, merchant: { position: P(0, -20, 0.76), yaw: 0 },
  rug: { position: P(0, -17), radius: 0, leaveRadius: 0 }, fitting: { position: P(0, -17), yaw: 0 },
  camera: { position: P(0, -10, 2.4), target: P(0, -17, 1.5), portrait: { position: P(0, -10, 3), target: P(0, -17, 0) } },
  clearRadius: 0, fireworks: P(0, 0, 30),
};

export const ARENE_LEVEL: LevelData = {
  cloudY: 0,
  killY: 14,
  // South of the dais, facing it.
  spawn: { position: [0, 50, 10], yaw: Math.PI },
  islands: [A], bridges: [], updrafts: [], crystals: [], tower,
  chests: [], looseCoins: [], perches: [], shop,
  finalePrize: 0,
  zombies,
};
