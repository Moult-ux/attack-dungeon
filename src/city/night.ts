/**
 * Procedural props of « La Nuit des Zombies » (docs/design/zombies.md): pumpkins and jack-o'-lanterns, graves,
 * dead trees, crooked iron fences, candles, carts, the blacksmith's anvil and forge, a scarecrow, a garden shed.
 * Cartoon and cosy, never grim: chunky shapes, saturated colours, warm lights. Everything lands in the island's
 * static mesh (one draw call per island) and the shared glow sprites.
 */
import * as THREE from 'three/webgpu';
import { C, type Dress, trs } from './context';

/** Night palette (sRGB hex). Cool stones and iron stay coloured (never black); lights are warm. */
export const N = {
  stone: 0xb3adc6, stoneLight: 0xcdc8dc, stoneDark: 0x8d87a6, moss: 0x6fae55, mossDark: 0x4f8a48,
  iron: 0x575273, ironDark: 0x433f5e, earth: 0x7a5843, earthDark: 0x5e4334,
  bark: 0x6a5468, barkLight: 0x8a7290, pumpkin: 0xf08a24, pumpkinDark: 0xd2621a, stem: 0x5f7a32, leaf: 0x4f9a3c,
  flame: 0xffc247, candle: 0xf6ead0, straw: 0xe5c060, cloth: 0x7d5bb5,
} as const;

/** Phones (tier `low`): plain boxes instead of chamfered ones (a chamfered box costs ~10× the triangles). */
let LOW = false;
export function setNightTier(low: boolean): void { LOW = low; }
export const bv = (r: number): number => (LOW ? 0 : r);

// ---------------------------------------------------------------------------------------------- shared geometry
/** Unit pumpkin (radius 1, about 1.2 tall, sitting on y = 0), ribbed, smooth normals. Two levels of detail. */
const pumpkinGeos = new Map<string, THREE.BufferGeometry>();
function pumpkinGeometry(lod: 0 | 1): THREE.BufferGeometry {
  const key = String(lod);
  let g = pumpkinGeos.get(key);
  if (g) return g;
  const U = lod ? 14 : 22, V = lod ? 7 : 10, ribs = 8;
  const pos: number[] = [], idx: number[] = [];
  for (let j = 0; j <= V; j++) {
    const phi = (j / V) * Math.PI, ring = Math.sin(phi), y0 = -Math.cos(phi);
    // pull both poles inward: the dimples where the stem grows and the pumpkin rests
    const y = y0 * 0.6 - Math.sign(y0) * 0.14 * Math.pow(1 - ring, 2) + 0.6;
    for (let i = 0; i < U; i++) {
      const u = (i / U) * Math.PI * 2;
      const rib = 0.86 + 0.14 * Math.sqrt(Math.abs(Math.cos((u * ribs) / 2)));
      pos.push(Math.cos(u) * ring * rib, y, Math.sin(u) * ring * rib);
    }
  }
  for (let j = 0; j < V; j++) for (let i = 0; i < U; i++) {
    const a = j * U + i, b = j * U + ((i + 1) % U), c = (j + 1) * U + ((i + 1) % U), e = (j + 1) * U + i;
    idx.push(a, e, c, a, c, b);
  }
  g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  pumpkinGeos.set(key, g);
  return g;
}

/** Flat triangle facing +Z (carved eyes and noses): base `w`, apex `h` above the base (below it when h < 0). */
function triGeometry(w: number, h: number): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const p = h > 0 ? [-w / 2, 0, 0, w / 2, 0, 0, 0, h, 0] : [-w / 2, 0, 0, 0, h, 0, w / 2, 0, 0];
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  return g;
}

const _up = new THREE.Vector3(0, 1, 0), _dir = new THREE.Vector3(), _q = new THREE.Quaternion();
/** A tapered round stick from point `a` (radius r0) to point `b` (radius r1), in the builder's current frame. */
export function stick(d: Dress, a: readonly number[], b: readonly number[], r0: number, r1: number, color: number, sides = 5): void {
  _dir.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = _dir.length();
  if (len < 1e-4) return;
  _dir.divideScalar(len);
  _q.setFromUnitVectors(_up, _dir);
  const m = new THREE.Matrix4().compose(new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), _q, new THREE.Vector3(1, 1, 1));
  d.b.geo(new THREE.CylinderGeometry(r1, r0, len, sides, 1, false), m, color);
}

