/**
 * Gameplay module: game state, crystal collection, progression of the sky, guidance and the finale.
 *
 * Visuals live in sibling files and are all GPU-animated from two uniforms (clock + dusk):
 *   crystals.ts (gems, armillary rings) · auras.ts (halos, light pillars, magic circles) · updrafts.ts ·
 *   particles.ts (pooled sparks) · finale.ts (beacon, fireworks, sky lanterns).
 * Draw calls with everything on screen: 8 while playing, 11 during the finale.
 */
import * as THREE from 'three/webgpu';
import type { GameContext, GameModule } from '../core/types';
import { Circles, Glows, Pillars } from './auras';
import { Crystals } from './crystals';
import { Finale } from './finale';
import { SparkPool } from './particles';
import { PAL, uDusk, uSun, uTime, type RGB } from './shared';
import { createUpdrafts } from './updrafts';

/** Pickup radius around the player's chest (m). Airborne crystals are a little more forgiving: fly through the ring. */
const PICK_RADIUS = 1.7;
const PICK_RADIUS_AIR = 2.3;
const CHEST = 0.9;
/** The sky reaches this mood when only one crystal is left; the finale takes it to 1. */
const DUSK_BEFORE_FINALE = 0.75;
/** Seconds of free flight under the first fireworks before the win screen. */
const WIN_DELAY = 6.5;

let crystals: Crystals;
let pool: SparkPool;
let finale: Finale;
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
  pool.emit(p.x, p.y, p.z, 0, 0, 0, { life: 0.26, size: 6.5 * k, color: PAL.cyanHot });
  const shards = Math.round(20 * k);
  for (let i = 0; i < shards; i++) {
    const a = Math.random() * Math.PI * 2, s = (3.5 + Math.random() * 4.5) * k;
    pool.emit(p.x, p.y, p.z, Math.cos(a) * s, 2 + Math.random() * 5, Math.sin(a) * s, {
      life: 0.75 + Math.random() * 0.55, size: 0.3 + Math.random() * 0.22, color: BURST_COLORS[i % BURST_COLORS.length],
      drag: 2.4, gravity: -5, swirl: (i % 2 ? 1 : -1) * (4 + Math.random() * 3), streak: 0.07,
    });
  }
  const motes = Math.round(12 * k);
  for (let i = 0; i < motes; i++) {
    const a = Math.random() * Math.PI * 2, s = 0.8 + Math.random() * 1.6;
    pool.emit(p.x, p.y + (Math.random() - 0.5) * 0.8, p.z, Math.cos(a) * s, 0.5 + Math.random(), Math.sin(a) * s, {
      life: 1.3 + Math.random() * 0.8, size: 0.2 + Math.random() * 0.14, color: i % 3 === 0 ? PAL.goldHot : PAL.cyanHot,
      drag: 0.8, gravity: -2.6, swirl: 2.5, delay: Math.random() * 0.15,
    });
  }
}

/** A string of sparkles running from the player toward the nearest crystal still to find. */
function wisp(ctx: GameContext): void {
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
  const N = 14;
  for (let i = 0; i < N; i++) {
    const s = 1.4 + i * 0.75, w = Math.sin(i * 0.9) * 0.3, lift = Math.cos(i * 0.9) * 0.22 + 0.25;
    pool.emit(chest.x + dx * s + sx * w, chest.y + dy * s + lift, chest.z + dz * s + sz * w, dx * 1.6, dy * 1.6 + 0.3, dz * 1.6, {
      life: 0.95, size: 0.3 - i * 0.008, color: i % 3 === 0 ? PAL.white : i % 3 === 1 ? PAL.cyanHot : PAL.magenta,
      drag: 1.4, gravity: -0.6, streak: 0.05, delay: i * 0.065,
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

    const glows = new Glows(ctx.level.crystals.length + 2);
    const pillars = new Pillars(ctx.level.crystals.length + ctx.level.updrafts.length + 2);
    const circles = new Circles(ctx.level.crystals.length + ctx.level.updrafts.length);
    pool = new SparkPool(1024);
    crystals = new Crystals(ctx, glows, pillars, circles);
    createUpdrafts(ctx, pillars, circles);
    finale = new Finale(ctx, pool, glows, pillars);
    ctx.scene.add(circles.mesh, pillars.mesh, glows.mesh, pool.mesh);

    // Debug / test hooks (tools/shot.mjs --eval): __gameplay.collect('c_plaza'), .collectAll(), .finale().
    (window as any).__gameplay = {
      collect(id: string) { const i = crystals.items.findIndex((c) => c.id === id); if (i >= 0) take(ctx, i); },
      collectAll(leave = 0) { for (let i = 0; i < crystals.items.length - leave; i++) take(ctx, i); },
      finale() { this.collectAll(); },
      wisp() { wisp(ctx); },
    };
  },

  start(ctx) {
    crystals.settle(ctx);
  },

  update(dt, ctx) {
    const game = ctx.game, now = ctx.elapsed, player = ctx.player;
    uTime.value = now;
    uDusk.value = ctx.env.timeOfDay;
    (uSun.value as THREE.Vector3).copy(ctx.env.sunDirection);
    pool.begin(now);

    chest.copy(player.position); chest.y += CHEST;
    if (game.phase === 'playing' && !finale.started) {
      game.runTime += dt;

      // --- collection: swept test so a fast glide or fall never tunnels through a crystal
      const swept = hasPrev && prevChest.distanceToSquared(chest) < 36; // a longer jump is a teleport / respawn
      for (let i = 0; i < crystals.items.length; i++) {
        const it = crystals.items[i];
        if (it.taken) continue;
        const r = it.airborne ? PICK_RADIUS_AIR : PICK_RADIUS;
        const d2 = swept ? distSqToSegment(it.pos, prevChest, chest) : it.pos.distanceToSquared(chest);
        if (d2 < r * r) take(ctx, i);
      }

      // --- guidance: a wisp when the player stands around, or has not found anything for a long while
      sincePickup += dt;
      const slow = player.grounded && player.velocity.lengthSq() < 0.5;
      idleFor = slow ? idleFor + dt : 0;
      wispIn -= dt;
      if (wispIn <= 0 && !finale.started && ((idleFor > 6 && sincePickup > 14) || sincePickup > 45)) {
        wisp(ctx);
        wispIn = 5;
      }
    }
    prevChest.copy(chest); hasPrev = true;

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
