/**
 * Dressing of « La Nuit des Zombies » (docs/design/zombies.md): the haunted hamlet, its watchtower « La Tour du Guet »,
 * the old cemetery and its crypt, the pumpkin patch and the ruined chapel; lanterns along the rope bridges.
 *
 * Gameplay objects are NOT built here (the zombies team builds the weapon racks on `level.zombies.caches` and the
 * potion stands on `level.zombies.potions`): this file builds the setting around them and keeps 1.5 m clear around
 * every cache, potion and zombie spawn (checked in dev builds by Colliders, see colliders.ts).
 * Positions are polar around the island centre (degrees from +X toward +Z, metres) unless noted.
 */
import * as THREE from 'three/webgpu';
import { getWorldLayout } from '../world';
import { C, type Dress, type Island, faceTo, place, props, trs } from './context';
import {
  N, anvil, bv, candles, cart, deadTree, forge, grave, hangingLantern, hookLantern, ironFence, prismGeometry, pumpkin, scarecrow, shed, stick, vine, woodFence,
} from './night';

const RAD = Math.PI / 180;

function frame(I: Island) {
  const P = (deg: number, r: number): [number, number] => [I.x + Math.cos(deg * RAD) * r, I.z + Math.sin(deg * RAD) * r];
  return { P, y: I.topY };
}
/** yaw that turns local +Z outward at polar angle `deg`. */
const outward = (deg: number) => Math.PI / 2 - deg * RAD;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Night roofs: saturated, cosy colours that stay readable under the moon. */
const ROOF = {
  plum: new THREE.Color(0x8e55c8), teal: new THREE.Color(0x2fa39c), rust: new THREE.Color(0xd24f3c),
  mustard: new THREE.Color(0xe7a733), moss: new THREE.Color(0x5aa64a), slate: new THREE.Color(0x5f6fb0),
};

/** A kit house on the ring, door toward the centre, a little crooked. Returns its position. */
function crookedHouse(d: Dress, I: Island, name: string, deg: number, r: number, roof: THREE.Color, o: { scale?: number; turn?: number; lean?: number; lit?: number } = {}): [number, number] {
  const x = I.x + Math.cos(deg * RAD) * r, z = I.z + Math.sin(deg * RAD) * r;
  const lean = o.lean ?? (d.rand() - 0.5) * 0.07;
  place(d, name, x, I.topY, z, faceTo(x, z, I.x, I.z) + (o.turn ?? 0), { team: roof, scale: o.scale, roll: lean, pitch: (d.rand() - 0.5) * 0.03, lit: o.lit ?? 0.9 });
  return [x, z];
}

/** Two jack-o'-lanterns on either side of a door at (x, z) facing `yaw`, `w` metres apart, `f` metres in front. */
function doorPumpkins(d: Dress, x: number, y: number, z: number, yaw: number, w: number, f: number): void {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  for (const k of [-1, 1]) pumpkin(d, x + k * w * c + f * s, y, z - k * w * s + f * c, 0.32 + d.rand() * 0.1, { lit: true, yaw: yaw + (d.rand() - 0.5) * 0.6, low: true });
}

// =============================================================================================== watchtower
/**
 * « La Tour du Guet », built from `level.tower`: a stone base, a timber-framed upper storey, a wooden platform whose
 * top is exactly at base.y + height (radius platformRadius) with a low railing open toward the chapel, and a tall
 * lantern post with a pennant at its edge. The centre of the platform stays clear (the crossbow cache).
 */