/** Gable prism: triangle (-w/2, 0) (w/2, 0) (0, h) extruded along Z by `len`, flat shaded. */
export function prismGeometry(w: number, h: number, len: number): THREE.BufferGeometry {
  const a = [-w / 2, 0], b = [w / 2, 0], c = [0, h], z0 = -len / 2, z1 = len / 2;
  const v = (p: number[], z: number) => [p[0], p[1], z];
  const tris = [
    [v(a, z1), v(b, z1), v(c, z1)], [v(b, z0), v(a, z0), v(c, z0)],
    [v(b, z1), v(b, z0), v(c, z0)], [v(b, z1), v(c, z0), v(c, z1)],
    [v(a, z0), v(a, z1), v(c, z1)], [v(a, z0), v(c, z1), v(c, z0)],
    [v(a, z0), v(b, z0), v(b, z1)], [v(a, z0), v(b, z1), v(a, z1)],
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(2), 3));
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------------------------------------- pumpkins
export interface PumpkinOpts {
  /** Carved glowing face. */
  lit?: boolean;
  yaw?: number;
  /** Lower detail (rows of small pumpkins). */
  low?: boolean;
  color?: number;
  /** Solid (a collider cylinder). */
  collide?: boolean;
  /** timeOfDay at which the face lights up. */
  onAt?: number;
  /** Squash (y scale). */
  squash?: number;
}

/** A pumpkin of radius `r` sitting on the ground at (x, y, z); front (and face) = local +Z turned by `yaw`. */
export function pumpkin(d: Dress, x: number, y: number, z: number, r: number, o: PumpkinOpts = {}): void {
  const { b, rand } = d;
  const yaw = o.yaw ?? rand() * Math.PI * 2;
  const sq = o.squash ?? 0.85 + rand() * 0.25;
  const col = o.color ?? (rand() < 0.3 ? N.pumpkinDark : N.pumpkin);
  const onAt = o.onAt ?? 0.22 + rand() * 0.06;
  b.with(trs(x, y, z, yaw), () => {
    b.geo(pumpkinGeometry(o.low || d.quality.tier === 'low' ? 1 : 0), trs(0, -0.04 * r, 0, rand() * 0.5, [r, r * sq, r]), col, { shadeBottom: 0.62 });
    // curly stem + a leaf
    const top = 1.2 * r * sq - 0.17 * r;
    b.cyl(0, top, 0, 0.13 * r, 0.08 * r, 0.32 * r, N.stem, { sides: 5, roll: 0.25, pitch: 0.15 });
    if (!o.low) b.blob(0.18 * r, top + 0.05 * r, 0.05 * r, 0.16 * r, N.leaf, { detail: 0, flat: true, scale: [1.6, 0.35, 1] });
    if (o.lit) {
      // carved face: triangle eyes, a little nose, a toothy grin — glowing from inside
      const glow = { glow: 1.45, glowAt: onAt };
      const H = 1.2 * r * sq, cy = H * 0.5;
      const surf = (px: number, py: number) => {
        const yy = (py - cy) / (0.6 * r * sq);
        const ring = Math.sqrt(Math.max(0, 1 - yy * yy)) * r;
        return Math.sqrt(Math.max(0, ring * ring - px * px)) + 0.012 * r;
      };
      const piece = (g: THREE.BufferGeometry, px: number, py: number) => b.geo(g, trs(px, py, surf(px, py), Math.atan2(px, surf(px, py)), r), N.flame, glow);
      const eye = triGeometry(0.28, 0.24);
      piece(eye, -0.32 * r, cy + 0.1 * r);
      piece(eye, 0.32 * r, cy + 0.1 * r);
      piece(triGeometry(0.14, 0.13), 0, cy - 0.06 * r);
      // grin: a row of blocks along a smile, with a gap for a tooth
      for (let i = 0; i < 6; i++) {
        if (i === 2) continue;
        const t = (i - 2.5) / 2.5, px = t * 0.44 * r, py = cy - 0.26 * r + t * t * 0.12 * r;
        b.box(px, py, surf(px, py) - 0.01 * r, 0.15 * r, (i === 0 || i === 5 ? 0.08 : 0.13) * r, 0.03 * r, N.flame, { ...glow, yaw: Math.atan2(px, surf(px, py)), roll: -t * 0.45 });
      }
    }
  });
  if (o.lit) {
    const fx = x + Math.sin(yaw) * r * 1.05, fz = z + Math.cos(yaw) * r * 1.05;
    d.glows.light(fx, y + r * 0.62, fz, Math.max(0.9, r * 1.5), onAt, r * 2.4, y);
  }
  if (o.collide) d.col.cylinder(x, z, y, y + 1.1 * r * sq, r * 0.92, 'pumpkin', 8);
}

