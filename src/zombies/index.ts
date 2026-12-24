/**
 * « La Nuit des Zombies » — the rules of the zombie world: waves, zombies, hidden weapons, hearts, dawn.
 * Runs in the slot of `game/` when `ctx.world === 'zombies'` (see main.ts). Writes `ctx.zombies` (ZombieGameState),
 * `ctx.game.phase` (`playing` → `lost` / `won`), `ctx.env.timeOfDayTarget` (1 = deep night at the start → one step
 * toward 0 after each wave → 0 = sunrise), `ctx.player.controllable` (false under the lost / won cards).
 * Design: docs/design/zombies.md.
 *
 *   tuning.ts  every number (waves, kinds, weapons)      horde.ts  the zombies: spawning, chasing, falling, popping
 *   look.ts    how they look (2 draw calls for all)       nav.ts    islands + bridges graph
 *   arms.ts    strikes, bolts, fireballs, auto-aim        props.ts  weapon racks and heart potions
 *   fx.ts      pooled sparks, smoke, glows, swooshes, coins
 *   boss/      Cornéclair, the boss of both worlds (last wave of the night, every tenth wave of the arena)
 * The hero's side (weapon in hand, strike poses, knock-back, blinking) is src/player (combat.ts, weapon.ts); sounds
 * are src/audio (events + `zsfx`).
 *
 * Input (ctx.input, written by src/input): `attackPressed` / `attackHeld` (holding repeats at the weapon's cadence;
 * a press a little early is remembered for 0.15 s), `weaponCycle` (±1 = next / previous owned weapon),
 * `weaponSlot` (0–4 = an index into `ctx.zombies.weapons`, i.e. the slots of the HUD's weapon bar: the fists, then the
 * weapons in the order they were found — ignored when that slot is still empty).
 *
 * Debug / tests — `window.__zombies`:
 *   state()               compact JSON of the night (wave, stage, countdown, hearts, alive, left, defeated, weapons…)
 *   list()                the zombies on the map: [{ kind, mode, hp, p: [x, y, z] }]
 *   spawn(kind = 'normal', near?: [x, z] | true, quick = true)
 *                         one zombie at the spawn point nearest to `near` (true = nearest to the hero), else a
 *                         random spawn point; `quick` skips the coming-out animation. Returns its slot or -1.
 *   spawnAt(kind, x, z, yaw?, from = 'tombe', quick = true)   one zombie at an exact place
 *   horde(n, radius = 7, kinds?)   n zombies in a ring around the hero (quick), facing it
 *   killAll()             defeats every zombie on the map (they pop, coins are paid)
 *   give(weapon | 'all')  owns a weapon (as if its rack was found, without going there) and takes it in hand
 *   setWave(n)            jumps to the calm before wave n (1…5)
 *   skipCalm()            the next wave starts now
 *   finishWave()          the current wave is over at once: everyone on the map pops, nobody else comes
 *   hurt(n = 1) / heal(n = 1)
 *   freeze(on = true)     walkers stand still, arms out, harmless (screenshots); spawning pauses too;
 *                         knock-backs, spawn and defeat animations still play
 *   noSpawn(on = true)    the waves send nobody (tests that place their own zombies)
 *   invincible(on = true) the hero cannot be hurt by zombies
 *   attack()              one attack with the weapon in hand (same path as the attack button)
 *   events                every zombie-world event seen so far: [time, type, short detail]
 *   boss                  the boss (boss/index.ts): `.z`, `.act`, `.only` = 'claw' | 'bolt' | 'leap' | 'none' | null; to place
 *                         him: spawnAt('foudre', x, z, yaw, 'foudre', quick)
 *   engine / ctx          the horde simulation and the game context (tests)
 */
import * as THREE from 'three/webgpu';
import type { ArenaDifficulty, GameContext, GameModule, WeaponKey, ZombieGameState, ZombieKind } from '../core/types';
import { getDifficulty, getRecord, setDifficulty as storeDifficulty, submitRecord } from '../core/arena-prefs';
import type { ZombieSpawn } from '../core/level';
import { WEAPONS } from '../core/weapons';
import { Circles, Pillars } from '../game/auras';
import { createUpdrafts } from '../game/updrafts';
import { zsfx } from '../audio';
import { combat } from '../player/combat';
import { loadWeaponModels, type WeaponModels } from '../player/weapon';
import { Arsenal } from './arms';
import { Barrels } from './barrels';
import { Boss } from './boss';
import { ZombieFx } from './fx';
import { Horde, type HeroInfo, type Zombie } from './horde';
import { ZombieLook } from './look';
import { Props } from './props';
import { ARENA, BOSS, DIFFICULTY, KINDS, NIGHT, WAVES, WEAPON_TUNING, arenaWave, bossHp, giantHp, type WaveSpec } from './tuning';

const KIND_INDEX: Record<ZombieKind, number> = { normal: 0, rapide: 1, costaud: 2, sauteur: 1, geant: 2, foudre: 2 };
const RIM_NIGHT = new THREE.Color(0.5, 0.62, 1.0), RIM_DAWN = new THREE.Color(1.0, 0.68, 0.5);

