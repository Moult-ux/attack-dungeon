/**
 * Kinematic character controller.
 *
 * - Fixed 120 Hz steps (frame-rate independent jump height / glide ratio), render state interpolated.
 * - "Floating capsule": the collision capsule hangs `stepHeight` above the feet and only deals with walls and
 *   ceilings; the feet are placed by ground probes (centre ray + a ring of rays for ledge support). Standing
 *   still therefore never touches the solver (no jitter), small ledges are walked over, steep rock is slid off.
 * - Running, variable-height jump with coyote time and buffering, air control, glider, updrafts, kill plane.
 * - Shop powers through `mods` (the same object as `ctx.economy.loadout.mods`, read live every step): run speed and
 *   glide sink multipliers, and extra jumps in the air (« Double saut », docs/design/boutique.md § 5).
 */
import * as THREE from 'three/webgpu';
import type { EventBus, RayHit } from '../core/types';
import type { LevelData, Updraft } from '../core/level';
import { type BvhCollisionWorld, type CapsuleContact, createRayHit } from '../physics';
import { JUMP_SPEED, TUNE as T } from './tuning';

export interface ControlInput {
  /** Desired horizontal direction in world space (length = stick deflection 0..1). */
  moveX: number;
  moveZ: number;
  jumpHeld: boolean;
  /** Latched by the module when the button goes down; consumed by the next fixed step. */
  jumpPressed: boolean;
  /** False: ignore the player's input (gravity, collisions and animation go on). */
  enabled: boolean;
}

const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
const RING = 6;
const RING_R = 0.27;
const TAU = Math.PI * 2;
/** Take-off speed of a jump in the air, relative to a ground jump. */
const AIR_JUMP_FACTOR = 0.92;

/** Movement modifiers of the active powers (`Loadout.mods`). Neutral: 1, 1, 0. */
export interface MoveMods { runSpeed: number; glideSink: number; airJumps: number }

export const wrapAngle = (a: number) => a - TAU * Math.floor((a + Math.PI) / TAU);

export class PlayerController {
  // ---- simulation state (feet position)
  readonly pos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  yaw = 0;
  grounded = false;
  gliding = false;
  inUpdraft = false;
  dead = false;
  lastIsland: string;
  /** Normal of the ground under the feet (up when airborne). */
  readonly groundNormal = new THREE.Vector3(0, 1, 0);
  /** Heading change while gliding, rad/s (drives the bank). */
  turnRate = 0;
  /** Seconds since the feet left the ground / touched it. */
  airTime = 0;
  groundTime = 0;
  /** True while sliding down rock too steep to stand on. */
  sliding = false;
  /** Bumped whenever the player is moved discontinuously (teleport / respawn): cameras and trails snap. */
  warpCount = 0;

  // ---- interpolated render state
  readonly renderPos = new THREE.Vector3();
  renderYaw = 0;

  // ---- one-shot signals for the visuals (cleared by the module every frame)
  justJumped = false;
  /** The jump of this frame was taken in the air (« Double saut »). */
  justAirJumped = false;
  justLanded = 0;
  justOpened = false;

  /** Active powers. The player module points this at `ctx.economy.loadout.mods` (mutated in place by the economy). */
  mods: MoveMods = { runSpeed: 1, glideSink: 1, airJumps: 0 };
  /** Air jumps used since the feet last touched the ground (or the last updraft). */
  private airJumpsUsed = 0;

  private readonly prevPos = new THREE.Vector3();
  private prevYaw = 0;
  private acc = 0;

  private coyote = 0;
  private buffer = 0;
  private jumping = false;
  private holdTime = 0;
  private suppressHold = false;
  private glideHoldMode = false;
  private glidePressHeld = false;
  private glidePressTime = 0;
  private glideSpeed = 0;
  private updraft: Updraft | null = null;
  private deadTimer = 0;

  // ---- scratch
  private readonly hit: RayHit = createRayHit();
  private readonly ringHit: RayHit = createRayHit();
  private readonly contact: CapsuleContact = { hit: false, push: new THREE.Vector3(), ceiling: false };
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly o = new THREE.Vector3();
  private readonly n = new THREE.Vector3();
  // ground probe result
  private gFound = false;
  private gY = 0;
  private readonly gNormal = new THREE.Vector3(0, 1, 0);
  private gSteep = false;
  private readonly gSteepPoint = new THREE.Vector3();
  private readonly gSteepNormal = new THREE.Vector3();

