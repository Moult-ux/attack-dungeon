/**
 * Procedural set pieces shared by the islands: market stall, maypole, pavilion, pond, stone arch, magic crystals,
 * brazier, lookout, telescope, planters, benches.
 */
import * as THREE from 'three/webgpu';
import { C, type Dress, PROP, place, trs } from './context';
import type { WaterBuilder } from './water';

/** Market stall with a striped awning you can hop onto. Front = local +Z. */
export function stall(d: Dress, x: number, y: number, z: number, yaw: number, color: number, goods: readonly string[] = ['crate_long_A', 'crate_long_B']): void {
  const { b, col } = d;
  b.with(trs(x, y, z, yaw), () => {
    for (const [px, pz, h] of [[-1.55, 0.85, 2.45], [1.55, 0.85, 2.45], [-1.55, -0.85, 3.0], [1.55, -0.85, 3.0]]) b.box(px, h / 2, pz, 0.15, h, 0.15, C.woodDark);
    b.box(0, 0.5, 0.35, 3.1, 0.85, 0.9, C.wood, { bevel: 0.04, shadeBottom: 0.75 });
    b.box(0, 0.97, 0.35, 3.35, 0.1, 1.15, C.woodLight, { bevel: 0.03 });
    b.box(0, 0.45, -0.75, 3.1, 0.9, 0.12, C.woodDark);
    // awning: stripes sloping toward the customer, scalloped valance
    const pitch = 0.27;
    for (let i = 0; i < 6; i++) {
      const sx = -1.5 + i * 0.6, c = i % 2 === 0 ? color : C.cream;
      b.box(sx, 2.78, 0.05, 0.6, 0.07, 2.45, c, { pitch });
      b.box(sx, 2.3, 1.2, 0.56, 0.34, 0.05, c, { bevel: 0.02 });
    }
    b.box(0, 3.08, -1.1, 3.5, 0.1, 0.12, C.woodDark);
  });
  // goods on the counter
  const c = Math.cos(yaw), s = Math.sin(yaw);
  goods.forEach((g, i) => {
    const lx = -0.9 + i * 1.8, lz = 0.4;
    place(d, g, x + lx * c + lz * s, y + 1.02, z - lx * s + lz * c, yaw + (i ? 0.08 : -0.06), { abs: PROP * 0.62, collide: false });
  });
  col.boxAt(x + 0.35 * s, y + 0.5, z + 0.35 * c, 3.3, 1.0, 1.2, yaw, 'stall counter');
  // awning collider: a thin sloped slab (walkable)
  col.mesh(new THREE.BoxGeometry(3.7, 0.16, 2.6), trs(x + 0.05 * s, y + 2.76, z + 0.05 * c, yaw, 1, 0.27), 'stall awning', false);
}

/** Tall festive pole: the centre of a square, bunting is strung from its top by the caller. Returns the top point. */
export function maypole(d: Dress, x: number, y: number, z: number, h = 8.5, color: number = C.red): THREE.Vector3 {
  const { b } = d;
  b.lathe(x, y, z, [[1.1, 0], [1.1, 0.28], [0.8, 0.34], [0.8, 0.62], [0.5, 0.7], [0.3, 0.7]], C.stoneLight, { sides: 8, flat: true });
  b.cyl(x, y + 0.7, z, 0.17, 0.11, h - 0.7, C.woodLight, { sides: 8 });
  // spiral ribbon painted on the pole
  for (let i = 0; i < 14; i++) { const a = i * 0.9, yy = y + 1.1 + i * ((h - 1.8) / 14); b.box(x + Math.cos(a) * 0.13, yy, z + Math.sin(a) * 0.13, 0.12, 0.34, 0.05, i % 2 ? color : C.cream, { yaw: Math.PI / 2 - a }); }
  b.cyl(x, y + h - 0.25, z, 0.42, 0.42, 0.1, C.gold, { sides: 10 });
  b.blob(x, y + h + 0.15, z, 0.24, C.gold, { detail: 1 });
  // four lamps hanging from a wheel
  b.cyl(x, y + 3.6, z, 0.75, 0.75, 0.07, C.iron, { sides: 10 });
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + 0.4, lx = x + Math.cos(a) * 0.72, lz = z + Math.sin(a) * 0.72;
    b.box(lx, y + 3.38, lz, 0.03, 0.4, 0.03, C.iron);
    b.box(lx, y + 3.05, lz, 0.24, 0.32, 0.24, C.glass, { glow: 1.25, glowAt: 0.42 + i * 0.03 });
    b.cyl(lx, y + 3.21, lz, 0.22, 0.02, 0.16, C.iron, { sides: 4, yaw: Math.PI / 4 });
  }
  d.glows.light(x, y + 3.05, z, 2.6, 0.42, 4.2, y);
  d.lamps.push(new THREE.Vector3(x, y + 3.1, z));
  d.col.cylinder(x, z, y, y + 0.7, 0.85, 'maypole base', 8);
  d.col.cylinder(x, z, y + 0.7, y + h, 0.2, 'maypole', 6, false);
  return new THREE.Vector3(x, y + h - 0.2, z);
}

