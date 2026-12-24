/**
 * Cornéclair (provisional name: `BOSS.name` in tuning.ts) — the boss of both zombie worlds: the last wave of La Nuit
 * des Zombies, every tenth wave of L'Arène du Cimetière. From the family's drawing.
 *
 * He is one zombie of the horde (kind `foudre`): walking, walls, hit points, being struck and counted are horde.ts.
 * This file is what makes him the boss; horde.ts calls it instead of its own animation, moves and drawing:
 *
 *   entrance   a yellow circle, bolts falling on it, and he stands up in the flash (nobody is hurt)
 *   claw       he draws the enormous arm back, a red fan shows where it will rake; it stops turning a moment before the
 *              blow: step back or run round him. Then he pants: the moment to strike
 *   lightning  his horns gather light, yellow circles appear (one under the hero, others around), fill up, and the bolts
 *              fall: leave the circles. The bolts also light the arena's barrels
 *   leap       when he cannot reach the hero (another island, the watchtower, stuck behind a wall): he goes up in a
 *              bolt and comes down in a marked circle near him
 *   anger      below `BOSS.rage.below` of his health: a little faster, more circles
 * Only these announced attacks hurt (one heart): walking into him does not.
 */
import * as THREE from 'three/webgpu';
import type { BossMove, GameContext } from '../../core/types';
import type { BvhCollisionWorld } from '../../physics';
import { createRayHit } from '../../physics';
import type { ZombieFx } from '../fx';
import type { HeroInfo, Horde, Zombie } from '../horde';
import { BOSS } from '../tuning';
import { Bolts, Marks } from './lightning';
import { BossModel, restPose, type BossPose } from './model';

interface Spot { active: boolean; x: number; y: number; z: number; t: number; dur: number; r: number; /** the boss comes down here */ landing: boolean }

const wrap = (a: number) => a - Math.PI * 2 * Math.floor((a + Math.PI) / (Math.PI * 2));
const smooth = (t: number) => { const u = Math.max(0, Math.min(1, t)); return u * u * (3 - 2 * u); };
const YELLOW = [2.4, 1.7, 0.25] as const, WHITE = [2.4, 2.3, 1.7] as const;
export type Act = 'none' | 'windup' | 'swipe' | 'charge' | 'volley' | 'vanish' | 'away';

export class Boss {
  /** The zombie he is (null when he is not on the map). */
  z: Zombie | null = null;
  act: Act = 'none';
  /** seconds in the current move */
  t = 0;
  /** seconds before the next claw / lightning / leap, and of panting */
  private clawIn = 0; boltIn = 0; private tired = 0;
  /** time he has not been able to come near the hero; where he was for the stuck test */
  private farFor = 0; private stuckFor = 0; private px = 0; private pz = 0;
  private crackle = 0; private crown = 0; private jolt = 0; private volley = 0; private leaps = 0; private struck = false;
  enraged = false;
  /** Everything he may do is slower to come while the tests say so (index.ts debug). */
  only: 'claw' | 'bolt' | 'leap' | 'none' | null = null;
  readonly spots: Spot[] = Array.from({ length: BOSS.bolt.maxSpots + 1 }, () => ({ active: false, x: 0, y: 0, z: 0, t: 0, dur: 1, r: 1, landing: false }));
  private readonly model: BossModel;
  private readonly bolts = new Bolts(40);
  private readonly marks = new Marks(BOSS.bolt.maxSpots + 3);
  private readonly p: BossPose = restPose();
  private readonly world: BvhCollisionWorld;
  private readonly hit = createRayHit();
  private readonly o = new THREE.Vector3();
  private readonly d = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly found = { x: 0, y: 0, z: 0 };
  private prewarm = 4;
  private time = 0;

  /** An attack lands where the hero stands (index.ts takes the heart if he may be touched, and shoves him from there). */
  onHurt: (fromX: number, fromZ: number) => void = () => {};
  /** Something to hear or to show (index.ts emits `boss:move`). */
  onMove: (move: BossMove, x: number, y: number, z: number, hit: boolean) => void = () => {};
  /** A bolt falls: things around may catch fire (the arena's barrels). */
  onBolt: (x: number, y: number, z: number, r: number) => void = () => {};
  /** How many circles besides the hero's (the difficulty). */
  extraSpots: number = BOSS.bolt.extra.normal;

