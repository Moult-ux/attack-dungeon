/**
 * Dressing of « L'Arène des Zombies » (docs/design/arene.md): a haunted cemetery on ONE round floating island, closed
 * all around by a tall wrought-iron fence (stone pillars, spikes, lanterns and jack-o'-lanterns on the pillars, four
 * locked gates). Nobody gets out: an invisible wall 12 m high stands on the fence ring (hero with double jump and glider,
 * thrown zombies). In the middle `level.tower`: a round stone dais with a step and a mausoleum obelisk topped by a big
 * lantern (the warm light of the arena). Graves at every zombie spawn (the stone just behind the point, outward, the
 * soft earth on it), a few more graves as cover, dead trees, candles; outside the fence: old graves, dead trees,
 * pumpkins on the rim.
 *
 * Gameplay objects are NOT built here (the zombies team builds the crates, potions and barrels): this file keeps 1.5 m
 * clear around every cache, potion, barrel and spawn (Colliders checks caches, potions and spawns in dev builds; the
 * barrels and the flagstone paths are kept clear by `free()` below).
 * Positions are polar around the island centre (degrees from +X toward +Z, metres).
 */
import * as THREE from 'three/webgpu';
import { ARENA_FENCE_RADIUS, ARENA_GATE_ANGLES } from '../core/level-arene';
import { getWorldLayout } from '../world';
import { arenaPaths } from '../world/layout';
import { C, type Dress, type Island, faceTo, trs } from './context';
import { N, bv, candles, deadTree, grave, pumpkin } from './night';

const RAD = Math.PI / 180;
/** yaw that turns local +Z outward at polar angle `deg` (local +X is then the tangent). */
const outward = (deg: number) => Math.PI / 2 - deg * RAD;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Fence: 32 bays of 11.25°, a gate bay centred on every ARENA_GATE_ANGLES entry. */
const BAYS = 32, BAY = 360 / BAYS;
const FENCE_H = 2.6, PILLAR = 0.62, PILLAR_H = 3.0, GATE_PILLAR = 0.9, GATE_PILLAR_H = 3.7;
/** Height of the invisible wall on the fence ring. */
const WALL_H = 12;
const PLUM = 0x8e55c8, TEAL = 0x2fa39c;

function distToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const vx = bx - ax, vz = bz - az, wx = px - ax, wz = pz - az;
  const t = Math.max(0, Math.min(1, (wx * vx + wz * vz) / (vx * vx + vz * vz || 1)));
  return Math.hypot(px - (ax + vx * t), pz - (az + vz * t));
}

