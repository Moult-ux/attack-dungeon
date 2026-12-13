/**
 * Player module: hero character, kinematic controller, glider, camera rig and their small effects.
 *
 * Files:  tuning.ts (numbers) · controller.ts (physics, fixed step) · character.ts (model + animation)
 *         glider.ts (procedural wing) · camera.ts (rig) · effects.ts (blob shadow, dust, trails)
 *
 * Debug: `window.__player` exposes the controller, the rig and a few probes for automated tests.
 */
import * as THREE from 'three/webgpu';
import type { GameContext, GameModule } from '../core/types';
import { BvhCollisionWorld } from '../physics';
import { CameraRig } from './camera';
import { Character } from './character';
import { type ControlInput, PlayerController } from './controller';
import { PlayerEffects } from './effects';
import { JUMP_SPEED, TUNE } from './tuning';

let ctrl: PlayerController;
let rig: CameraRig;
let character: Character;
let effects: PlayerEffects;
const control: ControlInput = { moveX: 0, moveZ: 0, jumpHeld: false, jumpPressed: false, enabled: false };
const tmp = new THREE.Vector3();
const PREWARM_FRAMES = 6;
let frames = 0;

export const playerModule: GameModule = {
  async init(ctx: GameContext) {
    const world = ctx.collision as BvhCollisionWorld;
    if (!(world instanceof BvhCollisionWorld)) throw new Error('player: ctx.collision must be the BVH collision world from src/physics');

    ctrl = new PlayerController(world, ctx.level, ctx.events);
    rig = new CameraRig(world);
    character = await Character.load(ctx);
    effects = new PlayerEffects(ctx, world);
    ctx.scene.add(character.root);

    const p = ctx.player;
    p.object = character.root;
    p.lastIsland = ctrl.lastIsland;
    p.teleport = (pos, yaw) => { ctrl.teleport(pos, yaw); sync(ctx); };
    p.respawn = () => { ctrl.respawn(); sync(ctx); };

    // Initial placement (refined in start(), once the collision world exists).
    ctrl.pos.set(...ctx.level.spawn.position); ctrl.renderPos.copy(ctrl.pos); ctrl.yaw = ctrl.renderYaw = ctx.level.spawn.yaw;
    sync(ctx);
    character.update(0, ctrl, ctx);

    (window as any).__player = {
      ctrl, rig, character, effects, tune: TUNE, jumpSpeed: JUMP_SPEED,
      /** Compact state for test probes. */
      state: () => ({
        p: ctrl.pos.toArray().map((v) => +v.toFixed(3)), v: ctrl.vel.toArray().map((v) => +v.toFixed(3)), yaw: +ctrl.yaw.toFixed(3),
        grounded: ctrl.grounded, gliding: ctrl.gliding, inUpdraft: ctrl.inUpdraft, sliding: ctrl.sliding, dead: ctrl.dead, island: ctrl.lastIsland,
        camDist: +rig.distance.toFixed(2), collisionTris: world.triangleCount,
      }),
      /**
       * Headless run of the controller (no rendering, 60 Hz frames) for tests:
       * `drive(t)` returns `{ x, z, held, pressed }` — world-space stick, jump button — for the time `t`.
       * Returns one sample `[t, x, y, z, grounded, gliding]` per frame.
       */
      simulate(seconds: number, drive?: (t: number) => { x?: number; z?: number; held?: boolean; pressed?: boolean } | void) {
        const out: number[][] = [];
        const c: ControlInput = { moveX: 0, moveZ: 0, jumpHeld: false, jumpPressed: false, enabled: true };
        for (let t = 0; t < seconds; t += 1 / 60) {
          const d = drive?.(t) || {};
          c.moveX = d.x ?? 0; c.moveZ = d.z ?? 0; c.jumpHeld = !!d.held; if (d.pressed) c.jumpPressed = true;
          ctrl.update(1 / 60, c);
          out.push([+t.toFixed(3), +ctrl.pos.x.toFixed(3), +ctrl.pos.y.toFixed(3), +ctrl.pos.z.toFixed(3), +ctrl.grounded, +ctrl.gliding]);
        }
        sync(ctx);
        return out;
      },
      /** Set to a function to override `ctx.input` every frame (scripted play for screenshots). */
      autopilot: null as null | ((input: GameContext['input'], t: number) => void),
      /** Freeze the player module (physics, animation, camera) — lets a screenshot capture an exact instant. */
      paused: false,
      /** Seconds of un-paused player time (the clock handed to `autopilot`). */
      time: 0,
    };
  },

  start(ctx: GameContext) {
    // The collision world is built now: drop the hero on the spawn point, facing the plaza.
    tmp.set(...ctx.level.spawn.position); tmp.y += 0.05;
    ctrl.teleport(tmp, ctx.level.spawn.yaw);
    sync(ctx);
  },

  update(dt: number, ctx: GameContext) {
    const input = ctx.input, p = ctx.player;
    const dbg = (window as any).__player;
    if (dbg.paused) return;
    dbg.time += dt;
    dbg.autopilot?.(input, dbg.time);
    const enabled = p.controllable && ctx.game.phase === 'playing';

    // Camera-relative stick → world direction. (The camera looks along -(sin yaw, cos yaw); its right is (cos yaw, -sin yaw).)
    const s = Math.sin(rig.yaw), c = Math.cos(rig.yaw);
    control.moveX = -s * input.move.y + c * input.move.x;
    control.moveZ = -c * input.move.y - s * input.move.x;
    control.jumpHeld = input.jumpHeld;
    if (input.jumpPressed && enabled) control.jumpPressed = true;
    if (!enabled) control.jumpPressed = false;
    control.enabled = enabled;

    ctrl.update(dt, control);
    sync(ctx);

    character.update(dt, ctrl, ctx);
    rig.update(dt, ctx, ctrl);
    // Too close to see anything but the inside of the hat: hide the body.
    character.root.visible = rig.distance > 1.1 || ctx.game.phase !== 'playing';
    effects.update(dt, ctx, ctrl, character);

    ctrl.justJumped = false; ctrl.justLanded = 0; ctrl.justOpened = false;

    // First frames: everything this module will ever draw is drawn once (see `prewarm` in effects.ts / glider.ts).
    if (frames < PREWARM_FRAMES && ++frames === PREWARM_FRAMES) { effects.prewarm = false; character.glider.prewarm = false; }
  },
};

function sync(ctx: GameContext): void {
  const p = ctx.player;
  p.position.copy(ctrl.renderPos);
  p.velocity.copy(ctrl.vel);
  p.yaw = ctrl.renderYaw;
  p.grounded = ctrl.grounded;
  p.gliding = ctrl.gliding;
  p.inUpdraft = ctrl.inUpdraft;
  p.lastIsland = ctrl.lastIsland;
}