/** A curly vine with leaves lying on the ground from (x0, z0) to (x1, z1). */
export function vine(d: Dress, x0: number, y: number, z0: number, x1: number, z1: number): void {
  const { b, rand } = d;
  const n = Math.max(3, Math.round(Math.hypot(x1 - x0, z1 - z0) / 0.7));
  for (let i = 0; i <= n; i++) {
    const t = i / n, x = x0 + (x1 - x0) * t + Math.sin(t * 9 + x0) * 0.25, z = z0 + (z1 - z0) * t + Math.cos(t * 7 + z0) * 0.25;
    b.blob(x, y + 0.06, z, 0.2 + rand() * 0.12, i % 2 ? N.leaf : C.leafDark, { detail: 0, flat: true, scale: [1.4, 0.32, 1], yaw: rand() * 6 });
  }
}

// ---------------------------------------------------------------------------------------------- graves
/**
 * A gravestone at (x, z) whose engraved face looks along `yaw` (toward the soft earth where a zombie rises), with a low
 * mound of earth `mound` metres in front of it (0 = none). `kind`: 0 rounded, 1 cross, 2 pointed slab.
 */
export function grave(d: Dress, x: number, y: number, z: number, yaw: number, kind = 0, mound = 0): void {
  const { b, rand, col } = d;
  const lean = (rand() - 0.5) * 0.22, tilt = -0.04 - rand() * 0.12;
  const stone = rand() < 0.5 ? N.stone : N.stoneLight;
  b.with(trs(x, y, z, yaw), () => {
    b.box(0, 0.09, 0, 1.15, 0.18, 0.5, N.stoneDark, { bevel: bv(0.05) });
    b.with(trs(0, 0.16, 0, 0, 1, tilt, lean), () => {
      if (kind === 0) {
        b.box(0, 0.55, 0, 0.9, 1.1, 0.24, stone, { bevel: bv(0.06), shadeBottom: 0.72 });
        b.drum(0, 1.1, 0, 0.45, 0.24, stone, { sides: 14 });
        // engraved cross
        b.box(0, 0.95, 0.125, 0.1, 0.5, 0.02, N.stoneDark);
        b.box(0, 1.05, 0.125, 0.34, 0.09, 0.02, N.stoneDark);
      } else if (kind === 1) {
        b.box(0, 0.75, 0, 0.24, 1.5, 0.2, stone, { bevel: bv(0.04), shadeBottom: 0.72 });
        b.box(0, 1.08, 0, 0.84, 0.22, 0.2, stone, { bevel: bv(0.04) });
      } else {
        b.box(0, 0.6, 0, 0.78, 1.2, 0.22, stone, { bevel: bv(0.05), shadeBottom: 0.72 });
        b.geo(prismGeometry(0.78, 0.36, 0.22), trs(0, 1.2, 0), stone);
        b.box(0, 0.8, 0.12, 0.42, 0.06, 0.02, N.stoneDark);
        b.box(0, 0.66, 0.12, 0.32, 0.06, 0.02, N.stoneDark);
      }
      // moss at the foot
      b.blob(0.32, 0.12, 0.1, 0.16, N.moss, { detail: 0, flat: true, scale: [1.3, 0.6, 0.8] });
    });
    if (mound > 0) {
      // the soft earth where something wants to come out (the spawn point is its centre)
      b.blob(0, 0.0, mound, 0.6, N.earth, { detail: 1, flat: true, scale: [1.05, 0.32, 1.4] });
      for (let i = 0; i < 4; i++) b.blob((rand() - 0.5) * 0.9, 0.08, mound + (rand() - 0.5) * 1.2, 0.07 + rand() * 0.05, N.earthDark, { detail: 0, flat: true });
    }
  });
  const c = Math.cos(yaw), s = Math.sin(yaw);
  col.boxAt(x - 0.0 * s, y + 0.7, z - 0.0 * c, 1.0, 1.4, 0.5, yaw, 'grave');
}

