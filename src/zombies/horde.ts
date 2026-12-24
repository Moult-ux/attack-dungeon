/**
 * The horde: a fixed pool of zombies (no allocation after init), how they come out (graves: rise out of the earth;
 * pumpkins: burst out; edges: hands first, then they climb over), chase the hero across the bridges, shuffle apart,
 * get knocked back, fall off the islands, spin and pop when defeated. Drawing is look.ts; effects fx.ts.
 *
 * Ground: one ray down per zombie per frame against the collision world (they follow slopes and steps, stop at the
 * edge of an island unless a blow throws them over it); walls: one ray ahead while walking (they slide along houses).
 */
import * as THREE from 'three/webgpu';
import type { GameContext, RayHit, ZombieKind } from '../core/types';
import type { ZombieSpawn } from '../core/level';
import { type BvhCollisionWorld, createRayHit } from '../physics';
import { type ZombieFx } from './fx';
import { LOOK_COUNTS, ZOMBIE_CAPACITY, type ZombieLook, type ZombiePose } from './look';
import { Nav } from './nav';
import type { Boss } from './boss';
import { ARENA, BOSS, KINDS, type KindTuning } from './tuning';

export type ZombieMode = 'spawn' | 'walk' | 'stun' | 'defeat' | 'cheer' | 'crumble';

export interface Zombie {
  readonly slot: number;
  active: boolean;
  kind: ZombieKind;
  k: KindTuning;
  hp: number;
  mode: ZombieMode;
  /** seconds in the current mode */
  t: number;
  x: number; y: number; z: number; yaw: number;
  vy: number;
  /** knock-back velocity (m/s, horizontal) */
  kx: number; kz: number;
  grounded: boolean;
  groundY: number;
  // animation
  phase: number; stride: number; arms: number; flash: number; squash: number; squashV: number; tumble: number; tumbleV: number; spin: number;
  lunge: number;
  // spawning
  from: ZombieSpawn['kind'];
  sx: number; sy: number; sz: number; ex: number; ey: number; ez: number; spawnYaw: number; spawnTime: number;
  // navigation
  island: number; bridge: number; bdir: 1 | -1;
  // look
  shirt: number; pants: number; skin: number; seed: number;
  /** seconds before this zombie may hurt the hero again */
  touchCd: number;
  /** last defeat: thrown off the island (no pop on screen) */
  fell: boolean;
  /** hit points at full health (the giant's bar) */
  maxHp: number;
  /** the arena's special moves: seconds left of a sauteur's crouch / a giant's wind-up (0 = none), rest before the next */
  act: number;
  cd: number;
  /** a sauteur in the air on a leap (it can touch the hero while flying) */
  leap: boolean;
}

/** What the horde needs to know about the hero each frame. */
export interface HeroInfo {
  x: number; y: number; z: number;
  /** where the hero stands for the zombies: island index or bridge index (-1 = none) */
  island: number; bridge: number;
  /** may be touched now (not invincible, playing) */
  touchable: boolean;
}

const SPAWN_TIME: Record<ZombieSpawn['kind'], number> = { tombe: 1.55, citrouille: 0.95, bord: 1.7, ciel: 1.25, foudre: BOSS.entrance.time };
const DEFEAT_TIME = 0.5;
const GRAVITY = 24;
const UP = new THREE.Vector3(0, 1, 0), DOWN = new THREE.Vector3(0, -1, 0);
const smooth = (t: number) => t * t * (3 - 2 * t);
const wrap = (a: number) => a - Math.PI * 2 * Math.floor((a + Math.PI) / (Math.PI * 2));

export class Horde {
  readonly zombies: Zombie[] = [];
  readonly nav: Nav;
  private readonly world: BvhCollisionWorld;
  private readonly hit: RayHit = createRayHit();
  private readonly o = new THREE.Vector3();
  private readonly d = new THREE.Vector3();
  private dressed = Math.floor(Math.random() * 64);
  private readonly pose: ZombiePose = { x: 0, y: 0, z: 0, yaw: 0, phase: 0, stride: 0, arms: 0, flash: 0, squash: 1, scale: 1, broad: 1, tumble: 0, shirt: 0, pants: 0, skin: 0, seed: 0 };
  private readonly bridgeProbe = { t: 0, lateral: 0 };
  /** Pipelines are compiled during the first frames: one zombie is drawn far below the world. */
  prewarm = 4;
  /** Debug: nobody moves (screenshots). */
  /** Walkers stand still (knock-backs, spawns and defeats still play). */
  frozen = false;

  // hooks (wired by index.ts)
  onTouch: (z: Zombie) => void = () => {};
  /** A zombie is defeated (hp gone or fallen off): counted now; `fell` = thrown into the clouds. */
  onDefeat: (z: Zombie, fell: boolean) => void = () => {};
  /** The defeat animation ends in a pop (coins come out here). */
  onPop: (z: Zombie) => void = () => {};
  onSpawned: (z: Zombie) => void = () => {};
  /** A giant's slam hits the ground (or it lands from the sky: `landing`). index.ts decides what happens to the hero. */
  onSlam: (z: Zombie, landing: boolean) => void = () => {};
  /** The boss's own moves, animation and look (his zombie has the kind `foudre`; set by index.ts). */
  boss: Boss | null = null;
  private lastHero: HeroInfo | null = null;
  /** Walking speed multiplier (the arena: difficulty and wave). */
  speedScale = 1;

