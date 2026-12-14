/**
 * « Chez Chouette » — the shop in the world (docs/design/boutique.md § 4).
 *
 * Dresses the little curtained stage of the Marché (`level.shop.stage`) as a shop that reads from the bridge and from
 * the air, and builds the two plank nests of `level.perches`:
 *  - `city-echoppe`  (city material, 1 draw call): striped awning with a scalloped valance, the « CHEZ CHOUETTE »
 *    board (gold letters on both faces), the owl-face blade sign turned toward the bridge, the counter with its
 *    brass scale, till and three goodies, two displayed gliders in catalogue colours, lanterns and a string of
 *    bulbs that light at dusk, crates of goodies, and the golden rug on its low round dais;
 *  - `city-nids`     (city material, 1 draw call): the two plank nests on the rock needles;
 *  - `city-chouette` (own material, skinned, 1 draw call): Madame Chouette, the big gold coin turning on top of the
 *    board and two kites flying over the awning. Transform-only animation (a few bones driven on the CPU, no
 *    allocation per frame); she reacts to `shop:*` events.
 * Nothing here casts a shadow on the low tier. Lantern halos go through the shared `Glows` batch (no draw call).
 *
 * Local frame of the stage (the same as `stagePoint()` in core/level.ts): x = to the RIGHT of someone standing on
 * the square and facing the stage (the bridge side), y = up from the grass, z = toward the square.
 */
import * as THREE from 'three/webgpu';
import { Fn, attribute, float, mix, normalView, positionViewDirection, smoothstep, vec3, vertexColor } from 'three/tsl';
import { CATALOGUE, type VoilePalette } from '../core/catalogue';
import type { GameContext } from '../core/types';
import { Builder, trs } from './builder';
import { C, type Dress, type Island, PROP, place } from './context';

// ---------------------------------------------------------------------------------------------- layout (stage frame)
const DECK = 0.76;
/** Awning: back edge (on the curtain beam) → front edge (past the front posts). */
const AWN = { x: 2.86, zBack: -1.62, yBack: 4.3, zFront: 1.98, yFront: 3.42 };
const POST_X = 2.42, POST_Z = 1.5;
/** The rug lies on a low dais: higher than 0.22 m, so world/vegetation.ts grows no grass through it (a flat rug drowns in grass). */
const RUG_R = 1.42, DAIS_H = 0.25;
const OWL_SCALE = 1.12;

const awningY = (z: number) => {
  // gentle convex curve: flatter at the back, steeper toward the valance
  const u = (z - AWN.zBack) / (AWN.zFront - AWN.zBack);
  return AWN.yBack + (AWN.yFront - AWN.yBack) * (0.55 * u + 0.45 * u * u);
};

const PLUM = 0x2b2f6e, OWL = 0x9c6236, OWL_DARK = 0x6e4127, OWL_LIGHT = 0xd9a86a, FACE = 0xf6e7c8, AMBER = 0xf2a12e, INK = 0x2a2233;

const voile = (key: string): VoilePalette => {
  const it = CATALOGUE.find((i) => i.id === `voile:${key}`);
  return it && it.kind === 'voile' ? it.palette : { gores: [C.red, C.yellow, C.green, C.blue, C.blue, C.green, C.yellow, C.red], band: C.cream, frame: C.wood, keel: C.woodDark, caps: C.gold };
};

// ---------------------------------------------------------------------------------------------- block letters
type Seg = readonly [number, number, number, number];
const arc = (cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, n: number): Seg[] => {
  const out: Seg[] = [];
  for (let i = 0; i < n; i++) {
    const t0 = a0 + ((a1 - a0) * i) / n, t1 = a0 + ((a1 - a0) * (i + 1)) / n;
    out.push([cx + Math.cos(t0) * rx, cy + Math.sin(t0) * ry, cx + Math.cos(t1) * rx, cy + Math.sin(t1) * ry]);
  }
  return out;
};
const D = Math.PI / 180;
/** Unit-cell strokes (x right, y up, 0..1). Only the letters of « CHEZ CHOUETTE ». */
const GLYPHS: Record<string, Seg[]> = {
  C: arc(0.5, 0.5, 0.5, 0.5, 42 * D, 318 * D, 6),
  H: [[0, 0, 0, 1], [1, 0, 1, 1], [0, 0.5, 1, 0.5]],
  E: [[0, 0, 0, 1], [0, 1, 0.92, 1], [0, 0.52, 0.78, 0.52], [0, 0, 0.92, 0]],
  Z: [[0, 1, 1, 1], [1, 1, 0, 0], [0, 0, 1, 0]],
  O: arc(0.5, 0.5, 0.5, 0.5, 0, 360 * D, 8),
  U: [[0, 1, 0, 0.42], [1, 1, 1, 0.42], ...arc(0.5, 0.42, 0.5, 0.42, 180 * D, 360 * D, 5)],
  T: [[0, 1, 1, 1], [0.5, 1, 0.5, 0]],
};

/** A line of block letters centred on x = 0, baseline y0, standing on the plane z (facing +z). */
function letters(b: Builder, s: string, y0: number, z: number, h: number, w: number, gap: number, t: number, color: number, glowAt: number): void {
  const n = s.length;
  const total = n * w + (n - 1) * gap;
  let x = -total / 2;
  for (const ch of s) {
    for (const [x0, ya, x1, yb] of GLYPHS[ch] ?? []) {
      const ax = x + t / 2 + x0 * (w - t), ay = y0 + t / 2 + ya * (h - t);
      const bx = x + t / 2 + x1 * (w - t), by = y0 + t / 2 + yb * (h - t);
      const len = Math.hypot(bx - ax, by - ay);
      const ext = ch === 'C' || ch === 'O' || (ch === 'U' && ya < 0.5) ? t * 0.45 : t;
      b.geo(new THREE.BoxGeometry(len + ext, t, 0.05), trs((ax + bx) / 2, (ay + by) / 2, z + 0.025, 0, 1, 0, Math.atan2(by - ay, bx - ax)), color, { glow: 0.55, glowAt });
    }
    x += w + gap;
  }
}