// ---------------------------------------------------------------------------------------------- trees
/** A bare, twisted cartoon tree (no leaves), about `s` × 5 m tall. Solid trunk. */
export function deadTree(d: Dress, x: number, y: number, z: number, s = 1, collide = true): void {
  const { b, rand } = d;
  const yaw = rand() * Math.PI * 2;
  b.with(trs(x, y, z, yaw, s), () => {
    // roots spreading on the ground
    for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + rand() * 0.6; stick(d, [Math.cos(a) * 0.2, 0.35, Math.sin(a) * 0.2], [Math.cos(a) * 0.85, -0.05, Math.sin(a) * 0.85], 0.2, 0.05, N.bark, 4); }
    // trunk: a wobbly line of four points
    const lean = rand() * Math.PI * 2;
    const tp: number[][] = [[0, -0.1, 0]];
    for (let k = 1; k <= 3; k++) { const w = 0.28 * k * (k % 2 ? 1 : -0.6); tp.push([Math.cos(lean) * w, k * 1.2, Math.sin(lean) * w]); }
    const rs = [0.44, 0.33, 0.24, 0.14];
    for (let k = 0; k < 3; k++) stick(d, tp[k], tp[k + 1], rs[k], rs[k + 1], N.bark, 6);
    // branches reaching out and up, each with a twig or two
    const n = 4;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rand() * 0.8, k = 1 + (i % 2), f = 0.35 + rand() * 0.5;
      const st = tp[k].map((v, j) => v + (tp[k + 1][j] - v) * f);
      const e = 0.35 + rand() * 0.55, len = 1.2 + rand() * 0.8;
      const en = [st[0] + Math.cos(a) * Math.cos(e) * len, st[1] + Math.sin(e) * len, st[2] + Math.sin(a) * Math.cos(e) * len];
      stick(d, st, en, 0.15, 0.06, N.bark, 5);
      for (const side of [-1, 1]) {
        if (rand() < (d.quality.tier === 'low' ? 0.6 : 0.3)) continue; // fewer twigs on phones
        const a2 = a + side * (0.5 + rand() * 0.5), e2 = e + 0.2 + rand() * 0.4, l2 = 0.55 + rand() * 0.45;
        stick(d, en, [en[0] + Math.cos(a2) * Math.cos(e2) * l2, en[1] + Math.sin(e2) * l2, en[2] + Math.sin(a2) * Math.cos(e2) * l2], 0.06, 0.02, N.barkLight, 4);
      }
    }
    // the crown: a fork at the top
    const t = tp[3];
    stick(d, t, [t[0] + 0.5, t[1] + 0.9, t[2] + 0.1], 0.12, 0.03, N.barkLight, 4);
    stick(d, t, [t[0] - 0.4, t[1] + 0.75, t[2] - 0.3], 0.1, 0.03, N.barkLight, 4);
  });
  if (collide) d.col.cylinder(x, z, y, y + 3.2 * s, 0.42 * s, 'dead tree', 6);
}

