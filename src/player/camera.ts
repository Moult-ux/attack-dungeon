/**
 * Third-person camera rig: spring arm with collision, auto-recentring, glide pull-back, portrait-aware FOV,
 * cinematic orbits for the title and win screens, a close-up of the hero on the title screen while the hero picker is
 * used (`ctx.player.showcase`), the framing of the shop screen (`level.shop.camera`, landscape or portrait), eased
 * transitions between all of them.
 *
 * Yaw convention (same as the stub it replaces): the camera sits at pivot + (sin yaw, ·, cos yaw) · distance,
 * so it LOOKS along (-sin yaw, -cos yaw). `look.x > 0` turns the view to the right.
 */
import * as THREE from 'three/webgpu';
import type { GameContext, GamePhase, RayHit } from '../core/types';
import { type BvhCollisionWorld, createRayHit } from '../physics';
import { type PlayerController, wrapAngle } from './controller';

const PITCH_MIN = -0.5;
const PITCH_MAX = 1.25;
const PITCH_DEFAULT = 0.26;
const PITCH_GLIDE = 0.5;
const DIST = 6.6;
const DIST_GLIDE = 8.6;
const FOV = 55;
const FOV_TITLE = 48;
const FOV_CLOSE = 40;
/** Horizontal field of view never drops below this (tall phone screens widen the vertical FOV instead). */
const MIN_HFOV = (52 * Math.PI) / 180;
const MAX_VFOV = 92;

/** Shop framing: vertical FOV of the fitting room (landscape) and how much higher than `level.shop.camera` it aims (m). */
const SHOP_FOV = 68, SHOP_LIFT = 0.75, SHOP_LIFT_PORTRAIT = -0.3;

const smooth = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

export class CameraRig {
  /** Orbit angle around the pivot, see the convention above. */
  yaw = 0;
  pitch = PITCH_DEFAULT;
  /** Current arm length after collision. */
  distance = DIST;
  /** Height above the feet the arm pivots around: the hero's `metrics.cameraHeight` (set by the player module). */
  pivotHeight = 1.55;
  /** Feet-to-top height of the hero on stage (`metrics.height`, set by the player module): sizes the title close-up. */
  heroHeight = 2.1;

  private readonly pivot = new THREE.Vector3();
  private readonly pos = new THREE.Vector3();
  private readonly target = new THREE.Vector3();
  private readonly fromPos = new THREE.Vector3();
  private readonly fromTarget = new THREE.Vector3();
  private fromFov = FOV;
  private blend = 1;
  private blendTime = 1.6;
  private phase: GamePhase | null = null;
  private lookIdle = 10;
  private fovBase = FOV;
  private glideK = 0;
  private titleAngle = 0.62;
  /** The title close-up of the hero is on (see `ctx.player.showcase`). */
  private closeUp = false;
  private warp = -1;
  private wonTime = 0;
  /** 0..1: how much the view is given to the finale show. */
  private showK = 0;
  private wasDead = false;
  private initialised = false;
  private lastNow = 0;
  /** The shop screen is open: the camera frames the fitting room (`level.shop.camera`). */
  private shopping = false;
  private shopTime = 0;

  private readonly dir = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly upv = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();
  private readonly rayDir = new THREE.Vector3();
  private readonly hit: RayHit = createRayHit();
  private readonly hit2: RayHit = createRayHit();
  private readonly from = new THREE.Vector3();
  private readonly probe = new THREE.Vector3();

  constructor(private world: BvhCollisionWorld) {}

  /** World-space yaw the player moves toward when pushing the stick forward. */
  get forwardYaw(): number { return this.yaw + Math.PI; }

  /** Put the camera straight behind the player, instantly. */
  snapBehind(ctrl: PlayerController): void {
    this.yaw = wrapAngle(ctrl.yaw + Math.PI);
    this.pitch = PITCH_DEFAULT;
    this.pivot.copy(ctrl.renderPos); this.pivot.y += this.pivotHeight;
    this.distance = DIST;
    this.lookIdle = 10;
  }

