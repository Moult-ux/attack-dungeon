/**
 * Fighting: melee blows with automatic aim, crossbow bolts and fireballs (pooled), their hits.
 *
 * Aim (phones first, docs/design/zombies.md): a melee strike turns the hero toward the nearest zombie within reach and
 * hits everything in its arc (the axe: all around); a ranged shot picks the nearest zombie in a 35° cone in front of
 * the camera, else in front of the hero, else flies straight ahead. Bolts and fireballs home in gently on their target
 * (children aim with a thumb). A fireball bursts on impact and hurts what stands around.
 */
import * as THREE from 'three/webgpu';
import type { GameContext, RayHit, WeaponKey } from '../core/types';
import { type BvhCollisionWorld, createRayHit } from '../physics';
import { combat } from '../player/combat';
import { ATTACK_TIME } from '../player/heroes/types';
import type { WeaponModels } from '../player/weapon';
import type { Barrels } from './barrels';
import type { ZombieFx } from './fx';
import type { Horde, Zombie } from './horde';
import { WEAPON_TUNING } from './tuning';

interface Shot {
  active: boolean;
  kind: 'arbalete' | 'baton';
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  travelled: number;
  target: Zombie | null;
  t: number;
}
const SHOTS = 12;
const wrap = (a: number) => a - Math.PI * 2 * Math.floor((a + Math.PI) / (Math.PI * 2));

export class Arsenal {
  /** Seconds before the weapon in hand may strike again. */
  cooldown = 0;
  private pending: { weapon: WeaponKey; t: number; yaw: number } | null = null;
  private readonly shots: Shot[] = [];
  private bolts: THREE.InstancedMesh | null = null;
  private readonly world: BvhCollisionWorld;
  private readonly hit: RayHit = createRayHit();
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly c = new THREE.Vector3();
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3(1, 1, 1);
  private readonly up = new THREE.Vector3(0, 1, 0);
  private punchSide = false;
  /** The arena's explosive barrels: every blow and every projectile may light them. */
  barrels: Barrels | null = null;
  /** Called for every blow that lands (index.ts emits `zombie:hit`). */
  onHit: (z: Zombie, weapon: WeaponKey, defeated: boolean) => void = () => {};
  /** Projectile sounds (impact of a bolt, burst of a fireball). */
  onImpact: (kind: 'arbalete' | 'baton', x: number, y: number, z: number) => void = () => {};

  constructor(private readonly ctx: GameContext, private readonly horde: Horde, private readonly fx: ZombieFx) {
    this.world = ctx.collision as BvhCollisionWorld;
    for (let i = 0; i < SHOTS; i++) this.shots.push({ active: false, kind: 'arbalete', x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, travelled: 0, target: null, t: 0 });
  }

  attach(models: WeaponModels): void {
    this.bolts = new THREE.InstancedMesh(models.geometry.carreau, models.material, SHOTS);
    this.bolts.name = 'zombies-bolts';
    this.bolts.frustumCulled = false;
    this.bolts.count = 0;
    this.bolts.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.ctx.scene.add(this.bolts);
  }

  /** 0..1 readiness of `weapon` (only the weapon in hand has a cooldown running). */
  ready(weapon: WeaponKey): number { return 1 - Math.min(1, this.cooldown / WEAPON_TUNING[weapon].cooldown); }

  reset(): void { this.cooldown = 0; this.pending = null; for (const s of this.shots) s.active = false; }