// ---------------------------------------------------------------------------------------------- skinned builder
/** Accumulates parts of a skinned mesh: every vertex belongs to exactly one bone. */
class SkinBuilder {
  pos: number[] = []; nor: number[] = []; col: number[] = []; fx: number[] = []; bone: number[] = []; idx: number[] = [];
  private _v = new THREE.Vector3(); private _n = new THREE.Vector3(); private _nm = new THREE.Matrix3(); private _c = new THREE.Color();
  /**
   * `color` may be a function of the vertex position (owl space) for painted parts. `fx` = [dusk emissive,
   * roughness, gold rim].
   */
  add(g: THREE.BufferGeometry, m: THREE.Matrix4, color: number | ((p: THREE.Vector3, out: THREE.Color) => void), bone: number, fx: readonly [number, number, number] = [0, 0.8, 0]): this {
    const P = g.getAttribute('position'), N = g.getAttribute('normal'), I = g.getIndex();
    const base = this.pos.length / 3;
    this._nm.getNormalMatrix(m);
    if (typeof color === 'number') this._c.set(color);
    for (let i = 0; i < P.count; i++) {
      this._v.fromBufferAttribute(P, i).applyMatrix4(m);
      this.pos.push(this._v.x, this._v.y, this._v.z);
      this._n.fromBufferAttribute(N, i).applyMatrix3(this._nm).normalize();
      this.nor.push(this._n.x, this._n.y, this._n.z);
      if (typeof color === 'function') color(this._v, this._c);
      this.col.push(this._c.r, this._c.g, this._c.b);
      this.fx.push(fx[0], fx[1], fx[2]);
      this.bone.push(bone);
    }
    const flip = m.determinant() < 0;
    const n = I ? I.count : P.count;
    for (let i = 0; i < n; i += 3) {
      const a = I ? I.getX(i) : i, b = I ? I.getX(i + 1) : i + 1, c = I ? I.getX(i + 2) : i + 2;
      if (flip) this.idx.push(base + a, base + c, base + b); else this.idx.push(base + a, base + b, base + c);
    }
    g.dispose();
    return this;
  }
  get triangles() { return this.idx.length / 3; }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    const n = this.pos.length / 3;
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('fx', new THREE.Float32BufferAttribute(this.fx, 3));
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { si[i * 4] = this.bone[i]; sw[i * 4] = 1; }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    g.setIndex(this.idx);
    return g;
  }
}

/** M = T(x,y,z) · R(yaw, pitch, roll) · S(s). */
const M = (x: number, y: number, z: number, s: number | [number, number, number] = 1, yaw = 0, pitch = 0, roll = 0) => trs(x, y, z, yaw, s, pitch, roll);

