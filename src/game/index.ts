/**
 * Gameplay module: game state, crystal collection, progression of the sky, guidance and the finale.
 *
 * Visuals live in sibling files and are all GPU-animated from two uniforms (clock + dusk):
 *   crystals.ts (gems, armillary rings) · auras.ts (halos, light pillars, magic circles) · updrafts.ts ·
 *   particles.ts (pooled sparks) · finale.ts (beacon, fireworks, sky lanterns).
 * Draw calls with everything on screen: 7 while playing (+1 while sparks are alive), 9 during the finale.
 *
 * Treasure (chests, coins, shop proximity) lives in economy/ and is driven from here: see economy/index.ts.
 */
import * as THREE from 'three/webgpu';
import type { GameContext, GameModule } from '../core/types';
import { Circles, Glows, Pillars } from './auras';
import { Crystals } from './crystals';
import { Finale, SHOW_SECONDS } from './finale';
import { SparkPool } from './particles';
import { PAL, uDusk, uSun, uTime, type RGB } from './shared';
import { createUpdrafts } from './updrafts';
import { createTreasure, type Treasure } from './economy';

/** Pickup radius around the player's chest (m). Airborne crystals are a little more forgiving: fly through the ring. */
const PICK_RADIUS = 1.7;
const PICK_RADIUS_AIR = 2.3;
const CHEST = 0.9;
/** The sky reaches this mood when only one crystal is left; the finale takes it to 1. */
const DUSK_BEFORE_FINALE = 0.75;
/** Seconds of free flight under the fireworks before the win is announced (just as the final bouquet opens). */
const WIN_DELAY = SHOW_SECONDS - 0.4;
/** Guidance: seconds standing still / seconds without any pickup before a wisp points to the nearest crystal. */
const IDLE_HINT = 6;
const LOST_HINT = 60;

let crystals: Crystals;
let pool: SparkPool;
let finale: Finale;
let treasure: Treasure;
let finaleAt = -1;
let won = false;
let sincePickup = 0;
let idleFor = 0;
let wispIn = 0;
const chest = new THREE.Vector3();
const prevChest = new THREE.Vector3();
let hasPrev = false;

const BURST_COLORS: readonly RGB[] = [PAL.cyanHot, PAL.cyan, PAL.magenta, PAL.white, PAL.cyan, PAL.rose];

/** Squared distance from point p to segment ab. */
function distSqToSegment(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): number {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const apx = p.x - a.x, apy = p.y - a.y, apz = p.z - a.z;
  const len = abx * abx + aby * aby + abz * abz;
  const t = len > 1e-8 ? Math.min(1, Math.max(0, (apx * abx + apy * aby + apz * abz) / len)) : 0;
  const dx = apx - abx * t, dy = apy - aby * t, dz = apz - abz * t;
  return dx * dx + dy * dy + dz * dz;
}

/** Shards and sparkles spiralling up from a collected crystal. */
function burst(p: THREE.Vector3, big: boolean): void {
  const k = big ? 1.6 : 1;
  // flash
  pool.emit(p.x, p.y, p.z, 0, 0, 0, { life: 0.28, size: 7 * k, color: PAL.cyanHot });
  // shards: one coherent vortex that tightens as it climbs
  const turn = Math.random() < 0.5 ? 1 : -1;
  const shards = Math.round(26 * k);
  for (let i = 0; i < shards; i++) {
    const a = (i / shards) * Math.PI * 2 + Math.random() * 0.4, s = (2.4 + Math.random() * 2.6) * k;
    pool.emit(p.x, p.y, p.z, Math.cos(a) * s, 2.5 + Math.random() * 4.5, Math.sin(a) * s, {
      life: 0.95 + Math.random() * 0.6, size: 0.36 + Math.random() * 0.26, color: BURST_COLORS[i % BURST_COLORS.length],
      drag: 1.9, gravity: -5, swirl: turn * (6 + Math.random() * 3), streak: 0.085,
    });
  }
  // a ring of sparks skimming outward at crystal height
  const ring = Math.round(14 * k);
  for (let i = 0; i < ring; i++) {
    const a = (i / ring) * Math.PI * 2, s = 7.5 * k;
    pool.emit(p.x, p.y - 0.2, p.z, Math.cos(a) * s, 0.4, Math.sin(a) * s, {
      life: 0.5, size: 0.3, color: i % 2 ? PAL.white : PAL.cyanHot, drag: 3.2, gravity: 0, swirl: turn * 2.2, streak: 0.06,
    });
  }
  // slow glitter left hanging in the air
  const motes = Math.round(14 * k);
  for (let i = 0; i < motes; i++) {
    const a = Math.random() * Math.PI * 2, s = 0.8 + Math.random() * 1.8;
    pool.emit(p.x, p.y + (Math.random() - 0.5) * 0.8, p.z, Math.cos(a) * s, 0.5 + Math.random(), Math.sin(a) * s, {
      life: 1.4 + Math.random() * 0.9, size: 0.24 + Math.random() * 0.16, color: i % 3 === 0 ? PAL.goldHot : PAL.cyanHot,
      drag: 0.8, gravity: -2.6, swirl: turn * 2.5, delay: Math.random() * 0.15,
    });
  }
}

