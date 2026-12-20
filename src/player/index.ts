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
 * Shop items (docs/design/boutique.md), the same for every hero through shared code only: the glider wears
 * `economy.look.voile` (`setGliderSkin`, heroes/shared/glider.ts), the ribbons and sparkles `economy.look.sillage`
 * (`effects.setTrailStyle`), the controller reads `economy.loadout.mods` live. While `economy.shop.open` the hero
 * hovers in the fitting room (`level.shop.fitting`, glider open, slowly turning, ribbons streaming in the wind) and
 * the camera frames it (`level.shop.camera`); closing folds the wing and gives the chase camera back.
 *
 * Debug: `window.__player` exposes the controller, the rig, the hero, the studio and a few probes for automated tests.
 */
import * as THREE from 'three/webgpu';
import type { GameContext, GameModule, HeroKey } from '../core/types';
import { isZombieWorld } from '../core/worlds';
import { BvhCollisionWorld } from '../physics';
import { CameraRig } from './camera';
import { itemById, sillageById, voileById, type Item } from '../core/catalogue';
import { type ControlInput, PlayerController } from './controller';
import { PlayerEffects } from './effects';
import { DEFAULT_HERO, HEROES, HERO_LIST, initialHeroKey, isHeroKey, rememberHeroKey } from './heroes';
import { setGliderSkin, setGliderTimeOfDay } from './heroes/shared/glider';
import type { HeroFrame, HeroModel } from './heroes/types';
import { Studio } from './studio';
import { JUMP_SPEED, TUNE } from './tuning';
import { ATTACK_TIME } from './heroes/types';
import { combat } from './combat';
import { WeaponInHand } from './weapon';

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

// ---------------------------------------------------------------- « La Nuit des Zombies » (no-ops in the Cité)
let weaponHand: WeaponInHand | null = null;
/** `player:attack` seen since the last hero frame. */
let attackLatch = false;
/** Seconds into the axe's spinning strike (-1 = not spinning): the drawn hero turns round once. */
let spinT = -1;

// ---------------------------------------------------------------- fitting room (shop screen open)
/** Hover height above the rug and how long the hero takes to rise into the pose / settle back. */
const FIT_HOVER = 0.6, FIT_RISE = 0.85, FIT_DROP = 0.32;
/** 0 = playing … 1 = posed in the fitting room. */
let fitK = 0;
let fitting = false;
let fitOpenedSent = false;
const fitFrom = new THREE.Vector3();
let fitFromYaw = 0;
const fitDest = new THREE.Vector3();
/** Where the hero is drawn this frame (the controller's position outside the shop). */
const drawPos = new THREE.Vector3();
let drawYaw = 0;
/** Turntable: angle around `shop.fitting.yaw`, and a spin velocity the shop UI may push (`spinFittingRoom`). */
let fitSpin = 0;
let fitSpinVel = 0;
let fitPrevYaw = 0;
const fitWind = new THREE.Vector3();
const smooth01 = (t: number) => t * t * (3 - 2 * t);

/**
 * Spin the hero in the fitting room by `radians` (the shop UI calls it while a finger drags across the 3D area;
 * the turn keeps a little momentum). Does nothing outside the shop.
 */
export function spinFittingRoom(radians: number): void {
  if (!fitting) return;
  fitSpin += radians;
  fitSpinVel = THREE.MathUtils.clamp(fitSpinVel * 0.5 + radians * 20, -4, 4);
}

/** Paper colours of an item, for the confetti of a purchase. */
function itemColours(item: Item): number[] {
  switch (item.kind) {
    case 'voile': { const g = item.palette.gores; return [g[0], g[1], g[2], g[3], item.palette.band, item.palette.caps]; }
    case 'sillage': {
      if (item.style.rainbow) return [0xff4d4d, 0xffa33a, 0xffe04a, 0x5fd35f, 0x4aa8ff, 0xa66bff];
      const c = new THREE.Color(), out: number[] = [];
      for (const v of [item.style.head, item.style.tail, item.style.sparkle?.color, item.style.sparkle?.alt]) {
        if (!v) continue;
        const m = Math.max(v[0], v[1], v[2], 1e-3);
        out.push(c.setRGB(v[0] / m, v[1] / m, v[2] / m, THREE.LinearSRGBColorSpace).getHex());
      }
      return out.concat(0xfff3d6);
    }
    case 'pouvoir': return [0xf7c23c, 0xfff3d6, 0x35e0c8, 0xf2b632];
    default: return [0xe8503f, 0xf7c23c, 0x58b85a, 0x2f8fe6, 0xff58d0];
  }
}