  constructor(private readonly ctx: GameContext, private readonly horde: Horde, private readonly fx: ZombieFx, rim: unknown) {
    this.world = ctx.collision as BvhCollisionWorld;
    this.model = new BossModel(ctx.scene, rim);
    ctx.scene.add(this.bolts.mesh, this.marks.mesh);
  }

  setShadows(on: boolean): void { this.model.setShadows(on); }

  /** Off the map between two of his places: nothing can hit him. */
  get away(): boolean { return this.act === 'away'; }
  /** Playing his defeat: the wave is only over after it. */
  get dying(): boolean { return this.z !== null && this.z.active && this.z.mode === 'defeat'; }

  reset(): void {
    this.z = null; this.act = 'none'; this.t = 0; this.enraged = false; this.jolt = 0; this.tired = 0; this.leaps = 0;
    this.clearMarks();
    this.bolts.clear();
  }
  clearMarks(): void { for (const s of this.spots) s.active = false; }

  /** He is on his way (horde.spawn). */
  start(z: Zombie, quick: boolean): void {
    this.reset();
    this.z = z;
    this.clawIn = 0.8; this.boltIn = BOSS.bolt.first; this.farFor = 0; this.stuckFor = 0; this.px = z.ex; this.pz = z.ez; this.crackle = 0;
    this.struck = false;
    if (!quick) this.onMove('arrive', z.ex, z.ey, z.ez, false);
  }

  // ================================================================== entrance and end (called by horde.ts)
  /** `u` 0…1: the circle fills, small bolts fall on it, then the big one — and he rises out of the flash. */
  stepEntrance(z: Zombie, u: number, dt: number): void {
    z.x = z.ex; z.y = z.ey; z.z = z.ez; z.yaw = z.spawnYaw; z.stride = 0;
    if (u < BOSS.entrance.flash) {
      const k = u / BOSS.entrance.flash;
      this.marks.add(z.ex, z.ey, z.ez, 2.6, k);
      this.crackle -= dt;
      if (this.crackle <= 0) {
        this.crackle = 0.42;
        const a = Math.random() * Math.PI * 2, r = 1.8 * Math.random();
        this.bolts.add(z.ex + Math.cos(a) * 3, z.ey + 14, z.ez + Math.sin(a) * 3, z.ex + Math.cos(a) * r, z.ey, z.ez + Math.sin(a) * r, 0.16, 0.8, 0.45);
      }
    } else if (!this.struck) {
      this.struck = true;
      this.strikeFx(z.ex, z.ey, z.ez, true);
      this.onMove('bolt', z.ex, z.ey, z.ez, false);
      this.jolt = 1;
    }
  }

