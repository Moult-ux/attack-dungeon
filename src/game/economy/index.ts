/**
 * Treasure in the world: chests, the coin fountain, loose coins, hints (glint, dusk halo, rattle, compass wisp), the
 * proximity of the shop and the « Feu d’artifice ». Part of the gameplay module: `game/index.ts` creates it in init()
 * and calls start() and update() (so it is frozen by the pause menu like the rest of the simulation, and NOT by the
 * shop screen). Design: docs/design/boutique.md § 2 – 3.
 *
 * Draw calls with everything on screen: chests 1 + balloons 1 + coins 1 + treasure FX 1 = 4 (sparks, the compass wisp
 * and the fireworks reuse the shared SparkPool / Finale). ≈ 5.6 k triangles for the 18 chests and 3 balloons,
 * 1 k for the 16 loose coins (+ 60 per flying coin), 0.2 k for the FX quads.
 *
 * The purse is credited at the touch (`economy.inFlight += n`, then `economy.openChest(id)`): quitting loses nothing.
 * Each flying coin that reaches the hero decrements `inFlight` and emits `coin:landed`, so the HUD (which shows
 * `coins − inFlight`) ticks up one coin at a time.
 */
import * as THREE from 'three/webgpu';
import { CHEST_TIERS } from '../../core/level';
import type { GameContext } from '../../core/types';
import type { Circles, Glows, Pillars } from '../auras';
import type { SparkPool } from '../particles';
import { FAR_FUTURE, PAL, type RGB } from '../shared';
import { BALLOON, CHEST } from './geometry';
import { Chests, POP_AT } from './chests';
import { Coins } from './coins';
import { FX, TreasureFx } from './fx';

export interface TreasureDeps {
  pool: SparkPool;
  glows: Glows;
  pillars: Pillars;
  circles: Circles;
  /** One firework rocket bursting at (x, y, z), launched from `groundY` (with its sounds). */
  firework(x: number, y: number, z: number, groundY: number): void;
}

export interface Treasure {
  /** After collision.build(): settle the chests on the ground, lay their contact shadows. */
  start(ctx: GameContext): void;
  /** Every simulated frame, after the crystals and before the spark pool is flushed. */
  update(dt: number, ctx: GameContext): void;
}

/** Height of the hero's chest above the feet (same as the crystals' pickup test). */
const CHEST_HEIGHT = 0.9;
const COIN_RADIUS = 1.5;
/** Loose coins lean toward the hero inside this radius (the magnet before the touch). */
const LEAN_RADIUS = 3.6;
/** The chest rattles inside this distance (m). */
const RATTLE = 3.0;
/** The prompt only comes up when the hero is on the ground and not running through. */
const SHOP_MAX_SPEED = 4;
/** Compass: seconds standing still before the first wisp, seconds between wisps. */
const COMPASS_IDLE = 2;
const COMPASS_EVERY = 4;
/** Flying-coin pool (the largest chest pays 50; a second chest opened meanwhile is credited at once if short). */
const FLYING = 72;
/** A chest opened from afar (debug hooks, tests) only fountains when the hero is this close. */
const FOUNTAIN_NEAR = 60;

const GOLD: RGB = [1.9, 1.05, 0.12];
const TURQ: RGB = [0.1, 1.5, 1.3];
const CONFETTI: readonly RGB[] = [[0.85, 0.07, 0.08], [0.96, 0.86, 0.66], [0.85, 0.07, 0.08], [1.0, 0.72, 0.12], [0.96, 0.86, 0.66]];

/** Squared distance from point (px, py, pz) to segment ab. */
function distSqToSegment(px: number, py: number, pz: number, a: THREE.Vector3, b: THREE.Vector3): number {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const apx = px - a.x, apy = py - a.y, apz = pz - a.z;
  const len = abx * abx + aby * aby + abz * abz;
  const t = len > 1e-8 ? Math.min(1, Math.max(0, (apx * abx + apy * aby + apz * abz) / len)) : 0;
  const dx = apx - abx * t, dy = apy - aby * t, dz = apz - abz * t;
  return dx * dx + dy * dy + dz * dz;
}

