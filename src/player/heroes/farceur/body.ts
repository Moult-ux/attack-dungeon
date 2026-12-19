/**
 * The body of « Le Farceur », modelled in code from the drawing: one tall block — the face on top, the bare torso
 * below, same width, a line at the chin — thin square arms, black trousers, big black boots, a red knitted beanie
 * with a white pompom, smoke rising from the dark half of the face, and a Christmas present that appears in his
 * hand when he holds it out.
 *
 * It shares Le Fidèle's skeleton layout (`BONE`, the same 18 bones and the same legs), so Le Fidèle's hand-made
 * animation (fidele/anim.ts) drives it unchanged. The bones keep their names but some change job:
 *   fingerL  the present (the animation scales it from nothing to full size when he holds his arm out)
 *   tailA    the pompom (bobs)          tailB  the smoke (sways)    — index.ts animates both.
 *
 * Proportions measured on the drawing (1 px ≈ 1.05 mm): boots 0.29 m, trousers to 0.71 m, torso to 1.26 m, face to
 * 1.58 m, beanie to 1.88 m, pompom to 1.98 m; the block is 0.33 m wide. Hero frame: origin at the feet, +Z forward,
 * +X = the character's left (the dark half of the face).
 */
import * as THREE from 'three/webgpu';
import { MeshBuilder, boxRings, type BuiltGeometry, type Ring } from '../fidele/build';
import { BONE, BONE_COUNT } from '../fidele/body';
import { HEAD, KNIT, PALETTE, TORSO, faceUv, knitUv, torsoUv } from './face';

export { BONE, BONE_COUNT };

// ---- joints (metres, hero frame, left side; the right side is mirrored). Legs: the same as Le Fidèle's (the
//      shared animation computes its crouch from them).
export const J = {
  hips: [0, 0.72, 0], spine: [0, 0.78, 0], head: [0, 1.265, 0],
  arm: [0.21, 1.2, 0], fore: [0.21, 1.01, 0], hand: [0.21, 0.835, 0], finger: [0.21, 0.76, 0.03],
  leg: [0.105, 0.7, 0], shin: [0.12, 0.43, 0], foot: [0.135, 0.085, -0.005],
  pompom: [0.03, 1.87, -0.01], smoke: [0.15, 1.45, 0.07],
  palm: [0.21, 0.78, 0.004], headCentre: [0, 1.43, 0.02], sole: [0.135, 0.0, 0.03],
} as const;

/** [parent, x, y, z] per bone, in BONE order. */
export const BONE_DEFS: readonly (readonly [number, number, number, number])[] = [
  [-1, ...J.hips], [BONE.hips, ...J.spine], [BONE.spine, ...J.head],
  [BONE.spine, ...J.arm], [BONE.armL, ...J.fore], [BONE.foreL, ...J.hand], [BONE.handL, ...J.finger],
  [BONE.spine, -J.arm[0], J.arm[1], J.arm[2]], [BONE.armR, -J.fore[0], J.fore[1], J.fore[2]], [BONE.foreR, -J.hand[0], J.hand[1], J.hand[2]],
  [BONE.hips, ...J.leg], [BONE.legL, ...J.shin], [BONE.shinL, ...J.foot],
  [BONE.hips, -J.leg[0], J.leg[1], J.leg[2]], [BONE.legR, -J.shin[0], J.shin[1], J.shin[2]], [BONE.shinR, -J.foot[0], J.foot[1], J.foot[2]],
  [BONE.head, ...J.pompom], [BONE.head, ...J.smoke],
];

const col = (hex: string | number, k = 1) => new THREE.Color(hex).multiplyScalar(k);
const C = {
  skin: col(PALETTE.skin), skinShade: col(PALETTE.skinShade), ink: col(PALETTE.ink),
  trousers: col('#2c2e3b'), trousersLight: col('#383b4b'), belt: col('#24252f'),
  boot: col('#2a2c38'), bootLight: col('#3d4052'), sole: col('#1f2029'), soleDark: col('#191a22'),
  pompom: col('#f4f2ee'), pompomShade: col('#c9c6cf'),
  smoke: col('#8e8b96'), smokeLight: col('#d2d0d8'),
  gift: col('#d4322b'), giftDark: col('#a82520'), gold: col('#e8b43a'), goldDark: col('#c48d22'),
};

const smooth = THREE.MathUtils.smoothstep;
const lerp = THREE.MathUtils.lerp;
const WHITE = new THREE.Color(1, 1, 1);
const _c = new THREE.Color();

/** Width / depth of the block (head and torso). */
const BW = 0.163, BD = 0.126;