  constructor(private readonly ctx: GameContext, private readonly look: ZombieLook, private readonly fx: ZombieFx) {
    this.world = ctx.collision as BvhCollisionWorld;
    this.nav = new Nav(ctx.level);
    for (let i = 0; i < ZOMBIE_CAPACITY; i++) {
      this.zombies.push({
        slot: i, active: false, kind: 'normal', k: KINDS.normal, hp: 0, mode: 'walk', t: 0, x: 0, y: 0, z: 0, yaw: 0, vy: 0, kx: 0, kz: 0,
        grounded: true, groundY: 0, phase: 0, stride: 0, arms: 0, flash: 0, squash: 1, squashV: 0, tumble: 0, tumbleV: 0, spin: 0, lunge: 0,
        from: 'tombe', sx: 0, sy: 0, sz: 0, ex: 0, ey: 0, ez: 0, spawnYaw: 0, spawnTime: 1,
        island: 0, bridge: -1, bdir: 1, shirt: 0, pants: 0, skin: 0, seed: 0, touchCd: 0, fell: false, maxHp: 1, act: 0, cd: 0, leap: false,
      });
    }
  }

  get alive(): number { let n = 0; for (const z of this.zombies) if (z.active && z.mode !== 'defeat' && z.mode !== 'crumble') n++; return n; }

  /** Ground height under (x, z), searching down from `fromY`; NaN when there is none within `depth`. */
  groundAt(x: number, fromY: number, z: number, depth = 6): number {
    this.o.set(x, fromY, z);
    if (this.world.raycastInto(this.o, DOWN, depth, this.hit) && this.hit.normal.y > 0.5) return this.hit.point.y;
    return NaN;
  }

  /**
   * A new zombie at spawn point `sp` (its animation depends on `sp.kind`). Returns null when the pool is full.
   * `quick` skips the coming-out animation (debug).
   */
  spawn(kind: ZombieKind, sp: { kind: ZombieSpawn['kind']; position: readonly [number, number, number]; yaw: number; island?: string }, quick = false, hp?: number): Zombie | null {
    const z = this.zombies.find((o) => !o.active);
    if (!z) return null;
    const k = KINDS[kind];
    const [px, py, pz] = sp.position;
    let gy = this.groundAt(px, py + 2.5, pz, 8);
    if (!Number.isFinite(gy)) gy = py;
    z.active = true; z.kind = kind; z.k = k; z.hp = z.maxHp = hp ?? k.hp; z.mode = quick ? 'walk' : 'spawn'; z.t = 0;
    z.act = 0; z.cd = kind === 'geant' ? 1.5 : 0.8; z.leap = false;
    z.vy = 0; z.kx = 0; z.kz = 0; z.grounded = true; z.groundY = gy;
    z.phase = Math.random() * 6; z.stride = 0; z.arms = 2; z.flash = 0; z.squash = 1; z.squashV = 0; z.tumble = 0; z.tumbleV = 0; z.spin = 0; z.lunge = 0;
    z.from = sp.kind; z.spawnTime = SPAWN_TIME[sp.kind]; z.spawnYaw = sp.yaw;
    z.touchCd = 0.6; z.fell = false;
    // cycle through the palettes (co-prime strides) so neighbours rarely dress alike
    const n = ++this.dressed;
    z.shirt = (n * 3 + (Math.random() < 0.3 ? 1 : 0)) % LOOK_COUNTS.shirts;
    z.pants = (n * 5) % LOOK_COUNTS.pants;
    z.skin = (n + Math.floor(Math.random() * 2)) % LOOK_COUNTS.skins;
    z.seed = Math.random();
    const fx = Math.sin(sp.yaw), fz = Math.cos(sp.yaw);
    // where the coming-out animation starts and ends
    z.ex = px; z.ey = gy; z.ez = pz;
    if (sp.kind === 'tombe') { z.sx = px; z.sy = gy - 1.95; z.sz = pz; }
    else if (sp.kind === 'citrouille') { z.sx = px; z.sy = gy + 0.35; z.sz = pz; z.ex = px + fx * 1.7; z.ez = pz + fz * 1.7; const g2 = this.groundAt(z.ex, gy + 2, z.ez); if (Number.isFinite(g2)) z.ey = g2; }
    else if (sp.kind === 'ciel') { z.sx = px; z.sy = gy + 26; z.sz = pz; }
    else { z.sx = px - fx * 1.25; z.sy = gy - 1.85; z.sz = pz - fz * 1.25; }
    if (quick) { z.x = z.ex; z.y = z.ey; z.z = z.ez; z.arms = 1; } else { z.x = z.sx; z.y = z.sy; z.z = z.sz; }
    z.yaw = sp.yaw;
    z.island = this.nav.islandAt(z.ex, z.ey, z.ez);
    if (z.island < 0) z.island = 0;
    z.bridge = -1;
    if (!quick) this.spawnFx(z, true);
    if (kind === 'foudre') this.boss?.start(z, quick);
    this.onSpawned(z);
    return z;
  }