export function dressArene(d: Dress, I: Island): void {
  const P = (deg: number, r: number): [number, number] => [I.x + Math.cos(deg * RAD) * r, I.z + Math.sin(deg * RAD) * r];
  const y = I.topY;
  const layout = getWorldLayout();
  const gy = (x: number, z: number) => layout?.groundAt(x, z)?.y ?? y;
  const zl = d.level.zombies;

  // ---- places that stay free: gameplay objects (with a margin), the hero's spawn, the dais, the paths
  const zones: { x: number; z: number; r: number }[] = [];
  if (zl) {
    for (const c of zl.caches) zones.push({ x: c.position[0], z: c.position[2], r: 2.3 });
    for (const p of zl.potions) zones.push({ x: p.position[0], z: p.position[2], r: 2.0 });
    for (const b of zl.barrels ?? []) zones.push({ x: b[0], z: b[2], r: 2.0 });
    for (const s of zl.spawns) zones.push({ x: s.position[0], z: s.position[2], r: 2.0 });
  }
  zones.push({ x: d.level.spawn.position[0], z: d.level.spawn.position[2], r: 3.4 });
  zones.push({ x: I.respawn[0], z: I.respawn[2], r: 3.4 });
  zones.push({ x: I.x, z: I.z, r: d.level.tower.platformRadius + 1.6 });
  const paths = arenaPaths(I, ARENA_FENCE_RADIUS, ARENA_GATE_ANGLES);
  const placed: { x: number; z: number; r: number }[] = [];
  const free = (x: number, z: number, rad: number): boolean => {
    for (const q of zones) if (Math.hypot(x - q.x, z - q.z) < q.r + rad) return false;
    for (const q of placed) if (Math.hypot(x - q.x, z - q.z) < q.r + rad) return false;
    for (const p of paths) for (let i = 0; i < p.length - 1; i++) if (distToSegment(x, z, p[i][0], p[i][1], p[i + 1][0], p[i + 1][1]) < 1.35 + rad) return false;
    return true;
  };
  const take = (x: number, z: number, r: number) => { placed.push({ x, z, r }); };

  buildMonument(d, I);
  buildFence(d, I);

  // ---- a grave at every spawn: the stone 1.8 m further out, the soft earth on the spawn point
  const kinds = [0, 1, 2, 0, 2, 1, 0, 2];
  zl?.spawns.filter((s) => s.island === I.id).forEach((s, i) => {
    const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
    const x = s.position[0] - fx * 1.8, z = s.position[2] - fz * 1.8;
    grave(d, x, y, z, s.yaw, kinds[i % kinds.length], 1.8);
    take(x, z, 0.7);
    if (i % 2 === 0) candles(d, x + fz * 0.95, y + 0.02, z - fx * 0.95, 3);
    else if (i % 4 === 1) pumpkin(d, x - fz * 0.95, y, z + fx * 0.95, 0.3, { lit: true, yaw: s.yaw + 0.3, low: true });
  });

  // ---- a few more graves as cover: little rows of two or three facing the centre (skipped where something must stay free)
  const rows: [number, number, number][] = [
    [58, 7.2, 2], [152, 7.4, 2], [212, 7.6, 2], [328, 7.4, 2], [268, 9.0, 1],
    [45, 15.0, 3], [103, 15.2, 2], [165, 15.0, 2], [228, 15.4, 3], [283, 15.2, 2], [345, 14.4, 2], [125, 19.6, 1], [305, 20.0, 1],
  ];
  let k = 0;
  for (const [deg, r, n] of rows) {
    for (let j = 0; j < n; j++) {
      const a = deg + ((j - (n - 1) / 2) * 1.45 / r) / RAD;
      const [x, z] = P(a, r);
      if (!free(x, z, 0.75)) continue;
      grave(d, x, y, z, faceTo(x, z, I.x, I.z) + (d.rand() - 0.5) * 0.25, (k++ * 7) % 3, 0);
      take(x, z, 0.7);
    }
    const [cx, cz] = P(deg + (n * 1.45 / 2 + 0.6) / r / RAD, r + 0.3);
    if (k % 2 === 0 && free(cx, cz, 0.2)) candles(d, cx, y, cz, 3);
  }

  // ---- dead trees inside (their crowns stay away from where the crates fall)
  for (const [deg, r, s] of [[72, 13.0, 0.95], [196, 7.0, 1.05], [318, 10.0, 1.0], [250, 19.6, 0.9], [20, 9.5, 0.85]] as const) {
    const [x, z] = P(deg, r);
    if (!free(x, z, 1.4)) continue;
    deadTree(d, x, y, z, s);
    take(x, z, 1.2);
  }
  // ---- jack-o'-lanterns and candles between the graves
  for (const [deg, r, s] of [[30, 13.6, 0.36], [84, 6.8, 0.32], [172, 9.5, 0.4], [236, 6.6, 0.34], [292, 9.4, 0.38], [352, 7.0, 0.33], [140, 18.8, 0.36]] as const) {
    const [x, z] = P(deg, r);
    if (!free(x, z, s + 0.2)) continue;
    pumpkin(d, x, y, z, s, { lit: true, yaw: faceTo(x, z, I.x, I.z) + (d.rand() - 0.5) * 0.6, low: true, collide: true });
    take(x, z, s + 0.2);
  }
  for (const [deg, r] of [[64, 11.2], [110, 7.2], [186, 14.8], [258, 12.6], [326, 16.6]] as const) {
    const [x, z] = P(deg, r);
    if (free(x, z, 0.3)) candles(d, x, y, z, 3 + (d.rand() < 0.5 ? 1 : 0));
  }

  // ---- outside the fence, on the rim: old graves (some knocked over), dead trees, pumpkins
  const rimR = (deg: number) => (layout?.shapeById.get(I.id)?.rim(deg * RAD) ?? I.radius) - 1.1;
  const out = (deg: number, r: number): [number, number, number] => {
    const rr = Math.min(r, rimR(deg)); const [x, z] = P(deg, rr); return [x, gy(x, z), z];
  };
  for (const [deg, r, s] of [[33, 24.6, 1.05], [79, 24.4, 0.9], [124, 24.8, 1.1], [163, 24.4, 0.95], [214, 24.7, 1.0], [254, 24.4, 0.9], [302, 24.8, 1.1], [343, 24.5, 0.95]] as const) {
    const [x, yy, z] = out(deg, r);
    deadTree(d, x, yy - 0.05, z, s, false);
  }
  let g = 0;
  for (let deg = 8; deg < 360; deg += 17 + ((deg * 7) % 9)) {
    if (ARENA_GATE_ANGLES.some((a) => Math.abs(((deg - a + 540) % 360) - 180) < 7)) continue;
    const [x, yy, z] = out(deg, 23.8 + ((deg * 13) % 7) * 0.12);
    const yaw = faceTo(x, z, I.x, I.z) + Math.PI + (d.rand() - 0.5) * 0.5;
    if (g++ % 4 === 3) {
      // a stone knocked over in the grass
      d.b.box(x, yy + 0.12, z, 0.8, 0.22, 1.1, d.rand() < 0.5 ? N.stone : N.stoneLight, { yaw, bevel: bv(0.05), pitch: 0.05 });
      d.b.blob(x + 0.3, yy + 0.18, z, 0.16, N.moss, { detail: 0, flat: true, scale: [1.3, 0.6, 0.8] });
    } else {
      grave(d, x, yy - 0.03, z, yaw, g % 3, 0);
    }
  }
  for (const [deg, r] of [[52, 23.7], [142, 23.6], [196, 23.8], [233, 23.6], [322, 23.7], [10, 23.9]] as const) {
    const [x, yy, z] = out(deg, r);
    pumpkin(d, x, yy, z, 0.42, { lit: d.rand() < 0.7, yaw: faceTo(x, z, I.x, I.z) + Math.PI + (d.rand() - 0.5), low: true });
  }
}