let ctxRef: GameContext;
let look: ZombieLook;
let fx: ZombieFx;
let horde: Horde;
let arsenal: Arsenal;
let props: Props;
let barrels: Barrels;
let boss: Boss;
let models: WeaponModels | null = null;

// ---------------------------------------------------------------- the two modes
/** « L'Arène du Cimetière »: endless waves, giants, crates, barrels, difficulty and record (docs/design/arene.md). */
let arena = false;
let difficulty: ArenaDifficulty = 'normal';
/** What differs between La Nuit des Zombies and the arena. `waves` 0 = endless. */
const R = { waves: NIGHT.waves as number, maxHearts: NIGHT.maxHearts as number, firstCalm: NIGHT.firstCalm as number, calm: NIGHT.calm as number };
function configure(): void {
  if (boss) boss.extraSpots = BOSS.bolt.extra[arena ? difficulty : 'normal'];
  if (!arena) return;
  R.waves = 0; R.firstCalm = ARENA.firstCalm; R.calm = ARENA.calm;
  R.maxHearts = DIFFICULTY[difficulty].hearts;
}

// ---------------------------------------------------------------- the night
const S = {
  wave: 0,
  stage: 'calme' as ZombieGameState['stage'],
  countdown: NIGHT.firstCalm as number,
  hearts: NIGHT.maxHearts as number,
  defeated: 0,
  weapons: ['poings'] as WeaponKey[],
  weapon: 'poings' as WeaponKey,
  caches: new Set<string>(),
  hint: { id: '', text: '', dx: 0, dz: 0, distance: 0 },
  hasHint: true,
  /** kinds still to send in this wave */
  queue: [] as ZombieKind[],
  spawnIn: 0,
  invincible: 0,
  /** an attack press waiting for the cooldown (seconds left) */
  buffered: 0,
  groanIn: 2,
  coinStep: 0,
  lastCoin: -10,
  /** where the hero stands, for the zombies' routes (kept while airborne) */
  heroIsland: 0,
  heroBridge: -1,
  noSpawn: false,
  godMode: false,
};
const recent = new Map<string, number>();
const hero: HeroInfo = { x: 0, y: 0, z: 0, island: 0, bridge: -1, touchable: false };
const tmp = new THREE.Vector3();
const chest = new THREE.Vector3();
const rim = new THREE.Color();
const eventLog: [number, string, string][] = [];