  update(dt: number, ctx: GameContext, ctrl: PlayerController): void {
    const cam = ctx.camera;
    const phase = ctx.game.phase;

    if (!this.initialised) { this.initialised = true; this.snapBehind(ctrl); this.warp = ctrl.warpCount; }
    if (ctrl.warpCount !== this.warp) {
      // Teleport / respawn: no long swoosh across the map.
      this.warp = ctrl.warpCount;
      this.snapBehind(ctrl);
      if (phase === 'playing') this.blend = 1;
    }
    if (phase !== this.phase) {
      if (this.phase !== null) {
        this.fromPos.copy(cam.position); this.fromTarget.copy(this.target); this.fromFov = this.fovBase;
        this.blend = 0;
        this.blendTime = phase === 'playing' ? 2.2 : 1.6;
        if (phase === 'playing') this.snapBehind(ctrl);
      }
      this.phase = phase;
    }

    const closeUp = phase === 'title' && ctx.player.showcase;
    if (closeUp !== this.closeUp) {
      this.closeUp = closeUp;
      // In and out of the hero close-up on the title screen: the same eased hand-over as between phases. (Leaving the
      // title for play keeps the hand-over set up above.)
      if (phase === 'title') {
        this.fromPos.copy(cam.position); this.fromTarget.copy(this.target); this.fromFov = this.fovBase;
        this.blend = 0;
        this.blendTime = closeUp ? 1.25 : 1.8;
      }
    }

    // Shop screen: ease to its framing; back to a chase camera that starts where the shop camera stood.
    const shopping = ctx.economy.shop.open && phase !== 'title' && phase !== 'loading';
    if (shopping !== this.shopping) {
      this.shopping = shopping;
      this.fromPos.copy(cam.position); this.fromTarget.copy(this.target); this.fromFov = this.fovBase;
      this.blend = 0;
      this.blendTime = shopping ? 1.1 : 0.9;
      this.shopTime = 0;
      if (!shopping) this.leaveShop(ctrl);
    }

    let fov = FOV;
    if (shopping) {
      this.updateShop(dt, ctx);
      fov = SHOP_FOV;
    } else if (closeUp) {
      fov = FOV_CLOSE;
      this.updateCloseUp(ctx, ctrl);
    } else if (phase === 'title' || phase === 'loading') {
      fov = FOV_TITLE;
      this.updateTitle(dt, ctx);
    } else {
      // The victory orbit lasts until the win card is dismissed; then the chase camera comes back (free roam).
      fov = this.updateFollow(dt, ctx, ctrl, phase === 'won' && !ctx.game.freeRoam);
    }

    // Eased hand-over between modes.
    // (Wall-clock time: a transition must also finish on machines so slow that the game clock is clamped.)
    const now = performance.now();
    const real = Math.max(dt, Math.min((now - this.lastNow) / 1000, 0.25));
    this.lastNow = now;
    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + real / this.blendTime);
      const k = smooth(this.blend);
      this.pos.lerpVectors(this.fromPos, this.pos, k);
      this.target.lerpVectors(this.fromTarget, this.target, k);
      fov = THREE.MathUtils.lerp(this.fromFov, fov, k);
    }
    this.fovBase = fov;

    cam.position.copy(this.pos);
    cam.lookAt(this.target);

    // Portrait-aware field of view: `fov` is what a landscape screen gets vertically.
    let v = fov;
    const vFromH = (2 * Math.atan(Math.tan(MIN_HFOV / 2) / cam.aspect) * 180) / Math.PI;
    if (vFromH > v) v = Math.min(MAX_VFOV, vFromH + (fov - FOV) * 0.6);
    if (Math.abs(cam.fov - v) > 0.01) { cam.fov = v; cam.updateProjectionMatrix(); }
  }

  // ------------------------------------------------------------------ shop screen: the fitting room
  private updateShop(dt: number, ctx: GameContext): void {
    const shop = ctx.level.shop.camera;
    const portrait = ctx.camera.aspect < 1;
    const c = portrait ? shop.portrait : shop;
    this.shopTime += dt;
    // `level.shop.camera` frames a hero standing on the rug; in the fitting room it hovers with the 4.5 m wing open
    // (crest 3.4 m above the grass). The lens cannot back off (the maypole and its lanterns stand right behind it),
    // so it aims a little higher and opens the field of view instead (see SHOP_FOV).
    const lift = portrait ? SHOP_LIFT_PORTRAIT : SHOP_LIFT;
    this.target.set(c.target[0], c.target[1] + lift, c.target[2]);
    // A barely perceptible breathing drift keeps the picture alive while the player reads the cards.
    const t = this.shopTime;
    this.pos.set(c.position[0] + Math.sin(t * 0.37) * 0.1, c.position[1] + Math.sin(t * 0.29) * 0.05, c.position[2] + Math.cos(t * 0.31) * 0.1);
    this.lookIdle = 0;
  }

  /** Leaving the shop: the chase camera takes over from the shop camera's side of the hero (a short dolly, no swing). */
  private leaveShop(ctrl: PlayerController): void {
    const p = ctrl.renderPos;
    this.pivot.set(p.x, p.y + this.pivotHeight, p.z);
    this.yaw = Math.atan2(this.pos.x - p.x, this.pos.z - p.z);
    this.pitch = PITCH_DEFAULT;
    this.distance = DIST;
    this.lookIdle = 0;
    this.glideK = 0;
  }

  // ------------------------------------------------------------------ title: slow orbit around citadel & belfry
  private updateTitle(dt: number, ctx: GameContext): void {
    const t = ctx.level.tower;
    const citadel = ctx.level.islands[0];
    this.titleAngle += dt * 0.055;
    const portrait = ctx.camera.aspect < 1;
    const cx = (citadel.x + t.base[0]) * 0.5, cz = (citadel.z + t.base[2]) * 0.5;
    const r = (portrait ? 96 : 74) + Math.sin(ctx.elapsed * 0.11) * 4;
    const h = citadel.topY + t.height * (portrait ? 0.9 : 0.62) + Math.sin(ctx.elapsed * 0.17) * 3;
    this.pos.set(cx + Math.sin(this.titleAngle) * r, h, cz + Math.cos(this.titleAngle) * r);
    this.target.set(cx, citadel.topY + t.height * 0.47, cz);
  }

  // ------------------------------------------------------------------ title: close-up of the hero (hero picker)
  /**
   * The hero seen from the front, a little from his right, the lens slightly above his waist. The figure is placed
   * where the title screen leaves room: on a landscape screen in the left column, feet near the bottom (the logo is at
   * the top, « Jouer » in the middle, the picker at the bottom right), so the pointing arm of Le Fidèle's title pose
   * points into the picture; on a portrait screen in the middle, between the ribbon and « Jouer ».
   */
  private updateCloseUp(ctx: GameContext, ctrl: PlayerController): void {
    const p = ctrl.renderPos, yaw = ctrl.renderYaw;
    const H = Math.max(1, this.heroHeight);
    const aspect = ctx.camera.aspect;
    const portrait = aspect < 1;
    // from the front (f), turned 24° toward the hero's right (-l)
    const a = 0.42;
    const fx = Math.sin(yaw), fz = Math.cos(yaw), lx = Math.cos(yaw), lz = -Math.sin(yaw);
    this.dir.set(fx * Math.cos(a) - lx * Math.sin(a), 0.14, fz * Math.cos(a) - lz * Math.sin(a)).normalize();
    // the vertical field of view the lens will really have (same portrait rule as update())
    let v = FOV_CLOSE;
    const vFromH = (2 * Math.atan(Math.tan(MIN_HFOV / 2) / aspect) * 180) / Math.PI;
    if (vFromH > v) v = Math.min(MAX_VFOV, vFromH + (FOV_CLOSE - FOV) * 0.6);
    const tanV = Math.tan(THREE.MathUtils.degToRad(v) / 2), tanH = tanV * aspect;
    // share of the picture height the figure fills, and where its middle sits (normalised device coordinates)
    const frac = portrait ? 0.38 : 0.56, ndcX = portrait ? -0.12 : -0.6, ndcY = portrait ? -0.09 : -0.34;
    let dist = H / frac / (2 * tanV);
    this.pivot.set(p.x, p.y + H * 0.5, p.z);
    // never through a wall: shorten the arm if something stands between him and the lens
    if (this.world.raycastInto(this.pivot, this.dir, dist + 0.3, this.hit)) dist = Math.max(1.4, this.hit.distance - 0.3);
    this.right.set(this.dir.z, 0, -this.dir.x).normalize(); // the picture's right when looking along -dir
    // slide lens and aim together (the view stays frontal): the hero's middle lands at (ndcX, ndcY)
    this.tmp.copy(this.right).multiplyScalar(-ndcX * dist * tanH);
    this.tmp.y -= ndcY * dist * tanV;
    this.target.copy(this.pivot).add(this.tmp);
    this.pos.copy(this.pivot).addScaledVector(this.dir, dist).add(this.tmp);
  }

  // ------------------------------------------------------------------ gameplay follow / win orbit
  private updateFollow(dt: number, ctx: GameContext, ctrl: PlayerController, won: boolean): number {
    const input = ctx.input;
    const p = ctrl.renderPos;
    const portrait = ctx.camera.aspect < 1;
    const gliding = ctrl.gliding;
    this.glideK += ((gliding ? 1 : 0) - this.glideK) * (1 - Math.exp(-3.2 * dt));

    // ---- orbit angles
    if (won) {
      // Swing round to the hero's face (they are cheering), then keep circling slowly.
      this.wonTime += dt;
      const k = Math.max(0, 1 - this.wonTime / 3);
      const toFront = wrapAngle(ctrl.renderYaw + 0.4 - this.yaw);
      this.yaw = wrapAngle(this.yaw + toFront * (1 - Math.exp(-2.6 * k * dt)) + dt * 0.22 * (1 - k));
      this.pitch += (0.2 - this.pitch) * (1 - Math.exp(-1.5 * dt));
    } else {
      this.wonTime = 0;
      const lx = input.look.x, ly = input.look.y;
      if (Math.abs(lx) + Math.abs(ly) > 1e-5) {
        this.yaw = wrapAngle(this.yaw - lx);
        this.pitch = THREE.MathUtils.clamp(this.pitch - ly, PITCH_MIN, PITCH_MAX);
        this.lookIdle = 0;
      } else this.lookIdle += dt;

      // Gentle auto-recentring behind the direction of travel (the only way to steer the view with one thumb).
      const v = ctrl.vel;
      const speed = Math.hypot(v.x, v.z);
      const delay = gliding ? 0.45 : input.lastDevice === 'touch' ? 0.55 : input.lastDevice === 'gamepad' ? 0.9 : 1.4;
      // Finale (all crystals found, fireworks over the belfry): unless the player takes the view, turn it to the show.
      const tower = ctx.level.tower;
      const tdx = p.x - tower.base[0], tdz = p.z - tower.base[2];
      const finale = ctx.game.collected.size >= ctx.game.total && ctx.game.total > 0 && !ctrl.dead && Math.hypot(tdx, tdz) > 9;
      this.showK += ((finale && this.lookIdle > 0.8 ? 1 : 0) - this.showK) * (1 - Math.exp(-1.4 * dt));
      if (finale && this.lookIdle > 0.8) {
        const k = 1 - Math.exp(-1.5 * dt);
        this.yaw = wrapAngle(this.yaw + wrapAngle(Math.atan2(tdx, tdz) - this.yaw) * k);
        this.pitch += (-0.06 - this.pitch) * k;
      } else if (ctx.player.controllable && !ctrl.dead && this.lookIdle > delay && speed > 1.2) {
        const ramp = Math.min(1, (this.lookIdle - delay) / 0.6) * Math.min(1, speed / 5);
        const diff = wrapAngle(Math.atan2(v.x, v.z) + Math.PI - this.yaw);
        // sin(): strongest when moving sideways, nothing when running straight at the camera (no flip-flopping).
        const rate = (gliding ? 2.3 : 1.25) * ramp;
        this.yaw = wrapAngle(this.yaw + Math.sin(diff) * rate * dt * (Math.abs(diff) > Math.PI / 2 ? 0.6 : 1));
        const restPitch = gliding ? PITCH_GLIDE : PITCH_DEFAULT;
        this.pitch += (restPitch - this.pitch) * (1 - Math.exp(-0.9 * ramp * dt));
      }
    }

    // ---- pivot: follows the head, a little late (sense of speed), vertically lazier during jumps
    const targetY = p.y + this.pivotHeight + this.glideK * 0.35;
    if (!ctrl.dead) {
      const kh = 1 - Math.exp(-(gliding ? 9 : 14) * dt);
      this.pivot.x += (p.x - this.pivot.x) * kh;
      this.pivot.z += (p.z - this.pivot.z) * kh;
      const rateY = ctrl.grounded ? 9 : gliding || ctrl.inUpdraft ? 6 : ctrl.vel.y > 0 ? 3 : 6;
      this.pivot.y += (targetY - this.pivot.y) * (1 - Math.exp(-rateY * dt));
      // Never let the body leave the frame.
      const dx = this.pivot.x - p.x, dz = this.pivot.z - p.z, dh = Math.hypot(dx, dz);
      if (dh > 1.4) { this.pivot.x = p.x + (dx / dh) * 1.4; this.pivot.z = p.z + (dz / dh) * 1.4; }
      this.pivot.y = THREE.MathUtils.clamp(this.pivot.y, targetY - 1.6, targetY + 2.2);
    }
    this.wasDead = ctrl.dead;

    // ---- arm
    const cp = Math.cos(this.pitch);
    this.dir.set(Math.sin(this.yaw) * cp, Math.sin(this.pitch), Math.cos(this.yaw) * cp);
    let want = THREE.MathUtils.lerp(DIST, DIST_GLIDE, this.glideK) * (portrait ? 1.08 : 1);
    // the victory orbit frames the whole hero: 8.2 m for the 2.1 m Mage, proportionally closer for a smaller one
    if (won) want = 8.2 * THREE.MathUtils.clamp(this.heroHeight / 2.1, 0.75, 1.1);
    const free = this.armLength(want);
    if (free < this.distance) this.distance += (free - this.distance) * (1 - Math.exp(-40 * dt));
    else this.distance = Math.min(free, this.distance + (2.5 + (free - this.distance) * 3) * dt);

    this.pos.copy(this.pivot).addScaledVector(this.dir, this.distance);
    if (ctrl.dead) {
      // Fallen: the camera stays where it is and watches the body sink into the clouds.
      this.target.lerp(this.tmp.set(p.x, p.y + 1, p.z), 1 - Math.exp(-6 * dt));
    } else {
      // Aim above the head so the character sits in the lower part of the frame and the horizon stays visible.
      // (During the finale the aim rises toward the sky above the belfry; the hero stays at the bottom of the frame.)
      const lift = ((portrait ? 1.0 : 0.75) + (won ? 0 : this.showK * 2.7)) * Math.min(1, this.distance / 3);
      this.target.set(this.pivot.x, this.pivot.y + lift, this.pivot.z);
    }

    const fall = THREE.MathUtils.smoothstep(-ctrl.vel.y, 14, 34);
    return FOV + this.glideK * 7 + (gliding ? 0 : fall * 6);
  }

  /** Longest free arm (≤ want) from the pivot along `dir`: centre ray plus four whiskers covering the near plane. */
  private armLength(want: number): number {
    const margin = 0.3;
    this.right.set(this.dir.z, 0, -this.dir.x);
    if (this.right.lengthSq() < 1e-6) this.right.set(1, 0, 0); else this.right.normalize();
    this.upv.crossVectors(this.dir, this.right).normalize();
    let best = want;
    for (let i = 0; i < 5; i++) {
      this.tmp.copy(this.pivot).addScaledVector(this.dir, want);
      if (i > 0) {
        this.tmp.addScaledVector(this.right, i < 3 ? (i === 1 ? 0.42 : -0.42) : 0);
        this.tmp.addScaledVector(this.upv, i >= 3 ? (i === 3 ? 0.3 : -0.3) : 0);
      }
      this.rayDir.subVectors(this.tmp, this.pivot);
      const len = this.rayDir.length();
      this.rayDir.divideScalar(len);
      const d = this.castArm(len + margin);
      if (d < len + margin) best = Math.min(best, Math.max(0.6, (d - margin) * (want / len)));
    }
    return best;
  }

  /**
   * Distance to the first obstacle that really blocks the view along `rayDir` from the pivot (≥ max when free).
   * Posts, poles and lamp standards (thinner than 0.5 m along the ray AND narrow: a parallel ray 0.55 m to one side
   * passes) do not pull the camera in — a lookout leg behind the hero used to slam the lens into the back of the hat.
   * Walls, decks, trunks and the ground still block.
   */
  private castArm(max: number): number {
    let travelled = 0;
    this.from.copy(this.pivot);
    for (let skips = 0; ; skips++) {
      if (!this.world.raycastInto(this.from, this.rayDir, max - travelled, this.hit)) return max;
      const d = travelled + this.hit.distance;
      // How deep is it? (colliders are closed and double-sided: a ray started just inside comes out the back face)
      this.probe.copy(this.hit.point).addScaledVector(this.rayDir, 0.03);
      if (!this.world.raycastInto(this.probe, this.rayDir, 0.5, this.hit2)) return d;
      const behind = d + 0.03 + this.hit2.distance;
      if (behind + 0.45 > max) return d; // the lens would sit in or right behind it
      let narrow = false;
      for (let side = -1; side <= 1 && !narrow; side += 2) {
        this.probe.copy(this.pivot).addScaledVector(this.right, side * 0.55);
        narrow = !this.world.raycastInto(this.probe, this.rayDir, behind + 0.3, this.hit2);
      }
      if (!narrow || skips === 3) return d;
      travelled = behind + 0.03;
      this.from.copy(this.pivot).addScaledVector(this.rayDir, travelled);
    }
  }
}
