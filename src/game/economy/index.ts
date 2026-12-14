/**
 * Treasure in the world: chests, the coin fountain, loose coins, hints, the compass, the proximity of the shop and
 * the « Feu d’artifice ». Part of the gameplay module: `game/index.ts` creates it in init() and calls start() and
 * update() (so it is frozen by the pause menu like the rest of the simulation, and NOT by the shop screen).
 *
 * THIS FILE IS A PLACEHOLDER written by the lead with the contract: plain boxes for the chests, plain discs for the
 * loose coins, touch-to-open with instant credit, the shop proximity test and the fireworks hook. It keeps the game
 * playable end to end while the real thing is built.
 * OWNER FROM HERE: the « economie » builder — replace the visuals and the feel (docs/design/boutique.md § Coffres,
 * § Pièces), keep the exported names and the rules (radii, phases, events, `ctx.economy` calls).
 *
 * Shared effect pools come through `TreasureDeps` (halos, pillars, magic circles, sparks: no new draw call for hints).
 */
import * as THREE from 'three/webgpu';
import type { GameContext } from '../../core/types';
import type { Circles, Glows, Pillars } from '../auras';
import type { SparkPool } from '../particles';
import { PAL } from '../shared';

export interface TreasureDeps {
  pool: SparkPool;
  glows: Glows;
  pillars: Pillars;
  circles: Circles;
  /** One firework rocket bursting at (x, y, z), launched from `groundY` (with its sounds). */
  firework(x: number, y: number, z: number, groundY: number): void;
}

export interface Treasure {
  /** After collision.build(): settle the chests on the ground, check the placement. */
  start(ctx: GameContext): void;
  /** Every simulated frame, after the crystals and before the spark pool is flushed. */
  update(dt: number, ctx: GameContext): void;
}

/** Height of the hero's chest above the feet (same as the crystals' pickup test). */
const CHEST_HEIGHT = 0.9;
const COIN_RADIUS = 1.5;
/** The prompt only comes up when the hero is on the ground and not running through. */
const SHOP_MAX_SPEED = 4;

const TIER_COLOR = { bois: 0xb8824a, dore: 0xf2b632, royal: 0x2a3fa8 } as const;

/** Squared distance from point (px, py, pz) to segment ab. */
function distSqToSegment(px: number, py: number, pz: number, a: THREE.Vector3, b: THREE.Vector3): number {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const apx = px - a.x, apy = py - a.y, apz = pz - a.z;
  const len = abx * abx + aby * aby + abz * abz;
  const t = len > 1e-8 ? Math.min(1, Math.max(0, (apx * abx + apy * aby + apz * abz) / len)) : 0;
  const dx = apx - abx * t, dy = apy - aby * t, dz = apz - abz * t;
  return dx * dx + dy * dy + dz * dz;
}