// ---------------------------------------------------------------------------------------------- fences
/** A crooked wrought-iron fence through the points (closed = false), with posts at the points. Low collider. */
export function ironFence(d: Dress, pts: readonly (readonly [number, number])[], y: number | ((x: number, z: number) => number), h = 1.25): void {
  const { b, rand, col } = d;
  const yAt = typeof y === 'number' ? () => y : y;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, z0] = pts[i], [x1, z1] = pts[i + 1];
    const len = Math.hypot(x1 - x0, z1 - z0), yaw = Math.atan2(x1 - x0, z1 - z0);
    const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, my = yAt(mx, mz);
    const lean = (rand() - 0.5) * 0.16;
    b.with(trs(mx, my, mz, yaw + Math.PI / 2, 1, 0, lean), () => {
      // rails
      b.box(0, h * 0.18, 0, len, 0.06, 0.05, N.iron);
      b.box(0, h * 0.82, 0, len, 0.06, 0.05, N.iron);
      const n = Math.max(2, Math.floor(len / (d.quality.tier === 'low' ? 0.34 : 0.26)));
      for (let k = 1; k < n; k++) {
        if (rand() < 0.06) continue; // a missing bar here and there
        const t = -len / 2 + (k / n) * len, bend = (rand() - 0.5) * 0.12, hh = h * (0.92 + rand() * 0.1);
        b.box(t, hh / 2, 0, 0.04, hh, 0.04, N.iron, { roll: bend });
        b.cyl(t - Math.sin(bend) * hh, hh, 0, 0.055, 0.0, 0.16, N.ironDark, { sides: 4 });
      }
    });
    col.boxAt(mx, my + 0.55, mz, len, 1.1, 0.22, yaw + Math.PI / 2, 'iron fence');
  }
  for (const [px, pz] of pts) {
    const py = yAt(px, pz);
    b.box(px, py + (h + 0.15) / 2, pz, 0.13, h + 0.15, 0.13, N.ironDark, { roll: (rand() - 0.5) * 0.08 });
    b.blob(px, py + h + 0.2, pz, 0.09, N.iron, { detail: 0 });
  }
}

/** Old wooden picket fence through the points, with a lantern-less post at each point. Low collider. */
export function woodFence(d: Dress, pts: readonly (readonly [number, number])[], y: number, h = 1.0): void {
  const { b, rand, col } = d;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, z0] = pts[i], [x1, z1] = pts[i + 1];
    const len = Math.hypot(x1 - x0, z1 - z0), yaw = Math.atan2(x1 - x0, z1 - z0);
    const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
    b.with(trs(mx, y, mz, yaw + Math.PI / 2, 1, 0, (rand() - 0.5) * 0.1), () => {
      b.box(0, h * 0.35, 0, len, 0.1, 0.06, C.woodDark, { roll: (rand() - 0.5) * 0.06 });
      b.box(0, h * 0.75, 0, len, 0.1, 0.06, C.woodDark, { roll: (rand() - 0.5) * 0.06 });
      const n = Math.max(2, Math.floor(len / 0.32));
      for (let k = 1; k < n; k++) {
        const t = -len / 2 + (k / n) * len, hh = h * (0.85 + rand() * 0.25);
        b.box(t, hh / 2, 0.06, 0.16, hh, 0.05, rand() < 0.5 ? C.wood : C.woodLight, { roll: (rand() - 0.5) * 0.12 });
        b.geo(prismGeometry(0.16, 0.12, 0.05), trs(t, hh, 0.06), C.wood);
      }
    });
    col.boxAt(mx, y + 0.5, mz, len, 1.0, 0.2, yaw + Math.PI / 2, 'wood fence');
  }
  for (const [px, pz] of pts) d.b.box(px, y + (h + 0.2) / 2, pz, 0.18, h + 0.2, 0.18, C.woodDark, { roll: (rand() - 0.5) * 0.1 });
}