export function buildWatchtower(d: Dress): void {
  const t = d.level.tower;
  const [bx, by, bz] = t.base;
  const H = t.height, R = t.radius, PR = t.platformRadius;
  const { b, col, rand } = d;
  const at = (deg: number, r: number): [number, number] => [Math.cos(deg * RAD) * r, Math.sin(deg * RAD) * r];
  const toSquare = Math.atan2(-bz, -bx) / RAD;
  const chapel = d.level.islands.find((i) => i.theme === 'chapelle');
  const toChapel = chapel ? Math.atan2(chapel.z - bz, chapel.x - bx) / RAD : toSquare + 60;
  const STONE_TOP = 9.6, WOOD_TOP = H - 3.4;

  b.with(trs(bx, by, bz), () => {
    // ---- stone base (octagonal, a touch tapered) with loose blocks
    b.lathe(0, 0, 0, [[R + 0.7, 0], [R + 0.7, 0.7], [R + 0.4, 1.0], [R + 0.15, STONE_TOP - 0.4], [R + 0.45, STONE_TOP], [R + 0.45, STONE_TOP + 0.35], [R + 0.2, STONE_TOP + 0.35]], N.stone, { sides: 8, flat: true, shadeBottom: 0.66 });
    for (let i = 0; i < 26; i++) {
      const a = rand() * 360, yy = 1.4 + rand() * (STONE_TOP - 2.4), [x, z] = at(a, R + 0.18);
      b.box(x, yy, z, 0.7 + rand() * 0.6, 0.4, 0.3, rand() < 0.5 ? N.stoneLight : N.stoneDark, { yaw: outward(a), bevel: bv(0.06) });
    }
    // ---- door toward the square, with a lamp
    {
      const [x, z] = at(toSquare, R + 0.3);
      b.with(trs(x, 0, z, outward(toSquare)), () => {
        b.box(0, 1.35, 0, 2.1, 2.7, 0.6, N.stoneDark, { bevel: bv(0.1) });
        b.drum(0, 2.7, 0, 1.05, 0.6, N.stoneDark, { sides: 14 });
        b.box(0, 1.15, 0.2, 1.4, 2.3, 0.35, C.woodDark, { bevel: bv(0.04) });
        b.drum(0, 2.3, 0.2, 0.7, 0.35, C.woodDark, { sides: 12 });
        for (const sy of [0.6, 1.8]) b.box(0, sy, 0.39, 1.3, 0.1, 0.04, C.iron);
        b.blob(0.42, 1.2, 0.42, 0.08, C.gold, { detail: 0 });
        b.box(1.3, 2.9, 0.35, 0.08, 0.08, 0.55, C.iron);
      });
    }
    // ---- timber-framed storey
    const RW = R + 0.32;
    b.lathe(0, 0, 0, [[RW, STONE_TOP + 0.3], [RW, WOOD_TOP]], 0xb07a4c, { sides: 8, flat: true, shadeBottom: 0.8 });
    for (let k = 0; k < 8; k++) {
      const a = k * 45 + 22.5, [x, z] = at(a, RW * Math.cos(Math.PI / 8) + 0.06);
      const [cx, cz] = at(a - 22.5, RW + 0.1);
      b.box(cx, (STONE_TOP + WOOD_TOP) / 2 + 0.15, cz, 0.26, WOOD_TOP - STONE_TOP, 0.26, C.woodDark);
      // a cross brace on every other face, a lit window on the others
      if (k % 2 === 0) {
        b.box(x, (STONE_TOP + WOOD_TOP) / 2 + 0.2, z, 0.16, (WOOD_TOP - STONE_TOP) * 1.05, 0.12, C.woodDark, { yaw: outward(a), roll: 0.55 });
      } else {
        b.with(trs(x, STONE_TOP + 2.9, z, outward(a)), () => {
          b.box(0, 0, 0.02, 1.0, 1.3, 0.14, C.woodDark);
          b.box(0, 0, 0.06, 0.74, 1.04, 0.1, C.glass, { glow: 1.15, glowAt: 0.35 + k * 0.03 });
          b.box(0, 0, 0.12, 0.08, 1.04, 0.04, C.woodDark);
          for (const s of [-1, 1]) b.box(s * 0.78, 0, 0.1, 0.5, 1.3, 0.06, k === 3 ? C.red : ROOF.teal.getHex(), { yaw: s * 0.35 });
        });
      }
    }
    for (const yy of [STONE_TOP + 0.35, (STONE_TOP + WOOD_TOP) / 2, WOOD_TOP - 0.1]) b.lathe(0, 0, 0, [[RW + 0.05, yy - 0.12], [RW + 0.16, yy - 0.08], [RW + 0.16, yy + 0.08], [RW + 0.05, yy + 0.12]], C.woodDark, { sides: 8, flat: true });
    // ---- struts carrying the platform
    for (let k = 0; k < 12; k++) {
      const a = k * 30 + 15, [x0, z0] = at(a, RW), [x1, z1] = at(a, PR - 0.35);
      stick(d, [x0, WOOD_TOP - 1.9, z0], [x1, H - 0.45, z1], 0.14, 0.14, C.woodDark, 4);
    }
    b.lathe(0, 0, 0, [[RW, WOOD_TOP - 0.1], [RW + 0.5, WOOD_TOP + 0.4], [PR - 0.3, H - 0.5]], 0x9a6a40, { sides: 12, flat: true, shadeBottom: 0.7 });
    // ---- platform (planks, top exactly at H)
    b.lathe(0, 0, 0, [[PR - 0.3, H - 0.5], [PR + 0.08, H - 0.45], [PR + 0.08, H - 0.06], [PR, H], [0.001, H]], C.woodLight, { sides: 16, flat: true });
    for (let k = 0; k < 8; k++) b.box(0, H + 0.006, 0, PR * 2 - 0.3, 0.01, 0.05, C.wood, { yaw: k * Math.PI / 8 });
    b.lathe(0, 0, 0, [[1.7, H + 0.008], [1.55, H + 0.008]], C.gold, { sides: 16 });

    // ---- railing: posts every 22.5°, a wide opening toward the chapel (glide from here!) and a smaller one opposite
    const open = (a: number) => Math.abs(((a - toChapel + 540) % 360) - 180) < 26 || Math.abs(((a - (toChapel + 180) + 540) % 360) - 180) < 12;
    const RR = PR - 0.22;
    for (let k = 0; k < 16; k++) {
      const a0 = k * 22.5, a1 = a0 + 22.5;
      const [x0, z0] = at(a0, RR), [x1, z1] = at(a1, RR);
      if (!open(a0) || !open(a0 - 22.5)) b.box(x0, H + 0.55, z0, 0.2, 1.1, 0.2, C.woodDark);
      if (open(a0 + 11.25)) continue;
      const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, len = Math.hypot(x1 - x0, z1 - z0) + 0.1, yaw = outward(a0 + 11.25);
      b.box(mx, H + 0.55, mz, len, 0.08, 0.08, C.wood, { yaw });
      b.box(mx, H + 1.02, mz, len, 0.12, 0.14, C.woodLight, { yaw });
    }
    // ---- lantern post at the back edge (away from the updraft and the chapel), with a pennant
    const la = toSquare + 180 + 20;
    {
      const [x, z] = at(la, PR - 0.45), [ax, az] = at(la, PR - 1.5);
      b.box(x, H + 2.0, z, 0.26, 4.0, 0.26, C.woodDark);
      b.box((x + ax) / 2, H + 3.8, (z + az) / 2, 0.14, 0.14, 1.3, C.woodDark, { yaw: outward(la) });
      stick(d, [x, H + 3.0, z], [(x + ax) / 2, H + 3.78, (z + az) / 2], 0.06, 0.06, C.woodDark, 4);
      b.blob(x, H + 4.1, z, 0.13, C.gold, { detail: 0 });
    }
    // lanterns on the two railing posts framing the chapel opening
    for (const s of [-1, 1]) {
      const a = toChapel + s * 30, [x, z] = at(a, RR);
      b.box(x, H + 1.25, z, 0.22, 0.4, 0.22, C.glass, { glow: 1.25, glowAt: 0.35 });
      b.cyl(x, H + 1.45, z, 0.2, 0.02, 0.18, C.iron, { sides: 4, yaw: Math.PI / 4 });
      d.glows.light(bx + x, by + H + 1.25, bz + z, 1.4, 0.35);
    }
  });
  // the big lantern hanging from the post's arm, and the pennant (world space)
  {
    const la = toSquare + 180 + 20;
    const [x, z] = at(la, PR - 0.45), [ax, az] = at(la, PR - 1.5);
    hangingLantern(d, bx + ax, by + H + 3.75, bz + az, 1.7, 0.3);
    d.glows.light(bx + ax, by + H + 2.75, bz + az, 3.4, 0.3, 4.5, by + H);
    d.lamps.push(V(bx + ax, by + H + 2.75, bz + az));
    d.cloth.poleFlag(bx + x, by + H + 3.05, bz + z, 2.2, 0.85, ROOF.plum.getHex(), { tail: 0.3, stripe: C.gold });
  }
  // door lamp (world space)
  {
    const a = toSquare * RAD, x = bx + Math.cos(a) * (R + 0.95) + Math.cos(a + Math.PI / 2) * 1.3, z = bz + Math.sin(a) * (R + 0.95) + Math.sin(a + Math.PI / 2) * 1.3;
    hangingLantern(d, x, by + 2.95, z, 1, 0.35);
    d.lamps.push(V(x, by + 2.4, z));
  }

  // ---- collision (the shaft and the platform are part of the contract: not clearance-checked)
  col.cylinder(bx, bz, by, by + 1.0, R + 0.7, 'tower plinth', 8, false);
  col.cylinder(bx, bz, by, by + STONE_TOP + 0.3, R + 0.42, 'tower base', 8, false);
  col.cylinder(bx, bz, by + STONE_TOP, by + H - 0.6, R + 0.45, 'tower storey', 8, false);
  col.cylinder(bx, bz, by + H - 0.6, by + H, PR + 0.05, 'tower platform', 16, false);
  for (let k = 0; k < 16; k++) {
    const a0 = k * 22.5, am = a0 + 11.25;
    if (Math.abs(((am - toChapel + 540) % 360) - 180) < 26 || Math.abs(((am - (toChapel + 180) + 540) % 360) - 180) < 12) continue;
    const [x, z] = at(am, PR - 0.22);
    col.boxAt(bx + x, by + H + 0.55, bz + z, 2 * (PR - 0.22) * Math.sin(Math.PI / 16) + 0.15, 1.1, 0.25, outward(am), 'tower railing', false);
  }
  {
    const [x, z] = at(toSquare + 200, PR - 0.45);
    col.boxAt(bx + x, by + H + 2.0, bz + z, 0.3, 4.0, 0.3, 0, 'tower lantern post', false);
  }
}

