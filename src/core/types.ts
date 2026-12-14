/**
 * THE CONTRACT. Every module talks to the others only through these types.
 * Owned by core — module agents must not edit this file (report needed changes instead).
 */
import type * as THREE from 'three/webgpu';
import type { LevelData } from './level';

// ---------------------------------------------------------------- quality
export type QualityTier = 'low' | 'medium' | 'high';

export interface Quality {
  tier: QualityTier;
  /** true on phones/tablets (coarse pointer). Drives touch UI. */
  isTouch: boolean;
  /** Upper bound for renderer pixel ratio. */
  maxPixelRatio: number;
  shadows: boolean;
  shadowMapSize: number;
  /** 'none' = straight render, 'basic' = cheap grading (+ cheap bloom), 'full' = everything. */
  postFX: 'none' | 'basic' | 'full';
  /** 0..1 multiplier for grass / foliage / particle counts. */
  density: number;
}

// ---------------------------------------------------------------- input
export interface InputState {
  /** Desired movement, camera-relative. x = right, y = forward. Length <= 1. */
  move: { x: number; y: number };
  /** Look delta accumulated for THIS frame, in radians. x = yaw (+ = turn right), y = pitch (+ = look up). */
  look: { x: number; y: number };
  /** Jump / glide button currently held. */
  jumpHeld: boolean;
  /** True only during the frame the jump button went down. */
  jumpPressed: boolean;
  /** Which device produced the most recent input (drives UI hints). */
  lastDevice: 'keyboard' | 'touch' | 'gamepad';
}

// ---------------------------------------------------------------- collision
export interface RayHit { point: THREE.Vector3; normal: THREE.Vector3; distance: number }

export interface CollisionWorld {
  /**
   * Register static, solid geometry (every Mesh under `root`, world transforms baked in build()).
   * Call during a module's init() only. Prefer low-poly proxy meshes over dense render meshes;
   * a proxy can be invisible (`visible = false`) — it does not need to be in the scene.
   */
  addStatic(root: THREE.Object3D): void;
  /** Called once by main.ts after every module's init(). */
  build(): void;
  /** Ray against the static world. `dir` must be normalized. */
  raycast(origin: THREE.Vector3, dir: THREE.Vector3, maxDistance: number): RayHit | null;
}

// ---------------------------------------------------------------- player
/** The playable hero models. One directory per key under `src/player/heroes/` (see `heroes/types.ts`). */
export type HeroKey = 'fidele' | 'mage';

/** What a hero picker needs to show. Text is French (user-facing). */
export interface HeroInfo {
  key: HeroKey;
  /** Display name, e.g. « Le Mage ». */
  name: string;
  /** One line. */
  description: string;
}

export interface PlayerState {
  /** Feet position (world). */
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  /** Facing, radians around Y: `object.rotation.y = yaw`, forward = (sin(yaw), 0, cos(yaw)). yaw 0 faces +Z. */
  yaw: number;
  grounded: boolean;
  gliding: boolean;
  /** Inside an updraft column this frame. */
  inUpdraft: boolean;
  /** Id of the last island the player stood on (respawn target). */
  lastIsland: string;
  /** Root object of the character (for effects / attachments). */
  object: THREE.Object3D | null;
  /** Instantly move the player (clears velocity). */
  teleport(position: THREE.Vector3, yaw?: number): void;
  /** Send the player back to the respawn point of `lastIsland`. */
  respawn(): void;
  /** When false the controller ignores input (title screen, win screen). */
  controllable: boolean;
  /** Key of the hero model currently on screen. */
  hero: HeroKey;
  /** Every playable hero, in display order. */
  heroes: readonly HeroInfo[];
  /**
   * Swap the hero model at any time (title, mid-run, mid-glide): position, velocity and state are kept.
   * The new model is lazy-loaded; the promise resolves once it is on screen (the old one stays visible until then)
   * and rejects when the key is unknown or the model fails to load (the current hero then stays).
   * The choice is remembered (localStorage, best effort). Emits `player:hero`.
   */
  setHero(key: HeroKey): Promise<void>;
  /**
   * Title screen only: while true the camera leaves its cinematic orbit and frames the hero up close (the UI's hero
   * picker sets it while it is being used). Ignored in every other phase.
   */
  showcase: boolean;
}

