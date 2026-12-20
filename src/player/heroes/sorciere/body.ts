/**
 * The body of « La Sorcière », modelled in code from the drawing: a faceless witch ghost. A dark void under a big
 * crooked navy hat with a violet band, two glowing yellow crosses for eyes; a striped violet robe with a jagged
 * collar, wide sleeves with ragged cuffs and a ragged hem; a pale blue ghost tail instead of legs, riding a broom
 * whose bristles burn with blue flames; a lightning bolt in the right hand, a gnarled staff with a glowing orb in the
 * left; two blue will-o'-wisps around her.
 *
 * Ghost base (../ghost/base.ts): Le Fidèle's skeleton and mesh builder, the tail / wisp / flame / glow helpers.
 */
import * as THREE from 'three/webgpu';
import { boxRings } from '../fidele/build';
import { BONE, MeshBuilder, PROP_L, PROP_R, flame, ghostTail, glowPart, jaggedRing, wisp, type BuiltGeometry, type GhostJoints, type Ring } from '../ghost/base';
import { HEAD, robeUv, faceUv } from './face';

export const JOINTS: GhostJoints = {
  hips: [0, 0.72, 0], spine: [0, 0.8, 0], head: [0, 1.32, 0],
  arm: [0.235, 1.2, 0], fore: [0.235, 1.01, 0], hand: [0.235, 0.835, 0], finger: [0.235, 0.742, 0.036],
  palm: [0.235, 0.78, 0.004], headCentre: [0, 1.46, 0.01],
  propR: [0.235, 0.78, 0.004], propL: [0.235, 0.78, 0.004],
  sole: [0.04, 0.12, -0.13],
};

const col = (hex: string) => new THREE.Color(hex);
const C = {
  void: col('#1c1a26'), robe: col('#4a3578'), robeDark: col('#2e2150'), robeInside: col('#221839'),
  hat: col('#3a3d74'), hatLight: col('#4c5090'), band: col('#6c4c9e'), bandLight: col('#8a6cbf'),
  hand: col('#b8a58e'), hand2: col('#9c8a74'),
  tail: col('#9cc9ec'), tailTip: col('#e4f6ff'),
  wood: col('#7a5232'), woodDark: col('#5a3a22'), straw: col('#d3a85a'), strawDark: col('#a57a36'), binding: col('#6e4a2a'),
  orb: col('#cfe6ff'), bolt: col('#ffd43a'), boltCore: col('#fff3b0'),
  fire: col('#3d86ff'), fireTip: col('#c4ecff'), wisp: col('#5aa8ff'),
};

const smooth = THREE.MathUtils.smoothstep;
const WHITE = new THREE.Color(1, 1, 1);
const around = (x: number, z: number) => Math.abs(Math.atan2(x, z)) / Math.PI;