// =============================================================================================== centre
/**
 * `level.tower`: a round stone dais (radius platformRadius, 0.36 m high) with a step all around (0.18 m) and on it a
 * mausoleum obelisk (radius ≈ tower.radius) topped by a big lantern at about tower.height.
 */
function buildMonument(d: Dress, I: Island): void {
  const t = d.level.tower;
  const [bx, by, bz] = t.base;
  const PR = t.platformRadius, STEP = PR + 0.75;
  const { b, col } = d;
  const top = 0.36;
  b.with(trs(bx, by, bz), () => {
    // ---- dais: a step, then the platform; flagstone joints and a darker inlaid ring on top
    b.lathe(0, 0, 0, [[STEP + 0.05, -0.1], [STEP, 0.15], [STEP - 0.05, 0.18], [PR + 0.05, 0.18]], N.stoneDark, { sides: 28, flat: true, shadeBottom: 0.7 });
    b.lathe(0, 0, 0, [[PR, 0.18], [PR, top - 0.03], [PR - 0.04, top], [0.001, top]], N.stone, { sides: 28, flat: true });
    for (let k = 0; k < 12; k++) b.box(Math.cos(k * 30 * RAD) * (PR * 0.66), top + 0.004, Math.sin(k * 30 * RAD) * (PR * 0.66), PR * 0.66, 0.008, 0.05, N.stoneDark, { yaw: -k * 30 * RAD });
    b.lathe(0, 0, 0, [[PR - 0.35, top + 0.006], [PR - 0.55, top + 0.006]], 0x8f6fb8, { sides: 28 });
    for (let k = 0; k < 16; k++) { const a = (k + 0.5) * 22.5 * RAD; b.box(Math.cos(a) * (STEP - 0.37), 0.18 + 0.003, Math.sin(a) * (STEP - 0.37), 0.04, 0.006, 0.66, N.stoneDark, { yaw: -a + Math.PI / 2 }); }

    // ---- obelisk: plinth, die with plaques, cornice, tapered shaft, lantern cupola
    const y0 = top;
    b.box(0, y0 + 0.18, 0, 2.3, 0.36, 2.3, N.stoneDark, { bevel: bv(0.06), shadeBottom: 0.75 });
    b.box(0, y0 + 0.36 + 0.8, 0, 1.9, 1.6, 1.9, N.stone, { bevel: bv(0.05), shadeBottom: 0.78 });
    for (let k = 0; k < 4; k++) {
      b.with(trs(0, y0 + 1.16, 0, k * Math.PI / 2), () => {
        b.box(0, 0, 0.955, 1.2, 1.0, 0.04, N.stoneDark);
        b.box(0, 0.12, 0.985, 0.14, 0.62, 0.04, N.stoneLight);
        b.box(0, 0.24, 0.985, 0.46, 0.13, 0.04, N.stoneLight);
        // a little wreath under the cross
        for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2; b.blob(Math.cos(a) * 0.17, -0.3 + Math.sin(a) * 0.17, 1.0, 0.07, i % 2 ? N.moss : N.mossDark, { detail: 0, flat: true }); }
      });
    }
    b.box(0, y0 + 2.07, 0, 2.2, 0.22, 2.2, N.stoneLight, { bevel: bv(0.05) });
    b.box(0, y0 + 2.26, 0, 1.6, 0.18, 1.6, N.stone, { bevel: bv(0.04) });
    const s0 = y0 + 2.35, s1 = 5.7;
    b.cyl(0, s0, 0, 0.62 * Math.SQRT2, 0.4 * Math.SQRT2, s1 - s0, N.stoneLight, { sides: 4, yaw: Math.PI / 4, flat: true, shadeBottom: 0.8 });
    // ivy climbing the shaft on one face
    for (let i = 0; i < 13; i++) {
      const h = i * 0.15, w = 0.62 - 0.22 * (h / (s1 - s0));
      b.blob(0.16 * Math.sin(i * 0.9) - 0.12, s0 - 0.1 + h, w - 0.02, 0.15 - i * 0.006, i % 3 ? N.mossDark : N.moss, { detail: 0, flat: true, scale: [1.3, 0.9, 0.45], yaw: i });
    }
    // lantern cupola (the big warm light of the arena)
    b.box(0, s1 + 0.06, 0, 1.05, 0.12, 1.05, N.stoneDark, { bevel: bv(0.03) });
    for (const [cx, cz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) b.box(cx * 0.42, s1 + 0.55, cz * 0.42, 0.11, 0.9, 0.11, N.ironDark);
    b.box(0, s1 + 0.55, 0, 0.62, 0.78, 0.62, C.glass, { glow: 1.6, glowAt: 0.15 });
    b.box(0, s1 + 1.04, 0, 1.0, 0.1, 1.0, N.iron);
    b.cyl(0, s1 + 1.09, 0, 0.72, 0.02, 0.62, N.ironDark, { sides: 4, yaw: Math.PI / 4, flat: true });
    b.blob(0, s1 + 1.78, 0, 0.13, C.gold, { detail: 0 });
    b.box(0, s1 + 1.98, 0, 0.05, 0.3, 0.05, C.gold);
    b.box(0, s1 + 2.02, 0, 0.2, 0.05, 0.05, C.gold);
  });
  // the light: a big halo at the lantern and a wide warm pool on the dais and around it
  d.glows.light(bx, by + 6.25, bz, 4.4, 0.15, 9.5, by + top);
  d.lamps.push(V(bx, by + 6.25, bz));
  // candles and jack-o'-lanterns on the dais (small: hero and zombies walk around the obelisk)
  for (let k = 0; k < 4; k++) {
    const a = (45 + k * 90) * RAD;
    const x = bx + Math.cos(a) * 2.2, z = bz + Math.sin(a) * 2.2;
    if (k % 2) candles(d, x, by + top, z, 4, 0.1);
    else pumpkin(d, x, by + top, z, 0.3, { lit: true, yaw: Math.atan2(Math.cos(a), Math.sin(a)), low: true, onAt: 0.12 });
  }
  void I;

  // ---- collision (part of the contract: not clearance-checked)
  col.cylinder(bx, bz, by - 0.2, by + 0.18, STEP, 'dais step', 28, false);
  col.cylinder(bx, bz, by + 0.1, by + top, PR, 'dais', 28, false);
  col.boxAt(bx, by + top + 0.18, bz, 2.3, 0.36, 2.3, 0, 'obelisk plinth', false);
  col.boxAt(bx, by + top + 1.2, bz, 2.0, 1.7, 2.0, 0, 'obelisk die', false);
  col.cylinder(bx, bz, by + top + 2.0, by + t.height + 0.2, 0.85, 'obelisk shaft', 8, false);
}