  stepDefeat(z: Zombie, dt: number): boolean {
    const u = z.t / BOSS.defeatTime;
    this.clearMarks();
    if (this.act !== 'none') this.act = 'none';
    // his lightning runs out of him in every direction, weaker and weaker
    this.crackle -= dt;
    if (this.crackle <= 0 && u < 0.85) {
      this.crackle = 0.16;
      this.model.sparkAt(this.s);
      const a = Math.random() * Math.PI * 2, l = 1.6 + Math.random() * 2;
      this.bolts.add(this.s.x, this.s.y, this.s.z, this.s.x + Math.cos(a) * l, this.s.y + 0.3 + Math.random() * 1.6, this.s.z + Math.sin(a) * l, 0.13 * (1.2 - u), 0.4, 0.4);
      this.fx.smoke.puff(z.x + Math.cos(a) * 0.8, z.y + 1 + Math.random() * 2.4, z.z + Math.sin(a) * 0.8, Math.cos(a), 1.2, Math.sin(a), [0.32, 0.38, 0.72], 0.5, 0.8, { growth: 1.5 });
    }
    if (u < 1) return false;
    const y = z.y + 1.6;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2, s = 2.5 + Math.random() * 2.5;
      this.fx.smoke.puff(z.x, y, z.z, Math.cos(a) * s, 0.5 + Math.random() * 2, Math.sin(a) * s, i % 3 ? [0.35, 0.45, 0.95] : [0.95, 0.85, 0.45], 0.7 + Math.random() * 0.4, 1, { growth: 1.6, rise: 0.7, drag: 3 });
    }
    this.fx.burst(z.x, y, z.z, 40, 9, { life: 1.1, size: 0.22, color: YELLOW, drag: 2.2, gravity: 3 }, 0.8);
    this.fx.burst(z.x, y, z.z, 20, 5, { life: 1.3, size: 0.18, color: [0.5, 0.8, 2.6], drag: 2, gravity: -0.5, swirl: 2 }, 0.9);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; this.bolts.add(z.x, y, z.z, z.x + Math.cos(a) * 4, y + 2, z.z + Math.sin(a) * 4, 0.2, 0.6, 0.55); }
    this.onMove('gone', z.x, z.y, z.z, false);
    this.z = null;
    return true;
  }

  // ================================================================== what he does while he walks (horde.ts `special`)
  /** Returns the walking speed to use (0 = he stands). */
  step(z: Zombie, dt: number, hero: HeroInfo, speed: number): number {
    const B = BOSS, playing = this.ctx.game.phase === 'playing';
    const pace = this.enraged ? B.rage.pace : 1;
    this.t += dt;
    this.clawIn -= dt * pace; this.boltIn -= dt * pace; this.tired = Math.max(0, this.tired - dt);
    if (!this.enraged && z.hp <= z.maxHp * B.rage.below) {
      this.enraged = true;
      this.boltIn = Math.min(this.boltIn, 1);
      this.onMove('rage', z.x, z.y, z.z, false);
      this.model.sparkAt(this.s);
      this.fx.burst(this.s.x, this.s.y, this.s.z, 24, 6, { life: 0.8, size: 0.2, color: YELLOW, drag: 2.5, gravity: 2 }, 0.7);
    }
    const dx = hero.x - z.x, dz = hero.z - z.z, dist = Math.hypot(dx, dz), level = Math.abs(hero.y - z.y) < 1.8;
    const face = (rate: number) => { z.yaw = wrap(z.yaw + wrap(Math.atan2(dx, dz) - z.yaw) * (1 - Math.exp(-rate * dt))); };

    switch (this.act) {
      case 'windup': {
        const W = B.claw.windup / pace;
        if (this.t < W * B.claw.lockAt) face(5);
        if (this.t >= W) {
          this.act = 'swipe'; this.t = 0;
          const off = Math.abs(wrap(Math.atan2(dx, dz) - z.yaw));
          const caught = playing && level && dist < B.claw.reach && (off < B.claw.half || dist < 0.6);
          this.fx.slash.swing(z.x, z.y + 1.0, z.z, z.yaw, B.claw.half * 2, 1.0, B.claw.reach, 0.3, [2.2, 0.9, 0.5], false, 0, -0.08);
          for (let i = 0; i < 10; i++) {
            const a = z.yaw + (i / 9 - 0.5) * 2 * B.claw.half, r = 2.2 + Math.random() * 1.8;
            this.fx.smoke.puff(z.x + Math.sin(a) * r, z.y + 0.15, z.z + Math.cos(a) * r, Math.sin(a) * 2.5, 0.8, Math.cos(a) * 2.5, [0.36, 0.34, 0.42], 0.55, 0.4, { growth: 2, drag: 3 });
          }
          this.onMove('claw', z.x, z.y, z.z, caught);
          if (caught) this.onHurt(z.x, z.z);
        }
        return 0;
      }
      case 'swipe':
        if (this.t >= B.claw.follow) { this.act = 'none'; this.t = 0; this.tired = B.claw.rest / pace; this.clawIn = B.claw.cd; }
        return 0;
      case 'charge':
        face(3);
        if (this.t >= B.bolt.charge) { this.act = 'volley'; this.t = 0; this.placeSpots(z, hero); }
        return 0;
      case 'volley':
        face(2);
        if (!this.spots.some((s) => s.active)) {
          if (this.enraged && this.volley > 1) { this.volley--; this.act = 'charge'; this.t = B.bolt.charge * 0.4; return 0; }
          this.act = 'none'; this.t = 0; this.tired = B.bolt.rest / pace; this.boltIn = B.bolt.cd * (0.85 + Math.random() * 0.3);
        }
        return 0;
      case 'vanish':
        // up into the sky in a bolt; his circle is already on the ground
        if (this.t >= B.leap.crouch) {
          this.act = 'away'; this.t = 0;
          this.strikeFx(z.x, z.y, z.z, false);
          this.onMove('leap', z.x, z.y, z.z, false);
        }
        return 0;
      case 'away':
        if (!this.spots.some((s) => s.active && s.landing)) { this.act = 'none'; this.t = 0; this.jolt = 1; this.tired = B.leap.rest; this.clawIn = Math.max(this.clawIn, 0.6); }
        return 0;
    }

    // ---- between two attacks
    if (!playing) return 0;
    // cannot come near him (another island, up a tower, a wall in the way): leap
    const apart = hero.island !== z.island || !level || dist > B.leap.far;
    this.farFor = apart ? this.farFor + dt : 0;
    if (speed > 0 && dist > B.claw.trigger + 0.4) {
      if (Math.hypot(z.x - this.px, z.z - this.pz) > 0.7) { this.px = z.x; this.pz = z.z; this.stuckFor = 0; } else this.stuckFor += dt;
    } else { this.stuckFor = 0; this.px = z.x; this.pz = z.z; }
    if (this.tired > 0) { face(1.5); return 0; }
    const only = this.only;
    if ((!only || only === 'leap') && (this.farFor > B.leap.after || this.stuckFor > B.leap.stuck || only === 'leap')) {
      this.farFor = B.leap.after - 0.4; this.stuckFor = 0; // (no room there: again in a moment)
      // a second leap in a row (a house between them after the first): closer
      if ((this.leaps === 0 && this.findSpot(hero, B.leap.min, B.leap.max)) || this.findSpot(hero, 3, B.leap.max + 2)) {
        this.farFor = 0; this.leaps++;
        const f = this.found;
        this.mark(f.x, f.y, f.z, B.leap.crouch + B.leap.flight, B.bolt.radius * 1.25, true);
        this.act = 'vanish'; this.t = 0; this.only = only === 'leap' ? 'none' : only;
        this.onMove('charge', z.x, z.y, z.z, false);
        return 0;
      }
    }
    if ((!only || only === 'bolt') && this.boltIn <= 0 && Math.hypot(dx, dz) < B.bolt.range && Number.isFinite(this.horde.groundAt(hero.x, hero.y + 0.5, hero.z, 6))) {
      this.act = 'charge'; this.t = 0; this.volley = this.enraged ? 2 : 1;
      this.onMove('charge', z.x, z.y, z.z, false);
      return 0;
    }
    if ((!only || only === 'claw') && this.clawIn <= 0 && level && hero.island === z.island && dist < B.claw.trigger) {
      this.act = 'windup'; this.t = 0; this.leaps = 0;
      this.onMove('windup', z.x, z.y, z.z, false);
      return 0;
    }
    if (level && dist < B.claw.stand) { face(6); return 0; }
    return speed * (this.enraged ? B.rage.speed : 1);
  }

  /** One circle under the hero, the others around him, never overlapping his (leaving his circle is always enough). */
  private placeSpots(z: Zombie, hero: HeroInfo): void {
    const B = BOSS.bolt;
    const gy = this.horde.groundAt(hero.x, hero.y + 0.5, hero.z, 8);
    if (Number.isFinite(gy)) this.mark(hero.x, gy, hero.z, B.delay, B.radius, false);
    const n = Math.min(B.maxSpots - 1, this.extraSpots + (this.enraged ? 1 : 0)), a0 = Math.random() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * Math.PI * 2 + (Math.random() - 0.5) * 0.5, r = B.spread[0] + Math.random() * (B.spread[1] - B.spread[0]);
      const x = hero.x + Math.sin(a) * r, zz = hero.z + Math.cos(a) * r, y = this.horde.groundAt(x, hero.y + 1.6, zz, 5);
      if (Number.isFinite(y)) this.mark(x, y, zz, B.delay + 0.12 * (i + 1), B.radius, false);
    }
    this.onMove('circles', z.x, z.y, z.z, false);
  }

  private mark(x: number, y: number, z: number, dur: number, r: number, landing: boolean): void {
    const s = this.spots.find((o) => !o.active);
    if (!s) return;
    s.active = true; s.x = x; s.y = y; s.z = z; s.t = 0; s.dur = dur; s.r = r; s.landing = landing;
  }

  /**
   * A free, flat place `min`…`max` m from the hero at his height, on an island, clear of walls and barrels (fills
   * `found`). Also used by index.ts for his entrance (`view`: a direction tried first, so that the hero sees it).
   */
  findSpot(hero: { x: number; y: number; z: number }, min: number, max: number, from = hero, view = NaN): boolean {
    const nav = this.horde.nav, R = BOSS.clear;
    for (let i = 0; i < 40; i++) {
      const a = Number.isFinite(view) && i < 24 ? view + (Math.random() - 0.5) * 1.1 : Math.random() * Math.PI * 2, r = min + (max - min) * Math.min(1, (i / 40) * 0.6 + Math.random() * 0.4);
      const x = from.x + Math.sin(a) * r, z = from.z + Math.cos(a) * r;
      if (Math.hypot(x - hero.x, z - hero.z) < min) continue;
      const y = this.horde.groundAt(x, from.y + 1.4, z, 3);
      if (!Number.isFinite(y) || Math.abs(y - from.y) > 1) continue;
      const isl = nav.islands[nav.islandAt(x, y, z)];
      if (!isl || (y < isl.topY + 5 && Math.hypot(x - isl.x, z - isl.z) > isl.flatRadius - BOSS.edge)) continue;
      let ok = true;
      for (const b of this.ctx.level.zombies?.barrels ?? []) if (Math.hypot(b[0] - x, b[2] - z) < 2) ok = false;
      for (let k = 0; k < 8 && ok; k++) {
        const u = (k / 8) * Math.PI * 2, gx = Math.sin(u), gz = Math.cos(u);
        const g = this.horde.groundAt(x + gx * R * 0.7, y + 1.4, z + gz * R * 0.7, 3);
        if (!Number.isFinite(g) || Math.abs(g - y) > 0.45) ok = false;
        this.o.set(x, y + 0.9, z); this.d.set(gx, 0, gz);
        if (ok && this.world.raycastInto(this.o, this.d, R, this.hit)) ok = false;
      }
      if (ok) { this.found.x = x; this.found.y = y; this.found.z = z; return true; }
    }
    return false;
  }
  get spot(): { x: number; y: number; z: number } { return this.found; }

  /** Fallen or thrown off an island: he comes back in a bolt near the hero instead of being beaten by the void. */
  rescue(z: Zombie, hero: HeroInfo | null): boolean {
    if (hero && this.findSpot(hero, BOSS.leap.min, BOSS.leap.max + 4)) { z.x = this.found.x; z.y = this.found.y; z.z = this.found.z; }
    else { z.x = z.ex; z.y = z.ey; z.z = z.ez; }
    z.vy = 0; z.kx = 0; z.kz = 0; z.grounded = true; z.groundY = z.y;
    this.clearMarks();
    this.mark(z.x, z.y, z.z, BOSS.leap.flight, BOSS.bolt.radius * 1.25, true);
    this.act = 'away'; this.t = 0;
    return true;
  }

  /** A bolt has fallen on (x, y, z). */
  private strikeFx(x: number, y: number, z: number, big: boolean): void {
    const k = big ? 1.5 : 1, fx = this.fx;
    const a = Math.random() * Math.PI * 2;
    this.bolts.add(x + Math.cos(a) * 2.5, y + 17, z + Math.sin(a) * 2.5, x, y - 0.1, z, 0.34 * k, 1.3, 0.5);
    this.bolts.add(x + Math.cos(a + 2) * 1.5, y + 7, z + Math.sin(a + 2) * 1.5, x + Math.cos(a) * 0.5, y, z + Math.sin(a) * 0.5, 0.13 * k, 0.6, 0.45, 0.9, 0.06);
    for (let i = 0; i < 4; i++) { const b = a + i * 1.6; this.bolts.add(x, y + 0.25, z, x + Math.cos(b) * 1.6 * k, y + 0.35, z + Math.sin(b) * 1.6 * k, 0.09, 0.25, 0.4, 0.9); }
    fx.sparks.emit(x, y + 0.5, z, 0, 0, 0, { life: 0.35, size: 2.2 * k, color: [1.4, 1.1, 0.4], drag: 1 });
    fx.burst(x, y + 0.3, z, 14, 6 * k, { life: 0.6, size: 0.15, color: WHITE, drag: 2.5, gravity: 9 }, 0.7);
    for (let i = 0; i < 6; i++) {
      const b = (i / 6) * Math.PI * 2;
      fx.smoke.puff(x + Math.cos(b) * 0.4, y + 0.2, z + Math.sin(b) * 0.4, Math.cos(b) * 3.2, 0.6, Math.sin(b) * 3.2, i % 2 ? [0.42, 0.42, 0.55] : [0.62, 0.58, 0.5], 0.45 * k, 0.75, { growth: 1.6, drag: 3 });
    }
  }

  // ================================================================== every frame
  begin(now: number): void { this.bolts.begin(now); this.marks.begin(); }

  /** The circles: they fill, then the bolt falls. After horde.update (index.ts). */
  update(dt: number, hero: HeroInfo): void {
    this.time += dt;
    this.jolt = Math.max(0, this.jolt - dt * 2.2);
    if (this.z && !this.z.active) this.reset();
    for (const s of this.spots) {
      if (!s.active) continue;
      s.t += dt;
      if (s.t < s.dur) { this.marks.add(s.x, s.y, s.z, s.r, s.t / s.dur); continue; }
      s.active = false;
      const caught = this.ctx.game.phase === 'playing' && Math.hypot(hero.x - s.x, hero.z - s.z) < s.r && hero.y > s.y - 1 && hero.y < s.y + BOSS.bolt.height;
      this.strikeFx(s.x, s.y, s.z, s.landing);
      this.jolt = 1;
      if (s.landing && this.z) { const z = this.z; z.x = s.x; z.y = s.y; z.z = s.z; z.groundY = s.y; z.grounded = true; z.vy = 0; z.squashV -= 6; const i = this.horde.nav.islandAt(z.x, z.y, z.z); if (i >= 0) z.island = i; z.bridge = -1; this.px = z.x; this.pz = z.z; }
      this.onMove('bolt', s.x, s.y, s.z, caught);
      this.onBolt(s.x, s.y, s.z, s.r);
      if (caught) this.onHurt(s.x, s.z);
    }
  }

  /** Draws him (horde.ts calls it for its `foudre`). Returns the strength of his blob shadow. */
  draw(z: Zombie): number {
    const p = this.p, B = BOSS;
    p.x = z.x; p.y = z.y; p.z = z.z; p.yaw = z.yaw; p.squash = z.squash; p.phase = z.phase; p.stride = z.stride; p.time = this.time;
    p.flash = z.flash * 0.8; p.rage = this.enraged ? 1 : 0; p.jolt = this.jolt; p.spin = 0; p.stagger = 0; p.cheer = z.mode === 'cheer' ? 1 : 0;
    let scale = z.k.scale, blob = 1, gather = 0;
    p.windup = 0; p.swipe = 0; p.charge = 0;
    const ease = (goal: number) => { p.tired += (goal - p.tired) * 0.12; };
    ease(this.tired > 0.15 && this.act === 'none' && z.mode === 'walk' ? 1 : 0);
    if (z.mode === 'spawn') {
      const u = z.t / z.spawnTime;
      if (u < B.entrance.flash) { this.model.root.visible = false; return 0; }
      const k = (u - B.entrance.flash) / (1 - B.entrance.flash);
      scale *= smooth(k * 2.2); p.squash = 1 + 0.22 * Math.sin(Math.min(1, k * 1.6) * Math.PI * 2) * (1 - k);
      p.charge = smooth(k * 2) * (1 - smooth((k - 0.7) / 0.3)); gather = 0.8; blob = smooth(k * 2);
    } else if (z.mode === 'defeat') {
      const u = Math.min(1, z.t / B.defeatTime);
      p.stagger = 1; p.tired = smooth(u * 3); p.flash = Math.max(p.flash, 0.25 + 0.2 * Math.sin(z.t * 11));
      p.spin = smooth((u - 0.45) / 0.55) * Math.PI * 7;
      scale *= u < 0.72 ? 1 + 0.05 * Math.sin(z.t * 13) : 1 - smooth((u - 0.72) / 0.28) * 0.92;
      blob = 1 - smooth((u - 0.72) / 0.28);
    } else {
      const pace = this.enraged ? B.rage.pace : 1;
      if (this.act === 'windup') p.windup = smooth(this.t / (B.claw.windup / pace) * 1.5);
      else if (this.act === 'swipe') { p.windup = 1; p.swipe = smooth(this.t / 0.2); if (this.t > 0.34) { const k = 1 - smooth((this.t - 0.34) / (B.claw.follow - 0.34)); p.windup = k; p.swipe = k; } }
      else if (this.act === 'charge') { p.charge = smooth(this.t / B.bolt.charge); gather = p.charge; }
      else if (this.act === 'volley') { p.charge = 1 - this.jolt; gather = 1; }
      else if (this.act === 'vanish') { const u = this.t / B.leap.crouch; p.charge = smooth(u * 1.4); p.squash = 1 - 0.25 * smooth(u); gather = 1; }
      else if (this.act === 'away') { this.model.root.visible = false; return 0; }
      if (this.act === 'windup' && z.mode === 'walk') this.marks.add(z.x, z.y, z.z, B.claw.reach, Math.min(1, this.t / (B.claw.windup / pace)), true, z.yaw, B.claw.half);
    }
    if (z.mode === 'crumble') { scale *= Math.max(0.05, 1 - z.t); blob = 1 - Math.min(1, z.t); }
    p.scale = Math.max(0.02, scale);
    this.model.root.visible = true;
    this.model.pose(p);
    // the lightning between his horns: a slow crackle, denser while he charges, and a warm light
    this.model.sparkAt(this.s);
    const q = this.s, k = scale;
    if (z.mode !== 'defeat' && z.mode !== 'crumble') {
      this.crackle -= this.dt;
      if (this.crackle <= 0) {
        // the drawing's three bolts (left, middle, right), each one lasting while the next two come: never a strobe
        const n = this.crown = (this.crown + 1) % 4, wide = 1 + gather * 0.7;
        this.crackle = (gather > 0.3 ? 0.15 : this.enraged ? 0.17 : 0.21) * (0.85 + Math.random() * 0.3);
        const cx = Math.cos(z.yaw), cz = -Math.sin(z.yaw), life = 0.7;
        if (n < 3) {
          const side = (n - 1) * (0.26 + Math.random() * 0.08), up = (n === 1 ? 0.58 : 0.42) * (1 + 0.4 * gather);
          this.bolts.add(q.x + cx * side * 0.25 * k, q.y - 0.1 * k, q.z + cz * side * 0.25 * k, q.x + cx * side * k, q.y + up * k, q.z + cz * side * k, 0.05 * k * wide, 0.075 * k, life);
        } else this.bolts.add(q.x + cx * 0.19 * k, q.y + 0.03 * k, q.z + cz * 0.19 * k, q.x - cx * 0.19 * k, q.y - 0.03 * k, q.z - cz * 0.19 * k, 0.018 * k, 0.06 * k, 0.6);
      }
      const g = 0.55 + 0.1 * Math.sin(this.time * 5) + gather * 0.9;
      this.fx.glows.add(q.x, q.y + 0.03 * k, q.z, (0.28 + 0.22 * gather) * k, 1.1 * g, 0.8 * g, 0.15 * g, gather * 0.6);
    }
    return blob;
  }
  /** Seconds of this frame (draw() has no dt of its own). */
  dt = 0;

  /** End of the frame: hide him when he is not there, upload the bolts and circles. */
  end(): void {
    const warm = this.prewarm > 0;
    if (warm) {
      // compile his pipelines during the first frames, far below the world: no hitch when he arrives
      this.prewarm--;
      this.p.x = 0; this.p.y = -500; this.p.z = 0; this.p.scale = 1;
      this.model.root.visible = true; this.model.pose(this.p);
      this.marks.add(0, -500, 0, 0.1, 0.5);
    } else if (!this.z) this.model.root.visible = false;
    this.marks.flush(); this.bolts.flush(warm);
  }
}
