/**
 * The body of Cornéclair, modelled in code from the family's drawing with the heroes' mesh builder
 * (player/heroes/fidele/build.ts): a squat ridged blue body on thick legs with three-toed clawed feet, a dark hood
 * rising into two tall curved horns, a half-hidden bone mask with one huge staring eye, a framed panel on the belly,
 * a thin clawed left arm and an enormous dark right arm wrapped in cords, ending in hooked claws.
 *
 * Model frame: origin between the feet, +Z forward, +X = his left, about 2 m to the tips of the horns (the game draws
 * him `KINDS.foudre.scale` times bigger). Coordinates are read off the drawing: `mx(px)`, `my(py)` (atlas.ts).
 */
import * as THREE from 'three/webgpu';
import { MeshBuilder, type BuiltGeometry } from '../../player/heroes/fidele/build';
import { FACE, PANEL, TILE, mx, my, tileUv, type Tile } from './atlas';

export const BONE = { hips: 0, spine: 1, head: 2, armR: 3, foreR: 4, handR: 5, armL: 6, foreL: 7, handL: 8, legL: 9, legR: 10 } as const;
type V3 = readonly [number, number, number];
/** [parent, x, y, z] per bone, in BONE order. */
export const BONES: readonly (readonly [number, number, number, number])[] = [
  [-1, 0, 0.44, 0], [0, 0, 0.56, 0], [1, 0, 1.13, 0],
  [1, -0.15, 1.07, 0], [3, -0.5, 0.82, 0], [4, -0.745, 0.47, 0.02],
  [1, 0.15, 1.04, 0], [6, 0.3, 0.77, 0], [7, 0.385, 0.57, 0.02],
  [0, 0.115, 0.46, 0], [0, -0.115, 0.46, 0],
];
/** Between the horns: where the lightning gathers (on the head bone). */
export const SPARK: V3 = [0, 1.86, 0.02];

const col = (hex: string) => new THREE.Color(hex);
const WHITE = col('#ffffff');
const C = {
  claw: col('#4a4954'), clawTip: col('#8f8d92'), clawDark: col('#24222c'), skin: col('#4468c4'), skinDark: col('#2b4390'),
  cord: col('#56617e'), cordDark: col('#39415a'), spike: col('#16141f'),
  glow: col('#f2dc86'), frame: col('#aab4ea'), frameDark: col('#5f6cb0'),
  eye: col('#f6f4ee'), iris: col('#a9a4bd'), pupil: col('#100e18'),
};

/** A point of a tube: position, half-widths across (S) and front-to-back (N), and its skinning. */
interface Node { p: V3; s: number; n: number; a?: number; b?: number; w?: number }
interface TubeOptions {
  /** Sides around (default 10). */
  n?: number;
  /** Atlas tile wrapped around it, and the part of the tile's height it spans. */
  tile?: Tile; v0?: number; v1?: number;
  color?: (i: number, a: number) => THREE.Color;
  /** Radius factor at node i, angle a (0 = +S … π/2 = +N). */
  bump?: (i: number, a: number) => number;
  /** Direction roughly perpendicular to the path (default +Z: N then looks forward). */
  nrm?: THREE.Vector3;
  crease?: number;
}

const FRONT = new THREE.Vector3(0, 0, 1);
let curU = 0, curV = 0, curTile: Tile = TILE.skin;
const wrapUv = (_x: number, _y: number, _z: number, out: THREE.Vector2) => { tileUv(curTile, curU, curV, out); };

