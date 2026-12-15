/**
 * Dressing of each island. Positions are written in a polar frame around the island centre
 * (angle in degrees from +X toward +Z, radius in metres) or as offsets from it.
 */
import * as THREE from 'three/webgpu';
import { buildBelfry } from './belfry';
import { Builder } from './builder';
import { C, type Dress, type Island, bunting, faceTo, flagPole, hedge, lantern, leafTree, place, props, trs } from './context';
import { createRuneMaterial } from './materials';
import { arch, bench, brazier, crystals, lookout, maypole, pavilion, planter, pond, stall, telescope } from './props';
import { buildFountain, type WaterBuilder } from './water';
import { dressEchoppe } from './echoppe';

const RAD = Math.PI / 180;

function frame(I: Island) {
  const P = (deg: number, r: number): [number, number] => [I.x + Math.cos(deg * RAD) * r, I.z + Math.sin(deg * RAD) * r];
  /** yaw making local +Z tangent to the island circle at `deg` (for walls and fences along the rim). */
  const tangent = (deg: number) => Math.atan2(-Math.sin(deg * RAD), Math.cos(deg * RAD));
  return { P, tangent, y: I.topY };
}

/** A building on the ring, door toward the island centre (plus an optional turn). Returns its position. */
function house(d: Dress, I: Island, name: string, deg: number, r: number, o: Parameters<typeof place>[6] & { turn?: number } = {}): [number, number] {
  const x = I.x + Math.cos(deg * RAD) * r, z = I.z + Math.sin(deg * RAD) * r;
  place(d, name, x, I.topY, z, faceTo(x, z, I.x, I.z) + (o.turn ?? 0), o);
  return [x, z];
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

// =============================================================================================== citadel
export function dressCitadel(d: Dress, I: Island, water: WaterBuilder): void {
  const { P, tangent, y } = frame(I);
  const team = 'blue' as const;

  // --- ring of houses (gaps: bridges at -17° and 155°, spawn terrace 45–90°, belfry 200–250°, stepping stones 255°)
  const tavern = house(d, I, 'tavern', 12, 18, { team });
  const homeE = house(d, I, 'home_A', 38, 19.6, { team });
  const homeN = house(d, I, 'home_B', 101, 18.6, { team });
  const homeNW = house(d, I, 'home_A', 126, 19.6, { team });
  const smith = house(d, I, 'blacksmith', 184, 18.2, { team });
  const church = house(d, I, 'church', 318, 18.4, { team });
  const homeS = house(d, I, 'home_B', 294, 19, { team });
  const homeSW = house(d, I, 'home_A', 272, 19.6, { team });
  d.smoke.chimney(smith[0] - 1.2, y + 8.4, smith[1] + 2.2, 6, 1.3, 8);
  d.smoke.chimney(tavern[0], y + 11.6, tavern[1], 4, 1.1, 7);

  // --- the plaza: fountain, belfry
  buildFountain(d, water, I.x + 0.5, y, I.z + 1);
  buildBelfry(d);

  // --- lanterns around the plaza and on the terrace
  for (const [lx, lz] of [[10.5, 4.5], [9.5, -8], [-3.5, 11.5], [-11.8, 5], [3, -14.5]]) lantern(d, I.x + lx, y, I.z + lz);
  { const [a, b] = P(47, 22.2); lantern(d, a, y, b); }
  { const [a, b] = P(89, 22.2); lantern(d, a, y, b); }

  // --- spawn terrace: low stone parapet on the rim behind the spawn, open sky beyond
  for (const deg of [56, 68, 80]) { const [x, z] = P(deg, 22.9); place(d, 'fence_stone_straight', x, y, z, tangent(deg), { abs: 4, center: true, collide: 3 }); }

  // --- gateways: flags in the colour of the island each bridge leads to
  const gate = (deg: number, color: number, stripe: number) => { for (const s of [-1, 1]) { const [x, z] = P(deg + s * 12, 22.6); flagPole(d, x, y, z, 6.2, color, { len: 2.6, fh: 1.3, stripe }); } };
  gate(-17.3, C.red, C.cream);
  gate(155, C.yellow, C.cream);

  // --- life: tavern terrace, smithy yard, well
  props(d, tavern[0], y, tavern[1], faceTo(tavern[0], tavern[1], I.x, I.z), [
    ['barrel', -4.2, 6.2], ['barrel', -5.3, 5.6, 0.5], ['barrel', -4.7, 5.9, 1, 1, 1.05], ['crate_A_big', 4.6, 6.0, 0.3], ['crate_B_small', 4.4, 6.0, 0.8, 1, 1.05], ['bucket_water', 3.4, 6.4],
  ]);
  props(d, smith[0], y, smith[1], faceTo(smith[0], smith[1], I.x, I.z), [
    ['weaponrack', 5.6, 5.4, -0.6, 1.3], ['resource_stone', -5.2, 5.6, 0.4, 0.8], ['barrel', 6.2, 3.6], ['bucket_water', -3.6, 6.2, 0, 1.2],
  ]);
  props(d, church[0], y, church[1], faceTo(church[0], church[1], I.x, I.z), [['crate_long_C', 5.0, 4.2, 0.4], ['sack', 5.2, 5.4, 1.2, 1.4]]);
  { const [x, z] = P(140, 11.5); place(d, 'well', x, y, z, faceTo(x, z, I.x, I.z), { scale: 0.62, team, collide: 1.2 }); }

  // flowers at the doors, a bench and tubs on the terrace
  const doors: [[number, number], number, number][] = [[homeE, 2.3, 4.1], [homeN, 2.7, 5.2], [homeNW, 2.3, 4.1], [homeS, 2.7, 5.2], [homeSW, 2.3, 4.1], [church, 3.3, 5.6]];
  const blooms = [C.blossom, C.yellow, C.red, C.violet, C.blossom, C.cream];
  doors.forEach(([h, w, dd], i) => {
    const yaw = faceTo(h[0], h[1], I.x, I.z), c = Math.cos(yaw), s = Math.sin(yaw);
    for (const k of [-1, 1]) planter(d, h[0] + k * w * c + dd * s, y, h[1] - k * w * s + dd * c, blooms[(i + (k > 0 ? 1 : 0)) % blooms.length]);
  });
  { const [x, z] = P(62, 21.6); bench(d, x, y, z, faceTo(x, z, I.x, I.z)); }
  { const [x, z] = P(74, 21.6); bench(d, x, y, z, faceTo(x, z, I.x, I.z)); }
  for (const deg of [50.5, 85.5]) { const [x, z] = P(deg, 22.4); planter(d, x, y, z, C.red); }

  // --- greenery behind the belfry and between houses
  for (const [deg, r, s, n] of [[208, 21.2, 0.95, 'tree_single_A'], [222, 22, 1.1, 'tree_single_B'], [238, 21.6, 0.9, 'tree_single_A'], [66, 22.6, 0, ''], [152, 21.8, 0, '']] as const) {
    if (!n) continue;
    const [x, z] = P(deg, r); place(d, n, x, y, z, deg, { scale: s, y: 0.6 * s, collide: 1.4 });
  }

  // --- bunting: from the belfry over the plaza, and between neighbours
  const tb = d.level.tower.base;
  const from = (ang: number) => V(tb[0] + Math.cos(ang) * 4.4, tb[1] + 9.3, tb[2] + Math.sin(ang) * 4.4);
  bunting(d, from(0.42), V(tavern[0] - 1.5, y + 10.6, tavern[1]), 2.6);
  bunting(d, from(1.2), V(homeN[0], y + 9.2, homeN[1] - 1.5), 2.4);
  bunting(d, V(homeE[0], y + 6.9, homeE[1]), V(tavern[0], y + 10.4, tavern[1] + 2), 1.2);
  bunting(d, V(homeNW[0], y + 6.9, homeNW[1]), V(homeN[0] - 1, y + 9.2, homeN[1]), 1.2);
  bunting(d, V(homeS[0], y + 9.2, homeS[1]), V(church[0] - 1, y + 9.6, church[1]), 1.3);
  bunting(d, V(homeSW[0], y + 6.9, homeSW[1]), V(homeS[0], y + 9.2, homeS[1]), 1.1);
}

// =============================================================================================== market
export function dressMarket(d: Dress, I: Island): void {
  const { P, tangent, y } = frame(I);
  const team = 'red' as const;
  const L = (dx: number, dz: number): [number, number] => [I.x + dx, I.z + dz];

  const hall = house(d, I, 'market', 62, 7.9, { team, scale: 0.85 });
  const homeB = house(d, I, 'home_B', 252, 9.4, { team });
  const homeA = house(d, I, 'home_A', 8, 10.3, { team });
  { const [x, z] = P(281, 11.3); place(d, 'tent', x, y, z, faceTo(x, z, I.x, I.z) + 0.3, { scale: 0.85, collide: 1.0 }); }
  d.smoke.chimney(homeB[0] + 0.6, y + 10.6, homeB[1] + 1.2, 4, 1.0, 6);

  // the square: maypole in the middle, stalls around it
  const top = maypole(d, I.x, y, I.z, 8.5, C.red);
  const stalls: [number, number, number, number, string[]][] = [
    [3.9, -1.6, C.red, -1.95, ['crate_long_A', 'crate_long_C']],
    [-2.2, -5.4, C.yellow, 0.35, ['crate_long_B', 'crate_long_A']],
    [-8.6, -3.4, C.blue, 1.2, ['crate_long_C', 'crate_long_B']],
  ];
  for (const [dx, dz, c, yaw, goods] of stalls) { const [x, z] = L(dx, dz); stall(d, x, y, z, yaw, c, goods); }

  // little wooden stage with a curtain, facing the square
  {
    const [x, z] = P(129, 10.6), yaw = faceTo(x, z, I.x, I.z);
    d.b.with(trs(x, y, z, yaw), () => {
      d.b.box(0, 0.35, 0, 5.0, 0.7, 3.2, C.wood, { bevel: 0.05, shadeBottom: 0.7 });
      d.b.box(0, 0.72, 0, 5.2, 0.08, 3.4, C.woodLight);
      for (const s of [-2.35, 2.35]) d.b.box(s, 2.4, -1.4, 0.2, 3.4, 0.2, C.woodDark);
      d.b.box(0, 4.1, -1.4, 5.1, 0.2, 0.2, C.woodDark);
      d.b.box(0, 0.2, 2.0, 1.6, 0.36, 0.7, C.wood, { bevel: 0.04 });
    });
    const c = Math.cos(yaw), s = Math.sin(yaw);
    // curtain: three hanging banners side by side
    for (const k of [-1.5, 0, 1.5]) d.cloth.banner(x + k * c - 1.38 * s, y + 4.0, z - k * s - 1.38 * c, yaw, 1.5, 3.1, k === 0 ? C.cream : C.red, C.gold);
    d.col.boxAt(x, y + 0.38, z, 5.2, 0.76, 3.4, yaw, 'stage');
    d.col.boxAt(x + 2.0 * s, y + 0.19, z + 2.0 * c, 1.6, 0.38, 0.7, yaw, 'stage step');
    bunting(d, V(x + 2.35 * c - 1.4 * s, y + 4.2, z - 2.35 * s - 1.4 * c), top, 1.0);
  }
  // « Chez Chouette »: the stage becomes the shop (awning, sign, Madame Chouette, rug), plus the plank nests
  dressEchoppe(d, I);

  // crate stairs up to the yellow stall's awning (hop: crate → two crates → awning)
  { const [x, z] = L(-2.2, -5.4); props(d, x, y, z, 0.35, [['crate_A_big', 2.55, 0.9, 0.1], ['crate_B_big', 2.6, -0.25, -0.1], ['crate_A_big', 2.6, -0.25, 0.25, 1, 1.05], ['crate_B_small', 3.55, 0.5, 0.6]]); }

  // goods everywhere
  props(d, hall[0], y, hall[1], faceTo(hall[0], hall[1], I.x, I.z), [
    ['barrel', -6.3, 3.2], ['barrel', -6.6, 2.0, 0.7], ['sack', -5.6, 4.2, 0.4, 1.5], ['sack', -5.0, 4.6, 1.3, 1.5], ['crate_open', 5.3, 2.1, -0.4], ['pallet', 6.6, 0.5, 0.2, 1.2], ['crate_A_small', 6.6, 0.5, 0.5, 1, 0.48], // (kept clear of the shop's rug)
  ]);
  props(d, homeA[0], y, homeA[1], faceTo(homeA[0], homeA[1], I.x, I.z), [['wheelbarrow', 3.6, 4.4, -0.8, 1.5], ['barrel', -3.2, 3.9]]);
  props(d, homeB[0], y, homeB[1], faceTo(homeB[0], homeB[1], I.x, I.z), [['crate_long_C', 4.3, 3.2, 0.3], ['sack', -4.2, 4.2, 0.2, 1.5], ['bucket_water', -4.0, 3.2, 0, 1.2]]);

  for (const [deg, r] of [[205, 11.8], [320, 12.4], [100, 3.2]] as const) { const [x, z] = P(deg, r); if (r > 5) lantern(d, x, y, z); }
  // gateway back to the citadel: blue flags
  // (the stage-side pole stands back on the rim, behind the awning of « Chez Chouette »)
  for (const s of [-1, 1]) { const [x, z] = P(162.7 + s * 22, s < 0 ? 13.9 : 12.6); flagPole(d, x, y, z, 5.6, C.blue, { len: 2.4, fh: 1.2, stripe: C.cream }); }
  { const [x, z] = P(35, 12.8); place(d, 'fence_wood_straight', x, y, z, tangent(35), { abs: 3.6, center: true, collide: 3 }); }

  // bunting from the maypole to the roofs
  bunting(d, top, V(hall[0], y + 7.0, hall[1]), 0.9);
  bunting(d, top, V(homeA[0], y + 6.9, homeA[1]), 1.0);
  bunting(d, top, V(homeB[0], y + 9.0, homeB[1]), 1.0);
  { const [x, z] = L(-8.6, -3.4); bunting(d, top, V(x, y + 3.1, z), 1.2); }
}

// =============================================================================================== mill
export function dressMill(d: Dress, I: Island): void {
  const { P, tangent, y } = frame(I);
  const team = 'yellow' as const;
  const L = (dx: number, dz: number): [number, number] => [I.x + dx, I.z + dz];
  const citadel = d.level.islands[0];

  // the windmill, bigger than life, sails toward the citadel
  {
    const [x, z] = L(-4.4, -4.9), s = 1.35, yaw = faceTo(x, z, citadel.x, citadel.z) - 0.25;
    const m = place(d, 'windmill', x, y, z, yaw, { team, scale: s });
    // sails: their own mesh, spinning around the hub
    const fb = new Builder(d.kit);
    fb.kitModel('windmill_fan', new THREE.Matrix4().makeScale(8 * s, 8 * s, 8 * s), { team });
    const fan = new THREE.Mesh(fb.build(), d.cityMat);
    fan.castShadow = true; fan.receiveShadow = true; fan.name = 'city-windmill-sails';
    const hub = new THREE.Group();
    hub.position.copy(d.kit.pivot('windmill_fan')).applyMatrix4(m);
    hub.rotation.y = yaw;
    hub.add(fan); d.root.add(hub);
    d.animated.push({ update(_t, dt, ctx) { fan.rotation.z -= dt * (0.25 + 0.55 * ctx.env.wind.strength); } });
    props(d, x, y, z, yaw, [['sack', 3.0, 4.6, 0.3, 1.6], ['sack', 3.7, 4.9, 1.2, 1.6], ['sack', 3.3, 4.7, 0.7, 1.6, 0.3], ['barrel', -3.4, 4.6], ['wheelbarrow', 4.8, 3.2, -0.6, 1.5]]);
  }
  const home = house(d, I, 'home_A', 62, 8.1, { team });
  d.smoke.chimney(home[0] - 1.6, y + 7.9, home[1] - 0.6, 4, 1.0, 6);

  // wheat field with a fence, lumber, stump
  { const [x, z] = L(2.2, -8.4); place(d, 'grain', x, y, z, 0.3, { abs: 2.7, collide: 1.2 }); }
  for (const deg of [272, 300]) { const [x, z] = P(deg, 11.6); place(d, 'fence_wood_straight', x, y, z, tangent(deg), { abs: 4, center: true, collide: 3 }); }
  { const [x, z] = L(-10.0, 0.6); props(d, x, y, z, 0.4, [['resource_lumber', 0, 0, 0, 1.25], ['resource_lumber', 0.3, 1.9, 0.15, 1.25], ['resource_lumber', 0.15, 0.9, 0.08, 1.25, 1.2]]); }
  { const [x, z] = L(-7.6, 8.2); place(d, 'tree_single_A_cut', x, y, z, 0.4, { abs: 8, y: 0.7, collide: 2 }); }

  const AUTUMN = [C.autumn, C.yellow, C.autumnDark] as const;
  { const [x, z] = L(-3.2, 9.9); leafTree(d, x, y, z, 0.95, AUTUMN); }
  { const [x, z] = L(9.6, 5.4); leafTree(d, x, y, z, 0.8, AUTUMN); }

  const lampA = P(8, 10.4), lampB = P(92, 5.4);
  lantern(d, lampA[0], y, lampA[1]);
  lantern(d, lampB[0], y, lampB[1]);
  // gateway back to the citadel: blue flags; the mill's own colours on a tall pennant
  for (const s of [-1, 1]) { const [x, z] = P(-25 + s * 26, 10.9); flagPole(d, x, y, z, 5.6, C.blue, { len: 2.4, fh: 1.2, stripe: C.cream }); }
  { const [x, z] = P(196, 10.8); flagPole(d, x, y, z, 7.5, C.yellow, { len: 3.4, fh: 1.5, tail: -1 }); }
  bunting(d, V(home[0], y + 6.9, home[1]), V(lampB[0], y + 3.5, lampB[1]), 0.7, [C.yellow, C.cream, C.autumnDark, C.cream]);
}

// =============================================================================================== garden
export function dressGarden(d: Dress, I: Island, water: WaterBuilder): void {
  const { P, y } = frame(I);
  const team = 'green' as const;
  const L = (dx: number, dz: number): [number, number] => [I.x + dx, I.z + dz];
  const BLOSSOM = [C.blossom, C.blossomLight, 0xe98bb0] as const;

  { const [x, z] = L(-6.6, 3.2); pond(d, water, x, y, z, 3.5); }
  { const [x, z] = L(4.6, -6.6); pavilion(d, x, y, z); }
  { const [x, z] = P(-4, 11.2); place(d, 'well', x, y, z, faceTo(x, z, I.x, I.z), { scale: 0.62, team, collide: 1.2 }); }

  // trees: cherry blossom and fresh green
  for (const [deg, r, s, pal] of [[128, 11.8, 1.0, BLOSSOM], [214, 11.6, 0.9, BLOSSOM], [266, 11.6, 1.05, undefined], [331, 12.2, 0.95, BLOSSOM], [8, 12.8, 0.85, undefined], [172, 12.4, 0.8, undefined]] as const) {
    const [x, z] = P(deg, r); leafTree(d, x, y, z, s, pal);
  }
  // flowered arches on the walk from the lawn to the pavilion
  { const yaw = Math.atan2(4.6, -6.6); for (const t of [0.2, 0.46]) { const [x, z] = L(4.6 * t, -6.6 * t); arch(d, x, y, z, yaw, t < 0.3 ? C.blossom : C.yellow); } }
  // hedges along the west rim, planters, benches
  for (const deg of [186, 198, 236, 248, 296, 308]) { const [x, z] = P(deg, 13.0); hedge(d, x, y, z, -deg * RAD + Math.PI / 2, 2.6, 1.0); }
  for (const [dx, dz, c] of [[-3.4, 9.8, C.blossom], [-11.2, -1.6, C.yellow], [8.4, -3.4, C.red], [0.4, -11.0, C.violet]] as const) { const [x, z] = L(dx, dz); planter(d, x, y, z, c); }
  { const [x, z] = L(-1.4, 2.0); bench(d, x, y, z, Math.atan2(-6.6 + 1.4, 3.2 - 2.0)); }
  { const [x, z] = L(-9.0, -2.4); bench(d, x, y, z, 0.6); }
  for (const [dx, dz] of [[-1.6, 8.6], [-3.0, -9.6], [10.6, -3.6]]) { const [x, z] = L(dx, dz); lantern(d, x, y, z); }
  { const [x, z] = P(150, 12.6); flagPole(d, x, y, z, 6.5, C.green, { len: 2.8, fh: 1.3, stripe: C.cream }); }
}

// =============================================================================================== mage
export function dressMage(d: Dress, I: Island): void {
  const { P, y } = frame(I);
  const L = (dx: number, dz: number): [number, number] => [I.x + dx, I.z + dz];
  const violet = new THREE.Color(C.violet);

  // a crooked tower whose top has come loose and floats above it
  const [tx, tz] = L(-4.7, 3.5);
  const S = 6.6, stretch: [number, number, number] = [1, 1.3, 1], yaw = faceTo(tx, tz, I.x + 1, I.z - 2);
  const moon = new THREE.Color(1.3, 1.2, 1.55);
  place(d, 'tower_base', tx, y, tz, yaw, { abs: S, stretch, roll: 0.045, team: violet, lit: 1, tint: moon });
  const baseTop = 1.5 * S * 1.3;
  {
    const fb = new Builder(d.kit);
    // the kit's top piece sits at y ≈ 1.28 model units: bring it down so the mesh pivots around its own base
    fb.kitModel('tower_top', trs(0, -1.28 * S, 0, 0, S), { team: violet, tint: moon });
    // a heart of light under the floating roof
    fb.blob(0, -1.0, 0, 0.85, C.turquoise, { detail: 1, flat: true, glow: 1.3, glowAt: -1 });
    fb.blob(0, -1.0, 0, 0.5, C.magenta, { detail: 0, flat: true, glow: 1.3, glowAt: -1 });
    const top = new THREE.Mesh(fb.build(), d.cityMat);
    top.name = 'city-mage-top'; top.castShadow = true; top.receiveShadow = true;
    const baseY = y + baseTop + 2.0;
    top.position.set(tx - 0.45, baseY, tz);
    d.root.add(top);
    // slowly turning ring of stones and crystals around the gap
    const rb = new Builder(d.kit);
    const rocks = ['rock_single_C', 'rock_single_E', 'rock_single_B'];
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2, r = 6.2 + (i % 3) * 0.7, hy = (i % 2 ? 0.9 : -0.6) + d.rand() * 0.8;
      const px = Math.cos(a) * r, pz = Math.sin(a) * r;
      rb.kitModel(rocks[i % 3], trs(px, hy, pz, d.rand() * 6, [5 + d.rand() * 3, 9 + d.rand() * 4, 5 + d.rand() * 3], d.rand() - 0.5, d.rand() - 0.5), { tint: new THREE.Color(0.86, 0.8, 0.98) });
      if (i % 3 === 0) { rb.cyl(px, hy + 0.9, pz, 0.22, 0.3, 1.3, C.turquoise, { sides: 6, flat: true, glow: 1, glowAt: -1, roll: 0.2 }); rb.cyl(px + 0.26, hy + 2.15, pz, 0.28, 0.01, 0.45, C.turquoise, { sides: 6, flat: true, glow: 1.2, glowAt: -1, roll: 0.2 }); }
      // rune tablets between the stones
      const a2 = a + Math.PI / 9, r2 = 5.2;
      rb.with(trs(Math.cos(a2) * r2, 2.4 + (i % 3) * 0.5, Math.sin(a2) * r2, -a2 + Math.PI / 2, 1, 0, (i % 2 ? 1 : -1) * 0.15), () => {
        rb.box(0, 0, 0, 0.62, 0.95, 0.1, C.slate, { bevel: 0.04 });
        const glyph = i % 2 ? C.gold : C.turquoise;
        rb.box(0, 0.2, 0.06, 0.34, 0.07, 0.02, glyph, { glow: 1.3, glowAt: -1 });
        rb.box(i % 2 ? 0.1 : -0.1, -0.02, 0.06, 0.07, 0.42, 0.02, glyph, { glow: 1.3, glowAt: -1 });
        rb.box(0, -0.26, 0.06, 0.26, 0.07, 0.02, glyph, { glow: 1.3, glowAt: -1, roll: i % 2 ? 0.5 : -0.5 });
      });
    }
    const ring = new THREE.Mesh(rb.build(), d.cityMat);
    ring.name = 'city-mage-ring'; ring.castShadow = true; ring.receiveShadow = false;
    ring.position.set(tx - 0.3, baseY - 1.2, tz);
    d.root.add(ring);
    // rune circles: one lying in the gap, one crowning the roof
    const runeMat = createRuneMaterial();
    const disc = new THREE.PlaneGeometry(2, 2);
    const uvs = disc.getAttribute('uv'); for (let i = 0; i < uvs.count; i++) uvs.setXY(i, uvs.getX(i) * 2 - 1, uvs.getY(i) * 2 - 1);
    const lower = new THREE.Mesh(disc, runeMat); lower.rotation.x = -Math.PI / 2; lower.scale.setScalar(5.2); lower.position.set(tx - 0.4, baseY - 0.9, tz); lower.name = 'city-mage-rune';
    const upper = new THREE.Mesh(disc, runeMat); upper.rotation.x = -Math.PI / 2; upper.scale.setScalar(3.0); upper.position.set(tx - 0.45, baseY + 1.21 * S + 1.6, tz); upper.name = 'city-mage-rune2';
    d.root.add(lower, upper);
    d.animated.push({
      update(t) {
        top.position.y = baseY + Math.sin(t * 0.7) * 0.35;
        top.rotation.y = yaw + Math.sin(t * 0.23) * 0.25;
        top.rotation.z = 0.045 + Math.sin(t * 0.5) * 0.02;
        ring.rotation.y = t * 0.11;
        ring.position.y = baseY - 1.2 + Math.sin(t * 0.45 + 1) * 0.3;
        lower.rotation.z = t * 0.2;
        upper.rotation.z = -t * 0.3; upper.position.y = top.position.y + 1.21 * S + 1.6;
      },
    });
  }

  // crystals growing all over the rock
  for (const [dx, dz, s] of [[-1.2, 1.2, 1.0], [-7.6, 0.6, 0.8], [-3.6, 7.8, 0.9], [7.9, 2.6, 1.25], [5.2, -6.9, 1.0]]) { const [x, z] = L(dx, dz); crystals(d, x, y, z, s, [C.turquoise, C.violet, C.magenta]); }
  for (const [dx, dz] of [[7.4, -1.6], [0.5, 8.9]]) { const [x, z] = L(dx, dz); lantern(d, x, y, z, { h: 2.9 }); }
  { const [x, z] = P(140, 8.9); flagPole(d, x, y, z, 6.5, C.violet, { len: 2.8, fh: 1.3, tail: -1 }); }
  { const [x, z] = L(-8.3, -2.6); props(d, x, y, z, 0.5, [['barrel', 0, 0], ['crate_A_small', 0.9, 0.35, 0.4]]); }
}

// =============================================================================================== watch
export function dressWatch(d: Dress, I: Island): void {
  const { P, tangent, y } = frame(I);
  const citadel = d.level.islands[0];
  { const [x, z] = P(225, 4.55); lookout(d, x, y, z, faceTo(x, z, I.x, I.z), C.red); }
  { const [x, z] = P(48, 4.6); brazier(d, x, y, z); }
  { const [x, z] = P(140, 4.9); telescope(d, x, y, z, citadel.x, citadel.z); }
  { const [x, z] = P(318, 5.0); flagPole(d, x, y, z, 8.5, C.red, { len: 3.6, fh: 1.6, stripe: C.cream, tail: 0.3 }); }
  for (const deg of [92, 5]) { const [x, z] = P(deg, 5.6); place(d, 'fence_stone_straight', x, y, z, tangent(deg), { abs: 3, center: true, collide: 3 }); }
  { const [x, z] = P(280, 4.7); props(d, x, y, z, 0.3, [['barrel', 0, 0], ['crate_B_small', 0.9, 0.4, 0.5]]); }
}