  constructor(private world: BvhCollisionWorld, private level: LevelData, private events: EventBus) {
    this.lastIsland = level.islands[0].id;
  }

  // ------------------------------------------------------------------ public API
  teleport(p: THREE.Vector3, yaw?: number): void {
    this.pos.copy(p); this.prevPos.copy(p); this.renderPos.copy(p);
    this.vel.set(0, 0, 0);
    if (yaw !== undefined) this.yaw = yaw;
    this.prevYaw = this.renderYaw = this.yaw;
    this.setGliding(false);
    this.grounded = false; this.sliding = false; this.jumping = false;
    this.coyote = 0; this.buffer = 0; this.acc = 0; this.turnRate = 0;
    this.airTime = 0; this.groundTime = 0;
    this.dead = false;
    this.updraft = null; this.inUpdraft = false;
    this.airJumpsUsed = 0;
    this.groundNormal.set(0, 1, 0);
    this.warpCount++;
    // Settle on the ground right away when there is some just below (spawn points sit exactly on it).
    if (this.probeGround(0.3) && this.gY >= this.pos.y - 0.3) {
      this.pos.y = this.gY; this.prevPos.y = this.gY; this.renderPos.y = this.gY;
      this.grounded = true; this.groundNormal.copy(this.gNormal);
      this.groundTime = 1;
      this.trackIsland();
    }
  }

  respawn(): void {
    const isl = this.level.islands.find((i) => i.id === this.lastIsland) ?? this.level.islands[0];
    const [x, y, z] = isl.respawn;
    let yaw: number;
    if (isl.id === this.level.islands[0].id) yaw = this.level.spawn.yaw;
    else if (Math.hypot(isl.x - x, isl.z - z) > 0.5) yaw = Math.atan2(isl.x - x, isl.z - z);
    else yaw = Math.atan2(this.level.islands[0].x - x, this.level.islands[0].z - z);
    this.teleport(this.a.set(x, y + 0.05, z), yaw);
    this.events.emit('player:respawn', { island: isl.id });
  }

  /**
   * Move the body without a warp (no camera snap, no trail reset): the fitting room of the shop puts the hero on the
   * rug centre this way. Velocity, glider and jump state are cleared; the feet settle on the ground below if any.
   */
  place(p: THREE.Vector3, yaw: number): void {
    this.pos.copy(p); this.prevPos.copy(p); this.renderPos.copy(p);
    this.vel.set(0, 0, 0);
    this.yaw = this.prevYaw = this.renderYaw = yaw;
    this.setGliding(false);
    this.jumping = false; this.coyote = 0; this.buffer = 0; this.acc = 0; this.turnRate = 0;
    this.airJumpsUsed = 0;
    if (this.probeGround(0.6) && this.gY >= this.pos.y - 0.6) {
      this.pos.y = this.prevPos.y = this.renderPos.y = this.gY;
      this.grounded = true; this.groundNormal.copy(this.gNormal);
    }
  }

  /** Advance by a frame's worth of time. */
  update(dt: number, input: ControlInput): void {
    this.acc += dt;
    let steps = 0;
    while (this.acc >= T.step && steps < 8) {
      this.prevPos.copy(this.pos); this.prevYaw = this.yaw;
      this.step(T.step, input);
      this.acc -= T.step;
      steps++;
    }
    if (this.acc > T.step) this.acc = T.step; // long hitch: drop the excess
    const alpha = this.acc / T.step;
    this.renderPos.lerpVectors(this.prevPos, this.pos, alpha);
    this.renderYaw = this.prevYaw + wrapAngle(this.yaw - this.prevYaw) * alpha;
  }

  /** Distance to the ground straight below the feet (Infinity when there is none within `max`). */
  clearance(max: number): number {
    this.o.copy(this.pos); this.o.y += 0.8;
    return this.world.raycastInto(this.o, DOWN, max + 0.8, this.hit) ? Math.max(0, this.hit.distance - 0.8) : Infinity;
  }

