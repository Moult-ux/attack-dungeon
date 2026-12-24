/**
 * The body of « Le Canonnier », modelled in code from the drawing: golden hair standing up in flames, black headband
 * knotted on his left with two long floating tails, cream T-shirt under two crossed straps with four sage-green
 * studs, a sword on his back, loose charcoal trousers tucked into big black boots, and a gun in each hand — the slim
 * black blaster on the right, the chunky terracotta cannon with its bundle of barrels on the left.
 *
 * It keeps Le Fidèle's 18 bones and legs (so fidele/anim.ts drives it) and adds eight of its own, moved by index.ts:
 *   gunR, gunL       the two guns — children of the SPINE: index.ts carries them in the fists, or slung on his back
 *   tailA2, tailB2   the far half of each headband tail (tailA / tailB are the near halves)
 *   flashR, flashL   the flame at each muzzle            shotR, shotL   the little triangles flying out of it
 *
 * Hero frame: origin at the feet, +Z forward, +X = the character's left. Bind pose: standing, arms hanging.
 * GUN FRAME (x = side, y = toward the muzzle, z = up, origin in the palm) = the hero frame turned half a turn about Z:
 * an arm raised forward points the gun ahead with its sights up.
 */
import * as THREE from 'three/webgpu';
import { MeshBuilder, boxRings, type BuiltGeometry, type Ring } from '../fidele/build';
import { BONE as BASE } from '../fidele/body';
import { PALETTE, faceUv, hatchUv, legUv, shirtUv } from './face';

export const BONE = { ...BASE, gunR: 18, gunL: 19, tailA2: 20, tailB2: 21, flashR: 22, flashL: 23, shotR: 24, shotL: 25 } as const;
export const BONE_COUNT = 26;

// ---- joints (metres, left side; the right side is mirrored). Legs: Le Fidèle's (the animation needs them).
export const J = {
  hips: [0, 0.72, 0], spine: [0, 0.78, 0], head: [0, 1.285, 0],
  arm: [0.235, 1.195, 0], fore: [0.235, 1.01, 0], hand: [0.235, 0.835, 0], finger: [0.235, 0.742, 0.036],
  leg: [0.105, 0.7, 0], shin: [0.12, 0.43, 0], foot: [0.135, 0.085, -0.005],
  knot: [0.178, 1.578, -0.02],
  palm: [0.235, 0.78, 0.004], headCentre: [0, 1.47, 0.01], sole: [0.135, 0.0, 0.03],
} as const;
/** Length of the near half of a headband tail. */
export const TAIL_HALF = 0.21;
/** Muzzles in the gun frame: [forward, up]. */
export const MUZZLE = { R: [0.42, 0.09], L: [0.41, 0.115] } as const;

const muzzle = (s: number, m: readonly [number, number]): readonly [number, number, number] => [s * J.palm[0], J.palm[1] - m[0], J.palm[2] + m[1]];
const [KX, KY, KZ] = J.knot;
/** [parent, x, y, z] per bone, in BONE order. */
export const BONE_DEFS: readonly (readonly [number, number, number, number])[] = [
  [-1, ...J.hips], [BONE.hips, ...J.spine], [BONE.spine, ...J.head],
  [BONE.spine, ...J.arm], [BONE.armL, ...J.fore], [BONE.foreL, ...J.hand], [BONE.handL, ...J.finger],
  [BONE.spine, -J.arm[0], J.arm[1], J.arm[2]], [BONE.armR, -J.fore[0], J.fore[1], J.fore[2]], [BONE.foreR, -J.hand[0], J.hand[1], J.hand[2]],
  [BONE.hips, ...J.leg], [BONE.legL, ...J.shin], [BONE.shinL, ...J.foot],
  [BONE.hips, -J.leg[0], J.leg[1], J.leg[2]], [BONE.legR, -J.shin[0], J.shin[1], J.shin[2]], [BONE.shinR, -J.foot[0], J.foot[1], J.foot[2]],
  [BONE.head, KX, KY + 0.012, KZ], [BONE.head, KX, KY - 0.012, KZ],
  [BONE.spine, -J.palm[0], J.palm[1], J.palm[2]], [BONE.spine, ...J.palm],
  [BONE.tailA, KX + TAIL_HALF, KY + 0.012, KZ], [BONE.tailB, KX + TAIL_HALF, KY - 0.012, KZ],
  [BONE.gunR, ...muzzle(-1, MUZZLE.R)], [BONE.gunL, ...muzzle(1, MUZZLE.L)],
  [BONE.gunR, ...muzzle(-1, MUZZLE.R)], [BONE.gunL, ...muzzle(1, MUZZLE.L)],
];

const col = (hex: string | number, k = 1) => new THREE.Color(hex).multiplyScalar(k);
const C = {
  skin: col(PALETTE.skin), skinShade: col(PALETTE.skinShade), ink: col(PALETTE.ink),
  hair: col('#f3bb25'), hairLight: col('#ffd84a'), hairDark: col('#cf8f16'),
  band: col('#3c3b45'), bandLight: col('#4a4954'), bandDark: col('#2c2b34'),
  shirt: col(PALETTE.shirt), shirtShade: col(PALETTE.shirtShade), shirtInside: col('#7b6a5e'),
  strap: col('#393842'), stud: col('#7fae9b'), studLight: col('#a3cbb9'),
  trousers: col(PALETTE.trousers), trousersDark: col(PALETTE.trousersDark),
  boot: col('#403f4a'), bootLight: col('#53525e'), sole: col('#2b2a33'), soleDark: col('#201f27'),
  gun: col('#3b3a44'), gunLight: col('#52515d'), gunDark: col('#24232b'),
  pale: col('#c3b8aa'), paleDark: col('#9a8f83'), rod: col('#7c5144'),
  clayDark: col(PALETTE.clayDark), clayUnder: col('#5d2f22'), steel: col('#b5b1ae'), steelDark: col('#75716f'),
  grip: col('#45444e'), gripLight: col('#7c7a84'),
  shot: col('#ffffff'), flash: col('#fff0b8'),
};
const smooth = THREE.MathUtils.smoothstep;
const lerp = THREE.MathUtils.lerp;