// =============================================================================================== hamlet
export function dressHameau(d: Dress, I: Island): void {
  const { P, y } = frame(I);

  // ---- crooked houses around the square (gaps: bridges at -14° and 208°, the tower at 240°, the spawn at 90°,
  // the view toward the chapel at 125–165°, the rim spawns at 15 + 60k°)
  const hA = crookedHouse(d, I, 'home_A', 32, 18.2, ROOF.plum, { turn: 0.15, lean: 0.05 });
  const hB = crookedHouse(d, I, 'home_B', 60, 19.2, ROOF.teal, { turn: -0.1, lean: -0.045 });
  const tav = crookedHouse(d, I, 'tavern', 110, 19.4, ROOF.rust, { scale: 0.8, turn: 0.12, lean: 0.03, lit: 1 });
  const hC = crookedHouse(d, I, 'home_B', 278, 19.0, ROOF.mustard, { turn: 0.18, lean: 0.06 });
  const hD = crookedHouse(d, I, 'home_A', 4, 19.6, ROOF.slate, { turn: -0.2, lean: -0.06 });
  crookedHouse(d, I, 'blacksmith', 300, 21.0, ROOF.moss, { scale: 0.75, turn: -0.05, lean: 0.02 });
  // a burnt-out ruin on the way to the pumpkin patch
  { const [x, z] = P(176, 20.6); place(d, 'destroyed', x, y, z, faceTo(x, z, I.x, I.z) + 0.4, { scale: 0.62, collide: 1.0 }); }
  d.smoke.chimney(tav[0] + 1.2, y + 9.1, tav[1] - 0.6, 4, 1.0, 6);
  d.smoke.chimney(hB[0], y + 9.2, hB[1], 3, 0.9, 6);

  // ---- the well near the spawn, jack-o'-lanterns on its rim
  {
    const x = I.x + 3.6, z = I.z + 1.0;
    place(d, 'well', x, y, z, faceTo(x, z, 0, 8), { scale: 0.62, team: ROOF.rust, collide: 1.2 });
    pumpkin(d, x - 1.75, y, z + 0.9, 0.36, { lit: true, yaw: faceTo(x, z, 0, 8) - 0.4, low: true, collide: true });
    props(d, x, y, z, faceTo(x, z, 0, 8) + Math.PI, [['bucket_water', 1.7, 0.6, 0, 1.2], ['bucket_empty', 1.4, 1.2, 0.5, 1.1]]);
  }

  // ---- lanterns around the square
  for (const [deg, r, arm] of [[20, 9.6, 200], [140, 9.4, -40], [200, 9.6, 20], [300, 10.2, 120], [40, 10.6, 220]] as const) {
    const [x, z] = P(deg, r); hookLantern(d, x, y, z, arm * RAD);
  }

  // ---- doorsteps: pumpkins, barrels, crates
  const doors: [[number, number], number, number][] = [[hA, 1.7, 3.9], [hB, 2.0, 5.0], [hC, 2.0, 5.0], [hD, 1.7, 3.9], [tav, 2.4, 5.6]];
  for (const [h, w, f] of doors) doorPumpkins(d, h[0], y, h[1], faceTo(h[0], h[1], I.x, I.z), w, f);
  props(d, tav[0], y, tav[1], faceTo(tav[0], tav[1], I.x, I.z), [['barrel', -4.0, 5.2], ['barrel', -4.9, 4.6, 0.5], ['barrel', -4.4, 4.9, 1, 1, 1.05], ['crate_A_big', 4.2, 5.0, 0.3]]);
  props(d, hC[0], y, hC[1], faceTo(hC[0], hC[1], I.x, I.z), [['resource_lumber', -4.4, 3.2, 0.3, 1.0], ['wheelbarrow', 4.2, 3.6, -0.7, 1.4]]);

  // ---- the blacksmith's corner around the sword cache (the rack itself is not built here)
  {
    const cache = d.level.zombies?.caches.find((c) => c.id === 'w_epee');
    const [cx, , cz] = cache ? cache.position : [12.5, y, -9];
    const fy = cache ? cache.yaw : 0, fx = Math.sin(fy), fz = Math.cos(fy), rx = Math.cos(fy), rz = -Math.sin(fy);
    // everything stays on the forge side (right of the rack, seen from the square): the lane from the square to the
    // rim at 315° (a `bord` spawn) runs past its left and stays free
    const at = (r: number, f: number): [number, number] => [cx + rx * r + fx * f, cz + rz * r + fz * f];
    { const [x, z] = at(0.6, -1.95); anvil(d, x, y, z, fy + 0.5); }
    { const [x, z] = at(2.7, -0.9); forge(d, x, y, z, fy - 0.35); }
    props(d, cx, y, cz, fy, [['barrel', 2.6, -2.7], ['bucket_water', 1.4, -3.1, 0, 1.2], ['resource_stone', 4.4, 0.7, 0.4, 0.7]]);
    // a grindstone behind
    const [gx, gz] = at(-0.4, -3.5);
    d.b.drum(gx, y + 0.75, gz, 0.55, 0.22, N.stoneLight, { sides: 12, yaw: fy + 1.2 });
    d.b.box(gx, y + 0.3, gz, 0.25, 0.6, 0.9, C.woodDark, { yaw: fy + 1.2 });
    d.col.cylinder(gx, gz, y, y + 1.2, 0.5, 'grindstone', 6);
  }

  // ---- carts, a hay pile and fences on the side of the pumpkin patch
  { const [x, z] = P(183, 14.5); cart(d, x, y, z, faceTo(x, z, I.x, I.z) + 1.9, 'pumpkins'); }
  { const [x, z] = P(290, 12.0); cart(d, x, y, z, faceTo(x, z, I.x, I.z) - 1.2, 'hay'); }
  { const [x, z] = P(224, 22.5); props(d, x, y, z, 0.8, [['crate_long_C', 0, 0, 0.2], ['crate_long_empty', 0.4, 1.5, -0.3], ['barrel', 1.8, -0.6]]); }

  // ---- the chapel-facing garden: an old fence, a dead tree, pumpkins (the potion stand stands on its lawn)
  woodFence(d, [P(148, 23.2), P(156, 23.4), P(164, 23.0)], y);
  { const [x, z] = P(170, 23.5); deadTree(d, x, y, z, 1.05); }
  { const [x, z] = P(150, 16.5); pumpkin(d, x, y, z, 0.5, { lit: true, yaw: faceTo(x, z, I.x, I.z), collide: true }); }

  // ---- dead trees between the houses and around the rim
  for (const [deg, r, s] of [[47, 23.4, 1.0], [96, 23.0, 0.9], [252, 21.8, 1.15], [303, 23.4, 0.95], [5, 25.8, 0.85], [185, 25.0, 0.9]] as const) {
    const [x, z] = P(deg, r); deadTree(d, x, y, z, s);
  }
  // pumpkins scattered on the lawns
  for (const [deg, r, s] of [[42, 14.0, 0.42], [71, 13.2, 0.36], [205, 13.5, 0.4], [118, 13.0, 0.34], [332, 12.5, 0.38]] as const) {
    const [x, z] = P(deg, r); pumpkin(d, x, y, z, s, { lit: d.rand() < 0.6, yaw: faceTo(x, z, I.x, I.z) + (d.rand() - 0.5), low: true, collide: true });
  }

  // ---- the paths to the bridges: jack-o'-lanterns in pairs
  for (const b of d.level.bridges) {
    const end = Math.hypot(b.from[0] - I.x, b.from[2] - I.z) < I.radius + 2 ? b.from : b.to;
    const dx = end[0] - I.x, dz = end[2] - I.z, L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L;
    for (const f of [0.55, 0.78]) for (const s of [-1, 1]) {
      const x = I.x + ux * L * f - uz * s * 2.4, z = I.z + uz * L * f + ux * s * 2.4;
      pumpkin(d, x, y, z, 0.34, { lit: true, yaw: Math.atan2(uz * s, -ux * s) + (d.rand() - 0.5) * 0.5, low: true });
    }
  }
}