// ---------------------------------------------------------------------------------------------- entry point
/** Called by dressMarket once the stage exists. */
export function dressEchoppe(d: Dress, I: Island): void {
  const shop = d.level.shop;
  const [SX, , SZ] = shop.stage.position;
  const yaw = shop.stage.yaw, G = I.topY;
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  /** Stage frame → world (x, z). */
  const W = (lx: number, lz: number): [number, number] => [SX + cy * lx + sy * lz, SZ - sy * lx + cy * lz];
  const b = new Builder(d.kit);
  const db: Dress = { ...d, b };
  const glowAt = 0.46;

  b.with(trs(SX, G, SZ, yaw), () => {
    // ---- front posts, front beam and braces (the curtain posts at the back already exist)
    for (const s of [-1, 1]) {
      b.box(s * POST_X, DECK + 1.36, POST_Z, 0.2, 2.72, 0.2, C.woodDark);
      b.box(s * POST_X, DECK + 0.08, POST_Z, 0.3, 0.16, 0.3, C.stoneDark);
      // red and cream painted bands
      for (const h of [1.0, 1.45, 1.9]) b.box(s * POST_X, DECK + h, POST_Z, 0.22, 0.12, 0.22, h === 1.45 ? C.cream : C.red);
      b.box(s * (POST_X - 0.36), DECK + 2.42, POST_Z, 0.62, 0.11, 0.1, C.woodDark, { roll: s * 0.75 });
    }
    b.box(0, awningY(POST_Z) - 0.12, POST_Z, POST_X * 2 + 0.3, 0.16, 0.16, C.woodDark);

    // ---- the awning: eight red / cream stripes in three facets, scalloped valance, gold piping
    const facets = 3;
    for (let i = 0; i < 8; i++) {
      const w = (AWN.x * 2) / 8, x = -AWN.x + w * (i + 0.5), col = i % 2 ? C.cream : C.red;
      for (let f = 0; f < facets; f++) {
        const z0 = AWN.zBack + ((AWN.zFront - AWN.zBack) * f) / facets, z1 = AWN.zBack + ((AWN.zFront - AWN.zBack) * (f + 1)) / facets;
        const y0 = awningY(z0), y1 = awningY(z1), len = Math.hypot(z1 - z0, y1 - y0);
        b.box(x, (y0 + y1) / 2, (z0 + z1) / 2, w + 0.01, 0.07, len + 0.03, col, { pitch: Math.atan2(y0 - y1, z1 - z0), shadeBottom: 0.8 });
      }
      // scallop under the front edge
      const sc = new THREE.CircleGeometry(w / 2, 7, Math.PI, Math.PI);
      b.geo(sc, trs(x, AWN.yFront + 0.02, AWN.zFront + 0.035, 0, [1, 1.05, 1]), col);
      b.geo(new THREE.CircleGeometry(w / 2, 7, Math.PI, Math.PI), trs(x, AWN.yFront + 0.02, AWN.zFront + 0.025, Math.PI, [1, 1.05, 1]), col, { shadeBottom: 0.7 });
    }
    // side valances (seen from the bridge and from the citadel)
    for (const s of [-1, 1]) {
      for (let k = 0; k < 5; k++) {
        const z = AWN.zBack + 0.36 + k * 0.72, y = awningY(z), col = k % 2 ? C.cream : C.red;
        b.geo(new THREE.CircleGeometry(0.36, 6, Math.PI, Math.PI), trs(s * (AWN.x + 0.015), y + 0.02, z, s * Math.PI / 2), col);
        b.geo(new THREE.CircleGeometry(0.36, 6, Math.PI, Math.PI), trs(s * (AWN.x + 0.005), y + 0.02, z, -s * Math.PI / 2), col, { shadeBottom: 0.7 });
      }
    }
    b.box(0, AWN.yFront + 0.03, AWN.zFront + 0.02, AWN.x * 2 + 0.08, 0.07, 0.09, C.gold);

    // ---- string of bulbs along the valance (warm at dusk)
    for (let k = 0; k < 9; k++) {
      const x = -2.6 + k * 0.65, sag = 0.12 * Math.sin((k / 8) * Math.PI);
      b.geo(new THREE.OctahedronGeometry(0.07, 0), trs(x, AWN.yFront - 0.44 - sag, AWN.zFront + 0.07, 0.4, [1, 1.25, 1]), C.glass, { glow: 1.4, glowAt: glowAt + (k % 3) * 0.02 });
    }
    {
      const pts: THREE.Vector3[] = [];
      for (let k = 0; k <= 16; k++) { const x = -2.6 + (k / 16) * 5.2, sag = 0.12 * Math.sin((k / 16) * Math.PI); pts.push(new THREE.Vector3(x, AWN.yFront - 0.36 - sag, AWN.zFront + 0.07)); }
      b.geo(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.012, 3, false), null, C.woodDark);
    }

    // ---- the « CHEZ CHOUETTE » board standing on the front of the awning, double-sided, with its crest
    const BZ = 1.32, BY = awningY(BZ) + 0.12, BW = 3.9, BH = 1.08, BT = 0.12;
    const bc = BY + BH / 2;
    b.box(0, bc, BZ, BW + 0.14, BH + 0.14, BT - 0.03, C.gold);
    b.box(0, bc, BZ, BW, BH, BT, PLUM, { bevel: 0.04 });
    b.drum(0, BY + BH, BZ, 0.5, BT - 0.03, C.gold, { sides: 12 });
    b.drum(0, BY + BH, BZ, 0.43, BT, PLUM, { sides: 12 });
    for (const side of [0, Math.PI]) {
      b.with(trs(0, 0, BZ, side), () => {
        letters(b, 'CHOUETTE', BY + 0.14, BT / 2, 0.5, 0.36, 0.08, 0.085, C.gold, glowAt);
        if (side) return; // the back face (seen from afar) only carries the big word
        letters(b, 'CHEZ', BY + 0.74, BT / 2, 0.24, 0.17, 0.05, 0.05, C.cream, glowAt + 0.04);
        // little gold stars at both ends of the « CHEZ » line
        for (const s of [-1, 1]) b.blob(s * 0.62, BY + 0.86, BT / 2 + 0.02, 0.06, C.gold, { detail: 0, flat: true, glow: 0.6, glowAt });
      });
    }
    // feet of the board and the iron stay that holds the coin's axle
    for (const s of [-1, 1]) {
      b.box(s * 1.5, BY - 0.07, BZ, 0.12, 0.26, 0.2, C.iron);
      b.box(s * 1.5, BY + 0.54, BZ - 0.69, 0.06, 0.06, 1.4, C.iron, { pitch: -0.445 });
    }
    b.cyl(0, BY + BH + 0.4, BZ, 0.05, 0.04, 0.32, C.iron, { sides: 6 });
    b.cyl(0, BY + BH + 0.38, BZ, 0.1, 0.06, 0.08, C.gold, { sides: 8 });

    // ---- blade sign toward the bridge: an owl face on a medallion, under an iron bracket
    {
      // high enough that Madame Chouette stays in sight from the bridge, below the sign
      const x0 = POST_X + 0.1, by = DECK + 2.5;
      b.box(x0 + 0.55, by, POST_Z, 1.1, 0.07, 0.07, C.iron);
      b.box(x0 + 0.3, by - 0.24, POST_Z, 0.62, 0.05, 0.05, C.iron, { roll: 0.62 });
      b.blob(x0 + 1.12, by, POST_Z, 0.06, C.gold, { detail: 0 });
      const mx = x0 + 0.76, my = by - 0.6;
      for (const s of [-0.22, 0.22]) b.box(mx, by - 0.1, POST_Z + s, 0.02, 0.2, 0.02, C.iron);
      b.with(trs(mx, my, POST_Z, Math.PI / 2), () => {
        b.drum(0, 0, 0, 0.46, 0.08, C.woodDark, { sides: 14 });
        // ear tufts
        for (const s of [-1, 1]) b.geo(new THREE.ConeGeometry(0.11, 0.26, 4), trs(s * 0.27, 0.42, 0, 0, [1, 1, 0.3], 0, -s * 0.45), C.woodDark);
        for (const face of [0, Math.PI]) {
          b.with(trs(0, 0, 0, face), () => {
            b.geo(new THREE.CircleGeometry(0.4, 14), trs(0, 0, 0.042), OWL_LIGHT);
            for (const s of [-1, 1]) {
              b.geo(new THREE.CircleGeometry(0.15, 10), trs(s * 0.15, 0.06, 0.046), FACE);
              b.geo(new THREE.CircleGeometry(0.095, 8), trs(s * 0.15, 0.05, 0.05), AMBER);
              b.geo(new THREE.CircleGeometry(0.055, 6), trs(s * 0.15, 0.05, 0.054), INK);
              b.geo(new THREE.RingGeometry(0.15, 0.18, 10), trs(s * 0.15, 0.06, 0.056), C.gold);
            }
            b.geo(new THREE.CircleGeometry(0.06, 3), trs(0, -0.12, 0.052, 0, [1, 1.5, 1], 0, -Math.PI / 2), C.autumnDark);
          });
        }
      });
    }

    // ---- counter (left front of the deck) with the scale, the till and three goodies
    {
      const cx = -1.32, cz = 0.86, top = DECK + 0.86;
      b.box(cx, DECK + 0.42, cz, 1.9, 0.84, 0.66, C.wood, { bevel: 0.04, shadeBottom: 0.72 });
      b.box(cx, DECK + 0.4, cz + 0.34, 1.6, 0.52, 0.04, C.redDark);
      b.drum(cx, DECK + 0.42, cz + 0.37, 0.16, 0.04, C.gold, { sides: 12 });
      b.box(cx, top + 0.03, cz, 2.04, 0.07, 0.78, C.woodLight);
      // brass scale
      const sx = cx - 0.66;
      b.cyl(sx, top + 0.06, cz, 0.11, 0.08, 0.05, C.bronze, { sides: 8 });
      b.cyl(sx, top + 0.11, cz, 0.022, 0.022, 0.42, C.bronze, { sides: 6 });
      b.box(sx, top + 0.54, cz, 0.5, 0.03, 0.03, C.bronze, { roll: 0.08 });
      for (const s of [-1, 1]) {
        const px = sx + s * 0.24, py = top + 0.54 + s * 0.02;
        b.box(px, py - 0.1, cz, 0.01, 0.2, 0.01, C.iron);
        b.cyl(px, py - 0.24, cz, 0.05, 0.12, 0.04, C.bronze, { sides: 7 });
      }
      b.blob(sx - 0.24, top + 0.36, cz, 0.05, C.gold, { detail: 0, scale: [1, 0.45, 1] });
      // the till: a little red chest, lid open, heaped with coins
      const tx = cx - 0.05;
      b.box(tx, top + 0.18, cz - 0.05, 0.5, 0.3, 0.34, C.redDark);
      for (const s of [-1, 1]) b.box(tx + s * 0.16, top + 0.18, cz - 0.05, 0.05, 0.31, 0.35, C.gold);
      b.box(tx, top + 0.42, cz - 0.27, 0.5, 0.3, 0.06, C.redDark, { pitch: -0.32 });
      b.blob(tx, top + 0.34, cz - 0.04, 0.2, C.gold, { detail: 0, flat: true, scale: [1.15, 0.4, 0.8], glow: 0.5, glowAt: -1 });
      for (const [ox, oz] of [[-0.12, 0.08], [0.1, 0.1], [0.02, -0.06]]) b.drum(tx + ox, top + 0.4, cz - 0.04 + oz, 0.05, 0.015, C.gold, { sides: 6, pitch: 1.2, yaw: ox * 9 });
      // goodies: a compass, a cloud feather, a spool of gold ribbon
      const gx = cx + 0.52;
      b.drum(gx, top + 0.1, cz + 0.12, 0.12, 0.04, C.bronze, { sides: 12, pitch: -1.2 });
      b.box(gx, top + 0.125, cz + 0.12, 0.16, 0.01, 0.03, C.red, { yaw: 0.6 });
      b.blob(gx + 0.24, top + 0.12, cz - 0.08, 0.17, 0xf2f6ff, { detail: 1, scale: [0.3, 0.16, 1], yaw: 0.5, roll: 0.25 });
      b.box(gx + 0.24, top + 0.1, cz - 0.08, 0.015, 0.015, 0.4, C.woodLight, { yaw: 0.5 });
      b.cyl(gx - 0.08, top + 0.06, cz - 0.18, 0.08, 0.08, 0.22, C.woodLight, { sides: 8 });
      b.cyl(gx - 0.08, top + 0.09, cz - 0.18, 0.1, 0.1, 0.16, C.gold, { sides: 8, glow: 0.4, glowAt });
    }

    // ---- two displayed gliders, hung under the awning on both sides, in catalogue colours
    const glider = (side: number, pal: VoilePalette) => {
      const x = side * (POST_X + 0.04), zc = -0.2, yc = 2.62, R = 1.05, K = 0.55, hy = yc - 0.95;
      const at = (a: number): [number, number] => [Math.sin(a) * R, yc + Math.cos(a) * R * K];
      b.with(trs(x, 0, zc, side * Math.PI / 2), () => {
        for (let g = 0; g < 8; g++) {
          const a0 = -0.95 + (g / 8) * 1.9, a1 = -0.95 + ((g + 1) / 8) * 1.9;
          const [x0, y0] = at(a0), [x1, y1] = at(a1);
          const roll = Math.atan2(y1 - y0, x1 - x0), chord = Math.hypot(x1 - x0, y1 - y0) + 0.02;
          b.box((x0 + x1) / 2, (y0 + y1) / 2, 0, chord, 0.09, 0.62, pal.gores[g], { roll });
          b.box((x0 + x1) / 2, (y0 + y1) / 2 + 0.005, 0.32, chord, 0.1, 0.05, pal.band, { roll, glow: pal.glow ? 0.35 : 0, glowAt });
        }
        // lines down to the hang point, the grip, and the iron hook up to the awning
        for (const k of [-0.85, -0.3, 0.3, 0.85]) {
          const [tx, ty] = at(k), l = Math.hypot(tx, ty - hy);
          b.box(tx / 2, (ty + hy) / 2, 0.05, 0.012, l, 0.012, pal.keel, { roll: Math.atan2(-tx, ty - hy) });
        }
        b.box(0, hy - 0.03, 0.05, 0.24, 0.06, 0.06, pal.caps);
        const top = yc + R * K, hook = awningY(zc) - top;
        b.box(0, top + hook / 2, 0, 0.03, hook, 0.03, C.iron);
      });
    };
    glider(1, voile('cristal'));
    glider(-1, voile('dragon'));

    // ---- hanging lanterns at the front corners
    for (const s of [-1, 1]) {
      const lx = s * (POST_X + 0.05), lz = POST_Z + 0.36, ly = AWN.yFront - 0.62;
      b.box(lx, ly + 0.42, lz - 0.18, 0.04, 0.04, 0.4, C.iron);
      b.box(lx, ly + 0.3, lz, 0.02, 0.24, 0.02, C.iron);
      b.cyl(lx, ly + 0.14, lz, 0.17, 0.03, 0.14, C.iron, { sides: 4, yaw: Math.PI / 4 });
      b.box(lx, ly - 0.06, lz, 0.22, 0.32, 0.22, C.glass, { glow: 1.3, glowAt });
      for (const [cx2, cz2] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) b.box(lx + cx2 * 0.12, ly - 0.06, lz + cz2 * 0.12, 0.03, 0.36, 0.03, C.iron);
      b.cyl(lx, ly - 0.26, lz, 0.13, 0.13, 0.05, C.iron, { sides: 4, yaw: Math.PI / 4 });
    }

    // ---- the golden rug on its low round dais (also keeps the grass off it)
    {
      const rz = 3.7;
      b.lathe(0, 0, rz, [[RUG_R + 0.1, -0.05], [RUG_R + 0.1, DAIS_H - 0.06], [RUG_R + 0.02, DAIS_H], [0, DAIS_H]], C.stoneLight, { sides: 18, shadeBottom: 0.7 });
      b.geo(new THREE.RingGeometry(RUG_R - 0.2, RUG_R - 0.04, 18), trs(0, DAIS_H + 0.006, rz, 0, 1, -Math.PI / 2), C.redDark);
      b.geo(new THREE.CircleGeometry(RUG_R - 0.2, 18), trs(0, DAIS_H + 0.005, rz, 0, 1, -Math.PI / 2), 0xe8ae3c);
      b.geo(new THREE.RingGeometry(RUG_R - 0.62, RUG_R - 0.54, 18), trs(0, DAIS_H + 0.008, rz, 0, 1, -Math.PI / 2), C.redDark);
      // runes on the red border and a star in the middle
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2, r = RUG_R - 0.12;
        b.geo(new THREE.CircleGeometry(0.06, 4), trs(Math.cos(a) * r, DAIS_H + 0.012, rz + Math.sin(a) * r, 0, [1, 1.6, 1], -Math.PI / 2, -a), C.gold, { glow: 0.7, glowAt });
      }
      const star = new THREE.Shape();
      for (let k = 0; k < 10; k++) { const a = Math.PI / 2 + (k / 10) * Math.PI * 2, r = k % 2 ? 0.2 : 0.48; if (k) star.lineTo(Math.cos(a) * r, Math.sin(a) * r); else star.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
      b.geo(new THREE.ShapeGeometry(star, 1), trs(0, DAIS_H + 0.011, rz, Math.PI, 1, -Math.PI / 2), C.redDark);
    }
  });

  // ---- crates of goodies beside the stage (kit props, in the same static mesh)
  {
    const put = (name: string, lx: number, lz: number, ry: number, sc: number, dy = 0, collide: boolean | number = 3) => {
      const [x, z] = W(lx, lz); place(db, name, x, G + dy, z, yaw + ry, { abs: PROP * sc, collide });
    };
    put('sack', -3.25, -0.55, 0.8, 1.35);
    put('crate_A_small', -2.85, 1.55, -0.2, 0.9, 0, 3);
    const [hx, hz] = W(-3.35, 0.7);
    b.with(trs(hx, G, hz, yaw + 0.25), () => {
      // an open crate heaped with gold
      b.box(0, 0.05, 0, 0.92, 0.1, 0.72, C.woodDark);
      for (const s of [-1, 1]) { b.box(s * 0.43, 0.3, 0, 0.07, 0.5, 0.72, C.wood, { shadeBottom: 0.7 }); b.box(0, 0.3, s * 0.33, 0.8, 0.5, 0.07, C.woodLight, { shadeBottom: 0.7 }); }
      b.blob(0, 0.5, 0, 0.36, C.gold, { detail: 1, flat: true, scale: [1.05, 0.4, 0.8], glow: 0.45, glowAt: -1 });
      for (const [ox, oz, r] of [[-0.2, 0.15, 0.4], [0.18, -0.1, 1.1], [0.05, 0.2, 2.0]]) b.drum(ox, 0.64, oz, 0.07, 0.02, C.gold, { sides: 6, pitch: 1.0, yaw: r });
    });
  }

  // ---- static mesh
  const mesh = new THREE.Mesh(b.build(), d.cityMat);
  mesh.name = 'city-echoppe';
  mesh.receiveShadow = true;
  d.root.add(mesh);

  // ---- lantern halos (shared batch). Not registered as real lamps (`d.lamps`): a point light hanging 30 cm from
  // the awning and the owl burns them out on `high`.
  for (const s of [-1, 1]) {
    const [x, z] = W(s * (POST_X + 0.05), POST_Z + 0.36);
    d.glows.light(x, G + AWN.yFront - 0.68, z, 1.7, glowAt, 2.6, G + DECK);
  }

  // ---- colliders
  {
    const box = (lx: number, ly: number, lz: number, sx: number, sy: number, sz: number, label: string, check = true) => { const [x, z] = W(lx, lz); d.col.boxAt(x, G + ly, z, sx, sy, sz, yaw, label, check); };
    for (const s of [-1, 1]) { const [x, z] = W(s * POST_X, POST_Z); d.col.cylinder(x, z, G + DECK, G + awningY(POST_Z), 0.13, 'shop post', 6); }
    box(-1.32, DECK + 0.45, 0.86, 2.0, 0.9, 0.74, 'shop counter');
    { const [x, z] = W(-3.35, 0.7); d.col.boxAt(x, G + 0.3, z, 0.92, 0.6, 0.72, yaw + 0.25, 'gold crate'); }
    // awning: a sloped walkable slab; the board on top of it
    const zMid = (AWN.zBack + AWN.zFront) / 2;
    const [ax, az] = W(0, zMid);
    d.col.mesh(new THREE.BoxGeometry(AWN.x * 2 + 0.1, 0.18, AWN.zFront - AWN.zBack + 0.1), trs(ax, G + awningY(zMid) - 0.02, az, yaw, 1, Math.atan2(AWN.yBack - AWN.yFront, AWN.zFront - AWN.zBack)), 'shop awning', false);
    box(0, awningY(1.32) + 0.12 + 0.54, 1.32, 3.95, 1.1, 0.16, 'shop board', false);
    const [rx, rz] = W(0, 3.7);
    d.col.cylinder(rx, rz, G - 0.1, G + DAIS_H, RUG_R + 0.1, 'shop rug', 16, false);
  }

  buildNests(d);
  buildChouette(d, G, yaw);

  // ---- shadows: never on the low tier, and only near the market (the shadow pass re-draws every caster)
  const owl = d.root.getObjectByName('city-chouette') as THREE.Mesh | undefined;
  let frame = 0;
  d.animated.push({
    update(_t, _dt, ctx) {
      if (frame++ % 15) return;
      const p = ctx.player.position;
      const cast = ctx.quality.tier !== 'low' && Math.hypot(p.x - SX, p.z - SZ) < 55;
      mesh.castShadow = cast;
      if (owl) owl.castShadow = cast;
    },
  });
}