  /** Strike / shoot with `weapon` if it is ready. Returns true when an attack started. */
  attack(weapon: WeaponKey): boolean {
    if (this.cooldown > 0) return false;
    const w = WEAPON_TUNING[weapon];
    this.cooldown = w.cooldown;
    const p = this.ctx.player.position;
    if (weapon === 'arbalete' || weapon === 'baton') {
      const target = this.aim(w.range!, w.cone!);
      const yaw = target ? Math.atan2(target.x - p.x, target.z - p.z) : this.ctx.player.yaw;
      combat.face(yaw);
      this.fire(weapon, yaw, target);
    } else {
      // turn toward the nearest zombie within reach (plus a step), then the blow lands a moment later
      let best: Zombie | null = null, bd = w.reach! + 1.3;
      for (const z of this.horde.zombies) {
        if (!this.horde.hittable(z) || Math.abs(z.y - p.y) > 1.8) continue;
        const d = Math.hypot(z.x - p.x, z.z - p.z) - z.k.radius;
        if (d < bd) { bd = d; best = z; }
      }
      const yaw = best ? Math.atan2(best.x - p.x, best.z - p.z) : this.ctx.player.yaw;
      if (best) combat.face(yaw);
      this.pending = { weapon, t: w.delay!, yaw };
      // the swoosh
      const fx = this.fx;
      if (weapon === 'hache') fx.slash.swing(p.x, p.y + 0.85, p.z, yaw, Math.PI * 2, 0.6, w.reach! + 0.2, ATTACK_TIME.hache * 0.8, [1.3, 1.6, 2.2], false, 0.05);
      else if (weapon === 'epee') fx.slash.swing(p.x, p.y + 1.05, p.z, yaw, 2.4, 0.5, w.reach! + 0.1, 0.2, [1.5, 1.8, 2.4], false, w.delay! * 0.6, -0.45);
      else { this.punchSide = !this.punchSide; fx.slash.swing(p.x, p.y + 1.1, p.z, yaw, 1.1, 0.4, w.reach!, 0.16, [1.6, 1.5, 1.2], this.punchSide, 0.03); }
    }
    this.ctx.events.emit('player:attack', { weapon });
    return true;
  }

  /** Nearest hittable zombie within `range` in a cone around the camera's view, else around the hero's facing. */
  private aim(range: number, cone: number): Zombie | null {
    const p = this.ctx.player.position;
    this.ctx.camera.getWorldDirection(this.a);
    const camYaw = Math.atan2(this.a.x, this.a.z);
    return this.nearestInCone(p, camYaw, range, cone) ?? this.nearestInCone(p, this.ctx.player.yaw, range, cone);
  }

  private nearestInCone(p: THREE.Vector3, yaw: number, range: number, cone: number): Zombie | null {
    let best: Zombie | null = null, bd = range;
    for (const z of this.horde.zombies) {
      if (!this.horde.hittable(z)) continue;
      const dx = z.x - p.x, dz = z.z - p.z, d = Math.hypot(dx, dz, z.y - p.y);
      if (d > bd) continue;
      // close ones count even a little outside the cone
      const allow = cone + (d < 3 ? 0.5 : 0);
      if (Math.abs(wrap(Math.atan2(dx, dz) - yaw)) > allow) continue;
      bd = d; best = z;
    }
    return best;
  }

  private fire(kind: 'arbalete' | 'baton', yaw: number, target: Zombie | null): void {
    const s = this.shots.find((o) => !o.active) ?? this.shots[0];
    const w = WEAPON_TUNING[kind];
    combat.hand(this.a);
    const p = this.ctx.player.position;
    // the hand is still where the last frame drew it: start a little ahead of the hero, at its height
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    s.x = p.x + fx * 0.6; s.z = p.z + fz * 0.6;
    s.y = kind === 'baton' ? p.y + 1.55 : Math.max(p.y + 1.0, Math.min(p.y + 1.5, this.a.y));
    let dx = fx, dy = 0, dz = fz;
    if (target) {
      this.horde.chest(target, this.b);
      dx = this.b.x - s.x; dy = this.b.y - s.y; dz = this.b.z - s.z;
      const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
    }
    s.vx = dx * w.speed!; s.vy = dy * w.speed!; s.vz = dz * w.speed!;
    s.active = true; s.kind = kind; s.travelled = 0; s.target = target; s.t = 0;
    // muzzle sparkle
    if (kind === 'baton') this.fx.burst(s.x, s.y, s.z, 10, 3, { life: 0.4, size: 0.16, color: [2.6, 1.2, 0.2], drag: 3, gravity: -1 }, 0.3);
    else this.fx.burst(s.x, s.y, s.z, 5, 2.5, { life: 0.25, size: 0.1, color: [2.2, 2.2, 2.0], drag: 4 }, 0.2);
  }