export function createTreasure(ctx: GameContext, deps: TreasureDeps): Treasure {
  const { level, economy } = ctx;
  const chests = level.chests, coins = level.looseCoins;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
  const UP = new THREE.Vector3(0, 1, 0);

  // ---- placeholder chests: one instanced box, tier colour, squashed flat once opened
  const chestMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.9, 0.7, 0.6).translate(0, 0.35, 0), new THREE.MeshStandardNodeMaterial({ roughness: 0.8 }), chests.length);
  chestMesh.name = 'fx-chests'; chestMesh.frustumCulled = false; chestMesh.castShadow = false; chestMesh.receiveShadow = true;
  const placeChest = (i: number): void => {
    const k = chests[i], open = economy.opened.has(k.id);
    const scale = k.tier === 'royal' ? 1.3 : k.tier === 'dore' ? 1.1 : 1;
    m.compose(p.set(...k.position), q.setFromAxisAngle(UP, k.yaw), s.set(scale, open ? scale * 0.35 : scale, scale));
    chestMesh.setMatrixAt(i, m);
    chestMesh.setColorAt(i, c.setHex(TIER_COLOR[k.tier]).multiplyScalar(open ? 0.5 : 1));
    chestMesh.instanceMatrix.needsUpdate = true;
    if (chestMesh.instanceColor) chestMesh.instanceColor.needsUpdate = true;
  };
  for (let i = 0; i < chests.length; i++) placeChest(i);

  // ---- placeholder loose coins: one instanced disc, hidden once taken
  const coinGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.07, 10).rotateX(Math.PI / 2);
  const coinMesh = new THREE.InstancedMesh(coinGeo, new THREE.MeshStandardNodeMaterial({ color: 0xf2b632, roughness: 0.5 }), Math.max(1, coins.length));
  coinMesh.name = 'fx-coins'; coinMesh.frustumCulled = false; coinMesh.castShadow = false;
  const placeCoin = (i: number): void => {
    const k = coins[i], gone = economy.taken.has(k.id);
    m.compose(p.set(...k.position), q.identity(), s.setScalar(gone ? 0 : 1));
    coinMesh.setMatrixAt(i, m);
    coinMesh.instanceMatrix.needsUpdate = true;
  };
  for (let i = 0; i < coins.length; i++) placeCoin(i);
  coinMesh.count = coins.length;
  ctx.scene.add(chestMesh, coinMesh);

  const sparkle = (x: number, y: number, z: number, n: number): void => {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = 1.5 + Math.random() * 3;
      deps.pool.emit(x, y, z, Math.cos(a) * v, 3 + Math.random() * 4, Math.sin(a) * v, { life: 0.7 + Math.random() * 0.5, size: 0.3, color: i % 3 ? PAL.gold : PAL.goldHot, drag: 1.5, gravity: 9, streak: 0.06 });
    }
  };

  // ---- state → visuals (also covers the debug hooks, which open chests without touching them)
  ctx.events.on('chest:opened', (e) => {
    const i = chests.findIndex((k) => k.id === e.id);
    if (i >= 0) placeChest(i);
    sparkle(e.position.x, e.position.y + 0.6, e.position.z, e.coins);
  });
  ctx.events.on('coin:taken', (e) => {
    const i = coins.findIndex((k) => k.id === e.id);
    if (i >= 0) placeCoin(i);
    sparkle(e.position.x, e.position.y, e.position.z, 4);
  });
  ctx.events.on('coins:changed', (e) => {
    if (e.reason !== 'sync') return; // save reset: everything is closed again
    for (let i = 0; i < chests.length; i++) placeChest(i);
    for (let i = 0; i < coins.length; i++) placeCoin(i);
  });

  // ---- « Feu d’artifice »: a bouquet over the Marché
  ctx.events.on('shop:bought', (e) => {
    if (e.id !== 'fete:feu') return;
    const [fx, fy, fz] = level.shop.fireworks;
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + Math.random();
      window.setTimeout(() => deps.firework(fx + Math.cos(a) * (4 + Math.random() * 8), fy + Math.random() * 10, fz + Math.sin(a) * (4 + Math.random() * 8), fy - 28), i * 260);
    }
  });

  const chest = new THREE.Vector3(), prev = new THREE.Vector3();
  let hasPrev = false;

  return {
    start() {
      // economie: snap each ground chest onto the collision world here (± 0.3 m) and warn when no ground is found.
    },

    update(_dt, ctx) {
      const player = ctx.player, phase = ctx.game.phase;
      const active = phase === 'playing' || phase === 'won';
      chest.copy(player.position); chest.y += CHEST_HEIGHT;

      if (active && !economy.shop.open) {
        // Swept test, like the crystals: a fast glide never tunnels through a chest. A longer jump is a teleport.
        const swept = hasPrev && prev.distanceToSquared(chest) < 36;
        for (let i = 0; i < chests.length; i++) {
          const k = chests[i];
          if (economy.opened.has(k.id)) continue;
          const x = k.position[0], y = k.position[1] + 0.5, z = k.position[2];
          const d2 = swept ? distSqToSegment(x, y, z, prev, chest) : (x - chest.x) ** 2 + (y - chest.y) ** 2 + (z - chest.z) ** 2;
          if (d2 < k.radius * k.radius) economy.openChest(k.id);
        }
        for (let i = 0; i < coins.length; i++) {
          const k = coins[i];
          if (economy.taken.has(k.id)) continue;
          const [x, y, z] = k.position;
          const d2 = swept ? distSqToSegment(x, y, z, prev, chest) : (x - chest.x) ** 2 + (y - chest.y) ** 2 + (z - chest.z) ** 2;
          if (d2 < COIN_RADIUS * COIN_RADIUS) economy.takeCoin(k.id);
        }
      }
      prev.copy(chest); hasPrev = true;

      // Shop prompt: on the rug, on the ground, not running through. Hysteresis so it does not flicker at the edge.
      const rug = level.shop.rug;
      const d = Math.hypot(player.position.x - rug.position[0], player.position.z - rug.position[2]);
      const calm = player.grounded && Math.hypot(player.velocity.x, player.velocity.z) < SHOP_MAX_SPEED && Math.abs(player.position.y - rug.position[1]) < 1.2;
      const roaming = phase === 'playing' || (phase === 'won' && ctx.game.freeRoam);
      if (economy.shop.open) economy.setShopNear(true);
      else if (!roaming) economy.setShopNear(false);
      else if (economy.shop.near) economy.setShopNear(d < rug.leaveRadius && player.grounded);
      else economy.setShopNear(d < rug.radius && calm);
    },
  };
}
