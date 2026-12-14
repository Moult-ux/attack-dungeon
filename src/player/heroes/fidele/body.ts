/**
 * The body of the "Fidèle" hero, modelled in code from the player's drawing: square head with rounded corners,
 * crown of jagged charcoal spikes, bandana folded in a triangle over nose and chin (tied behind the head, two
 * tails), sky-blue long-sleeved shirt, wide lime trousers cut at mid-calf, grey socks, brown shoes, orange fists.
 *
 * Proportions are measured on the drawing (1 px ≈ 1.29 mm for a 1.8 m figure): legs 0.70 m, shirt 0.58 m, head
 * 0.40 × 0.39 m plus 0.13 m of hair. Hero frame: origin at the feet, +Z forward, +X = the character's left.
 *
 * Bind pose: standing straight, arms hanging along the body. Everything is merged into one geometry skinned on the
 * 18 bones below (one or two bones per vertex: elbows and knees are blended so sleeves and trouser legs bend).
 */
import * as THREE from 'three/webgpu';
import { MeshBuilder, boxRings, type BuiltGeometry, type Ring } from './build';
import { HEAD, PALETTE, faceUv, legUv, shirtUv } from './face';

export const BONE = {
  hips: 0, spine: 1, head: 2,
  armL: 3, foreL: 4, handL: 5, fingerL: 6,
  armR: 7, foreR: 8, handR: 9,
  legL: 10, shinL: 11, footL: 12,
  legR: 13, shinR: 14, footR: 15,
  tailA: 16, tailB: 17,
} as const;
export const BONE_COUNT = 18;

// ---- joints (metres, hero frame, left side; the right side is mirrored)
export const J = {
  hips: [0, 0.72, 0], spine: [0, 0.78, 0], head: [0, 1.285, 0],
  arm: [0.238, 1.195, 0], fore: [0.238, 1.01, 0], hand: [0.238, 0.835, 0], finger: [0.238, 0.742, 0.036],
  leg: [0.105, 0.7, 0], shin: [0.12, 0.43, 0], foot: [0.135, 0.085, -0.005],
  tail: [0.022, 1.425, -0.228],
  /** Centre of the fist (the palm anchor), and of the head. */
  palm: [0.238, 0.78, 0.004], headCentre: [0, 1.48, 0.01], sole: [0.135, 0.0, 0.03],
} as const;

/** [parent, x, y, z] per bone, in BONE order. */
export const BONE_DEFS: readonly (readonly [number, number, number, number])[] = [
  [-1, ...J.hips], [BONE.hips, ...J.spine], [BONE.spine, ...J.head],
  [BONE.spine, ...J.arm], [BONE.armL, ...J.fore], [BONE.foreL, ...J.hand], [BONE.handL, ...J.finger],
  [BONE.spine, -J.arm[0], J.arm[1], J.arm[2]], [BONE.armR, -J.fore[0], J.fore[1], J.fore[2]], [BONE.foreR, -J.hand[0], J.hand[1], J.hand[2]],
  [BONE.hips, ...J.leg], [BONE.legL, ...J.shin], [BONE.shinL, ...J.foot],
  [BONE.hips, -J.leg[0], J.leg[1], J.leg[2]], [BONE.legR, -J.shin[0], J.shin[1], J.shin[2]], [BONE.shinR, -J.foot[0], J.foot[1], J.foot[2]],
  [BONE.head, J.tail[0], J.tail[1], J.tail[2]], [BONE.head, -J.tail[0], J.tail[1], J.tail[2]],
];

const col = (hex: string | number, k = 1) => new THREE.Color(hex).multiplyScalar(k);
const C = {
  skin: col(PALETTE.skin), skinShade: col(PALETTE.skinShade),
  ink: col(PALETTE.ink),
  hair: col('#615f60'), hairLight: col('#8a8788'), hairDark: col('#4b494a'),
  cloth: col('#8b898c'), clothLight: col('#b0aeb1'), clothMid: col('#9a989b'), clothDark: col('#7a787b'), clothDeep: col('#6b696c'),
  shirt: col(PALETTE.shirt), shirtDark: col('#3f9fd0'), shirtInside: col('#2f7fae'),
  trousers: col(PALETTE.trousers), trousersInside: col('#4f9a10'), pelvis: col('#7fd41a'),
  sock: col('#7a7a80'), sockDark: col('#66666c'),
  knuckle: col('#9a4f1e'),
  shoe: col('#b5602b'), shoeLight: col('#d2823f'), sole: col('#8c5a34'), soleDark: col('#6e4426'),
};