// =============================================================================================== fence
/** The closed ring of wrought iron at ARENA_FENCE_RADIUS with its pillars and locked gates, and the invisible wall. */
function buildFence(d: Dress, I: Island): void {
  const { b, col, rand } = d;
  const y = I.topY, R = ARENA_FENCE_RADIUS;
  const low = d.quality.tier === 'low';
  const at = (deg: number, r: number): [number, number] => [I.x + Math.cos(deg * RAD) * r, I.z + Math.sin(deg * RAD) * r];
  const isGate = (deg: number) => ARENA_GATE_ANGLES.some((a) => Math.abs(((deg - a + 540) % 360) - 180) < 0.5);
  const chord = 2 * R * Math.sin((BAY / 2) * RAD), rc = R * Math.cos((BAY / 2) * RAD);

  for (let i = 0; i < BAYS; i++) {
    const a = i * BAY, gate = isGate(a);
    const [mx, mz] = at(a, rc), yaw = outward(a);
    b.with(trs(mx, y, mz, yaw), () => {
      if (!gate) {
        const L = chord - PILLAR;
        // low stone curb, two rails, bars with spikes (a bent or missing one here and there)
        b.box(0, 0.15, 0, L + 0.1, 0.3, 0.42, N.stoneDark, { bevel: bv(0.04), shadeBottom: 0.7 });
        b.box(0, 0.62, 0, L, 0.07, 0.07, N.iron);
        b.box(0, FENCE_H - 0.32, 0, L, 0.07, 0.07, N.iron);
        b.box(0, FENCE_H - 0.6, 0, L, 0.05, 0.05, N.iron);
        const n = Math.max(4, Math.round(L / (low ? 0.3 : 0.23)));
        for (let k = 1; k < n; k++) {
          if (rand() < 0.035) continue;
          const tx = -L / 2 + (k / n) * L, bend = rand() < 0.08 ? (rand() - 0.5) * 0.18 : 0;
          const hh = FENCE_H - 0.3 + (k % 2 ? 0 : 0.12);
          b.box(tx, 0.3 + hh / 2, 0, 0.045, hh, 0.045, N.iron, { roll: bend });
          b.cyl(tx - Math.sin(bend) * hh, 0.3 + hh - 0.02, 0, 0.065, 0.0, 0.2, N.ironDark, { sides: 4, roll: bend });
        }
        // little scrolls between the two top rails
        if (!low) for (let k = 0; k < n - 1; k += 2) {
          const tx = -L / 2 + ((k + 1.5) / n) * L;
          b.box(tx, FENCE_H - 0.46, 0, 0.13, 0.13, 0.035, N.ironDark, { roll: Math.PI / 4 });
        }
      } else {
        buildGate(d, chord - GATE_PILLAR);
      }
    });
    // invisible wall: nobody gets over it (hero with double jump and glider, thrown zombies)
    col.boxAt(mx, y + WALL_H / 2 - 0.2, mz, chord + 0.25, WALL_H + 0.4, 0.55, yaw, 'arena wall', false);
  }

  // ---- pillars at the bay edges; gate pillars are taller with a lantern; others alternate lantern / pumpkin / finial
  for (let i = 0; i < BAYS; i++) {
    const a = (i + 0.5) * BAY;
    const gate = isGate(a - BAY / 2) || isGate(a + BAY / 2);
    const [x, z] = at(a, R), yaw = outward(a);
    const W = gate ? GATE_PILLAR : PILLAR, H = gate ? GATE_PILLAR_H : PILLAR_H;
    b.with(trs(x, y, z, yaw), () => {
      b.box(0, 0.2, 0, W + 0.24, 0.4, W + 0.24, N.stoneDark, { bevel: bv(0.05) });
      b.box(0, H / 2, 0, W, H - 0.2, W, i % 3 ? N.stone : N.stoneLight, { bevel: bv(0.04), shadeBottom: 0.7 });
      b.box(0, H - 0.05, 0, W + 0.18, 0.16, W + 0.18, N.stoneLight, { bevel: bv(0.03) });
      if (gate) {
        b.box(0, H + 0.08, 0, W - 0.1, 0.12, W - 0.1, N.stoneDark);
        // inset panel facing the arena
        b.box(0, H * 0.48, -W / 2 - 0.005, W * 0.6, H * 0.5, 0.03, N.stoneDark);
      }
      if (rand() < 0.35) b.blob((rand() - 0.5) * W, 0.6 + rand() * 1.4, -W / 2, 0.2 + rand() * 0.12, N.moss, { detail: 0, flat: true, scale: [1, 0.9, 0.5] });
    });
    const topY = y + H + (gate ? 0.14 : 0.03);
    const kind = gate ? 'lantern' : i % 4 === 1 ? 'lantern' : i % 4 === 3 ? 'pumpkin' : 'finial';
    if (kind === 'lantern') {
      const s = gate ? 1.25 : 1;
      b.with(trs(x, topY, z, yaw), () => {
        b.box(0, 0.04 * s, 0, 0.36 * s, 0.08 * s, 0.36 * s, N.ironDark);
        b.box(0, 0.3 * s, 0, 0.3 * s, 0.42 * s, 0.3 * s, C.glass, { glow: 1.35, glowAt: 0.25 });
        for (const [cx, cz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) b.box(cx * 0.16 * s, 0.3 * s, cz * 0.16 * s, 0.04, 0.46 * s, 0.04, N.ironDark);
        b.cyl(0, 0.52 * s, 0, 0.3 * s, 0.02, 0.24 * s, N.ironDark, { sides: 4, yaw: Math.PI / 4 });
        b.blob(0, 0.8 * s, 0, 0.06 * s, C.gold, { detail: 0 });
      });
      d.glows.light(x, topY + 0.3 * s, z, gate ? 2.2 : 1.7, 0.25, gate ? 4.2 : 3.4, y);
      if (gate) d.lamps.push(V(x, topY + 0.3 * s, z));
    } else if (kind === 'pumpkin') {
      pumpkin(d, x, topY, z, 0.3, { lit: true, yaw: yaw + Math.PI + (rand() - 0.5) * 0.4, low: true, onAt: 0.2 });
    } else {
      b.cyl(x, topY, z, 0.2, 0.12, 0.18, N.stoneDark, { sides: 8 });
      b.blob(x, topY + 0.34, z, 0.2, N.stoneLight, { detail: 1 });
    }
    // pillars are solid even above the wall's foot (the wall is thinner than a pillar)
    col.boxAt(x, y + H / 2, z, W, H, W, yaw, 'fence pillar', false);
    // tattered banners hanging on the gate pillars, on the arena side
    if (gate) {
      const [bxp, bzp] = at(a, R - W / 2 - 0.06);
      d.cloth.banner(bxp, y + H - 0.3, bzp, yaw - Math.PI, 0.7, 1.8, i % 2 ? PLUM : TEAL, C.gold);
    }
  }
  // candles at the foot of the gate pillars, inside
  for (const g of ARENA_GATE_ANGLES) for (const s of [-1, 1]) {
    const [x, z] = at(g + s * (BAY / 2 + 1.6), R - 0.95);
    candles(d, x, y, z, 3, 0.15);
  }
}

/** A locked double gate in local frame (x along the fence, +Z outward), `L` metres between the pillars. */
function buildGate(d: Dress, L: number): void {
  const { b } = d;
  const low = d.quality.tier === 'low';
  const arch = (tx: number) => FENCE_H + 0.15 + 0.75 * Math.cos((tx / (L / 2)) * (Math.PI / 2));
  b.box(0, 0.06, 0, L + 0.2, 0.12, 0.6, N.stoneLight, { bevel: bv(0.03) });
  const n = Math.round(L / (low ? 0.3 : 0.22));
  for (let k = 1; k < n; k++) {
    const tx = -L / 2 + (k / n) * L, hh = arch(tx) - 0.12;
    b.box(tx, 0.12 + hh / 2, 0, 0.05, hh, 0.05, N.iron);
    b.cyl(tx, 0.12 + hh - 0.02, 0, 0.075, 0.0, 0.24, N.ironDark, { sides: 4 });
  }
  // frame of each leaf, rails, the arched top
  for (const s of [-1, 1]) {
    b.box(s * 0.04, 0.12 + (arch(0) - 0.12) / 2, 0, 0.09, arch(0) - 0.12, 0.08, N.ironDark);
    b.box(s * (L / 2 - 0.05), 0.12 + (arch(L / 2) - 0.12) / 2, 0, 0.09, arch(L / 2) - 0.12, 0.08, N.ironDark);
  }
  for (const ry of [0.45, 1.25]) b.box(0, ry, 0, L, 0.08, 0.07, N.iron);
  const seg = 8;
  for (let k = 0; k < seg; k++) {
    const t0 = -L / 2 + (k / seg) * L, t1 = -L / 2 + ((k + 1) / seg) * L;
    const y0 = arch(t0) - 0.2, y1 = arch(t1) - 0.2;
    b.box((t0 + t1) / 2, (y0 + y1) / 2, 0, Math.hypot(t1 - t0, y1 - y0) + 0.02, 0.08, 0.07, N.iron, { roll: Math.atan2(y1 - y0, t1 - t0) });
  }
  // a big chain and a padlock where the leaves meet
  for (let k = 0; k < 6; k++) {
    const ty = 1.0 + k * 0.1;
    b.box(((k % 2) - 0.5) * 0.16 * (k < 3 ? 1 : -1), ty, -0.06, 0.1, 0.05, 0.03, N.ironDark, { roll: k < 3 ? 0.6 : -0.6 });
  }
  b.box(0, 0.86, -0.08, 0.2, 0.22, 0.08, C.gold, { bevel: bv(0.02) });
  b.box(0, 1.01, -0.08, 0.12, 0.1, 0.03, C.bronze);
  // a crest at the top of the arch
  b.box(0, arch(0) + 0.05, 0, 0.36, 0.36, 0.05, N.ironDark, { roll: Math.PI / 4 });
  b.box(0, arch(0) + 0.05, 0.03, 0.16, 0.16, 0.04, C.gold, { roll: Math.PI / 4 });
}