const WHITE = new THREE.Color(1, 1, 1);
const V = (p: readonly number[]) => new THREE.Vector3(p[0], p[1], p[2]);

/** uv.y of the untextured vertices that glow by themselves (the shots); index.ts reads it. */
export const GLOW_FLAG = -4;

// ---- cross-sections for `sweep`: unit points, turning from the width axis toward the thickness axis
const RECT = [[1, 1], [-1, 1], [-1, -1], [1, -1]] as const;
const LEAF = [[1, 0], [0.45, 0.8], [-0.45, 0.8], [-1, 0], [-0.45, -0.8], [0.45, -0.8]] as const;
const ROUND = Array.from({ length: 8 }, (_, i) => [Math.cos((i / 8) * Math.PI * 2), Math.sin((i / 8) * Math.PI * 2)] as const);

interface SweepPoint { p: readonly number[]; w: number; t: number; /** Width direction here (default: the sweep's). */ side?: readonly number[]; color?: THREE.Color }

/** Sweeps a flat or round section along a path: straps, ribbons, hair flames, rods. `w` / `t` = half width / thickness. */
function sweep(b: MeshBuilder, pts: readonly SweepPoint[], side: readonly number[], section: readonly (readonly [number, number])[], closed = false): void {
  const n = pts.length, P = pts.map((q) => V(q.p));
  const rings: number[][] = [];
  const T = new THREE.Vector3(), W = new THREE.Vector3(), N = new THREE.Vector3(), q = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const a = closed ? P[(i + n - 1) % n] : P[Math.max(0, i - 1)], c = closed ? P[(i + 1) % n] : P[Math.min(n - 1, i + 1)];
    T.subVectors(c, a).normalize();
    W.copy(V(pts[i].side ?? side)); W.addScaledVector(T, -W.dot(T)).normalize();
    N.crossVectors(W, T);
    rings.push(section.map(([u, v]) => { q.copy(P[i]).addScaledVector(W, u * pts[i].w).addScaledVector(N, v * pts[i].t); return b.v(q.x, q.y, q.z, pts[i].color); }));
  }
  const m = section.length;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const r0 = rings[i], r1 = rings[(i + 1) % n];
    for (let k = 0; k < m; k++) b.quad(r0[k], r1[k], r1[(k + 1) % m], r0[(k + 1) % m]);
  }
  if (closed) return;
  const c0 = b.v(P[0].x, P[0].y, P[0].z, pts[0].color), c1 = b.v(P[n - 1].x, P[n - 1].y, P[n - 1].z, pts[n - 1].color);
  for (let k = 0; k < m; k++) { b.tri(c0, rings[0][k], rings[0][(k + 1) % m]); b.tri(c1, rings[n - 1][(k + 1) % m], rings[n - 1][k]); }
}

/** A ball, in the current transform. */
function ball(b: MeshBuilder, x: number, y: number, z: number, r: number, squash = 1): void {
  b.loft(boxRings(y - r, y + r, r * squash, r, r, r, r, 3, x, z), { seg: 2 });
}

