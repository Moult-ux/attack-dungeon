/**
 * THE HERO CONTRACT. A hero is the *visual* character only: model, materials, animation, the glider it carries.
 * Physics (capsule 1.75 m × Ø 0.76 m, speeds, jump), camera, dust / trails / blob shadow and input are shared by
 * every hero and live in `src/player/*`; they talk to a hero exclusively through this file.
 *
 * One directory per hero, `src/player/heroes/<key>/`:
 *   meta.ts    `export const meta: HeroInfo`  — key, French name, one-line French description (tiny, always loaded)
 *   index.ts   `export async function createHero(ctx: GameContext): Promise<HeroModel>`  — lazy-loaded (own chunk)
 * Runtime assets of a hero go under `public/assets/characters/` (load them with `ctx.assets`).
 *
 * Frames and units: metres, seconds, radians, Y up. The hero's local frame has its ORIGIN AT THE FEET, +Z forward
 * (where the face looks), +X to the character's LEFT, +Y up. `yaw` 0 faces world +Z (`root.rotation.y = yaw`).
 *
 * Shared helpers any hero may import (none of them pulls another hero in), all in `./shared/`:
 *   rig.ts             HeroRig — root placement, lean & bank, squash & stretch, step smoothing, glider mount, anchors
 *   glider.ts          the procedural wing (HeroRig creates and drives one)
 *   clips.ts           ClipMachine (state machine for glTF clips) and buildGlideClip
 *   adventurer-rig.ts  loadAdventurerRig — the KayKit skeleton + clips, with or without the Mage's mesh
 *   materials.ts       createRimLight, createHeroMaterial (soft PBR + sky-coloured rim)
 *   dispose.ts         disposeObject
 * `../mage/index.ts` is the reference implementation (90 lines).
 *
 * Budget and look: a hero is ONE to a few draw calls (merge parts, share materials; every shadow caster is drawn
 * twice) and ≲ 8 k triangles (Mage: 1 skinned mesh, 4.5 k; the glider adds 1 call, 1.3 k). Meshes cast and receive
 * shadows. Soft stylised PBR through node materials (TSL), no pure black, lit colours below 1.0, glows ≥ 2.
 * It must look right on WebGL2 and WebGPU, at timeOfDay 0, 0.7 and 1, from the chase camera 6.6 m behind.
 *
 * Who calls what:
 *   createHero(ctx)   once per installation (boot, and every `ctx.player.setHero(key)`); may await assets.
 *   root              the player module adds it to the scene, toggles `root.visible`, and removes it before dispose().
 *   update(frame)     once per rendered frame by the player module, AFTER the physics step and BEFORE the camera and
 *                     the effects; also by the studio (tools/hero-sheet.mjs) with synthetic frames. Never while paused.
 *   getAnchor()       by the effects, right after update() of the same frame.
 *   dispose()         once, after the root has left the scene.
 */
import type * as THREE from 'three/webgpu';
import type { GameContext, HeroInfo, HeroKey, WeaponKey } from '../../core/types';

export type { HeroInfo, HeroKey, WeaponKey };

/**
 * Everything a hero may react to, for ONE frame. The same object is reused every frame: read it, never keep it
 * (copy the vectors if you need last frame's values). All fields are filled by the caller.
 */
export interface HeroFrame {
  /** Frame time, seconds, already clamped to ≤ 1/20. Can be 0 (installation, studio turn): then only re-place the root. */
  dt: number;
  /** Monotonic clock, seconds (`ctx.elapsed`; frozen while paused): the phase for idle sways, breathing, blinking. */
  time: number;
  /** Feet position, world space, render-interpolated. */
  position: THREE.Vector3;
  /** Facing: `root.rotation.y = yaw`, forward = (sin yaw, 0, cos yaw). */
  yaw: number;
  /** World velocity, m/s. `velocity.y` is the vertical speed: jump take-off +11.5, free fall down to −36, glide ≈ −2.2. */
  velocity: THREE.Vector3;
  /** Horizontal speed, m/s: 0 standing, ≈ 2–3 walking, 7 running (`HERO_SPEED.run`), up to 12 gliding (`HERO_SPEED.glide`). */
  speed: number;
  grounded: boolean;
  /** Seconds since the feet left the ground (0 on the ground). Below ≈ 0.1 s it is usually a bump, not a fall. */
  airTime: number;
  /** The glider is (being) open. */
  gliding: boolean;
  /** Inside a rising column of air (always `gliding` too): the hero hovers, almost no forward speed. */
  inUpdraft: boolean;
  /** Heading change while gliding, rad/s, + = turning toward the character's left. Drives the bank. 0 otherwise. */
  turnRate: number;
  /** Sliding down rock too steep to stand on (airborne-like). */
  sliding: boolean;
  /** Fell into the clouds: about to be respawned (the screen fades). */
  dead: boolean;
  /** One-shot: the feet left the ground by a jump this frame. */
  jumped: boolean;
  /** One-shot: touched down this frame, value = impact speed in m/s (0 = no landing; a hop ≈ 6, a jump ≈ 14, max 36). */
  landed: number;
  /** One-shot: the glider started to open this frame. */
  gliderOpened: boolean;
  /**
   * One-shot: the player was moved discontinuously (spawn, teleport, respawn, hero just installed, studio reset).
   * Snap every smoothing (lean, bank, offsets, yaw rate) and restart the animation cycles from their beginning:
   * after a warped frame the look must depend only on the frames that follow (the character sheet relies on it).
   */
  warped: boolean;
  /** The game is won: celebrate while standing still (`speed` < 0.6), run normally otherwise. */
  cheering: boolean;
  /** Sky mood 0 = bright midday · 0.7 = golden hour · 1 = dusk. Rim light, glow, emissive eyes… must look right at all three. */
  timeOfDay: number;
  /**
   * « La Nuit des Zombies » only (always null in the Cité): the weapon in hand. `poings` = bare fists (nothing drawn);
   * the other weapons are drawn by the player module in `weaponMount` — the hero only adapts its pose (hold the weapon
   * up, the right arm swings less while running).
   */
  weapon: WeaponKey | null;
  /**
   * One-shot: an attack starts this frame with `weapon` — play the strike for about `ATTACK_TIME[weapon]` seconds:
   * `poings` a punch (alternate the fists), `epee` a quick slash across the front, `hache` a big two-handed swing held
   * out to the side (the player module spins the whole hero round once through `yaw`), `arbalete` arm raised straight
   * ahead + recoil, `baton` a forward thrust of the staff (a cast). A new attack may start before the last one ended.
   */
  attack: boolean;
}

