/**
 * Player module: kinematic controller, camera rig, small effects, and the pluggable hero model they carry around.
 *
 * Files:  tuning.ts (numbers) · controller.ts (physics, fixed step) · camera.ts (rig) · effects.ts (blob shadow,
 *         dust, trails) · studio.ts (debug stage for character sheets)
 *         heroes/types.ts (THE HERO CONTRACT) · heroes/index.ts (registry, lazy chunks) · heroes/shared/* (glider,
 *         rig, clip state machine, rim-light materials) · heroes/<key>/ (one directory per hero)
 *
 * The hero is only a view: this module turns the controller state into a `HeroFrame` each frame and hands it to
 * `hero.update()`. `ctx.player.setHero(key)` swaps the model at any time.
 *
 * Debug: `window.__player` exposes the controller, the rig, the hero, the studio and a few probes for automated tests.
 */
import * as THREE from 'three/webgpu';
import type { GameContext, GameModule, HeroKey } from '../core/types';
import { BvhCollisionWorld } from '../physics';
import { CameraRig } from './camera';
import { type ControlInput, PlayerController } from './controller';
import { PlayerEffects } from './effects';
import { DEFAULT_HERO, HEROES, HERO_LIST, initialHeroKey, isHeroKey, rememberHeroKey } from './heroes';
import type { HeroFrame, HeroModel } from './heroes/types';
import { Studio } from './studio';
import { JUMP_SPEED, TUNE } from './tuning';

let ctrl: PlayerController;
let rig: CameraRig;
let hero: HeroModel;
let heroKey: HeroKey = DEFAULT_HERO;
let effects: PlayerEffects;
let studio: Studio;
const control: ControlInput = { moveX: 0, moveZ: 0, jumpHeld: false, jumpPressed: false, enabled: false };
const tmp = new THREE.Vector3();
const PREWARM_FRAMES = 6;
let effectFrames = 0;
/** Frames left during which the current hero draws everything it will ever draw (see HeroModel.prewarm). */
let heroPrewarm = 0;
/** Last `ctrl.warpCount` shown to the hero; -1 forces a warped frame (new hero, back from the studio). */
let heroWarp = -1;
let swapping: Promise<void> = Promise.resolve();

const frame: HeroFrame = {
  dt: 0, time: 0, position: new THREE.Vector3(), yaw: 0, velocity: new THREE.Vector3(), speed: 0,
  grounded: false, airTime: 0, gliding: false, inUpdraft: false, turnRate: 0, sliding: false, dead: false,
  jumped: false, landed: 0, gliderOpened: false, warped: false, cheering: false, timeOfDay: 0,
};

/** Controller state → the frame handed to the hero. */
function fillFrame(dt: number, ctx: GameContext): HeroFrame {
  const f = frame;
  f.dt = dt; f.time = ctx.elapsed;
  f.position.copy(ctrl.renderPos); f.yaw = ctrl.renderYaw;
  f.velocity.copy(ctrl.vel); f.speed = Math.hypot(ctrl.vel.x, ctrl.vel.z);
  f.grounded = ctrl.grounded; f.airTime = ctrl.airTime;
  f.gliding = ctrl.gliding; f.inUpdraft = ctrl.inUpdraft; f.turnRate = ctrl.turnRate;
  f.sliding = ctrl.sliding; f.dead = ctrl.dead;
  f.jumped = ctrl.justJumped; f.landed = ctrl.justLanded; f.gliderOpened = ctrl.justOpened;
  f.warped = ctrl.warpCount !== heroWarp;
  heroWarp = ctrl.warpCount;
  f.cheering = ctx.game.phase === 'won' && !ctx.game.freeRoam;
  f.timeOfDay = ctx.env.timeOfDay;
  return f;
}

async function createHero(key: HeroKey, ctx: GameContext): Promise<HeroModel> {
  const mod = await HEROES[key].load();
  return mod.createHero(ctx);
}

/** Puts `next` on stage in place of the current hero (same frame: no gap, no double). */
function install(next: HeroModel, key: HeroKey, ctx: GameContext): void {
  const old = hero as HeroModel | undefined;
  hero = next; heroKey = key;
  ctx.scene.add(next.root);
  ctx.player.object = next.root;
  ctx.player.hero = key;
  rig.pivotHeight = next.metrics.cameraHeight;
  // Same place, same state: a warped frame of zero duration snaps it where the old one stood (an open glider
  // pops open again on the new model); the first frames also compile everything it will draw.
  next.prewarm = true; heroPrewarm = PREWARM_FRAMES;
  heroWarp = -1;
  const f = fillFrame(0, ctx);
  f.jumped = false; f.landed = 0; f.gliderOpened = false;
  next.update(f);
  if (old) { next.root.visible = old.root.visible; old.root.removeFromParent(); old.dispose(); }
  if (studio?.active) { next.prewarm = false; studio.pose('idle'); }
}