// ---------------------------------------------------------------------------------------------- plank nests
function buildNests(d: Dress): void {
  if (!d.level.perches.length) return;
  const b = new Builder(d.kit);
  let seed = 7;
  const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (const p of d.level.perches) {
    const [x, y, z] = p.position, h = p.half;
    const turn = r() * Math.PI;
    b.with(trs(x, y, z, turn), () => {
      const n = 6, pw = (h * 2) / n;
      for (let i = 0; i < n; i++) {
        const tone = [C.wood, C.woodLight, C.wood][i % 3];
        b.box(-h + pw * (i + 0.5), -0.06 + (r() - 0.5) * 0.015, (r() - 0.5) * 0.08, pw - 0.04, 0.1, h * 2 + (r() - 0.5) * 0.16, tone, { yaw: (r() - 0.5) * 0.04 });
      }
      for (const s of [-1, 1]) b.box(0, -0.17, s * (h - 0.3), h * 2 + 0.1, 0.12, 0.16, C.woodDark);
      // struts down into the rock
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) b.box(sx * (h - 0.35), -0.75, sz * (h - 0.35), 0.13, 1.3, 0.13, C.woodDark, { pitch: -sz * 0.42, roll: sx * 0.42 });
      // corner post with a little red-and-cream pennant: seen from the sky
      b.cyl(h - 0.12, 0, h - 0.12, 0.06, 0.045, 1.9, C.woodDark, { sides: 6 });
      b.blob(h - 0.12, 1.93, h - 0.12, 0.07, C.gold, { detail: 0 });
      b.geo(new THREE.CircleGeometry(0.42, 3), trs(h - 0.12 + 0.36, 1.6, h - 0.12, 0, [1.1, 0.5, 1]), C.red);
      b.geo(new THREE.CircleGeometry(0.42, 3), trs(h - 0.12 + 0.36, 1.6, h - 0.12, Math.PI, [1.1, 0.5, 1], 0, Math.PI), C.red);
      b.geo(new THREE.CircleGeometry(0.2, 3), trs(h - 0.12 + 0.2, 1.6, h - 0.1, 0, [1.1, 0.5, 1]), C.cream);
      b.geo(new THREE.CircleGeometry(0.2, 3), trs(h - 0.12 + 0.2, 1.6, h - 0.14, Math.PI, [1.1, 0.5, 1], 0, Math.PI), C.cream);
      // a coil of rope on the planks
      b.geo(new THREE.TorusGeometry(0.18, 0.05, 4, 10), trs(-h + 0.45, 0.04, -h + 0.45, 0, 1, Math.PI / 2), C.woodLight);
    });
    d.col.boxAt(x, y - 0.11, z, h * 2, 0.22, h * 2, turn, `nest ${p.id}`);
  }
  const mesh = new THREE.Mesh(b.build(), d.cityMat);
  mesh.name = 'city-nids';
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  d.root.add(mesh);
}

