/**
 * Every number of the zombie night (design: docs/design/zombies.md « Survival rules »). Units: metres, seconds.
 * Aim: a child finishes the night in 8–12 minutes and is caught sometimes in waves 4–5.
 */
import type { WeaponKey, ZombieKind } from '../core/types';

export const NIGHT = {
  waves: 5,
  maxHearts: 5,
  /** Calm before the first wave (time to find the sword) and between two waves. */
  firstCalm: 25,
  calm: 15,
  /** Invincibility after a hit, and how hard a zombie's touch shoves the hero (m/s, hop m/s). */
  invincible: 1.2,
  knock: { speed: 8.5, hop: 4.2 },
  /** Never more zombies on the map at once (low tier / above). */
  maxAlive: { low: 12, other: 18 },
  /** A new zombie every … seconds while the wave still has some to send (min, max), and how many at a time. */
  spawnGap: [1.3, 2.4] as const,
  /** No spawn point closer than this to the hero. */
  spawnClear: 8,
  /** Time of day after each cleared wave: 1 = deep night … 0 = sunrise (dawn after the last wave). */
  todAfterWave: [1, 0.85, 0.7, 0.55, 0.4, 0] as const,
  /** Coins: per zombie (costaud more), per wave survived, at dawn. */
  coins: { normal: 1, rapide: 1, costaud: 3, wave: 10, dawn: 50 },
} as const;

/** The waves: how many of each kind. */
export const WAVES: readonly Readonly<Record<ZombieKind, number>>[] = [
  { normal: 6, rapide: 0, costaud: 0 },
  { normal: 10, rapide: 2, costaud: 0 },
  { normal: 12, rapide: 4, costaud: 1 },
  { normal: 14, rapide: 6, costaud: 2 },
  { normal: 16, rapide: 8, costaud: 4 },
];

export interface KindTuning {
  hp: number;
  /** walking speed m/s */
  speed: number;
  /** drawn size (1 = 1.82 m) and extra width */
  scale: number;
  broad: number;
  /** body radius for contacts / separation */
  radius: number;
  /** hearts taken by a touch, and the shove multiplier */
  damage: number;
  shove: number;
  /** how far a blow throws it (1 = normal; costaud barely moves) */
  mass: number;
  /** walk cycle speed (radians per metre walked) */
  cadence: number;
}

export const KINDS: Readonly<Record<ZombieKind, KindTuning>> = {
  normal: { hp: 3, speed: 2.6, scale: 1, broad: 1, radius: 0.42, damage: 1, shove: 1, mass: 1, cadence: 3.1 },
  rapide: { hp: 1, speed: 4.6, scale: 0.76, broad: 0.92, radius: 0.34, damage: 1, shove: 0.8, mass: 0.7, cadence: 4.6 },
  costaud: { hp: 10, speed: 1.8, scale: 1.32, broad: 1.28, radius: 0.62, damage: 2, shove: 1.7, mass: 3.2, cadence: 2.3 },
};

export interface WeaponTuning {
  /** seconds between two attacks */
  cooldown: number;
  damage: number;
  /** throw speed of a hit zombie (m/s) and its hop */
  knock: number;
  hop: number;
  /** melee: reach (m) and half-angle of the arc (radians, π = all around); when the blow lands (s after the press) */
  reach?: number;
  arc?: number;
  delay?: number;
  /** ranged: projectile speed, range, auto-aim half-angle; area burst radius / damage (fireball) */
  speed?: number;
  range?: number;
  cone?: number;
  burst?: number;
  burstDamage?: number;
}

export const WEAPON_TUNING: Readonly<Record<WeaponKey, WeaponTuning>> = {
  // fun but weak: three punches for a normal zombie, pushes back
  poings: { cooldown: 0.36, damage: 1, knock: 6, hop: 2.5, reach: 1.7, arc: 0.95, delay: 0.08 },
  // quick slashes in a front arc: two for a normal zombie, one for a rapide
  epee: { cooldown: 0.3, damage: 1.5, knock: 6.5, hop: 3, reach: 2.4, arc: 1.15, delay: 0.1 },
  // slower, a spinning strike all around, huge knock-back
  hache: { cooldown: 0.72, damage: 3, knock: 14, hop: 7, reach: 3, arc: Math.PI, delay: 0.2 },
  // bolts at the nearest zombie in front (35° cone, 25 m), fast cadence
  arbalete: { cooldown: 0.26, damage: 1.5, knock: 4, hop: 2, speed: 36, range: 25, cone: (35 * Math.PI) / 180 },
  // fireballs with a small area burst: the strongest
  baton: { cooldown: 0.55, damage: 3, knock: 8, hop: 4.5, speed: 21, range: 28, cone: (35 * Math.PI) / 180, burst: 2.4, burstDamage: 1.5 },
};