/** Hexagonal garden pavilion with a hanging lamp. */
export function pavilion(d: Dress, x: number, y: number, z: number, roof: number = C.green, roofDark: number = C.greenDark): void {
  const { b, col } = d;
  b.with(trs(x, y, z), () => {
    b.lathe(0, 0, 0, [[3.3, 0], [3.3, 0.12], [3.1, 0.2], [0, 0.2]], C.stoneLight, { sides: 6, flat: true });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2, px = Math.cos(a) * 2.7, pz = Math.sin(a) * 2.7;
      b.cyl(px, 0.2, pz, 0.3, 0.3, 0.3, C.stone, { sides: 8 });
      b.cyl(px, 0.5, pz, 0.19, 0.16, 2.7, C.cream, { sides: 8, shadeBottom: 0.85 });
      b.cyl(px, 3.2, pz, 0.2, 0.3, 0.2, C.stone, { sides: 8 });
      // low balustrade on five sides (the sixth is the way in)
      if (i !== 1) { const a2 = a + Math.PI / 6, mx = Math.cos(a2) * 2.34, mz = Math.sin(a2) * 2.34; b.box(mx, 0.75, mz, 2.5, 0.12, 0.16, C.cream, { yaw: -a2 + Math.PI / 2 }); for (const s of [-0.8, 0, 0.8]) b.box(mx - Math.sin(a2) * s, 0.47, mz + Math.cos(a2) * s, 0.12, 0.5, 0.12, C.cream, { yaw: -a2 + Math.PI / 2 }); }
    }
    b.lathe(0, 0, 0, [[2.55, 3.4], [3.0, 3.4], [3.0, 3.7], [2.55, 3.7]], C.cream, { sides: 6, flat: true });
    b.lathe(0, 3.62, 0, [[3.75, 0], [3.75, 0.14], [2.4, 1.0], [1.0, 2.1], [0.12, 3.0]], roof, { sides: 6, flat: true, shadeBottom: 0.55 });
    b.lathe(0, 3.62, 0, [[0.001, 0.02], [3.7, 0.02]], roofDark, { sides: 6 });
    b.blob(0, 6.8, 0, 0.26, C.gold, { detail: 1 });
    b.box(0, 3.25, 0, 0.04, 0.8, 0.04, C.iron);
    b.box(0, 2.72, 0, 0.34, 0.46, 0.34, C.glass, { glow: 1.3, glowAt: 0.42 });
    b.cyl(0, 2.95, 0, 0.3, 0.02, 0.22, C.iron, { sides: 4, yaw: Math.PI / 4 });
  });
  d.glows.light(x, y + 2.72, z, 2.3, 0.42, 3.6, y + 0.2);
  d.lamps.push(new THREE.Vector3(x, y + 2.7, z));
  col.cylinder(x, z, y, y + 0.2, 3.25, 'pavilion floor', 6);
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; col.cylinder(x + Math.cos(a) * 2.7, z + Math.sin(a) * 2.7, y, y + 3.4, 0.24, 'pavilion column', 6); }
  col.mesh(new THREE.CylinderGeometry(0.15, 3.75, 3.0, 6), new THREE.Matrix4().makeTranslation(x, y + 3.62 + 1.5, z), 'pavilion roof', false);
}

