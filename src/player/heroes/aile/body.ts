/**
 * The body of « L'Ailé », modelled in code from the kids' drawing: messy black hair over one eye, a black mask, a white
 * pointed crown with a violet gem and two bat-like horns, a black outfit crossed by white plates, baggy trousers with
 * crossed bands, a long ringed tail, a pair of bat wings, a two-bladed scythe across the back, a patterned sword in the
 * right hand, and on the left palm a little tray where a smiling sun-wheel turns.
 *
 * In the drawing the big black crescents on the viewer's right are the two blades of that scythe: its striped handle
 * runs down to the strap. So only the right wing shows at rest; the left one is folded small behind the back and
 * unfolds in flight, the same as the right one.
 *
 * Skeleton: Le Fidèle's 18 bones first (same names, same legs: the shared animation drives them unchanged), of which
 * `tailA` carries the sword and `tailB` the tray, then this hero's own (`X`), animated in index.ts.
 * Hero frame: origin at the feet, +Z forward, +X = the character's left. 1 px of the drawing ≈ 1.9 mm.
 */
import * as THREE from 'three/webgpu';
import { MeshBuilder, boxRings, type BuiltGeometry, type Ring } from '../fidele/build';
import { BONE, BONE_COUNT } from '../fidele/body';
import { PALETTE, T, WING, tileUv } from './atlas';
import { extrude, lock, rounded, sheet, sweep, type P3, type SweepPoint } from './kit';

export { BONE };
export const PROP_R = BONE.tailA, PROP_L = BONE.tailB;

const TAIL_BONES = 6;
/** Bones of this hero, after the shared ones. A wing: base (shoulder blade), arm, four fingers. */
export const X = { wingL: BONE_COUNT, wingR: BONE_COUNT + 6, scythe: BONE_COUNT + 12, wheel: BONE_COUNT + 13, tail: BONE_COUNT + 14, tailCount: TAIL_BONES } as const;

export const J = {
  hips: [0, 0.72, 0], spine: [0, 0.78, 0], head: [0, 1.27, 0],
  arm: [0.238, 1.19, 0], fore: [0.238, 1.01, 0], hand: [0.238, 0.835, 0], finger: [0.238, 0.742, 0.036],
  leg: [0.105, 0.7, 0], shin: [0.12, 0.43, 0], foot: [0.135, 0.085, -0.005],
  palm: [0.238, 0.785, 0.004], headCentre: [0, 1.46, 0.01], sole: [0.135, 0, 0.03],
  wing: [0.075, 1.13, -0.15], scythe: [0.05, 1.1, -0.2],
} as const;

/** The tail's path, from the small of the back out to his left and up again. */
const TAIL: readonly P3[] = [[0.02, 0.8, -0.1], [0.13, 0.6, -0.24], [0.34, 0.42, -0.33], [0.6, 0.4, -0.35], [0.8, 0.56, -0.33], [0.86, 0.8, -0.29], [0.76, 1.02, -0.25]];
/** The sun-wheel's axle above the palm (tray upright). */
const WHEEL: P3 = [J.palm[0] + 0.02, J.palm[1] + 0.235, J.palm[2] + 0.02];

/** [parent, x, y, z] per bone. */
export const BONE_DEFS: readonly (readonly [number, number, number, number])[] = (() => {
  const mir = (p: P3): P3 => [-p[0], p[1], p[2]];
  const defs: (readonly [number, number, number, number])[] = [
    [-1, ...J.hips], [BONE.hips, ...J.spine], [BONE.spine, ...J.head],
    [BONE.spine, ...J.arm], [BONE.armL, ...J.fore], [BONE.foreL, ...J.hand], [BONE.handL, ...J.finger],
    [BONE.spine, ...mir(J.arm)], [BONE.armR, ...mir(J.fore)], [BONE.foreR, ...mir(J.hand)],
    [BONE.hips, ...J.leg], [BONE.legL, ...J.shin], [BONE.shinL, ...J.foot],
    [BONE.hips, ...mir(J.leg)], [BONE.legR, ...mir(J.shin)], [BONE.shinR, ...mir(J.foot)],
    [BONE.handR, ...mir(J.palm)], [BONE.handL, ...J.palm],
  ];
  for (const s of [1, -1]) {
    const base = s > 0 ? X.wingL : X.wingR, [x, y, z] = J.wing;
    defs.push([BONE.spine, s * x, y, z], [base, s * x, y, z]);
    for (let i = 0; i < 4; i++) defs.push([base + 1, s * (x + WING.wrist[0]), y + WING.wrist[1], z]);
  }
  defs.push([BONE.spine, ...J.scythe], [PROP_L, ...WHEEL]);
  for (let i = 0; i < TAIL_BONES; i++) defs.push([i ? X.tail + i - 1 : BONE.hips, ...TAIL[i]]);
  return defs;
})();

const col = (hex: string, k = 1) => new THREE.Color(hex).multiplyScalar(k);
const C = {
  ink: col(PALETTE.ink), black: col(PALETTE.black), blackLight: col(PALETTE.blackLight), violet: col(PALETTE.violet),
  white: col(PALETTE.white), whiteShade: col(PALETTE.whiteShade), lilac: col(PALETTE.lilac),
  skin: col(PALETTE.skin), hair: col(PALETTE.hair), hairTip: col('#5b5170'), gem: col('#8a6fd0'), gemLight: col('#c3aef5'),
  glove: col('#332d40'), shoe: col('#302b3a'), shoeLight: col('#564d69'), sole: col('#221e2a'), strap: col('#3a3445'),
  bone: col('#262130'), blade: col('#292432'), bladeEdge: col('#51476a'),
};
const smooth = THREE.MathUtils.smoothstep, lerp = THREE.MathUtils.lerp;
const WHITE = new THREE.Color(1, 1, 1);
/** Hero-space position → px of the drawing (for the outlines traced on it). */
const px = (p: readonly number[], x0: number, y0: number, k: number, x: number, y: number) => p.map((v, i) => (i % 2 ? y + (y0 - v) * k : x + (v - x0) * k));