  // ------------------------------------------------------------------ one fixed step
  private step(dt: number, input: ControlInput): void {
    if (this.dead) {
      // Keep falling a little into the clouds while the screen fades, then come back.
      this.vel.multiplyScalar(Math.exp(-3 * dt));
      this.pos.addScaledVector(this.vel, dt);
      this.deadTimer -= dt;
      if (this.deadTimer <= 0) this.respawn();
      return;
    }

    const enabled = input.enabled;
    let mx = enabled ? input.moveX : 0, mz = enabled ? input.moveZ : 0;
    let mag = Math.hypot(mx, mz);
    if (mag > 1) { mx /= mag; mz /= mag; mag = 1; }
    if (mag < 0.08) { mx = 0; mz = 0; mag = 0; }
    const held = enabled && input.jumpHeld;
    const pressed = enabled && input.jumpPressed;
    input.jumpPressed = false;
    const mods = this.mods;
    const runSpeed = T.runSpeed * mods.runSpeed, glideSink = T.glideSink * mods.glideSink;

    // ---------------------------------------------------------------- timers
    if (this.grounded) { this.coyote = T.coyote; this.groundTime += dt; this.airTime = 0; this.airJumpsUsed = 0; }
    else { this.coyote = Math.max(0, this.coyote - dt); this.airTime += dt; this.groundTime = 0; }
    this.buffer = Math.max(0, this.buffer - dt);
    if (held) this.holdTime += dt; else { this.holdTime = 0; this.suppressHold = false; }

    // ---------------------------------------------------------------- updrafts
    const up = this.findUpdraft();
    this.sinceUpdraftEvent += dt;
    if (up && up !== this.updraft) {
      // Bobbing at the top of a column leaves and re-enters it twice a second: announce a column once per visit.
      if (up !== this.lastAnnounced || this.sinceUpdraftEvent > 4) this.events.emit('player:updraft', { id: up.id });
      this.lastAnnounced = up; this.sinceUpdraftEvent = 0;
      this.airJumpsUsed = 0; // a column of air refills the « Double saut »
      if (!this.gliding) this.openGlider(false);
    }
    this.updraft = up; this.inUpdraft = !!up;
    if (up && this.grounded) {
      // Standing in the column: lift off.
      this.grounded = false; this.coyote = 0; this.vel.y = Math.max(this.vel.y, 2);
      if (!this.gliding) this.openGlider(false);
    }

    // ---------------------------------------------------------------- jump / glider button
    if (pressed) {
      this.holdTime = 0;
      if (this.grounded || this.coyote > 0) this.buffer = T.buffer;
      else if (this.gliding) { this.setGliding(false); this.suppressHold = true; }
      else {
        // About to touch down (within the buffer time)? Then this press is a buffered jump, not a glider toggle.
        const reach = Math.min(-this.vel.y * T.buffer + 0.15, T.tapJumpClearance);
        if (this.vel.y < 0 && this.clearance(reach) < reach) { this.buffer = T.buffer; this.suppressHold = true; }
        else if (this.airJumpsUsed < mods.airJumps && !up) {
          // « Double saut »: the press is a second jump instead of opening the wing (variable height as usual;
          // keeping the button held afterwards opens the wing through hold-to-glide).
          this.airJumpsUsed++;
          this.vel.y = JUMP_SPEED * AIR_JUMP_FACTOR;
          this.jumping = true; this.suppressHold = false;
          this.justJumped = true; this.justAirJumped = true;
          this.events.emit('player:jump', { air: true });
        } else this.openGlider(true);
      }
    }
    if (this.buffer > 0 && (this.grounded || this.coyote > 0) && !up) {
      this.vel.y = JUMP_SPEED;
      this.grounded = false; this.sliding = false; this.jumping = true;
      this.coyote = 0; this.buffer = 0;
      this.justJumped = true;
      this.events.emit('player:jump', {});
    }
    if (this.gliding) {
      // A press that stays down turns the toggle into "hold to glide": releasing then closes the wing.
      if (this.glidePressHeld) {
        if (!held) this.glidePressHeld = false;
        else if ((this.glidePressTime += dt) > 0.35) { this.glideHoldMode = true; this.glidePressHeld = false; }
      }
      if (this.glideHoldMode && !held && !up) this.setGliding(false);
    } else if (!this.grounded && held && !this.suppressHold && this.holdTime >= T.holdOpenDelay && this.vel.y < -3
      && this.clearance(T.holdOpenClearance) >= T.holdOpenClearance) {
      this.openGlider(false);
      this.glideHoldMode = true;
    }

    // ---------------------------------------------------------------- velocity
    const v = this.vel;
    const vyBefore = v.y;
    if (this.grounded) {
      const accel = mag > 0 ? (v.x * mx + v.z * mz < 0 ? T.groundTurnAccel : T.groundAccel) : T.groundDecel;
      this.approachHorizontal(mx * runSpeed, mz * runSpeed, accel * dt);
      v.y = 0;
      if (mag > 0) this.turnToward(Math.atan2(mx, mz), T.turnRate, dt);
      this.turnRate = 0;
    } else if (this.gliding) {
      if (up) {
        // Hover in the column: free horizontal control, gentle pull toward the axis when idle.
        let tx = mx * T.updraftHover, tz = mz * T.updraftHover;
        if (mag === 0) {
          const dx = up.base[0] - this.pos.x, dz = up.base[2] - this.pos.z;
          tx = THREE.MathUtils.clamp(dx * 1.6, -2.5, 2.5); tz = THREE.MathUtils.clamp(dz * 1.6, -2.5, 2.5);
        } else this.turnToward(Math.atan2(mx, mz), 7, dt);
        this.approachHorizontal(tx, tz, 16 * dt);
        this.glideSpeed = Math.hypot(v.x, v.z);
        this.turnRate *= Math.exp(-6 * dt);
        // Lift, fading out near the top of the column so the exit is smooth.
        const top = up.base[1] + up.height;
        const fade = THREE.MathUtils.smoothstep(top - this.pos.y, 0, 4);
        const target = THREE.MathUtils.lerp(-glideSink, up.strength, fade);
        v.y += (target - v.y) * (1 - Math.exp(-T.updraftEase * dt));
      } else {
        // The stick is both rudder and throttle: push to fly that way at full speed, release to float down gently.
        const s = this.glideSpeed;
        let rate = 0;
        if (mag > 0) {
          const maxTurn = T.glideTurn * (1 + (1 - Math.min(s / T.glideSpeed, 1)) * 1.6);
          rate = THREE.MathUtils.clamp(wrapAngle(Math.atan2(mx, mz) - this.yaw) * 4.5, -maxTurn, maxTurn) * Math.min(1, mag * 1.5);
        }
        this.turnRate += (rate - this.turnRate) * (1 - Math.exp(-9 * dt));
        this.yaw = wrapAngle(this.yaw + this.turnRate * dt);
        const target = THREE.MathUtils.lerp(T.glideFloat, T.glideSpeed, mag);
        this.glideSpeed = s < target ? Math.min(target, s + T.glideAccel * dt) : Math.max(target, s - T.glideBrake * dt);
        v.x = Math.sin(this.yaw) * this.glideSpeed; v.z = Math.cos(this.yaw) * this.glideSpeed;
        if (v.y > 0) v.y -= T.gravityUp * dt;
        else if (v.y > -glideSink) v.y = Math.max(-glideSink, v.y - 14 * dt);
        else v.y += (-glideSink - v.y) * (1 - Math.exp(-6 * dt));
      }
    } else {
      // Free fall / jump: air control. Momentum above run speed (after closing the glider) bleeds off slowly.
      const sp = Math.hypot(v.x, v.z);
      if (mag > 0) {
        const along = (v.x * mx + v.z * mz) / (mag || 1);
        const target = Math.max(runSpeed * mag, along > runSpeed ? sp - 5 * dt : 0);
        this.approachHorizontal((mx / mag) * target, (mz / mag) * target, (this.sliding ? 0.35 : 1) * T.airAccel * dt);
        this.turnToward(Math.atan2(mx, mz), T.turnRate * 0.7, dt);
      } else this.approachHorizontal(0, 0, T.airDrag * dt);
      this.turnRate = 0;
      const g = v.y > 0 ? (this.jumping && !held ? T.gravityCut : T.gravityUp) : T.gravityDown;
      v.y = Math.max(-T.terminal, v.y - g * dt);
      if (v.y <= 0) this.jumping = false;
    }

    // ---------------------------------------------------------------- move
    const p = this.pos;
    if (this.grounded) {
      // Follow the slope: same speed along the surface, so less horizontal distance on steep ground.
      const sp = Math.hypot(v.x, v.z);
      let f = 1;
      if (sp > 1e-4) {
        const n = this.groundNormal;
        const rise = -(n.x * v.x + n.z * v.z) / (Math.max(n.y, 0.3) * sp);
        f = 1 / Math.sqrt(1 + rise * rise);
      }
      p.x += v.x * dt * f; p.z += v.z * dt * f;
    } else {
      p.x += v.x * dt; p.z += v.z * dt;
      p.y += (vyBefore + v.y) * 0.5 * dt;
    }

    // ---------------------------------------------------------------- walls & ceilings
    this.a.set(p.x, p.y + T.stepHeight + T.radius, p.z);
    this.b.set(p.x, p.y + T.height - T.radius, p.z);
    const c = this.world.resolveCapsule(this.a, this.b, T.radius, T.walkableCos, this.contact);
    if (c.hit) {
      const push = c.push;
      p.x += push.x; p.z += push.z;
      if (!this.grounded) p.y += push.y;
      const len = push.length();
      if (len > 1e-6) {
        const n = this.n.copy(push).divideScalar(len);
        if (this.grounded) { n.y = 0; if (n.lengthSq() > 1e-6) n.normalize(); }
        const vn = v.dot(n);
        if (vn < 0) v.addScaledVector(n, -vn);
      }
      if (c.ceiling && v.y > 0) { v.y = 0; this.jumping = false; }
      if (this.gliding && !up) {
        // Bumped into something: the wing loses speed and swings along the obstacle.
        const sp = Math.hypot(v.x, v.z);
        this.glideSpeed = Math.min(this.glideSpeed, sp + 0.5);
        if (sp > 1.5) this.turnToward(Math.atan2(v.x, v.z), 5, dt);
      }
    }

    // ---------------------------------------------------------------- ground
    this.sliding = false;
    if (this.grounded) {
      if (this.probeGround(T.snapDown)) {
        p.y = this.gY;
        this.groundNormal.copy(this.gNormal);
      } else {
        this.grounded = false;
        this.groundNormal.set(0, 1, 0);
        if (this.gSteep) this.slideOnSteep();
      }
    } else if (v.y <= 0.01) {
      const found = this.probeGround(0.02);
      if (found && p.y <= this.gY + 0.02) {
        const impact = -v.y;
        p.y = this.gY; v.y = 0;
        this.grounded = true; this.jumping = false;
        this.groundNormal.copy(this.gNormal);
        // Losing the ground for a frame or two on a bumpy seam is not a landing (no thump, no dust).
        const real = this.airTime > 0.1 || impact > 3;
        if (real) this.justLanded = Math.max(this.justLanded, impact, 0.01);
        if (this.gliding && !up) this.setGliding(false);
        if (real) this.events.emit('player:land', { speed: impact });
      } else if (!found && this.gSteep) this.slideOnSteep();
    }

    if (this.grounded) this.trackIsland();

    // ---------------------------------------------------------------- kill plane
    if (p.y < this.level.killY) {
      this.dead = true; this.deadTimer = T.deathFreeze;
      this.setGliding(false);
      this.grounded = false;
      this.events.emit('player:fall', {});
    }
  }

