/**
 * The body of « La Poupée », modelled in code from the drawing: a stitched burlap voodoo doll, as a ghost. One smooth
 * peanut — a round head narrowing into a neck, then a long body — flowing straight into the ghost tail (no legs),
 * tan fabric with X eyes of black thread, a little « o » mouth and a cross-stitched seam (face.ts); brown pigtail tufts
 * tied on both sides of the head; a big wooden mallet stuck on top of the head, its handle sticking out sideways;
 * nails stuck into the body at angles; thin stick arms with mitten hands, a pickaxe in the right one, a katana held
 * pointing down in the left one; pale green will-o'-wisps; the tail fades from tan to a pale green glow.
 *
 * Ghost base (../ghost/base.ts): Le Fidèle's skeleton and mesh builder, the tail / wisp / glow helpers. The head, the
 * body and the tail are ONE part (two lofts sharing their joining ring), so the normals and the ink line run on
 * without a seam; the head is blended onto the spine across the neck, so a nod bends the neck softly.
 */
import * as THREE from 'three/webgpu';
import { boxRings } from '../fidele/build';
import { BONE, MeshBuilder, PROP_L, PROP_R, wisp, type BuiltGeometry, type GhostJoints, type Ring, type Vec3 } from '../ghost/base';
import { HEAD_Y, PALETTE, R0, dollUv, radiusAt, woodUv } from './face';

export const JOINTS: GhostJoints = {
  hips: [0, 0.72, 0], spine: [0, 0.8, 0], head: [0, 1.22, 0],
  arm: [0.13, 1.08, 0], fore: [0.155, 0.96, 0], hand: [0.172, 0.865, 0], finger: [0.174, 0.79, 0.03],
  palm: [0.175, 0.82, 0.006], headCentre: [0, HEAD_Y, 0.01],
  propR: [0.175, 0.82, 0.006], propL: [0.175, 0.82, 0.006],
  sole: [0.04, 0.12, -0.13],
};

const col = (hex: string) => new THREE.Color(hex);
const C = {
  fabric: col(PALETTE.fabric), arm: col('#cfac7b'), mitten: col('#d6b583'), mitten2: col('#c19d6c'),
  tailTip: col('#98e8b4'),
  hair: col('#8a6440'), hairTip: col('#a87d52'), tie: col('#5c3e26'),
  nail: col('#8a9099'), nailHead: col('#a7adb5'), nailDark: col('#6d727b'),
  handle: col('#8a5a32'), handleDark: col('#6a4224'),
  steel: col('#a9b1ba'), steelLight: col('#c8ced5'), steelDark: col('#7d858f'),
  blade: col('#bcc4cd'), bladeEdge: col('#d6dbe0'),
  wrap: col('#2e2832'), wrapLight: col('#8a7558'), gold: col('#c69a4a'), goldDark: col('#9a7434'),
  wisp: col('#8fe3b0'),
};

const smooth = THREE.MathUtils.smoothstep;
const WHITE = new THREE.Color(1, 1, 1);
const _v = new THREE.Vector3();

/** A frame at `origin` whose +Y is `y` and whose +Z leans toward `zHint`. */
function basis(origin: THREE.Vector3, y: THREE.Vector3, zHint: THREE.Vector3): THREE.Matrix4 {
  const Y = y.clone().normalize();
  const X = new THREE.Vector3().crossVectors(Y, zHint).normalize();
  const Z = new THREE.Vector3().crossVectors(X, Y);
  return new THREE.Matrix4().makeBasis(X, Y, Z).setPosition(origin);
}
/** Direction of the pickaxe's handle from the right fist, in the bind pose (index.ts keeps it there). */
export const PICK_DIR = new THREE.Vector3(-0.3, 0.78, 0.52).normalize();
const round = (y: number, r: number, color?: THREE.Color, cx = 0, cz = 0): Ring => ({ y, hw: r, hd: r, r, cx, cz, color });

