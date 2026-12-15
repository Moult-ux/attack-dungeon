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
  island('chapelle', 'La Chapelle en Ruine', 'chapelle', -36, 38, 56, 9, 12, [6.5, -2]),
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

/**
 * « La Tour du Guet »: the watchtower of the hamlet, at the back of the square, clear of the path to the pumpkin patch.
 * The crossbow waits on its platform; from there you glide to the chapel (≈ 60 m away, 14 m lower).
 */
const tower: Tower = { base: [-9, 50, -16], radius: 3.5, height: 20, platformRadius: 5 };

const updrafts: Updraft[] = [
  // Beside the watchtower, on the square side: the only way up to its platform (top at y = 70). The column (r 2.2)
  // stands 7.8 m from the tower axis, so it never grazes the platform (r 5); at its top (76) a nudge toward the
  // tower lands you on the platform.
  { id: 'u_guet', base: [-5.18, 50, -9.2], radius: 2.2, height: 26, strength: 12 },
];

// ---------------------------------------------------------------- zombies
const hameau = byId('hameau'), cimetiere = byId('cimetiere'), potager = byId('potager'), chapelle = byId('chapelle');
const RAD = Math.PI / 180;

/** Point at polar (deg, r) on island `isl` (angle from +X toward +Z), on its flat top. */
const polar = (isl: Island, deg: number, r: number, up = 0): Vec3 => [isl.x + Math.cos(deg * RAD) * r, isl.topY + up, isl.z + Math.sin(deg * RAD) * r];
/** Spawns placed one by one at polar (deg, r), facing the island centre. */
function spots(prefix: string, kind: ZombieSpawn['kind'], isl: Island, at: readonly (readonly [number, number])[]): ZombieSpawn[] {
  return at.map(([deg, r], i) => {
    const position = polar(isl, deg, r);
    return { id: `${prefix}${i + 1}`, kind, island: isl.id, position, yaw: Math.atan2(isl.x - position[0], isl.z - position[2]) };
  });
}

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
    // In front of the blacksmith's anvil, off the path to the cemetery bridge, facing the square.
    { id: 'w_epee', weapon: 'epee', island: 'hameau', position: [12.5, 50, -9], yaw: Math.atan2(-12.5, 9), radius: 1.6,
      name: 'Chez le forgeron', hint: 'Le forgeron a laissé quelque chose près de son enclume…' },
    // Inside the crypt at the back of the cemetery (its door faces the cemetery centre).
    { id: 'w_hache', weapon: 'hache', island: 'cimetiere', position: polar(cimetiere, 340, 11.6), yaw: Math.atan2(-Math.cos(340 * RAD), -Math.sin(340 * RAD)), radius: 1.6,
      name: 'Dans la crypte', hint: 'Au fond du cimetière, une vieille crypte garde un secret.' },
    // Centre of the watchtower platform, facing the updraft side.
    { id: 'w_arbalete', weapon: 'arbalete', island: 'hameau', position: [tower.base[0], tower.base[1] + tower.height, tower.base[2]], yaw: Math.atan2(3.82, 6.8), radius: 1.8,
      name: 'En haut de la Tour du Guet', hint: 'Là-haut, le guetteur surveillait la nuit. Le vent peut t’y porter.' },
    // In front of the altar of the ruined chapel (altar toward +Z, the nave opens toward -Z), facing the nave.
    { id: 'w_baton', weapon: 'baton', island: 'chapelle', position: [-36, 56, 43], yaw: Math.PI, radius: 1.8,
      name: 'Sur l’autel de la chapelle', hint: 'Une chapelle flotte toute seule. Seuls ceux qui planent y arrivent.' },
  ],
  spawns: [
    // Graves of the cemetery: the soft earth in front of each stone (the stones stand 1.2 m further out). Kept clear of
    // the path from the bridge (165°) and of the crypt (340°).
    ...spots('s_tombe', 'tombe', cimetiere, [[20, 9], [65, 9], [110, 7.8], [215, 9], [260, 9], [305, 9]]),
    // Giant pumpkins of the patch (each pumpkin sits just behind its spawn point).
    ...spots('s_citrouille', 'citrouille', potager, [[60, 7.5], [180, 7.5], [300, 7.5]]),
    // Hands over the hamlet's rim.
    ...ring('s_bord', 'bord', hameau, hameau.flatRadius - 1, 6, 15),
    // Two over the chapel's rim, beside the nave (so it is not a perfect hiding place).
    ...spots('s_chapelle', 'bord', chapelle, [[165, 8], [215, 8]]),
  ],
  potions: [
    { id: 'h_hameau', island: 'hameau', position: [-16, 50, 12] },
    { id: 'h_potager', island: 'potager', position: [potager.x - 4, potager.topY, potager.z - 4] },
    { id: 'h_cimetiere', island: 'cimetiere', position: [cimetiere.x - 6, cimetiere.topY, cimetiere.z + 8] },
  ],
  // Low and big, to the right of the view from the spawn (which faces the watchtower): it side-lights the hamlet.
  moon: [0.24, 0.375, -0.896],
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
  spawn: { position: [0, 50, 8], yaw: Math.atan2(tower.base[0] - 0, tower.base[2] - 8) },
  islands, bridges, updrafts, crystals: [], tower,
  chests: [], looseCoins: [], perches: [], shop,
  finalePrize: 0,
  zombies,
};