  update(dt: number): void {
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.pending) {
      this.pending.t -= dt;
      if (this.pending.t <= 0) { this.melee(this.pending.weapon, this.pending.yaw); this.pending = null; }
    }
    this.stepShots(dt);
  }

  private melee(weapon: WeaponKey, yaw: number): void {
    const w = WEAPON_TUNING[weapon], p = this.ctx.player.position;
    for (const z of this.horde.zombies) {
      if (!this.horde.hittable(z) || Math.abs(z.y - p.y) > 1.8) continue;
      const dx = z.x - p.x, dz = z.z - p.z, d = Math.hypot(dx, dz);
      if (d - z.k.radius > w.reach!) continue;
      if (w.arc! < Math.PI && d > 0.6 && Math.abs(wrap(Math.atan2(dx, dz) - yaw)) > w.arc!) continue;
      const big = weapon === 'hache';
      this.horde.chest(z, this.c);
      this.fx.hit(this.c.x, this.c.y, this.c.z, dx, dz, big);
      const defeated = this.horde.strike(z, w.damage, dx || Math.sin(yaw), dz || Math.cos(yaw), w.knock, w.hop);
      this.onHit(z, weapon, defeated);
    }
    this.barrels?.melee(p.x, p.y, p.z, yaw, w.reach!, w.arc!);
  }

  private stepShots(dt: number): void {
    let n = 0;
    for (const s of this.shots) {
      if (!s.active) continue;
      s.t += dt;
      const w = WEAPON_TUNING[s.kind];
      // gentle homing toward the target's chest
      if (s.target && this.horde.hittable(s.target)) {
        this.horde.chest(s.target, this.b);
        const sp = Math.hypot(s.vx, s.vy, s.vz);
        let tx = this.b.x - s.x, ty = this.b.y - s.y, tz = this.b.z - s.z;
        const tl = Math.hypot(tx, ty, tz) || 1; tx = (tx / tl) * sp; ty = (ty / tl) * sp; tz = (tz / tl) * sp;
        const k = 1 - Math.exp(-(s.kind === 'baton' ? 5 : 7) * dt);
        s.vx += (tx - s.vx) * k; s.vy += (ty - s.vy) * k; s.vz += (tz - s.vz) * k;
        const l = Math.hypot(s.vx, s.vy, s.vz) || 1; s.vx *= sp / l; s.vy *= sp / l; s.vz *= sp / l;
      }
      const step = Math.hypot(s.vx, s.vy, s.vz) * dt;
      this.a.set(s.x, s.y, s.z);
      this.b.set(s.vx, s.vy, s.vz).normalize();
      // zombies along the step
      let victim: Zombie | null = null, vd = step + 0.01;
      for (const z of this.horde.zombies) {
        if (!this.horde.hittable(z)) continue;
        this.horde.chest(z, this.c);
        const cx = this.c.x - s.x, cy = this.c.y - s.y, cz = this.c.z - s.z;
        const along = cx * this.b.x + cy * this.b.y + cz * this.b.z;
        if (along < -0.3 || along > vd) continue;
        const px = cx - this.b.x * along, py = cy - this.b.y * along, pz = cz - this.b.z * along;
        const r = z.k.radius * z.k.broad + 0.25, hh = 0.95 * z.k.scale;
        if (px * px + pz * pz > r * r || Math.abs(py) > hh) continue;
        victim = z; vd = Math.max(0, along);
      }
      // a barrel along the step: the shot stops there (and lights it)
      if (this.barrels) {
        const bd = this.barrels.ray(this.a, this.b, victim ? vd : step);
        if (bd >= 0) {
          s.x += this.b.x * bd; s.y += this.b.y * bd; s.z += this.b.z * bd;
          this.impact(s, null);
          continue;
        }
      }
      // the world along the step
      let wall = false;
      if (this.world.raycastInto(this.a, this.b, (victim ? vd : step) + 0.05, this.hit)) wall = true;
      if (victim && !wall) {
        s.x += this.b.x * vd; s.y += this.b.y * vd; s.z += this.b.z * vd;
        this.impact(s, victim);
        continue;
      }
      if (wall) {
        s.x = this.hit.point.x - this.b.x * 0.1; s.y = this.hit.point.y - this.b.y * 0.1; s.z = this.hit.point.z - this.b.z * 0.1;
        this.impact(s, null);
        continue;
      }
      s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
      s.travelled += step;
      if (s.travelled > w.range! + 4 || s.y < this.ctx.level.killY) { this.impact(s, null, true); continue; }
      // drawing
      if (s.kind === 'baton') {
        const flick = 0.85 + 0.15 * Math.sin(s.t * 40);
        this.fx.glows.add(s.x, s.y, s.z, 0.75 * flick, 2.6, 1.0, 0.15, 1);
        this.fx.glows.add(s.x, s.y, s.z, 1.5, 0.9, 0.3, 0.05, 0);
        for (let i = 0; i < 2; i++) {
          this.fx.sparks.emit(s.x + (Math.random() - 0.5) * 0.2, s.y + (Math.random() - 0.5) * 0.2, s.z + (Math.random() - 0.5) * 0.2,
            -s.vx * 0.08 + (Math.random() - 0.5), -s.vy * 0.08 + Math.random() * 0.8, -s.vz * 0.08 + (Math.random() - 0.5),
            { life: 0.45, size: 0.17, color: i ? [2.6, 0.9, 0.12] : [2.6, 1.9, 0.4], drag: 3, gravity: -2 });
        }
      } else if (this.bolts) {
        this.q.setFromUnitVectors(this.up, this.b);
        this.bolts.setMatrixAt(n++, this.m.compose(this.a.set(s.x, s.y, s.z), this.q, this.s.setScalar(0.8)));
        if (Math.random() < 0.6) this.fx.sparks.emit(s.x, s.y, s.z, 0, 0, 0, { life: 0.18, size: 0.07, color: [1.8, 1.9, 2.2], drag: 1 });
      }
    }
    if (this.bolts) {
      this.bolts.count = n;
      this.bolts.visible = n > 0;
      if (n > 0) this.bolts.instanceMatrix.needsUpdate = true;
    }
  }

  private impact(s: Shot, victim: Zombie | null, fizzle = false): void {
    s.active = false;
    const w = WEAPON_TUNING[s.kind];
    const fx = this.fx;
    if (victim) {
      const defeated = this.horde.strike(victim, w.damage, s.vx, s.vz, w.knock, w.hop);
      fx.hit(s.x, s.y, s.z, s.vx, s.vz, s.kind === 'baton');
      this.onHit(victim, s.kind, defeated);
    }
    if (s.kind === 'baton' && !fizzle) {
      // the burst: orange-gold sparks, a ring of smoke, and everyone around is shoved
      fx.burst(s.x, s.y, s.z, 26, 7, { life: 0.7, size: 0.2, color: [2.8, 1.2, 0.15], drag: 2.5, gravity: 3 }, 0.6);
      fx.burst(s.x, s.y, s.z, 12, 4, { life: 0.9, size: 0.16, color: [2.8, 2.2, 0.8], drag: 2, gravity: -1 }, 0.9);
      fx.sparks.emit(s.x, s.y, s.z, 0, 0, 0, { life: 0.22, size: 2.6, color: [2.6, 1.3, 0.3], drag: 1 });
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + Math.random() * 0.4;
        fx.smoke.puff(s.x, s.y, s.z, Math.cos(a) * 3, 0.6 + Math.random(), Math.sin(a) * 3, i % 2 ? [0.62, 0.48, 0.42] : [0.85, 0.55, 0.32], 0.42, 0.65, { growth: 1.5, drag: 3.5 });
      }
      for (const z of this.horde.zombies) {
        if (z === victim || !this.horde.hittable(z)) continue;
        this.horde.chest(z, this.c);
        const dx = this.c.x - s.x, dy = this.c.y - s.y, dz = this.c.z - s.z;
        if (dx * dx + dy * dy + dz * dz > w.burst! * w.burst!) continue;
        const defeated = this.horde.strike(z, w.burstDamage!, dx, dz, w.knock * 0.8, w.hop * 0.8);
        this.onHit(z, s.kind, defeated);
      }
    } else if (!victim && !fizzle) {
      fx.burst(s.x, s.y, s.z, 6, 2.5, { life: 0.3, size: 0.1, color: [1.6, 1.4, 1.1], drag: 3, gravity: 8 }, 0.5);
    }
    if (!fizzle) this.onImpact(s.kind, s.x, s.y, s.z);
  }
}