  // ------------------------------------------------------------------ helpers
  private openGlider(byPress: boolean): void {
    if (this.gliding) return;
    this.gliding = true;
    this.glideHoldMode = false;
    this.glidePressHeld = byPress; this.glidePressTime = 0;
    this.glideSpeed = Math.hypot(this.vel.x, this.vel.z);
    // Keep flying where the body is going if it already moves, otherwise where it faces.
    if (this.glideSpeed > 2) this.yaw = Math.atan2(this.vel.x, this.vel.z);
    this.jumping = false;
    this.justOpened = true;
    this.events.emit('player:glide', { on: true });
  }

  private setGliding(on: boolean): void {
    if (this.gliding === on) return;
    if (on) { this.openGlider(false); return; }
    this.gliding = false; this.glideHoldMode = false; this.glidePressHeld = false;
    this.turnRate = 0;
    this.events.emit('player:glide', { on: false });
  }

  private approachHorizontal(tx: number, tz: number, maxDelta: number): void {
    const v = this.vel;
    const dx = tx - v.x, dz = tz - v.z, d = Math.hypot(dx, dz);
    if (d <= maxDelta || d < 1e-6) { v.x = tx; v.z = tz; } else { v.x += (dx / d) * maxDelta; v.z += (dz / d) * maxDelta; }
  }