export function buildBody(): BuiltGeometry {
  const b = new MeshBuilder();
  const M = new THREE.Matrix4();

  // ================================================================ trousers: waistband over the bottom of the torso
  b.begin(); b.setBone(BONE.hips); b.setColor(C.trousers);
  b.loft(boxRings(0.6, 0.728, BW + 0.004, BD + 0.004, 0.034, 0.03, 0.008), { seg: 3 });
  b.end(50);
  // an ink line along the top of the waistband (an inside contour the hull cannot draw)
  b.begin(); b.setColor(C.ink); b.outline = 0;
  b.loft([
    { y: 0.722, hw: BW + 0.0055, hd: BD + 0.0055, r: 0.035 },
    { y: 0.73, hw: BW + 0.0055, hd: BD + 0.0055, r: 0.035 },
  ], { seg: 3, capBottom: false, capTop: false });
  b.end(80);
  b.outline = 1;

  // ================================================================ legs: straight black trousers, big boots
  for (const s of [1, -1]) {
    const legB = s > 0 ? BONE.legL : BONE.legR, shinB = s > 0 ? BONE.shinL : BONE.shinR, footB = s > 0 ? BONE.footL : BONE.footR;
    b.setTransform(s > 0 ? null : M.clone().makeScale(-1, 1, 1));
    const cx = J.foot[0];
    const xAt = (y: number) => lerp(0.126, 0.098, THREE.MathUtils.clamp((y - 0.27) / 0.45, 0, 1));

    b.begin();
    b.skin = (_x, y) => { b.boneA = legB; b.boneB = shinB; b.weightB = 1 - smooth(y, 0.375, 0.5); };
    {
      const rings: Ring[] = [];
      for (const y of [0.26, 0.33, 0.39, 0.43, 0.47, 0.53, 0.62, 0.7]) {
        rings.push({ y, hw: 0.064, hd: 0.07, r: 0.04, cx: xAt(y), color: y > 0.4 && y < 0.5 ? C.trousersLight : C.trousers });
      }
      b.loft(rings, { seg: 3, capBottom: false, capTop: false });
    }
    b.end(60);
    b.skin = null;

    // ---- boot shaft (on the shin), with a lighter rim at the top
    b.begin(); b.setBone(shinB);
    b.loft([
      { y: 0.09, hw: 0.07, hd: 0.075, r: 0.058, cx, cz: -0.004, color: C.boot },
      { y: 0.2, hw: 0.074, hd: 0.078, r: 0.06, cx, cz: -0.004, color: C.boot },
      { y: 0.28, hw: 0.077, hd: 0.081, r: 0.062, cx: cx - 0.004, cz: -0.004, color: C.bootLight },
      { y: 0.3, hw: 0.077, hd: 0.081, r: 0.062, cx: cx - 0.004, cz: -0.004, color: C.bootLight },
      { y: 0.301, hw: 0.068, hd: 0.072, r: 0.054, cx: cx - 0.004, cz: -0.004, color: C.sole },
    ], { seg: 3, capBottom: false });
    b.end(60);
    // ---- the foot: thick sole, rounded toe
    b.begin(); b.setBone(footB);
    b.loft([
      { y: 0.0, hw: 0.068, hd: 0.13, r: 0.06, cx: cx + 0.004, cz: 0.04, color: C.soleDark },
      { y: 0.006, hw: 0.078, hd: 0.142, r: 0.07, cx: cx + 0.004, cz: 0.04, color: C.sole },
      { y: 0.032, hw: 0.078, hd: 0.142, r: 0.07, cx: cx + 0.004, cz: 0.04, color: C.sole },
      { y: 0.0321, hw: 0.075, hd: 0.138, r: 0.068, cx: cx + 0.004, cz: 0.038, color: C.boot },
      { y: 0.075, hw: 0.075, hd: 0.134, r: 0.068, cx: cx + 0.003, cz: 0.034, color: C.bootLight },
      { y: 0.108, hw: 0.072, hd: 0.11, r: 0.064, cx: cx + 0.002, cz: 0.018, color: C.boot },
      { y: 0.14, hw: 0.07, hd: 0.08, r: 0.06, cx, cz: -0.004, color: C.boot },
    ], { seg: 3 });
    b.end(50);
  }
  b.setTransform(null);

  // ================================================================ torso: the lower part of the block, bare
  // (the front is textured over white; the bottom follows the hips so it never pokes out of the waistband)
  b.begin(); b.setColor(WHITE);
  b.skin = (_x, y) => { b.boneA = BONE.spine; b.boneB = BONE.hips; b.weightB = 1 - smooth(y, 0.74, 0.82); };
  b.uvFn = (x, y, z, out) => { torsoUv(x, y, out); b.texMix = z > 0.07 ? 1 : 0; };
  b.tint = (_x, _y, z, c) => { if (z <= 0.07) c.copy(C.skin); };
  b.loft(boxRings(TORSO.y0, 1.258, BW, BD, 0.034, 0, 0.01, 2), { seg: 4, subX: 2 });
  b.end(50);
  b.uvFn = null; b.tint = null; b.texMix = 0; b.skin = null; b.setBone(BONE.spine);
  // the chin line, where the face sits on the torso
  b.begin(); b.setColor(C.ink); b.outline = 0;
  b.loft([
    { y: 1.249, hw: BW + 0.0015, hd: BD + 0.0015, r: 0.035 },
    { y: 1.259, hw: BW + 0.0015, hd: BD + 0.0015, r: 0.035 },
  ], { seg: 4, capBottom: false, capTop: false });
  b.end(80);
  b.outline = 1;

  // ================================================================ head: the upper part of the block, the face in front
  b.begin(); b.setBone(BONE.head); b.setColor(WHITE);
  b.uvFn = (x, y, z, out) => { faceUv(x, y, out); b.texMix = z > 0.07 ? 1 : 0; b.faceFlag = b.texMix; };
  b.tint = (_x, _y, z, c) => { if (z <= 0.07) c.copy(C.skin); };
  b.loft(boxRings(HEAD.y0, 1.62, BW, BD, 0.034, 0.008, 0.03, 3), { seg: 4, subX: 2 });
  b.end(50);
  b.uvFn = null; b.tint = null; b.texMix = 0; b.faceFlag = 0;

  // ================================================================ beanie: ribbed cuff, then the crown leaning to his left
  b.begin(); b.setBone(BONE.head); b.setColor(WHITE); b.texMix = 1;
  b.uvFn = (x, y, z, out) => { knitUv(Math.abs(Math.atan2(x - 0.02 * smooth(y, 1.7, 1.88), z)) / Math.PI, y, out); };
  {
    const rings: Ring[] = [
      { y: KNIT.y0 - 0.004, hw: BW + 0.004, hd: BD + 0.004, r: 0.05 },
      { y: KNIT.y0 + 0.004, hw: BW + 0.014, hd: BD + 0.015, r: 0.058 },
      { y: 1.69, hw: BW + 0.016, hd: BD + 0.017, r: 0.06 },
      { y: KNIT.fold, hw: BW + 0.012, hd: BD + 0.013, r: 0.06 },
      { y: KNIT.fold + 0.003, hw: BW + 0.006, hd: BD + 0.007, r: 0.06 },
      { y: 1.76, hw: BW + 0.002, hd: BD + 0.002, r: 0.064, cx: 0.004 },
      { y: 1.81, hw: BW - 0.014, hd: BD - 0.012, r: 0.066, cx: 0.012 },
      { y: 1.845, hw: BW - 0.04, hd: BD - 0.034, r: 0.07, cx: 0.02 },
      { y: 1.868, hw: BW - 0.075, hd: BD - 0.062, r: 0.07, cx: 0.026 },
      { y: 1.882, hw: 0.04, hd: 0.034, r: 0.034, cx: 0.03 },
    ];
    b.loft(rings, { seg: 4, subX: 2, subZ: 2 });
  }
  b.end(40);
  b.uvFn = null; b.texMix = 0;

  // ---- pompom: a lumpy white ball (on its own bone: it bobs)
  b.begin(); b.setBone(BONE.tailA);
  {
    const cx = 0.052, cy = 1.918, cz = -0.012, R = 0.064;
    b.warp = (p) => {
      const dx = p.x - cx, dy = p.y - cy, dz = p.z - cz, d = Math.hypot(dx, dy, dz) || 1;
      const lump = 1 + 0.09 * Math.sin(dx * 140 + dy * 60) * Math.sin(dz * 130 - dy * 90);
      p.set(cx + (dx / d) * R * lump, cy + (dy / d) * R * lump, cz + (dz / d) * R * lump);
    };
    b.tint = (_x, y, _z, c) => c.copy(C.pompomShade).lerp(C.pompom, smooth(y, cy - R, cy + R * 0.3));
    b.loft(boxRings(cy - R, cy + R, R, R, R, R, R, 5, cx, cz), { seg: 4 });
    b.warp = null; b.tint = null;
  }
  b.end(70);

  // ================================================================ smoke: three trails of round puffs rising from the dark half
  b.begin(); b.setBone(BONE.tailB); b.outline = 0;
  for (const [x0, y0, z0, phase] of [[0.172, 1.47, 0.075, 0], [0.19, 1.53, 0.02, 2.1], [0.168, 1.6, 0.11, 4.2]] as const) {
    for (let i = 0; i < 5; i++) {
      const t = i / 4, R = 0.036 * (1 - 0.5 * t);
      const x = x0 + 0.075 * t + 0.02 * Math.sin(t * 6 + phase), y = y0 + 0.28 * t * (1 - 0.25 * (phase / 4.2)), z = z0 - 0.03 * t;
      b.setColor(_c.copy(C.smoke).lerp(C.smokeLight, 0.25 + 0.75 * t));
      b.loft(boxRings(y - R, y + R, R, R, R, R, R, 3, x, z), { seg: 3 });
    }
  }
  b.end(80);
  b.outline = 1;

  // ================================================================ arms: thin square sticks of skin
  for (const s of [1, -1]) {
    const armB = s > 0 ? BONE.armL : BONE.armR, foreB = s > 0 ? BONE.foreL : BONE.foreR, handB = s > 0 ? BONE.handL : BONE.handR;
    b.setTransform(s > 0 ? null : M.clone().makeScale(-1, 1, 1));
    const cx = J.arm[0];
    b.begin(); b.setColor(C.skin);
    b.skin = (_x, y) => {
      if (y > 0.93) { b.boneA = armB; b.boneB = foreB; b.weightB = 1 - smooth(y, 0.97, 1.05); }
      else { b.boneA = foreB; b.boneB = handB; b.weightB = 1 - smooth(y, 0.8, 0.87); }
    };
    {
      const rings: Ring[] = [];
      const hw = 0.041, hd = 0.045, r = 0.024;
      const yBot = 0.722, rb = 0.022;
      for (let k = 0; k < 3; k++) { const a = (k / 3) * Math.PI / 2, inset = rb * (1 - Math.sin(a)); rings.push({ y: yBot + rb * (1 - Math.cos(a)), hw: hw - inset, hd: hd - inset, r: Math.max(r - inset, 0.004), cx }); }
      for (const y of [yBot + rb, 0.8, 0.835, 0.87, 0.93, 0.975, 1.01, 1.05, 1.1, 1.17, 1.215]) rings.push({ y, hw, hd, r, cx, color: y > 1.1 ? C.skin : undefined });
      const yTop = 1.258, rt = 0.036;
      for (let k = 1; k <= 3; k++) { const a = (k / 3) * Math.PI / 2, inset = rt * (1 - Math.cos(a)); rings.push({ y: yTop - rt * (1 - Math.sin(a)), hw: hw - inset * 0.6, hd: hd - inset * 0.6, r: Math.max(r - inset * 0.4, 0.006), cx: cx - inset * 0.4 }); }
      b.loft(rings, { seg: 2 });
    }
    b.end(50);
    b.skin = null;
  }
  b.setTransform(null);

  // ================================================================ the present (on fingerL: hidden until he holds it out)
  // Built upright along local +Y, then turned so that its top faces +Z in the bind pose: with the arm raised to the
  // side and the wrist turned (the animation's "pointing" pose) that face looks at the sky.
  {
    const S = 0.095;
    b.begin(); b.setBone(BONE.fingerL);
    b.setTransform(M.clone().makeTranslation(J.palm[0] + 0.004, J.palm[1] - 0.012, J.palm[2] + 0.052 + S)
      .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2))
      .multiply(new THREE.Matrix4().makeRotationY(0.35)));
    b.setColor(C.gift);
    b.loft(boxRings(-S, S, S, S, 0.012, 0.01, 0.01, 2), { seg: 2 });
    b.end(40);
    b.setColor(C.gold);
    b.loft(boxRings(-S - 0.003, S + 0.003, S + 0.003, 0.017, 0.006, 0.004, 0.004, 1), { seg: 1 });
    b.end(40);
    b.loft(boxRings(-S - 0.003, S + 0.003, 0.017, S + 0.003, 0.006, 0.004, 0.004, 1), { seg: 1 });
    b.end(40);
    // the bow: two loops and a knot
    for (const side of [1, -1]) {
      const m = b.xform!.clone()
        .multiply(new THREE.Matrix4().makeTranslation(side * 0.012, S + 0.004, 0))
        .multiply(new THREE.Matrix4().makeRotationZ(-side * 1.15));
      b.setTransform(m);
      b.setColor(side > 0 ? C.gold : C.goldDark);
      b.loft(boxRings(0, 0.06, 0.036, 0.016, 0.015, 0.012, 0.016, 2), { seg: 2 });
      b.end(40);
    }
    b.setTransform(M.clone().makeTranslation(J.palm[0] + 0.004, J.palm[1] - 0.012, J.palm[2] + 0.052 + S)
      .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)));
    b.setColor(C.goldDark);
    b.loft(boxRings(S - 0.004, S + 0.022, 0.02, 0.02, 0.012, 0.008, 0.012, 2), { seg: 2 });
    b.end(40);
    b.setTransform(null);
  }

  return b.build();
}