export function buildBody(): BuiltGeometry {
  const b = new MeshBuilder();
  const M = new THREE.Matrix4();
  const mirror = M.clone().makeScale(-1, 1, 1);

  // ================================================================ pelvis
  b.begin(); b.setBone(BONE.hips).setColor(C.trousers);
  b.loft(boxRings(0.6, 0.755, 0.165, 0.1, 0.05, 0.05, 0.02), { seg: 2 });
  b.end();

  // ================================================================ legs: loose trousers blousing over tall boots
  for (const s of [1, -1]) {
    const legB = s > 0 ? BONE.legL : BONE.legR, shinB = s > 0 ? BONE.shinL : BONE.shinR, footB = s > 0 ? BONE.footL : BONE.footR;
    b.setTransform(s > 0 ? null : mirror);
    const cx = J.foot[0];
    b.begin(); b.texMix = 1; b.setColor(WHITE);
    b.skin = (_x, y) => { b.boneA = legB; b.boneB = shinB; b.weightB = 1 - smooth(y, 0.375, 0.5); };
    b.uvFn = (x, y, _z, out) => { legUv(x * s - 0.12, y, out); };
    {
      const rings: Ring[] = [];
      for (const [y, hw, hd, x] of [[0.262, 0.078, 0.083, 0.133], [0.268, 0.096, 0.1, 0.133], [0.3, 0.109, 0.112, 0.133], [0.34, 0.106, 0.109, 0.131],
        [0.4, 0.093, 0.099, 0.126], [0.46, 0.092, 0.099, 0.122], [0.54, 0.096, 0.104, 0.115], [0.64, 0.093, 0.104, 0.105], [0.7, 0.086, 0.098, 0.1], [0.755, 0.072, 0.082, 0.094]]) {
        rings.push({ y, hw, hd, r: 0.055, cx: x });
      }
      b.loft(rings, { seg: 3 });
    }
    b.end(60);
    b.skin = null; b.uvFn = null; b.texMix = 0;

    // ---- boot shaft with its turned-down cuff
    b.begin(); b.setBone(shinB);
    b.loft([
      { y: 0.09, hw: 0.07, hd: 0.078, r: 0.056, cx, cz: -0.004, color: C.boot },
      { y: 0.176, hw: 0.075, hd: 0.082, r: 0.058, cx, cz: -0.004, color: C.boot },
      { y: 0.1761, hw: 0.077, hd: 0.084, r: 0.058, cx, cz: -0.004, color: C.sole },
      { y: 0.183, hw: 0.077, hd: 0.084, r: 0.058, cx, cz: -0.004, color: C.sole },
      { y: 0.1831, hw: 0.085, hd: 0.092, r: 0.06, cx, cz: -0.004, color: C.bootLight },
      { y: 0.288, hw: 0.094, hd: 0.101, r: 0.064, cx: cx - 0.002, cz: -0.004, color: C.bootLight },
      { y: 0.296, hw: 0.091, hd: 0.098, r: 0.062, cx: cx - 0.002, cz: -0.004, color: C.boot },
    ], { seg: 3, capBottom: false });
    b.end(50);
    // ---- the foot: thick sole, heel, big round toe
    b.begin(); b.setBone(footB);
    b.loft([
      { y: 0.0, hw: 0.074, hd: 0.142, r: 0.062, cx: cx + 0.004, cz: 0.046, color: C.soleDark },
      { y: 0.006, hw: 0.083, hd: 0.152, r: 0.07, cx: cx + 0.004, cz: 0.046, color: C.sole },
      { y: 0.036, hw: 0.083, hd: 0.152, r: 0.07, cx: cx + 0.004, cz: 0.046, color: C.sole },
      { y: 0.0361, hw: 0.079, hd: 0.147, r: 0.068, cx: cx + 0.004, cz: 0.045, color: C.boot },
      { y: 0.078, hw: 0.08, hd: 0.144, r: 0.07, cx: cx + 0.003, cz: 0.042, color: C.boot },
      { y: 0.112, hw: 0.076, hd: 0.12, r: 0.066, cx: cx + 0.002, cz: 0.026, color: C.bootLight },
      { y: 0.146, hw: 0.071, hd: 0.082, r: 0.06, cx, cz: -0.002, color: C.boot },
    ], { seg: 3 });
    b.end(50);
  }
  b.setTransform(null);

  // ================================================================ T-shirt, gathered at the waist, open at the hem
  // (its hem follows the hips, so the trousers never poke out when the chest turns into a blow)
  const hemSkin = (_x: number, y: number) => { b.boneA = BONE.spine; b.boneB = BONE.hips; b.weightB = 1 - smooth(y, 0.7, 0.835); };
  b.begin(); b.skin = hemSkin;
  b.loft([
    { y: 0.74, hw: 0.186, hd: 0.112, r: 0.05, color: C.shirtInside },
    { y: 0.6862, hw: 0.2, hd: 0.122, r: 0.05, color: C.shirtInside },
  ], { seg: 3, capTop: false });
  b.end(60);
  b.begin(); b.texMix = 1; b.setColor(WHITE);
  // (the scoop of the neck is only in front: the back stops below it in the tile)
  b.uvFn = (x, y, z, out) => { shirtUv(x, z > 0 ? y : Math.min(y, 1.16), out); };
  {
    const R = 0.055, rings: Ring[] = [];
    for (const [y, hw, hd] of [[0.6861, 0.202, 0.123], [0.69, 0.214, 0.135], [0.72, 0.212, 0.134], [0.75, 0.21, 0.133], [0.79, 0.203, 0.129], [0.835, 0.197, 0.125], [0.86, 0.199, 0.126], [0.98, 0.202, 0.127], [1.1, 0.205, 0.127], [1.17, 0.204, 0.125]]) rings.push({ y, hw, hd, r: R });
    const rt = 0.085, yTop = 1.277, n = 4;
    for (let k = 0; k <= n; k++) {
      const a = (k / n) * Math.PI / 2, inset = rt * (1 - Math.cos(a));
      rings.push({ y: yTop - rt * (1 - Math.sin(a)) * (1 + 0.2 * (1 - k / n)), hw: 0.204 - inset * 1.0, hd: 0.125 - inset * 0.72, r: Math.max(R - inset * 0.3, 0.02) });
    }
    b.loft(rings, { seg: 3, subX: 4, capBottom: false });
  }
  b.end(50);
  b.uvFn = null; b.texMix = 0; b.setBone(BONE.spine);
  // neck
  b.begin(); b.setColor(C.skinShade);
  b.loft([{ y: 1.22, hw: 0.076, hd: 0.07, r: 0.07, cz: -0.004 }, { y: 1.35, hw: 0.07, hd: 0.066, r: 0.066, cz: -0.004 }], { seg: 3, capBottom: false, capTop: false });
  b.end();

  // ================================================================ the two crossed straps (closed loops) and their studs
  b.setColor(C.strap);
  for (const s of [1, -1]) {
    const e = s > 0 ? 0.007 : 0; // one passes over the other
    const loop: SweepPoint[] = [
      // front: from the lower stud (side s) up to the upper stud (side −s)
      [s * 0.168, 0.868, 0.138], [s * 0.085, 0.95, 0.139 + e], [0, 1.036, 0.139 + e], [-s * 0.085, 1.13, 0.138 + e], [-s * 0.128, 1.186, 0.131],
      // over the shoulder
      [-s * 0.137, 1.24, 0.092], [-s * 0.137, 1.266, 0.035], [-s * 0.137, 1.266, -0.035], [-s * 0.137, 1.24, -0.092],
      // down the back to the other side
      [-s * 0.125, 1.18, -0.133], [0, 1.036, -0.139 - e], [s * 0.168, 0.868, -0.138],
      // round the waist
      [s * 0.212, 0.852, -0.075], [s * 0.216, 0.852, 0.075],
    ].map((p) => ({ p, w: 0.04, t: 0.0085 }));
    // width directions: across the path in the plane of the cloth
    const d = new THREE.Vector3(s, -1, 0).normalize();
    const across: readonly number[] = [-d.y, d.x, 0];
    const back: readonly number[] = [d.y, -d.x, 0];
    for (let i = 0; i < 5; i++) loop[i].side = across.map((v) => -v * s);
    for (let i = 5; i < 9; i++) loop[i].side = [1, s * 0.42, 0]; // lying on the slope of the shoulder
    for (let i = 9; i < 12; i++) loop[i].side = back.map((v) => -v * s);
    for (let i = 12; i < 14; i++) loop[i].side = [0, s > 0 ? 1 : 1, 0];
    fixSides(loop);
    b.begin(); sweep(b, loop, [1, 0, 0], RECT, true); b.end(40);
  }
  for (const [x, y, z] of [[0.13, 1.186, 0.137], [-0.13, 1.186, 0.137], [0.163, 0.872, 0.143], [-0.163, 0.872, 0.143]]) {
    b.begin();
    b.setTransform(M.clone().makeTranslation(x, y, z).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)));
    b.loft([
      { y: -0.01, hw: 0.049, hd: 0.049, r: 0.049, color: C.stud }, { y: 0.01, hw: 0.049, hd: 0.049, r: 0.049, color: C.stud },
      { y: 0.018, hw: 0.04, hd: 0.04, r: 0.04, color: C.studLight }, { y: 0.0205, hw: 0.022, hd: 0.022, r: 0.022, color: C.studLight },
    ], { seg: 3 });
    b.end(50);
    b.setTransform(null);
  }

  // ================================================================ the sword on his back, its hilt above the right shoulder
  {
    const m = M.clone().makeTranslation(-0.125, 1.2, -0.172).multiply(new THREE.Matrix4().makeRotationZ(0.56)).multiply(new THREE.Matrix4().makeRotationX(-0.03));
    b.setTransform(m);
    b.begin(); b.setColor(C.bandDark);
    b.loft(boxRings(-0.52, 0.06, 0.03, 0.017, 0.013, 0.01, 0.004, 2), { seg: 2 });
    b.end(50);
    b.begin(); b.setColor(C.gripLight); // guard
    b.loft(boxRings(0.06, 0.078, 0.045, 0.03, 0.02, 0.006, 0.006, 1), { seg: 2 });
    b.end(50);
    b.begin();
    const rings: Ring[] = [];
    for (let i = 0; i < 6; i++) {
      const y = 0.079 + i * 0.036, c = i === 5 ? C.gripLight : C.grip;
      rings.push({ y, hw: 0.022, hd: 0.02, r: 0.012, color: C.ink }, { y: y + 0.006, hw: 0.022, hd: 0.02, r: 0.012, color: C.ink },
        { y: y + 0.0061, hw: 0.026, hd: 0.023, r: 0.013, color: c }, { y: y + 0.0355, hw: 0.026, hd: 0.023, r: 0.013, color: c });
    }
    b.loft(rings, { seg: 2 });
    b.end(50);
    b.setTransform(null);
  }

  // ================================================================ head: a jaw narrowing to the chin, the face in front
  b.begin(); b.setBone(BONE.head); b.setColor(WHITE);
  b.uvFn = (x, y, z, out) => { faceUv(x, y, out); b.texMix = z > 0.045 ? 1 : 0; b.faceFlag = b.texMix; };
  b.tint = (_x, y, z, c) => { if (z <= 0.045) c.copy(y < 1.3 ? C.skinShade : C.skin); };
  b.loft([
    { y: 1.268, hw: 0.04, hd: 0.055, r: 0.035, cz: 0.06 },
    { y: 1.274, hw: 0.058, hd: 0.075, r: 0.05, cz: 0.054 },
    { y: 1.292, hw: 0.084, hd: 0.1, r: 0.065, cz: 0.04 },
    { y: 1.322, hw: 0.113, hd: 0.125, r: 0.075, cz: 0.022 },
    { y: 1.36, hw: 0.137, hd: 0.14, r: 0.08, cz: 0.01 },
    { y: 1.41, hw: 0.15, hd: 0.148, r: 0.08, cz: 0.004 },
    { y: 1.48, hw: 0.154, hd: 0.15, r: 0.08, cz: 0.002 },
    { y: 1.62, hw: 0.154, hd: 0.15, r: 0.08, cz: 0.002 },
  ], { seg: 4, subX: 4 });
  b.end(60);
  b.uvFn = null; b.tint = null; b.texMix = 0; b.faceFlag = 0;

  // ---- ears
  for (const s of [1, -1]) {
    b.begin(); b.setColor(C.skin);
    b.loft([
      { y: 1.392, hw: 0.01, hd: 0.013, r: 0.01, cx: s * 0.16, cz: 0.008 }, { y: 1.402, hw: 0.018, hd: 0.022, r: 0.016, cx: s * 0.162, cz: 0.006 },
      { y: 1.45, hw: 0.022, hd: 0.034, r: 0.02, cx: s * 0.167, cz: 0 }, { y: 1.485, hw: 0.02, hd: 0.032, r: 0.018, cx: s * 0.168, cz: -0.002 },
      { y: 1.5, hw: 0.009, hd: 0.016, r: 0.009, cx: s * 0.166, cz: -0.002 },
    ], { seg: 2 });
    b.end(60);
    b.begin(); b.setColor(C.skinShade); b.outline = 0;
    b.loft(boxRings(1.418, 1.478, 0.006, 0.018, 0.005, 0.004, 0.004, 1, s * 0.1855, 0.004), { seg: 1 });
    b.end(50);
    b.outline = 1;
  }

  // ================================================================ hair: a flame of golden points
  /** One lick of the flame: a leaf swelling then narrowing to a point, bowing outward before it rises. */
  let curl = 1;
  const lick = (base: readonly number[], tip: readonly number[], w: number, t: number, bow: number, tone: THREE.Color, side: readonly number[] = [1, 0, 0]) => {
    const A = V(base), B = V(tip), out = new THREE.Vector3(B.x - A.x, 0, B.z - A.z);
    if (out.lengthSq() > 1e-6) out.normalize();
    const pts: SweepPoint[] = [];
    for (const [u, k] of [[0, 0.8], [0.22, 1], [0.45, 0.86], [0.68, 0.55], [0.87, 0.24], [1, 0.012]]) {
      const p = A.clone().lerp(B, u).addScaledVector(out, bow * Math.sin(Math.PI * Math.pow(u, 0.8)));
      // the belly of the lick bows sideways and its point curls back, like a flame
      p.x += curl * w * 0.42 * Math.sin(Math.PI * 1.35 * u);
      pts.push({ p: p.toArray(), w: w * k, t: t * k, color: tone.clone().lerp(u < 0.3 ? C.hairDark : C.hairLight, u < 0.3 ? 0.75 - u * 2 : (u - 0.3) * 0.75) });
    }
    sweep(b, pts, side, LEAF);
  };
  b.begin(); b.setBone(BONE.head); b.setColor(C.hairDark);
  // the mass under the points
  b.loft([
    { y: 1.575, hw: 0.162, hd: 0.158, r: 0.085, cz: 0 }, { y: 1.64, hw: 0.168, hd: 0.154, r: 0.09, cz: -0.006 },
    { y: 1.69, hw: 0.148, hd: 0.138, r: 0.09, cz: -0.012 }, { y: 1.73, hw: 0.09, hd: 0.08, r: 0.08, cz: -0.014 },
  ], { seg: 3 });
  b.end(60);
  {
    // Seen from the front as in the drawing: the tallest point in the middle, then lower and lower to the sides.
    const L = C.hairLight, H = C.hair;
    const licks: [readonly number[], readonly number[], number, number, number, THREE.Color][] = [
      // front row, standing on the edge of the band
      [[-0.012, 1.6, 0.15], [0.004, 1.93, 0.085], 0.06, 0.05, 0.022, L],
      [[-0.082, 1.6, 0.142], [-0.098, 1.87, 0.1], 0.054, 0.05, 0.03, H],
      [[0.066, 1.6, 0.146], [0.086, 1.84, 0.105], 0.054, 0.05, 0.03, H],
      [[-0.034, 1.6, 0.158], [-0.052, 1.76, 0.142], 0.038, 0.034, 0.014, H],
      [[0.03, 1.6, 0.158], [0.046, 1.74, 0.144], 0.036, 0.034, 0.014, L],
      [[0.112, 1.6, 0.128], [0.135, 1.75, 0.118], 0.036, 0.036, 0.016, L],
      [[-0.122, 1.6, 0.122], [-0.142, 1.77, 0.112], 0.038, 0.036, 0.016, L],
      [[-0.142, 1.605, 0.08], [-0.192, 1.845, 0.055], 0.05, 0.05, 0.03, L],
      [[0.142, 1.605, 0.08], [0.2, 1.815, 0.055], 0.05, 0.05, 0.03, L],
      // middle row: the crown of the flame
      [[0.0, 1.66, 0.02], [0.008, 2.04, -0.02], 0.085, 0.07, 0.0, H],
      [[-0.08, 1.65, 0.02], [-0.105, 1.985, -0.01], 0.07, 0.065, 0.025, L],
      [[0.08, 1.65, 0.02], [0.11, 1.965, -0.01], 0.07, 0.065, 0.025, L],
      [[-0.145, 1.62, 0.0], [-0.205, 1.89, -0.02], 0.055, 0.062, 0.03, H],
      [[0.145, 1.62, 0.0], [0.205, 1.875, -0.02], 0.055, 0.062, 0.03, H],
      // back rows
      [[0.012, 1.63, -0.1], [-0.02, 1.97, -0.14], 0.075, 0.06, 0.03, L],
      [[-0.085, 1.62, -0.09], [-0.12, 1.9, -0.14], 0.068, 0.058, 0.03, H],
      [[0.085, 1.62, -0.09], [0.12, 1.885, -0.14], 0.068, 0.058, 0.03, H],
      [[-0.13, 1.61, -0.07], [-0.19, 1.8, -0.12], 0.052, 0.05, 0.025, L],
      [[0.13, 1.61, -0.07], [0.19, 1.79, -0.12], 0.052, 0.05, 0.025, L],
      [[-0.05, 1.61, -0.135], [-0.085, 1.86, -0.21], 0.06, 0.045, 0.025, H],
      [[0.045, 1.61, -0.135], [0.05, 1.79, -0.215], 0.052, 0.045, 0.025, L],
    ];
    for (const [a, t, w, th, bow, tone] of licks) {
      const s = V([a[0], 0, a[2]]), side = Math.abs(a[0]) > 0.12 ? [s.z * 0.8 + 0.35 * Math.sign(s.z || 1), 0, -s.x] : [1, 0, -a[0] * 1.5 * Math.sign(a[2] || 1)];
      curl = Math.sin(a[0] * 40 + a[2] * 70 + 1) > 0 ? 1 : -1;
      b.begin(); lick(a, t, w, th, bow, tone, side); b.end(24);
    }
    curl = 0;
    // small curls escaping sideways just above the band
    for (const s of [1, -1]) {
      b.begin(); lick([s * 0.14, 1.625, 0.045], [s * 0.232, 1.745, 0.035], 0.034, 0.038, 0.022, H, [0, 1, 0]); b.end(24);
      b.begin(); lick([s * 0.135, 1.62, -0.03], [s * 0.24, 1.69, -0.045], 0.032, 0.04, 0.02, L, [0, 1, 0]); b.end(24);
    }
    // under the band: sideburns in front of the ears, and the nape
    for (const s of [1, -1]) {
      b.begin(); lick([s * 0.148, 1.565, 0.055], [s * 0.15, 1.425, 0.062], 0.024, 0.018, 0.012, H, [0, 0, 1]); b.end(24);
      b.begin(); lick([s * 0.15, 1.55, -0.055], [s * 0.176, 1.33, -0.06], 0.04, 0.026, 0.02, H, [0, 0, 1]); b.end(24);
      b.begin(); lick([s * 0.125, 1.55, -0.11], [s * 0.15, 1.29, -0.135], 0.05, 0.03, 0.02, L, [1, 0, s * 0.8]); b.end(24);
      b.begin(); lick([s * 0.05, 1.55, -0.14], [s * 0.06, 1.27, -0.165], 0.056, 0.028, 0.02, s > 0 ? H : C.hairLight, [1, 0, 0]); b.end(24);
    }
    b.begin(); b.setColor(C.hairDark); // nape under the locks
    b.loft(boxRings(1.38, 1.6, 0.14, 0.06, 0.05, 0.04, 0.0, 2, 0, -0.1), { seg: 2 });
    b.end(50);
  }

  // ================================================================ headband, knotted on his left
  b.begin();
  {
    const hw = 0.176, hd = 0.172, r = 0.095, y0 = 1.542, y1 = 1.617;
    b.loft([
      { y: y0 - 0.0005, hw: hw - 0.02, hd: hd - 0.02, r: r - 0.015, color: C.ink },
      { y: y0, hw: hw - 0.003, hd: hd - 0.003, r, color: C.ink }, { y: y0 + 0.006, hw, hd, r, color: C.ink },
      { y: y0 + 0.0061, hw, hd, r, color: C.band }, { y: (y0 + y1) / 2, hw: hw + 0.004, hd: hd + 0.004, r, color: C.bandLight }, { y: y1 - 0.0061, hw, hd, r, color: C.band },
      { y: y1 - 0.006, hw, hd, r, color: C.ink }, { y: y1, hw: hw - 0.003, hd: hd - 0.003, r, color: C.ink },
      { y: y1 + 0.0005, hw: hw - 0.02, hd: hd - 0.02, r: r - 0.015, color: C.ink },
    ], { seg: 4 });
  }
  b.end(50);
  b.begin(); b.setColor(C.bandLight);
  b.loft(boxRings(KY - 0.04, KY + 0.04, 0.024, 0.032, 0.02, 0.02, 0.02, 2, KX + 0.008, KZ), { seg: 2 });
  b.end(50);
  // the two tails, streaming out to his left (+X in the bind pose), widening then cut to a point, in two halves
  for (const [near, far, up, len, dir] of [[BONE.tailA, BONE.tailA2, 0.012, 0.5, 1], [BONE.tailB, BONE.tailB2, -0.012, 0.44, -1]] as const) {
    b.begin();
    b.skin = (x) => { b.boneA = near; b.boneB = far; b.weightB = smooth(x, KX + TAIL_HALF * 0.55, KX + TAIL_HALF * 1.45); };
    const pts: SweepPoint[] = [];
    for (const [u, w] of [[0, 0.014], [0.12, 0.022], [0.3, 0.032], [0.5, 0.04], [0.7, 0.043], [0.85, 0.034], [1, 0.003]]) {
      const wave = 0.034 * Math.sin(u * 5.4) * dir;
      pts.push({ p: [KX + 0.012 + u * len, KY + up + wave - (dir < 0 ? 0.02 * u : 0), KZ], w, t: 0.0075, color: u > 0.45 && u < 0.8 ? C.bandLight : C.band });
    }
    sweep(b, pts, [0, 1, 0], RECT); b.end(40);
    b.skin = null;
  }

  // ================================================================ arms: wide short sleeves, bare forearms, fists
  for (const s of [1, -1]) {
    const armB = s > 0 ? BONE.armL : BONE.armR, foreB = s > 0 ? BONE.foreL : BONE.foreR, handB = s > 0 ? BONE.handL : BONE.handR;
    b.setTransform(s > 0 ? null : mirror);
    const cx = J.arm[0];
    b.begin(); b.setColor(C.skin);
    b.skin = (_x, y) => {
      if (y > 0.93) { b.boneA = armB; b.boneB = foreB; b.weightB = 1 - smooth(y, 0.965, 1.05); }
      else { b.boneA = foreB; b.boneB = handB; b.weightB = 1 - smooth(y, 0.8, 0.87); }
    };
    b.loft([0.81, 0.85, 0.89, 0.93, 0.965, 1.0, 1.03, 1.07, 1.12].map((y) => ({ y, hw: lerp(0.036, 0.046, (y - 0.81) / 0.31), hd: lerp(0.038, 0.049, (y - 0.81) / 0.31), r: 0.034, cx })), { seg: 2, capTop: false });
    b.end(60);
    // ---- sleeve, flaring above the elbow, with one inked fold
    b.skin = null; b.setBone(armB);
    b.begin(); b.setColor(C.shirtInside);
    b.loft([{ y: 1.09, hw: 0.054, hd: 0.058, r: 0.034, cx }, { y: 1.0402, hw: 0.066, hd: 0.072, r: 0.038, cx }], { seg: 2, capTop: false });
    b.end(60);
    b.begin();
    {
      const rings: Ring[] = [
        { y: 1.0401, hw: 0.067, hd: 0.073, r: 0.038, cx, color: C.shirtShade }, { y: 1.05, hw: 0.075, hd: 0.082, r: 0.042, cx, color: C.shirtShade },
        { y: 1.0501, hw: 0.075, hd: 0.082, r: 0.042, cx, color: C.shirt }, { y: 1.1, hw: 0.072, hd: 0.078, r: 0.042, cx, color: C.shirt }, { y: 1.19, hw: 0.068, hd: 0.073, r: 0.04, cx, color: C.shirt },
      ];
      const yTop = 1.268, rt = 0.055;
      for (let k = 0; k <= 3; k++) {
        const a = (k / 3) * Math.PI / 2, inset = rt * (1 - Math.cos(a));
        rings.push({ y: yTop - rt * (1 - Math.sin(a)), hw: 0.067 - inset, hd: 0.071 - inset, r: Math.max(0.04 - inset * 0.5, 0.008), cx: cx - inset * 0.3, color: C.shirt });
      }
      b.loft(rings, { seg: 2, capBottom: false });
    }
    b.end(50);
    // ---- fist closed on the grip of the gun
    b.begin(); b.setBone(handB); b.setColor(C.skin);
    b.loft(boxRings(0.722, 0.84, 0.048, 0.054, 0.03, 0.03, 0.02, 2, cx, 0.0), { seg: 2 });
    b.end();
    b.begin(); // thumb
    b.loft(boxRings(0.745, 0.83, 0.018, 0.02, 0.016, 0.016, 0.012, 1, cx - 0.044, 0.026), { seg: 2 });
    b.end();
    b.begin(); b.setColor(C.skinShade); b.outline = 0; // between the fingers
    for (const y of [0.752, 0.781, 0.81]) b.loft(boxRings(y - 0.002, y + 0.002, 0.0495, 0.0555, 0.03, 0, 0, 1, cx, 0.0), { seg: 2 });
    b.end();
    b.outline = 1;
  }
  b.setTransform(null);

  // ================================================================ the guns (gun frame: see the head of this file)
  const gunFrame = (s: number) => M.clone().makeTranslation(s * J.palm[0], J.palm[1], J.palm[2]).multiply(new THREE.Matrix4().makeRotationZ(Math.PI));
  const grip = () => {
    b.begin(); b.setColor(C.gun);
    sweep(b, [{ p: [0, 0.012, 0.075], w: 0.026, t: 0.02 }, { p: [0, 0.002, -0.04], w: 0.026, t: 0.02 }, { p: [0, -0.014, -0.105], w: 0.03, t: 0.022 }], [0, 1, 0], RECT);
    b.end(30);
  };
  /** Dark holes on both faces of a pale strap (it is flat across x). */
  const holes = (at: readonly (readonly [number, number, number, number])[]) => {
    b.begin(); b.setColor(C.ink); b.outline = 0;
    for (const [y, z, rw, rh] of at) for (const s of [1, -1]) {
      const c = b.v(s * 0.0105, y, z), ids = ROUND.map(([u, v]) => b.v(s * 0.0105, y + u * rw, z + v * rh));
      const c2 = b.v(s * 0.0112, y, z, C.steel), in2 = ROUND.map(([u, v]) => b.v(s * 0.0112, y + u * rw * 0.5, z + v * rh * 0.55, C.steel));
      for (let k = 0; k < 8; k++) {
        const n = (k + 1) % 8;
        if (s > 0) { b.tri(c, ids[k], ids[n]); b.tri(c2, in2[k], in2[n]); } else { b.tri(c, ids[n], ids[k]); b.tri(c2, in2[n], in2[k]); }
      }
    }
    b.end(0); b.outline = 1;
  };

  // ---------------------------------------------------------------- right hand: the slim black blaster
  b.setTransform(gunFrame(-1)); b.setBone(BONE.gunR);
  b.begin(); b.setColor(C.gun);
  b.loft([
    { y: -0.15, hw: 0.034, hd: 0.03, r: 0.012, cz: 0.062, color: C.gun }, { y: -0.13, hw: 0.04, hd: 0.045, r: 0.014, cz: 0.072 }, { y: -0.06, hw: 0.04, hd: 0.046, r: 0.014, cz: 0.09 },
    { y: 0.0, hw: 0.039, hd: 0.044, r: 0.014, cz: 0.094, color: C.gunLight }, { y: 0.39, hw: 0.037, hd: 0.039, r: 0.013, cz: 0.095, color: C.gunLight }, { y: 0.4, hw: 0.032, hd: 0.034, r: 0.01, cz: 0.095 },
    { y: 0.4001, hw: 0.024, hd: 0.025, r: 0.02, cz: 0.095, color: C.gunDark },
  ], { seg: 2 });
  b.end(40);
  grip();
  b.begin(); b.setColor(C.gun); // the slanted magazine
  sweep(b, [{ p: [0, 0.085, 0.07], w: 0.024, t: 0.018 }, { p: [0, 0.15, -0.055], w: 0.024, t: 0.018 }], [0, 1, 0], RECT); b.end(30);
  b.begin(); b.setColor(C.pale); // the pale strap and its three holes
  sweep(b, [{ p: [0, 0.335, 0.066], w: 0.032, t: 0.01 }, { p: [0, 0.335, -0.05], w: 0.032, t: 0.01 }, { p: [0, 0.34, -0.17], w: 0.034, t: 0.01 }], [0, 1, 0], RECT); b.end(30);
  holes([[0.335, 0.015, 0.013, 0.018], [0.336, -0.05, 0.013, 0.018], [0.338, -0.115, 0.013, 0.018]]);
  b.begin(); b.setColor(C.gunDark); // the rod and its ball
  sweep(b, [{ p: [0, 0.075, 0.12], w: 0.0095, t: 0.0095 }, { p: [0, 0.075, 0.225], w: 0.0095, t: 0.0095 }], [1, 0, 0], ROUND); b.end(50);
  b.begin(); b.setColor(C.gun); ball(b, 0, 0.075, 0.245, 0.031); b.end(60);

  // ---------------------------------------------------------------- left hand: the chunky terracotta cannon
  b.setTransform(gunFrame(1)); b.setBone(BONE.gunL);
  {
    const Y0 = -0.13, Y1 = 0.335, HW = 0.082, HD = 0.09, CZ = 0.122;
    const inv = b.xform!.clone().invert(), q = new THREE.Vector3();
    b.begin(); b.texMix = 1; b.setColor(WHITE);
    b.uvFn = (x, y, z, out) => { q.set(x, y, z).applyMatrix4(inv); hatchUv((q.y - Y0) / (Y1 - Y0), (q.z - (CZ - HD)) / (2 * HD), out); };
    b.loft([
      { y: Y0, hw: HW - 0.012, hd: HD - 0.012, r: 0.02, cz: CZ }, { y: Y0 + 0.012, hw: HW, hd: HD, r: 0.026, cz: CZ },
      { y: 0.1, hw: HW, hd: HD, r: 0.026, cz: CZ }, { y: Y1, hw: HW, hd: HD, r: 0.026, cz: CZ },
    ], { seg: 2 });
    b.end(50);
    b.texMix = 0; b.uvFn = null;
    b.begin(); b.setColor(C.clayUnder); // the dark tray under it
    b.loft(boxRings(Y0 + 0.02, Y1 - 0.02, HW - 0.012, 0.016, 0.008, 0.006, 0.006, 1, 0, CZ - HD - 0.006), { seg: 1 });
    b.end(40);
    b.begin(); // the round collar and its dark mouth
    b.loft([
      { y: Y1 - 0.004, hw: HW + 0.004, hd: HD + 0.004, r: 0.05, cz: CZ, color: C.clayDark }, { y: Y1 + 0.014, hw: HW + 0.006, hd: HD + 0.006, r: 0.075, cz: CZ, color: C.clayDark },
      { y: Y1 + 0.0141, hw: HW + 0.002, hd: HD + 0.004, r: 0.082, cz: CZ, color: C.pale }, { y: Y1 + 0.042, hw: HW - 0.004, hd: HD, r: 0.078, cz: CZ, color: C.pale },
      { y: Y1 + 0.0425, hw: HW - 0.016, hd: HD - 0.012, r: 0.066, cz: CZ, color: C.gunDark },
    ], { seg: 4 });
    b.end(40);
    b.begin(); // six barrels
    for (const z of [-0.047, 0, 0.047]) for (const x of [-0.028, 0.028]) {
      b.loft([
        { y: Y1 + 0.03, hw: 0.023, hd: 0.0225, r: 0.0225, cx: x, cz: CZ + z, color: C.steelDark }, { y: Y1 + 0.066, hw: 0.023, hd: 0.0225, r: 0.0225, cx: x, cz: CZ + z, color: C.steel },
        { y: Y1 + 0.0661, hw: 0.013, hd: 0.013, r: 0.013, cx: x, cz: CZ + z, color: C.gunDark },
      ], { seg: 2, capBottom: false });
    }
    b.end(50);
    grip();
    b.begin(); b.setColor(C.pale); // the pale curved strap
    sweep(b, [
      { p: [0, 0.255, 0.04], w: 0.036, t: 0.01 }, { p: [0, 0.25, -0.03], w: 0.035, t: 0.01 }, { p: [0, 0.258, -0.09], w: 0.033, t: 0.01 },
      { p: [0, 0.28, -0.14], w: 0.03, t: 0.01 }, { p: [0, 0.32, -0.185], w: 0.022, t: 0.01 },
    ], [0, 1, 0], RECT); b.end(30);
    holes([[0.252, -0.008, 0.013, 0.018], [0.254, -0.06, 0.013, 0.016], [0.272, -0.112, 0.013, 0.018]]);
    b.begin(); b.setColor(C.rod); // the crosshair sight on its rod, and the small rod in front of it
    sweep(b, [{ p: [0, 0.03, 0.2], w: 0.0105, t: 0.0105 }, { p: [0, 0.03, 0.285], w: 0.0105, t: 0.0105 }], [1, 0, 0], ROUND);
    sweep(b, [{ p: [0, 0.19, 0.2], w: 0.0075, t: 0.0075 }, { p: [0, 0.19, 0.25], w: 0.0075, t: 0.0075 }], [1, 0, 0], ROUND);
    b.end(50);
    b.begin(); b.setColor(C.rod); ball(b, 0, 0.19, 0.262, 0.019); b.end(60);
    // the disc is thick and round, its cross on both faces
    const disc = b.xform!.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.03, 0.315)).multiply(new THREE.Matrix4().makeRotationZ(Math.PI / 2));
    b.setTransform(disc);
    b.begin(); b.setColor(C.pale);
    b.loft([{ y: -0.013, hw: 0.037, hd: 0.037, r: 0.037 }, { y: 0.013, hw: 0.037, hd: 0.037, r: 0.037 }], { seg: 4 });
    b.end(40);
    b.begin(); b.setColor(C.ink); b.outline = 0;
    for (const s of [1, -1]) {
      const y = s * 0.0135;
      b.loft(boxRings(y - 0.0008, y + 0.0008, 0.034, 0.0035, 0.001, 0, 0, 1), { seg: 1 });
      b.loft(boxRings(y - 0.0008, y + 0.0008, 0.0035, 0.034, 0.001, 0, 0, 1), { seg: 1 });
    }
    b.end(0); b.outline = 1;
  }

  // ================================================================ the shots: a spiky flame and small white triangles
  b.uvFn = (_x, _y, _z, out) => out.set(1, GLOW_FLAG);
  for (const s of [-1, 1]) {
    const big = s > 0, m = big ? MUZZLE.L : MUZZLE.R, k = big ? 1.8 : 1.35;
    const frame = gunFrame(s).multiply(new THREE.Matrix4().makeTranslation(0, m[0], m[1]));
    b.setTransform(frame);
    b.setBone(big ? BONE.flashL : BONE.flashR); b.outline = 0.9;
    for (const [ax, az, len, w] of [[0, 0, 0.26, 0.042], [0.55, 0.1, 0.16, 0.03], [-0.55, -0.1, 0.16, 0.03], [0.1, 0.6, 0.17, 0.03], [-0.1, -0.6, 0.17, 0.03]]) {
      b.begin();
      const d = V([Math.sin(ax), 1, Math.sin(az)]).normalize().multiplyScalar(len * k);
      sweep(b, [{ p: [0, 0, 0], w: w * k * 0.7, t: w * k * 0.7, color: C.flash }, { p: [d.x * 0.3, d.y * 0.3, d.z * 0.3], w: w * k, t: w * k, color: C.shot }, { p: [d.x, d.y, d.z], w: 0.001, t: 0.001, color: C.flash }], [1, 0, 0], RECT.map(([u, v]) => [u * 0.8, v * 0.8] as const));
      b.end(20);
    }
    // the triangles of the drawing: one for the blaster, four for the cannon
    b.setBone(big ? BONE.shotL : BONE.shotR); b.outline = 1.1;
    const tris = big ? [[0.06, 0.1, 0], [0.05, -0.09, 0], [0.03, 0, 0.085], [0.2, 0.005, -0.03]] : [[0.05, 0, 0]];
    for (const [y, z, x] of tris) {
      // (three-sided darts: a triangle from the side, from ahead and from behind)
      const L = big ? 0.16 : 0.19, R = big ? 0.055 : 0.066;
      b.begin(); b.setColor(C.shot);
      const tip = b.v(x, y + L, z), foot = [0, 1, 2].map((i) => b.v(x + Math.sin((i * Math.PI * 2) / 3) * R, y, z + Math.cos((i * Math.PI * 2) / 3) * R));
      b.tri(foot[0], foot[2], foot[1]);
      for (let i = 0; i < 3; i++) b.tri(foot[i], foot[(i + 1) % 3], tip);
      b.end(10);
    }
  }
  b.uvFn = null; b.outline = 1; b.setTransform(null);

  return b.build();
}

/** Makes the width directions of a closed ribbon agree from one point to the next (no half twist). */
function fixSides(loop: SweepPoint[]): void {
  for (let i = 1; i < loop.length; i++) {
    const a = V(loop[i - 1].side!), c = V(loop[i].side!);
    if (a.dot(c) < 0) loop[i].side = loop[i].side!.map((v) => -v);
  }
}


