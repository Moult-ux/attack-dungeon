/**
 * THE CONTRACT. Every module talks to the others only through these types.
 * Owned by core — module agents must not edit this file (report needed changes instead).
 */
import type * as THREE from 'three/webgpu';
import type { ChestTier, LevelData, WeaponKey, ZombieSpawn } from './level';
import type { WorldKey } from './worlds';
import type { ItemId, PowerId, SillageId, VoileId } from './catalogue';

export type { ChestTier, WeaponKey } from './level';
export type { WorldKey, WorldInfo } from './worlds';
export type { Item, ItemId, ItemKind, PowerId, SillageId, VoileId } from './catalogue';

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

  // ---- « La Nuit des Zombies » (always present; nobody reads them in the Cité)
  /** Attack button currently held (mouse left button while playing, F, gamepad X / RT, the touch « attaque » button). */
  attackHeld: boolean;
  /** True only during the frame the attack button went down. */
  attackPressed: boolean;
  /** One-shot: -1 / +1 = previous / next weapon (Q / mouse wheel / gamepad LB-RB) this frame, else 0. */
  weaponCycle: number;
  /** One-shot: weapon slot chosen this frame (keys 1–5 → 0–4, a tap on the weapon bar), else -1. */
  weaponSlot: number;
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
export type HeroKey = 'fidele' | 'mage' | 'farceur' | 'sorciere' | 'samourai' | 'poupee' | 'canonnier' | 'aile';

/** What a hero picker needs to show. Text is French (user-facing). */
export interface HeroInfo {
  key: HeroKey;
  /** Display name, e.g. « Le Mage ». */
  name: string;
  /** One line. */
  description: string;
  /** Flies with its own wings: no glider is drawn, and the interface and the sounds speak of wings. */
  wings?: boolean;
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
  /**
   * Turn the hero posed in the shop's fitting room by `radians` (a finger dragged across the 3D area of the shop
   * screen; the turn keeps a little momentum). Does nothing while the shop is closed.
   */
  spinFitting(radians: number): void;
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
/** `lost` exists only in « La Nuit des Zombies » (no heart left); `won` there means: dawn came. */
export type GamePhase = 'loading' | 'title' | 'playing' | 'won' | 'lost';

export interface GameState {
  phase: GamePhase;
  /** Ids of collected crystals. */
  collected: Set<string>;
  total: number;
  /** Seconds since 'playing' started. Does not advance while the shop screen is open (`ctx.economy.shop.open`). */
  runTime: number;
  /**
   * After the win card has been dismissed (« Admirer la vue »), the player may walk, glide, open chests and shop
   * again under the dusk sky. Set by ui/ (never reset); read by player/ (controls + chase camera come back) —
   * `phase` stays 'won'.
   */
  freeRoam: boolean;
  /** Leave the title screen and start playing. */
  start(): void;
}

// ---------------------------------------------------------------- economy: coins, chests, shop (docs/design/boutique.md)
/** Why the purse changed. */
export type CoinReason = 'chest' | 'loose' | 'finale' | 'purchase' | 'debug' | 'sync' | 'zombie';

/**
 * What the player module needs to know about the shop items, and nothing more.
 * `voile` / `sillage` are what is EQUIPPED (saved). What must be DRAWN right now is `EconomyState.look`
 * (the shop lets you try things on before buying).
 */
export interface Loadout {
  voile: VoileId;
  sillage: SillageId;
  /** Owned powers that are switched on. */
  powers: ReadonlySet<PowerId>;
  /**
   * Product of the active powers (see `PowerEffect` in catalogue.ts). The controller reads only these numbers:
   * run speed = TUNE.runSpeed × runSpeed, glide sink = TUNE.glideSink × glideSink, `airJumps` extra jumps in the air.
   * All neutral (1, 1, 0) for a new player.
   */
  mods: { runSpeed: number; glideSink: number; airJumps: number };
}

export type BuyRefusal = 'unknown' | 'owned' | 'not-for-sale' | 'coins';
export interface BuyCheck {
  ok: boolean;
  reason?: BuyRefusal;
  /** Coins still missing when `reason` is 'coins' (0 otherwise). */
  missing: number;
  price: number;
}

/** The saved document. Everything else (crystals, chests opened in this run, clock) starts afresh at every run. */
export interface SaveData {
  /** Format version. Unknown versions are ignored (the game starts from an empty save and never overwrites them blindly). */
  v: 1;
  /** Lifetime totals; the purse is `earned - spent`. */
  earned: number;
  spent: number;
  /** Item ids owned (starter items are implicit and need not be listed). */
  owned: string[];
  equipped: { voile: string; sillage: string };
  /** Owned powers the player switched off. */
  powersOff: string[];
  /** Ids of the chests found at least once (the Carnet). */
  found: string[];
}

/** The optional host store (cloud key-value document, private per person). Wired by the lead in `core/host-save.ts`. */
export interface SaveAdapter {
  /** The stored document, or null when there is none. May take long, may reject. */
  load(): Promise<object | null>;
  save(data: object): Promise<void>;
}

/**
 * The ONLY code that touches storage. Memory is authoritative and synchronous; the other layers are best-effort
 * mirrors: `session` (window.name — survives the reload of « Rejouer » even when storage is refused), `local`
 * (localStorage) and `remote` (the host adapter, never awaited by gameplay). Nothing in here may throw.
 */
export interface SaveStore {
  /** The current document (a private copy is kept: mutate nothing, call `set`). */
  get(): SaveData;
  /** Replace the document and schedule the mirrors (debounced; `urgent` = write now, e.g. after a purchase). */
  set(data: SaveData, urgent?: boolean): void;
  /** Write the mirrors now (page hide, just before a reload). */
  flush(): void;
  /** Forget everything, in every layer. */
  clear(): void;
  /** Plug the host store in. Its `load()` is merged when (if) it answers; `subscribe` listeners are then called. */
  attach(adapter: SaveAdapter): void;
  /** Called when a late layer changed the document (remote load merged). Returns the unsubscribe function. */
  subscribe(fn: (data: SaveData, source: 'remote') => void): () => void;
  /** Which layers work (for the debug hook and the test scenario). */
  readonly layers: { session: boolean; local: boolean; remote: 'none' | 'pending' | 'ready' | 'failed' };
}

/**
 * Coins, chests, items and the shop state. Created by main.ts before any module's init, so everyone can read it
 * from the first line of init(). Implemented in `src/game/economy/state.ts`. Read freely; change it only through
 * the methods (each one saves and emits the matching event).
 */
export interface EconomyState {
  // ---- purse
  /** Pièces available to spend. */
  readonly coins: number;
  /** Lifetime totals (`coins` = `earned` − `spent`). */
  readonly earned: number;
  readonly spent: number;
  /** Pièces earned since this page was loaded (the run), for the win card. */
  readonly runCoins: number;
  /**
   * Pièces already credited whose coins are still flying toward the hero. Written by game/economy only.
   * The HUD shows `coins - inFlight`, so the counter ticks up as the coins arrive.
   */
  inFlight: number;