// ---------------------------------------------------------------------------------------------- small lights
/** A few church candles at (x, y, z) with tiny flames and a soft halo (on at night, out at sunrise). */
export function candles(d: Dress, x: number, y: number, z: number, n = 3, onAt = 0.2): void {
  const { b, rand } = d;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rand(), r = i === 0 ? 0 : 0.14 + rand() * 0.06;
    const cx = x + Math.cos(a) * r, cz = z + Math.sin(a) * r, h = 0.16 + rand() * 0.22;
    b.cyl(cx, y, cz, 0.055, 0.05, h, N.candle, { sides: 6 });
    b.cyl(cx, y + h + 0.01, cz, 0.035, 0.0, 0.11, N.flame, { sides: 4, glow: 1.5, glowAt: onAt });
  }
  d.glows.light(x, y + 0.35, z, 0.75, onAt, 1.1, y);
}

/** A warm lantern hanging from (x, y, z) on a short chain (bridges, eaves, the tower arm). */
export function hangingLantern(d: Dress, x: number, y: number, z: number, s = 1, onAt = 0.38): void {
  const { b } = d;
  b.box(x, y - 0.15 * s, z, 0.03, 0.3 * s, 0.03, C.iron);
  b.cyl(x, y - 0.36 * s, z, 0.16 * s, 0.02, 0.16 * s, C.iron, { sides: 4, yaw: Math.PI / 4 });
  b.box(x, y - 0.6 * s, z, 0.24 * s, 0.34 * s, 0.24 * s, C.glass, { glow: 1.3, glowAt: onAt });
  b.box(x, y - 0.8 * s, z, 0.28 * s, 0.05 * s, 0.28 * s, C.iron);
  d.glows.light(x, y - 0.6 * s, z, 1.5 * s, onAt);
}

// ---------------------------------------------------------------------------------------------- hamlet props
/** Wooden hay cart, front = local +Z. */
export function cart(d: Dress, x: number, y: number, z: number, yaw: number, load: 'hay' | 'pumpkins' | 'empty' = 'hay'): void {
  const { b, col, rand } = d;
  b.with(trs(x, y, z, yaw, 1, 0, 0.04), () => {
    b.box(0, 0.85, 0, 1.6, 0.12, 2.4, C.wood, { bevel: bv(0.03) });
    for (const s of [-1, 1]) {
      b.box(s * 0.78, 1.15, 0, 0.08, 0.5, 2.4, C.woodLight);
      b.drum(s * 0.9, 0.55, -0.2, 0.55, 0.12, C.woodDark, { sides: 10, yaw: Math.PI / 2 });
      b.drum(s * 0.97, 0.55, -0.2, 0.14, 0.08, C.iron, { sides: 6, yaw: Math.PI / 2 });
    }
    b.box(0, 1.15, -1.18, 1.6, 0.5, 0.08, C.woodLight);
    // shafts resting on the ground
    for (const s of [-0.45, 0.45]) b.box(s, 0.45, 1.9, 0.09, 0.09, 1.7, C.woodDark, { pitch: 0.42 });
    if (load === 'hay') { b.blob(0, 1.35, 0, 0.75, N.straw, { detail: 1, flat: true, scale: [1, 0.55, 1.5] }); b.blob(0.25, 1.62, -0.3, 0.4, N.straw, { detail: 0, flat: true }); }
    if (load === 'pumpkins') for (let i = 0; i < 4; i++) b.geo(pumpkinGeometry(1), trs((i % 2 - 0.5) * 0.65, 0.9, (Math.floor(i / 2) - 0.5) * 0.9, rand() * 6, 0.32), N.pumpkin, { shadeBottom: 0.65 });
  });
  col.boxAt(x, y + 0.75, z, 1.8, 1.5, 2.6, yaw, 'cart');
}