// =============================================================================================== bridges
/** Lantern posts at both mouths of every rope bridge, and little lanterns hanging from the hand ropes. */
export function dressBridges(d: Dress): void {
  const layout = getWorldLayout();
  if (!layout) return;
  const gate = d.level.islands.find((i) => i.theme === 'cimetiere');
  for (const c of layout.bridges) {
    const half = c.def.width / 2, lx = -c.dz, lz = c.dx;
    for (const end of [0, 1] as const) {
      const p = c.point(end), back = end === 0 ? -0.3 : 0.3;
      const side = end === 0 ? 1 : -1;
      // the cemetery has its own gate posts with lanterns; elsewhere a lantern post beside the mouth (out of its clear zone)
      if (gate && Math.hypot(p[0] - gate.x, p[2] - gate.z) < gate.radius + 3) continue;
      const x = p[0] + lx * side * 4.2 + c.dx * back, z = p[2] + lz * side * 4.2 + c.dz * back;
      const gy = layout.groundAt(x, z)?.y ?? p[1];
      hookLantern(d, x, gy, z, Math.atan2(-lx * side, -lz * side), 2.9);
      const px = p[0] - lx * side * (half + 0.9) + c.dx * back * 0.7, pz = p[2] - lz * side * (half + 0.9) + c.dz * back * 0.7;
      const py = layout.groundAt(px, pz)?.y ?? p[1];
      pumpkin(d, px, py, pz, 0.36, { lit: true, yaw: Math.atan2(c.dx * (end === 0 ? 1 : -1), c.dz * (end === 0 ? 1 : -1)), low: true });
    }
    // lanterns hanging from the hand ropes (same rope height as world/bridges.ts)
    const handH = (s: number) => 0.95 + 0.32 * (2 * s - 1) ** 2;
    [0.28, 0.5, 0.72].forEach((s, i) => {
      const side = i % 2 ? -1 : 1, p = c.point(s);
      const x = p[0] + lx * side * (half + 0.14), z = p[2] + lz * side * (half + 0.14);
      hangingLantern(d, x, p[1] + handH(s) - 0.02, z, 0.8, 0.36);
    });
  }
}