  /** The burst when a zombie starts to come out (and the dust while it does). */
  private spawnFx(z: Zombie, start: boolean): void {
    const fx = this.fx;
    if (z.from === 'tombe') {
      const n = start ? 10 : 2;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, s = 1.5 + Math.random() * 2.5;
        fx.sparks.emit(z.ex + Math.cos(a) * 0.3, z.ey + 0.1, z.ez + Math.sin(a) * 0.3, Math.cos(a) * s, 3 + Math.random() * 3, Math.sin(a) * s,
          { life: 0.6, size: 0.13, color: [0.32, 0.2, 0.12], drag: 1.5, gravity: 14 });
      }
      fx.smoke.puff(z.ex, z.ey + 0.2, z.ez, 0, 0.5, 0, [0.42, 0.62, 0.5], start ? 0.9 : 0.6, 1.1, { growth: 1.4, rise: 0.2 });
    } else if (z.from === 'citrouille') {
      for (let i = 0; i < 14; i++) {
        const a = Math.random() * Math.PI * 2, s = 3 + Math.random() * 4;
        fx.sparks.emit(z.sx, z.sy + 0.4, z.sz, Math.cos(a) * s, 3 + Math.random() * 4, Math.sin(a) * s,
          { life: 0.7, size: 0.16, color: i % 2 ? [2.2, 0.9, 0.08] : [1.2, 0.45, 0.05], drag: 1.2, gravity: 12 });
      }
      fx.smoke.puff(z.sx, z.sy + 0.6, z.sz, 0, 1.2, 0, [0.95, 0.6, 0.25], 1.1, 0.8, { growth: 1.5 });
    } else if (z.from === 'ciel' || z.from === 'foudre') {
      // nothing where it starts (high in the sky): a dark ring on the ground marks where it will land
    } else if (start) {
      fx.smoke.puff(z.ex, z.ey + 0.1, z.ez, 0, 0.4, 0, [0.6, 0.62, 0.7], 0.6, 0.9);
    }
  }

  /**
   * A blow. `dx, dz`: direction of the push (any length); `knock` m/s, `hop` m/s up. Returns true when it defeats.
   * Zombies still coming out of the ground can be hit once they are half out.
   */
  strike(z: Zombie, damage: number, dx: number, dz: number, knock: number, hop: number): boolean {
    if (!this.hittable(z)) return false;
    const l = Math.hypot(dx, dz) || 1;
    const m = z.k.mass;
    if (z.mode === 'spawn') { z.mode = 'walk'; z.x = z.ex; z.y = z.ey; z.z = z.ez; z.arms = 1; }
    z.hp -= damage;
    z.flash = 1;
    z.squashV -= 4.5;
    z.kx = (dx / l) * knock / m; z.kz = (dz / l) * knock / m;
    if (hop / m > 1.5) { z.vy = hop / m; z.grounded = false; }
    if (knock / m > 9) z.tumbleV = -(6 + knock / m * 0.4);
    if (z.hp <= 0) { this.defeat(z, false); return true; }
    // a giant or the boss is never stunned (it would never get to attack); a crouching sauteur loses its leap
    if (z.kind === 'geant' || z.kind === 'foudre') return false;
    z.act = 0;
    z.mode = 'stun'; z.t = 0;
    return false;
  }

  hittable(z: Zombie): boolean {
    if (z.kind === 'foudre' && (z.mode === 'spawn' || this.boss?.away)) return false;
    return z.active && (z.mode === 'walk' || z.mode === 'stun' || z.mode === 'cheer' || (z.mode === 'spawn' && z.from !== 'ciel' && z.t > z.spawnTime * 0.45));
  }

  /** Centre of the body (for aiming and hit tests). */
  chest(z: Zombie, out: THREE.Vector3): THREE.Vector3 { return out.set(z.x, z.y + 0.95 * z.k.scale, z.z); }

  private defeat(z: Zombie, fell: boolean): void {
    // the void does not beat the boss: he comes back in a bolt
    if (fell && z.kind === 'foudre' && this.boss?.rescue(z, this.lastHero)) return;
    z.mode = 'defeat'; z.t = 0; z.fell = fell;
    z.flash = 1;
    this.onDefeat(z, fell);
  }

  /** Dawn or a new night: every zombie crumbles into sparkles (none is counted as defeated). */
  crumbleAll(): void { for (const z of this.zombies) if (z.active && z.mode !== 'defeat') { z.mode = 'crumble'; z.t = 0; } }
  /** Debug: defeat every zombie on the map. */
  defeatAll(): void { for (const z of this.zombies) if (z.active && z.mode !== 'defeat' && z.mode !== 'crumble') this.defeat(z, false); }
  /** Everyone gone at once (restart). */
  clear(): void { for (const z of this.zombies) z.active = false; }
  /** The hero lost: the zombies stop and do a little dance. */
  cheer(): void { for (const z of this.zombies) if (z.active && (z.mode === 'walk' || z.mode === 'stun')) { z.mode = 'cheer'; z.t = Math.random(); } }

  // ------------------------------------------------------------------ simulation
  update(dt: number, hero: HeroInfo): void {
    this.lastHero = hero;
    for (const z of this.zombies) if (z.active) this.step(z, dt, hero);
    if (!this.frozen) this.separate(hero);
  }

  private step(z: Zombie, dt: number, hero: HeroInfo): void {
    z.t += dt;
    z.flash = Math.max(0, z.flash - dt * 6);
    z.touchCd = Math.max(0, z.touchCd - dt);
    z.lunge = Math.max(0, z.lunge - dt * 3);
    // squash & stretch spring
    z.squashV += (-(z.squash - 1) * 260 - z.squashV * 14) * dt;
    z.squash = THREE.MathUtils.clamp(z.squash + z.squashV * dt, 0.55, 1.4);

    switch (z.mode) {
      case 'spawn': this.stepSpawn(z, dt); return;
      case 'defeat': this.stepDefeat(z, dt); return;
      case 'crumble': {
        z.y -= dt * 0.8; z.stride = 0; z.arms = Math.max(0, z.arms - dt * 2); z.squash = 1 - z.t * 0.4;
        if (Math.random() < dt * 30) this.fx.sparks.emit(z.x + (Math.random() - 0.5) * 0.6, z.y + Math.random() * 1.6, z.z + (Math.random() - 0.5) * 0.6, 0, 1.2, 0, { life: 0.8, size: 0.14, color: [2.4, 1.8, 0.6], drag: 1, gravity: -1 });
        if (z.t > 1.1) { z.active = false; this.fx.pop(z.x, z.y + 0.9, z.z, 0.7); }
        return;
      }
      case 'cheer': {
        z.stride = 0; z.arms += (2 - z.arms) * (1 - Math.exp(-6 * dt));
        z.phase += dt * 7;
        if (z.grounded && Math.sin(z.t * 6) > 0.97 && z.vy === 0) { z.vy = 3.2; z.grounded = false; }
        this.move(z, 0, 0, dt, hero);
        return;
      }
    }

    // ---- walk / stun
    const stunned = z.mode === 'stun';
    if (stunned && z.t > 0.42 && z.grounded) { z.mode = 'walk'; z.t = 0; }
    let vx = 0, vz = 0, speed = 0;
    if (!stunned && z.grounded && this.frozen) {
      // frozen (screenshots, tests): stand in place, arms out, still breathing
      z.stride += (0 - z.stride) * (1 - Math.exp(-8 * dt)); z.phase += dt * 1.5;
      z.arms += (1 - z.arms) * (1 - Math.exp(-6 * dt));
      return;
    }
    if (!stunned && z.grounded) {
      this.target(z, hero, this.d);
      const dx = this.d.x - z.x, dz = this.d.z - z.z, dist = Math.hypot(dx, dz);
      const reach = z.k.radius + 0.38;
      speed = z.k.speed * this.speedScale;
      if (dist < reach + 0.05 && this.d.y > 0) speed = 0; // touching the hero: stop and swing the arms
      else if (dist < 0.3) speed = 0;
      const boss = z.kind === 'foudre' ? this.boss : null;
      if (boss) speed = boss.step(z, dt, hero, speed); // (he turns by himself when he stands)
      else if (z.kind === 'sauteur' || z.kind === 'geant') speed = this.special(z, dt, hero, speed);
      if (speed > 0) {
        vx = (dx / dist) * speed; vz = (dz / dist) * speed;
        // walls: slide along whatever is right ahead
        this.o.set(z.x, z.y + 0.55, z.z);
        this.d.set(dx / dist, 0, dz / dist);
        if (this.world.raycastInto(this.o, this.d, z.k.radius + 0.4, this.hit) && Math.abs(this.hit.normal.y) < 0.7) {
          const nx = this.hit.normal.x, nz = this.hit.normal.z, nl = Math.hypot(nx, nz) || 1;
          const dot = (vx * nx + vz * nz) / nl;
          if (dot < 0) { vx -= (nx / nl) * dot; vz -= (nz / nl) * dot; }
          // a nudge sideways so a zombie never stays stuck against a corner
          const sx = -nz / nl, sz = nx / nl, side = (z.seed > 0.5 ? 1 : -1);
          vx += sx * side * speed * 0.35; vz += sz * side * speed * 0.35;
        }
        // the rapides twitch
        if (z.kind === 'rapide') { const j = Math.sin(z.phase * 1.7 + z.seed * 9) * 0.35; const c = Math.cos(j), s = Math.sin(j); const tx = vx * c - vz * s; vz = vx * s + vz * c; vx = tx; }
        const want = Math.atan2(vx, vz);
        z.yaw = wrap(z.yaw + wrap(want - z.yaw) * (1 - Math.exp(-(z.kind === 'rapide' ? 12 : 6) * dt)));
      } else if (this.d.y > 0 && !boss) {
        const want = Math.atan2(hero.x - z.x, hero.z - z.z);
        z.yaw = wrap(z.yaw + wrap(want - z.yaw) * (1 - Math.exp(-8 * dt)));
      }
      // touch
      const hx = hero.x - z.x, hz = hero.z - z.z;
      if (!boss && hero.touchable && z.touchCd <= 0 && Math.hypot(hx, hz) < z.k.radius + 0.5 && Math.abs(hero.y - z.y) < 1.4) {
        z.touchCd = 1.0; z.lunge = 1;
        this.onTouch(z);
      }
    }
    const moved = this.move(z, vx, vz, dt, hero);
    if (z.leap) {
      // flying at the hero: a touch in the air counts; landing ends the leap
      const hx = hero.x - z.x, hz = hero.z - z.z;
      if (hero.touchable && z.touchCd <= 0 && Math.hypot(hx, hz) < z.k.radius + 0.6 && Math.abs(hero.y - z.y) < 1.4) { z.touchCd = 1.0; z.lunge = 1; this.onTouch(z); }
      if (z.grounded) { z.leap = false; z.squashV -= 4; }
    }
    // animation
    const sp = moved / Math.max(dt, 1e-4);
    z.phase += moved * z.k.cadence + dt * (z.kind === 'rapide' ? 2 : 0.6);
    const strideGoal = stunned ? 0.2 : Math.min(1, sp / Math.max(z.k.speed * 0.6, 0.5));
    z.stride += (strideGoal - z.stride) * (1 - Math.exp(-8 * dt));
    const armGoal = stunned ? 0.35 : 1 + z.lunge * 0.35;
    z.arms += (armGoal - z.arms) * (1 - Math.exp(-(stunned ? 14 : 6) * dt));
    if (z.kind === 'costaud' && z.grounded && speed > 0) {
      // heavy footfalls: a little squash at each step
      const s = Math.sin(z.phase);
      if (Math.abs(s) < 0.12 && z.squashV > -0.5) z.squashV -= 0.7;
    }
  }

  /**
   * The arena's special moves, while walking on the ground. Returns the walking speed to use (0 while crouching or
   * winding up). Sauteur: crouch, then leap onto the hero. Giant: raise the arms, then slam the ground.
   */
  private special(z: Zombie, dt: number, hero: HeroInfo, speed: number): number {
    z.cd = Math.max(0, z.cd - dt);
    const dx = hero.x - z.x, dz = hero.z - z.z, dist = Math.hypot(dx, dz);
    const near = hero.island === z.island && Math.abs(hero.y - z.y) < 1.6;
    if (z.kind === 'sauteur') {
      const L = ARENA.leap;
      if (z.act > 0) {
        z.act -= dt;
        z.squash += (0.68 - z.squash) * (1 - Math.exp(-14 * dt)); z.squashV = 0;
        z.arms += (0.2 - z.arms) * (1 - Math.exp(-10 * dt));
        if (z.act <= 0) {
          // the leap: up, and forward so that it comes down on the hero (air drag eats a little: aim a bit long)
          const d = Math.max(0.5, dist), h = Math.min(12, (d / L.flight) * 1.25);
          z.vy = (24 * L.flight) / 2; z.grounded = false; z.leap = true;
          z.kx = (dx / d) * h; z.kz = (dz / d) * h;
          z.cd = L.rest + Math.random() * 0.8; z.arms = 2; z.squashV += 5;
          z.yaw = Math.atan2(dx, dz);
        }
        return 0;
      }
      if (z.cd <= 0 && near && dist > L.min && dist < L.max && hero.touchable) { z.act = L.crouch; return 0; }
      return speed;
    }
    // giant
    if (z.act > 0) {
      z.act -= dt;
      const u = 1 - z.act / ARENA.slamWindup;
      z.arms += (2.4 - z.arms) * (1 - Math.exp(-8 * dt));
      z.squash += (1 + 0.12 * u - z.squash) * (1 - Math.exp(-10 * dt));
      z.yaw = wrap(z.yaw + wrap(Math.atan2(dx, dz) - z.yaw) * (1 - Math.exp(-4 * dt)));
      if (z.act <= 0) { z.arms = 0.2; z.squashV -= 7; z.cd = ARENA.slamCd + Math.random(); this.slamFx(z); this.onSlam(z, false); }
      return 0;
    }
    if (z.cd <= 0 && near && dist < ARENA.slamReach) { z.act = ARENA.slamWindup; return 0; }
    return speed;
  }

  /** The giant's slam (or its landing): a ring of dust and sparks along the ground. */
  private slamFx(z: Zombie): void {
    const fx = this.fx, R = ARENA.slamRadius;
    fx.slash.swing(z.x, z.y + 0.25, z.z, z.yaw, Math.PI * 2, 0.9, R, 0.35, [1.6, 1.3, 0.9], false, 0);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + Math.random() * 0.3;
      fx.smoke.puff(z.x + Math.cos(a) * 1.4, z.y + 0.15, z.z + Math.sin(a) * 1.4, Math.cos(a) * 7, 0.5 + Math.random() * 0.6, Math.sin(a) * 7,
        i % 2 ? [0.55, 0.5, 0.48] : [0.42, 0.38, 0.36], 0.55, 0.8, { growth: 1.6, drag: 3.2 });
    }
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * Math.PI * 2, s = 3 + Math.random() * 5;
      fx.sparks.emit(z.x + Math.cos(a) * 1.2, z.y + 0.2, z.z + Math.sin(a) * 1.2, Math.cos(a) * s, 3 + Math.random() * 4, Math.sin(a) * s,
        { life: 0.7, size: 0.15, color: [0.34, 0.24, 0.16], drag: 1.2, gravity: 14 });
    }
  }

  /** Where `z` walks to right now (fills out; out.y = 1 when the target is the hero himself). */
  private target(z: Zombie, hero: HeroInfo, out: THREE.Vector3): void {
    const nav = this.nav;
    // ---- on a bridge: carry on to the far end (or turn back), staying on its axis
    if (z.bridge < 0) {
      const b = nav.bridgeAt(z.x, z.y, z.z, this.bridgeProbe);
      if (b >= 0 && this.bridgeProbe.t > 0.04 && this.bridgeProbe.t < 0.96) {
        z.bridge = b;
        const [fi] = nav.ends[b];
        z.bdir = fi === z.island ? 1 : -1;
      }
    }
    if (z.bridge >= 0) {
      const b = z.bridge, [fi, ti] = nav.ends[b];
      if (hero.bridge === b) { out.set(hero.x, 1, hero.z); return; }
      const farIsland = z.bdir === 1 ? ti : fi, nearIsland = z.bdir === 1 ? fi : ti;
      const goal = hero.island >= 0 ? hero.island : hero.bridge >= 0 ? nav.ends[hero.bridge][0] : farIsland;
      if (goal === nearIsland || (!nav.reachable(farIsland, goal) && nav.reachable(nearIsland, goal))) z.bdir = z.bdir === 1 ? -1 : 1;
      const end = nav.end(b, z.bdir === 1 ? -1 : 1);
      const br = nav.bridges[b];
      // a point 1.5 m past the far end, so the zombie steps off onto the island
      const dx = br.to[0] - br.from[0], dz = br.to[2] - br.from[2], l = Math.hypot(dx, dz);
      out.set(end[0] + (dx / l) * 1.5 * z.bdir, 0, end[2] + (dz / l) * 1.5 * z.bdir);
      return;
    }
    // ---- on an island
    const i = z.island;
    if (hero.bridge >= 0) {
      const [fi, ti] = nav.ends[hero.bridge];
      if (fi === i || ti === i) { out.set(hero.x, 1, hero.z); return; }
    }
    const goal = hero.island >= 0 ? hero.island : hero.bridge >= 0 ? nav.ends[hero.bridge][0] : -1;
    if (goal === i) { out.set(hero.x, 1, hero.z); return; }
    const r = nav.route(i, goal);
    if (r) {
      // a point 1.5 m onto the bridge: the zombie walks onto the planks, then follows them
      const br = nav.bridges[r.bridge], e = nav.end(r.bridge, r.dir);
      const dx = (br.to[0] - br.from[0]) * r.dir, dz = (br.to[2] - br.from[2]) * r.dir, l = Math.hypot(dx, dz);
      out.set(e[0] + (dx / l) * 1.5, 0, e[2] + (dz / l) * 1.5);
      return;
    }
    // unreachable (the chapel, the sky): wait at the edge nearest to the hero, groaning
    const isl = nav.islands[i];
    const dx = hero.x - isl.x, dz = hero.z - isl.z, d = Math.hypot(dx, dz) || 1;
    const r0 = Math.min(d, isl.flatRadius - 1.6);
    out.set(isl.x + (dx / d) * r0, 0, isl.z + (dz / d) * r0);
  }

  /**
   * Move by the walking velocity plus the knock-back, follow the ground; returns the distance walked on the ground.
   * A walking zombie never steps into the void; a thrown one does, and falls.
   */
  private move(z: Zombie, vx: number, vz: number, dt: number, _hero: HeroInfo): number {
    const kdecay = z.grounded ? Math.exp(-7 * dt) : Math.exp(-0.6 * dt);
    z.kx *= kdecay; z.kz *= kdecay;
    const tx = vx + z.kx, tz = vz + z.kz;
    const nx = z.x + tx * dt, nz = z.z + tz * dt;
    let moved = 0;
    if (z.grounded) {
      const gy = this.groundAt(nx, z.y + 1.1, nz, 2.2);
      if (Number.isFinite(gy) && gy <= z.y + 0.6) {
        moved = Math.hypot(nx - z.x, nz - z.z);
        z.x = nx; z.z = nz;
        if (gy < z.y - 0.45) { z.grounded = false; z.vy = 0; } else { z.y = gy; z.groundY = gy; }
      } else if (Number.isFinite(gy)) {
        // a wall or a step too high: stay
        z.kx *= 0.3; z.kz *= 0.3;
      } else if (Math.hypot(z.kx, z.kz) > 1.6) {
        // thrown over the edge
        z.x = nx; z.z = nz; z.grounded = false;
      }
    } else {
      z.vy -= GRAVITY * dt;
      const ny = z.y + z.vy * dt;
      // walls stop a flying zombie too (the arena's fence; the houses of the hamlet)
      const sl = Math.hypot(tx, tz) * dt;
      if (sl > 1e-4) {
        this.o.set(z.x, z.y + 0.8, z.z); this.d.set(tx, 0, tz).normalize();
        if (this.world.raycastInto(this.o, this.d, sl + z.k.radius, this.hit) && Math.abs(this.hit.normal.y) < 0.7) {
          z.kx *= -0.25; z.kz *= -0.25;
          z.x += z.kx * dt; z.z += z.kz * dt;
        } else { z.x = nx; z.z = nz; }
      }
      if (z.vy <= 0) {
        const gy = this.groundAt(z.x, z.y + 0.8, z.z, 0.8 - z.vy * dt + 0.1);
        if (Number.isFinite(gy) && ny <= gy) {
          z.y = gy; z.groundY = gy; z.vy = 0; z.grounded = true;
          z.squashV -= 3; z.tumbleV = 0; z.tumble = 0;
        } else z.y = ny;
      } else z.y = ny;
      if (Number.isFinite(this.groundAt(z.x, z.y + 0.1, z.z, 30))) z.groundY = this.hit.point.y;
      // fell into the clouds
      if (z.mode !== 'defeat' && (z.y < this.ctx.level.killY || z.y < z.groundY - 14 || (!Number.isFinite(this.groundAt(z.x, z.y + 0.1, z.z, 60)) && z.y < this.islandTop(z) - 6))) {
        this.defeat(z, true);
      }
    }
    z.tumble += z.tumbleV * dt;
    if (z.grounded) z.tumble *= Math.exp(-10 * dt);
    // bridge bookkeeping: stay on the planks, leave the bridge at its far end
    if (z.bridge >= 0 && z.grounded && z.mode !== 'defeat') {
      const b = this.nav.bridges[z.bridge];
      const dx = b.to[0] - b.from[0], dz = b.to[2] - b.from[2], l2 = dx * dx + dz * dz, l = Math.sqrt(l2);
      const t = ((z.x - b.from[0]) * dx + (z.z - b.from[2]) * dz) / l2;
      if (t > 1.02 || t < -0.02) {
        z.island = this.nav.ends[z.bridge][t > 1 ? 1 : 0];
        z.bridge = -1;
      } else if (Math.hypot(z.kx, z.kz) < 1.6) {
        const lat = ((z.x - b.from[0]) * dz - (z.z - b.from[2]) * dx) / l;
        const max = Math.max(0.15, b.width / 2 - z.k.radius * 0.8);
        if (Math.abs(lat) > max) { const k = (Math.abs(lat) - max) * Math.sign(lat) / l; z.x -= dz * k; z.z += dx * k; }
      }
    } else if (z.bridge < 0 && z.grounded) {
      const i = this.nav.islandAt(z.x, z.y, z.z);
      if (i >= 0) z.island = i;
    }
    return moved;
  }

  private islandTop(z: Zombie): number { return this.nav.islands[z.island]?.topY ?? this.ctx.level.killY; }

  private stepSpawn(z: Zombie, dt: number): void {
    const u = Math.min(1, z.t / z.spawnTime);
    z.stride = 0; z.flash = 0;
    if (z.from === 'tombe') {
      // hands first, then the body wobbles up out of the earth
      const e = 1 - Math.pow(1 - smooth(u), 2);
      z.x = z.ex + Math.sin(z.t * 23) * 0.04 * (1 - u); z.z = z.ez;
      z.y = z.sy + (z.ey - z.sy) * e;
      z.arms = 2 - smooth(Math.max(0, (u - 0.55) / 0.45));
      z.yaw = z.spawnYaw + Math.sin(z.t * 9) * 0.25 * (1 - u);
      z.phase += dt * 8;
      if (Math.random() < dt * 8) this.spawnFx(z, false);
    } else if (z.from === 'foudre') {
      this.boss?.stepEntrance(z, u, dt);
    } else if (z.from === 'ciel') {
      // falls from the sky, arms up, faster and faster; a shadow grows on the ground (drawn by draw())
      z.x = z.ex; z.z = z.ez;
      z.y = z.sy + (z.ey - z.sy) * u * u;
      z.arms = 2; z.yaw = z.spawnYaw;
      z.squash = 0.9 + 0.2 * u;
    } else if (z.from === 'citrouille') {
      // bursts out with a leap and a spin
      z.x = z.sx + (z.ex - z.sx) * u; z.z = z.sz + (z.ez - z.sz) * u;
      z.y = z.sy + (z.ey - z.sy) * u + Math.sin(Math.PI * u) * 1.7;
      z.yaw = z.spawnYaw + (1 - smooth(u)) * Math.PI * 2;
      z.arms = 2 - u;
      z.squash = 0.75 + 0.25 * smooth(Math.min(1, u * 2));
    } else {
      // hands over the rim, a pause, then it climbs and hops onto the grass
      const hands = smooth(Math.min(1, u / 0.3)), climb = smooth(Math.max(0, (u - 0.45) / 0.55));
      z.x = z.sx + (z.ex - z.sx) * climb; z.z = z.sz + (z.ez - z.sz) * climb;
      z.y = z.sy + 0.25 * hands + (z.ey - z.sy - 0.25) * climb + Math.sin(Math.PI * climb) * 0.45;
      z.arms = 2 - climb;
      z.yaw = z.spawnYaw;
      z.phase += dt * (climb > 0 && climb < 1 ? 9 : 2);
      z.tumble = -0.35 * (1 - climb);
    }
    if (u >= 1) {
      z.mode = 'walk'; z.t = 0; z.x = z.ex; z.y = z.ey; z.z = z.ez; z.groundY = z.ey; z.arms = 1.2; z.tumble = 0;
      z.squashV -= 2.5;
      if (z.from === 'citrouille') this.fx.smoke.puff(z.x, z.y + 0.1, z.z, 0, 0.3, 0, [0.6, 0.55, 0.5], 0.6, 0.6);
      if (z.from === 'ciel') { z.squashV -= 9; z.arms = 0.4; this.slamFx(z); this.onSlam(z, true); }
    }
  }

  private stepDefeat(z: Zombie, dt: number): void {
    if (z.kind === 'foudre' && this.boss) {
      if (this.boss.stepDefeat(z, dt)) { z.active = false; this.onPop(z); }
      return;
    }
    // spin, squash, shrink… pop (in the air too: a thrown zombie keeps flying while it spins)
    z.spin += dt * (14 + z.t * 30);
    z.arms = 2 + Math.sin(z.t * 30) * 0.3;
    z.flash = Math.max(z.flash, 0.4 + 0.4 * Math.sin(z.t * 40));
    if (!z.grounded || Math.hypot(z.kx, z.kz) > 0.5) this.move(z, 0, 0, dt, { x: 0, y: 0, z: 0, island: -1, bridge: -1, touchable: false });
    if (z.t >= DEFEAT_TIME) {
      z.active = false;
      if (!z.fell) this.fx.pop(z.x, z.y + 0.9 * z.k.scale, z.z, z.k.scale);
      this.onPop(z);
    }
  }

  /** Zombies shuffle apart (heavier ones push harder) and never stand inside the hero. */
  private separate(hero: HeroInfo): void {
    const zs = this.zombies;
    for (let i = 0; i < zs.length; i++) {
      const a = zs[i];
      if (!a.active || !(a.mode === 'walk' || a.mode === 'stun' || a.mode === 'cheer')) continue;
      for (let j = i + 1; j < zs.length; j++) {
        const b = zs[j];
        if (!b.active || !(b.mode === 'walk' || b.mode === 'stun' || b.mode === 'cheer')) continue;
        const dx = b.x - a.x, dz = b.z - a.z, min = a.k.radius + b.k.radius;
        if (Math.abs(a.y - b.y) > 1.5) continue;
        const d2 = dx * dx + dz * dz;
        if (d2 >= min * min) continue;
        const d = Math.sqrt(d2) || 0.01, push = (min - d) * 0.5;
        const wa = b.k.mass / (a.k.mass + b.k.mass), wb = 1 - wa;
        const ux = d > 0.011 ? dx / d : Math.cos(i), uz = d > 0.011 ? dz / d : Math.sin(i);
        this.nudge(a, -ux * push * 2 * wa, -uz * push * 2 * wa);
        this.nudge(b, ux * push * 2 * wb, uz * push * 2 * wb);
      }
      // the hero is solid for them
      const hx = a.x - hero.x, hz = a.z - hero.z, min = a.k.radius + 0.36;
      if (Math.abs(a.y - hero.y) < 1.5) {
        const d = Math.hypot(hx, hz);
        if (d < min && d > 1e-3) this.nudge(a, (hx / d) * (min - d), (hz / d) * (min - d));
      }
    }
  }

  /** Push sideways without walking into walls or off the edge. */
  private nudge(z: Zombie, dx: number, dz: number): void {
    if (!z.grounded) return;
    const gy = this.groundAt(z.x + dx, z.y + 1.1, z.z + dz, 2.2);
    if (Number.isFinite(gy) && Math.abs(gy - z.y) < 0.6) { z.x += dx; z.z += dz; }
  }

  // ------------------------------------------------------------------ drawing
  draw(): void {
    const look = this.look, p = this.pose;
    look.begin();
    for (const z of this.zombies) {
      if (!z.active) continue;
      if (z.kind === 'foudre' && this.boss) { look.blob(z.x, z.groundY, z.z, 1.15 * z.k.scale * z.k.broad, this.boss.draw(z)); continue; }
      p.x = z.x; p.y = z.y; p.z = z.z;
      p.yaw = z.yaw + z.spin;
      p.phase = z.phase; p.stride = z.stride; p.arms = z.arms; p.flash = z.flash;
      p.squash = z.squash; p.broad = z.k.broad; p.tumble = z.tumble;
      let scale = z.k.scale;
      if (z.mode === 'defeat') {
        const u = z.t / DEFEAT_TIME;
        p.squash = 1 + Math.sin(u * Math.PI * 3) * 0.25 * (1 - u);
        scale *= u < 0.75 ? 1 + 0.12 * Math.sin(u * 12) : 1 - (u - 0.75) / 0.25 * 0.85;
      } else if (z.mode === 'spawn' && z.from === 'citrouille') scale *= 0.4 + 0.6 * smooth(Math.min(1, z.t / z.spawnTime * 1.6));
      p.scale = scale;
      p.shirt = z.shirt; p.pants = z.pants; p.skin = z.skin; p.seed = z.seed;
      look.write(p);
      // blob shadow: fades with height; under the ground while rising out of it
      const h = Math.max(0, z.y - z.groundY);
      let k = Math.max(0, 1 - h / 6);
      if (z.mode === 'spawn' && z.from === 'ciel') k = 0.25 + 0.75 * Math.min(1, z.t / z.spawnTime);
      else if (z.mode === 'spawn') k *= Math.min(1, z.t / z.spawnTime * 2);
      if (z.y < z.groundY - 0.3) k *= 0.6;
      look.blob(z.x, z.groundY, z.z, 1.15 * z.k.scale * z.k.broad, k);
    }
    if (this.prewarm > 0) {
      // compile the pipelines now: one zombie (and one blob) far below the world
      this.prewarm--;
      p.x = 0; p.y = -500; p.z = 0; p.scale = 1; p.squash = 1; p.flash = 0;
      look.write(p); look.blob(0, -500, 0, 1, 1);
    }
    look.end();
  }
}