/** How long each attack pose lasts (s); the zombies module lands the blow at about 40 % of it. */
export const ATTACK_TIME: Readonly<Record<WeaponKey, number>> = { poings: 0.3, epee: 0.32, hache: 0.5, arbalete: 0.28, baton: 0.42 };

/** Controller speeds heroes can calibrate their cycles against (m/s). */
export const HERO_SPEED = { walk: 2.6, run: 7, glide: 12, jump: 11.5, glideSink: 2.2 } as const;

/** Points on the hero, world space, valid right after `update()` of the same frame. */
export type HeroAnchor =
  /** Centre of the head. */
  | 'head'
  /** Palms. While gliding they hold the two grips of the glider. */
  | 'handL' | 'handR'
  /** Ankles / soles. Running dust is born under the lower one. */
  | 'footL' | 'footR'
  /** Tips of the open wing: the ribbon trails stream from them while gliding fast. */
  | 'wingTipL' | 'wingTipR';

export interface HeroMetrics {
  /** Feet to the very top (hair, hat) when standing, metres. The capsule is 1.75 m: stay between ≈ 1.1 and 2.2. */
  height: number;
  /**
   * Height above the feet the chase camera pivots around: about the eyes (Mage: 1.55). The camera aims a little
   * above it, 6.6 m behind (8.6 m while gliding).
   */
  cameraHeight: number;
  /** Half-width of the idle silhouette (shoulders, elbows, hat brim), metres. Informative (sheet framing fallback). */
  radius: number;
}

/** The poses of the character sheet (tools/hero-sheet.mjs). */
export type HeroPose = 'idle' | 'run' | 'jump' | 'fall' | 'glide' | 'cheer';

export interface HeroModel {
  /**
   * Root object; its origin is the feet. `update()` places it: `root.position` = `frame.position` (plus any visual
   * offset of yours) and `root.rotation.y` = `frame.yaw`. Everything the hero draws lives under it, glider included.
   * Name your meshes `hero…` / `glider…` so `__game.breakdown()` attributes their triangles.
   */
  readonly root: THREE.Object3D;
  readonly metrics: HeroMetrics;
  /** Advance animation, lean, squash & stretch, the glider, the response to the time of day. No allocation in here. */
  update(frame: HeroFrame): void;
  /** Fills and returns `out`. Must not allocate. */
  getAnchor(anchor: HeroAnchor, out: THREE.Vector3): THREE.Vector3;
  /**
   * « La Nuit des Zombies »: an empty bound to the RIGHT hand, where the player module hangs the weapon in hand. Its
   * frame is the one of KayKit's `handslot` bones, which the weapon models (public/assets/zombies.glb) are authored
   * for: origin in the fist, +Y along the grip toward the blade (out of the thumb side of the fist), +Z toward the
   * front of a crossbow (along the fingers), 1 unit = what suits the hero (Le Fidèle: ≈ 0.55 m, the Mage: 0.78 × 0.82).
   * Optional: a hero without one simply shows no weapon.
   */
  readonly weaponMount?: THREE.Object3D;
  /** True for a hero that floats instead of walking (the ghosts): no dust kicked up by its steps. */
  readonly floating?: boolean;
  /** True for a hero whose hands stay free in flight (own wings): the weapon in hand stays drawn while gliding. */
  readonly handsFree?: boolean;
  /** 0 = glider folded (hidden) … 1 = fully open; may overshoot 1 while it pops. Trails only stream above 0.8. */
  readonly gliderAmount: number;
  /**
   * Set to true by the player module for the first frames after installation, then to false: while true, draw
   * everything you will ever draw (e.g. the folded glider collapsed to a point) so that pipelines and GPU buffers
   * are created now instead of hitching at the first glide.
   */
  prewarm: boolean;
  /**
   * Free what THIS instance created: its materials, procedural geometries, generated textures, skeletons, mixers.
   * Do NOT dispose what `ctx.assets` returned (glTF geometries and textures are cached and shared with the next
   * instance). After dispose() the object is never used again.
   */
  dispose(): void;
  /**
   * Optional, character sheet only: how many seconds of the pose are simulated before the picture is taken
   * (defaults: idle 1, run 0.7, jump 0.16, fall 0.7, glide 1.4, cheer 0.9). Tune `run` to land mid-stride.
   */
  readonly sheet?: Partial<Record<HeroPose, number>>;
}

/** Shape of `src/player/heroes/<key>/index.ts`. */
export interface HeroModule {
  createHero(ctx: GameContext): Promise<HeroModel>;
}
