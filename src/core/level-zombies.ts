/**
 * LEVEL DATA of « La Nuit des Zombies » — single source of truth for its gameplay positions.
 * Same shape as the Cité's LEVEL (`LevelData`), plus `zombies` (caches, spawns, potions, moon).
 * Design: docs/design/zombies.md. Units: metres, Y up; sea of clouds at y = 0 as in the Cité.
 *
 * The map: a haunted hamlet on a big floating island, a graveyard and a pumpkin patch reached by bridges, a ruined
 * chapel that can only be reached by gliding from the top of the watchtower.
 *
 * Owner: the world team (positions may be tuned against the real geometry; keep every id and every count).
 */
import type { Bridge, Island, LevelData, Shop, Tower, Updraft, Vec3, ZombieLevel, ZombieSpawn } from './level';

const island = (id: string, name: string, theme: Island['theme'], x: number, z: number, topY: number, flatRadius: number, radius: number, respawnOffset: readonly [number, number] = [0, 0]): Island =>
  ({ id, name, theme, x, z, topY, flatRadius, radius, respawn: [x + respawnOffset[0], topY, z + respawnOffset[1]] });

const islands: Island[] = [
  // The first island is the "main" one (casters, fallbacks): the hamlet.
  island('hameau', 'Le Hameau Maudit', 'hameau', 0, 0, 50, 26, 30, [0, 8]),
  island('cimetiere', 'Le Vieux Cimetière', 'cimetiere', 54, -14, 46, 15, 18, [-8, 2]),
  island('potager', 'Le Potager aux Citrouilles', 'potager', -48, -26, 48, 12, 15, [7, 4]),
  island('chapelle', 'La Chapelle en Ruine', 'chapelle', -36, 38, 56, 9, 12, [3, -4]),
];

const byId = (id: string) => islands.find((i) => i.id === id)!;

function rimToward(a: Island, b: Island, inset = 1.5): Vec3 {
  const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
  const r = a.flatRadius - inset;
  return [a.x + (dx / d) * r, a.topY, a.z + (dz / d) * r];
}
const bridge = (id: string, a: string, b: string, width = 3): Bridge =>
  ({ id, from: rimToward(byId(a), byId(b)), to: rimToward(byId(b), byId(a)), width });

const bridges: Bridge[] = [
  bridge('b_cimetiere', 'hameau', 'cimetiere'),
  bridge('b_potager', 'hameau', 'potager'),
];

/** « La Tour du Guet »: the watchtower of the hamlet. The crossbow waits on its platform; from there you glide to the chapel. */
const tower: Tower = { base: [-12, 50, -10], radius: 3.5, height: 20, platformRadius: 5 };

const updrafts: Updraft[] = [
  // Beside the watchtower: the only way up to its platform (top at y = 70).
  { id: 'u_guet', base: [-6.2, 50, -10], radius: 2.2, height: 26, strength: 12 },
];

// ---------------------------------------------------------------- zombies
const hameau = byId('hameau'), cimetiere = byId('cimetiere'), potager = byId('potager'), chapelle = byId('chapelle');

/** `n` points on a circle of radius `r` around island `isl` (on its flat top), starting at `a0` degrees, facing the centre. */
function ring(prefix: string, kind: ZombieSpawn['kind'], isl: Island, r: number, n: number, a0: number, span = 360): ZombieSpawn[] {
  return Array.from({ length: n }, (_, i) => {
    const a = ((a0 + (span * i) / (span === 360 ? n : Math.max(1, n - 1))) * Math.PI) / 180;
    const x = isl.x + Math.cos(a) * r, z = isl.z + Math.sin(a) * r;
    return { id: `${prefix}${i + 1}`, kind, island: isl.id, position: [x, isl.topY, z] as const, yaw: Math.atan2(isl.x - x, isl.z - z) };
  });
}

const zombies: ZombieLevel = {
  caches: [
    { id: 'w_epee', weapon: 'epee', island: 'hameau', position: [14, 50, -6], yaw: -Math.PI / 2, radius: 1.6,
      name: 'Chez le forgeron', hint: 'Le forgeron a laissé quelque chose près de son enclume…' },
    { id: 'w_hache', weapon: 'hache', island: 'cimetiere', position: [61, 46, -20], yaw: -2.4, radius: 1.6,
      name: 'Dans la crypte', hint: 'Au fond du cimetière, une vieille crypte garde un secret.' },
    { id: 'w_arbalete', weapon: 'arbalete', island: 'hameau', position: [-12, 70, -10], yaw: 0.6, radius: 1.8,
      name: 'En haut de la Tour du Guet', hint: 'Là-haut, le guetteur surveillait la nuit. Le vent peut t’y porter.' },
    { id: 'w_baton', weapon: 'baton', island: 'chapelle', position: [-36, 56, 43], yaw: Math.PI, radius: 1.8,
      name: 'Sur l’autel de la chapelle', hint: 'Une chapelle flotte toute seule. Seuls ceux qui planent y arrivent.' },
  ],
  spawns: [
    // Graves of the cemetery.
    ...ring('s_tombe', 'tombe', cimetiere, 9, 6, 20, 300),
    // Giant pumpkins of the patch.
    ...ring('s_citrouille', 'citrouille', potager, 7, 3, 60, 240),
    // Hands over the hamlet's rim.
    ...ring('s_bord', 'bord', hameau, hameau.flatRadius - 1, 6, 15),
    // Two over the chapel's rim (so it is not a perfect hiding place).
    ...ring('s_chapelle', 'bord', chapelle, chapelle.flatRadius - 1, 2, 120, 120),
  ],
  potions: [
    { id: 'h_hameau', island: 'hameau', position: [-16, 50, 12] },
    { id: 'h_potager', island: 'potager', position: [potager.x - 4, potager.topY, potager.z - 4] },
    { id: 'h_cimetiere', island: 'cimetiere', position: [cimetiere.x - 6, cimetiere.topY, cimetiere.z + 8] },
  ],
  moon: [-0.45, 0.62, -0.64],
};

/**
 * Not used in this world (there is no shop at night: the purse fills here and is spent in the Cité). Present because
 * `LevelData.shop` is required; it points at a harmless spot of the hamlet. Modules must not build or open a shop
 * when `ctx.world === 'zombies'`.
 */
const P = (x: number, z: number, up = 0): Vec3 => [x, hameau.topY + up, z];
const shop: Shop = {
  island: 'hameau', name: '', merchantName: '',
  stage: { position: P(0, -20, 0.76), yaw: 0 }, merchant: { position: P(0, -20, 0.76), yaw: 0 },
  rug: { position: P(0, -17), radius: 0, leaveRadius: 0 }, fitting: { position: P(0, -17), yaw: 0 },
  camera: { position: P(0, -10, 2.4), target: P(0, -17, 1.5), portrait: { position: P(0, -10, 3), target: P(0, -17, 0) } },
  clearRadius: 0, fireworks: P(0, 0, 30),
};

export const ZOMBIE_LEVEL: LevelData = {
  cloudY: 0,
  killY: 14,
  // On the little square in front of the well, facing the watchtower.
  spawn: { position: [0, 50, 8], yaw: Math.atan2(-12 - 0, -10 - 8) },
  islands, bridges, updrafts, crystals: [], tower,
  chests: [], looseCoins: [], perches: [], shop,
  finalePrize: 0,
  zombies,
};