function shuffle<T>(a: T[]): T[] {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

const maxAlive = (ctx: GameContext) => (boss.z ? BOSS.company : ctx.quality.tier === 'low' ? NIGHT.maxAlive.low : NIGHT.maxAlive.other);
const left = () => horde.alive + S.queue.length;

function startCalm(ctx: GameContext, seconds: number): void {
  S.stage = 'calme';
  S.countdown = seconds;
  if (!arena) return;
  // the arena: barrels back, and maybe a crate falling from the sky with the next weapon
  barrels.refill();
  for (const r of props.racks) {
    if (r.cache.wave !== S.wave + 1 || !r.hidden) continue;
    props.drop(r);
    ctx.events.emit('zombies:crate', { weapon: r.cache.weapon, position: new THREE.Vector3(...r.cache.position) });
  }
}

function startWave(ctx: GameContext, n: number): void {
  S.wave = n; S.stage = 'vague'; S.countdown = 0;
  const w: WaveSpec = arena ? arenaWave(n, difficulty) : WAVES[n - 1];
  // normals, rapides and sauteurs mixed; the costauds come in the second half of the wave; a giant comes third
  const early = shuffle([...Array(w.normal).fill('normal'), ...Array(w.rapide).fill('rapide'), ...Array(w.sauteur).fill('sauteur')] as ZombieKind[]);
  const cut = Math.ceil(early.length * 0.4);
  const late = shuffle([...early.splice(cut), ...Array(w.costaud).fill('costaud')] as ZombieKind[]);
  const queue = [...early, ...late];
  for (let g = 0; g < w.geant; g++) queue.splice(Math.min(queue.length, 2 + g * 6), 0, 'geant');
  if (w.foudre) queue.splice(Math.min(queue.length, arena ? BOSS.after.arena : BOSS.after.night), 0, 'foudre');
  S.queue = S.noSpawn ? [] : queue;
  S.spawnIn = 0.6;
  if (arena) horde.speedScale = DIFFICULTY[difficulty].speed * Math.min(ARENA.speedCap, 1 + ARENA.speedPerWave * (n - 1));
  props.refillPotions();
  ctx.events.emit('zombies:wave', { wave: n, waves: R.waves, count: S.queue.length });
}

/** Pick a spawn point: never within 8 m of the hero, preferably on its island and the neighbouring ones. */
function pickSpawn(ctx: GameContext): ZombieSpawn | null {
  const spawns = ctx.level.zombies!.spawns, nav = horde.nav;
  const p = ctx.player.position;
  const heroIsl = S.heroIsland >= 0 ? nav.islands[S.heroIsland].id : '';
  const neighbours = new Set<string>();
  for (const [a, b] of nav.ends) {
    if (nav.islands[a].id === heroIsl) neighbours.add(nav.islands[b].id);
    if (nav.islands[b].id === heroIsl) neighbours.add(nav.islands[a].id);
  }
  let total = 0;
  const weights: number[] = [];
  for (const sp of spawns) {
    let w = 1;
    const d = Math.hypot(sp.position[0] - p.x, sp.position[2] - p.z);
    if (d < NIGHT.spawnClear || (recent.get(sp.id) ?? -10) > ctx.elapsed - 2.5) w = 0;
    else if (sp.island === heroIsl) w = 3;
    else if (neighbours.has(sp.island)) w = 2;
    else if (nav.ends.every(([a, b]) => nav.islands[a].id !== sp.island && nav.islands[b].id !== sp.island)) w = 0.12; // a lonely island (the chapel)
    weights.push(w); total += w;
  }
  if (total <= 0) return null;
  let r = Math.random() * total;
  for (let i = 0; i < spawns.length; i++) { r -= weights[i]; if (r <= 0 && weights[i] > 0) return spawns[i]; }
  return null;
}

/** Where a giant lands: a free spot of the floor 6–13 m from the centre, at least 8 m from the hero, clear of barrels. */
function skySpot(ctx: GameContext): ZombieSpawn {
  const isl = ctx.level.islands[0], p = ctx.player.position;
  let best: [number, number] = [isl.x, isl.z], bd = -1;
  for (let i = 0; i < 24; i++) {
    const a = Math.random() * Math.PI * 2, r = 6 + Math.random() * 7;
    const x = isl.x + Math.cos(a) * r, z = isl.z + Math.sin(a) * r;
    let d = Math.hypot(x - p.x, z - p.z);
    for (const b of ctx.level.zombies?.barrels ?? []) if (Math.hypot(b[0] - x, b[2] - z) < 2.5) d = 0;
    if (d > bd) { bd = d; best = [x, z]; }
    if (d > 10) break;
  }
  const [x, z] = best;
  return { id: 'ciel', kind: 'ciel', island: isl.id, position: [x, isl.topY, z], yaw: Math.atan2(p.x - x, p.z - z) };
}

/** Where the boss arrives: a free spot in sight of the hero, else (hero in the air, up a tower…) on the main island. */
function bossSpot(ctx: GameContext): ZombieSpawn {
  const p = ctx.player.position, isl = ctx.level.islands[Math.max(0, S.heroIsland)], main = ctx.level.islands[0];
  const e = ctx.camera.matrixWorld.elements, view = Math.atan2(-e[8], -e[10]);
  if (!boss.findSpot(p, 7, 12, undefined, view) && !boss.findSpot({ x: p.x, y: isl.topY, z: p.z }, 7, 14)
    && !boss.findSpot({ x: p.x, y: p.y, z: p.z }, 5, 16, { x: main.x, y: main.topY, z: main.z })) return { ...skySpot(ctx), kind: 'foudre' };
  const { x, y, z } = boss.spot;
  return { id: 'foudre', kind: 'foudre', island: isl.id, position: [x, y, z], yaw: Math.atan2(p.x - x, p.z - z) };
}

function spawnTick(ctx: GameContext, dt: number): void {
  if (S.queue.length === 0 || horde.frozen) return;
  S.spawnIn -= dt;
  if (S.spawnIn > 0 || horde.alive >= maxAlive(ctx)) return;
  const giant = S.queue[0] === 'geant', isBoss = S.queue[0] === 'foudre';
  const sp = giant ? skySpot(ctx) : isBoss ? bossSpot(ctx) : pickSpawn(ctx);
  if (!sp) { S.spawnIn = 0.5; return; }
  const kind = S.queue.shift()!;
  const z = horde.spawn(kind, sp, false, giant ? giantHp(S.wave, difficulty) : isBoss ? bossHp(S.wave, arena ? difficulty : null) : undefined);
  if (!z) { S.queue.unshift(kind); S.spawnIn = 0.5; return; }
  if (giant) ctx.events.emit('zombies:giant', { wave: S.wave });
  else if (isBoss) ctx.events.emit('zombies:boss', { wave: S.wave, name: BOSS.name });
  else recent.set(sp.id, ctx.elapsed);
  const [a, b] = NIGHT.spawnGap;
  // the gap shortens as the night goes on
  const shorten = arena ? Math.max(ARENA.gapFloor, 1 - 0.05 * (S.wave - 1)) : 1 - 0.08 * (S.wave - 1);
  S.spawnIn = (a + Math.random() * (b - a)) * shorten * (giant ? 2.2 : isBoss ? 5 : 1);
}

function hurt(ctx: GameContext, amount: number, from: Zombie | null): void {
  if (ctx.game.phase !== 'playing' || amount <= 0) return;
  S.hearts = Math.max(0, S.hearts - amount);
  S.invincible = NIGHT.invincible;
  combat.blink = true;
  const p = ctx.player.position;
  if (from) {
    const s = from.k.shove;
    combat.knock(p.x - from.x, p.z - from.z, NIGHT.knock.speed * s, NIGHT.knock.hop * Math.min(1.3, s));
    fx.hit(p.x, p.y + 1.1, p.z, p.x - from.x, p.z - from.z, false);
  }
  ctx.events.emit('player:hurt', { hearts: S.hearts, maxHearts: R.maxHearts, position: p.clone() });
  if (S.hearts === 0) lose(ctx);
}

function heal(ctx: GameContext, amount: number): boolean {
  if (S.hearts >= R.maxHearts) return false;
  S.hearts = Math.min(R.maxHearts, S.hearts + amount);
  ctx.events.emit('player:heal', { hearts: S.hearts, maxHearts: R.maxHearts, position: ctx.player.position.clone() });
  return true;
}

function lose(ctx: GameContext): void {
  if (ctx.game.phase !== 'playing') return;
  ctx.game.phase = 'lost';
  ctx.player.controllable = false;
  combat.blink = false;
  horde.cheer();
  S.queue = [];
  if (arena) {
    const reached = Math.max(1, S.wave), best = getRecord(difficulty);
    const newRecord = submitRecord(difficulty, reached);
    ctx.events.emit('zombies:lost', { wave: reached, defeated: S.defeated, time: ctx.game.runTime, best, newRecord });
    return;
  }
  ctx.events.emit('zombies:lost', { wave: S.wave, defeated: S.defeated, time: ctx.game.runTime });
}

function win(ctx: GameContext): void {
  S.stage = 'aube'; S.countdown = 0;
  ctx.env.timeOfDayTarget = 0;
  horde.crumbleAll();
  S.queue = [];
  ctx.economy.addCoins(NIGHT.coins.dawn, 'zombie', ctx.player.position.clone());
  ctx.game.phase = 'won';
  ctx.player.controllable = false;
  combat.blink = false;
  ctx.events.emit('zombies:won', { defeated: S.defeated, time: ctx.game.runTime });
}

function waveCleared(ctx: GameContext): void {
  const n = S.wave;
  ctx.economy.addCoins(NIGHT.coins.wave, 'zombie', ctx.player.position.clone());
  // the arena never ends and it stays night
  if (!arena) ctx.env.timeOfDayTarget = NIGHT.todAfterWave[n];
  const last = R.waves > 0 && n >= R.waves;
  ctx.events.emit('zombies:cleared', { wave: n, waves: R.waves, next: last ? null : R.calm });
  if (last) win(ctx); else startCalm(ctx, R.calm);
}

function owns(key: WeaponKey): boolean { return S.weapons.includes(key); }

function selectWeapon(ctx: GameContext, key: WeaponKey): boolean {
  if (!owns(key)) return false;
  if (S.weapon !== key) {
    S.weapon = key;
    // a fresh weapon is ready at once (switching is never a way to lose a blow)
    arsenal.cooldown = Math.min(arsenal.cooldown, 0.12);
    ctx.events.emit('weapon:switched', { key });
  }
  return true;
}

function giveWeapon(ctx: GameContext, key: WeaponKey, cache: string, position: THREE.Vector3): void {
  if (!owns(key)) S.weapons.push(key);
  ctx.events.emit('weapon:found', { key, cache, position });
  selectWeapon(ctx, key);
}

function restart(ctx: GameContext): void {
  horde.clear(); boss.reset(); fx.coins.clear(); arsenal.reset(); props.reset(); barrels.refill();
  configure();
  horde.speedScale = 1;
  S.wave = 0; S.hearts = R.maxHearts; S.defeated = 0;
  S.weapons = ['poings']; S.weapon = 'poings'; S.caches.clear();
  S.queue = []; S.invincible = NIGHT.invincible; S.buffered = 0;
  combat.blink = false;
  startCalm(ctx, R.firstCalm);
  ctx.env.timeOfDayTarget = 1;
  ctx.game.phase = 'playing';
  ctx.game.runTime = 0;
  const sp = ctx.level.spawn;
  tmp.set(sp.position[0], sp.position[1] + 0.05, sp.position[2]);
  ctx.player.teleport(tmp, sp.yaw);
  ctx.player.controllable = true;
  ctx.events.emit('weapon:switched', { key: 'poings' });
}

/** Where the hero stands for the zombies' routes. */
function locateHero(ctx: GameContext): void {
  const p = ctx.player.position, nav = horde.nav;
  hero.x = p.x; hero.y = p.y; hero.z = p.z;
  // airborne: keep the last place (unless just above the ground)
  if (ctx.player.grounded || Number.isFinite(horde.groundAt(p.x, p.y + 0.2, p.z, 2.5))) {
    const b = nav.bridgeAt(p.x, p.y, p.z);
    if (b >= 0) { S.heroBridge = b; S.heroIsland = -1; }
    else {
      const i = nav.islandAt(p.x, p.y, p.z);
      if (i >= 0) { S.heroIsland = i; S.heroBridge = -1; }
    }
  }
  hero.island = S.heroIsland; hero.bridge = S.heroBridge;
}

function updateHint(ctx: GameContext): void {
  const p = ctx.player.position;
  let best: (typeof props.racks)[number] | null = null, bd = Infinity;
  for (const r of props.racks) {
    if (!props.available(r)) continue;
    const d = Math.hypot(r.cache.position[0] - p.x, r.cache.position[2] - p.z);
    if (d < bd) { bd = d; best = r; }
  }
  S.hasHint = !!best;
  if (best) {
    const h = S.hint;
    h.id = best.cache.id; h.text = best.cache.hint;
    h.dx = best.cache.position[0] - p.x; h.dz = best.cache.position[2] - p.z; h.distance = bd;
  }
}

function pickups(ctx: GameContext): void {
  const p = ctx.player.position;
  if (ctx.player.object === null) return;
  for (const r of props.racks) {
    if (!props.available(r)) continue;
    const [x, y, z] = r.cache.position;
    // pickup sphere around position + 0.8 m, from the hero's chest (feet + 0.9)
    if (Math.hypot(x - p.x, y + 0.8 - (p.y + 0.9), z - p.z) > r.cache.radius + 0.4) continue;
    props.take(r);
    S.caches.add(r.cache.id);
    giveWeapon(ctx, r.cache.weapon, r.cache.id, new THREE.Vector3(x, y + 1.5, z));
  }
  for (const pot of props.potions) {
    if (!pot.present) continue;
    const [x, y, z] = pot.p.position;
    if (Math.hypot(x - p.x, z - p.z) > 1.25 || Math.abs(y + 0.8 - (p.y + 0.9)) > 1.6) continue;
    if (heal(ctx, 1)) props.drink(pot);
  }
}

function handleInput(ctx: GameContext, dt: number): void {
  const input = ctx.input;
  if (input.weaponSlot >= 0 && input.weaponSlot < S.weapons.length) selectWeapon(ctx, S.weapons[input.weaponSlot]);
  if (input.weaponCycle) state.cycleWeapon(input.weaponCycle > 0 ? 1 : -1);
  const can = ctx.player.controllable && ctx.game.phase === 'playing';
  if (!can) { S.buffered = 0; return; }
  if (input.attackPressed) S.buffered = 0.15;
  else S.buffered = Math.max(0, S.buffered - dt);
  if ((S.buffered > 0 || input.attackHeld) && arsenal.cooldown <= 0) {
    if (arsenal.attack(S.weapon)) S.buffered = 0;
  }
}

function groans(ctx: GameContext, dt: number): void {
  S.groanIn -= dt;
  if (S.groanIn > 0) return;
  S.groanIn = 1.1 + Math.random() * 2.2;
  const p = ctx.player.position;
  let pick: Zombie | null = null, n = 0;
  for (const z of horde.zombies) {
    if (!z.active || (z.mode !== 'walk' && z.mode !== 'cheer')) continue;
    if (Math.hypot(z.x - p.x, z.z - p.z) > 28) continue;
    if (Math.random() * ++n < 1) pick = z; // reservoir pick
  }
  if (pick) zsfx.groan(KIND_INDEX[pick.kind], 1 - Math.hypot(pick.x - p.x, pick.z - p.z) / 28);
}

// ---------------------------------------------------------------- the contract object
const state: ZombieGameState = {
  get wave() { return S.wave; },
  get waves() { return R.waves; },
  get stage() { return S.stage; },
  get countdown() { return S.stage === 'calme' ? Math.max(0, S.countdown) : 0; },
  get hearts() { return S.hearts; },
  get maxHearts() { return R.maxHearts; },
  get alive() { return horde ? horde.alive : 0; },
  get left() { return horde ? left() : 0; },
  get defeated() { return S.defeated; },
  get weapons() { return S.weapons; },
  get weapon() { return S.weapon; },
  get ready() { return arsenal ? arsenal.ready(S.weapon) : 1; },
  get caches() { return S.caches; },
  get hint() { return S.hasHint ? S.hint : null; },
  selectWeapon(key) { return selectWeapon(ctxRef, key); },
  cycleWeapon(dir) {
    const order = WEAPONS.map((w) => w.key).filter((k) => owns(k));
    const i = order.indexOf(S.weapon);
    selectWeapon(ctxRef, order[(i + dir + order.length) % order.length]);
  },
  restart() { restart(ctxRef); },
  get boss() {
    if (!horde) return null;
    const f = boss.z;
    if (f) return f.active && f.mode !== 'crumble' && f.mode !== 'defeat' ? { hp: Math.max(0, f.hp), max: f.maxHp, name: BOSS.name } : null;
    let hp = 0, max = 0;
    for (const z of horde.zombies) if (z.active && z.kind === 'geant' && z.mode !== 'crumble' && z.mode !== 'defeat') { hp += Math.max(0, z.hp); max += z.maxHp; }
    return max > 0 ? { hp, max, name: S.wave >= ARENA.twoGiants ? 'Les Géants' : 'Le Géant' } : null;
  },
  get difficulty() { return arena ? difficulty : null; },
  setDifficulty(d) {
    if (!arena || !DIFFICULTY[d]) return;
    difficulty = d;
    storeDifficulty(d);
    if (ctxRef.game.phase !== 'playing') { configure(); S.hearts = R.maxHearts; }
  },
  get record() { return arena ? getRecord(difficulty) : 0; },
};

// ---------------------------------------------------------------- module
export const zombiesModule: GameModule = {
  init(ctx) {
    ctxRef = ctx;
    arena = ctx.world === 'arene';
    if (arena) difficulty = getDifficulty();
    configure();
    S.hearts = R.maxHearts;
    S.countdown = R.firstCalm;
    const game = ctx.game;
    game.total = 0;
    ctx.zombies = state;
    ctx.env.timeOfDay = ctx.env.timeOfDayTarget = 1;

    // The updraft beside the watchtower: same column of wind as in the Cité (drawn by game/updrafts.ts).
    if (ctx.level.updrafts.length) {
      const pillars = new Pillars(ctx.level.updrafts.length), circles = new Circles(ctx.level.updrafts.length);
      createUpdrafts(ctx, pillars, circles);
      ctx.scene.add(pillars.mesh, circles.mesh);
    }

    look = new ZombieLook(ctx.scene);
    fx = new ZombieFx(ctx.scene);
    horde = new Horde(ctx, look, fx);
    arsenal = new Arsenal(ctx, horde, fx);
    props = new Props(ctx, fx);
    barrels = new Barrels(ctx, horde, fx);
    arsenal.barrels = barrels;
    boss = new Boss(ctx, horde, fx, look.rim);
    horde.boss = boss;
    configure();
    const shadows = () => { look.setShadows(ctx.quality.tier === 'high'); boss.setShadows(ctx.quality.tier === 'high'); };
    shadows();
    ctx.events.on('quality:changed', shadows);

    loadWeaponModels(ctx).then((m) => { models = m; props.attach(m); arsenal.attach(m); })
      .catch((err) => console.error('[zombies] armes introuvables', err));

    // ---- wiring
    horde.onTouch = (z) => { if (!S.godMode) hurt(ctx, z.k.damage, z); };
    horde.onSpawned = (z) => ctx.events.emit('zombie:spawn', { kind: z.kind, from: z.from, position: new THREE.Vector3(z.ex, z.ey, z.ez) });
    horde.onDefeat = (z) => {
      S.defeated++;
      ctx.events.emit('zombie:defeated', { kind: z.kind, position: new THREE.Vector3(z.x, z.y, z.z), defeated: S.defeated, left: left() });
    };
    horde.onPop = (z) => {
      const n = NIGHT.coins[z.kind];
      tmp.set(z.x, z.y + 0.9 * z.k.scale, z.z);
      ctx.economy.addCoins(n, 'zombie', tmp.clone());
      if (!z.fell) fx.coins.pop(tmp.x, tmp.y, tmp.z, n);
    };
    arsenal.onHit = (z, weapon, defeated) => ctx.events.emit('zombie:hit', { kind: z.kind, position: new THREE.Vector3(z.x, z.y + 1, z.z), weapon, defeated });
    arsenal.onImpact = (kind) => zsfx.impact(kind === 'baton');
    barrels.onHit = (z, defeated) => ctx.events.emit('zombie:hit', { kind: z.kind, position: new THREE.Vector3(z.x, z.y + 1, z.z), weapon: S.weapon, defeated });
    barrels.onBoom = (x, y, z) => ctx.events.emit('barrel:boom', { position: new THREE.Vector3(x, y, z) });
    barrels.onLit = () => zsfx.fuse();
    props.onLand = () => zsfx.thud();
    // the giant's slam: a heart and a big shove for a hero standing on the ground nearby (jumping dodges it); its
    // landing from the sky only shoves
    horde.onSlam = (z, landing) => {
      const p = ctx.player.position, dx = p.x - z.x, dz = p.z - z.z, d = Math.hypot(dx, dz);
      const caught = d < ARENA.slamRadius && ctx.player.grounded && Math.abs(p.y - z.y) < 1.2 && game.phase === 'playing';
      if (caught) {
        const k = 1 - 0.4 * d / ARENA.slamRadius;
        if (!landing && hero.touchable) hurt(ctx, 1, null);
        combat.knock(dx || 0.01, dz, ARENA.slamKnock * k, 6.5 * k);
      }
      ctx.events.emit('zombie:slam', { position: new THREE.Vector3(z.x, z.y, z.z), hit: caught && !landing });
    };
    // the boss: his claw and his bolts cost one heart and shove; a bolt lights the barrels it falls near
    boss.onHurt = (x, z) => {
      const p = ctx.player.position;
      if (!hero.touchable || S.invincible > 0) return;
      hurt(ctx, KINDS.foudre.damage, null);
      combat.knock(p.x - x || 0.01, p.z - z, NIGHT.knock.speed * KINDS.foudre.shove, NIGHT.knock.hop);
    };
    boss.onBolt = (x, _y, z, r) => barrels.zap(x, z, r);
    boss.onMove = (move, x, y, z, hit) => ctx.events.emit('boss:move', { move, position: new THREE.Vector3(x, y, z), hit });
    fx.coins.onArrive = (x, y, z) => {
      if (ctx.elapsed - S.lastCoin > 0.8) S.coinStep = 0;
      zsfx.coin(S.coinStep++); S.lastCoin = ctx.elapsed;
      fx.burst(x, y, z, 4, 1.5, { life: 0.4, size: 0.12, color: [2.6, 1.9, 0.4], drag: 3 }, 0.5);
    };
    ctx.events.on('player:fall', () => { if (game.phase === 'playing') hurt(ctx, 1, null); });
    ctx.events.on('player:respawn', () => { S.invincible = Math.max(S.invincible, NIGHT.invincible); combat.blink = game.phase === 'playing'; });

    game.start = () => {
      if (game.phase !== 'title' && game.phase !== 'loading') return;
      game.phase = 'playing';
      game.runTime = 0;
      ctx.player.controllable = true;
      configure();
      S.hearts = R.maxHearts;
      startCalm(ctx, R.firstCalm);
      ctx.events.emit('game:start', {});
    };

    installDebug(ctx);
  },

  update(dt, ctx) {
    const game = ctx.game;
    fx.begin(ctx.elapsed);
    boss.begin(ctx.elapsed); boss.dt = dt;
    const playing = game.phase === 'playing';
    if (playing) game.runTime += dt;

    locateHero(ctx);
    hero.touchable = playing && S.invincible <= 0 && !S.godMode;
    if (playing) {
      handleInput(ctx, dt);
      if (S.stage === 'calme') {
        if (!horde.frozen) S.countdown -= dt;
        if (S.countdown <= 0) startWave(ctx, R.waves > 0 ? Math.min(R.waves, S.wave + 1) : S.wave + 1);
      } else if (S.stage === 'vague') {
        spawnTick(ctx, dt);
        if (left() === 0 && !boss.dying) waveCleared(ctx); // (the boss falls first, then the victory)
      }
      if (S.invincible > 0) { S.invincible -= dt; if (S.invincible <= 0) combat.blink = false; }
      pickups(ctx);
    }
    updateHint(ctx);
    arsenal.update(dt);
    barrels.update(dt);
    horde.update(dt, hero);
    boss.update(dt, hero);
    if (playing || game.phase === 'lost') groans(ctx, dt);

    // ---- light of the moment: moonlit rims at night, warm at dawn
    const night = THREE.MathUtils.clamp(ctx.env.timeOfDay, 0, 1);
    rim.copy(RIM_DAWN).lerp(RIM_NIGHT, THREE.MathUtils.smoothstep(night, 0.2, 0.8));
    (look.rim.value as THREE.Color).copy(rim);
    look.day.value = 1 - night;
    if (models) (models.rim.value as THREE.Color).copy(rim);

    props.update(dt, ctx.elapsed, ctx.camera.position, night);
    horde.draw();
    boss.end();
    chest.copy(ctx.player.position); chest.y += 1.0;
    fx.end(dt, chest);
  },
};

// ---------------------------------------------------------------- debug hooks
function installDebug(ctx: GameContext): void {
  const types = ['zombies:wave', 'zombies:cleared', 'zombies:won', 'zombies:lost', 'zombie:spawn', 'zombie:hit', 'zombie:defeated', 'player:attack', 'player:hurt', 'player:heal', 'weapon:found', 'weapon:switched', 'player:fall', 'player:respawn', 'coins:changed',
    'zombies:crate', 'zombies:giant', 'zombie:slam', 'barrel:boom', 'zombies:boss', 'boss:move'] as const;
  for (const t of types) {
    ctx.events.on(t, (e: any) => {
      const d = t === 'zombie:slam' ? (e.hit ? 'hit' : 'miss') : t === 'boss:move' ? `${e.move}${e.hit ? ' hit' : ''}` : e.weapon ?? e.key ?? e.kind ?? (e.wave !== undefined ? `${e.wave}` : e.hearts !== undefined ? `${e.hearts}` : e.delta !== undefined ? `${e.delta}` : '');
      eventLog.push([+ctx.elapsed.toFixed(2), t, String(d)]);
      if (eventLog.length > 2000) eventLog.splice(0, 500);
    });
  }
  const nearestSpawn = (x: number, z: number) => {
    let best = ctx.level.zombies!.spawns[0], bd = Infinity;
    for (const sp of ctx.level.zombies!.spawns) { const d = Math.hypot(sp.position[0] - x, sp.position[2] - z); if (d < bd) { bd = d; best = sp; } }
    return best;
  };
  (window as any).__zombies = {
    get ctx() { return ctx; },
    get engine() { return horde; },
    get boss() { return boss; },
    state: () => ({
      phase: ctx.game.phase, wave: S.wave, stage: S.stage, countdown: +state.countdown.toFixed(2), hearts: S.hearts, alive: horde.alive, left: left(),
      queue: S.queue.length, defeated: S.defeated, weapons: [...S.weapons], weapon: S.weapon, ready: +state.ready.toFixed(2), caches: [...S.caches],
      hint: state.hint ? { id: state.hint.id, distance: +state.hint.distance.toFixed(1) } : null, invincible: +Math.max(0, S.invincible).toFixed(2),
      tod: +ctx.env.timeOfDayTarget.toFixed(2), coins: ctx.economy.coins, runTime: +ctx.game.runTime.toFixed(1),
      waves: R.waves, maxHearts: R.maxHearts, difficulty: state.difficulty, record: state.record, boss: state.boss,
      speedScale: +horde.speedScale.toFixed(3),
      crates: props.racks.filter((r) => r.crate >= 0).map((r) => ({ id: r.cache.id, hidden: r.hidden, taken: r.taken, down: props.available(r) || r.taken })),
      barrels: barrels.list.map((b) => (b.present ? (b.fuse >= 0 ? 'lit' : 'ok') : 'gone')),
    }),
    list: () => horde.zombies.filter((z) => z.active).map((z) => ({ slot: z.slot, kind: z.kind, mode: z.mode, hp: +z.hp.toFixed(2), p: [+z.x.toFixed(2), +z.y.toFixed(2), +z.z.toFixed(2)], island: z.island, bridge: z.bridge })),
    spawn(kind: ZombieKind = 'normal', near?: [number, number] | true, quick = true) {
      const p = ctx.player.position;
      const sp = near === true ? nearestSpawn(p.x, p.z) : near ? nearestSpawn(near[0], near[1]) : ctx.level.zombies!.spawns[Math.floor(Math.random() * ctx.level.zombies!.spawns.length)];
      return horde.spawn(kind, sp, quick)?.slot ?? -1;
    },
    spawnAt(kind: ZombieKind, x: number, z: number, yaw?: number, from: ZombieSpawn['kind'] = 'tombe', quick = true) {
      const p = ctx.player.position;
      const y = horde.groundAt(x, p.y + 6, z, 30);
      return horde.spawn(kind, { kind: from, position: [x, Number.isFinite(y) ? y : p.y, z], yaw: yaw ?? Math.atan2(p.x - x, p.z - z) }, quick)?.slot ?? -1;
    },
    horde(n: number, radius = 7, kinds: ZombieKind[] = ['normal', 'normal', 'rapide', 'normal', 'costaud']) {
      const p = ctx.player.position, out: number[] = [];
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + 0.3, r = radius * (0.8 + 0.4 * ((i * 7) % 5) / 4);
        out.push((window as any).__zombies.spawnAt(kinds[i % kinds.length], p.x + Math.sin(a) * r, p.z + Math.cos(a) * r));
      }
      return out;
    },
    killAll() { horde.defeatAll(); },
    give(key: WeaponKey | 'all') {
      const keys = key === 'all' ? (['epee', 'hache', 'arbalete', 'baton'] as WeaponKey[]) : [key];
      for (const k of keys) {
        const r = props.racks.find((o) => o.cache.weapon === k);
        if (r && !r.taken) { props.take(r); S.caches.add(r.cache.id); }
        giveWeapon(ctx, k, r?.cache.id ?? '', ctx.player.position.clone());
      }
      return [...S.weapons];
    },
    setWave(n: number) {
      horde.crumbleAll(); S.queue = [];
      S.wave = Math.max(0, (R.waves > 0 ? Math.min(R.waves, n) : n) - 1);
      if (!arena) ctx.env.timeOfDayTarget = NIGHT.todAfterWave[S.wave];
      startCalm(ctx, 3);
      return S.wave + 1;
    },
    /** arena: light barrel i now (or all) */
    lightBarrel(i = -1) { barrels.list.forEach((b, k) => { if ((i < 0 || i === k) && b.present) b.fuse = 0.05; }); },
    wave: (n: number) => (arena ? arenaWave(n, difficulty) : WAVES[n - 1]),
    skipCalm() { if (S.stage === 'calme') S.countdown = 0; },
    finishWave() { S.queue = []; horde.defeatAll(); return S.wave; },
    hurt(n = 1) { hurt(ctx, n, null); return S.hearts; },
    heal(n = 1) { heal(ctx, n); return S.hearts; },
    freeze(on = true) { horde.frozen = on; },
    noSpawn(on = true) { S.noSpawn = on; if (on) S.queue = []; },
    invincible(on = true) { S.godMode = on; },
    attack() { return arsenal.attack(S.weapon); },
    tuning: { KINDS, WEAPON_TUNING, NIGHT, WAVES, ARENA, DIFFICULTY, BOSS, bossHp },
    events: eventLog,
  };
}