/** Raised pond with a stone rim, lilies and reeds. You can wade in it. */
export function pond(d: Dress, water: WaterBuilder, x: number, y: number, z: number, r = 3.6): void {
  const { b, col, rand } = d;
  b.lathe(x, y, z, [[r + 0.5, 0], [r + 0.5, 0.26], [r + 0.38, 0.4], [r + 0.1, 0.4], [r, 0.3], [r, 0.05]], C.stone, { sides: 20, shadeBottom: 0.8 });
  // irregular coping stones
  for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2 + rand() * 0.2, rr = r + 0.25; b.box(x + Math.cos(a) * rr, y + 0.4, z + Math.sin(a) * rr, 0.7 + rand() * 0.5, 0.16 + rand() * 0.1, 0.62, rand() < 0.5 ? C.stoneLight : C.stoneDark, { yaw: -a, bevel: 0.07 }); }
  water.disc(x, y + 0.3, z, r + 0.02, 22);
  for (let i = 0; i < 9; i++) { const a = rand() * 6.283, rr = rand() * (r - 0.9); place(d, i % 2 ? 'waterlily_A' : 'waterlily_B', x + Math.cos(a) * rr, y + 0.31, z + Math.sin(a) * rr, rand() * 6, { abs: 5 + rand() * 3, collide: false }); }
  for (let i = 0; i < 6; i++) { const a = i * 1.1 + rand() * 0.4, rr = r - 0.45; place(d, ['waterplant_A', 'waterplant_B', 'waterplant_C'][i % 3], x + Math.cos(a) * rr, y + 0.33, z + Math.sin(a) * rr, rand() * 6, { abs: 6, collide: false }); }
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; col.boxAt(x + Math.cos(a) * (r + 0.25), y + 0.2, z + Math.sin(a) * (r + 0.25), 2.6, 0.4, 0.5, -a + Math.PI / 2, 'pond rim'); }
}

/** Stone garden arch overgrown with leaves and blossom; the passage runs along local Z. */
export function arch(d: Dress, x: number, y: number, z: number, yaw: number, flower: number = C.blossom): void {
  const { b, col, rand } = d;
  b.with(trs(x, y, z, yaw), () => {
    for (const s of [-1, 1]) { b.box(s * 1.55, 1.3, 0, 0.5, 2.6, 0.55, C.stoneLight, { bevel: 0.08, shadeBottom: 0.8 }); b.box(s * 1.55, 0.15, 0, 0.72, 0.3, 0.75, C.stone, { bevel: 0.06 }); }
    for (let i = 0; i <= 6; i++) { const a = (i / 6) * Math.PI; b.box(Math.cos(a) * 1.55, 2.6 + Math.sin(a) * 1.2, 0, 0.62, 0.5, 0.55, i % 2 ? C.stone : C.stoneLight, { roll: a - Math.PI / 2, bevel: 0.07 }); }
    for (let i = 0; i < 9; i++) { const a = rand() * Math.PI; b.blob(Math.cos(a) * 1.7, 2.65 + Math.sin(a) * 1.35, (rand() - 0.5) * 0.5, 0.32 + rand() * 0.24, i % 3 === 0 ? flower : i % 3 === 1 ? C.leaf : C.leafDark, { flat: true, detail: 0 }); }
  });
  const c = Math.cos(yaw), s = Math.sin(yaw);
  for (const k of [-1, 1]) col.boxAt(x + k * 1.55 * c, y + 1.4, z - k * 1.55 * s, 0.6, 2.8, 0.6, yaw, 'arch post');
}