/** The blacksmith's anvil on its stump. */
export function anvil(d: Dress, x: number, y: number, z: number, yaw: number): void {
  const { b } = d;
  b.with(trs(x, y, z, yaw), () => {
    b.cyl(0, 0, 0, 0.42, 0.36, 0.6, C.woodDark, { sides: 9, shadeBottom: 0.75 });
    b.box(0, 0.72, 0, 0.32, 0.24, 0.5, N.iron, { bevel: bv(0.03) });
    b.box(0, 0.92, 0, 0.42, 0.18, 0.78, N.stoneDark, { bevel: bv(0.04) });
    b.cyl(0, 0.87, 0.48, 0.09, 0.0, 0.32, N.stoneDark, { sides: 6, pitch: Math.PI / 2 });
    // a hammer left on it
    b.box(0.08, 1.05, -0.12, 0.08, 0.08, 0.5, C.wood, { yaw: 0.6 });
    b.box(-0.05, 1.07, 0.06, 0.16, 0.12, 0.12, N.ironDark, { yaw: 0.6 });
  });
  d.col.cylinder(x, z, y, y + 1.0, 0.45, 'anvil', 6);
}

/** Stone forge with glowing coals, a hood and a chimney; smoke and a warm halo. */
export function forge(d: Dress, x: number, y: number, z: number, yaw: number): void {
  const { b } = d;
  b.with(trs(x, y, z, yaw), () => {
    b.box(0, 0.5, 0, 1.8, 1.0, 1.3, N.stoneDark, { bevel: bv(0.08), shadeBottom: 0.7 });
    b.box(0, 1.03, 0.05, 1.5, 0.08, 1.0, 0x5a3c34);
    // embers: always a little alight, brightest at night
    for (const [cx, cz, r, c] of [[0, 0.05, 0.42, 0xff7a1c], [-0.35, 0.2, 0.28, 0xffb224], [0.32, -0.1, 0.3, 0xff5e1a], [0.1, 0.32, 0.22, 0xffd84a]] as const)
      b.blob(cx, 1.08, cz, r, c, { detail: 0, flat: true, scale: [1, 0.35, 1], glow: 1.3, glowAt: -1 });
    b.box(0, 2.0, -0.3, 1.9, 0.18, 0.9, N.stone, { bevel: bv(0.05) });
    b.cyl(0, 2.08, -0.3, 0.75, 0.32, 0.9, N.stone, { sides: 4, yaw: Math.PI / 4, flat: true });
    b.box(0, 3.3, -0.3, 0.5, 1.5, 0.5, N.stoneDark, { bevel: bv(0.05) });
    for (const s of [-0.8, 0.8]) b.box(s, 1.5, -0.45, 0.2, 1.0, 0.2, N.stoneDark);
    // bellows
    b.box(1.15, 0.75, 0.2, 0.5, 0.18, 0.8, 0x8a5a3a, { bevel: bv(0.06), pitch: 0.1 });
  });
  const c = Math.cos(yaw), s = Math.sin(yaw);
  d.glows.light(x, y + 1.35, z, 2.4, -0.2, 3.6, y);
  d.lamps.push(new THREE.Vector3(x, y + 1.4, z));
  d.smoke.chimney(x - 0.3 * s, y + 4.1, z - 0.3 * c, 4, 0.9, 6);
  d.col.boxAt(x, y + 0.55, z, 1.9, 1.1, 1.4, yaw, 'forge');
  d.col.boxAt(x - 0.3 * s, y + 2.4, z - 0.3 * c, 0.6, 2.2, 0.6, yaw, 'forge chimney', false);
}

