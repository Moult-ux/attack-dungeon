import * as THREE from 'three/webgpu';
import type { GameContext, Quality } from '../core/types';
import type { Island, LevelData } from '../core/level';
import { Builder, trs, type KitOpts } from './builder';
import type { ClothBuilder } from './cloth';
import type { Colliders } from './colliders';
import type { Glows, Smoke } from './fx';
import { KIT_SCALE, type Kit } from './kit';
import type { CityUniforms } from './materials';

export type { Island };

/** Palette (sRGB hex) — see the art-direction section of ARCHITECTURE.md. */
export const C = {
  stone: 0xdfd2bb, stoneLight: 0xefe5d0, stoneDark: 0xb3a48f, stoneGrey: 0x8c9198, slate: 0x5b6470,
  wood: 0xb9824a, woodDark: 0x7c4c2e, woodLight: 0xd9a868, iron: 0x3b4252, gold: 0xf4c24d, bronze: 0xc98a3a,
  cream: 0xf6ecd4, plaster: 0xf2e6cc,
  blue: 0x2a8de0, blueDark: 0x1a4fa8, red: 0xdb4437, redDark: 0xa82a2e, yellow: 0xf7b731, green: 0x2fae6a, greenDark: 0x1d7d55,
  violet: 0x7d55d6, violetDark: 0x4a2f9a, turquoise: 0x2fe6d2, magenta: 0xe85ad0,
  leaf: 0x6cc24a, leafLight: 0x9bd85a, leafDark: 0x3f9a47, blossom: 0xf7a8c4, blossomLight: 0xffd3e0, autumn: 0xf2a93b, autumnDark: 0xe0732f,
  glass: 0xffe6b0, water: 0x49b8d8, cloth: 0xf4ead6,
} as const;

export interface Animated { update(t: number, dt: number, ctx: GameContext): void }

/** Everything a dresser needs while building one island. */
export interface Dress {
  ctx: GameContext;
  kit: Kit;
  level: LevelData;
  quality: Quality;
  uniforms: CityUniforms;
  cityMat: THREE.Material;
  clothMat: THREE.Material;
  /** Static geometry of the current island (one draw call). */
  b: Builder;
  cloth: ClothBuilder;
  col: Colliders;
  glows: Glows;
  smoke: Smoke;
  rand: () => number;
  /** Objects that move (added to the scene by the caller). */
  root: THREE.Group;
  animated: Animated[];
  /** Positions of the brightest lamps, for the optional real point lights on `high`. */
  lamps: THREE.Vector3[];
}

export interface PlaceOpts extends KitOpts {
  /** Multiplier on KIT_SCALE (or absolute scale when `abs` is set). */
  scale?: number;
  abs?: number;
  /** false = no collider; number = hull cell size in metres (default 0.7; big = a plain box). */
  collide?: boolean | number;
  y?: number;
  /** Non-uniform stretch (x, y, z) applied on top of the scale. */
  stretch?: [number, number, number];
  pitch?: number; roll?: number;
  /** Put the centre of the model's footprint (not its origin) at (x, z) — the kit's fences are modelled off-centre. */
  center?: boolean;
}

/** Place a kit model standing on the ground at world (x, z), ground height y, facing yaw (+Z of the model = its front). */
export function place(d: Dress, name: string, x: number, y: number, z: number, yaw = 0, o: PlaceOpts = {}): THREE.Matrix4 {
  const s = o.abs ?? KIT_SCALE * (o.scale ?? 1);
  const st = o.stretch ?? [1, 1, 1];
  if (o.center) {
    const g = d.kit.geometry(name); g.computeBoundingBox();
    const cx = (g.boundingBox!.min.x + g.boundingBox!.max.x) / 2 * s * st[0], cz = (g.boundingBox!.min.z + g.boundingBox!.max.z) / 2 * s * st[2];
    x -= cx * Math.cos(yaw) + cz * Math.sin(yaw); z -= -cx * Math.sin(yaw) + cz * Math.cos(yaw);
  }
  const m = trs(x, y + (o.y ?? 0), z, yaw, [s * st[0], s * st[1], s * st[2]], o.pitch ?? 0, o.roll ?? 0);
  d.b.kitModel(name, m, o);
  if (o.collide !== false) d.col.kitHull(name, d.b.matrix(m), typeof o.collide === 'number' ? o.collide : 0.7);
  return m;
}

/** Scale used for small props (barrels, crates…): the kit's props are oversized next to its doors. */
export const PROP = 5;

/** A cluster of props: entries are [name, dx, dz, yaw?, scale?, dy?], placed relative to (x, z) rotated by `yaw`. */
export function props(d: Dress, x: number, y: number, z: number, yaw: number, items: readonly (readonly [string, number, number, number?, number?, number?])[], collide = true): void {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  for (const [name, dx, dz, r = 0, sc = 1, dy = 0] of items) {
    const wx = x + dx * c + dz * s, wz = z - dx * s + dz * c;
    place(d, name, wx, y + dy, wz, yaw + r, { abs: PROP * sc, collide: collide && dy < 2.2 ? 4 : false });
  }
}

/** Yaw that makes a model at (x, z) face the point (tx, tz). */
export const faceTo = (x: number, z: number, tx: number, tz: number) => Math.atan2(tx - x, tz - z);