/** A cluster of glowing magic crystals growing out of the ground (always lit). */
export function crystals(d: Dress, x: number, y: number, z: number, s = 1, colors: readonly number[] = [C.turquoise, C.violet], collide = true): void {
  const { b, rand } = d;
  const n = 4 + Math.floor(rand() * 3);
  b.with(trs(x, y, z, rand() * 6.283, s), () => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283 + rand(), rr = i === 0 ? 0 : 0.35 + rand() * 0.45;
      const h = i === 0 ? 2.6 + rand() * 0.8 : 0.9 + rand() * 1.3, w = i === 0 ? 0.42 : 0.2 + rand() * 0.16;
      const lean = i === 0 ? (rand() - 0.5) * 0.2 : 0.25 + rand() * 0.35;
      const col = colors[i === 0 ? 0 : Math.floor(rand() * colors.length)];
      b.with(trs(Math.cos(a) * rr, -0.15, Math.sin(a) * rr, -a + Math.PI / 2, 1, lean, 0), () => {
        b.cyl(0, 0, 0, w * 0.8, w, h, col, { sides: 6, flat: true, glow: 1, glowAt: -1, shadeBottom: 0.45 });
        b.cyl(0, h, 0, w, 0.01, w * 1.5, col, { sides: 6, flat: true, glow: 1.2, glowAt: -1 });
      });
    }
  });
  if (collide) d.col.cylinder(x, z, y, y + 1.6 * s, 0.6 * s, 'crystals', 6);
}

/** Stone brazier with an eternal fire. */
export function brazier(d: Dress, x: number, y: number, z: number): void {
  const { b } = d;
  b.lathe(x, y, z, [[0.5, 0], [0.5, 0.14], [0.2, 0.3], [0.16, 0.95], [0.5, 1.15], [0.72, 1.4], [0.72, 1.5], [0.55, 1.5], [0.4, 1.3]], C.stoneDark, { sides: 8, flat: true });
  for (const [dx, dz, h, r, c] of [[0, 0, 0.95, 0.3, 0xffb224], [0.14, 0.1, 0.7, 0.2, 0xff7a1c], [-0.16, 0.05, 0.6, 0.18, 0xffd84a], [0.02, -0.17, 0.66, 0.19, 0xff5e1a]] as const)
    b.cyl(x + dx, y + 1.36, z + dz, r, 0.01, h, c, { sides: 5, flat: true, glow: 1.15, glowAt: -1 });
  d.glows.light(x, y + 1.8, z, 2.6, 0.3, 3.4, y);
  d.lamps.push(new THREE.Vector3(x, y + 1.9, z));
  d.col.cylinder(x, z, y, y + 1.5, 0.55, 'brazier', 6);
}

/** Brass telescope on a tripod, looking toward (tx, tz) and a bit up. */
export function telescope(d: Dress, x: number, y: number, z: number, tx: number, tz: number): void {
  const { b } = d;
  const yaw = Math.atan2(tx - x, tz - z);
  b.with(trs(x, y, z, yaw), () => {
    for (let i = 0; i < 3; i++) { const a = i * 2.094 + 0.5; b.cyl(Math.cos(a) * 0.3, 0, Math.sin(a) * 0.3, 0.04, 0.04, 1.45, C.woodDark, { sides: 5, pitch: Math.sin(a) * 0.36, roll: -Math.cos(a) * 0.36 }); }
    b.blob(0, 1.4, 0, 0.13, C.iron, { detail: 0 });
    b.with(trs(0, 1.55, 0, 0, 1, -0.22), () => {
      b.drum(0, 0, 0.25, 0.13, 1.1, C.bronze, { sides: 10 });
      b.drum(0, 0, 0.9, 0.16, 0.5, C.gold, { sides: 10 });
      b.drum(0, 0, -0.45, 0.09, 0.4, C.gold, { sides: 8 });
      b.drum(0, 0, 1.16, 0.14, 0.03, 0x9fe3ff, { sides: 10 });
    });
  });
  d.col.cylinder(x, z, y, y + 1.6, 0.35, 'telescope', 6);
}