  // ---- chests & loose coins (this run)
  /** Ids of the chests opened in THIS run (they are full again after a reload). */
  readonly opened: ReadonlySet<string>;
  /** Ids of the chests found at least once, ever (saved): the Carnet. */
  readonly found: ReadonlySet<string>;
  /** Ids of the loose coins taken in this run. */
  readonly taken: ReadonlySet<string>;
  /**
   * Nearest chest still closed, refreshed every frame by game/economy while the « Boussole à trésors » is active
   * (null otherwise, or when every chest is open). The HUD may show a distance chip from it.
   */
  compass: { id: string; distance: number; dx: number; dy: number; dz: number } | null;

  // ---- items
  readonly owned: ReadonlySet<ItemId>;
  owns(id: ItemId): boolean;
  /** Equipped cosmetics, active powers and their combined movement modifiers. */
  readonly loadout: Loadout;
  /** What must be drawn now: the item being tried on in the shop if any, else the equipped one. */
  readonly look: { voile: VoileId; sillage: SillageId };

  // ---- shop
  readonly shop: {
    /** The hero stands on the rug in front of the stall (the « Boutique » prompt is up). Written by game/economy. */
    readonly near: boolean;
    /** The shop screen is open: input is blocked by ui/, the clock is stopped, player/ poses the hero in the fitting room. */
    readonly open: boolean;
  };