/**
 * Ground chests are solid (design § 2.3): one invisible box per chest (body + closed lid), registered in init() like
 * every other proxy. The box has NO bottom face, so a ray cast down from inside it finds the real ground (the seating
 * in start() and the placement checks of tools/scenarios/treasure.mjs rely on it). The touch radius (1.7 m) is larger
 * than the box, so a chest always opens before the hero bumps into it. Balloons stay walk-through (fly-through).
 */
function addChestColliders(ctx: GameContext, slots: readonly { pos: THREE.Vector3; yaw: number; scale: number; airborne: boolean }[]): void {
  const hw = CHEST.hw + CHEST.over, hd = CHEST.hd + CHEST.over, top = CHEST.hb + CHEST.hl;
  const pos: number[] = [], idx: number[] = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), sc = new THREE.Vector3();
  // 8 corners: bottom (y 0) then top; faces: four sides + the top (no bottom)
  const corners = [[-hw, 0, -hd], [hw, 0, -hd], [hw, 0, hd], [-hw, 0, hd], [-hw, top, -hd], [hw, top, -hd], [hw, top, hd], [-hw, top, hd]];
  const faces = [[0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7], [4, 5, 6, 7]];
  for (const s of slots) {
    if (s.airborne) continue;
    m.compose(s.pos, q.setFromAxisAngle(up, s.yaw), sc.setScalar(s.scale));
    const b = pos.length / 3;
    for (const c of corners) { v.set(c[0], c[1], c[2]).applyMatrix4(m); pos.push(v.x, v.y, v.z); }
    for (const f of faces) idx.push(b + f[0], b + f[1], b + f[2], b + f[0], b + f[2], b + f[3]);
  }
  if (!idx.length) return;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const proxy = new THREE.Mesh(g);
  proxy.name = 'treasure-colliders';
  ctx.collision.addStatic(proxy);
}