// =============================================================================================== cemetery
/** Stone mausoleum whose open door (local +Z) shows the inside; the axe cache stands at its centre (not built here). */
function crypt(d: Dress, x: number, y: number, z: number, yaw: number): void {
  const { b, col } = d;
  const W = 5.4, D = 5.8, HW = 3.5, T = 0.5, DW = 2.3, DH = 2.85;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const L = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
  b.with(trs(x, y, z, yaw), () => {
    // flush floor (the axe rack stands on the ground level), a low plinth around the walls only
    b.box(0, 0.025, 0, W - 2 * T + 0.02, 0.05, D - 2 * T + 0.02, 0x7d7896);
    for (const sx of [-1, 1]) b.box(sx * (W / 2 - T / 2), 0.1, 0, T + 0.3, 0.2, D + 0.3, N.stoneDark, { bevel: bv(0.04) });
    b.box(0, 0.1, -D / 2 + T / 2, W + 0.3, 0.2, T + 0.3, N.stoneDark, { bevel: bv(0.04) });
    b.box(0, HW / 2, -D / 2 + T / 2, W, HW, T, N.stone, { shadeBottom: 0.72 });
    for (const sx of [-1, 1]) b.box(sx * (W / 2 - T / 2), HW / 2, 0, T, HW, D, N.stone, { shadeBottom: 0.72 });
    const pw = (W - DW) / 2;
    for (const sx of [-1, 1]) b.box(sx * (DW / 2 + pw / 2), HW / 2, D / 2 - T / 2, pw, HW, T, N.stoneLight, { shadeBottom: 0.72 });
    b.box(0, DH + (HW - DH) / 2, D / 2 - T / 2, DW, HW - DH, T, N.stoneLight);
    // arch trim around the door top
    for (let i = 0; i <= 6; i++) {
      const a = (i / 6) * Math.PI;
      b.box(Math.cos(a) * (DW / 2 + 0.12), DH - 0.55 + Math.sin(a) * 0.62, D / 2 + 0.04, 0.34, 0.3, 0.2, i % 2 ? N.stoneDark : N.stone, { roll: a - Math.PI / 2, bevel: bv(0.04) });
    }
    // columns, cornice, gable roof, a little cross
    for (const sx of [-1, 1]) {
      b.cyl(sx * (DW / 2 + 0.55), 0.16, D / 2 + 0.38, 0.24, 0.2, HW - 0.3, N.stoneLight, { sides: 10 });
      b.box(sx * (DW / 2 + 0.55), HW - 0.08, D / 2 + 0.38, 0.6, 0.2, 0.6, N.stone, { bevel: bv(0.04) });
    }
    b.box(0, HW + 0.08, 0.2, W + 0.5, 0.22, D + 0.9, N.stoneDark, { bevel: bv(0.05) });
    b.geo(prismGeometry(W + 0.7, 1.5, D + 1.0), trs(0, HW + 0.18, 0.2), 0x6f6a96, { shadeBottom: 0.8 });
    b.geo(prismGeometry(W - 0.6, 1.0, 0.1), trs(0, HW + 0.32, D / 2 + 0.72), N.stoneLight);
    b.box(0, HW + 2.0, D / 2 + 0.6, 0.16, 0.8, 0.16, N.stoneLight);
    b.box(0, HW + 2.1, D / 2 + 0.6, 0.5, 0.14, 0.16, N.stoneLight);
    // steps and the open iron gate (both leaves swung outward)
    b.box(0, 0.04, D / 2 + 0.75, DW + 0.9, 0.08, 0.9, N.stoneLight, { bevel: bv(0.03) });
    for (const sx of [-1, 1]) {
      b.with(trs(sx * DW / 2, 0.2, D / 2 + 0.05, sx * 1.25), () => {
        for (let k = 0; k < 5; k++) b.box(-sx * (0.12 + k * 0.22), 1.1, 0, 0.04, 2.2, 0.04, N.iron);
        for (const yy of [0.3, 1.2, 2.1]) b.box(-sx * 0.55, yy, 0, 1.1, 0.06, 0.05, N.iron);
      });
    }
    // moss and ivy on the walls
    for (const [mx, my, mz] of [[-W / 2, 0.6, 1.5], [W / 2, 1.0, -1.0], [-1.6, HW - 0.2, D / 2], [1.9, 0.4, D / 2 + 0.1]]) b.blob(mx, my, mz, 0.4, N.moss, { detail: 0, flat: true, scale: [1, 0.7, 1] });
  });
  // lights: a lantern by the door, candles in the back corners of the crypt
  { const [lx, lz] = L(DW / 2 + 0.55, D / 2 + 0.95); hangingLantern(d, lx, y + 3.15, lz, 1, 0.3); d.lamps.push(V(lx, y + 2.5, lz)); }
  { const [lx, lz] = L(DW / 2 + 0.55, D / 2 + 0.38); d.b.box(lx, y + 3.2, lz, 0.06, 0.06, 0.6, C.iron, { yaw }); }
  for (const sx of [-1, 1]) { const [cx, cz] = L(sx * 1.55, -1.75); candles(d, cx, y + 0.05, cz, 4, 0.0); }
  // colliders: walls (the door stays open), the roof block, the steps are low enough to walk up
  const box = (lx: number, ly: number, lz: number, sx: number, sy: number, sz: number, label: string) => { const [wx, wz] = L(lx, lz); col.boxAt(wx, y + ly, wz, sx, sy, sz, yaw, label); };
  box(0, HW / 2, -D / 2 + T / 2, W, HW, T, 'crypt back');
  for (const sx of [-1, 1]) box(sx * (W / 2 - T / 2), HW / 2, 0, T, HW, D, 'crypt side');
  for (const sx of [-1, 1]) box(sx * (DW / 2 + (W - DW) / 4), HW / 2, D / 2 - T / 2, (W - DW) / 2, HW, T, 'crypt front');
  box(0, DH + (HW - DH) / 2, D / 2 - T / 2, DW, HW - DH, T, 'crypt lintel');
  box(0, HW + 0.7, 0.2, W + 0.6, 1.4, D + 0.9, 'crypt roof');
  for (const sx of [-1, 1]) box(sx * (DW / 2 + 0.55), HW / 2, D / 2 + 0.38, 0.5, HW, 0.5, 'crypt column');
}