/** A tube through `nodes`, capped at both ends. */
function tube(b: MeshBuilder, nodes: readonly Node[], o: TubeOptions = {}): void {
  const n = o.n ?? 10, nrm = o.nrm ?? FRONT;
  const T = new THREE.Vector3(), S = new THREE.Vector3(), N = new THREE.Vector3();
  const A = new THREE.Vector3(), B = new THREE.Vector3();
  if (o.tile) { b.texMix = 1; curTile = o.tile; b.uvFn = wrapUv; }
  b.skin = null;
  b.begin();
  const rings: number[][] = [];
  nodes.forEach((q, i) => {
    A.set(...nodes[Math.max(0, i - 1)].p); B.set(...nodes[Math.min(nodes.length - 1, i + 1)].p);
    T.subVectors(B, A).normalize();
    S.crossVectors(nrm, T).normalize(); N.crossVectors(T, S);
    if (q.a !== undefined) { b.boneA = q.a; b.boneB = q.b ?? q.a; b.weightB = q.w ?? 0; }
    curV = (o.v0 ?? 0) + ((o.v1 ?? 1) - (o.v0 ?? 0)) * (i / (nodes.length - 1));
    const ring: number[] = [];
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2, f = o.bump ? o.bump(i, a) : 1;
      const s = Math.cos(a) * q.s * f, m = Math.sin(a) * q.n * f;
      curU = Math.abs(Math.atan2(Math.cos(a), Math.sin(a))) / Math.PI; // 0 in front … 1 behind
      ring.push(b.v(q.p[0] + S.x * s + N.x * m, q.p[1] + S.y * s + N.y * m, q.p[2] + S.z * s + N.z * m, o.color ? o.color(i, a) : WHITE));
    }
    rings.push(ring);
  });
  for (let i = 0; i < rings.length - 1; i++) {
    const a = rings[i], c = rings[i + 1];
    for (let k = 0; k < n; k++) b.quad(a[k], a[(k + 1) % n], c[(k + 1) % n], c[k]);
  }
  const f = rings[0], l = rings[rings.length - 1];
  for (let k = 1; k < n - 1; k++) { b.tri(f[0], f[k + 1], f[k]); b.tri(l[0], l[k], l[k + 1]); }
  b.end(o.crease ?? 60);
  b.uvFn = null; b.texMix = 0;
}

/** A hooked claw along three points: dark at the root, a lighter ridge, a sharp tip. */
function claw(b: MeshBuilder, bone: number, p: readonly V3[], r: number, n = 6): void {
  const [p0, p1, p2] = p, mid = (a: V3, c: V3, t: number): V3 => [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t, a[2] + (c[2] - a[2]) * t];
  const at = (t: number): V3 => mid(mid(p0, p1, t), mid(p1, p2, t), t);
  const nodes: Node[] = [0, 0.3, 0.6, 0.85, 1].map((t) => ({ p: at(t), s: r * (1 - t * t) + 0.002, n: r * 0.8 * (1 - t * t) + 0.002, a: bone }));
  tube(b, nodes, { n, color: (i, a) => (Math.sin(a) > 0.4 && i > 0 && i < 4 ? C.clawTip : i === 0 ? C.clawDark : C.claw), crease: 50 });
}

/** A flat box from (x0, y0) to (x1, y1), front face at z1. */
function plate(b: MeshBuilder, x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, color: THREE.Color): void {
  b.begin(); b.setColor(color);
  const q = (x: number, y: number, z: number) => b.v(x, y, z);
  const f = [q(x0, y0, z1), q(x1, y0, z1), q(x1, y1, z1), q(x0, y1, z1)], k = [q(x0, y0, z0), q(x1, y0, z0), q(x1, y1, z0), q(x0, y1, z0)];
  b.quad(f[0], f[1], f[2], f[3]);
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; b.quad(k[i], k[j], f[j], f[i]); }
  b.end(20);
}