export function createTreasure(ctx: GameContext, deps: TreasureDeps): Treasure {
  const { level, economy, events } = ctx;
  const pool = deps.pool;
  const chests = new Chests(level);
  const loose = level.looseCoins;
  const coins = new Coins(loose.map((c) => c.position), FLYING);
  const nChest = chests.slots.length;
  const fx = new TreasureFx(nChest * 4 + 2 + 96, 96);

  // ---- FX quads, in drawing order: contact shadows, halos, light rays, glints, then the confetti pool
  const shadowFx = new Int16Array(nChest).fill(-1), haloFx = new Int16Array(nChest), raysFx = new Int16Array(nChest), glintFx = new Int16Array(nChest);
  for (const s of chests.slots) {
    if (!s.airborne) shadowFx[s.index] = fx.add(FX.shadow, s.pos.x, s.pos.y, s.pos.z, 0.78 * s.scale, [0, 0, 0], { extra: 1 });
  }
  for (const s of chests.slots) {
    // a pool of light on the ground (laid on the real surface in start()), or a glow behind a balloon chest
    haloFx[s.index] = s.airborne
      ? fx.add(FX.halo, s.pos.x, s.pos.y + 0.5 * s.scale, s.pos.z, 2.8 * s.scale, [1.25, 0.72, 0.12], { phase: s.index * 1.3, extra: 0 })
      : fx.add(FX.halo, s.pos.x, s.pos.y, s.pos.z, 1.7 * s.scale, [1.4, 0.75, 0.14], { phase: s.index * 1.3, extra: 1 });
  }
  for (const s of chests.slots) {
    const col: RGB = s.tier === 'royal' ? [1.2, 1.6, 1.2] : [2.2, 1.35, 0.35];
    raysFx[s.index] = fx.add(FX.rays, s.pos.x, s.pos.y + CHEST.hb * s.scale, s.pos.z, 2.6 * s.scale, col, { start: FAR_FUTURE, end: FAR_FUTURE, phase: s.index });
  }
  for (const s of chests.slots) {
    const period = 4 + ((s.index * 0.618) % 1) * 3; // 4–7 s
    glintFx[s.index] = fx.add(FX.glint, s.pos.x, s.pos.y + 0.78 * s.scale, s.pos.z, 1.15 * s.scale, [2.2, 1.5, 0.45], {
      phase: s.index * 2.71, period, extra: s.tier === 'royal' ? 2 : 1,
    });
  }
  fx.reserveConfetti();

  ctx.scene.add(chests.mesh, coins.mesh, fx.mesh);
  addChestColliders(ctx, chests.slots);
  if (chests.balloons) ctx.scene.add(chests.balloons);

  const slotById = new Map(chests.slots.map((s) => [s.id, s]));
  const looseIndex = new Map(loose.map((c, i) => [c.id, i]));

  // ---- the opening sequence: contact now, the pop (fountain, sparks, rays, confetti) POP_AT later
  const popAt = new Float64Array(nChest).fill(FAR_FUTURE);
  const popCoins = new Int16Array(nChest);
  const popCounted = new Uint8Array(nChest);
  /** Set just before economy.openChest / takeCoin when the touch came from here (coins counted in inFlight). */
  let touching = false;
  const leanK = new Float32Array(loose.length);
  const tmp = new THREE.Vector3(), mouth = new THREE.Vector3();

  const vibrate = (ms: number): void => { try { navigator.vibrate?.(ms); } catch { /* ignore */ } };

  events.on('chest:opened', (e) => {
    const s = slotById.get(e.id);
    if (!s) return;
    const now = ctx.elapsed;
    chests.open(s.index, now);
    fx.setEnd(glintFx[s.index], now);
    fx.setEnd(haloFx[s.index], now + POP_AT);
    popAt[s.index] = now + POP_AT;
    popCoins[s.index] = e.coins;
    popCounted[s.index] = touching ? 1 : 0;
    if (touching) vibrate(15);
  });

  events.on('coin:taken', (e) => {
    const i = looseIndex.get(e.id);
    if (i === undefined) return;
    if (touching) coins.takeLoose(i, ctx.elapsed, true);
    else {
      coins.hideLoose(i);
      sparkle(e.position.x, e.position.y, e.position.z, 5, GOLD);
    }
  });

  events.on('coins:changed', (e) => {
    if (e.reason !== 'sync') return;
    // A reset (« tout effacer » / tests): every chest of this run is closed and full again, coins back on the trails.
    for (const s of chests.slots) {
      if (economy.opened.has(s.id) || s.openedAt >= FAR_FUTURE) continue;
      chests.close(s.index);
      popAt[s.index] = FAR_FUTURE;
      fx.setTimes(glintFx[s.index], -100, FAR_FUTURE);
      fx.setTimes(haloFx[s.index], -100, FAR_FUTURE);
      fx.setTimes(raysFx[s.index], FAR_FUTURE, FAR_FUTURE);
    }
    for (let i = 0; i < loose.length; i++) if (!economy.taken.has(loose[i].id)) { coins.showLoose(i); leanK[i] = 0; }
    if (economy.inFlight === 0) coins.uncountAll();
  });

  // ---- « Feu d’artifice »: a bouquet of five rockets over the Marché, on the game clock (frozen by the pause)
  const rockets: number[] = [];
  events.on('shop:bought', (e) => {
    if (e.id !== 'fete:feu') return;
    for (let i = 0; i < 5; i++) rockets.push(ctx.elapsed + 0.15 + i * 0.32);
  });

  /** A small burst of gold sparks. */
  function sparkle(x: number, y: number, z: number, n: number, color: RGB): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = 1.2 + Math.random() * 2.4;
      pool.emit(x, y, z, Math.cos(a) * v, 2 + Math.random() * 3, Math.sin(a) * v, { life: 0.5 + Math.random() * 0.4, size: 0.22, color: i % 3 ? color : PAL.goldHot, drag: 2, gravity: 7, streak: 0.05 });
    }
  }

  /** The pop: lid springs, light bursts out, the fountain starts. */
  function pop(i: number, now: number, hero: THREE.Vector3): void {
    const s = chests.slots[i];
    const n = popCoins[i], counted = popCounted[i] === 1;
    popAt[i] = FAR_FUTURE;
    chests.mouth(i, now, mouth);
    const royal = s.tier === 'royal';
    // flash + a ring of sparks + glitter
    pool.emit(mouth.x, mouth.y + 0.1, mouth.z, 0, 0, 0, { life: 0.22, size: 1.7 * s.scale, color: royal ? PAL.cyanHot : PAL.goldHot });
    const ring = royal ? 22 : 16;
    for (let k = 0; k < ring; k++) {
      const a = (k / ring) * Math.PI * 2, v = 5.5 * s.scale;
      pool.emit(mouth.x, mouth.y, mouth.z, Math.cos(a) * v, 0.6, Math.sin(a) * v, { life: 0.45, size: 0.26, color: royal && k % 2 ? PAL.turquoise : PAL.goldHot, drag: 3.4, gravity: 0, streak: 0.06 });
    }
    for (let k = 0; k < 10; k++) {
      const a = Math.random() * Math.PI * 2, v = 0.6 + Math.random() * 1.4;
      pool.emit(mouth.x, mouth.y + 0.2, mouth.z, Math.cos(a) * v, 2.4 + Math.random() * 2, Math.sin(a) * v, { life: 1.2 + Math.random() * 0.6, size: 0.2, color: royal && k % 2 ? PAL.cyanHot : PAL.gold, drag: 1.2, gravity: -1.2, delay: Math.random() * 0.2 });
    }
    if (!s.airborne) fx.setTimes(raysFx[i], now, now + 1.6);
    if (s.airborne) {
      // the balloon pops into red and cream confetti; the chest hangs a moment, then drops into the clouds
      const by = s.pos.y + BALLOON.cy * s.scale;
      for (let k = 0; k < 64; k++) {
        const a = Math.random() * Math.PI * 2, el = (Math.random() - 0.3) * 1.6, v = 3 + Math.random() * 4;
        fx.confetto(s.pos.x + Math.cos(a) * 0.6, by + Math.sin(el) * 0.6, s.pos.z + Math.sin(a) * 0.6, Math.cos(a) * Math.cos(el) * v, Math.sin(el) * v + 2, Math.sin(a) * Math.cos(el) * v, CONFETTI[k % CONFETTI.length], Math.random() * 0.05);
      }
      pool.emit(s.pos.x, by, s.pos.z, 0, 0, 0, { life: 0.25, size: 4, color: PAL.white });
    }
    // the fountain (a debug open from far away only gives the coins, no show)
    const far = hero.distanceTo(mouth) > FOUNTAIN_NEAR;
    let made = 0;
    if (!far || counted) {
      const spacing = Math.min(0.03, 0.9 / Math.max(1, n));
      made = coins.fountain(mouth.x, mouth.y, mouth.z, s.yaw, n, spacing, s.pos.y + 0.02, s.airborne, now, counted);
    }
    // the pool was short: those coins land at once
    if (counted && made < n) land(n - made);
  }

  /** `n` counted coins reached the hero. */
  function land(n: number): void {
    if (n <= 0) return;
    economy.inFlight = Math.max(0, economy.inFlight - n);
    events.emit('coin:landed', { n, left: economy.inFlight });
  }

  const ARRIVE_SPARK = { life: 0.35, size: 0.22, color: PAL.goldHot as RGB, drag: 3, gravity: 3, streak: 0.04 };
  const onArrive = (x: number, y: number, z: number): void => {
    pool.emit(x, y, z, (Math.random() - 0.5) * 2, 1.5 + Math.random(), (Math.random() - 0.5) * 2, ARRIVE_SPARK);
  };

  // ---- compass (« Boussole à trésors »)
  const compass = { id: '', distance: 0, dx: 0, dy: 0, dz: 0 };
  let still = 0, wispIn = 0;
  function nearestClosed(from: THREE.Vector3): number {
    let best = -1, bestD = Infinity;
    for (let c = 0; c < nChest; c++) {
      const s = chests.slots[c];
      if (economy.opened.has(s.id)) continue;
      const d = s.pos.distanceToSquared(from);
      if (d < bestD) { bestD = d; best = s.index; }
    }
    return best;
  }
  function goldWisp(from: THREE.Vector3, target: THREE.Vector3): void {
    const dist = from.distanceTo(target);
    if (dist < 2.5) return;
    let dx = (target.x - from.x) / dist, dy = (target.y - from.y) / dist, dz = (target.z - from.z) / dist;
    dy = Math.max(-0.4, Math.min(0.6, dy));
    const l = Math.hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l;
    const sx = -dz, sz = dx;
    const N = Math.min(16, Math.max(6, Math.round(dist / 0.9)));
    for (let i = 0; i < N; i++) {
      const s = 1.2 + i * 0.7, w = Math.sin(i * 0.8) * 0.28, lift = Math.cos(i * 0.8) * 0.2 + 0.2;
      pool.emit(from.x + dx * s + sx * w, from.y + dy * s + lift, from.z + dz * s + sz * w, dx * 1.6, dy * 1.6 + 0.3, dz * 1.6, {
        life: 1.0, size: 0.36 - i * 0.01, color: i % 3 === 0 ? PAL.white : PAL.goldHot, drag: 1.4, gravity: -0.5, streak: 0.06, delay: i * 0.055,
      });
    }
  }

  const heroChest = new THREE.Vector3(), prev = new THREE.Vector3();
  let hasPrev = false;

  return {
    start(ctx) {
      // Seat each ground chest on whatever is really under it (± 0.3 m) and lay its contact shadow on that surface.
      const down = new THREE.Vector3(0, -1, 0), o = new THREE.Vector3();
      for (const s of chests.slots) {
        if (s.airborne) continue;
        const hit = ctx.collision.raycast(o.set(s.pos.x, s.pos.y + 0.6, s.pos.z), down, 0.95);
        if (hit && Math.abs(hit.point.y - s.pos.y) < 0.3) {
          chests.move(s.index, hit.point.y);
          const n = hit.normal.y > 0.5 ? hit.normal : down.set(0, 1, 0);
          fx.moveTo(shadowFx[s.index], s.pos.x, hit.point.y, s.pos.z, n.x, n.y, n.z);
          fx.moveTo(haloFx[s.index], s.pos.x, hit.point.y, s.pos.z, n.x, n.y, n.z);
          down.set(0, -1, 0);
        }
      }
      fx.flush();
    },

    update(dt, ctx) {
      const player = ctx.player, phase = ctx.game.phase, now = ctx.elapsed;
      const active = phase === 'playing' || phase === 'won';
      fx.begin(now);
      heroChest.copy(player.position); heroChest.y += CHEST_HEIGHT;

      // ---- touch: swept test like the crystals (a fast glide never tunnels through a chest); a longer jump is a teleport
      if (active && !economy.shop.open) {
        const swept = hasPrev && prev.distanceToSquared(heroChest) < 36;
        for (let c = 0; c < nChest; c++) {
          const s = chests.slots[c];
          if (economy.opened.has(s.id)) continue;
          const k = level.chests[c];
          const x = s.pos.x, y = s.pos.y + 0.5, z = s.pos.z;
          const d2 = swept ? distSqToSegment(x, y, z, prev, heroChest) : (x - heroChest.x) ** 2 + (y - heroChest.y) ** 2 + (z - heroChest.z) ** 2;
          if (d2 < k.radius * k.radius) {
            const n = CHEST_TIERS[s.tier].coins;
            economy.inFlight += n;
            touching = true;
            const ok = economy.openChest(s.id);
            touching = false;
            if (!ok) economy.inFlight = Math.max(0, economy.inFlight - n);
          }
        }
        for (let i = 0; i < loose.length; i++) {
          const k = loose[i];
          if (economy.taken.has(k.id)) continue;
          const x = k.position[0], y = k.position[1], z = k.position[2];
          const d2 = swept ? distSqToSegment(x, y, z, prev, heroChest) : (x - heroChest.x) ** 2 + (y - heroChest.y) ** 2 + (z - heroChest.z) ** 2;
          if (d2 < COIN_RADIUS * COIN_RADIUS) {
            economy.inFlight += 1;
            touching = true;
            const ok = economy.takeCoin(k.id);
            touching = false;
            if (!ok) economy.inFlight = Math.max(0, economy.inFlight - 1);
            continue;
          }
          // the magnet: a coin close to the hero leans toward him
          const d = Math.sqrt((x - heroChest.x) ** 2 + (y - heroChest.y) ** 2 + (z - heroChest.z) ** 2);
          const lean = d < LEAN_RADIUS ? 1 - d / LEAN_RADIUS : 0;
          if (Math.abs(lean - leanK[i]) > 0.02 || (lean === 0 && leanK[i] !== 0)) {
            leanK[i] = lean;
            coins.lean(i, lean, heroChest.x, heroChest.y, heroChest.z);
          }
        }
      }
      prev.copy(heroChest); hasPrev = true;

      // ---- the rattle of a closed chest when the hero comes close
      for (let c = 0; c < nChest; c++) {
        const s = chests.slots[c];
        if (s.openedAt < FAR_FUTURE) continue;
        const d = Math.hypot(s.pos.x - heroChest.x, s.pos.y + 0.5 - heroChest.y, s.pos.z - heroChest.z);
        chests.setNear(s.index, active && d < RATTLE ? Math.min(1, (RATTLE - d) / 1.2) : 0);
      }

      // ---- pops due now, then the flying coins
      for (let i = 0; i < nChest; i++) if (now >= popAt[i]) pop(i, now, heroChest);
      const arrived = coins.update(dt, now, heroChest.x, heroChest.y, heroChest.z, onArrive);
      if (arrived.counted > 0) land(arrived.counted);
      // nothing left flying but the HUD still waits for coins (pool short, reset…): settle the purse
      if (coins.flying === 0 && economy.inFlight > 0 && !anyPending()) land(economy.inFlight);
      // never show a negative purse (a purchase made while coins were still flying)
      if (economy.inFlight > economy.coins) economy.inFlight = Math.max(0, economy.coins);

      // ---- compass: nearest closed chest while the power is on; a gold wisp after standing still
      if (economy.loadout.powers.has('boussole') && active) {
        const best = nearestClosed(heroChest);
        if (best >= 0) {
          const s = chests.slots[best];
          compass.id = s.id;
          compass.dx = s.pos.x - player.position.x; compass.dy = s.pos.y - player.position.y; compass.dz = s.pos.z - player.position.z;
          compass.distance = Math.hypot(compass.dx, compass.dy, compass.dz);
          economy.compass = compass;
          const calm = player.grounded && player.velocity.lengthSq() < 0.5 && !economy.shop.open;
          still = calm ? still + dt : 0;
          wispIn -= dt;
          if (still >= COMPASS_IDLE && wispIn <= 0) {
            goldWisp(heroChest, tmp.set(s.pos.x, s.pos.y + 0.5 * s.scale, s.pos.z));
            wispIn = COMPASS_EVERY;
          }
          if (!calm) wispIn = 0;
        } else economy.compass = null;
      } else if (economy.compass) economy.compass = null;

      // ---- fireworks bought at the shop
      for (let i = rockets.length - 1; i >= 0; i--) {
        if (now < rockets[i]) continue;
        rockets.splice(i, 1);
        const fw = level.shop.fireworks, fx0 = fw[0], fy = fw[1], fz = fw[2];
        const a = Math.random() * Math.PI * 2, r = 3 + Math.random() * 8;
        deps.firework(fx0 + Math.cos(a) * r, fy + Math.random() * 10, fz + Math.sin(a) * r, fy - 28);
      }

      // ---- shop prompt: on the rug, on the ground, not running through; hysteresis so it does not flicker at the edge
      const rug = level.shop.rug;
      const d = Math.hypot(player.position.x - rug.position[0], player.position.z - rug.position[2]);
      const calm = player.grounded && Math.hypot(player.velocity.x, player.velocity.z) < SHOP_MAX_SPEED && Math.abs(player.position.y - rug.position[1]) < 1.2;
      const roaming = phase === 'playing' || (phase === 'won' && ctx.game.freeRoam);
      if (economy.shop.open) economy.setShopNear(true);
      else if (!roaming) economy.setShopNear(false);
      else if (economy.shop.near) economy.setShopNear(d < rug.leaveRadius && player.grounded);
      else economy.setShopNear(d < rug.radius && calm);

      fx.flush();
    },
  };

  function anyPending(): boolean {
    for (let i = 0; i < nChest; i++) if (popAt[i] < FAR_FUTURE && popCounted[i]) return true;
    return false;
  }
}