function setHero(key: HeroKey, ctx: GameContext): Promise<void> {
  if (!isHeroKey(key)) return Promise.reject(new Error(`Héros inconnu : « ${String(key)} » (choix : ${Object.keys(HEROES).join(', ')})`));
  // One swap at a time, in the order asked: the last call wins and nothing is installed twice.
  const run = swapping.then(async () => {
    if (key === heroKey && hero) { rememberHeroKey(key); return; }
    const next = await createHero(key, ctx);
    const previous = heroKey;
    install(next, key, ctx);
    rememberHeroKey(key);
    ctx.events.emit('player:hero', { key, previous });
  });
  swapping = run.catch(() => {});
  return run;
}

export const playerModule: GameModule = {
  async init(ctx: GameContext) {
    const world = ctx.collision as BvhCollisionWorld;
    if (!(world instanceof BvhCollisionWorld)) throw new Error('player: ctx.collision must be the BVH collision world from src/physics');

    ctrl = new PlayerController(world, ctx.level, ctx.events);
    rig = new CameraRig(world);
    effects = new PlayerEffects(ctx, world);
    studio = new Studio(ctx, () => hero);

    // Initial placement (refined in start(), once the collision world exists).
    ctrl.pos.set(...ctx.level.spawn.position); ctrl.renderPos.copy(ctrl.pos); ctrl.yaw = ctrl.renderYaw = ctx.level.spawn.yaw;
    sync(ctx);

    // ?hero=<key>, else the remembered choice, else the Mage. A hero that fails to load never blocks the game.
    let key = initialHeroKey();
    let first: HeroModel;
    try { first = await createHero(key, ctx); } catch (err) {
      if (key === DEFAULT_HERO) throw err;
      console.error(`[player] le héros « ${key} » n'a pas pu être chargé, retour au Mage`, err);
      key = DEFAULT_HERO;
      first = await createHero(key, ctx);
    }
    install(first, key, ctx);

    const p = ctx.player;
    p.lastIsland = ctrl.lastIsland;
    p.teleport = (pos, yaw) => { ctrl.teleport(pos, yaw); sync(ctx); };
    p.respawn = () => { ctrl.respawn(); sync(ctx); };
    p.heroes = HERO_LIST;
    p.setHero = (k) => setHero(k, ctx);

    (window as any).__player = {
      ctrl, rig, effects, studio, tune: TUNE, jumpSpeed: JUMP_SPEED,
      /** The hero model on stage (changes with setHero) and its key. */
      get hero() { return hero; },
      get heroKey() { return heroKey; },
      /** Compact state for test probes. */
      state: () => ({
        p: ctrl.pos.toArray().map((v) => +v.toFixed(3)), v: ctrl.vel.toArray().map((v) => +v.toFixed(3)), yaw: +ctrl.yaw.toFixed(3),
        grounded: ctrl.grounded, gliding: ctrl.gliding, inUpdraft: ctrl.inUpdraft, sliding: ctrl.sliding, dead: ctrl.dead, island: ctrl.lastIsland,
        camDist: +rig.distance.toFixed(2), collisionTris: world.triangleCount, hero: heroKey,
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
    if (studio.active) {
      // Character-sheet stage: no physics, no chase camera, no effects; the studio poses the hero itself.
      effects.hide();
      studio.update();
      heroWarp = -1;
      return;
    }
    if (dbg.paused) return;
    dbg.time += dt;
    dbg.autopilot?.(input, dbg.time);
    // Playing, or roaming after the win card was dismissed; never while the shop screen is open.
    const roaming = ctx.game.phase === 'playing' || (ctx.game.phase === 'won' && ctx.game.freeRoam);
    const enabled = p.controllable && roaming && !ctx.economy.shop.open;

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

    hero.update(fillFrame(dt, ctx));
    rig.update(dt, ctx, ctrl);
    // Too close to see anything but the inside of the hat: hide the body.
    hero.root.visible = rig.distance > 1.1 || ctx.game.phase !== 'playing';
    effects.update(dt, ctx, ctrl, hero);

    ctrl.justJumped = false; ctrl.justLanded = 0; ctrl.justOpened = false;

    // First frames: everything this module will ever draw is drawn once (see `prewarm` in effects.ts / HeroModel).
    if (effectFrames < PREWARM_FRAMES && ++effectFrames === PREWARM_FRAMES) effects.prewarm = false;
    if (heroPrewarm > 0 && --heroPrewarm === 0) hero.prewarm = false;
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