// ---------------------------------------------------------------- environment
export interface EnvState {
  /**
   * Mood of the sky. 0 = bright midday, ~0.7 = golden hour, 1 = dusk with lit lanterns.
   * game/ writes `timeOfDayTarget`; world/ eases `timeOfDay` toward it and applies it.
   * Everyone else only READS `timeOfDay` (e.g. lantern emissive, UI tint).
   */
  timeOfDay: number;
  timeOfDayTarget: number;
  /** Unit vector pointing FROM the scene TOWARD the sun. Written by world/. */
  sunDirection: THREE.Vector3;
  /** Horizontal wind direction (unit, xz) and strength 0..1. Written by world/, read by anything that sways. */
  wind: { x: number; z: number; strength: number };
}

// ---------------------------------------------------------------- game state & events
export type GamePhase = 'loading' | 'title' | 'playing' | 'won';

export interface GameState {
  phase: GamePhase;
  /** Ids of collected crystals. */
  collected: Set<string>;
  total: number;
  /** Seconds since 'playing' started. */
  runTime: number;
  /** Leave the title screen and start playing. */
  start(): void;
}

export interface GameEvents {
  'game:start': {};
  'game:win': { time: number };
  'crystal:collected': { id: string; count: number; total: number; position: THREE.Vector3 };
  'player:jump': {};
  'player:land': { speed: number };
  'player:glide': { on: boolean };
  'player:updraft': { id: string };
  'player:fall': {};
  'player:respawn': { island: string };
  /** The hero model changed (not emitted for the first one: read `ctx.player.hero`). */
  'player:hero': { key: HeroKey; previous: HeroKey };
  'quality:changed': { tier: QualityTier };
}

export interface EventBus {
  on<K extends keyof GameEvents>(type: K, fn: (e: GameEvents[K]) => void): () => void;
  emit<K extends keyof GameEvents>(type: K, e: GameEvents[K]): void;
}

// ---------------------------------------------------------------- assets
export interface Assets {
  /** Resolve a path under public/assets/ to a URL that works from any base path. */
  url(path: string): string;
  /** Load (and cache) a glTF/GLB under public/assets/. Returns the shared original: clone before adding to the scene. */
  gltf(path: string): Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>;
  texture(path: string): Promise<THREE.Texture>;
}

// ---------------------------------------------------------------- render
export interface RenderBundle {
  renderer: THREE.WebGPURenderer;
  backend: 'webgpu' | 'webgl2';
  /** Render one frame (post-processing included). */
  render(): void;
  /** Call on resize / quality change. */
  resize(): void;
  /** Optional read-only probes for tests and `__game.info()`. */
  debug?: { pixelRatio(): number; fps(): number; postFX(): Quality['postFX'] };
}

// ---------------------------------------------------------------- context
export interface GameContext {
  canvas: HTMLCanvasElement;
  /** DOM root for all HTML UI (covers the screen, pointer-events: none by default). */
  uiRoot: HTMLElement;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  render: RenderBundle;
  quality: Quality;
  assets: Assets;
  level: LevelData;
  events: EventBus;
  input: InputState;
  collision: CollisionWorld;
  player: PlayerState;
  env: EnvState;
  game: GameState;
  /** Seconds since boot (advances every frame, also on the title screen). */
  elapsed: number;
  /** Debug/screenshot camera. When set, main.ts overrides the camera after all updates. */
  cameraOverride: { position: THREE.Vector3; target: THREE.Vector3 } | null;
}

/**
 * A module. main.ts calls init() of every module in order (awaited), then collision.build(),
 * then update(dt) every frame in the same order: input, game, player, world, city, ui, audio.
 */
export interface GameModule {
  init(ctx: GameContext): Promise<void> | void;
  update?(dt: number, ctx: GameContext): void;
  /** Called after ALL modules' init and collision.build(). */
  start?(ctx: GameContext): void;
}
