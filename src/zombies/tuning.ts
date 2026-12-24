/**
 * Every number of the zombie night (design: docs/design/zombies.md « Survival rules »). Units: metres, seconds.
 * Aim: a child finishes the night in 8–12 minutes and is caught sometimes in waves 4–5.
 */
import type { ArenaDifficulty, WeaponKey, ZombieKind } from '../core/types';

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
  coins: { normal: 1, rapide: 1, costaud: 3, sauteur: 2, geant: 25, foudre: 60, wave: 10, dawn: 50 },
} as const;

/** The waves: how many of each kind. */
export type WaveSpec = Readonly<Record<ZombieKind, number>>;
const wave = (normal: number, rapide: number, costaud: number): WaveSpec => ({ normal, rapide, costaud, sauteur: 0, geant: 0, foudre: 0 });
/** The last wave brings the boss (`foudre`), so a few zombies fewer than before him. */
export const WAVES: readonly WaveSpec[] = [wave(6, 0, 0), wave(10, 2, 0), wave(12, 4, 1), wave(14, 6, 2), { ...wave(14, 7, 3), foudre: 1 }];

// ---------------------------------------------------------------- « L'Arène du Cimetière » (docs/design/arene.md)
export const ARENA = {
  firstCalm: 15,
  calm: 10,
  /** a giant every … waves (two of them from wave `twoGiants`) */
  giantEvery: 5,
  twoGiants: 20,
  /** never more than this many zombies in one wave (the map holds at most maxAlive at once anyway) */
  maxPerWave: 60,
  /** the walking speed grows by this much per wave, up to `speedCap` (× the difficulty's) */
  speedPerWave: 0.015,
  speedCap: 1.3,
  /** spawn gaps never shorter than this fraction of NIGHT.spawnGap */
  gapFloor: 0.45,
  /** giant: a slam when the hero is within `slamReach` m (wind-up `slamWindup` s, then `slamCd` s of rest); the
   *  shockwave catches a hero on the ground within `slamRadius` m */
  slamReach: 4.6,
  slamWindup: 0.85,
  slamCd: 3.6,
  slamRadius: 5.2,
  slamKnock: 11,
  /** sauteur: leaps when the hero is between these distances (m), after a crouch; then rests */
  leap: { min: 2.6, max: 7.5, crouch: 0.38, flight: 0.62, rest: 2.2 },
  /** barrels: fuse after a hit (s), blast radius (m), damage, knock (m/s), hop, chain fuse, back every calm */
  barrel: { fuse: 0.7, radius: 4.6, damage: 6, knock: 17, hop: 8, chain: 0.2, heroKnock: 10 },
};

export const DIFFICULTY: Readonly<Record<ArenaDifficulty, { hearts: number; count: number; speed: number; giant: number }>> = {
  facile: { hearts: 7, count: 0.7, speed: 0.88, giant: 0.7 },
  normal: { hearts: 5, count: 1, speed: 1, giant: 1 },
  difficile: { hearts: 4, count: 1.3, speed: 1.1, giant: 1.35 },
};