export function dressCimetiere(d: Dress, I: Island): void {
  const { P, y } = frame(I);
  const zl = d.level.zombies;

  // ---- graves at every `tombe` spawn: the stone 1.2 m further out, the soft earth on the spawn point
  const kinds = [0, 1, 2, 0, 2, 1];
  zl?.spawns.filter((s) => s.kind === 'tombe' && s.island === I.id).forEach((s, i) => {
    const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
    grave(d, s.position[0] - fx * 1.8, y, s.position[2] - fz * 1.8, s.yaw, kinds[i % kinds.length], 1.8);
    if (i % 2 === 0) candles(d, s.position[0] - fx * 1.75 + fz * 0.85, y + 0.18, s.position[2] - fz * 1.75 - fx * 0.85, 3);
  });
  // ---- more (quiet) graves between them, further out
  for (const [deg, r, k] of [[42, 11.6, 1], [88, 11.4, 0], [128, 12.6, 2], [236, 11.8, 0], [282, 11.6, 2], [195, 11.9, 1], [8, 12.2, 2]] as const) {
    const [x, z] = P(deg, r); grave(d, x, y, z, faceTo(x, z, I.x, I.z), k, 0);
  }

  // ---- the crypt at the back, door toward the centre (the axe cache stands inside it)
  {
    const cache = zl?.caches.find((c) => c.id === 'w_hache');
    const [x, z] = cache ? [cache.position[0], cache.position[2]] : P(340, 11.6);
    crypt(d, x, y, z, cache ? cache.yaw : faceTo(x, z, I.x, I.z));
  }

  // ---- crooked iron fence along the rim, open at the gate (bridge from the hamlet) and behind the crypt
  const fenceArc = (a0: number, a1: number, r: number) => {
    const pts: [number, number][] = [];
    const n = Math.max(2, Math.round((Math.abs(a1 - a0) * RAD * r) / 2.3));
    for (let i = 0; i <= n; i++) pts.push(P(a0 + ((a1 - a0) * i) / n, r + Math.sin(i * 2.1) * 0.15));
    ironFence(d, pts, y);
  };
  fenceArc(185, 325, 13.9);
  fenceArc(355, 506, 13.9);
  // gate posts with lanterns at the bridge mouth
  for (const s of [-1, 1]) {
    const [x, z] = P(165.5 + s * 19, 13.9);
    d.b.box(x, y + 1.0, z, 0.5, 2.0, 0.5, N.stoneDark, { bevel: bv(0.05) });
    d.b.box(x, y + 2.05, z, 0.62, 0.14, 0.62, N.stone);
    d.b.box(x, y + 2.35, z, 0.28, 0.42, 0.28, C.glass, { glow: 1.25, glowAt: 0.35 });
    d.b.cyl(x, y + 2.56, z, 0.24, 0.02, 0.2, C.iron, { sides: 4, yaw: Math.PI / 4 });
    d.glows.light(x, y + 2.35, z, 1.6, 0.35, 2.6, y);
    d.col.boxAt(x, y + 1.0, z, 0.5, 2.0, 0.5, 0, 'cemetery gate post');
  }

  // ---- dead trees, candles, pumpkins
  deadTree(d, I.x + 0.4, y, I.z - 0.6, 1.25);
  candles(d, I.x + 1.6, y, I.z + 0.4, 4);
  candles(d, I.x - 0.9, y, I.z - 2.0, 3);
  for (const [deg, r, s] of [[140, 14.8, 1.0], [52, 14.8, 1.1], [250, 14.8, 0.9], [300, 14.8, 1.0]] as const) { const [x, z] = P(deg, r); deadTree(d, x, y, z, s); }
  for (const [deg, r] of [[184, 12.2], [98, 13.0], [20, 13.1]] as const) { const [x, z] = P(deg, r); pumpkin(d, x, y, z, 0.38, { lit: true, yaw: faceTo(x, z, I.x, I.z), low: true }); }
}

// =============================================================================================== pumpkin patch
export function dressPotager(d: Dress, I: Island): void {
  const { P, y } = frame(I);
  const zl = d.level.zombies;

  // ---- a GIANT pumpkin at every `citrouille` spawn, sitting just behind the spawn point (zombies burst out of it)
  zl?.spawns.filter((s) => s.kind === 'citrouille' && s.island === I.id).forEach((s, i) => {
    const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw), R = 1.15;
    const x = s.position[0] - fx * (R * 0.92 + 1.55), z = s.position[2] - fz * (R * 0.92 + 1.55);
    pumpkin(d, x, y, z, R, { lit: i !== 1, yaw: s.yaw, collide: true, squash: 1.15, color: N.pumpkin, onAt: 0.2 });
    vine(d, x - fz * 0.9, y, z + fx * 0.9, x - fz * 2.6 - fx * 1.2, z + fx * 2.6 - fz * 1.2);
  });

  // ---- rows of pumpkins on the dark furrows (painted by world/layout.ts at 110°, 130°, 150° and 350°, 10°)
  for (const deg of [110, 130, 150, 350, 10]) {
    for (let k = 0; k < 4; k++) {
      const r = 3.6 + k * 1.75 + (d.rand() - 0.5) * 0.3;
      const [x, z] = P(deg + (d.rand() - 0.5) * 3, r);
      pumpkin(d, x, y, z, 0.26 + d.rand() * 0.16, { lit: d.rand() < 0.25, low: true });
    }
    const [x0, z0] = P(deg, 3.0), [x1, z1] = P(deg, 9.6);
    vine(d, x0, y, z0, x1, z1);
  }

  // ---- the scarecrow watching the patch, a shed, a cart, fences and lanterns
  { const x = I.x + 1.4, z = I.z + 1.6; scarecrow(d, x, y, z, faceTo(x, z, I.x + 12, I.z + 6)); }
  { const [x, z] = P(246, 9.6); shed(d, x, y, z, faceTo(x, z, I.x, I.z), ROOF.plum.getHex()); }
  { const [x, z] = P(205, 10.6); props(d, x, y, z, 0.5, [['barrel', 0, 0], ['crate_A_big', 1.0, -0.3, 0.3], ['sack', 0.4, 1.0, 1.0, 1.4]]); }
  { const [x, z] = P(95, 10.0); cart(d, x, y, z, faceTo(x, z, I.x, I.z) + 1.6, 'pumpkins'); }
  woodFence(d, [P(60, 12.4), P(75, 12.6), P(90, 12.5), P(105, 12.6), P(120, 12.3)], y);
  woodFence(d, [P(265, 12.5), P(282, 12.7), P(298, 12.4), P(314, 12.6), P(330, 12.3)], y);
  for (const deg of [60, 120, 265, 330]) { const [x, z] = P(deg, 12.4); pumpkin(d, x, y + 1.15, z, 0.24, { lit: true, yaw: faceTo(x, z, I.x, I.z), low: true }); }
  for (const [deg, r, arm] of [[178, 11.0, 0], [300, 5.0, 90]] as const) { const [x, z] = P(deg, r); hookLantern(d, x, y, z, arm * RAD, 2.8); }
  for (const [deg, r, s] of [[150, 13.6, 0.9], [230, 13.4, 0.8], [350, 13.6, 0.85]] as const) { const [x, z] = P(deg, r); deadTree(d, x, y, z, s); }
}