/** uv.y below 0 on untextured parts = a glow of strength uv.x (index.ts reads it). */
function glow(b: MeshBuilder, k: number, build: () => void): void {
  const prev = b.uvFn;
  b.uvFn = (_x, _y, _z, out) => out.set(k, -4);
  build();
  b.uvFn = prev;
}

export function buildBody(): BuiltGeometry {
  const b = new MeshBuilder();
  const mirror = new THREE.Matrix4().makeScale(-1, 1, 1);
  const part = (crease: number, build: () => void) => { b.begin(); build(); b.end(crease); };
  const knob = (at: P3, r: number, color: THREE.Color, sides = 2) => b.loft(boxRings(at[1] - r, at[1] + r, r, r, r, r, r, 3, at[0], at[2]).map((g) => ({ ...g, color })), { seg: sides });
  const textured = (uv: (x: number, y: number, z: number, out: THREE.Vector2) => void, build: () => void) => {
    b.uvFn = uv; b.texMix = 1; b.setColor(WHITE); build(); b.uvFn = null; b.texMix = 0;
  };

  // ================================================================ legs: baggy trousers, shin guards, chunky shoes
  b.setBone(BONE.hips).setColor(C.black);
  part(50, () => b.loft(boxRings(0.62, 0.78, 0.165, 0.112, 0.07, 0.05, 0.01), { seg: 3 }));
  for (const s of [1, -1]) {
    const legB = s > 0 ? BONE.legL : BONE.legR, shinB = s > 0 ? BONE.shinL : BONE.shinR, footB = s > 0 ? BONE.footL : BONE.footR;
    b.setTransform(s > 0 ? null : mirror);
    const cx = J.foot[0], xAt = (y: number) => lerp(0.132, 0.1, THREE.MathUtils.clamp((y - 0.3) / 0.42, 0, 1));
    b.skin = (_x, y) => { b.boneA = legB; b.boneB = shinB; b.weightB = 1 - smooth(y, 0.375, 0.5); };
    part(60, () => textured((x, y, z, out) => { tileUv(T.leg, Math.abs(Math.atan2(z, Math.abs(x) - xAt(y))) / Math.PI, y, out); }, () => {
      const rings: Ring[] = [];
      for (const [y, w] of [[0.322, 0.062], [0.334, 0.088], [0.36, 0.104], [0.41, 0.11], [0.47, 0.106], [0.53, 0.099], [0.61, 0.092], [0.7, 0.085]]) {
        rings.push({ y, hw: w, hd: w * 1.06, r: w * 0.86, cx: xAt(y) + (y < 0.6 ? 0.006 : 0) });
      }
      b.loft(rings, { seg: 4, capBottom: false, capTop: false });
    }));
    b.skin = null; b.setBone(shinB);
    // ---- shin guard: white, a little face in ink in front
    part(50, () => textured((x, y, z, out) => { tileUv(T.shin, z > 0 ? Math.abs(x) - cx : 0.07, z > 0 ? y : 0.24, out); }, () => {
      b.loft([
        { y: 0.115, hw: 0.066, hd: 0.07, r: 0.05, cx }, { y: 0.14, hw: 0.071, hd: 0.076, r: 0.052, cx },
        { y: 0.3, hw: 0.077, hd: 0.082, r: 0.054, cx }, { y: 0.328, hw: 0.082, hd: 0.087, r: 0.056, cx }, { y: 0.329, hw: 0.066, hd: 0.07, r: 0.05, cx },
      ], { seg: 3, capBottom: false });
    }));
    // ---- the shoe
    b.setBone(footB);
    part(50, () => b.loft([
      { y: 0, hw: 0.07, hd: 0.135, r: 0.058, cx: cx + 0.004, cz: 0.045, color: C.sole },
      { y: 0.03, hw: 0.08, hd: 0.147, r: 0.066, cx: cx + 0.004, cz: 0.045, color: C.sole },
      { y: 0.0301, hw: 0.076, hd: 0.142, r: 0.064, cx: cx + 0.004, cz: 0.043, color: C.shoeLight },
      { y: 0.04, hw: 0.077, hd: 0.142, r: 0.064, cx: cx + 0.004, cz: 0.043, color: C.shoe },
      { y: 0.072, hw: 0.076, hd: 0.134, r: 0.064, cx: cx + 0.003, cz: 0.036, color: C.shoeLight },
      { y: 0.1, hw: 0.073, hd: 0.105, r: 0.06, cx: cx + 0.002, cz: 0.014, color: C.shoe },
      { y: 0.14, hw: 0.068, hd: 0.076, r: 0.056, cx, color: C.shoe },
    ], { seg: 3 }));
  }
  b.setTransform(null);

  // ================================================================ torso: black, four white plates and the belt
  const trunk = (y: number) => { b.boneA = BONE.spine; b.boneB = BONE.hips; b.weightB = 1 - smooth(y, 0.76, 0.86); };
  b.skin = (_x, y) => trunk(y);
  b.setColor(C.black);
  const W = (y: number) => lerp(0.158, 0.186, smooth(y, 0.86, 1.15)), D = (y: number) => lerp(0.108, 0.116, smooth(y, 0.86, 1.1));
  part(50, () => b.loft([0.74, 0.8, 0.88, 0.96, 1.04, 1.12, 1.19].map((y): Ring => ({ y, hw: W(y), hd: D(y), r: 0.07 }))
    .concat([{ y: 1.235, hw: 0.165, hd: 0.1, r: 0.07 }, { y: 1.262, hw: 0.11, hd: 0.08, r: 0.06 }]), { seg: 3 }));
  const plate = (y0: number, y1: number, out: number, flare = 0) => part(40, () => {
    const g = (y: number, o: number, color: THREE.Color): Ring => ({ y, hw: W(y) + o, hd: D(y) + o, r: 0.07 + o * 0.5, color });
    b.loft([g(y0, out + flare - 0.006, C.whiteShade), g(y0 + 0.007, out + flare, C.whiteShade), g(y0 + 0.02, out + flare * 0.7, C.white), g(y1 - 0.007, out, C.white), g(y1, out - 0.007, C.white)], { seg: 3 });
  });
  plate(1.105, 1.165, 0.013); plate(1.005, 1.06, 0.013); plate(0.918, 0.958, 0.016, 0.01); plate(0.836, 0.902, 0.014, 0.018);
  // the belt and its three gems
  b.setBone(BONE.hips);
  part(40, () => b.loft([
    { y: 0.752, hw: 0.186, hd: 0.136, r: 0.085, color: C.whiteShade }, { y: 0.76, hw: 0.193, hd: 0.143, r: 0.09, color: C.white },
    { y: 0.818, hw: 0.184, hd: 0.134, r: 0.085, color: C.white }, { y: 0.825, hw: 0.176, hd: 0.126, r: 0.08, color: C.whiteShade },
  ], { seg: 4 }));
  for (const x of [-0.115, 0, 0.115]) {
    const z = 0.139 - 0.07 * Math.max(0, Math.abs(x) - 0.095);
    part(60, () => knob([x, 0.789, z - 0.004], 0.024, C.bone));
    glow(b, 0.22, () => part(60, () => knob([x, 0.789, z + 0.009], 0.0175, C.gem)));
  }
  // ---- small buttons down his right side, and the chequered ring on the last plate
  b.setBone(BONE.spine);
  for (const y of [1.135, 1.078, 1.033, 0.982]) part(60, () => knob([-0.115, y, D(y) + (y === 1.135 || y === 1.033 ? 0.014 : 0.002)], 0.0115, C.violet, 1));
  part(30, () => textured((x, y, _z, out) => { tileUv(T.mark, x - 0.03, y - 0.868, out); }, () => {
    b.outline = 0; b.skin = (_x, y) => trunk(y);
    sheet(b, 1, 1, 0.004, (u, v, o) => o.set(0.03 + (u - 0.5) * 0.1, 0.868 + (v - 0.5) * 0.058, 0.1355 + 0.007 * (1 - v)));
    b.outline = 1; b.skin = null;
  }));

  // ================================================================ collar: high, black, edged in white, open in a V
  b.setBone(BONE.spine);
  part(50, () => b.loft([{ y: 1.225, hw: 0.092, hd: 0.082, r: 0.07, color: C.black }, { y: 1.3, hw: 0.086, hd: 0.078, r: 0.066, color: C.blackLight }], { seg: 3 }));
  part(40, () => {
    const at = (a: number, y: number, r: number, o: THREE.Vector3) => o.set(Math.sin(a) * 0.104 * r, y, Math.cos(a) * 0.092 * r);
    sheet(b, 16, 1, 0.008, (u, v, o) => { const a = lerp(0.3, Math.PI * 2 - 0.3, u), e = Math.min(u, 1 - u); at(a, v ? 1.302 + 0.022 * Math.exp(-e * 16) : 1.268 - 0.035 * Math.exp(-e * 14), v ? 1.05 : 1, o); }, undefined, (_u, v) => (v ? C.white : C.whiteShade));
  });
  for (const s of [1, -1]) part(40, () => sweep(b, [
    { at: [s * 0.085, 1.246, 0.09], a: 0.004, b: 0.011, color: C.white, ref: [0, 0, 1] }, { at: [-s * 0.03, 1.176, 0.126 + s * 0.002], a: 0.004, b: 0.011, color: C.whiteShade, ref: [0, 0, 1] },
  ], { sides: 4, box: true }));

  // ================================================================ the strap across the chest, and its round buckle
  {
    const loop: readonly (readonly [number, number, number])[] = [
      [0.165, 1.25, 0.0], [0.155, 1.236, 0.085], [0.128, 1.19, 0.143], [0.06, 1.1, 0.148], [-0.02, 1.0, 0.149], [-0.095, 0.905, 0.147], [-0.155, 0.835, 0.128], [-0.199, 0.79, 0.06],
      [-0.204, 0.78, 0], [-0.199, 0.79, -0.06], [-0.155, 0.835, -0.128], [-0.095, 0.905, -0.147], [-0.02, 1.0, -0.149], [0.06, 1.1, -0.148], [0.128, 1.19, -0.143], [0.155, 1.236, -0.085],
    ];
    b.skin = (_x, y) => trunk(y);
    part(35, () => sweep(b, loop.map(([x, y, z], i): SweepPoint => ({ at: [x, y, z], a: 0.006, b: 0.032, color: i % 2 ? C.strap : C.blackLight, ref: Math.abs(z) < 0.09 ? (y > 1 ? [0.4, 1, z * 4] : [-1, 0, z * 5]) : [0, 0, Math.sign(z)] })), { sides: 4, box: true, loop: true }));
    b.skin = null; b.setBone(BONE.spine);
    const c: P3 = [0.122, 1.182, 0.148];
    const disc = (r: number, z0: number, z1: number, color: THREE.Color) => sweep(b, [
      { at: [c[0], c[1], z0], a: r, b: r, color, ref: [0, 1, 0] }, { at: [c[0], c[1], z1 - 0.004], a: r, b: r, color, ref: [0, 1, 0] }, { at: [c[0], c[1], z1], a: r - 0.004, b: r - 0.004, color, ref: [0, 1, 0] },
    ], { sides: 14 });
    part(40, () => disc(0.046, c[2], c[2] + 0.016, C.whiteShade));
    b.outline = 0;
    part(40, () => disc(0.037, c[2] + 0.01, c[2] + 0.019, C.ink));
    part(40, () => disc(0.031, c[2] + 0.012, c[2] + 0.021, C.white));
    for (const a of [0, 0.75, -0.75]) part(40, () => sweep(b, [
      { at: [c[0], c[1] - 0.01, c[2] + 0.0215], a: 0.002, b: 0.0035, color: C.ink }, { at: [c[0] + Math.sin(a) * 0.024, c[1] - 0.01 + Math.cos(a) * 0.03, c[2] + 0.0215], a: 0.002, b: 0.0025, color: C.ink },
    ], { sides: 4, box: true }));
    b.outline = 1;
  }

  // ================================================================ arms: black sleeves with white chevrons, gloves, pointed shoulders
  for (const s of [1, -1]) {
    const armB = s > 0 ? BONE.armL : BONE.armR, foreB = s > 0 ? BONE.foreL : BONE.foreR, handB = s > 0 ? BONE.handL : BONE.handR;
    b.setTransform(s > 0 ? null : mirror);
    const cx = J.arm[0];
    b.skin = (_x, y) => {
      if (y > 0.93) { b.boneA = armB; b.boneB = foreB; b.weightB = 1 - smooth(y, 0.96, 1.06); }
      else { b.boneA = foreB; b.boneB = handB; b.weightB = 1 - smooth(y, 0.82, 0.855); }
    };
    part(55, () => textured((x, y, z, out) => { tileUv(T.sleeve, Math.abs(Math.atan2(Math.abs(x) - cx, z)) / Math.PI, y, out); }, () => {
      const rings: Ring[] = [];
      for (const [y, w] of [[0.855, 0.05], [0.8555, 0.072], [0.88, 0.071], [0.92, 0.064], [0.97, 0.057], [1.01, 0.055], [1.05, 0.057], [1.1, 0.06], [1.16, 0.062], [1.21, 0.056], [1.24, 0.038], [1.25, 0.015]]) {
        rings.push({ y, hw: w, hd: w * 1.04, r: w * 0.85, cx: cx - (y > 1.18 ? (y - 1.18) * 0.45 : 0) });
      }
      b.loft(rings, { seg: 3 });
    }));
    b.skin = null; b.setBone(handB);
    part(50, () => b.loft(boxRings(0.735, 0.872, 0.04, 0.046, 0.032, 0.026, 0.01, 2, cx, 0.004).map((g) => ({ ...g, color: C.glove })), { seg: 2 }));
    part(50, () => b.loft(boxRings(0.775, 0.838, 0.0165, 0.018, 0.015, 0.014, 0.014, 2, cx - 0.026, 0.045).map((g) => ({ ...g, color: C.blackLight })), { seg: 2 }));
    // ---- the shoulder piece: folded over the shoulder, long points outside
    b.skin = () => { b.boneA = BONE.spine; b.boneB = armB; b.weightB = 0.55; };
    part(35, () => sheet(b, 8, 2, 0.012, (u, v, o) => {
      const a = lerp(-1.15, 1.15, u), tip = [0.02, 0.055, 0.02, 0, 0.055, 0, 0.02, 0.055, 0.02][Math.round(u * 8)];
      const r = 0.112 + 0.012 * v, reach = v < 0.75 ? 0.118 + v * 0.18 : 0.255 + tip;
      o.set(reach + 0.035 * v * Math.cos(a), 1.158 + Math.cos(a) * r - 0.085 * v * v - (v > 0.75 ? tip * 0.55 : 0), Math.sin(a) * (r + 0.012));
    }, undefined, (_u, v) => (v > 0.75 ? C.whiteShade : C.white)));
    b.skin = null;
  }
  b.setTransform(null);

  // ================================================================ head: pale face, black mask, messy hair
  b.setBone(BONE.head);
  b.faceFlag = 1;
  part(50, () => {
    b.uvFn = (x, y, z, out) => { tileUv(T.face, x, y, out); b.texMix = z > 0.06 ? 1 : 0; b.faceFlag = b.texMix; };
    b.tint = (_x, _y, z, c) => { if (z <= 0.06) c.copy(C.hair); };
    b.setColor(WHITE);
    b.loft(boxRings(1.282, 1.62, 0.158, 0.142, 0.07, 0.05, 0.03, 3), { seg: 4, subX: 2 });
    b.uvFn = null; b.tint = null; b.texMix = 0;
  });
  b.faceFlag = 0;
  // ---- the mask: a fold down the middle, a small white star at its corner
  part(28, () => {
    b.warp = (p) => { if (p.z > 0) p.z += 0.03 * Math.max(0, 1 - Math.abs(p.x) / 0.1) * smooth(p.y, 1.27, 1.36); };
    b.loft([
      { y: 1.268, hw: 0.085, hd: 0.1, r: 0.05, color: C.bone }, { y: 1.3, hw: 0.135, hd: 0.14, r: 0.066, color: C.bone }, { y: 1.35, hw: 0.163, hd: 0.15, r: 0.074, color: C.black },
      { y: 1.408, hw: 0.166, hd: 0.151, r: 0.076, color: C.black }, { y: 1.418, hw: 0.166, hd: 0.151, r: 0.076, color: C.violet }, { y: 1.421, hw: 0.155, hd: 0.14, r: 0.07, color: C.bone },
    ], { seg: 4, subX: 4 });
    b.warp = null;
  });
  b.outline = 0;
  part(30, () => extrude(b, [0.074, 1.372, 0.084, 1.383, 0.088, 1.4, 0.093, 1.383, 0.104, 1.376, 0.093, 1.369, 0.089, 1.352, 0.084, 1.367], 0.157, 0.003, () => C.white));
  b.outline = 1;
  // ---- the skull cap under the locks
  part(60, () => {
    b.warp = (p) => { if (p.z > 0.02 && p.y < 1.6) p.z = 0.02; };
    b.tint = (_x, y, _z, c) => c.copy(C.hair).lerp(C.hairTip, 0.35 * smooth(y, 1.55, 1.74));
    b.loft([
      { y: 1.33, hw: 0.135, hd: 0.14, r: 0.08, cz: -0.022 }, { y: 1.4, hw: 0.172, hd: 0.155, r: 0.09, cz: -0.024 }, { y: 1.5, hw: 0.181, hd: 0.163, r: 0.095, cz: -0.02 },
      { y: 1.6, hw: 0.182, hd: 0.168, r: 0.098, cz: -0.012 }, { y: 1.67, hw: 0.168, hd: 0.156, r: 0.1, cz: -0.012 }, { y: 1.72, hw: 0.125, hd: 0.115, r: 0.09, cz: -0.014 }, { y: 1.742, hw: 0.05, hd: 0.046, r: 0.044, cz: -0.016 },
    ], { seg: 4 });
    b.warp = null; b.tint = null;
  });
  // ---- locks: [root, bend, tip, half width]
  const L: readonly (readonly [P3, P3, P3, number])[] = [
    // the fringe, swept over his right eye
    [[-0.13, 1.63, 0.13], [-0.16, 1.55, 0.21], [-0.128, 1.39, 0.17], 0.046], [[-0.08, 1.64, 0.15], [-0.09, 1.55, 0.225], [-0.072, 1.375, 0.185], 0.05], [[-0.03, 1.645, 0.155], [-0.02, 1.57, 0.23], [-0.018, 1.41, 0.182], 0.046],
    [[0.02, 1.645, 0.155], [0.04, 1.59, 0.225], [0.026, 1.485, 0.18], 0.036], [[0.07, 1.64, 0.15], [0.09, 1.6, 0.215], [0.1, 1.52, 0.17], 0.03], [[0.12, 1.63, 0.125], [0.165, 1.57, 0.165], [0.158, 1.44, 0.135], 0.036],
    // the sides
    [[-0.165, 1.62, 0.05], [-0.235, 1.53, 0.08], [-0.2, 1.35, 0.09], 0.046], [[-0.17, 1.6, -0.03], [-0.26, 1.5, -0.02], [-0.245, 1.38, 0.01], 0.048], [[-0.17, 1.52, 0.02], [-0.22, 1.4, 0.05], [-0.165, 1.27, 0.07], 0.042],
    [[0.165, 1.62, 0.05], [0.235, 1.53, 0.08], [0.2, 1.36, 0.095], 0.044], [[0.17, 1.6, -0.03], [0.26, 1.5, -0.02], [0.25, 1.39, 0.01], 0.048], [[0.17, 1.52, 0.02], [0.22, 1.4, 0.05], [0.17, 1.28, 0.075], 0.042],
    [[-0.17, 1.5, -0.08], [-0.24, 1.38, -0.09], [-0.19, 1.25, -0.06], 0.046], [[0.17, 1.5, -0.08], [0.24, 1.38, -0.09], [0.19, 1.26, -0.06], 0.046],
    // the back
    [[-0.11, 1.52, -0.16], [-0.15, 1.38, -0.25], [-0.13, 1.23, -0.18], 0.052], [[-0.035, 1.52, -0.17], [-0.05, 1.37, -0.27], [-0.04, 1.2, -0.19], 0.054], [[0.04, 1.52, -0.17], [0.05, 1.38, -0.27], [0.055, 1.22, -0.2], 0.054], [[0.115, 1.52, -0.16], [0.155, 1.38, -0.25], [0.135, 1.24, -0.18], 0.052],
    [[-0.08, 1.64, -0.15], [-0.14, 1.55, -0.26], [-0.16, 1.41, -0.24], 0.05], [[0.0, 1.65, -0.16], [0.0, 1.55, -0.28], [0.01, 1.4, -0.26], 0.052], [[0.085, 1.64, -0.15], [0.14, 1.55, -0.26], [0.17, 1.42, -0.24], 0.05],
    // a few on top, inside the crown
    [[-0.06, 1.7, 0.02], [-0.1, 1.79, 0.03], [-0.16, 1.8, -0.02], 0.04], [[0.05, 1.71, 0.0], [0.09, 1.8, -0.02], [0.15, 1.81, -0.05], 0.04], [[0.0, 1.71, -0.05], [-0.02, 1.8, -0.09], [-0.06, 1.8, -0.17], 0.042],
  ];
  for (const [p0, p1, p2, w] of L) part(70, () => lock(b, p0, p1, p2, w, 0.42, C.hair, C.hairTip, { ref: [p1[0], 0, p1[2] || 0.01] }));

  // ================================================================ the crown: white, pointed, a gem in front, two black horns
  part(34, () => {
    const N = 24;
    sheet(b, N, 2, 0.014, (u, v, o) => {
      const a = lerp(-2.35, 2.35, u), i = Math.round(u * N), e = Math.abs(a);
      // teeth hanging at the front and the sides, the last one flaring out like the brim of a helmet
      const side = Math.exp(-((e - 1.567) ** 2) * 9);
      const down = i % 4 === 0 ? 0.078 : i % 2 === 0 ? 0.012 : 0.04, wide = 1 + (1 - v) * (0.13 + (i % 4 === 0 ? 0.3 : 0.12) * side);
      const y = v === 1 ? 1.712 + 0.02 * Math.exp(-e * e * 6) : v > 0 ? 1.678 : 1.655 - down * (1 + 0.35 * side);
      o.set(Math.sin(a) * 0.196 * wide, y, Math.cos(a) * 0.184 * wide - 0.012);
    }, undefined, (u, v, front) => (!front || v === 0 ? C.whiteShade : Math.round(u * N) % 4 === 2 ? C.lilac : C.white));
  });
  part(50, () => b.loft([{ y: 1.655, hw: 0.187, hd: 0.175, r: 0.16, cz: -0.012, color: C.bone }, { y: 1.704, hw: 0.183, hd: 0.171, r: 0.158, cz: -0.012, color: C.bone }], { seg: 4, capTop: false, capBottom: false }));
  {
    const g = (rx: number, ry: number, z0: number, z1: number, color: THREE.Color, edge = 0.006) => sweep(b, [
      { at: [0, 1.708, z0], a: ry, b: rx, color, ref: [0, 1, 0] }, { at: [0, 1.708, z1 - edge], a: ry, b: rx, color, ref: [0, 1, 0] }, { at: [0, 1.708, z1], a: ry - edge, b: rx - edge, color, ref: [0, 1, 0] },
    ], { sides: 14 });
    part(45, () => g(0.049, 0.06, 0.15, 0.192, C.white));
    b.outline = 0;
    part(45, () => g(0.037, 0.047, 0.18, 0.196, C.ink, 0.002));
    glow(b, 0.5, () => {
      part(60, () => sweep(b, [[0.18, 1], [0.2, 0.96], [0.212, 0.7], [0.218, 0.3]].map(([z, k]): SweepPoint => ({ at: [0, 1.708, z], a: 0.04 * k, b: 0.03 * k, color: k < 0.8 ? C.gemLight : C.gem, ref: [0, 1, 0] })), { sides: 12 }));
    });
    b.outline = 1;
  }
  // the horns, traced on the drawing (his left one), leaning back a little
  {
    const horn = px([628, 268, 655, 240, 688, 243, 692, 218, 738, 209, 745, 184, 802, 138, 768, 190, 749, 230, 754, 249, 731, 250, 714, 287, 690, 296, 664, 285, 634, 292], 610, 268, 0.00235, 0, 1.712);
    for (const s of [1, -1]) {
      b.setTransform((s > 0 ? new THREE.Matrix4() : mirror.clone()).multiply(new THREE.Matrix4().makeTranslation(0, 1.7, 0.1)).multiply(new THREE.Matrix4().makeRotationY(0.42)).multiply(new THREE.Matrix4().makeRotationX(-0.12)).multiply(new THREE.Matrix4().makeTranslation(0, -1.7, 0)));
      part(30, () => extrude(b, rounded(horn), 0.03, (x) => lerp(0.028, 0.005, smooth(x, 0.05, 0.42)), (x, y) => _c.copy(C.blade).lerp(C.bladeEdge, y - 1.66 < 0.55 * x ? 0.45 : 0)));
    }
    b.setTransform(null);
  }

  // ================================================================ the wings (spread flat in the bind pose; index.ts folds them)
  for (const s of [1, -1]) {
    const base = s > 0 ? X.wingL : X.wingR, arm = base + 1, f0 = base + 2;
    const [bx, by, bz] = J.wing, [wx, wy] = WING.wrist, [kx, ky] = WING.corner;
    b.setTransform(s > 0 ? null : mirror);
    // ---- membrane: five panels (between the fingers, then down to the body), scalloped edge
    const PANELS = 4, SEG = 8;
    const at = (u: number, v: number, o: THREE.Vector3) => {
      const g = u * PANELS, i = Math.min(PANELS - 1, Math.floor(g + 1e-6)), t = g - i;
      const scallop = 1 - (i < 3 ? 0.085 : 0.07) * Math.abs(Math.sin(t * Math.PI * 2)) * (0.3 + 0.7 * v) * v, w = Math.max(0.03, v * scallop);
      const a = WING.tips[i], ax = wx + (a[0] - wx) * w, ay = wy + (a[1] - wy) * w;
      let cx: number, cy: number;
      if (i < 3) { const c = WING.tips[i + 1]; cx = wx + (c[0] - wx) * w; cy = wy + (c[1] - wy) * w; }
      else if (w < 0.55) { const k = w / 0.55; cx = wx * (1 - k); cy = wy * (1 - k); }
      else { const k = (w - 0.55) / 0.45; cx = kx * k; cy = ky * k; }
      o.set(bx + ax + (cx - ax) * t, by + ay + (cy - ay) * t, bz - 0.055 * Math.sin(Math.PI * t) * w);
    };
    const skinAt = (u: number, v: number) => {
      const g = u * PANELS, i = Math.min(PANELS - 1, Math.floor(g + 1e-6)), t = g - i;
      b.boneA = f0 + i; b.boneB = i < 3 ? f0 + i + 1 : v < 0.55 ? arm : base; b.weightB = t;
    };
    b.outline = 0.6;
    part(70, () => textured((x, y, _z, out) => { tileUv(T.wing, Math.abs(x) - bx, y - by, out); }, () => sheet(b, PANELS * SEG, 7, 0.01, (u, v, o) => at(1 - u, v, o), (u, v) => skinAt(1 - u, v))));
    b.outline = 1;
    // ---- the arm: a thick black bone with barbs, and the claw at the wrist
    b.setBone(base); part(60, () => knob([bx, by, bz], 0.045, C.bone));
    b.setBone(arm);
    const on = (t: number, dy = 0, dz = 0): P3 => [bx + wx * t - wy * dy * 1.2, by + wy * t + wx * dy * 1.2, bz + dz];
    part(55, () => sweep(b, [0, 0.12, 0.3, 0.48, 0.66, 0.84, 1].map((t, i): SweepPoint => ({ at: on(t, 0.05 * Math.sin(t * Math.PI)), a: 0.028 - 0.006 * t, b: (i % 2 ? 0.043 : 0.034) - 0.006 * t, color: i % 2 ? C.blackLight : C.bone })), { sides: 7 }));
    for (const t of [0.22, 0.46, 0.7]) part(50, () => lock(b, on(t, 0.04), on(t + 0.05, 0.11), on(t + 0.13, 0.11), 0.026, 0.7, C.bone, C.bladeEdge, { n: 3 }));
    part(50, () => lock(b, [bx + wx - 0.03, by + wy - 0.02, bz], [bx + wx + 0.05, by + wy + 0.13, bz], [bx + wx - 0.075, by + wy + 0.2, bz], 0.042, 0.65, C.bone, C.bladeEdge, { n: 5, sides: 6 }));
    part(50, () => lock(b, [bx + wx, by + wy, bz], [bx + wx + 0.06, by + wy + 0.05, bz], [bx + wx + 0.13, by + wy + 0.03, bz], 0.028, 0.7, C.bone, C.bladeEdge, { n: 3 }));
    // ---- the fingers
    for (let i = 0; i < 4; i++) {
      b.setBone(f0 + i);
      const [tx, ty] = WING.tips[i], P = (t: number, w: number, color: THREE.Color): SweepPoint => ({ at: [bx + wx + (tx - wx) * t, by + wy + (ty - wy) * t, bz], a: w, b: w, color });
      b.outline = 0.5;
      part(70, () => sweep(b, [P(0, 0.021, C.bone), P(0.35, 0.014, C.blackLight), P(0.75, 0.0095, C.bone), P(1.045, 0.002, C.bone)], { sides: 5 }));
      b.outline = 1;
    }
  }
  b.setTransform(null);

  // ================================================================ the scythe across the back: striped handle, two crescent blades
  b.setBone(X.scythe);
  {
    const k = 0.00168, X0 = 625, Y0 = 560, X1 = 0.0, Y1 = 1.17;
    const at = (x: number, y: number, z: number): P3 => { const p = px([x, y], X0, Y0, k, X1, Y1); return [p[0], p[1], z]; };
    const from = at(505, 662, -0.215), to = at(905, 318, -0.215), pts: SweepPoint[] = [];
    const n = 16;
    for (let i = 0; i < n; i++) for (const t of [i / n, (i + 1) / n]) pts.push({ at: [lerp(from[0], to[0], t), lerp(from[1], to[1], t), -0.215], a: 0.016, b: 0.019, color: i % 2 ? C.white : C.bone });
    part(40, () => sweep(b, pts, { sides: 6 }));
    // the cutting edge = every point near the inner outline
    const near = (inner: readonly number[], x: number, y: number) => { for (let i = 0; i < inner.length; i += 2) if (Math.hypot(inner[i] - x, inner[i + 1] - y) < 0.022) return true; return false; };
    const big = [955, 138, 1010, 172, 1062, 218, 1100, 290, 1122, 380, 1118, 480, 1090, 580, 1040, 660, 970, 725, 880, 763, 765, 775], bigIn = [860, 744, 940, 688, 998, 610, 1034, 520, 1044, 430, 1030, 340, 990, 278, 940, 247, 890, 250, 858, 266, 944, 168];
    const small = [803, 262, 860, 262, 920, 285, 970, 335, 1000, 410, 1003, 480, 982, 548], smallIn = [972, 500, 956, 440, 928, 390, 885, 354, 848, 342, 815, 350, 787, 374, 808, 312];
    for (const [o, i, z, th] of [[big, bigIn, -0.25, 0.017], [small, smallIn, -0.205, 0.015]] as const) {
      const edge = px(o, X0, Y0, k, X1, Y1), inner = rounded(px(i, X0, Y0, k, X1, Y1));
      part(25, () => extrude(b, rounded([...edge, ...px(i, X0, Y0, k, X1, Y1)]), z, (x, y) => (near(inner, x, y) ? th * 0.35 : th), (x, y) => (near(inner, x, y) ? C.bladeEdge : C.blade)));
    }
  }

  // ================================================================ the tail: black and white rings, a point
  {
    const curve = new THREE.CatmullRomCurve3(TAIL.map((p) => new THREE.Vector3(...p))), n = 26, pts: SweepPoint[] = [], where: number[] = [];
    const add = (t: number, color: THREE.Color) => {
      const p = curve.getPoint(t), r = t < 0.12 ? lerp(0.05, 0.066, t / 0.12) : lerp(0.066, 0.079, smooth(t, 0.12, 0.45)) * Math.pow(Math.max(0, 1 - smooth(t, 0.55, 1.06)), 0.8);
      pts.push({ at: [p.x, p.y, p.z], a: Math.max(0.003, r), b: Math.max(0.003, r), color }); where.push(t * TAIL_BONES);
    };
    const bands = [0, 0.12, 0.215, 0.33, 0.43, 0.55, 0.66, 0.76, 0.85, 1.0001];
    for (let k = 0; k + 1 < bands.length; k++) {
      const inside = [bands[k]]; for (let i = 1; i < n; i++) if (i / n > bands[k] + 0.012 && i / n < bands[k + 1] - 0.012) inside.push(i / n);
      inside.push(Math.min(1, bands[k + 1]));
      for (const t of inside) add(t, k % 2 ? C.white : t > 0.85 ? C.blackLight : C.black);
    }
    const setTail = (g: number) => {
      const i = Math.min(TAIL_BONES - 1, Math.floor(g)), t = g - i;
      // blended around each joint, so the bends stay round
      if (t < 0.5) { b.boneA = X.tail + i; b.boneB = i ? X.tail + i - 1 : BONE.hips; b.weightB = 0.5 - t; } else { b.boneA = X.tail + i; b.boneB = X.tail + Math.min(TAIL_BONES - 1, i + 1); b.weightB = t - 0.5; }
    };
    part(60, () => sweep(b, pts, { sides: 9, ref: [0, 0, 1], pre: (i) => setTail(where[i]) }));
  }

  // ================================================================ the sword, upright in the right fist
  b.setBone(PROP_R);
  {
    const x = -J.palm[0], y = J.palm[1], z = J.palm[2];
    b.setTransform(new THREE.Matrix4().makeTranslation(x, y, z));
    const grip: SweepPoint[] = [];
    for (let i = 0; i < 9; i++) for (const t of [i, i + 0.72]) grip.push({ at: [0, -0.15 + t * 0.03, 0], a: 0.016 + (t === i ? 0.002 : 0), b: 0.017 + (t === i ? 0.002 : 0), color: t === i ? C.blackLight : C.bone });
    part(40, () => sweep(b, grip, { sides: 6 }));
    part(35, () => b.loft([{ y: -0.2, hw: 0.004, hd: 0.004, r: 0.002, color: C.whiteShade }, { y: -0.165, hw: 0.034, hd: 0.02, r: 0.006, color: C.white }, { y: -0.148, hw: 0.026, hd: 0.017, r: 0.006, color: C.whiteShade }], { seg: 1 }));
    const M = b.xform!.clone();
    const zig = (hw: number, y0: number, y1: number, cx = 0) => (wx: number, wy: number, _z: number, out: THREE.Vector2) => { _v.set(wx, wy, 0).applyMatrix4(_mi.copy(M).invert()); tileUv(T.zig, (_v.x - cx + hw) / (2 * hw), (_v.y - y0) / (y1 - y0), out); };
    part(35, () => textured(zig(0.155, 0.125, 0.18), () => b.loft(boxRings(0.125, 0.18, 0.155, 0.03, 0.006, 0.004, 0.004, 1), { seg: 1 })));
    part(25, () => textured((wx, wy, _z, out) => { tileUv(T.blade, wx - x, wy - y - 0.18, out); }, () => {
      const g = (h: number, w: number, d: number): Ring => ({ y: 0.18 + h, hw: w, hd: d, r: 0.003 });
      b.loft([g(-0.004, 0.056, 0.013), g(0.4, 0.06, 0.013), g(0.72, 0.063, 0.012), g(0.79, 0.063, 0.011), g(0.9, 0.003, 0.004)], { seg: 1 });
    }));
    b.setTransform(null);
  }

  // ================================================================ the tray on the left palm, and the smiling sun-wheel
  b.setBone(PROP_L);
  {
    const cx = WHEEL[0], y0 = J.palm[1] + 0.05, cz = WHEEL[2], hw = 0.155;
    part(35, () => textured((x, y, _z, out) => { tileUv(T.zig, (x - cx + hw) / (2 * hw), (y - y0) / 0.044, out); }, () => b.loft(boxRings(y0, y0 + 0.044, hw, 0.072, 0.008, 0.005, 0.005, 1, cx, cz), { seg: 1 })));
    // a white post with its ball (the stop of the wheel), and two feet
    part(40, () => sweep(b, [{ at: [cx - 0.125, y0 + 0.04, cz], a: 0.009, b: 0.009, color: C.white }, { at: [cx - 0.125, y0 + 0.17, cz], a: 0.009, b: 0.009, color: C.white }], { sides: 5 }));
    part(60, () => knob([cx - 0.125, y0 + 0.185, cz], 0.017, C.white, 2));
    for (const s of [1, -1]) {
      part(40, () => sweep(b, [{ at: [cx + s * 0.03, WHEEL[1], cz - 0.012], a: 0.008, b: 0.011, color: C.blackLight }, { at: [cx + s * 0.075, y0 + 0.055, cz - 0.012], a: 0.008, b: 0.011, color: C.bone }], { sides: 5 }));
      part(60, () => knob([cx + s * 0.078, y0 + 0.058, cz], 0.018, C.white, 2));
    }
    // the face looks at us; only its spokes turn
    const disc = (r: number, z0: number, z1: number, color?: THREE.Color) => sweep(b, [
      { at: [cx, WHEEL[1], z0], a: r, b: r, color, ref: [0, 1, 0] }, { at: [cx, WHEEL[1], z1 - 0.005], a: r, b: r, color, ref: [0, 1, 0] }, { at: [cx, WHEEL[1], z1], a: r - 0.006, b: r - 0.006, color, ref: [0, 1, 0] },
    ], { sides: 16 });
    part(40, () => disc(0.073, cz - 0.012, cz + 0.02, C.bone));
    part(40, () => textured((x, y, z, out) => { if (z > cz) tileUv(T.sun, (x - cx) / 0.064, (y - WHEEL[1]) / 0.064, out); else tileUv(T.sun, 0, 0.8, out); }, () => disc(0.063, cz + 0.004, cz + 0.029)));
    b.setBone(X.wheel);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8, p = (r: number): P3 => [cx + Math.sin(a) * r, WHEEL[1] + Math.cos(a) * r, cz - 0.002];
      part(50, () => sweep(b, [{ at: p(0.06), a: 0.007, b: 0.007, color: C.bone }, { at: p(0.112), a: 0.007, b: 0.007, color: i % 2 ? C.white : C.blackLight }], { sides: 5 }));
      part(60, () => knob(p(0.12), 0.0155, i % 2 ? C.white : C.whiteShade, 1));
    }
  }
  return b.build();
}

const _c = new THREE.Color();
const _v = new THREE.Vector3();
const _mi = new THREE.Matrix4();