// ---------------------------------------------------------------- the boss of both worlds (src/zombies/boss/)
export const BOSS = {
  /** PROVISIONAL name (banner, health bar). */
  name: 'Cornéclair',
  /** the arena: he comes every … waves, instead of the giant, with more health than in the night (weapons are at hand) */
  every: 10,
  arenaHp: 130,
  /** more health each time he comes back in the arena (fraction of the first time's) */
  perReturn: 0.35,
  /** no more than this many zombies on the map while he is there (him included); how many of his wave come before him */
  company: 7,
  after: { night: 6, arena: 3 },
  /** arrival: seconds, and when in it the big bolt falls (fraction); defeat: seconds */
  entrance: { time: 2.8, flash: 0.6 },
  defeatTime: 2.2,
  /** free radius he needs to arrive somewhere, and distance kept from an island's rim */
  clear: 1.7, edge: 3.5,
  /** the claw: starts within `trigger` m; `windup` s, he stops turning at `lockAt` of it; rakes `reach` m, ±`half` rad */
  claw: { trigger: 3.7, stand: 2.5, windup: 1.2, lockAt: 0.6, reach: 4.1, half: 1.05, follow: 0.6, rest: 1.3, cd: 1.0 },
  /** the lightning: horns charge, circles of `radius` m under the hero and `extra` around, then the bolts `delay` s later */
  bolt: { first: 3.5, cd: 6, charge: 0.6, delay: 1.15, radius: 1.7, height: 4, range: 34, rest: 0.8, spread: [3.9, 6.5] as const, maxSpots: 7, extra: { facile: 2, normal: 3, difficile: 4 } },
  /** leaping to a hero he cannot reach: after … s apart (or `stuck` s without moving), `min`–`max` m from him */
  leap: { far: 18, after: 3.5, stuck: 1.6, crouch: 0.7, flight: 0.9, min: 4.5, max: 8, rest: 0.9 },
  /** anger: below this share of his health; walking speed and pace of his attacks */
  rage: { below: 0.35, speed: 1.3, pace: 1.18 },
};
/** Hit points of the boss: the night, or wave `n` of the arena (tougher every time he comes back). */
export const bossHp = (n: number, d: ArenaDifficulty | null): number =>
  Math.round(d ? BOSS.arenaHp * DIFFICULTY[d].giant * (1 + BOSS.perReturn * Math.max(0, Math.floor(n / BOSS.every) - 1)) : KINDS.foudre.hp);

/** Wave `n` (1, 2, 3…) of the arena: more and more zombies, new kinds joining, a giant every fifth wave, the boss every tenth. */
export function arenaWave(n: number, d: ArenaDifficulty): WaveSpec {
  const c = DIFFICULTY[d].count;
  const bossWave = n % BOSS.every === 0;
  const giantWave = !bossWave && n % ARENA.giantEvery === 0;
  const geant = giantWave ? (n >= ARENA.twoGiants ? 2 : 1) : 0;
  const foudre = bossWave ? 1 : 0;
  const calm = giantWave || bossWave ? 0.55 : 1; // the giant's and the boss's waves bring fewer others
  const r = (x: number) => Math.max(0, Math.round(x * c * calm));
  let normal = Math.max(geant || foudre ? 2 : 4, r(4 + n * 1.6));
  const rapide = n >= 2 ? r((n - 1) * 0.9) : 0;
  const sauteur = n >= 3 ? r((n - 2) * 0.7) : 0;
  const costaud = n >= 4 ? r((n - 3) * 0.45) : 0;
  const over = normal + rapide + sauteur + costaud + geant + foudre - ARENA.maxPerWave;
  if (over > 0) normal = Math.max(2, normal - over);
  return { normal, rapide, costaud, sauteur, geant, foudre };
}

/** Hit points of a giant in wave `n` (tougher every time it comes back). */
export const giantHp = (n: number, d: ArenaDifficulty): number =>
  Math.round(KINDS.geant.hp * DIFFICULTY[d].giant * (1 + 0.3 * (Math.floor(n / ARENA.giantEvery) - 1)));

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
  // the arena: leaps at the hero (src/zombies/horde.ts), a little smaller and springy
  sauteur: { hp: 2, speed: 3.0, scale: 0.88, broad: 0.95, radius: 0.38, damage: 1, shove: 1, mass: 0.8, cadence: 3.6 },
  // the arena's giant: huge, slow, barely moved, slams the ground
  geant: { hp: 45, speed: 1.6, scale: 2.5, broad: 1.35, radius: 1.05, damage: 1, shove: 2.2, mass: 9, cadence: 1.5 },
  // the boss of both worlds (boss/): never moved by a blow; only his announced attacks hurt (one heart)
  foudre: { hp: 100, speed: 2.1, scale: 2.35, broad: 1.1, radius: 1.0, damage: 1, shove: 1.5, mass: 40, cadence: 1.7 },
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