export function buildBody(): BuiltGeometry {
  const b = new MeshBuilder();
  const M = new THREE.Matrix4();

  // ================================================================ the tail (inside the robe down to a curled point)
  ghostTail(b, { top: 0.88, tipY: 0.12, hw: 0.22, hd: 0.19, color: C.tail, tipColor: C.tailTip, curl: 1.4 });

  // ================================================================ robe: striped, flaring to a ragged hem
  b.begin(); b.setColor(WHITE); b.texMix = 1;
  b.skin = (_x, y) => { b.boneA = BONE.spine; b.boneB = BONE.hips; b.weightB = 1 - smooth(y, 0.85, 1.0); };
  b.uvFn = (x, y, z, out) => { robeUv(around(x, z), y, out); };
  {
    const rings: Ring[] = [
      { y: 0.7, hw: 0.262, hd: 0.205, r: 0.13 },
      { y: 0.83, hw: 0.236, hd: 0.182, r: 0.12 },
      { y: 0.98, hw: 0.208, hd: 0.154, r: 0.1 },
      { y: 1.12, hw: 0.196, hd: 0.142, r: 0.09 },
      { y: 1.23, hw: 0.2, hd: 0.142, r: 0.085 },
      { y: 1.29, hw: 0.165, hd: 0.118, r: 0.07 },
      { y: 1.33, hw: 0.085, hd: 0.075, r: 0.06 },
    ];
    b.loft(rings, { seg: 4, subX: 2, subZ: 2 });
  }
  b.end(50);
  b.uvFn = null; b.texMix = 0;
  jaggedRing(b, { y: 0.705, hw: 0.262, hd: 0.205, n: 16, len: 0.08, dir: -1, flare: 0.08, color: C.robeDark });
  b.skin = null;

  // ================================================================ jagged collar, around the neck and over the shoulders
  b.setBone(BONE.spine);
  b.begin(); b.setColor(C.robeDark);
  b.loft(boxRings(1.255, 1.34, 0.17, 0.125, 0.08, 0.01, 0.01, 2), { seg: 3, subX: 2 });
  b.end(50);
  jaggedRing(b, { y: 1.3, hw: 0.215, hd: 0.158, n: 14, len: 0.1, dir: -1, flare: 0.1, color: C.robeDark });
  jaggedRing(b, { y: 1.33, hw: 0.16, hd: 0.122, n: 12, len: 0.075, dir: 1, flare: 0.05, color: C.robeDark });

  // ================================================================ head: a dark void, the glowing eyes painted in front
  b.begin(); b.setBone(BONE.head); b.setColor(WHITE);
  b.uvFn = (x, y, z, out) => { faceUv(x, y, out); b.texMix = z > 0.05 ? 1 : 0; b.faceFlag = b.texMix; };
  b.tint = (_x, _y, z, c) => { if (z <= 0.05) c.copy(C.void); };
  b.loft(boxRings(HEAD.y0, 1.6, HEAD.hw, 0.14, 0.09, 0.06, 0.05, 3, 0, 0.0), { seg: 4, subX: 2 });
  b.end(50);
  b.uvFn = null; b.tint = null; b.texMix = 0; b.faceFlag = 0;

  // ================================================================ hat: a wide drooping brim, a crooked cone, a violet band
  b.begin(); b.setColor(C.hat);
  b.warp = (p) => { const d = Math.hypot(p.x, p.z) / 0.37; p.y -= 0.035 * d * d; };
  b.loft([
    { y: 1.58, hw: 0.37, hd: 0.37, r: 0.37 },
    { y: 1.6, hw: 0.37, hd: 0.37, r: 0.37 },
  ], { seg: 6 });
  b.warp = null;
  b.end(50);
  b.begin();
  {
    const cone: [number, number, number, number, THREE.Color][] = [
      [1.6, 0.19, 0, 0, C.hat], [1.7, 0.166, 0, -0.004, C.hat], [1.82, 0.128, 0.004, -0.014, C.hat],
      [1.94, 0.088, 0.022, -0.04, C.hatLight], [2.03, 0.056, 0.06, -0.085, C.hatLight], [2.08, 0.032, 0.115, -0.135, C.hat],
      [2.095, 0.008, 0.165, -0.17, C.hat],
    ];
    b.loft(cone.map(([y, r, cx, cz, color]) => ({ y, hw: r, hd: r, r, cx, cz, color })), { seg: 4 });
  }
  b.end(40);
  b.begin(); b.setColor(C.band);
  b.loft([
    { y: 1.6, hw: 0.196, hd: 0.196, r: 0.196, color: C.band },
    { y: 1.635, hw: 0.188, hd: 0.188, r: 0.188, color: C.bandLight },
    { y: 1.665, hw: 0.181, hd: 0.181, r: 0.181, color: C.band },
  ], { seg: 4, capBottom: false, capTop: false });
  b.end(40);

  // ================================================================ arms: wide striped sleeves with ragged cuffs, bony hands
  for (const s of [1, -1]) {
    const armB = s > 0 ? BONE.armL : BONE.armR, foreB = s > 0 ? BONE.foreL : BONE.foreR, handB = s > 0 ? BONE.handL : BONE.handR;
    b.setTransform(s > 0 ? null : M.clone().makeScale(-1, 1, 1));
    const cx = JOINTS.arm[0];
    b.begin(); b.setColor(WHITE); b.texMix = 1;
    b.skin = (_x, y) => { b.boneA = armB; b.boneB = foreB; b.weightB = 1 - smooth(y, 0.97, 1.05); };
    b.uvFn = (x, y, z, out) => { robeUv(around(Math.abs(x) - cx, z), y + 0.1, out); };
    {
      const rings: Ring[] = [];
      for (const [y, w] of [[0.83, 0.088], [0.9, 0.078], [0.98, 0.068], [1.06, 0.06], [1.15, 0.058], [1.22, 0.056]] as const) rings.push({ y, hw: w, hd: w * 1.05, r: w * 0.7, cx, cz: 0.004 });
      const yTop = 1.272, rt = 0.045;
      for (let k = 1; k <= 3; k++) { const a = (k / 3) * Math.PI / 2, inset = rt * (1 - Math.cos(a)); rings.push({ y: yTop - rt * (1 - Math.sin(a)), hw: 0.056 - inset, hd: 0.059 - inset, r: Math.max(0.04 - inset * 0.5, 0.008), cx, cz: 0.004 }); }
      b.loft(rings, { seg: 3, capBottom: false });
    }
    b.end(50);
    b.uvFn = null; b.texMix = 0;
    b.setBone(foreB);
    b.begin(); b.setColor(C.robeInside);
    b.loft([{ y: 0.86, hw: 0.06, hd: 0.064, r: 0.045, cx, cz: 0.004 }, { y: 0.831, hw: 0.084, hd: 0.088, r: 0.06, cx, cz: 0.004 }], { seg: 3, capTop: true, capBottom: false });
    b.end(60);
    jaggedRing(b, { y: 0.835, hw: 0.088, hd: 0.092, cx, cz: 0.004, n: 9, len: 0.05, dir: -1, flare: 0.12, color: C.robeDark });
    // the hand: bony, a little grey
    b.setBone(handB);
    b.begin(); b.setColor(C.hand);
    b.loft(boxRings(0.725, 0.85, 0.042, 0.05, 0.03, 0.03, 0.02, 2, cx, 0.006), { seg: 2 });
    b.end();
    b.begin(); b.setColor(C.hand2);
    b.loft(boxRings(0.75, 0.825, 0.018, 0.019, 0.016, 0.016, 0.012, 1, cx + 0.01, 0.054), { seg: 2 });
    b.end();
  }
  b.setTransform(null); b.skin = null;

  // ================================================================ right hand: the lightning bolt (glows), thrust forward and up
  {
    const p0 = new THREE.Vector3(-JOINTS.palm[0], JOINTS.palm[1], JOINTS.palm[2] + 0.03);
    const dir = new THREE.Vector3(0, 0.55, 0.84).normalize();
    b.setBone(PROP_R);
    glowPart(b, 1, () => {
      // three zigzag strokes, wide to thin, lighter at the core
      const pts = [p0.clone()];
      const side = new THREE.Vector3(1, 0, 0);
      const steps: [number, number][] = [[0.17, 0.07], [0.13, -0.08], [0.19, 0.07]];
      for (const [len, off] of steps) pts.push(pts[pts.length - 1].clone().addScaledVector(dir, len).addScaledVector(side, off));
      for (let i = 0; i < 3; i++) {
        const a = pts[i], c = pts[i + 1], d = c.clone().sub(a), L = d.length();
        const m = new THREE.Matrix4().makeTranslation(a.x, a.y, a.z)
          .multiply(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())));
        b.setTransform(m);
        b.begin(); b.setColor(C.bolt);
        const w0 = 0.048 - i * 0.012, w1 = 0.036 - i * 0.012;
        b.loft([
          { y: -0.012, hw: w0, hd: 0.012, r: 0.008, color: C.bolt },
          { y: L * 0.5, hw: (w0 + w1) / 2, hd: 0.013, r: 0.008, color: C.boltCore },
          { y: L + 0.012, hw: Math.max(w1, 0.004), hd: 0.01, r: 0.004, color: C.bolt },
        ], { seg: 1 });
        b.end(40);
      }
      b.setTransform(null);
    });
  }

  // ================================================================ left hand: the gnarled staff with a glowing orb
  {
    const x0 = JOINTS.palm[0] + 0.004, z0 = JOINTS.palm[2] + 0.05;
    b.setBone(PROP_L);
    b.begin();
    {
      const rings: Ring[] = [];
      const n = 12;
      for (let i = 0; i <= n; i++) {
        const t = i / n, y = 0.42 + 1.01 * t;
        const r = 0.017 + 0.006 * Math.abs(Math.sin(t * 17)) + (t > 0.9 ? 0.006 : 0);
        rings.push({ y, hw: r, hd: r, r, cx: x0 + 0.012 * Math.sin(t * 11), cz: z0 + 0.01 * Math.cos(t * 9), color: i % 3 === 0 ? C.woodDark : C.wood });
      }
      b.loft(rings, { seg: 2 });
    }
    b.end(40);
    // three crooked prongs cradling the orb
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2 + 0.4;
      b.begin(); b.setColor(C.woodDark);
      const rings: Ring[] = [];
      for (let i = 0; i <= 4; i++) {
        const t = i / 4, r = 0.012 * (1 - 0.7 * t);
        rings.push({ y: 1.42 + 0.13 * t, hw: r, hd: r, r, cx: x0 + Math.sin(a) * 0.05 * Math.sin(t * Math.PI * 0.8), cz: z0 + Math.cos(a) * 0.05 * Math.sin(t * Math.PI * 0.8) });
      }
      b.loft(rings, { seg: 1 });
      b.end(40);
    }
    glowPart(b, 1, () => {
      b.begin(); b.setColor(C.orb);
      const R = 0.048;
      b.loft(boxRings(1.49 - R, 1.49 + R, R, R, R, R, R, 4, x0, z0), { seg: 3 });
      b.end(70);
    });
  }

  // ================================================================ the broom she rides, its bristles on blue fire
  {
    b.setBone(BONE.hips);
    const lift = 0.36, tilt = 0.12;
    const frame = new THREE.Matrix4().makeTranslation(0.02, lift, 0).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2 + tilt));
    // the shaft along local +Y = forward (+Z) and a little up
    b.setTransform(frame);
    b.begin();
    {
      const rings: Ring[] = [];
      for (let i = 0; i <= 8; i++) {
        const t = i / 8, y = -0.5 + 1.08 * t, r = 0.02 + 0.004 * Math.sin(t * 13);
        rings.push({ y, hw: r, hd: r, r, cx: 0.006 * Math.sin(t * 7), color: i % 4 === 0 ? C.woodDark : C.wood });
      }
      b.loft(rings, { seg: 2 });
    }
    b.end(40);
    // bristles: a binding, then a flared bundle toward the back
    b.begin(); b.setColor(C.binding);
    b.loft([{ y: -0.52, hw: 0.034, hd: 0.034, r: 0.034 }, { y: -0.46, hw: 0.034, hd: 0.034, r: 0.034 }], { seg: 2 });
    b.end(40);
    b.begin();
    b.loft([
      { y: -0.5, hw: 0.04, hd: 0.035, r: 0.035, color: C.straw },
      { y: -0.62, hw: 0.075, hd: 0.06, r: 0.055, color: C.straw },
      { y: -0.74, hw: 0.11, hd: 0.075, r: 0.06, color: C.strawDark },
      { y: -0.8, hw: 0.115, hd: 0.07, r: 0.05, color: C.strawDark },
    ], { seg: 2 });
    b.end(40);
    b.setTransform(null);
    // blue flames licking out of the bristles, backwards and up
    const back = new THREE.Vector3(0, -0.74, 0).applyMatrix4(frame);
    for (const [dx, dy, len, w] of [[0, 0.03, 0.34, 0.12], [0.06, 0.0, 0.26, 0.09], [-0.06, 0.01, 0.28, 0.09], [0.0, -0.04, 0.22, 0.08]] as const) {
      flame(b, BONE.hips, [back.x + dx, back.y + dy, back.z], [dx * 2, 0.7, -0.75], len, w, 0.05, C.fire, C.fireTip);
    }
  }

  // ================================================================ two blue will-o'-wisps
  wisp(b, BONE.spine, [0.47, 1.42, -0.04], 0.16, C.wisp, 0);
  wisp(b, BONE.spine, [-0.45, 1.66, -0.1], 0.13, C.wisp, 0.5);

  return b.build();
}