// =============================================================================================== chapel
/** A ruined little chapel: broken walls, a standing arch, a glowing rose window above the altar (toward +Z). */
export function dressChapelle(d: Dress, I: Island): void {
  const { b, col, rand } = d;
  const y = I.topY;
  const cache = d.level.zombies?.caches.find((c) => c.id === 'w_baton');
  const ox = cache ? cache.position[0] : I.x, oz = I.z; // nave axis along +Z through the cache
  const W = 2.9; // half width of the nave (inner faces at ±(W - 0.3))
  const Z0 = -5.4, Z1 = 7.5; // façade and apse (relative to the island centre)
  const X = (lx: number) => ox + lx, Z = (lz: number) => oz + lz;
  const wallBlock = (lx: number, lz: number, len: number, h: number, alongZ: boolean, colr: number) => {
    if (h <= 0.05) return;
    b.box(X(lx), y + h / 2, Z(lz), alongZ ? 0.6 : len, h, alongZ ? len : 0.6, colr, { shadeBottom: 0.72 });
    col.boxAt(X(lx), y + h / 2, Z(lz), alongZ ? 0.6 : len, h, alongZ ? len : 0.6, 0, 'chapel wall');
  };

  // ---- floor slabs of the nave (the painted stone floor is world/'s; a few raised slabs here)
  for (let i = 0; i < 9; i++) b.box(X((rand() - 0.5) * 4), y + 0.02, Z(Z0 + 1 + rand() * 10), 0.7 + rand() * 0.5, 0.05, 0.6 + rand() * 0.4, rand() < 0.5 ? N.stoneLight : N.stoneDark, { yaw: rand() });

  // ---- side walls: jagged, broken heights, a couple of gaps you can walk through
  const seg = 1.2;
  for (const sx of [-1, 1]) {
    for (let k = 0; k * seg < Z1 - Z0 - 0.6; k++) {
      const lz = Z0 + 0.6 + k * seg + seg / 2;
      const gap = (sx < 0 && (k === 3 || k === 4)) || (sx > 0 && k === 6);
      // a broken profile: high near the apse and the façade on the left, crumbled in the middle on the right
      const hBase = sx < 0 ? 2.2 + Math.abs(k - 4.5) * 0.45 : 1.3 + Math.max(0, k - 6) * 0.9 + (k < 2 ? 1.6 - k * 0.6 : 0);
      const h = gap ? 0.35 : Math.max(0.7, hBase + (rand() - 0.5) * 0.35);
      wallBlock(sx * W, lz, seg + 0.02, h, true, N.stone);
      // stone courses (a little proud of the wall, on both faces) and a few loose blocks on top
      for (let cy = 0.75; cy < h - 0.2; cy += 0.75) for (const f of [-1, 1]) b.box(X(sx * W + f * 0.31), y + cy, Z(lz), 0.03, 0.07, seg + 0.02, N.stoneDark);
      if (!gap && rand() < 0.5) b.box(X(sx * W + (rand() - 0.5) * 0.15), y + h + 0.14, Z(lz + (rand() - 0.5) * 0.3), 0.62, 0.28, 0.66, N.stoneLight, { yaw: (rand() - 0.5) * 0.4, bevel: bv(0.05) });
      if (!gap && rand() < 0.4) b.blob(X(sx * (W + 0.32)), y + h * 0.5, Z(lz), 0.38, N.moss, { detail: 0, flat: true, scale: [0.5, 1.2, 1] });
    }
  }
  // fallen blocks around
  for (let i = 0; i < 7; i++) {
    const a = rand() * Math.PI * 2, r = 4.2 + rand() * 3.5, x = I.x + Math.cos(a) * r, z = I.z + Math.sin(a) * r;
    if (Math.abs(x - ox) < W + 0.8 && z > Z(Z0) - 0.5 && z < Z(Z1)) continue;
    b.box(x, y + 0.2, z, 0.6 + rand() * 0.4, 0.4, 0.5 + rand() * 0.3, rand() < 0.5 ? N.stone : N.stoneDark, { yaw: rand() * 3, roll: (rand() - 0.5) * 0.3, bevel: bv(0.05) });
  }

  // ---- façade with a standing arch doorway (open toward the tower: -Z)
  {
    const lz = Z0, DW = 2.6;
    const pw = W - DW / 2 + 0.3;
    for (const sx of [-1, 1]) wallBlock(sx * (DW / 2 + pw / 2), lz, pw, sx < 0 ? 4.6 : 3.2, false, N.stoneLight);
    for (let i = 0; i <= 8; i++) {
      const a = (i / 8) * Math.PI;
      b.box(X(Math.cos(a) * (DW / 2 + 0.2)), y + 3.4 + Math.sin(a) * 1.25, Z(lz), 0.5, 0.42, 0.66, i % 2 ? N.stone : N.stoneLight, { roll: a - Math.PI / 2, bevel: bv(0.05) });
    }
    // the broken gable stub on the left
    b.geo(prismGeometry(2.4, 1.6, 0.6), trs(X(-W + 0.9), y + 4.6, Z(lz), 0, 1, 0, -0.1), N.stoneLight);
    col.boxAt(X(0), y + 4.9, Z(lz), DW + 0.6, 0.8, 0.6, 0, 'chapel arch', false);
    b.box(X(1.6), y + 3.3, Z(lz - 0.32), 0.22, 0.3, 0.22, C.glass, { glow: 1.2, glowAt: 0.35 });
    d.glows.light(X(1.6), y + 3.3, Z(lz - 0.45), 1.4, 0.35, 2.2, y);
  }

  // ---- apse wall with the rose window (glowing stained glass, always a little alight)
  {
    const lz = Z1 + 0.3, HA = 5.8;
    wallBlock(0, lz, 2 * W + 0.6, HA, false, N.stone);
    b.geo(prismGeometry(2 * W + 0.6, 1.4, 0.6), trs(X(0), y + HA, Z(lz)), N.stoneLight);
    const wy = y + 3.7;
    for (const face of [-1, 1]) {
      const fz = Z(lz + face * 0.31);
      b.drum(X(0), wy, fz, 1.35, 0.06, N.stoneDark, { sides: 20 });
      const glass = [0xd85ad0, 0x4aa0ff, 0xffc94a, 0x2fe6c6, 0x9a6bff, 0xff6a6a];
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        b.drum(X(Math.cos(a) * 0.72), wy + Math.sin(a) * 0.72, fz + face * 0.02, 0.3, 0.04, glass[k % glass.length], { sides: 8, glow: 1.1, glowAt: -1 });
      }
      b.drum(X(0), wy, fz + face * 0.03, 0.38, 0.04, 0xffe08a, { sides: 12, glow: 1.25, glowAt: -1 });
      for (let k = 0; k < 6; k++) b.box(X(0), wy, fz + face * 0.05, 0.08, 2.6, 0.04, N.stoneLight, { roll: (k / 6) * Math.PI });
      // two lancets
      for (const sx of [-1, 1]) {
        b.box(X(sx * 2.0), y + 2.2, fz + face * 0.02, 0.42, 1.5, 0.04, glass[(sx + 2) % glass.length], { glow: 1.05, glowAt: -1 });
        b.drum(X(sx * 2.0), y + 2.95, fz + face * 0.02, 0.21, 0.04, glass[(sx + 3) % glass.length], { sides: 8, glow: 1.05, glowAt: -1 });
      }
    }
    // the light the window throws on the floor of the nave, and a halo outside
    d.glows.light(X(0), wy, Z(lz - 0.6), 2.4, -0.5, 0, y);
    d.glows.light(X(0), wy, Z(lz + 0.6), 2.2, -0.5, 0, y);
  }

  // ---- altar behind the staff (the cache stands in front of it), candles and a violet cloth
  {
    const az = cache ? cache.position[2] - oz + 2.0 : 7.0;
    b.box(X(0), y + 0.5, Z(az), 2.2, 1.0, 0.8, N.stoneLight, { bevel: bv(0.06), shadeBottom: 0.75 });
    b.box(X(0), y + 1.03, Z(az), 2.4, 0.1, 0.95, N.stone, { bevel: bv(0.03) });
    b.box(X(0), y + 0.7, Z(az - 0.41), 0.9, 0.62, 0.03, N.cloth);
    b.box(X(0), y + 0.62, Z(az - 0.43), 0.9, 0.06, 0.02, C.gold);
    candles(d, X(-0.8), y + 1.08, Z(az), 3, 0.0);
    candles(d, X(0.8), y + 1.08, Z(az), 3, 0.0);
    col.boxAt(X(0), y + 0.55, Z(az), 2.4, 1.1, 0.95, 0, 'altar');
  }

  // ---- broken pews (an aisle down the middle), a roof beam still spanning the nave, one fallen
  for (const sx of [-1, 1]) for (let k = 0; k < 3; k++) {
    if (sx > 0 && k === 1) continue;
    const lz = Z0 + 1.6 + k * 1.7, lx = sx * 1.75;
    const tilt = (rand() - 0.5) * 0.25;
    b.with(trs(X(lx), y, Z(lz), tilt), () => {
      b.box(0, 0.42, 0, 1.4, 0.08, 0.42, C.wood, { bevel: bv(0.02) });
      b.box(0, 0.75, -0.2, 1.4, 0.4, 0.06, C.woodDark, { pitch: -0.1 });
      for (const s of [-0.6, 0.6]) b.box(s, 0.21, 0, 0.08, 0.42, 0.42, C.woodDark);
    });
    col.boxAt(X(lx), y + 0.5, Z(lz), 1.4, 1.0, 0.55, tilt, 'pew');
  }
  b.box(X(0), y + 3.6, Z(4.1), 2 * W + 0.8, 0.3, 0.32, C.woodDark, { roll: 0.06 });
  // a fallen beam leaning against the right wall (out of the aisle)
  b.box(X(W - 0.75), y + 0.95, Z(2.2), 0.3, 0.3, 4.2, C.woodDark, { pitch: 0.45, roll: 0.15 });
  col.boxAt(X(W - 0.75), y + 0.6, Z(2.2), 0.45, 1.2, 3.6, 0, 'fallen beam');

  // ---- outside: a dead tree, pumpkins, a lantern near where you land from the tower
  deadTree(d, I.x + 6.2, y, I.z + 4.2, 0.95);
  deadTree(d, I.x - 5.6, y, I.z + 6.0, 0.8);
  pumpkin(d, I.x + 4.6, y, I.z - 5.4, 0.4, { lit: true, yaw: Math.PI * 0.8, low: true });
  pumpkin(d, I.x - 4.4, y, I.z - 6.2, 0.34, { lit: true, yaw: Math.PI * 1.1, low: true });
  hookLantern(d, I.x + 4.8, y, I.z - 6.4, -2.0, 2.8);
}