/** A friendly scarecrow with a pumpkin head and a patched violet coat, facing `yaw`. */
export function scarecrow(d: Dress, x: number, y: number, z: number, yaw: number): void {
  const { b } = d;
  b.with(trs(x, y, z, yaw), () => {
    b.box(0, 1.1, 0, 0.12, 2.2, 0.12, C.woodDark);
    b.box(0, 1.65, 0, 1.9, 0.1, 0.1, C.woodDark);
    // coat and trousers
    b.cyl(0, 0.95, 0, 0.32, 0.4, 0.8, N.cloth, { sides: 7, flat: true });
    b.box(0, 1.65, 0, 1.3, 0.3, 0.34, N.cloth, { bevel: bv(0.08) });
    b.box(0.18, 1.2, 0.2, 0.18, 0.18, 0.04, C.yellow);
    b.box(-0.15, 1.45, 0.2, 0.14, 0.14, 0.04, C.red);
    for (const s of [-1, 1]) {
      b.blob(s * 0.98, 1.62, 0, 0.13, N.straw, { detail: 0, flat: true, scale: [1.3, 0.8, 0.8] });
      b.cyl(s * 0.14, 0.4, 0, 0.1, 0.13, 0.55, 0x5b6aa8, { sides: 6 });
    }
    b.blob(0, 0.42, 0, 0.17, N.straw, { detail: 0, flat: true, scale: [2, 0.5, 1.2] });
    // pumpkin head with a wonky hat
    b.geo(pumpkinGeometry(1), trs(0, 1.82, 0, 0, [0.33, 0.3, 0.33]), N.pumpkin, { shadeBottom: 0.7 });
    b.cyl(0, 2.2, 0, 0.38, 0.38, 0.05, 0x6b4f2e, { sides: 10, roll: 0.15 });
    b.cyl(0, 2.22, 0, 0.2, 0.08, 0.42, 0x6b4f2e, { sides: 8, roll: 0.3 });
    const glow = { glow: 1.4, glowAt: 0.25 };
    b.box(-0.1, 2.0, 0.305, 0.07, 0.07, 0.02, N.flame, glow);
    b.box(0.1, 2.0, 0.305, 0.07, 0.07, 0.02, N.flame, glow);
    b.box(0, 1.9, 0.31, 0.18, 0.04, 0.02, N.flame, glow);
  });
  d.col.cylinder(x, z, y, y + 2.2, 0.25, 'scarecrow', 6);
}

/** Little garden shed with a slanted roof and a lit window, door = local +Z. */
export function shed(d: Dress, x: number, y: number, z: number, yaw: number, roof: number = C.red): void {
  const { b, col } = d;
  b.with(trs(x, y, z, yaw, 1, 0, 0.03), () => {
    b.box(0, 1.1, 0, 2.6, 2.2, 2.2, C.woodLight, { bevel: bv(0.04), shadeBottom: 0.7 });
    for (const s of [-1.25, -0.4, 0.4, 1.25]) b.box(s, 1.1, 1.11, 0.08, 2.2, 0.04, C.wood);
    b.box(0.35, 0.9, 1.13, 0.9, 1.7, 0.06, C.woodDark, { bevel: bv(0.02) });
    b.box(-0.85, 1.45, 1.13, 0.5, 0.45, 0.05, C.glass, { glow: 1.0, glowAt: 0.4 });
    b.geo(prismGeometry(3.1, 1.0, 2.8), trs(0, 2.2, 0, Math.PI / 2), roof, { shadeBottom: 0.75 });
    b.box(0.95, 0.05, 1.5, 0.4, 0.1, 0.3, C.stoneDark);
  });
  col.boxAt(x, y + 1.2, z, 2.7, 2.4, 2.3, yaw, 'shed');
}

/** A tall lantern post with a hooked arm and a lantern hanging from it (paths, bridge mouths). */
export function hookLantern(d: Dress, x: number, y: number, z: number, armYaw: number, h = 3.0): void {
  const { b } = d;
  b.cyl(x, y, z, 0.16, 0.11, 0.25, C.woodDark, { sides: 6 });
  b.cyl(x, y + 0.2, z, 0.08, 0.06, h - 0.1, C.woodDark, { sides: 6 });
  const ax = x + Math.sin(armYaw) * 0.55, az = z + Math.cos(armYaw) * 0.55;
  b.box((x + ax) / 2, y + h - 0.05, (z + az) / 2, 0.06, 0.06, 0.62, C.woodDark, { yaw: armYaw });
  b.box((x + ax * 2) / 3 - x / 3 + x / 3, y + h - 0.3, (z + az * 2) / 3, 0.04, 0.4, 0.04, C.woodDark, { yaw: armYaw, pitch: 0.7 });
  hangingLantern(d, ax, y + h - 0.08, az, 1);
  d.lamps.push(new THREE.Vector3(ax, y + h - 0.7, az));
  d.col.cylinder(x, z, y, y + h, 0.14, 'lantern post', 6);
}