/** Wooden lookout on four posts with a little roof; the deck is solid so a glider can land on it. */
export function lookout(d: Dress, x: number, y: number, z: number, yaw: number, roof: number = C.red): void {
  const { b, col } = d;
  const H = 3.4;
  b.with(trs(x, y, z, yaw), () => {
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      b.box(sx * 1.0, (H + 2.5) / 2, sz * 1.0, 0.2, H + 2.5, 0.2, C.woodDark, { roll: -sx * 0.03, pitch: sz * 0.03 });
      b.box(sx * 1.05, 1.5, 0, 0.1, 0.12, 2.9, C.wood, { pitch: sx * 0.7 });
    }
    b.box(0, H, 0, 2.7, 0.16, 2.7, C.wood, { bevel: 0.03 });
    for (const [sx, sz, w, dd] of [[0, -1.25, 2.6, 0.1], [-1.25, 0, 0.1, 2.6], [1.25, 0, 0.1, 2.6]] as const) { b.box(sx, H + 0.95, sz, w, 0.1, dd, C.woodLight); b.box(sx, H + 0.5, sz, w, 0.08, dd, C.wood); }
    b.cyl(0, H + 2.5, 0, 2.25, 0.05, 1.5, roof, { sides: 4, flat: true, yaw: Math.PI / 4, shadeBottom: 0.6 });
    b.blob(0, H + 4.05, 0, 0.14, C.gold, { detail: 0 });
    // lamp under the roof
    b.box(0, H + 2.05, 0, 0.26, 0.36, 0.26, C.glass, { glow: 1.3, glowAt: 0.4 });
  });
  const p = b.point(x, y + H + 2.05, z);
  d.glows.light(p.x, p.y, p.z, 2.0, 0.4);
  place(d, 'ladder', x + Math.sin(yaw) * 1.75, y, z + Math.cos(yaw) * 1.75, yaw, { abs: 4.9, pitch: -0.22, collide: false });
  col.boxAt(x, y + H, z, 2.7, 0.2, 2.7, yaw, 'lookout deck', false);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) col.boxAt(x + sx * c + sz * s, y + H / 2, z - sx * s + sz * c, 0.24, H, 0.24, yaw, 'lookout post');
}

/** Flower planter: wooden tub with a blob of blooms. */
export function planter(d: Dress, x: number, y: number, z: number, flower: number = C.blossom): void {
  const { b, rand } = d;
  b.cyl(x, y, z, 0.42, 0.52, 0.55, C.wood, { sides: 8, flat: true, shadeBottom: 0.75 });
  b.blob(x, y + 0.72, z, 0.5, C.leafDark, { flat: true, detail: 0, scale: [1, 0.7, 1] });
  for (let i = 0; i < 5; i++) { const a = rand() * 6.283; b.blob(x + Math.cos(a) * 0.3, y + 0.9 + rand() * 0.15, z + Math.sin(a) * 0.3, 0.16, i % 2 ? flower : C.cream, { flat: true, detail: 0 }); }
  d.col.cylinder(x, z, y, y + 0.7, 0.5, 'planter', 6);
}

/** Simple bench. Seat faces local +Z. */
export function bench(d: Dress, x: number, y: number, z: number, yaw: number): void {
  const { b } = d;
  b.with(trs(x, y, z, yaw), () => {
    b.box(0, 0.5, 0, 1.9, 0.1, 0.55, C.woodLight, { bevel: 0.03 });
    b.box(0, 0.95, -0.26, 1.9, 0.42, 0.08, C.wood, { pitch: -0.12, bevel: 0.03 });
    for (const s of [-0.8, 0.8]) { b.box(s, 0.25, 0, 0.12, 0.5, 0.5, C.stoneDark, { bevel: 0.03 }); }
  });
  d.col.boxAt(x, y + 0.3, z, 1.9, 0.6, 0.6, yaw, 'bench');
}