  // ---- actions (every one of them is safe to call at any time and never throws)
  /** Credit (or, with a negative amount, debit) pièces. Emits `coins:changed`. */
  addCoins(amount: number, reason: CoinReason, position?: THREE.Vector3): void;
  /**
   * Open a chest: marks it opened for this run and found for ever, credits its coins (+ grants and equips its
   * `reward` the first time), emits `chest:opened`. Returns false when unknown or already open.
   */
  openChest(id: string): boolean;
  /** Take a loose coin (+1). Emits `coin:taken`. Returns false when unknown or already taken. */
  takeCoin(id: string): boolean;
  /** Could this item be bought right now? */
  canBuy(id: ItemId): BuyCheck;
  /**
   * Buy: debits the price, adds the item to `owned`, equips a cosmetic / switches a power on at once, saves urgently.
   * Emits `shop:bought` (then `loadout:changed`), or `shop:refused` when it cannot be bought.
   */
  buy(id: ItemId): BuyCheck;
  /** Wear an owned voile / sillage, or switch an owned power on. Emits `loadout:changed`. False when not owned. */
  equip(id: ItemId): boolean;
  /** Switch an owned power on or off. Emits `loadout:changed`. */
  setPower(id: PowerId, on: boolean): boolean;
  /** Try a voile / sillage on (owned or not) while the shop is open; null = stop trying. Emits `loadout:changed`. */
  preview(id: ItemId | null): void;
  /** Written by game/economy (proximity test). Emits `shop:near` when it changes. */
  setShopNear(near: boolean): void;
  /** Open the shop screen (only in phase 'playing', or 'won' with `freeRoam`; false otherwise). Emits `shop:opened`. */
  openShop(): boolean;
  /** Close it (drops any preview). Emits `shop:closed`. */
  closeShop(): void;
  /** Debug / « tout effacer »: empty purse, nothing owned, nothing found; chests of this run closed again. */
  reset(): void;
  /** The storage behind it (flush before a reload, attach the host adapter). */
  readonly save: SaveStore;
}

// ---------------------------------------------------------------- « La Nuit des Zombies » (docs/design/zombies.md)
/**
 * `sauteur` (leaps at the hero) and `geant` only come in « L'Arène du Cimetière »; `foudre` is the boss of both zombie
 * worlds (Cornéclair, src/zombies/boss/).
 */
export type ZombieKind = 'normal' | 'rapide' | 'costaud' | 'sauteur' | 'geant' | 'foudre';
/** What the boss is doing (`boss:move`): sounds and tests. */
export type BossMove = 'arrive' | 'windup' | 'claw' | 'charge' | 'circles' | 'bolt' | 'leap' | 'rage' | 'gone';
/** Difficulty of « L'Arène du Cimetière » (src/core/arena-prefs.ts). */
export type ArenaDifficulty = 'facile' | 'normal' | 'difficile';

/** Survival state of the zombie world (`ctx.zombies`; null in the Cité). Written only by src/zombies/. */
export interface ZombieGameState {
  /** Current wave, 1-based (0 before the first one starts). */
  readonly wave: number;
  /** Number of waves to survive (dawn comes after the last one); 0 = endless (« L'Arène du Cimetière »). */
  readonly waves: number;
  /** `calme`: break before the next wave (countdown running); `vague`: zombies attacking; `aube`: dawn, the night is won. */
  readonly stage: 'calme' | 'vague' | 'aube';
  /** Seconds until the next wave while `calme`, else 0. */
  readonly countdown: number;
  readonly hearts: number;
  readonly maxHearts: number;
  /** Zombies on the map now. */
  readonly alive: number;
  /** Zombies still to defeat in this wave (alive + not yet spawned). */
  readonly left: number;
  /** Zombies defeated this run. */
  readonly defeated: number;
  /** Weapons owned this run, in slot order: `poings` first, then in the order they were found. */
  readonly weapons: readonly WeaponKey[];
  /** The weapon in hand. */
  readonly weapon: WeaponKey;
  /** 0..1 readiness of the weapon in hand (1 = can strike / shoot now), for the HUD. */
  readonly ready: number;
  /** Weapon caches found this run (ids of `level.zombies.caches`). */
  readonly caches: ReadonlySet<string>;
  /** The nearest cache not found yet, for a hint arrow (null when none or all found). */
  readonly hint: { id: string; text: string; dx: number; dz: number; distance: number } | null;
  /** Take a weapon owned this run in hand. Returns false when not owned. */
  selectWeapon(key: WeaponKey): boolean;
  /** Next / previous owned weapon. */
  cycleWeapon(dir: 1 | -1): void;
  /** New night from wave 1 (full hearts, only the fists) without reloading the page; phase back to `playing`. */
  restart(): void;
  // ---- « L'Arène du Cimetière » only (null / defaults elsewhere)
  /** The boss or giant(s) on the map (both zombie worlds): name, summed hit points and their maximum, for the HUD's bar. */
  readonly boss: { hp: number; max: number; name?: string } | null;
  /** Arena difficulty (null in La Nuit des Zombies). Set it from the title screen or an end card. */
  readonly difficulty: ArenaDifficulty | null;
  /** Change the difficulty (arena only; takes effect at once when not playing, else at the next restart). */
  setDifficulty(d: ArenaDifficulty): void;
  /** Best wave reached at the current difficulty (0 = none yet; always 0 outside the arena). */
  readonly record: number;
}

/** Display data of a weapon (French). Defined in src/core/weapons.ts. */
export interface WeaponInfo {
  key: WeaponKey;
  name: string;
  description: string;
  /** `melee`: hits in front of the hero; `distance`: shoots at the nearest zombie in front. */
  kind: 'melee' | 'distance';
}

export interface GameEvents {
  'game:start': {};
  'game:win': { time: number };
  'crystal:collected': { id: string; count: number; total: number; position: THREE.Vector3 };
  /** `air` = a jump taken in the air (the « Double saut » power). */
  'player:jump': { air?: boolean };
  'player:land': { speed: number };
  'player:glide': { on: boolean };
  'player:updraft': { id: string };
  'player:fall': {};
  'player:respawn': { island: string };
  /** The hero model changed (not emitted for the first one: read `ctx.player.hero`). */
  'player:hero': { key: HeroKey; previous: HeroKey };
  'quality:changed': { tier: QualityTier };