  private turnToward(target: number, rate: number, dt: number): void {
    this.yaw = wrapAngle(this.yaw + wrapAngle(target - this.yaw) * (1 - Math.exp(-rate * dt)));
  }

  private lastAnnounced: Updraft | null = null;
  private sinceUpdraftEvent = 100;

  private findUpdraft(): Updraft | null {
    const p = this.pos;
    for (const u of this.level.updrafts) {
      const dx = p.x - u.base[0], dz = p.z - u.base[2];
      if (dx * dx + dz * dz <= u.radius * u.radius && p.y >= u.base[1] - 0.6 && p.y <= u.base[1] + u.height) return u;
    }
    return null;
  }

  private trackIsland(): void {
    const p = this.pos;
    let best = Infinity, id: string | null = null;
    for (const i of this.level.islands) {
      const d = Math.hypot(p.x - i.x, p.z - i.z);
      if (d <= i.radius + 0.5 && p.y >= i.topY - 1.5 && d < best) { best = d; id = i.id; }
    }
    if (id) this.lastIsland = id;
  }

  /**
   * Looks for walkable ground under the feet, from the capsule's lower sphere centre (always in free space)
   * down to `maxDown` below the feet. Fills gFound/gY/gNormal, or gSteep* when only unwalkable rock is there.
   */
  private probeGround(maxDown: number): boolean {
    const p = this.pos;
    const top = T.stepHeight + T.radius;
    const len = top + maxDown;
    const maxY = p.y + T.stepHeight + 0.06;
    this.gFound = false; this.gSteep = false;
    this.o.set(p.x, p.y + top, p.z);
    if (this.world.raycastInto(this.o, DOWN, len, this.hit)) {
      if (this.hit.normal.y >= T.walkableCos) {
        this.gFound = true; this.gY = this.hit.point.y; this.gNormal.copy(this.hit.normal);
        return true;
      }
      this.gSteep = true; this.gSteepPoint.copy(this.hit.point); this.gSteepNormal.copy(this.hit.normal);
    }
    // Ledge support: the centre is over the void (or over steep rock) but part of the footprint still rests on ground.
    let bestY = -Infinity;
    for (let i = 0; i < RING; i++) {
      const ang = (i / RING) * TAU;
      this.o.set(p.x + Math.cos(ang) * RING_R, p.y + top, p.z + Math.sin(ang) * RING_R);
      if (this.world.raycastInto(this.o, DOWN, len, this.ringHit) && this.ringHit.normal.y >= T.walkableCos
        && this.ringHit.point.y <= maxY && this.ringHit.point.y > bestY) bestY = this.ringHit.point.y;
    }
    if (bestY > -Infinity) {
      this.gFound = true; this.gY = bestY; this.gNormal.copy(UP);
      return true;
    }
    return false;
  }

  /** Rock too steep to stand on: stay on its surface and let gravity pull the body down along it. */
  private slideOnSteep(): void {
    const n = this.gSteepNormal;
    const pen = (this.gSteepPoint.x - this.pos.x) * n.x + (this.gSteepPoint.y - this.pos.y) * n.y + (this.gSteepPoint.z - this.pos.z) * n.z;
    if (pen < -0.02) return;
    if (pen > 0) this.pos.addScaledVector(n, pen);
    const vn = this.vel.dot(n);
    if (vn < 0) this.vel.addScaledVector(n, -vn);
    this.sliding = true;
    if (this.gliding && !this.updraft) this.glideSpeed = Math.min(this.glideSpeed, Math.hypot(this.vel.x, this.vel.z) + 0.5);
  }
}
