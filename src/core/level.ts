/**
 * LEVEL DATA — single source of truth for everything gameplay-relevant.
 * Units: metres, Y up. The character is ~1.8 m tall. The sea of clouds lies at y = CLOUD_Y.
 * Owned by core — module agents must not edit this file (report needed changes instead).
 */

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
  theme: 'citadel' | 'market' | 'mill' | 'garden' | 'mage' | 'watch' | 'rock';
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

export const LEVEL: LevelData = {
  cloudY: 0,
  killY: 14,
  // Facing the plaza and the belfry.
  spawn: { position: [6, 60, 14], yaw: Math.atan2(-14, -22) },
  islands, bridges, updrafts, crystals, tower,
};

export const islandById = byId;