/** A string of sparkles running from the player toward the nearest crystal still to find. */
function wisp(): void {
  let best = -1, bestD = Infinity;
  for (let i = 0; i < crystals.items.length; i++) {
    const it = crystals.items[i];
    if (it.taken) continue;
    const d = it.pos.distanceToSquared(chest);
    if (d < bestD) { bestD = d; best = i; }
  }
  if (best < 0 || bestD < 36) return;
  const t = crystals.items[best].pos;
  const dist = Math.sqrt(bestD);
  let dx = (t.x - chest.x) / dist, dy = (t.y - chest.y) / dist, dz = (t.z - chest.z) / dist;
  // Keep the trail near eye level: flatten steep directions a little.
  dy = Math.max(-0.35, Math.min(0.55, dy));
  const l = Math.hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l;
  const sx = -dz, sz = dx; // sideways
  const N = 16;
  for (let i = 0; i < N; i++) {
    const s = 1.4 + i * 0.75, w = Math.sin(i * 0.9) * 0.3, lift = Math.cos(i * 0.9) * 0.22 + 0.25;
    pool.emit(chest.x + dx * s + sx * w, chest.y + dy * s + lift, chest.z + dz * s + sz * w, dx * 1.8, dy * 1.8 + 0.3, dz * 1.8, {
      life: 1.05, size: 0.42 - i * 0.01, color: i % 3 === 0 ? PAL.white : i % 3 === 1 ? PAL.cyanHot : PAL.magenta,
      drag: 1.4, gravity: -0.6, streak: 0.06, delay: i * 0.06,
    });
  }
}

function take(ctx: GameContext, i: number): void {
  const it = crystals.items[i];
  if (it.taken) return;
  const game = ctx.game, now = ctx.elapsed;
  crystals.collect(i, now);
  game.collected.add(it.id);
  const count = game.collected.size, total = game.total;
  const last = count >= total;
  burst(it.pos, last);
  sincePickup = 0;
  wispIn = 0;
  ctx.env.timeOfDayTarget = last ? 1 : DUSK_BEFORE_FINALE * (count / Math.max(1, total - 1));
  ctx.events.emit('crystal:collected', { id: it.id, count, total, position: it.pos.clone() });
  if (last && !finale.started) { finale.begin(now); finaleAt = now; }
}

export const gameModule: GameModule = {
  init(ctx) {
    const game = ctx.game;
    game.total = ctx.level.crystals.length;
    game.start = () => {
      if (game.phase !== 'title' && game.phase !== 'loading') return;
      game.phase = 'playing';
      game.runTime = 0;
      ctx.player.controllable = true;
      sincePickup = 0;
      ctx.events.emit('game:start', {});
    };

    // Room for the treasure's hints in the shared pools: a halo per chest (+ a few spare), two circles, two beams.
    const glows = new Glows(ctx.level.crystals.length + 2 + ctx.level.chests.length + 6);
    const pillars = new Pillars(ctx.level.crystals.length + ctx.level.updrafts.length + 2 + 2);
    const circles = new Circles(ctx.level.crystals.length + ctx.level.updrafts.length + 2);
    pool = new SparkPool(2048);
    crystals = new Crystals(ctx, glows, pillars, circles);
    createUpdrafts(ctx, pillars, circles);
    finale = new Finale(ctx, pool, glows, pillars);
    treasure = createTreasure(ctx, { pool, glows, pillars, circles, firework: (x, y, z, groundY) => finale.launch(x, y, z, groundY) });
    ctx.scene.add(circles.mesh, pillars.mesh, glows.mesh, pool.mesh);

    // Debug / test hooks (tools/shot.mjs --eval): __gameplay.collect('c_plaza'), .collectAll(), .finale().
    (window as any).__gameplay = {
      collect(id: string) { const i = crystals.items.findIndex((c) => c.id === id); if (i >= 0) take(ctx, i); },
      collectAll(leave = 0) { for (let i = 0; i < crystals.items.length - leave; i++) take(ctx, i); },
      finale() { this.collectAll(); },
      wisp() { wisp(); },
    };
  },

  start(ctx) {
    crystals.settle(ctx);
    treasure.start(ctx);
  },

  update(dt, ctx) {
    const game = ctx.game, now = ctx.elapsed, player = ctx.player;
    uTime.value = now;
    uDusk.value = ctx.env.timeOfDay;
    (uSun.value as THREE.Vector3).copy(ctx.env.sunDirection);
    pool.begin(now);

    chest.copy(player.position); chest.y += CHEST;
    if (game.phase === 'playing' && !finale.started) {
      // Shopping does not count against the record.
      if (!ctx.economy.shop.open) game.runTime += dt;

      // --- collection: swept test so a fast glide or fall never tunnels through a crystal
      const swept = hasPrev && prevChest.distanceToSquared(chest) < 36; // a longer jump is a teleport / respawn
      for (let i = 0; i < crystals.items.length; i++) {
        const it = crystals.items[i];
        if (it.taken) continue;
        const r = it.airborne ? PICK_RADIUS_AIR : PICK_RADIUS;
        const d2 = swept ? distSqToSegment(it.pos, prevChest, chest) : it.pos.distanceToSquared(chest);
        if (d2 < r * r) take(ctx, i);
      }

      // --- guidance: a wisp toward the nearest crystal when the player stands around, or has not found anything
      // for a long while (never during a fast glide: the sparkles would be left behind)
      sincePickup += dt;
      const speedSq = player.velocity.lengthSq();
      idleFor = player.grounded && speedSq < 0.5 ? idleFor + dt : 0;
      wispIn -= dt;
      const idle = idleFor > IDLE_HINT && sincePickup > 14, lost = sincePickup > LOST_HINT;
      if (wispIn <= 0 && speedSq < 144 && (idle || lost)) {
        wisp();
        wispIn = idle ? 5 : 8;
      }
    }
    prevChest.copy(chest); hasPrev = true;
    crystals.update(now);
    treasure.update(dt, ctx);

    // --- finale: fireworks keep going; the win screen comes after a few seconds of free flight
    finale.update(now);
    if (finale.started && !won && now - finaleAt >= WIN_DELAY) {
      won = true;
      game.phase = 'won';
      ctx.events.emit('game:win', { time: game.runTime });
    }

    pool.flush();
  },
};