  // ---- economy (emitted by `ctx.economy` unless noted)
  /** The purse changed. `position` = where the coins come from in the world (a chest, a loose coin), if anywhere. */
  'coins:changed': { coins: number; delta: number; reason: CoinReason; position?: THREE.Vector3 };
  /**
   * A chest was opened. `count` / `total` = chests opened in this run; `firstTime` = never found before (Carnet);
   * `reward` = the item it gave (royal chests, first time only).
   */
  'chest:opened': { id: string; tier: ChestTier; coins: number; position: THREE.Vector3; count: number; total: number; firstTime: boolean; reward?: ItemId };
  /** A loose coin was taken. */
  'coin:taken': { id: string; position: THREE.Vector3 };
  /**
   * Emitted by game/economy each time `n` flying coins reach the hero (fountain or loose coin): a « ding », a pop of
   * the counter. `left` = coins still in flight (= `economy.inFlight`).
   */
  'coin:landed': { n: number; left: number };
  /** The hero stepped onto / left the rug in front of the stall. */
  'shop:near': { near: boolean };
  'shop:opened': {};
  'shop:closed': {};
  'shop:bought': { id: ItemId; price: number; coins: number };
  'shop:refused': { id: ItemId; reason: BuyRefusal; missing: number };
  /** An item entered `owned` ('purchase' or a royal 'chest'). */
  'item:owned': { id: ItemId; source: 'purchase' | 'chest' };
  /** Equipped cosmetics, tried-on cosmetics (`look`) or active powers changed: repaint the glider, the trails, re-read `mods`. */
  'loadout:changed': { loadout: Loadout; look: { voile: VoileId; sillage: SillageId } };
  /** A saved game arrived late (host store) and was merged: purse, items and Carnet may all have changed. */
  'save:merged': { coins: number };

  // ---- « La Nuit des Zombies » (emitted by src/zombies/)
  'zombies:wave': { wave: number; waves: number; count: number };
  'zombies:cleared': { wave: number; waves: number; /** seconds of calm before the next wave, null after the last one */ next: number | null };
  'zombies:won': { defeated: number; time: number };
  /** `best`: the record before this run (arena); `newRecord`: this run beat it. */
  'zombies:lost': { wave: number; defeated: number; time: number; best?: number; newRecord?: boolean };
  // « L'Arène du Cimetière »
  /** A weapon crate starts falling from the sky. */
  'zombies:crate': { weapon: WeaponKey; position: THREE.Vector3 };
  /** A giant falls from the sky (its wave). */
  'zombies:giant': { wave: number };
  /** A giant slams the ground (`hit`: the hero was caught by the shockwave). */
  'zombie:slam': { position: THREE.Vector3; hit: boolean };
  /** The boss arrives (the last wave of the night; every tenth wave of the arena). */
  'zombies:boss': { wave: number; name: string };
  /** The boss does something; `hit`: the hero was caught (`claw`, `bolt`). */
  'boss:move': { move: BossMove; position: THREE.Vector3; hit: boolean };
  /** A barrel blows up. */
  'barrel:boom': { position: THREE.Vector3 };
  'zombie:spawn': { kind: ZombieKind; from: ZombieSpawn['kind']; position: THREE.Vector3 };
  'zombie:hit': { kind: ZombieKind; position: THREE.Vector3; weapon: WeaponKey; defeated: boolean };
  'zombie:defeated': { kind: ZombieKind; position: THREE.Vector3; defeated: number; left: number };
  'player:attack': { weapon: WeaponKey };
  'player:hurt': { hearts: number; maxHearts: number; position: THREE.Vector3 };
  'player:heal': { hearts: number; maxHearts: number; position: THREE.Vector3 };
  'weapon:found': { key: WeaponKey; cache: string; position: THREE.Vector3 };
  'weapon:switched': { key: WeaponKey };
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
  /** The world this page runs (src/core/worlds.ts). `ctx.level` is that world's level. */
  world: WorldKey;
  /** Survival state of « La Nuit des Zombies »; null in the Cité. */
  zombies: ZombieGameState | null;
  events: EventBus;
  input: InputState;
  collision: CollisionWorld;
  player: PlayerState;
  env: EnvState;
  game: GameState;
  /** Coins, chests, shop items, the saved game. */
  economy: EconomyState;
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