/** Street lantern: iron post with a glowing lamp, a halo and a pool of light on the ground at dusk. */
export function lantern(d: Dress, x: number, y: number, z: number, o: { h?: number; lamp?: boolean; collide?: boolean } = {}): void {
  const h = o.h ?? 3.3;
  const onAt = 0.4 + d.rand() * 0.14;
  d.b.with(trs(x, y, z, d.rand() * Math.PI), () => {
    d.b.cyl(0, 0, 0, 0.24, 0.16, 0.3, C.iron, { sides: 8 });
    d.b.cyl(0, 0.3, 0, 0.075, 0.06, h - 0.75, C.iron, { sides: 6 });
    d.b.cyl(0, h - 0.5, 0, 0.2, 0.26, 0.08, C.iron, { sides: 4, yaw: Math.PI / 4 });
    d.b.box(0, h - 0.2, 0, 0.3, 0.44, 0.3, C.glass, { glow: 1.25, glowAt: onAt });
    for (const [cx, cz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) d.b.box(cx * 0.17, h - 0.2, cz * 0.17, 0.04, 0.48, 0.04, C.iron);
    d.b.cyl(0, h + 0.03, 0, 0.34, 0.03, 0.26, C.iron, { sides: 4, yaw: Math.PI / 4 });
    d.b.blob(0, h + 0.33, 0, 0.06, C.gold, { detail: 0 });
  });
  d.glows.light(x, y + h - 0.2, z, 1.9, onAt, 3.4, y);
  if (o.lamp !== false) d.lamps.push(new THREE.Vector3(x, y + h - 0.2, z));
  if (o.collide !== false) d.col.cylinder(x, z, y, y + h, 0.2, 'lantern', 6);
}

/** Leafy stylised tree: bent trunk + a few faceted blobs, lighter on top. */
export function leafTree(d: Dress, x: number, y: number, z: number, s = 1, colors: readonly [number, number, number] = [C.leaf, C.leafLight, C.leafDark], collide = true): void {
  const r = d.rand;
  const yaw = r() * 6.283, lean = (r() - 0.5) * 0.16;
  d.b.with(trs(x, y, z, yaw, s), () => {
    d.b.cyl(0, -0.2, 0, 0.42, 0.26, 2.4, C.woodDark, { sides: 7, roll: lean, shadeBottom: 0.75 });
    d.b.cyl(0.05, 2.0, 0, 0.27, 0.16, 1.6, C.woodDark, { sides: 6, roll: -lean * 2 });
    d.b.cyl(0.25, 2.2, 0.1, 0.13, 0.08, 1.3, C.woodDark, { sides: 5, roll: -0.7 });
    const blobs: [number, number, number, number, number][] = [
      [0, 4.3, 0, 2.0, 0], [1.3, 3.6, 0.4, 1.35, 1], [-1.2, 3.7, -0.5, 1.45, 2], [0.2, 3.5, -1.3, 1.25, 2], [-0.3, 5.4, 0.3, 1.25, 1], [0.1, 3.4, 1.3, 1.15, 0],
    ];
    for (const [bx, by, bz, br, ci] of blobs) {
      d.b.blob(bx + (r() - 0.5) * 0.3, by + (r() - 0.5) * 0.3, bz + (r() - 0.5) * 0.3, br, colors[ci], { flat: true, detail: 1, scale: [1, 0.82, 1], yaw: r() * 6, shadeBottom: 0.62 });
    }
  });
  if (collide) {
    d.col.cylinder(x, z, y, y + 2.6 * s, 0.4 * s, 'tree trunk', 6);
    // canopy: you can land on it
    d.col.cylinder(x, z, y + 2.7 * s, y + 5.6 * s, 2.0 * s, 'tree canopy', 8, false);
  }
}

/** Trimmed hedge block. */
export function hedge(d: Dress, x: number, y: number, z: number, yaw: number, len: number, h = 1.0, w = 0.9): void {
  d.b.box(x, y + h / 2 - 0.05, z, len, h, w, C.leafDark, { yaw, bevel: 0.22, shadeBottom: 0.7 });
  d.col.boxAt(x, y + h / 2, z, len, h, w, yaw, 'hedge');
}

/** Rope as a thin three-sided tube through `pts`. */
export function rope(b: Builder, pts: THREE.Vector3[], r = 0.03, color: number = C.woodDark): void {
  const curve = new THREE.CatmullRomCurve3(pts);
  b.geo(new THREE.TubeGeometry(curve, Math.max(4, pts.length), r, 3, false), null, color);
}

const BUNTING = [C.red, C.cream, C.blue, C.yellow, C.cream, C.green] as const;
/** Festive string of pennants between two points (rope in the static mesh, pennants in the cloth mesh). */
export function bunting(d: Dress, a: THREE.Vector3, b: THREE.Vector3, sag = 1.0, colors: readonly THREE.ColorRepresentation[] = BUNTING): void {
  const pts = d.cloth.bunting(a, b, sag, colors);
  rope(d.b, pts, 0.025);
}

/** Tall pole with a streaming flag. */
export function flagPole(d: Dress, x: number, y: number, z: number, h: number, color: number, o: { len?: number; fh?: number; tail?: number; stripe?: number; collide?: boolean } = {}): void {
  d.b.cyl(x, y, z, 0.16, 0.12, 0.3, C.stoneDark, { sides: 8 });
  d.b.cyl(x, y + 0.3, z, 0.07, 0.045, h - 0.3, C.woodDark, { sides: 6 });
  d.b.blob(x, y + h + 0.06, z, 0.11, C.gold, { detail: 0 });
  const fh = o.fh ?? 1.1;
  d.cloth.poleFlag(x, y + h - fh - 0.08, z, o.len ?? 2.2, fh, color, { tail: o.tail ?? 0.25, stripe: o.stripe });
  if (o.collide !== false) d.col.cylinder(x, z, y, y + Math.min(h, 3), 0.14, 'flag pole', 6);
}

export { trs, KIT_SCALE };