export function buildBoss(): BuiltGeometry {
  const b = new MeshBuilder();
  const ridge = (k: number, m: number) => (_i: number, a: number) => 1 + k * Math.cos(a * m);

  // ---------------------------------------------------------------- torso: a barrel with cords down its front
  tube(b, [
    { p: [0, 0.38, 0], s: 0.11, n: 0.09, a: BONE.hips }, { p: [0, 0.43, 0], s: 0.185, n: 0.14, a: BONE.hips },
    { p: [0, 0.54, 0], s: 0.205, n: 0.155, a: BONE.hips, b: BONE.spine, w: 0.5 }, { p: [0, 0.7, 0], s: 0.2, n: 0.15, a: BONE.spine },
    { p: [0, 0.88, 0], s: 0.195, n: 0.145, a: BONE.spine }, { p: [0, 1.0, 0], s: 0.205, n: 0.14, a: BONE.spine },
    { p: [0, 1.08, 0], s: 0.185, n: 0.125, a: BONE.spine }, { p: [0, 1.15, 0], s: 0.11, n: 0.095, a: BONE.spine, b: BONE.head, w: 0.4 },
    { p: [0, 1.24, 0], s: 0.08, n: 0.08, a: BONE.head },
  ], { n: 24, tile: TILE.skin, v0: 1, v1: 0, bump: ridge(0.018, 12) });

  // ---------------------------------------------------------------- the framed panel on the belly
  const [px0, px1, py0, py1] = [mx(PANEL.x0), mx(PANEL.x1), my(PANEL.y1), my(PANEL.y0)];
  b.setBone(BONE.spine);
  b.texMix = 1;
  b.uvFn = (x, y, _z, out) => { tileUv(TILE.panel, (x - px0) / (px1 - px0), (py1 - y) / (py1 - py0), out); };
  plate(b, px0, py0, px1, py1, 0.09, 0.166, WHITE);
  b.uvFn = null; b.texMix = 0;
  const e = 0.017;
  const prevOw = b.outline; b.outline = 0.5;
  plate(b, px0, py1 - e, px1, py1 + 0.006, 0.12, 0.178, C.frame); plate(b, px0, py0 - 0.006, px1, py0 + e, 0.12, 0.178, C.frame);
  plate(b, px0 - 0.006, py0, px0 + e, py1, 0.12, 0.178, C.frame); plate(b, px1 - e, py0, px1 + 0.006, py1, 0.12, 0.178, C.frameDark);
  b.outline = prevOw;

  // ---------------------------------------------------------------- legs and three-toed feet
  for (const s of [1, -1]) {
    const bone = s > 0 ? BONE.legL : BONE.legR;
    tube(b, [
      { p: [0.105 * s, 0.52, 0], s: 0.075, n: 0.085, a: bone, b: BONE.hips, w: 0.6 }, { p: [0.115 * s, 0.42, 0], s: 0.09, n: 0.1, a: bone },
      { p: [0.12 * s, 0.3, 0], s: 0.083, n: 0.09, a: bone }, { p: [0.125 * s, 0.17, 0], s: 0.08, n: 0.085, a: bone },
      { p: [0.13 * s, 0.09, 0.01], s: 0.095, n: 0.1, a: bone }, { p: [0.135 * s, 0.02, 0.02], s: 0.1, n: 0.11, a: bone },
      { p: [0.135 * s, 0.0, 0.02], s: 0.09, n: 0.1, a: bone },
    ], { n: 14, tile: TILE.skin, v0: 0.1, v1: 0.8, bump: ridge(0.03, 7) });
    // toes: forward and outward, a knuckle, then the claw curling down
    for (const [deg, len] of [[-8, 0.2], [28, 0.23], [66, 0.2]]) {
      const a = (deg * Math.PI / 180) * s, dx = Math.sin(a), dz = Math.cos(a), ox = 0.14 * s, oz = 0.03;
      const at = (d: number, y: number): V3 => [ox + dx * d, y, oz + dz * d];
      tube(b, [
        { p: at(0.0, 0.07), s: 0.045, n: 0.06, a: bone }, { p: at(len * 0.45, 0.062), s: 0.046, n: 0.05, a: bone },
        { p: at(len * 0.75, 0.062), s: 0.05, n: 0.054, a: bone }, { p: at(len, 0.045), s: 0.042, n: 0.042, a: bone },
      ], { n: 8, tile: TILE.skin, v0: 0.2, v1: 0.5, nrm: new THREE.Vector3(0, 1, 0) });
      claw(b, bone, [at(len - 0.02, 0.05), at(len + 0.075, 0.075), at(len + 0.115, 0.004)], 0.034);
    }
  }

  // ---------------------------------------------------------------- the hood, its horns
  tube(b, [
    { p: [0, 1.06, 0.0], s: 0.115, n: 0.12, a: BONE.spine, b: BONE.head, w: 0.5 }, { p: [0, 1.14, 0], s: 0.17, n: 0.16, a: BONE.head },
    { p: [0, 1.24, 0], s: 0.225, n: 0.18, a: BONE.head }, { p: [0, 1.36, -0.01], s: 0.24, n: 0.195, a: BONE.head },
    { p: [0, 1.5, -0.01], s: 0.225, n: 0.195, a: BONE.head }, { p: [0, 1.61, -0.01], s: 0.205, n: 0.18, a: BONE.head },
    { p: [0, 1.68, -0.01], s: 0.15, n: 0.14, a: BONE.head }, { p: [0, 1.715, -0.01], s: 0.06, n: 0.06, a: BONE.head },
  ], { n: 18, tile: TILE.hood, v0: 1, v1: 0 });
  for (const s of [1, -1]) {
    // a crescent: out, up, then the tip hooks back in; pale on its inner edge
    const k = s > 0 ? 1 : 1.04;
    tube(b, [
      { p: [0.13 * s, 1.5, -0.01], s: 0.085, n: 0.1, a: BONE.head }, { p: [0.185 * s, 1.62, -0.01], s: 0.082, n: 0.085, a: BONE.head },
      { p: [0.24 * s * k, 1.74, -0.005], s: 0.084, n: 0.07, a: BONE.head }, { p: [0.252 * s * k, 1.85, 0], s: 0.074, n: 0.055, a: BONE.head },
      { p: [0.212 * s * k, 1.94, 0.008], s: 0.05, n: 0.038, a: BONE.head }, { p: [0.145 * s * k, 2.0, 0.015], s: 0.024, n: 0.02, a: BONE.head },
      { p: [0.075 * s * k, 2.03, 0.02], s: 0.002, n: 0.002, a: BONE.head },
    ], { n: 10, tile: TILE.hood, v0: 0.9, v1: 0.1 });
    // the inner edge, lit by the lightning
    b.outline = 0; b.faceFlag = 0.7;
    tube(b, ([[0.13, 1.68, 0.045, 0.006], [0.166, 1.75, 0.045, 0.017], [0.184, 1.84, 0.038, 0.017], [0.163, 1.915, 0.034, 0.013], [0.11, 1.985, 0.03, 0.004]] as const)
      .map(([x, y, z, r]) => ({ p: [x * s * k, y, z] as V3, s: r, n: 0.02, a: BONE.head })), { n: 6, color: () => C.glow });
    b.outline = 1; b.faceFlag = 0;
  }

  // ---------------------------------------------------------------- the mask, half under the hood
  const outline: readonly (readonly [number, number])[] = [
    [872, 800], [930, 806], [990, 800], [1048, 800], [1076, 850], [1084, 930], [1076, 1010], [1050, 1060], [1000, 1105], [945, 1150],
    [915, 1130], [880, 1095], [852, 1066], [852, 1000], [858, 900],
  ];
  b.setBone(BONE.head);
  b.texMix = 1; b.outline = 0.4;
  b.uvFn = (x, y, _z, out) => { tileUv(TILE.face, (x - mx(FACE.x0)) / (mx(FACE.x1) - mx(FACE.x0)), (my(FACE.y0) - y) / (my(FACE.y0) - my(FACE.y1)), out); };
  b.begin(); b.setColor(WHITE);
  {
    const cx = mx(968), cy = my(965);
    const rings = [[1, 0.13], [1, 0.186], [0.8, 0.207], [0.45, 0.22]].map(([k, z]) => outline.map(([x, y]) => b.v(cx + (mx(x) - cx) * k, cy + (my(y) - cy) * k, z)));
    const n = outline.length, c = b.v(cx, cy, 0.224);
    // the outline runs clockwise on the drawing (y down) = clockwise seen from the front
    for (let r = 0; r < rings.length - 1; r++) for (let i = 0; i < n; i++) { const j = (i + 1) % n; b.quad(rings[r][j], rings[r][i], rings[r + 1][i], rings[r + 1][j]); }
    for (let i = 0; i < n; i++) b.tri(rings[3][(i + 1) % n], rings[3][i], c);
  }
  b.end(50);
  b.uvFn = null; b.texMix = 0;
  // the huge round eye: a white ball, a lilac ring, a black pupil, a glint — all bulging out of the socket, all glowing a little
  const ex = mx(994), ey = my(913);
  const dome = (r: number, z: number, h: number, color: THREE.Color, glow: number, dx = 0, dy = 0) => {
    b.faceFlag = glow;
    tube(b, [[1, 0], [0.92, 0.45], [0.6, 0.85], [0.08, 1]].map(([k, t]) => ({ p: [ex + dx, ey + dy, z + h * t] as V3, s: r * k, n: r * k, a: BONE.head })), { n: 16, color: () => color, nrm: new THREE.Vector3(0, 1, 0) });
    b.faceFlag = 0;
  };
  b.outline = 0;
  dome(0.056, 0.205, 0.03, C.eye, 1);
  dome(0.034, 0.226, 0.014, C.iris, 0.4);
  dome(0.024, 0.232, 0.013, C.pupil, 0);
  dome(0.007, 0.243, 0.005, C.eye, 1.5, 0.007, 0.008);
  // fangs standing out of the painted mouth
  b.outline = 0.4;
  for (const [x, y, l] of [[896, 1030, 0.075], [989, 1032, 0.07]]) {
    tube(b, [{ p: [mx(x), my(y), 0.205], s: 0.014, n: 0.012, a: BONE.head }, { p: [mx(x), my(y) - l * 0.6, 0.216], s: 0.01, n: 0.009, a: BONE.head }, { p: [mx(x), my(y) - l, 0.212], s: 0.001, n: 0.001, a: BONE.head }], { n: 6, color: () => C.eye });
  }
  b.outline = 1;
  // the hood's edge around it: a thin fold on his left, a broad flap over the right half of his face
  const hood = (pts: readonly (readonly [number, number, number, number, number])[]) =>
    tube(b, pts.map(([x, y, z, s, n]) => ({ p: [mx(x), my(y), z] as V3, s, n, a: BONE.head })), { n: 8, tile: TILE.hood, v0: 0.05, v1: 0.95 });
  hood([[1010, 775, 0.12, 0.03, 0.05], [1078, 812, 0.165, 0.034, 0.05], [1106, 910, 0.175, 0.038, 0.05], [1100, 1010, 0.18, 0.042, 0.055], [1052, 1092, 0.182, 0.046, 0.058], [972, 1172, 0.165, 0.05, 0.06], [935, 1240, 0.12, 0.03, 0.04]]);
  hood([[900, 778, 0.12, 0.03, 0.05], [852, 818, 0.165, 0.052, 0.055], [835, 910, 0.178, 0.054, 0.055], [832, 990, 0.18, 0.05, 0.052], [822, 1045, 0.176, 0.034, 0.05], [842, 1108, 0.182, 0.046, 0.055], [905, 1165, 0.172, 0.048, 0.06], [945, 1225, 0.13, 0.03, 0.045]]);

  // ---------------------------------------------------------------- the thin left arm
  const AL = BONE.armL, FL = BONE.foreL, HL = BONE.handL;
  tube(b, [
    { p: [0.1, 1.07, 0], s: 0.06, n: 0.075, a: BONE.spine }, { p: [0.18, 1.03, 0], s: 0.07, n: 0.075, a: AL }, { p: [0.25, 0.9, 0], s: 0.06, n: 0.062, a: AL },
    { p: [0.3, 0.77, 0], s: 0.054, n: 0.056, a: AL, b: FL, w: 0.5 }, { p: [0.345, 0.67, 0.01], s: 0.05, n: 0.05, a: FL }, { p: [0.385, 0.57, 0.02], s: 0.04, n: 0.04, a: FL, b: HL, w: 0.5 },
    { p: [0.41, 0.5, 0.02], s: 0.056, n: 0.04, a: HL }, { p: [0.43, 0.45, 0.02], s: 0.045, n: 0.034, a: HL },
  ], { n: 10, tile: TILE.skin, v0: 0, v1: 0.9, bump: ridge(0.03, 5) });
  for (const [x0, y0, z0, x1, y1, z1, x2, y2, z2] of [
    [0.375, 0.49, 0.045, 0.345, 0.42, 0.075, 0.4, 0.31, 0.09],   // thumb
    [0.41, 0.46, 0.05, 0.44, 0.36, 0.08, 0.455, 0.25, 0.05],
    [0.44, 0.46, 0.02, 0.5, 0.38, 0.03, 0.525, 0.265, 0.02],
    [0.45, 0.48, -0.01, 0.545, 0.42, -0.02, 0.575, 0.31, -0.02],
  ]) {
    const m: V3 = [(x0 + x1) / 2 + 0.012, (y0 + y1) / 2 + 0.012, (z0 + z1) / 2];
    tube(b, [{ p: [x0, y0, z0], s: 0.022, n: 0.024, a: HL }, { p: m, s: 0.022, n: 0.022, a: HL }, { p: [x1, y1, z1], s: 0.017, n: 0.017, a: HL }], { n: 6, tile: TILE.skin, v0: 0.3, v1: 0.5 });
    claw(b, HL, [[x1, y1 + 0.01, z1], [x1 + 0.025, y1 - 0.05, z1], [x2, y2, z2]], 0.018, 5);
  }

  // ---------------------------------------------------------------- the enormous right arm
  const AR = BONE.armR, FR = BONE.foreR, HR = BONE.handR;
  const arm: Node[] = [
    { p: [-0.07, 1.12, -0.01], s: 0.06, n: 0.08, a: BONE.spine }, { p: [-0.18, 1.08, 0], s: 0.125, n: 0.13, a: AR }, { p: [-0.3, 1.0, 0], s: 0.195, n: 0.18, a: AR },
    { p: [-0.42, 0.88, 0], s: 0.232, n: 0.21, a: AR }, { p: [-0.52, 0.76, 0], s: 0.232, n: 0.21, a: AR, b: FR, w: 0.5 }, { p: [-0.61, 0.65, 0.005], s: 0.2, n: 0.185, a: FR },
    { p: [-0.69, 0.55, 0.01], s: 0.145, n: 0.14, a: FR }, { p: [-0.75, 0.47, 0.02], s: 0.1, n: 0.105, a: FR, b: HR, w: 0.5 },
  ];
  const lump = (i: number, a: number) => 1 + 0.055 * Math.sin(a * 3 + i * 2.1) + 0.035 * Math.sin(a * 5 - i * 1.3);
  tube(b, arm, { n: 18, tile: TILE.arm, v0: 0, v1: 1, bump: lump });
  // roots winding around it both ways, crossing each other
  const T = new THREE.Vector3(), S = new THREE.Vector3(), N = new THREE.Vector3();
  const onArm = (u: number, a: number, up: number): { p: V3; i: number } => {
    const f = THREE.MathUtils.clamp(u, 0, 0.999) * (arm.length - 1), i = Math.floor(f), t = f - i, A = arm[i], B = arm[i + 1];
    T.set(B.p[0] - A.p[0], B.p[1] - A.p[1], B.p[2] - A.p[2]).normalize();
    S.crossVectors(FRONT, T).normalize(); N.crossVectors(T, S);
    const k = (lump(i, a) * (1 - t) + lump(i + 1, a) * t) + up, s = (A.s + (B.s - A.s) * t) * k * Math.cos(a), n = (A.n + (B.n - A.n) * t) * k * Math.sin(a);
    const P = [0, 1, 2].map((c) => A.p[c] + (B.p[c] - A.p[c]) * t);
    return { p: [P[0] + S.x * s + N.x * n, P[1] + S.y * s + N.y * n, P[2] + S.z * s + N.z * n], i };
  };
  b.outline = 0.6;
  for (let c = 0; c < 11; c++) {
    const dir = c % 2 ? 1 : -1, a0 = c * 0.9 + 0.3, turns = 0.55 + 0.12 * (c % 3), nodes: Node[] = [];
    for (let i = 0; i <= 11; i++) {
      const u = 0.06 + 0.9 * (i / 11), wob = 0.12 * Math.sin(i * 1.7 + c);
      const q = onArm(u, a0 + dir * turns * Math.PI * u + wob, 0.03), f = u * (arm.length - 1);
      const w = THREE.MathUtils.clamp(f - 3.5, 0, 1), r = 0.017 * (1 + 0.35 * Math.sin(i * 2 + c));
      nodes.push({ p: q.p, s: r, n: r, a: f < 1 ? BONE.spine : AR, b: f < 1 ? AR : FR, w: f < 1 ? f : w });
    }
    tube(b, nodes, { n: 5, color: () => (c % 3 ? C.cord : C.cordDark), nrm: new THREE.Vector3(0.3, 0.4, 0.86).normalize() });
  }
  b.outline = 1;
  // the torn cuff: black splinters pointing down to the hand
  for (let k = 0; k < 11; k++) {
    const a = (k / 11) * Math.PI * 2, p0 = onArm(0.83, a, 0.02).p, p1 = onArm(0.995, a, 0.16 + 0.12 * (k % 2)).p;
    tube(b, [{ p: p0, s: 0.028, n: 0.018, a: FR }, { p: p1, s: 0.001, n: 0.001, a: FR }], { n: 4, color: () => C.spike });
  }
  // the hand: a knuckled fist and four hooked claws as long as a hero's arm
  tube(b, [
    { p: [-0.74, 0.5, 0.02], s: 0.09, n: 0.09, a: HR }, { p: [-0.79, 0.43, 0.02], s: 0.125, n: 0.115, a: HR }, { p: [-0.835, 0.36, 0.02], s: 0.13, n: 0.12, a: HR }, { p: [-0.86, 0.31, 0.02], s: 0.08, n: 0.08, a: HR },
  ], { n: 12, tile: TILE.arm, v0: 0.2, v1: 0.75, bump: (i, a) => 1 + 0.06 * Math.sin(a * 4 + i) });
  const fingers: readonly (readonly [V3, V3, V3, V3])[] = [
    [[-0.9, 0.42, 0.07], [-1.04, 0.38, 0.09], [-1.13, 0.26, 0.11], [-1.09, 0.09, 0.12]],
    [[-0.88, 0.36, 0.1], [-0.965, 0.27, 0.17], [-0.99, 0.15, 0.22], [-0.93, 0.05, 0.22]],
    [[-0.88, 0.35, -0.05], [-0.95, 0.27, -0.09], [-0.96, 0.17, -0.11], [-0.87, 0.08, -0.1]],
    [[-0.74, 0.36, 0.05], [-0.67, 0.28, 0.09], [-0.66, 0.15, 0.13], [-0.8, 0.06, 0.14]],
  ];
  for (const [f0, f1, c1, c2] of fingers) {
    const m: V3 = [(f0[0] + f1[0]) / 2, (f0[1] + f1[1]) / 2 + 0.02, (f0[2] + f1[2]) / 2];
    tube(b, [{ p: f0, s: 0.06, n: 0.058, a: HR }, { p: m, s: 0.052, n: 0.052, a: HR }, { p: f1, s: 0.058, n: 0.058, a: HR }, { p: [f1[0] + (c1[0] - f1[0]) * 0.18, f1[1] + (c1[1] - f1[1]) * 0.18, f1[2] + (c1[2] - f1[2]) * 0.18], s: 0.05, n: 0.05, a: HR }],
      { n: 8, tile: TILE.arm, v0: 0.3, v1: 0.6 });
    claw(b, HR, [f1, c1, c2], 0.046, 7);
  }
  // cords tying the shoulder to the chest and the forearm to the hip
  b.outline = 0.6;
  for (const [p0, p1, p2] of [
    [[-0.28, 1.04, 0.15], [-0.14, 1.03, 0.15], [-0.05, 1.12, 0.12]], [[-0.3, 0.92, 0.16], [-0.18, 0.96, 0.16], [-0.1, 1.04, 0.14]],
    [[-0.26, 1.06, -0.14], [-0.12, 1.02, -0.14], [0.02, 1.08, -0.12]],
  ] as readonly (readonly [V3, V3, V3])[]) {
    tube(b, [{ p: p0, s: 0.016, n: 0.016, a: AR }, { p: p1, s: 0.015, n: 0.015, a: BONE.spine, b: AR, w: 0.5 }, { p: p2, s: 0.01, n: 0.01, a: BONE.spine }], { n: 5, color: () => C.cordDark });
  }
  return b.build();
}