const frame: HeroFrame = {
  dt: 0, time: 0, position: new THREE.Vector3(), yaw: 0, velocity: new THREE.Vector3(), speed: 0,
  grounded: false, airTime: 0, gliding: false, inUpdraft: false, turnRate: 0, sliding: false, dead: false,
  jumped: false, landed: 0, gliderOpened: false, warped: false, cheering: false, timeOfDay: 0, weapon: null, attack: false,
};

/** Controller state → the frame handed to the hero. */
function fillFrame(dt: number, ctx: GameContext): HeroFrame {
  const f = frame;
  f.dt = dt; f.time = ctx.elapsed;
  f.position.copy(drawPos); f.yaw = drawYaw;
  f.velocity.copy(ctrl.vel); f.speed = Math.hypot(ctrl.vel.x, ctrl.vel.z);
  f.grounded = ctrl.grounded; f.airTime = ctrl.airTime;
  f.gliding = ctrl.gliding; f.inUpdraft = ctrl.inUpdraft; f.turnRate = ctrl.turnRate;
  f.sliding = ctrl.sliding; f.dead = ctrl.dead;
  f.jumped = ctrl.justJumped; f.landed = ctrl.justLanded; f.gliderOpened = ctrl.justOpened;
  f.warped = ctrl.warpCount !== heroWarp;
  heroWarp = ctrl.warpCount;
  f.cheering = ctx.game.phase === 'won' && !ctx.game.freeRoam;
  f.timeOfDay = ctx.env.timeOfDay;
  f.weapon = ctx.zombies ? ctx.zombies.weapon : null;
  f.attack = attackLatch;
  attackLatch = false;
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
  rig.heroHeight = next.metrics.height;
  // Same place, same state: a warped frame of zero duration snaps it where the old one stood (an open glider
  // pops open again on the new model); the first frames also compile everything it will draw.
  next.prewarm = true; heroPrewarm = PREWARM_FRAMES;
  heroWarp = -1;
  const f = fillFrame(0, ctx);
  f.jumped = false; f.landed = 0; f.gliderOpened = false;
  next.update(f);
  if (old) { weaponHand?.detach(); next.root.visible = old.root.visible; old.root.removeFromParent(); old.dispose(); }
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
    // Powers bought in the shop: the economy mutates this object in place, the controller reads it every step.
    ctrl.mods = ctx.economy.loadout.mods;
    rig = new CameraRig(world);
    effects = new PlayerEffects(ctx, world);
    studio = new Studio(ctx, () => hero);
    weaponHand = new WeaponInHand(ctx);

    // Initial placement (refined in start(), once the collision world exists).
    ctrl.pos.set(...ctx.level.spawn.position); ctrl.renderPos.copy(ctrl.pos); ctrl.yaw = ctrl.renderYaw = ctx.level.spawn.yaw;
    sync(ctx);
    drawPos.copy(ctrl.renderPos); drawYaw = ctrl.renderYaw;

    // ---- shop items: what is worn now (from the save), then every change (try-on, purchase, royal chest)
    let booted = false;
    const applyLook = () => {
      const look = ctx.economy.look;
      const voile = voileById(look.voile), sillage = sillageById(look.sillage);
      if (voile) setGliderSkin(voile.palette);
      if (sillage && sillage.style !== effects.trailStyle) {
        effects.setTrailStyle(sillage.style);
        if (booted && hero) effects.showOff(hero, sillage.style, drawPos);
      }
      effects.windBoots = ctx.economy.loadout.powers.has('bottes');
    };
    applyLook();
    booted = true;
    ctx.events.on('loadout:changed', applyLook);
    ctx.events.on('shop:bought', (e) => {
      const item = itemById(e.id);
      if (item) effects.confetti(drawPos, itemColours(item));
    });
    // A new hero: its glider was built in the current skin already; the ribbons restart from its wing tips.
    ctx.events.on('player:hero', () => effects.resetTrails());

    // ?hero=<key>, else the remembered choice, else Le Fidèle. A hero that fails to load never blocks the game.
    let key = initialHeroKey();
    let first: HeroModel;
    try { first = await createHero(key, ctx); } catch (err) {
      if (key === DEFAULT_HERO) throw err;
      console.error(`[player] le héros « ${key} » n'a pas pu être chargé, retour au héros par défaut`, err);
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
    p.spinFitting = spinFittingRoom;

    // ---- « La Nuit des Zombies »: what src/zombies may do to the body (see combat.ts)
    if (isZombieWorld(ctx.world)) {
      ctx.events.on('player:attack', (e) => { attackLatch = true; if (e.weapon === 'hache') spinT = 0; });
      combat.face = (yaw) => { if (!ctrl.gliding && !ctrl.dead) ctrl.yaw = yaw; };
      combat.knock = (dx, dz, speed, hop) => {
        if (ctrl.dead) return;
        const l = Math.hypot(dx, dz) || 1;
        ctrl.vel.x = (dx / l) * speed; ctrl.vel.z = (dz / l) * speed;
        if (hop > 0 && !ctrl.gliding) { ctrl.vel.y = Math.max(ctrl.vel.y, hop); ctrl.grounded = false; }
      };
      combat.hand = (out) => hero.getAnchor('handR', out);
    }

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
      /** Turn the hero in the fitting room (same as the shop UI's drag). */
      spinFittingRoom,
      /** 0 playing … 1 posed in the fitting room. */
      get fitting() { return fitK; },
      /** Turntable angle in the fitting room (radians around `shop.fitting.yaw`). */
      get fitSpin() { return fitSpin; },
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
    setGliderTimeOfDay(ctx.env.timeOfDay);
    if (studio.active) {
      // Character-sheet stage: no physics, no chase camera, no effects; the studio poses the hero itself.
      effects.hide();
      weaponHand?.update(hero, null);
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

    const f = fillFrame(dt, ctx);
    fittingRoom(dt, ctx, f);
    if (spinT >= 0) {
      // the axe: one full turn, quick in the middle (the drawn hero only; the body keeps its heading)
      spinT += dt;
      const u = spinT / ATTACK_TIME.hache;
      if (u >= 1) spinT = -1; else f.yaw += Math.PI * 2 * smooth01(Math.min(1, u * 1.25));
    }
    hero.update(f);
    weaponHand?.update(hero, f.weapon);
    rig.update(dt, ctx, ctrl);
    // Too close to see anything but the inside of the hat: hide the body.
    hero.root.visible = (rig.distance > 1.1 || ctx.game.phase !== 'playing' || fitK > 0)
      && !(combat.blink && Math.floor(ctx.elapsed * 14) % 3 === 0);
    effects.airJump = ctrl.justAirJumped;
    effects.fittingWind = fitting && fitK > 0.6 ? fitWind : null;
    effects.update(dt, ctx, ctrl, hero, drawPos);

    ctrl.justJumped = false; ctrl.justAirJumped = false; ctrl.justLanded = 0; ctrl.justOpened = false;

    // First frames: everything this module will ever draw is drawn once (see `prewarm` in effects.ts / HeroModel).
    if (effectFrames < PREWARM_FRAMES && ++effectFrames === PREWARM_FRAMES) effects.prewarm = false;
    if (heroPrewarm > 0 && --heroPrewarm === 0) hero.prewarm = false;
  },
};

/**
 * The fitting room of the shop. Opening: the body is put on the rug centre (`ctrl.place`, no warp), the drawn hero
 * hops up to hover `FIT_HOVER` above it, opens the glider and turns slowly (faster when showing its back), while
 * `drawPos` / `drawYaw` and the frame handed to the hero are overridden. Closing: the wing folds at once, the hero
 * settles back onto the rug facing where it last looked, a small landing, and the controller takes over again.
 */
function fittingRoom(dt: number, ctx: GameContext, f: HeroFrame): void {
  const open = ctx.economy.shop.open;
  const shop = ctx.level.shop;
  if (open && !fitting) {
    fitting = true; fitOpenedSent = false;
    fitDest.set(shop.fitting.position[0], shop.fitting.position[1], shop.fitting.position[2]);
    // From where the hero stands (it is on the rug, ≤ 2.4 m away). Opened from afar (debug): appear there.
    if (fitK === 0) { fitFrom.copy(ctrl.renderPos); fitFromYaw = ctrl.renderYaw; }
    else { fitFrom.copy(drawPos); fitFromYaw = drawYaw; }
    if (fitFrom.distanceTo(fitDest) > 8) {
      ctrl.teleport(fitDest.clone().setY(fitDest.y + 0.05), shop.fitting.yaw);
      fitFrom.copy(ctrl.renderPos); fitFromYaw = shop.fitting.yaw;
    } else ctrl.place(fitDest.clone().setY(fitDest.y + 0.3), ctrl.yaw);
    sync(ctx);
    // A three-quarter view to start with, turned toward where the hero was already looking.
    fitSpin = THREE.MathUtils.clamp(controllerWrap(fitFromYaw - shop.fitting.yaw), -0.7, 0.7);
    fitSpinVel = 0;
    fitPrevYaw = shop.fitting.yaw + fitSpin;
    f.jumped = true;
  } else if (!open && fitting) {
    fitting = false;
    // Hand the body back where the hero stands, facing where it looked last.
    ctrl.place(ctrl.pos, drawYaw);
    sync(ctx);
  }

  if (fitting) fitK = Math.min(1, fitK + dt / FIT_RISE);
  else if (fitK > 0) {
    fitK = Math.max(0, fitK - dt / FIT_DROP);
    if (fitK === 0) { f.landed = 3.5; f.position.copy(ctrl.renderPos); f.yaw = ctrl.renderYaw; drawPos.copy(ctrl.renderPos); drawYaw = ctrl.renderYaw; return; }
  }
  if (fitK === 0) return; // drawPos follows the controller (sync)

  // ---- turntable (slow when facing the camera, a little quicker while showing the back) + momentum from drags
  const t = ctx.elapsed;
  if (fitting) {
    const facing = Math.cos(fitSpin);
    const auto = 0.2 + 0.42 * (1 - facing) * 0.5;
    fitSpinVel *= Math.exp(-2.5 * dt);
    fitSpin = controllerWrap(fitSpin + (auto + fitSpinVel) * dt);
  }
  const poseYaw = shop.fitting.yaw + fitSpin;
  const hover = fitDest.y + FIT_HOVER + Math.sin(t * 1.7) * 0.07;
  const e = smooth01(fitK);
  if (fitting) {
    // Rise from where the hero stood, with a small arc.
    drawPos.lerpVectors(fitFrom, fitDest, e);
    drawPos.y = THREE.MathUtils.lerp(fitFrom.y, hover, e) + Math.sin(Math.PI * e) * 0.35;
    drawYaw = fitFromYaw + controllerWrap(poseYaw - fitFromYaw) * e;
  } else {
    // Settle back onto the rug.
    drawPos.copy(ctrl.renderPos);
    drawPos.y = THREE.MathUtils.lerp(ctrl.renderPos.y, hover, e);
    drawYaw = ctrl.renderYaw;
  }
  const yawRate = dt > 0 ? controllerWrap(drawYaw - fitPrevYaw) / dt : 0;
  fitPrevYaw = drawYaw;
  // Behind the hero, a little down: the wind of the pose.
  fitWind.set(-Math.sin(drawYaw) * 6.5, -1.3, -Math.cos(drawYaw) * 6.5);

  f.position.copy(drawPos); f.yaw = drawYaw;
  f.velocity.set(0, fitting ? 0.2 : -2, 0); f.speed = 0;
  f.grounded = false; f.airTime = 1; f.sliding = false;
  const wing = fitting && fitK > 0.18;
  f.gliding = wing; f.inUpdraft = wing;
  f.turnRate = THREE.MathUtils.clamp(yawRate, -1.5, 1.5);
  if (wing && !fitOpenedSent) { f.gliderOpened = true; fitOpenedSent = true; }
  f.cheering = false;
}

const controllerWrap = (a: number) => a - Math.PI * 2 * Math.floor((a + Math.PI) / (Math.PI * 2));

function sync(ctx: GameContext): void {
  const p = ctx.player;
  if (fitK === 0) { drawPos.copy(ctrl.renderPos); drawYaw = ctrl.renderYaw; }
  p.position.copy(ctrl.renderPos);
  p.velocity.copy(ctrl.vel);
  p.yaw = ctrl.renderYaw;
  p.grounded = ctrl.grounded;
  p.gliding = ctrl.gliding;
  p.inUpdraft = ctrl.inUpdraft;
  p.lastIsland = ctrl.lastIsland;
}
