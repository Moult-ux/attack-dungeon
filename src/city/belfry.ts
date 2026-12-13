/**
 * The Belfry — THE landmark. Procedural, built from level.tower:
 * solid shaft, stepped corbels, walkable platform (top exactly at base.y + height, radius platformRadius) with a low
 * crenellated parapet opened wide on four sides, an open bell stage on four pillars and a tall blue spire.
 * The centre of the platform stays empty (a crystal floats there; the gameplay module lights its beacon up here).
 */
import * as THREE from 'three/webgpu';
import { C, type Dress, trs } from './context';

/** The four parapet blocks sit on the diagonals; the openings face ±X / ±Z (east = toward the updraft). */
const DIAG = [Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4];

export function buildBelfry(d: Dress): void {
  const t = d.level.tower;
  const [bx, by, bz] = t.base;
  const H = t.height, R = t.radius, PR = t.platformRadius;
  const { b, cloth, col } = d;
  const rnd = d.rand;
  // local frame: origin at the centre of the base. `front` looks at the plaza (+X +Z).
  const front = Math.PI / 4;
  const at = (ang: number, r: number): [number, number] => [Math.cos(ang) * r, Math.sin(ang) * r];
  /** yaw that turns a piece's local +Z to point outward at angle `ang` (angle measured from +X toward +Z). */
  const out = (ang: number) => Math.PI / 2 - ang;

  const topR = R - 0.38; // the shaft tapers a little
  const rAt = (y: number) => R + (topR - R) * THREE.MathUtils.clamp((y - 2.6) / (H - 4.4 - 2.6), 0, 1);

  b.with(trs(bx, by, bz), () => {
    // ---------------- plinth + shaft
    b.lathe(0, 0, 0, [[R + 0.5, 0], [R + 0.5, 0.7], [R + 0.3, 1.0], [R + 0.3, 2.1], [R + 0.02, 2.6]], C.stoneDark, { sides: 20, shadeBottom: 0.72 });
    b.lathe(0, 0, 0, [[R, 2.6], [rAt(9), 9], [rAt(17), 17], [topR, H - 4.4]], C.stone, { sides: 20, shadeBottom: 0.86 });
    // string courses
    for (const y of [9, 17]) b.lathe(0, 0, 0, [[rAt(y) + 0.02, y - 0.35], [rAt(y) + 0.28, y - 0.2], [rAt(y) + 0.28, y + 0.2], [rAt(y) + 0.02, y + 0.4]], C.stoneLight, { sides: 20 });
    // loose blocks poking out of the masonry (same language as the kit towers)
    for (let i = 0; i < 46; i++) {
      const y = 2.9 + rnd() * (H - 9.5), a = rnd() * Math.PI * 2;
      if (Math.abs(y - 9) < 0.8 || Math.abs(y - 17) < 0.8) continue;
      const [x, z] = at(a, rAt(y) - 0.08);
      const w = 0.7 + rnd() * 0.7;
      b.box(x, y, z, w, 0.42, 0.3, rnd() < 0.5 ? C.stoneLight : C.stoneDark, { yaw: out(a), bevel: 0.06 });
      if (rnd() < 0.5) { const [x2, z2] = at(a + (w * 0.6) / R, rAt(y) - 0.08); b.box(x2, y + 0.46, z2, 0.6, 0.4, 0.3, C.stoneLight, { yaw: out(a + 0.1), bevel: 0.06 }); }
    }

    // ---------------- door (front) with a little porch roof and steps
    {
      const a = front, [x, z] = at(a, R + 0.18);
      b.with(trs(x, 0, z, out(a)), () => {
        b.box(0, 1.45, 0, 2.5, 2.9, 0.7, C.stoneDark, { bevel: 0.12 });
        b.drum(0, 2.9, 0, 1.25, 0.7, C.stoneDark, { sides: 16 });
        b.box(0, 1.2, 0.22, 1.7, 2.4, 0.4, C.woodDark, { bevel: 0.05 });
        b.drum(0, 2.4, 0.22, 0.85, 0.4, C.woodDark, { sides: 14 });
        for (const sx of [-0.42, 0, 0.42]) b.box(sx, 1.3, 0.43, 0.36, 2.5, 0.06, C.wood);
        for (const sy of [0.7, 2.0]) b.box(0, sy, 0.47, 1.6, 0.12, 0.05, C.iron);
        b.blob(0.5, 1.3, 0.5, 0.09, C.gold, { detail: 0 });
        b.box(0, 0.1, 0.75, 2.8, 0.2, 1.0, C.stoneLight, { bevel: 0.06 });
        // lamps either side of the door
        for (const sx of [-1.55, 1.55]) {
          b.box(sx, 2.75, 0.42, 0.1, 0.1, 0.5, C.iron);
          b.box(sx, 2.45, 0.62, 0.26, 0.38, 0.26, C.glass, { glow: 1.25, glowAt: 0.4 });
          b.cyl(sx, 2.64, 0.62, 0.24, 0.02, 0.18, C.iron, { sides: 4, yaw: Math.PI / 4 });
          const p = b.point(sx, 2.45, 0.62);
          d.glows.light(p.x, p.y, p.z, 1.7, 0.4, 2.8, by);
          d.lamps.push(p.clone());
        }
      });
    }

    // ---------------- windows (narrow lights spiralling up)
    const windows: [number, number][] = [[front + 0.0, 6.2], [front + 1.9, 5.0], [front - 1.7, 7.6], [front + 0.9, 12.6], [front - 0.8, 13.6], [front + 3.0, 11.8], [front + 0.0, 19.4], [front + 2.2, 20], [front - 2.0, 19], [front + 3.9, 6.5]];
    for (const [a, y] of windows) {
      const [x, z] = at(a, rAt(y) - 0.22);
      b.with(trs(x, y, z, out(a)), () => {
        b.box(0, 0, 0.05, 1.15, 2.2, 0.6, C.stoneLight, { bevel: 0.1 });
        b.drum(0, 1.1, 0.05, 0.575, 0.6, C.stoneLight, { sides: 12 });
        b.box(0, 0, 0.3, 0.62, 1.8, 0.16, 0x3d4a66, { glow: 1, glowAt: 0.45 + rnd() * 0.25 });
        b.drum(0, 0.9, 0.3, 0.31, 0.16, 0x3d4a66, { sides: 10, glow: 1, glowAt: 0.5 + rnd() * 0.2 });
        b.box(0, -1.2, 0.2, 1.4, 0.22, 0.75, C.stoneDark, { bevel: 0.05 });
      });
    }

    // ---------------- clock stage: four faces, one looking at the plaza
    const cy = H - 7.4;
    b.lathe(0, 0, 0, [[topR + 0.02, cy - 2.9], [topR + 0.3, cy - 2.7], [topR + 0.3, cy - 2.35], [topR + 0.02, cy - 2.2]], C.stoneLight, { sides: 20 });
    for (let k = 0; k < 4; k++) {
      const a = front + (k * Math.PI) / 2, [x, z] = at(a, topR - 0.3);
      b.with(trs(x, cy, z, out(a)), () => {
        b.box(0, 0, 0.2, 4.3, 4.3, 1.1, C.stoneLight, { bevel: 0.18 });
        b.drum(0, 0, 0.62, 1.95, 0.36, C.gold, { sides: 24 });
        b.drum(0, 0, 0.72, 1.7, 0.24, C.cream, { sides: 24, glow: 0.5, glowAt: 0.55 });
        for (let h = 0; h < 12; h++) { const ha = (h / 12) * Math.PI * 2; b.box(Math.sin(ha) * 1.42, Math.cos(ha) * 1.42, 0.86, h % 3 === 0 ? 0.16 : 0.09, h % 3 === 0 ? 0.42 : 0.26, 0.05, C.iron, { roll: -ha }); }
        // hands: ten past ten, the happiest time on a clock
        b.box(Math.sin(-1.02) * 0.45, Math.cos(-1.02) * 0.45, 0.9, 0.16, 1.0, 0.06, C.blueDark, { roll: 1.02 });
        b.box(Math.sin(1.05) * 0.65, Math.cos(1.05) * 0.65, 0.93, 0.11, 1.45, 0.06, C.blueDark, { roll: -1.05 });
        b.drum(0, 0, 0.92, 0.16, 0.12, C.gold, { sides: 10 });
        // cornice and a little pointed roof over each clock
        b.box(0, 2.28, 0.3, 4.7, 0.3, 1.5, C.stone, { bevel: 0.08 });
        b.cyl(0, 2.42, 0.05, 3.2, 0.02, 2.3, C.blue, { sides: 4, yaw: Math.PI / 4, flat: true, shadeBottom: 0.6 });
        b.blob(0, 4.8, 0.05, 0.16, C.gold, { detail: 0 });
      });
    }

    // ---------------- stepped corbels up to the platform
    const c0 = H - 4.4;
    b.lathe(0, 0, 0, [[topR, c0], [topR + 0.45, c0 + 0.55], [topR + 0.45, c0 + 1.2], [topR + 1.0, c0 + 1.9], [topR + 1.0, c0 + 2.5], [PR - 0.25, c0 + 3.35], [PR - 0.25, H - 0.62]], C.stone, { sides: 20, shadeBottom: 0.62 });
    for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2 + 0.2, [x, z] = at(a, PR - 0.6); b.box(x, H - 1.3, z, 0.55, 0.85, 1.1, C.stoneLight, { yaw: out(a), bevel: 0.08, shadeBottom: 0.75 }); }
    // platform slab: top face exactly at H
    b.lathe(0, 0, 0, [[PR - 0.2, H - 0.62], [PR + 0.08, H - 0.5], [PR + 0.08, H - 0.12], [PR, H], [PR - 0.6, H]], C.stoneLight, { sides: 24 });
    // floor: rings of paving around a compass rose
    b.lathe(0, 0, 0, [[PR - 0.6, H], [3.6, H]], C.stone, { sides: 24 });
    b.lathe(0, 0, 0, [[3.6, H], [3.3, H]], C.blueDark, { sides: 24 });
    b.lathe(0, 0, 0, [[3.3, H], [0.0, H]], C.stoneLight, { sides: 24 });
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2, long = k % 2 === 0;
      const g = new THREE.BufferGeometry();
      const L = long ? 3.1 : 1.9, W = long ? 0.42 : 0.3;
      g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, W, 0, W, 0, 0, L, 0, 0, 0, 0, 0, L, -W, 0, W], 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
      b.geo(g, trs(0, H + 0.012, 0, a), long ? C.gold : C.turquoise, long ? {} : { glow: 0.25, glowAt: -1 });
    }

    // ---------------- parapet: four low crenellated blocks on the diagonals, wide gaps between
    for (const a0 of DIAG) {
      for (let s = -2; s <= 2; s++) {
        const a = a0 + s * 0.118, [x, z] = at(a, PR - 0.3);
        const tall = s % 2 === 0;
        b.box(x, H + (tall ? 0.7 : 0.42), z, 0.74, tall ? 1.4 : 0.84, 0.5, tall ? C.stoneLight : C.stone, { yaw: out(a), bevel: 0.07, shadeBottom: 0.8 });
      }
      // end posts with a little cap, framing each opening
      for (const s of [-1, 1]) { const a = a0 + s * 0.3, [x, z] = at(a, PR - 0.3); b.box(x, H + 0.8, z, 0.62, 1.6, 0.62, C.stoneLight, { yaw: out(a), bevel: 0.08 }); b.cyl(x, H + 1.6, z, 0.46, 0.05, 0.42, C.blue, { sides: 4, yaw: out(a) + Math.PI / 4 }); }
    }

    // ---------------- bell stage: four pillars, ring beam, bell
    const pr = 4.15, ph = 5.3;
    for (const a of DIAG) {
      const [x, z] = at(a, pr);
      b.box(x, H + ph / 2, z, 0.78, ph, 0.78, C.stoneLight, { yaw: out(a), bevel: 0.1, shadeBottom: 0.85 });
      b.box(x, H + 0.3, z, 1.05, 0.6, 1.05, C.stone, { yaw: out(a), bevel: 0.08 });
      b.box(x, H + ph - 0.25, z, 1.05, 0.5, 1.05, C.stone, { yaw: out(a), bevel: 0.08 });
      // warm lamp on the inner face of each pillar
      const [lx, lz] = at(a, pr - 0.62);
      b.box(lx, H + 3.1, lz, 0.26, 0.4, 0.26, C.glass, { yaw: out(a), glow: 1.25, glowAt: 0.42 });
      b.cyl(lx, H + 3.3, lz, 0.25, 0.02, 0.2, C.iron, { sides: 4, yaw: out(a) + Math.PI / 4 });
      const p = b.point(lx, H + 3.1, lz);
      d.glows.light(p.x, p.y, p.z, 1.5, 0.42);
    }
    // ring beam
    b.lathe(0, 0, 0, [[pr - 0.55, H + ph], [pr + 0.62, H + ph], [pr + 0.72, H + ph + 0.25], [pr + 0.72, H + ph + 0.75], [pr - 0.55, H + ph + 0.75], [pr - 0.55, H + ph]], C.stone, { sides: 20 });
    // wooden ceiling under the spire
    b.lathe(0, 0, 0, [[0.001, H + ph + 0.5], [pr - 0.5, H + ph + 0.5]], C.wood, { sides: 20 });
    // bell yoke and bell (high enough to stay clear of a jumping player)
    b.box(0, H + ph + 0.1, 0, pr * 2 - 0.4, 0.34, 0.34, C.woodDark, { yaw: front });
    b.box(0, H + ph + 0.1, 0, pr * 2 - 0.4, 0.34, 0.34, C.woodDark, { yaw: front + Math.PI / 2 });
    b.lathe(0, H + ph - 1.75, 0, [[1.18, 0], [1.1, 0.12], [0.86, 0.5], [0.66, 1.05], [0.5, 1.4], [0.22, 1.62], [0.001, 1.66]], C.gold, { sides: 14, shadeBottom: 0.7 });
    b.cyl(0, H + ph - 1.95, 0, 0.16, 0.12, 0.3, C.bronze, { sides: 8 });

    // ---------------- spire
    const s0 = H + ph + 0.75;
    b.lathe(0, s0, 0, [[4.95, -0.1], [4.95, 0.12], [4.2, 0.95], [3.1, 2.6], [1.9, 5.0], [0.9, 7.6], [0.16, 10.2]], C.blue, { sides: 12, flat: true, shadeBottom: 0.5 });
    b.lathe(0, s0, 0, [[5.0, -0.2], [5.0, 0.1]], C.gold, { sides: 12 });
    // four little dormers with glowing windows
    for (let k = 0; k < 4; k++) {
      const a = front + (k * Math.PI) / 2, [x, z] = at(a, 3.25);
      b.with(trs(x, s0 + 1.55, z, out(a)), () => {
        b.box(0, 0.1, 0, 1.3, 1.5, 1.2, C.stoneLight, { bevel: 0.08 });
        b.box(0, 0.05, 0.56, 0.62, 0.9, 0.12, 0x3d4a66, { glow: 1, glowAt: 0.5 + k * 0.05 });
        b.cyl(0, 0.85, 0, 1.15, 0.02, 1.0, C.blueDark, { sides: 4, yaw: Math.PI / 4 });
      });
    }
    b.blob(0, s0 + 10.35, 0, 0.42, C.gold, { detail: 1 });
    b.cyl(0, s0 + 10.5, 0, 0.07, 0.03, 3.2, C.gold, { sides: 6 });
    b.blob(0, s0 + 13.75, 0, 0.14, C.gold, { detail: 0 });
  });

  // ---------------- cloth: pennant on the spire, long banners down the front
  const s0 = H + 5.3 + 0.75;
  cloth.poleFlag(bx, by + s0 + 12.1, bz, 4.2, 1.5, C.blue, { tail: 0.3, stripe: C.gold, nx: 9 });
  for (const k of [-1, 1]) {
    const a = front + k * 0.5, r = rAt(17) + 0.5;
    const x = bx + Math.cos(a) * r, z = bz + Math.sin(a) * r;
    b.box(x, by + 16.2, z, 1.9, 0.12, 0.12, C.woodDark, { yaw: out(a) });
    cloth.banner(x + Math.cos(a) * 0.1, by + 16.15, z + Math.sin(a) * 0.1, out(a), 1.6, 7.5, C.blue, C.gold);
  }
  for (const k of [1.5, 2.5, 3.5]) {
    const a = front + (k * Math.PI) / 2 + Math.PI / 4, r = rAt(17) + 0.5;
    const x = bx + Math.cos(a) * r, z = bz + Math.sin(a) * r;
    b.box(x, by + 16.2, z, 1.9, 0.12, 0.12, C.woodDark, { yaw: out(a) });
    cloth.banner(x + Math.cos(a) * 0.1, by + 16.15, z + Math.sin(a) * 0.1, out(a), 1.6, 6.5, C.blue, C.gold);
  }

  // ---------------- collision (the level's shaft and platform are part of the contract: not clearance-checked)
  const y0 = by, yTop = by + H;
  col.cylinder(bx, bz, y0, yTop - 0.7, R + 0.05, 'belfry shaft', 14, false);
  col.cylinder(bx, bz, y0, y0 + 2.4, R + 0.4, 'belfry plinth', 14, false);
  col.cylinder(bx, bz, yTop - 2.6, yTop - 0.7, R + 0.7, 'belfry corbels', 14, false);
  col.cylinder(bx, bz, yTop - 0.75, yTop, PR, 'belfry platform', 20, false);
  for (const a0 of DIAG) {
    for (const s of [-1.5, 0, 1.5]) { const a = a0 + s * 0.17; col.boxAt(bx + Math.cos(a) * (PR - 0.3), yTop + 0.55, bz + Math.sin(a) * (PR - 0.3), 1.15, 1.1, 0.5, out(a), 'belfry parapet', false); }
    col.boxAt(bx + Math.cos(a0) * 4.15, yTop + 2.65, bz + Math.sin(a0) * 4.15, 0.8, 5.3, 0.8, out(a0), 'belfry pillar', false);
  }
  // spire: a cone you slide off
  const cone = new THREE.CylinderGeometry(0.2, 4.95, 10.2, 8, 1, false);
  col.mesh(cone, new THREE.Matrix4().makeTranslation(bx, yTop + 5.3 + 0.75 + 5.1, bz), 'belfry spire', false);
  col.cylinder(bx, bz, yTop + 5.3, yTop + 6.05, 4.8, 'belfry ring beam', 12, false);
}