export function buildBody(): BuiltGeometry {
  const b = new MeshBuilder();
  const M = new THREE.Matrix4();
  /** The body's skinning at height y: hips → spine at the bottom, spine → head across the neck. */
  const bodySkin = (y: number) => {
    if (y < 1.04) { b.boneA = BONE.spine; b.boneB = BONE.hips; b.weightB = 1 - smooth(y, 0.8, 0.98); }
    else { b.boneA = BONE.spine; b.boneB = BONE.head; b.weightB = smooth(y, 1.12, 1.32); }
  };

  // ================================================================ head + body + tail: one smooth peanut
  const SEG = 5, TOP = 0.8, TIP = 0.1;
  b.begin();
  {
    // ---- the tail (the ghost base's tail rings, here sharing the body's segments): tan, fading to a pale glow
    const n = 12, rings: Ring[] = [];
    const r0 = radiusAt(TOP);
    for (let i = n; i >= 0; i--) {
      const t = i / n, y = TOP + (TIP - TOP) * t;
      const k = Math.max(0.035, (1 - Math.pow(t, 1.6)) * (1 + 0.12 * Math.sin(t * Math.PI)));
      const c = C.fabric.clone().lerp(C.tailTip, smooth(t, 0.25, 0.95));
      rings.push({ y, hw: r0 * k, hd: r0 * k, r: r0 * k, cx: 0.06 * Math.pow(t, 2.2) * Math.sin(t * 4), cz: -0.14 * Math.pow(t, 1.8), color: c });
    }
    b.setBone(BONE.hips); b.setColor(C.fabric);
    b.uvFn = (_x, y, _z, out) => out.set(THREE.MathUtils.clamp((TOP - y) / (TOP - TIP), 0, 1), -1);
    b.loft(rings, { seg: SEG, capTop: false });

    // ---- the doll: textured all round (the face is part of the skin, see face.ts)
    const ys = [TOP, 0.86, 0.92, 0.98, 1.04, 1.1, 1.15, 1.19, 1.23, 1.27, 1.31, 1.35, 1.39, 1.42, HEAD_Y];
    for (const phi of [0.25, 0.5, 0.75, 1.0, 1.2, 1.36, 1.5]) ys.push(HEAD_Y + R0 * Math.sin(phi));
    const body = ys.map((y) => round(y, radiusAt(y)));
    b.setColor(WHITE); b.texMix = 1; b.faceFlag = 1;
    b.skin = (_x, y) => bodySkin(y);
    // the texture's seam is at the back: the two vertices there (same position) take the two ends of the tile
    let back = false;
    b.uvFn = (x, y, z, out) => {
      const a = Math.abs(x) < 1e-7 && z < 0 ? ((back = !back) ? -Math.PI : Math.PI) : Math.atan2(x, z);
      dollUv(a, y, out);
    };
    b.loft(body, { seg: SEG, capBottom: false });
  }
  b.end(60);
  b.uvFn = null; b.texMix = 0; b.faceFlag = 0; b.skin = null;

  // ================================================================ nails stuck in the body, at angles
  {
    // [height, angle around (0 front, + the character's left), tilt up, tilt sideways, length out]
    const NAILS: readonly (readonly [number, number, number, number, number])[] = [
      [1.12, -1.25, 0.25, 0, 0.1], [1.1, -0.55, 0.55, -0.2, 0.075], [1.05, 0.12, 0.1, 0, 0.012],
      [1.08, 1.05, 0.18, 0.1, 0.09], [1.0, 1.45, -0.15, 0, 0.1], [0.955, -0.2, -0.1, 0.1, 0.016],
      [0.97, 0.62, -0.3, 0.15, 0.06], [0.88, -0.95, -0.55, -0.1, 0.08], [0.85, 0.95, -0.35, 0.1, 0.07],
      [1.02, 2.6, 0.2, 0, 0.08], [0.92, -2.35, -0.2, 0, 0.07],
    ];
    b.outline = 0.6;
    for (const [y, a, up, side, len] of NAILS) {
      const r = radiusAt(y);
      const out = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
      const tangent = new THREE.Vector3(Math.cos(a), 0, -Math.sin(a));
      const dir = out.clone().multiplyScalar(Math.cos(up)).addScaledVector(new THREE.Vector3(0, 1, 0), Math.sin(up)).addScaledVector(tangent, side).normalize();
      const origin = new THREE.Vector3(out.x * r, y, out.z * r);
      b.setTransform(basis(origin, dir, new THREE.Vector3(0, 1, 0).cross(dir).lengthSq() > 0.01 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)));
      b.skin = () => bodySkin(y);
      b.begin();
      b.loft([round(-0.03, 0.0065, C.nailDark), round(len, 0.0065, C.nail)], { seg: 2 });
      b.loft([round(len, 0.019, C.nail), round(len + 0.007, 0.019, C.nailHead)], { seg: 2 });
      b.end(40);
    }
    b.setTransform(null); b.skin = null; b.outline = 1;
  }

  // ================================================================ pigtail tufts, tied on both sides of the head
  b.setBone(BONE.head);
  for (const s of [1, -1]) {
    const knot = new THREE.Vector3(s * 0.188, 1.535, -0.035);
    b.setTransform(null);
    b.begin(); b.setColor(C.tie);
    b.loft(boxRings(knot.y - 0.022, knot.y + 0.022, 0.024, 0.022, 0.02, 0.018, 0.018, 2, knot.x, knot.z), { seg: 2 });
    b.end(50);
    const STRANDS: readonly (readonly [number, number, number, number])[] = [
      [1, 0.45, 0.15, 0.1], [1, 0.05, -0.25, 0.125], [0.9, -0.4, 0.2, 0.12], [0.75, -0.75, -0.05, 0.11], [1, 0.2, 0.45, 0.095],
    ];
    for (const [dx, dy, dz, len] of STRANDS) {
      const dir = new THREE.Vector3(s * dx, dy, dz).normalize();
      b.setTransform(basis(knot.clone().addScaledVector(dir, 0.012), dir, new THREE.Vector3(0, 0, 1)));
      b.begin();
      b.loft([
        { y: 0, hw: 0.011, hd: 0.007, r: 0.006, color: C.hair },
        { y: len * 0.55, hw: 0.009, hd: 0.006, r: 0.005, color: C.hair },
        { y: len, hw: 0.0015, hd: 0.0015, r: 0.001, color: C.hairTip },
      ], { seg: 1 });
      b.end(50);
    }
  }
  b.setTransform(null);

  // ================================================================ the wooden mallet stuck on top of the head
  {
    const frame = new THREE.Matrix4().makeTranslation(0.0, 1.595, -0.005)
      .multiply(new THREE.Matrix4().makeRotationY(0.35))
      .multiply(new THREE.Matrix4().makeRotationZ(-0.12));
    const inv = frame.clone().invert();
    b.setBone(BONE.head); b.setColor(WHITE); b.texMix = 1;
    // the block, the grain running up
    b.setTransform(frame);
    b.uvFn = (x, y, z, out) => { _v.set(x, y, z).applyMatrix4(inv); woodUv(0.5 + (_v.x * 0.9 + _v.z * 1.2) / 0.5, _v.y / 0.32, out); };
    b.begin();
    b.loft(boxRings(0, 0.31, 0.112, 0.1, 0.014, 0.012, 0.014, 2), { seg: 2 });
    b.end(40);
    // the handle, sticking out to the character's left (the viewer's right), grain along it
    const hFrame = frame.clone().multiply(new THREE.Matrix4().makeTranslation(0.07, 0.19, 0)).multiply(new THREE.Matrix4().makeRotationZ(-Math.PI / 2));
    const hInv = hFrame.clone().invert();
    b.setTransform(hFrame);
    b.uvFn = (x, y, z, out) => { _v.set(x, y, z).applyMatrix4(hInv); woodUv(0.5 + (_v.x + _v.z) * 2.2, 0.05 + _v.y / 0.42, out); };
    b.begin();
    b.loft([
      round(0, 0.03), round(0.3, 0.028), round(0.35, 0.03), round(0.37, 0.026), round(0.378, 0.016),
    ], { seg: 2 });
    b.end(40);
    b.setTransform(null); b.uvFn = null; b.texMix = 0;
  }

  // ================================================================ arms: thin sticks of fabric, mitten hands
  for (const s of [1, -1]) {
    const armB = s > 0 ? BONE.armL : BONE.armR, foreB = s > 0 ? BONE.foreL : BONE.foreR, handB = s > 0 ? BONE.handL : BONE.handR;
    b.setTransform(s > 0 ? null : M.clone().makeScale(-1, 1, 1));
    const cxAt = (y: number) => y > 0.96 ? THREE.MathUtils.lerp(0.155, 0.11, (y - 0.96) / 0.14) : THREE.MathUtils.lerp(0.174, 0.155, (y - 0.86) / 0.1);
    b.begin(); b.setColor(C.arm);
    b.skin = (_x, y) => {
      if (y > 0.92) { b.boneA = armB; b.boneB = foreB; b.weightB = 1 - smooth(y, 0.93, 1.0); }
      else { b.boneA = foreB; b.boneB = handB; b.weightB = 1 - smooth(y, 0.85, 0.89); }
    };
    b.loft([0.85, 0.88, 0.92, 0.96, 1.0, 1.05, 1.1].map((y) => round(y, y > 1.0 ? 0.023 : 0.019, undefined, cxAt(y))), { seg: 2 });
    b.end(50);
    b.skin = null;
    // the mitten, thumb forward
    const [px, py, pz] = JOINTS.palm;
    b.setBone(handB);
    b.begin(); b.setColor(C.mitten);
    b.loft(boxRings(py - 0.036, py + 0.04, 0.028, 0.032, 0.024, 0.022, 0.02, 2, px, pz), { seg: 2 });
    b.end(50);
    b.begin(); b.setColor(C.mitten2);
    b.loft(boxRings(py - 0.01, py + 0.03, 0.012, 0.013, 0.011, 0.01, 0.011, 1, px - 0.008, pz + 0.03), { seg: 2 });
    b.end(50);
  }
  b.setTransform(null);

  // ================================================================ right hand: the pickaxe, up and forward from the fist
  {
    const P = new THREE.Vector3(-JOINTS.palm[0], JOINTS.palm[1], JOINTS.palm[2]);
    const dH = PICK_DIR;
    b.setBone(PROP_R);
    b.setTransform(basis(P, dH, new THREE.Vector3(0, 0, 1)));
    b.begin();
    b.loft([
      round(-0.17, 0.014, C.handleDark), round(-0.12, 0.016, C.handle), round(0.2, 0.016, C.handle),
      round(0.42, 0.017, C.handleDark), round(0.5, 0.017, C.handle),
    ], { seg: 2 });
    b.end(40);
    // the steel head: a collar and two curved points, out (long) and in (short), across the handle
    const top = P.clone().addScaledVector(dH, 0.46);
    const out = new THREE.Vector3(-1, 0, 0).addScaledVector(dH, dH.x).normalize();
    b.setTransform(basis(top, dH, out));
    b.begin(); b.setColor(C.steelDark);
    b.loft(boxRings(-0.03, 0.035, 0.024, 0.026, 0.008, 0.005, 0.005, 1), { seg: 1 });
    b.end(40);
    for (const [sgn, len] of [[1, 0.17], [-1, 0.12]] as const) {
      const axis = out.clone().multiplyScalar(sgn);
      b.setTransform(basis(top, axis, dH.clone().negate()));
      b.begin();
      const rings: Ring[] = [];
      const m = 5;
      for (let i = 0; i <= m; i++) {
        const t = i / m, w = 1 - 0.92 * Math.pow(t, 1.2);
        rings.push({ y: 0.012 + len * t, hw: 0.011 * w, hd: 0.019 * w, r: 0.005 * w, cz: 0.05 * t * t, color: i === m ? C.steelLight : C.steel });
      }
      b.loft(rings, { seg: 1 });
      b.end(40);
    }
    b.setTransform(null);
  }

  // ================================================================ left hand: the katana, pointing down and forward
  {
    const P = new THREE.Vector3(JOINTS.palm[0], JOINTS.palm[1], JOINTS.palm[2]);
    const dB = new THREE.Vector3(-0.14, -0.8, 0.58).normalize();
    b.setBone(PROP_L);
    b.setTransform(basis(P, dB, new THREE.Vector3(1, 0, 0.3)));
    // handle: wrapped in dark cord with light diamonds, a gold cap
    b.begin();
    {
      const rings: Ring[] = [round(-0.2, 0.012, C.gold), round(-0.19, 0.016, C.gold)];
      for (let k = 0; k < 9; k++) {
        const y = -0.185 + k * 0.026;
        rings.push(round(y, 0.016, C.wrap), round(y + 0.009, 0.0165, C.wrapLight), round(y + 0.017, 0.016, C.wrap));
      }
      rings.push(round(0.05, 0.016, C.wrap));
      b.loft(rings, { seg: 2 });
    }
    b.end(40);
    // the guard
    b.begin(); b.setColor(C.gold);
    b.loft([
      { y: 0.05, hw: 0.036, hd: 0.03, r: 0.026, color: C.goldDark }, { y: 0.06, hw: 0.036, hd: 0.03, r: 0.026, color: C.gold },
    ], { seg: 2 });
    b.end(40);
    // the blade: thin, slightly curved, the point cut at an angle
    b.begin();
    {
      const rings: Ring[] = [];
      const L = 0.52, m = 8;
      for (let i = 0; i <= m; i++) {
        const t = i / m, y = 0.06 + L * t;
        const w = i === m ? 0.002 : 0.0155 - 0.003 * t - (i === m - 1 ? 0.006 : 0);
        rings.push({ y, hw: 0.0035, hd: w, r: 0.0015, cz: -0.025 * t * t + (i === m ? 0.008 : 0), color: i >= m - 1 ? C.bladeEdge : C.blade });
      }
      b.loft(rings, { seg: 1 });
    }
    b.end(30);
    b.setTransform(null);
  }

  // ================================================================ pale green will-o'-wisps
  const W: readonly (readonly [Vec3, number, number])[] = [
    [[-0.44, 1.66, -0.02], 0.15, 0], [[0.44, 1.24, 0.04], 0.14, 0.45], [[0.3, 0.86, -0.3], 0.1, 0.75],
  ];
  for (const [at, size, phase] of W) wisp(b, BONE.spine, at, size, C.wisp, phase);

  return b.build();
}