// ---------------------------------------------------------------------------------------------- Madame Chouette
const Bone = { Root: 0, Body: 1, Head: 2, Lids: 3, WingL: 4, WingR: 5, Coin: 6, KiteL: 7, KiteR: 8 } as const;

function buildChouette(d: Dress, G: number, yaw: number): void {
  const ctx = d.ctx, shop = d.level.shop;
  const [mx, my, mz] = shop.merchant.position;
  const mYaw = shop.merchant.yaw;
  // stage-local → owl-local (the owl's root shares the stage's yaw, so this is a translation)
  const ml = (() => { const dx = mx - shop.stage.position[0], dz = mz - shop.stage.position[2]; const c = Math.cos(yaw), s = Math.sin(yaw); return { x: c * dx - s * dz, z: s * dx + c * dz }; })();
  const L = (lx: number, ly: number, lz: number): [number, number, number] => [lx - ml.x, ly - (my - G), lz - ml.z];

  const sb = new SkinBuilder();
  const S = OWL_SCALE;
  const cA = new THREE.Color(), cB = new THREE.Color();
  const lerpHex = (out: THREE.Color, a: number, bHex: number, t: number) => out.set(a).lerp(cB.set(bHex), Math.min(1, Math.max(0, t)));
  // body: caramel with a cream belly
  const bodyPaint = (p: THREE.Vector3, out: THREE.Color) => {
    const belly = THREE.MathUtils.smoothstep(p.z / S, 0.08, 0.3) * (1 - THREE.MathUtils.smoothstep(p.y / S, 0.72, 0.9));
    lerpHex(out, OWL, FACE, belly * 0.9);
    // soft chevrons on the belly
    if (belly > 0.5 && Math.sin(p.y * 38) > 0.55) out.lerp(cA.set(OWL_LIGHT), 0.55);
  };
  const headPaint = (p: THREE.Vector3, out: THREE.Color) => {
    const top = THREE.MathUtils.smoothstep(p.y / S, 1.1, 1.3);
    lerpHex(out, OWL, OWL_DARK, top * 0.6);
  };
  const wingPaint = (p: THREE.Vector3, out: THREE.Color) => {
    const band = Math.sin(p.y * 26) > 0.2 ? 1 : 0;
    lerpHex(out, OWL_DARK, OWL_LIGHT, band * 0.45 + THREE.MathUtils.smoothstep(0.62 - p.y / S, 0, 0.3) * 0.3);
  };

  const sphere = (ws: number, hs: number) => new THREE.SphereGeometry(1, ws, hs);
  // body + feet + tail
  sb.add(sphere(12, 9), M(0, 0.5 * S, 0, [0.43 * S, 0.5 * S, 0.39 * S]), bodyPaint, Bone.Body);
  for (const s of [-1, 1]) sb.add(new THREE.IcosahedronGeometry(1, 0), M(s * 0.13 * S, 0.035 * S, 0.17 * S, [0.09 * S, 0.045 * S, 0.11 * S]), C.autumn, Bone.Body, [0, 0.6, 0]);
  sb.add(new THREE.ConeGeometry(0.16 * S, 0.3 * S, 4), M(0, 0.2 * S, -0.36 * S, [1, 1, 0.4], 0, -2.3), OWL_DARK, Bone.Body);
  // the red market scarf
  sb.add(new THREE.TorusGeometry(0.3 * S, 0.075 * S, 4, 12), M(0, 0.82 * S, 0.02 * S, 1, 0, Math.PI / 2 + 0.14), C.red, Bone.Body, [0, 0.9, 0]);
  sb.add(new THREE.IcosahedronGeometry(0.08 * S, 0), M(0.12 * S, 0.77 * S, 0.31 * S), C.redDark, Bone.Body, [0, 0.9, 0]);
  sb.add(new THREE.BoxGeometry(0.1 * S, 0.3 * S, 0.035 * S), M(0.15 * S, 0.6 * S, 0.33 * S, 1, 0.2, -0.25, 0.22), C.red, Bone.Body, [0, 0.9, 0]);
  sb.add(new THREE.BoxGeometry(0.1 * S, 0.24 * S, 0.035 * S), M(0.05 * S, 0.62 * S, 0.35 * S, 1, -0.1, -0.2, -0.3), C.redDark, Bone.Body, [0, 0.9, 0]);
  // a gold coin pinned on the scarf
  sb.add(new THREE.CylinderGeometry(0.045 * S, 0.045 * S, 0.02 * S, 8), M(-0.14 * S, 0.76 * S, 0.33 * S, 1, 0, Math.PI / 2 - 0.4), C.gold, Bone.Body, [0.6, 0.35, 1]);
  // wings (pivot = shoulder, see the bones below)
  for (const s of [-1, 1]) sb.add(sphere(8, 6), M(s * 0.42 * S, 0.53 * S, -0.03 * S, [0.11 * S, 0.33 * S, 0.25 * S], 0, 0, s * 0.12), wingPaint, s < 0 ? Bone.WingL : Bone.WingR);

  // head: round, ear tufts, facial disc, big eyes, round glasses, beak
  const HY = 1.0 * S, HZ = 0.02 * S;
  sb.add(sphere(12, 9), M(0, HY, HZ, [0.37 * S, 0.33 * S, 0.34 * S]), headPaint, Bone.Head);
  for (const s of [-1, 1]) sb.add(new THREE.ConeGeometry(0.075 * S, 0.22 * S, 5), M(s * 0.21 * S, HY + 0.27 * S, HZ + 0.02 * S, 1, 0, -0.15, -s * 0.5), OWL_DARK, Bone.Head);
  const EZ = HZ + 0.335 * S, EY = HY + 0.02 * S;
  for (const s of [-1, 1]) {
    const ex = s * 0.135 * S, ry = s * 0.32;
    sb.add(new THREE.CircleGeometry(0.175 * S, 10), M(ex, EY - 0.02 * S, EZ - 0.012 * S, 1, ry), FACE, Bone.Head);
    sb.add(new THREE.CircleGeometry(0.11 * S, 10), M(ex, EY, EZ + 0.004 * S, 1, ry), 0xfffaf0, Bone.Head, [0, 0.4, 0]);
    sb.add(new THREE.CircleGeometry(0.072 * S, 8), M(ex + s * -0.006 * S, EY - 0.008 * S, EZ + 0.012 * S, 1, ry), AMBER, Bone.Head, [0.15, 0.4, 0]);
    sb.add(new THREE.CircleGeometry(0.044 * S, 6), M(ex + s * -0.01 * S, EY - 0.01 * S, EZ + 0.017 * S, 1, ry), INK, Bone.Head, [0, 0.3, 0]);
    sb.add(new THREE.CircleGeometry(0.017 * S, 6), M(ex + s * 0.012 * S, EY + 0.022 * S, EZ + 0.022 * S, 1, ry), 0xffffff, Bone.Head, [0.6, 0.3, 0]);
    // eyelid: hangs from the top of the eye, scaled by the Lids bone (blink)
    sb.add(new THREE.CircleGeometry(0.118 * S, 8).translate(0, -0.118 * S, 0), M(ex, EY + 0.118 * S, EZ + 0.03 * S, 1, ry), OWL, Bone.Lids);
    // glasses
    sb.add(new THREE.TorusGeometry(0.128 * S, 0.016 * S, 3, 12), M(ex, EY, EZ + 0.045 * S, 1, ry), C.gold, Bone.Head, [0.2, 0.35, 1]);
    sb.add(new THREE.BoxGeometry(0.02 * S, 0.02 * S, 0.24 * S), M(s * 0.27 * S, EY + 0.02 * S, EZ - 0.08 * S, 1, s * 0.25), C.gold, Bone.Head, [0, 0.35, 1]);
  }
  sb.add(new THREE.BoxGeometry(0.05 * S, 0.018 * S, 0.018 * S), M(0, EY + 0.03 * S, EZ + 0.06 * S), C.gold, Bone.Head, [0, 0.35, 1]);
  sb.add(new THREE.ConeGeometry(0.05 * S, 0.15 * S, 5), M(0, HY - 0.1 * S, HZ + 0.355 * S, 1, 0, Math.PI - 0.4), C.autumnDark, Bone.Head, [0, 0.5, 0]);

  // ---- the big turning coin, on its axle above the board (stage frame)
  const BZ = 1.32, BY = awningY(BZ) + 0.12, BH = 1.08;
  const coinC = L(0, BY + BH + 1.32, BZ);
  const CR = 0.62;
  {
    const m0 = (x: number, y: number, z: number, s: number | [number, number, number] = 1, ya = 0, pi = 0, ro = 0) => M(coinC[0] + x, coinC[1] + y, coinC[2] + z, s, ya, pi, ro);
    sb.add(new THREE.CylinderGeometry(CR, CR, 0.13, 18), m0(0, 0, 0, 1, 0, Math.PI / 2), C.gold, Bone.Coin, [1, 0.35, 1]);
    for (const f of [-1, 1]) {
      sb.add(new THREE.TorusGeometry(CR - 0.05, 0.04, 3, 14), m0(0, 0, f * 0.065), 0xffd56a, Bone.Coin, [1, 0.3, 1]);
      const star = new THREE.Shape();
      for (let k = 0; k < 10; k++) { const a = Math.PI / 2 + (k / 10) * Math.PI * 2, r = k % 2 ? 0.17 : 0.4; if (k) star.lineTo(Math.cos(a) * r, Math.sin(a) * r); else star.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
      sb.add(new THREE.ShapeGeometry(star, 1), m0(0, 0, f * 0.068, 1, f > 0 ? 0 : Math.PI), 0xe0861c, Bone.Coin, [0.35, 0.45, 0.4]);
    }
  }

  // ---- two kites flying over the awning (pivot = where their string is tied)
  const kiteAnchors: [number, number, number][] = [];
  for (const s of [-1, 1]) {
    const a = L(s * (AWN.x - 0.1), AWN.yBack + 0.02, AWN.zBack + 0.1);
    kiteAnchors.push(a);
    const bone = s < 0 ? Bone.KiteL : Bone.KiteR;
    const off = new THREE.Vector3(s * 1.5, 2.9, -1.6), k = new THREE.Vector3(a[0], a[1], a[2]).add(off);
    const colA = s < 0 ? C.blue : C.yellow, colB = s < 0 ? C.cream : C.red;
    const face = s * 0.5;
    // diamond: four triangles, both faces
    const quad = [[0, 0.62], [0.36, 0], [0, -0.78], [-0.36, 0]] as const;
    for (let q = 0; q < 4; q++) {
      const p0 = quad[q], p1 = quad[(q + 1) % 4];
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, p0[0], p0[1], 0, p1[0], p1[1], 0, 0, 0, 0, p1[0], p1[1], 0, p0[0], p0[1], 0], 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, -1, 0, 0, -1], 3));
      sb.add(g, M(k.x, k.y, k.z, 1, face, -0.35, 0), q % 2 ? colA : colB, bone, [0, 0.9, 0]);
    }
    sb.add(new THREE.BoxGeometry(0.02, 1.4, 0.02), M(k.x, k.y - 0.08, k.z, 1, face, -0.35), C.woodDark, bone);
    // string back to the anchor
    const dir = off.clone(), len = dir.length();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    const sm = new THREE.Matrix4().compose(new THREE.Vector3(a[0], a[1], a[2]).addScaledVector(dir, len / 2), q, new THREE.Vector3(1, 1, 1));
    sb.add(new THREE.BoxGeometry(0.012, len, 0.012), sm, C.cloth, bone);
    // tail with three bows
    for (let t = 0; t < 2; t++) {
      const ty = k.y - 0.95 - t * 0.38, tx = k.x + Math.sin(t * 1.7) * 0.08;
      sb.add(new THREE.BoxGeometry(0.012, 0.4, 0.012), M(tx, ty + 0.18, k.z + 0.06 * t, 1, 0, 0.15), C.cloth, bone);
      sb.add(new THREE.BoxGeometry(0.2, 0.07, 0.01), M(tx, ty, k.z + 0.06 * t, 1, face, 0, 0.5), t % 2 ? colA : colB, bone, [0, 0.9, 0]);
    }
  }

  // ---- skeleton
  const bones: THREE.Bone[] = [];
  const mk = (x: number, y: number, z: number, parent?: THREE.Bone) => { const bn = new THREE.Bone(); bn.position.set(x, y, z); if (parent) parent.add(bn); bones.push(bn); return bn; };
  const root = mk(0, 0, 0);
  const body = mk(0, 0, 0, root);
  const head = mk(0, 0.8 * S, 0, body);
  const lids = mk(0, EY + 0.118 * S - 0.8 * S, 0, head);
  const wingL = mk(-0.34 * S, 0.8 * S, 0, body);
  const wingR = mk(0.34 * S, 0.8 * S, 0, body);
  const coin = mk(coinC[0], coinC[1], coinC[2]);
  const kiteL = mk(...kiteAnchors[0]);
  const kiteR = mk(...kiteAnchors[1]);

  // geometry is built in owl space; bones' rest positions are in owl space too → bind with the mesh at the origin
  const geo = sb.build();
  const mat = createChouetteMaterial(d);
  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.name = 'city-chouette';
  mesh.add(root, coin, kiteL, kiteR);
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones));
  mesh.position.set(mx, my, mz);
  mesh.rotation.y = mYaw;
  mesh.castShadow = false; mesh.receiveShadow = true;
  geo.computeBoundingSphere();
  mesh.boundingSphere = geo.boundingSphere!.clone();
  mesh.boundingSphere.radius += 1.2;
  d.root.add(mesh);
  lids.scale.y = 0.04;

  // ---- life
  const owlWorld = new THREE.Vector3(mx, my + 1.0, mz);
  let hootT = 99, flapT = 99, waveT = 99, hopT = 99, tiltT = 99, nodT = 99, blinkT = 99, nextBlink = 1.5, idleT = 0, idleYaw = 0, idleTilt = 0;
  let headYaw = 0, headPitch = 0, headRoll = 0, bodyYaw = 0, coinSpeed = 1.1, coinBoost = 0, lastHoot = -99;
  let seen = false;
  const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
  const damp = (a: number, b2: number, k: number, dt: number) => a + (b2 - a) * (1 - Math.exp(-k * dt));
  const ev = ctx.events;
  ev.on('shop:near', (e) => {
    if (!e.near) return;
    hopT = 0; flapT = 0; waveT = 0.35; tiltT = 99;
    if (ctx.elapsed - lastHoot > 6) { hootT = 0; lastHoot = ctx.elapsed; }
  });
  ev.on('shop:opened', () => { hopT = 0; nodT = 0; });
  ev.on('shop:bought', () => { flapT = 0; hopT = 0; coinBoost = 14; hootT = 0; });
  ev.on('shop:refused', () => { tiltT = 0; });
  ev.on('shop:closed', () => { waveT = 0; });
  ev.on('loadout:changed', () => { if (ctx.economy.shop.open) nodT = 0; });

  d.animated.push({
    update(t, dt, gctx: GameContext) {
      // the coin turns all the time (a landmark from the whole archipelago)
      coinBoost = damp(coinBoost, 0, 1.6, dt);
      coin.rotation.y += dt * (coinSpeed + coinBoost);
      const wind = gctx.env.wind.strength;
      kiteL.rotation.set(Math.sin(t * 1.3) * 0.07, 0, Math.sin(t * 0.9) * (0.08 + 0.1 * wind));
      kiteR.rotation.set(Math.sin(t * 1.1 + 2) * 0.07, 0, Math.sin(t * 0.8 + 1.3) * (0.08 + 0.1 * wind));

      // far away and off screen: freeze the owl (her bones keep their last pose)
      const p = gctx.player.position;
      const dx = p.x - owlWorld.x, dz = p.z - owlWorld.z, dist = Math.hypot(dx, dz);
      if (dist > 70) { seen = false; return; }

      hootT += dt; flapT += dt; waveT += dt; hopT += dt; tiltT += dt; nodT += dt; blinkT += dt; idleT -= dt;
      // look at the hero within 12 m (or while shopping), else look around now and then
      let wantYaw = idleYaw, wantPitch = 0, wantRoll = idleTilt;
      const close = dist < 12 || gctx.economy.shop.open;
      if (close) {
        wantYaw = wrap(Math.atan2(dx, dz) - mYaw);
        const dy = p.y + 1.4 - owlWorld.y - 0.6;
        wantPitch = THREE.MathUtils.clamp(-Math.atan2(dy, Math.max(dist, 0.5)), -0.45, 0.35);
        wantRoll = 0;
        if (!seen) { seen = true; tiltT = 99; }
      } else {
        seen = false;
        if (idleT <= 0) { idleT = 2.5 + Math.random() * 4; idleYaw = (Math.random() - 0.5) * 1.6; idleTilt = Math.random() < 0.35 ? (Math.random() - 0.5) * 0.5 : 0; }
      }
      // owls turn the head far, the body follows the rest
      const headMax = 1.5;
      const wantBody = Math.abs(wantYaw) > headMax ? wantYaw - Math.sign(wantYaw) * headMax : 0;
      bodyYaw = damp(bodyYaw, THREE.MathUtils.clamp(wantBody, -1.4, 1.4), 3, dt);
      headYaw = damp(headYaw, THREE.MathUtils.clamp(wantYaw - bodyYaw, -headMax, headMax), 7, dt);
      // curious tilt when refused, a nod when trying something on
      if (tiltT < 1.6) wantRoll = 0.38 * Math.sin(Math.min(1, tiltT / 0.25) * Math.PI / 2) * (tiltT < 1.2 ? 1 : (1.6 - tiltT) / 0.4);
      headRoll = damp(headRoll, wantRoll, 8, dt);
      let nod = 0;
      if (nodT < 0.7) nod = Math.sin((nodT / 0.7) * Math.PI * 2) * 0.22;
      if (tiltT < 1.2) nod += Math.sin(tiltT * 14) * 0.05 * (1 - tiltT / 1.2); // a little « non non »
      headPitch = damp(headPitch, wantPitch, 6, dt);

      // breathing, the hoot (puff up), hops
      const breathe = Math.sin(t * 2.3);
      const puff = hootT < 0.9 ? Math.sin((hootT / 0.9) * Math.PI) : 0;
      let hopY = 0, squash = 0;
      if (hopT < 0.42) { const u = hopT / 0.42; hopY = Math.sin(u * Math.PI) * 0.16; squash = -Math.sin(u * Math.PI) * 0.06; }
      else if (hopT < 0.6) { squash = Math.sin(((hopT - 0.42) / 0.18) * Math.PI) * 0.1; }
      body.position.y = hopY;
      body.rotation.set(0, bodyYaw, 0);
      const sy2 = 1 + breathe * 0.022 + puff * 0.07 - squash;
      const sxz = 1 - breathe * 0.01 + puff * 0.09 + squash * 0.6;
      body.scale.set(sxz, sy2, sxz);
      head.rotation.set(headPitch + nod - puff * 0.25, headYaw, headRoll, 'YXZ');

      // wings: rest, flap (bursts), wave (right wing up and to and fro)
      let flapL = 0, flapR = 0, fwdR = 0;
      if (flapT < 1.0) { const f = Math.abs(Math.sin(flapT * 17)) * (1 - flapT) * 1.1; flapL = f; flapR = f; }
      if (waveT >= 0 && waveT < 1.6) {
        const k = Math.min(1, waveT / 0.2) * Math.min(1, (1.6 - waveT) / 0.25);
        flapR = Math.max(flapR, k * (1.9 + Math.sin(waveT * 13) * 0.3));
        fwdR = k * 0.5;
      }
      const idleWing = Math.sin(t * 2.3 + 0.6) * 0.03;
      wingL.rotation.set(0, 0, -(flapL + idleWing));
      wingR.rotation.set(-fwdR, 0, flapR + idleWing);

      // blink every few seconds (sometimes twice)
      if (blinkT > nextBlink) { blinkT = 0; nextBlink = Math.random() < 0.25 ? 0.25 : 2.2 + Math.random() * 3.5; }
      const bl = blinkT < 0.16 ? Math.sin((blinkT / 0.16) * Math.PI) : 0;
      lids.scale.y = 0.04 + bl * 0.96 + puff * 0.0;
    },
  });
}

/** Vertex colours, per-vertex roughness, and a gold that warms up and blooms at dusk (coin, glasses, pins). */
function createChouetteMaterial(d: Dress): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.8, metalness: 0 });
  m.name = 'chouette';
  const fx = attribute('fx', 'vec3');
  const tod = d.uniforms.timeOfDay;
  m.colorNode = vertexColor().rgb;
  m.roughnessNode = fx.y;
  m.emissiveNode = Fn(() => {
    const dusk = smoothstep(0.35, 0.92, tod);
    const fres = float(1).sub(normalView.dot(positionViewDirection).clamp(0, 1)).pow(3);
    const glow = vertexColor().rgb.mul(fx.x).mul(mix(float(0.05), float(1.6), dusk));
    const rim = vec3(1.0, 0.72, 0.28).mul(fres).mul(fx.z).mul(mix(float(0.35), float(1.4), dusk));
    return glow.add(rim);
  })();
  return m;
}