const smooth = THREE.MathUtils.smoothstep;
const lerp = THREE.MathUtils.lerp;
const WHITE = new THREE.Color(1, 1, 1);
const _root = new THREE.Color(), _tip = new THREE.Color();

export function buildBody(): BuiltGeometry {
  const b = new MeshBuilder();
  const M = new THREE.Matrix4();

  // ================================================================ pelvis (the top of the trousers, under the shirt)
  b.begin(); b.setBone(BONE.hips).setColor(C.pelvis);
  b.loft(boxRings(0.6, 0.78, 0.184, 0.11, 0.05, 0.05, 0.02), { seg: 2 });
  b.end();

  // ================================================================ legs
  for (const s of [1, -1]) {
    const legB = s > 0 ? BONE.legL : BONE.legR, shinB = s > 0 ? BONE.shinL : BONE.shinR, footB = s > 0 ? BONE.footL : BONE.footR;
    b.setTransform(s > 0 ? null : M.clone().makeScale(-1, 1, 1));
    const cx = J.foot[0];

    // ---- wide trouser leg, hip to mid-calf, open at the hem (dark inside). The inner edge hangs straight, the
    //      outer one flares, as in the drawing.
    const tAt = (y: number) => THREE.MathUtils.clamp((y - 0.235) / 0.535, 0, 1);
    const xAt = (y: number) => lerp(0.136, 0.1, tAt(y));
    b.begin(); b.setColor(C.trousersInside);
    b.skin = (_x, y) => { b.boneA = legB; b.boneB = shinB; b.weightB = 1 - smooth(y, 0.375, 0.5); };
    b.loft([
      { y: 0.285, hw: 0.116, hd: 0.108, r: 0.045, cx: xAt(0.235) },
      { y: 0.2362, hw: 0.124, hd: 0.116, r: 0.047, cx: xAt(0.235) },
    ], { seg: 3, capTop: false });
    b.end(60);
    b.begin(); b.texMix = 1;
    b.uvFn = (x, y, _z, out) => { legUv(x * s - 0.12, y, out); };
    {
      const rings: Ring[] = [{ y: 0.2361, hw: 0.124, hd: 0.116, r: 0.047, cx: xAt(0.235), color: C.trousersInside }];
      for (const y of [0.235, 0.262, 0.31, 0.375, 0.435, 0.5, 0.6, 0.7, 0.77]) {
        rings.push({ y, hw: lerp(0.136, 0.091, tAt(y)), hd: lerp(0.13, 0.108, tAt(y)), r: 0.05, cx: xAt(y), color: WHITE });
      }
      b.loft(rings, { seg: 3, capBottom: false });
    }
    b.end(60);
    b.uvFn = null; b.texMix = 0;

    // ---- sock
    b.begin(); b.setBone(shinB).setColor(C.sock);
    b.loft([
      { y: 0.06, hw: 0.047, hd: 0.05, r: 0.047, cx, cz: -0.004 },
      { y: 0.2, hw: 0.049, hd: 0.052, r: 0.049, cx: cx - 0.005, cz: -0.002 },
      { y: 0.32, hw: 0.05, hd: 0.053, r: 0.05, cx: cx - 0.01 },
    ], { seg: 2, capBottom: false });
    b.end();

    // ---- shoe: darker sole, rounded toe box rising to the ankle
    b.begin(); b.setBone(footB);
    b.loft([
      { y: 0.0, hw: 0.056, hd: 0.128, r: 0.054, cx, cz: 0.036, color: C.soleDark },
      { y: 0.005, hw: 0.065, hd: 0.137, r: 0.062, cx, cz: 0.036, color: C.sole },
      { y: 0.03, hw: 0.065, hd: 0.137, r: 0.062, cx, cz: 0.036, color: C.sole },
      { y: 0.0301, hw: 0.061, hd: 0.132, r: 0.058, cx, cz: 0.035, color: C.shoe },
      { y: 0.062, hw: 0.062, hd: 0.132, r: 0.058, cx, cz: 0.035, color: C.shoe },
      { y: 0.086, hw: 0.058, hd: 0.118, r: 0.055, cx, cz: 0.026, color: C.shoeLight },
      { y: 0.106, hw: 0.054, hd: 0.086, r: 0.052, cx, cz: 0.002, color: C.shoe },
      { y: 0.122, hw: 0.053, hd: 0.064, r: 0.052, cx, cz: -0.012, color: C.shoe },
      { y: 0.13, hw: 0.047, hd: 0.056, r: 0.047, cx, cz: -0.012, color: C.shoe },
    ], { seg: 3 });
    b.end(50);
  }
  b.setTransform(null);

  // ================================================================ shirt (torso), open at the hem
  b.begin(); b.setBone(BONE.spine); b.setColor(C.shirtInside);
  b.loft([
    { y: 0.73, hw: 0.194, hd: 0.112, r: 0.05, color: C.shirtInside },
    { y: 0.6862, hw: 0.205, hd: 0.119, r: 0.05, color: C.ink },
  ], { seg: 3, capTop: false });
  b.end(60);
  b.begin(); b.texMix = 1;
  b.uvFn = (x, y, _z, out) => { shirtUv(x, y, out); };
  {
    const R = 0.05;
    const rings: Ring[] = [{ y: 0.6861, hw: 0.205, hd: 0.119, r: R, color: C.ink }];
    rings.push({ y: 0.685, hw: 0.219, hd: 0.131, r: R, color: C.ink }, { y: 0.692, hw: 0.219, hd: 0.131, r: R, color: C.ink });
    for (const [y, hw, hd] of [[0.6921, 0.219, 0.131], [0.8, 0.211, 0.128], [0.98, 0.205, 0.126], [1.14, 0.205, 0.125]]) rings.push({ y, hw, hd, r: R, color: WHITE });
    // sloping shoulders: a wide bevel up to the collar
    const rt = 0.082, yTop = 1.272, n = 4;
    rings.push({ y: yTop - rt, hw: 0.205, hd: 0.125, r: R, color: WHITE });
    for (let k = 1; k <= n; k++) {
      const a = (k / n) * Math.PI / 2, inset = rt * (1 - Math.cos(a));
      rings.push({ y: yTop - rt * (1 - Math.sin(a)) * (1 + 0.35 * (1 - k / n)), hw: 0.205 - inset * 0.9, hd: 0.125 - inset * 0.75, r: Math.max(R - inset * 0.3, 0.02), color: WHITE });
    }
    b.loft(rings, { seg: 3, capBottom: false });
  }
  b.end(50);
  b.uvFn = null; b.texMix = 0;

  // ================================================================ collar and neck (the collar dips in front: a U of skin)
  b.begin(); b.setBone(BONE.spine);
  b.setTransform(M.clone().makeTranslation(0, 1.268, 0.006).multiply(new THREE.Matrix4().makeRotationX(0.3)).multiply(new THREE.Matrix4().makeTranslation(0, -1.262, 0)));
  b.loft([
    { y: 1.232, hw: 0.112, hd: 0.104, r: 0.104, color: C.shirtDark },
    { y: 1.248, hw: 0.132, hd: 0.122, r: 0.122, color: C.shirtDark },
    { y: 1.262, hw: 0.132, hd: 0.122, r: 0.122, color: C.shirtDark },
    { y: 1.273, hw: 0.116, hd: 0.107, r: 0.107, color: C.shirtDark },
    { y: 1.2732, hw: 0.114, hd: 0.105, r: 0.105, color: C.skinShade },
  ], { seg: 4, capBottom: false });
  b.end(70);
  b.setTransform(null);
  b.begin(); b.setColor(C.skinShade);
  b.loft([{ y: 1.22, hw: 0.082, hd: 0.078, r: 0.078 }, { y: 1.32, hw: 0.082, hd: 0.078, r: 0.078 }], { seg: 3, capBottom: false, capTop: false });
  b.end();

  // ================================================================ head: the face texture covers the whole front
  b.begin(); b.setBone(BONE.head); b.setColor(WHITE);
  b.uvFn = (x, y, z, out) => { faceUv(x, y, out); b.texMix = z > 0.06 ? 1 : 0; b.faceFlag = b.texMix; };
  b.tint = (_x, _y, z, c) => { if (z <= 0.06) c.copy(C.skin); };
  b.loft(boxRings(HEAD.y0, HEAD.y1, HEAD.hw, 0.18, 0.07, 0.066, 0.05, 3, 0, 0.01), { seg: 4 });
  b.end(50);
  b.uvFn = null; b.tint = null; b.texMix = 0; b.faceFlag = 0;

  // ================================================================ ears: small, tucked between the hair and the bandana
  b.begin(); b.setBone(BONE.head); b.setColor(C.skin);
  for (const s of [1, -1]) b.loft(boxRings(1.405, 1.468, 0.016, 0.03, 0.014, 0.014, 0.014, 2, s * 0.206, -0.03), { seg: 2 });
  b.end(50);
  b.begin(); b.setColor(C.skinShade); b.outline = 0;
  for (const s of [1, -1]) b.loft(boxRings(1.418, 1.455, 0.004, 0.016, 0.004, 0.0, 0.0, 1, s * 0.221, -0.03), { seg: 1 });
  b.end(50);
  b.outline = 1;

  // ================================================================ hair: a thick cap with a V-shaped hairline…
  // the hairline of the drawing: a point of hair dipping between the brows, rising over them, and coming down
  // again over the temples so the top corners of the face are framed by hair
  const hairline = (x: number) => {
    const a = Math.abs(x);
    return 1.605 + 0.055 * Math.pow(Math.min(1, a / 0.12), 0.7) - 0.045 * smooth(a, 0.135, 0.2);
  };
  const capEdge = (x: number, z: number) => {
    const side = lerp(1.44, 1.53, THREE.MathUtils.clamp((z + 0.12) / 0.24, 0, 1));
    return lerp(side, hairline(x), smooth(z, 0.105, 0.175));
  };
  b.begin(); b.setBone(BONE.head);
  b.warp = (p) => { if (p.y < 1) p.y = capEdge(p.x, p.z) + p.y; };
  {
    const hw = 0.2145, hd = 0.197, cz = 0.004, r = 0.082;
    const rings: Ring[] = [
      { y: 0.0, hw: hw - 0.013, hd: hd - 0.013, r: r - 0.012, cz, color: C.ink },
      { y: 0.0001, hw, hd, r, cz, color: C.ink },
      { y: 0.0075, hw, hd, r, cz, color: C.ink },
      { y: 0.0076, hw, hd, r, cz, color: C.hairDark },
      // the mass of hair swells above the skull, wider than the head as in the drawing
      { y: 1.672, hw: hw + 0.012, hd: hd + 0.01, r: r + 0.01, cz: cz - 0.004, color: C.hair },
      { y: 1.705, hw: hw + 0.02, hd: hd + 0.016, r: r + 0.02, cz: cz - 0.006, color: C.hair },
    ];
    const yTop = 1.752, rt = 0.05;
    for (let k = 1; k <= 3; k++) {
      const a = (k / 3) * Math.PI / 2, inset = rt * 1.5 * (1 - Math.cos(a));
      rings.push({ y: yTop - rt * (1 - Math.sin(a)), hw: hw + 0.02 - inset, hd: hd + 0.016 - inset, r: Math.max(r + 0.02 - inset * 0.5, 0.02), cz: cz - 0.006, color: C.hair });
    }
    b.loft(rings, { seg: 3, subX: 6, subZ: 3, capBottom: false });
  }
  b.warp = null;
  b.end(50);

  // ================================================================ … and the crown of big jagged spikes
  const spike = (bx: number, by: number, bz: number, tx: number, ty: number, tz: number, wide: number, thick: number, color: THREE.Color, wx = 0, wy = 0, wz = 0) => {
    const base = new THREE.Vector3(bx, by, bz), tip = new THREE.Vector3(tx, ty, tz);
    const axis = tip.clone().sub(base).normalize();
    // width direction: the given one, else horizontal and perpendicular to the spike
    const wdir = new THREE.Vector3(wx, wy, wz);
    if (wdir.lengthSq() < 1e-6) wdir.set(axis.z, 0, -axis.x);
    if (wdir.lengthSq() < 1e-6) wdir.set(1, 0, 0);
    wdir.addScaledVector(axis, -wdir.dot(axis)).normalize();
    const tdir = new THREE.Vector3().crossVectors(axis, wdir).normalize();
    // dark at the root, catching the light at the tip: the crown reads as separate spikes, not as one dark mass
    const root = _root.copy(color).multiplyScalar(0.7), tipC = _tip.copy(color).multiplyScalar(1.32);
    b.setColor(root);
    const p = [
      base.clone().addScaledVector(wdir, wide / 2), base.clone().addScaledVector(tdir, thick / 2),
      base.clone().addScaledVector(wdir, -wide / 2), base.clone().addScaledVector(tdir, -thick / 2),
    ].map((q) => b.v(q.x, q.y, q.z));
    const t = b.v(tip.x, tip.y, tip.z, tipC);
    for (let k = 0; k < 4; k++) b.tri(p[k], p[(k + 1) % 4], t);
  };
  b.begin(); b.setBone(BONE.head);
  const tones = [C.hair, C.hairLight, C.hairDark, C.hair, C.hairLight];
  {
    // outer crown: ten broad spikes standing on the rim of the cap, fanned out, alternately tall and short;
    // the four on the corners lean further out, like the diagonal spikes of the drawing
    for (let i = 0; i < 10; i++) {
      const a = THREE.MathUtils.degToRad(18 + i * 36), sx = Math.sin(a), cz = Math.cos(a);
      const corner = Math.abs(sx) > 0.5 && Math.abs(cz) > 0.5, tall = i % 2 === 0;
      const outK = corner ? 0.15 : tall ? 0.075 : 0.1, upK = corner ? 0.1 : tall ? 0.15 : 0.105;
      const bx = sx * 0.175, bz = cz * 0.155 - 0.002;
      spike(bx, 1.7, bz, bx + sx * outK, 1.7 + upK, bz + cz * outK, 0.19, 0.12, tones[i % 5]);
    }
    // inner crown: five spikes standing more upright
    const up = [1.0, 1.2, 0.88, 1.12, 0.94];
    for (let i = 0; i < 5; i++) {
      const a = THREE.MathUtils.degToRad(i * 72 + 4), sx = Math.sin(a), cz = Math.cos(a), k = up[i];
      spike(sx * 0.085, 1.72, cz * 0.08, sx * (0.085 + 0.06 * k), 1.74 + 0.085 * k, cz * (0.08 + 0.055 * k), 0.17, 0.13, tones[(i + 2) % 5]);
    }
    // the tall tuft, leaning to his left like in the drawing
    spike(0.03, 1.72, -0.01, 0.085, 1.85, 0.0, 0.17, 0.14, C.hairLight);
    // swept-up fringe: flat spikes rising from the hairline over the front of the cap, so the forehead reads as
    // layered jagged hair (light facets) and not as a smooth cap
    const fringe: [number, number, number, THREE.Color][] = [[-0.15, -0.23, 1.79, C.hair], [-0.055, -0.09, 1.83, C.hairLight], [0.05, 0.035, 1.81, C.hairDark], [0.145, 0.2, 1.8, C.hairLight]];
    for (const [x, tx, ty, tone] of fringe) spike(x, 1.672, 0.185, tx, ty, 0.2, 0.15, 0.085, tone, 1, 0, 0);
    // locks lying over the sides and the back like big jagged shingles, their tips sticking out and down:
    // the spikes that frame the face in the drawing, and what the chase camera sees most
    const lockAt = [62, 98, 133, 164, 196, 227, 262, 298];
    const lockLen = [0.72, 1.05, 0.95, 1.12, 0.92, 1.08, 1.05, 0.72];
    for (let i = 0; i < 8; i++) {
      const a = THREE.MathUtils.degToRad(lockAt[i]), sx = Math.sin(a), cz = Math.cos(a), k = lockLen[i];
      const px = sx * 0.232, pz = cz * 0.212 - 0.002;
      spike(px * 0.84, 1.69, pz * 0.84, px * (1 + 0.3 * k), 1.69 - 0.19 * k, pz * (1 + 0.3 * k), 0.17, 0.1, tones[(i + 1) % 5]);
    }
    // a lower row of shorter locks between them over the back and the sides: the view the player sees most is
    // layered jagged hair with light tips, not a flat dark wall
    const lowAt = [80, 114, 148, 180, 212, 246, 280];
    const lowLen = [0.55, 0.8, 1.0, 0.9, 1.0, 0.8, 0.55];
    for (let i = 0; i < 7; i++) {
      const a = THREE.MathUtils.degToRad(lowAt[i]), sx = Math.sin(a), cz = Math.cos(a), k = lowLen[i];
      const px = sx * 0.225, pz = cz * 0.205 - 0.002;
      spike(px * 0.9, 1.6, pz * 0.9, px * (1.06 + 0.1 * k), 1.6 - 0.13 * k, pz * (1.06 + 0.1 * k), 0.14, 0.07, i % 2 ? C.hairLight : C.hair);
    }
  }
  b.end(12);

  // ================================================================ bandana: shell over the lower face, tied behind
  const maskTop = (x: number, z: number) => (z > 0.12
    ? 1.492 - 0.11 * Math.min(1, Math.abs(x) / 0.2)
    : 1.382 + 0.075 * THREE.MathUtils.clamp((0.12 - z) / 0.32, 0, 1));
  const maskBottom = (z: number) => 1.277 + 0.1 * smooth(0.1 - z, 0, 0.25);
  {
    const y0 = 1.277, y1 = 1.5, hw = 0.2215, hd = 0.2015, cz = -0.0025, r = 0.078;
    b.begin(); b.setBone(BONE.head); b.setColor(C.cloth);
    b.warp = (p) => {
      const top = maskTop(p.x, p.z), bot = maskBottom(p.z);
      p.y = p.y > y1 ? top + (p.y - y1) : bot + (top - bot) * ((p.y - y0) / (y1 - y0));
    };
    b.tint = (x, _y, z, c) => { if (z > 0.1) c.multiplyScalar(x < 0 ? 0.96 : 0.84); else c.multiplyScalar(0.9); };
    const rings = boxRings(y0, y1, hw, hd, r, 0.072, 0, 3, 0, cz);
    b.loft(rings, { seg: 3, subX: 2, capTop: false });
    b.end(50);
    // ink line along the top edge (an inside contour the hull cannot draw)
    b.begin(); b.tint = null;
    b.loft([
      { y: y1 + 0.0001, hw, hd, r, cz, color: C.ink },
      { y: y1 + 0.008, hw, hd, r, cz, color: C.ink },
      { y: y1 + 0.0081, hw: hw - 0.014, hd: hd - 0.014, r: r - 0.012, cz, color: C.ink },
    ], { seg: 3, subX: 2, capBottom: false, capTop: false });
    b.end(80);
    b.warp = null;

    // the fold: a little tent over the nose, four facets, lighter on his right like in the drawing
    b.begin();
    const zf = cz + hd;
    const A: [number, number, number] = [0, 1.497, zf + 0.004], N: [number, number, number] = [0, 1.405, zf + 0.04];
    const Cc: [number, number, number] = [0, 1.288, zf + 0.012], BL: [number, number, number] = [-0.142, 1.318, zf - 0.004], BR: [number, number, number] = [0.142, 1.318, zf - 0.004];
    const facet = (p0: number[], p1: number[], p2: number[], color: THREE.Color) => {
      b.setColor(color);
      b.tri(b.v(p0[0], p0[1], p0[2]), b.v(p1[0], p1[1], p1[2]), b.v(p2[0], p2[1], p2[2]));
    };
    b.outline = 0;
    facet(A, BL, N, C.clothLight); facet(BL, Cc, N, C.clothMid);
    facet(A, N, BR, C.clothDark); facet(N, Cc, BR, C.clothDeep);
    b.end(0);
    b.outline = 1;

    // knot behind the head: a fat knot with two little lobes, lighter than the hair so the back of the head reads
    b.begin(); b.setColor(C.clothMid);
    b.loft(boxRings(1.392, 1.46, 0.042, 0.03, 0.024, 0.022, 0.022, 2, 0, -0.222), { seg: 2 });
    b.end();
    for (const s of [1, -1]) {
      b.begin(); b.setColor(s > 0 ? C.clothLight : C.cloth);
      b.setTransform(new THREE.Matrix4().makeTranslation(s * 0.026, 1.428, -0.218)
        .multiply(new THREE.Matrix4().makeRotationZ(-s * 1.2)));
      b.loft(boxRings(0.0, 0.058, 0.021, 0.017, 0.016, 0.012, 0.016, 2), { seg: 2 });
      b.end(50);
      b.setTransform(null);
    }
    // two tails, each on its own bone (they stream behind him), long enough to fall over the collar
    for (const s of [1, -1]) {
      b.begin(); b.setBone(s > 0 ? BONE.tailA : BONE.tailB); b.setColor(s > 0 ? C.clothLight : C.clothMid);
      const len = s > 0 ? 0.24 : 0.2;
      b.setTransform(new THREE.Matrix4().makeTranslation(s * J.tail[0], J.tail[1], J.tail[2])
        .multiply(new THREE.Matrix4().makeRotationZ(s * 0.36)));
      b.loft([
        { y: -len, hw: 0.006, hd: 0.004, r: 0.004 },
        { y: -len * 0.8, hw: 0.044, hd: 0.009, r: 0.008 },
        { y: -len * 0.35, hw: 0.036, hd: 0.01, r: 0.008 },
        { y: 0.0, hw: 0.02, hd: 0.01, r: 0.008 },
      ], { seg: 1 });
      b.end(50);
      b.setTransform(null);
    }
    b.setBone(BONE.head);
  }

  // ================================================================ arms
  for (const s of [1, -1]) {
    const armB = s > 0 ? BONE.armL : BONE.armR, foreB = s > 0 ? BONE.foreL : BONE.foreR, handB = s > 0 ? BONE.handL : BONE.handR;
    b.setTransform(s > 0 ? null : M.clone().makeScale(-1, 1, 1));
    const cx = J.arm[0];
    // ---- sleeve: rounded shoulder, slight taper, cuff seam, open at the wrist
    b.begin(); b.setColor(C.shirtInside); b.setBone(foreB);
    b.loft([{ y: 0.862, hw: 0.044, hd: 0.046, r: 0.03, cx }, { y: 0.8322, hw: 0.05, hd: 0.052, r: 0.032, cx }], { seg: 2, capTop: false });
    b.end(60);
    b.begin();
    b.skin = (_x, y) => { b.boneA = armB; b.boneB = foreB; b.weightB = 1 - smooth(y, 0.97, 1.05); };
    {
      const rings: Ring[] = [{ y: 0.8321, hw: 0.05, hd: 0.052, r: 0.032, cx, color: C.shirt }];
      const add = (y: number, color = C.shirt, grow = 0) => { const t = (y - 0.83) / 0.37; rings.push({ y, hw: lerp(0.0585, 0.0645, t) + grow, hd: lerp(0.0605, 0.067, t) + grow, r: 0.036, cx, color }); };
      add(0.83, C.shirt, 0.002); add(0.853, C.shirt, 0.002); add(0.8531, C.shirtDark); add(0.859, C.shirtDark); add(0.8591);
      add(0.93); add(0.975); add(1.01); add(1.045); add(1.1); add(1.2);
      const yTop = 1.263, rt = 0.05;
      for (let k = 1; k <= 3; k++) {
        const a = (k / 3) * Math.PI / 2, inset = rt * (1 - Math.cos(a));
        rings.push({ y: yTop - rt * (1 - Math.sin(a)), hw: 0.0645 - inset, hd: 0.067 - inset, r: Math.max(0.036 - inset * 0.5, 0.008), cx, color: C.shirt });
      }
      b.loft(rings, { seg: 2, capBottom: false });
    }
    b.end(50);
    // ---- fist, thumb in front (he turns the wrist to point)
    b.begin(); b.setBone(handB); b.setColor(C.skin);
    b.loft(boxRings(0.72, 0.845, 0.051, 0.059, 0.032, 0.036, 0.02, 2, cx, 0.004), { seg: 2 });
    b.end();
    b.begin();
    b.loft(boxRings(0.752, 0.832, 0.021, 0.022, 0.019, 0.019, 0.014, 1, cx + 0.012, 0.062), { seg: 2 });
    b.end();
    // three knuckle grooves under the fist (ink, drawn as in the picture)
    b.begin(); b.setColor(C.knuckle); b.outline = 0;
    for (const dz of [-0.022, 0.006, 0.034]) {
      b.loft(boxRings(0.716, 0.75, 0.047, 0.0035, 0.003, 0.003, 0.0, 1, cx - 0.008, dz), { seg: 1 });
    }
    b.end();
    b.outline = 1;
    if (s > 0) {
      // ---- the pointing index finger (folded away inside the fist most of the time)
      b.begin(); b.setBone(BONE.fingerL); b.setColor(C.skin);
      b.loft(boxRings(0.652, 0.75, 0.0195, 0.0195, 0.018, 0.0185, 0, 2, J.finger[0] + 0.012, J.finger[2]), { seg: 2 });
      b.end();
    }
  }
  b.setTransform(null); b.skin = null;

  return b.build();
}
