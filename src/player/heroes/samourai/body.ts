/**
 * The body of « Le Samouraï », modelled in code from the drawing: a samurai ghost. Red lamellar armour (dō) over a
 * dark navy under-cloth, a blue sash, big stepped red shoulder guards (sode), a skirt of hanging red plates
 * (kusazuri) over torn dark cloth; a dark-iron helmet (kabuto) with a flaring red neck guard, silver crescent horns
 * (kuwagata) and a round crest; a black mask with two glowing cyan eyes; armoured forearms, dark gloves, a katana
 * in each hand and two more sword hilts crossing behind his back; violet flame wings, violet-blue will-o'-wisps,
 * and no legs: a long pale violet-blue ghost tail.
 *
 * Ghost base (../ghost/base.ts): Le Fidèle's skeleton and mesh builder, the tail / wisp / flame / glow helpers.
 */
import * as THREE from 'three/webgpu';
import { boxRings } from '../fidele/build';
import { BONE, MeshBuilder, PROP_L, PROP_R, flame, ghostTail, jaggedRing, wisp, type BuiltGeometry, type GhostJoints, type Ring } from '../ghost/base';
import { DO, HEAD, doUv, faceUv, kusaUv } from './face';

export const JOINTS: GhostJoints = {
  hips: [0, 0.74, 0], spine: [0, 0.82, 0], head: [0, 1.37, 0],
  arm: [0.28, 1.2, 0], fore: [0.28, 1.01, 0], hand: [0.28, 0.835, 0], finger: [0.28, 0.742, 0.036],
  palm: [0.28, 0.78, 0.004], headCentre: [0, 1.49, 0.01],
  propR: [0.28, 0.78, 0.004], propL: [0.28, 0.78, 0.004],
  sole: [0.04, 0.12, -0.13],
};

/** Direction of the left blade in the bind pose (the right one is mirrored): forward, a bit up and out. */
export const BLADE = [0.1, 0.38, 0.92] as const;

const col = (hex: string) => new THREE.Color(hex);
const C = {
  red: col('#a3352d'), redDark: col('#7a2622'), gold: col('#c9a046'), goldDark: col('#9c7a2e'),
  navy: col('#2b3350'), navyDark: col('#20263c'), obi: col('#4d6994'), obiLight: col('#6482ad'), obiDark: col('#3b5277'),
  iron: col('#3a3f4b'), ironLight: col('#4f5664'), mask: col('#24262f'),
  silver: col('#c3c9d4'), silverLight: col('#e2e7ee'), silverDark: col('#8d95a3'),
  glove: col('#4b423f'), glove2: col('#3c3533'),
  steel: col('#a2abba'), steelDark: col('#7b8494'), edge: col('#e4ebf2'),
  wrap: col('#23252f'), wrapLight: col('#59536b'), saya: col('#2a2433'), sayaLight: col('#3d3449'),
  tail: col('#a3a9f0'), tailTip: col('#e6eaff'),
  wing: col('#5b30cc'), wingTip: col('#b9a0ff'), wisp: col('#8f78ff'),
};

const smooth = THREE.MathUtils.smoothstep;
const WHITE = new THREE.Color(1, 1, 1);
const around = (x: number, z: number) => Math.abs(Math.atan2(x, z)) / Math.PI;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

// ====================================================================================== local helpers

interface Level { y: number; hw: number; hd: number; cx?: number; cz?: number; color?: THREE.Color }

/**
 * A curved plate: the band of an elliptic cylinder between the angles `t0` … `t1` (0 = +Z in front, π/2 = +X),
 * through `levels` listed from the top down, `thick` thick (inwards). Closed box, current bone / skin / uv hooks.
 */
function arcBand(b: MeshBuilder, o: { levels: Level[]; t0: number; t1: number; n: number; thick: number; color: THREE.Color; crease?: number }): void {
  b.begin(); b.setColor(o.color);
  const O: number[][] = [], I: number[][] = [];
  for (let i = 0; i <= o.n; i++) {
    const t = o.t0 + ((o.t1 - o.t0) * i) / o.n, s = Math.sin(t), c = Math.cos(t);
    O.push([]); I.push([]);
    for (const L of o.levels) {
      const cx = L.cx ?? 0, cz = L.cz ?? 0, k = L.color ?? o.color;
      O[i].push(b.v(cx + s * L.hw, L.y, cz + c * L.hd, k));
      I[i].push(b.v(cx + s * (L.hw - o.thick), L.y, cz + c * (L.hd - o.thick), k));
    }
  }
  const nl = o.levels.length;
  for (let i = 0; i < o.n; i++) {
    for (let k = 0; k < nl - 1; k++) {
      b.quad(O[i + 1][k + 1], O[i + 1][k], O[i][k], O[i][k + 1]);
      b.quad(I[i][k + 1], I[i][k], I[i + 1][k], I[i + 1][k + 1]);
    }
    b.quad(O[i][0], O[i + 1][0], I[i + 1][0], I[i][0]);
    b.quad(I[i][nl - 1], I[i + 1][nl - 1], O[i + 1][nl - 1], O[i][nl - 1]);
  }
  for (let k = 0; k < nl - 1; k++) {
    b.quad(I[0][k], I[0][k + 1], O[0][k + 1], O[0][k]);
    b.quad(O[o.n][k], O[o.n][k + 1], I[o.n][k + 1], I[o.n][k]);
  }
  b.end(o.crease ?? 50);
}

/**
 * A swept tube along `path`: at each point the cross-section `section(i)` — (s, n) pairs counter-clockwise, s along
 * S = `nrm` × tangent, n along N = tangent × S — coloured by `color(i, k)`. Both ends capped.
 */
function sweep(b: MeshBuilder, path: THREE.Vector3[], nrm: THREE.Vector3, section: (i: number) => readonly (readonly [number, number])[], color: (i: number, k: number) => THREE.Color, crease = 50): void {
  b.begin();
  const rings: number[][] = [];
  const T = new THREE.Vector3(), S = new THREE.Vector3(), N = new THREE.Vector3();
  for (let i = 0; i < path.length; i++) {
    T.subVectors(path[Math.min(i + 1, path.length - 1)], path[Math.max(i - 1, 0)]).normalize();
    S.crossVectors(nrm, T).normalize();
    N.crossVectors(T, S);
    const p = path[i];
    rings.push(section(i).map(([s, n], k) => b.v(p.x + S.x * s + N.x * n, p.y + S.y * s + N.y * n, p.z + S.z * s + N.z * n, color(i, k))));
  }
  const m = rings[0].length;
  for (let i = 0; i < rings.length - 1; i++) {
    const a = rings[i], c = rings[i + 1];
    for (let k = 0; k < m; k++) b.quad(a[k], a[(k + 1) % m], c[(k + 1) % m], c[k]);
  }
  const f = rings[0], l = rings[rings.length - 1];
  for (let k = 1; k < m - 1; k++) { b.tri(f[0], f[k + 1], f[k]); b.tri(l[0], l[k], l[k + 1]); }
  b.end(crease);
}

/** n-gon cross-section (radii `rs` along S, `rn` along N). */
const ngon = (n: number, rs: number, rn: number, phase = 0) => Array.from({ length: n }, (_, k) => {
  const a = phase + (k / n) * Math.PI * 2;
  return [Math.cos(a) * rs, Math.sin(a) * rn] as const;
});

/** Path from `p` along `d`, at the distances `ts`. */
const along = (p: THREE.Vector3, d: THREE.Vector3, ts: number[]) => ts.map((t) => p.clone().addScaledVector(d, t));

/**
 * A katana held in a fist at `palm`, the blade along `d` (unit), the edge toward `edgeSide` (unit, ⟂ d). Built
 * with the current bone. ≈ 0.75 m: wrapped handle 0.2 m, a gold guard, a slightly curved 0.55 m blade.
 */
function katana(b: MeshBuilder, palm: THREE.Vector3, d: THREE.Vector3, edgeSide: THREE.Vector3): void {
  const thick = new THREE.Vector3().crossVectors(d, edgeSide).normalize(); // nrm with nrm × d = edgeSide
  const prev = b.outline;
  // handle: diamond wrap (alternating colours), a gold pommel
  b.outline = 0.6;
  const hp = along(palm, d, [-0.1, -0.055, -0.01, 0.035, 0.08]);
  sweep(b, hp, thick, () => ngon(6, 0.0165, 0.0135), (i, k) => ((i + k) % 2 ? C.wrapLight : C.wrap), 70);
  sweep(b, along(palm, d, [-0.114, -0.098]), thick, () => ngon(6, 0.019, 0.016), () => C.gold, 70);
  // guard (tsuba) and collar (habaki)
  sweep(b, along(palm, d, [0.08, 0.092]), thick, () => ngon(8, 0.036, 0.031, Math.PI / 8), (_i, k) => (k % 2 ? C.goldDark : C.gold), 60);
  sweep(b, along(palm, d, [0.09, 0.115]), thick, () => ngon(4, 0.019, 0.008), () => C.gold, 60);
  // blade: tip curving toward the back (away from the edge), a pale edge fading into the steel
  b.outline = 0.45;
  const n = 8, L = 0.55, start = 0.11;
  const path: THREE.Vector3[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    path.push(palm.clone().addScaledVector(d, start + L * t).addScaledVector(edgeSide, -0.045 * t * t));
  }
  sweep(b, path, thick, (i) => {
    const t = i / n, w = i === n ? 0.006 : 0.031 - 0.007 * t, sh = i === n ? -0.008 : 0, th = 0.0085 * (i === n ? 0.4 : 1);
    return [[w * 0.5 + sh, 0], [-w * 0.1 + sh, th * 0.5], [-w * 0.5 + sh, 0], [-w * 0.1 + sh, -th * 0.5]];
  }, (_i, k) => (k === 0 ? C.edge : k === 2 ? C.steelDark : C.steel), 40);
  b.outline = prev;
}

/** A sword in its scabbard slung across the back: scabbard from `a` to `b2`, the hilt continuing past `b2`. */
function backSword(b: MeshBuilder, a: THREE.Vector3, top: THREE.Vector3, nrm: THREE.Vector3): void {
  const d = top.clone().sub(a).normalize(), L = top.distanceTo(a);
  sweep(b, along(a, d, [0, 0.03, L * 0.5, L]), nrm, (i) => ngon(6, i === 0 ? 0.014 : 0.024, 0.014), (i) => (i === 3 ? C.gold : i === 1 ? C.sayaLight : C.saya), 60);
  sweep(b, along(top, d, [0.0, 0.012]), nrm, () => ngon(8, 0.036, 0.031, Math.PI / 8), (_i, k) => (k % 2 ? C.goldDark : C.gold), 60);
  sweep(b, along(top, d, [0.012, 0.06, 0.11, 0.16, 0.2]), nrm, () => ngon(6, 0.017, 0.014), (i, k) => ((i + k) % 2 ? C.wrapLight : C.wrap), 70);
  sweep(b, along(top, d, [0.2, 0.214]), nrm, () => ngon(6, 0.019, 0.016), () => C.gold, 70);
}

// ====================================================================================== the body

export function buildBody(): BuiltGeometry {
  const b = new MeshBuilder();
  const M = new THREE.Matrix4();
  const torsoSkin = (_x: number, y: number) => { b.boneA = BONE.spine; b.boneB = BONE.hips; b.weightB = 1 - smooth(y, 0.8, 0.95); };

  // ================================================================ the tail (from under the skirt to a curled point)
  ghostTail(b, { top: 0.8, tipY: 0.1, hw: 0.215, hd: 0.175, color: C.tail, tipColor: C.tailTip, curl: 1.5 });

  // ================================================================ torn dark cloth under the skirt
  b.setBone(BONE.hips);
  b.begin(); b.setColor(C.navy);
  b.loft([
    { y: 0.6, hw: 0.236, hd: 0.186, r: 0.12, color: C.navyDark },
    { y: 0.74, hw: 0.214, hd: 0.166, r: 0.11 },
    { y: 0.86, hw: 0.196, hd: 0.15, r: 0.1 },
  ], { seg: 3, capBottom: false, capTop: false });
  b.end(50);
  jaggedRing(b, { y: 0.605, hw: 0.236, hd: 0.186, n: 14, len: 0.13, dir: -1, flare: 0.1, color: C.navyDark });

  // ================================================================ breastplate (dō): stepped rows of plates
  b.begin(); b.setColor(WHITE); b.texMix = 1;
  b.skin = torsoSkin;
  b.uvFn = (x, y, z, out) => { doUv(around(x, z), y, out); };
  {
    const prof = [[0.84, 0.19, 0.145], [0.95, 0.196, 0.15], [1.08, 0.21, 0.158], [1.2, 0.216, 0.162], [1.315, 0.2, 0.152]];
    const at = (y: number, out = 0): Ring => {
      let i = 0;
      while (i < prof.length - 2 && y > prof[i + 1][0]) i++;
      const [y0, w0, d0] = prof[i], [y1, w1, d1] = prof[i + 1], t = THREE.MathUtils.clamp((y - y0) / (y1 - y0), 0, 1);
      const hw = w0 + (w1 - w0) * t + out, hd = d0 + (d1 - d0) * t + out;
      return { y, hw, hd, r: hd * 0.62 };
    };
    const rings: Ring[] = [at(0.84)];
    const p = DO.plates;
    for (let i = 0; i < p.length - 1; i++) { rings.push(at(p[i], 0.009)); rings.push(at(p[i + 1] - 0.003)); }
    rings.push(at(p[p.length - 1], 0.008), at(DO.munaita - 0.004, 0.004));
    rings.push({ y: 1.322, hw: 0.186, hd: 0.142, r: 0.09 }, { y: 1.345, hw: 0.145, hd: 0.115, r: 0.08 }, { y: 1.362, hw: 0.09, hd: 0.08, r: 0.06 });
    b.loft(rings, { seg: 3, subX: 2, subZ: 2, capBottom: false });
  }
  b.end(50);
  b.uvFn = null; b.texMix = 0;

  // ================================================================ the blue sash (obi), knotted at the front
  b.begin(); b.setColor(C.obi);
  b.loft([
    { y: 0.83, hw: 0.204, hd: 0.158, r: 0.1, color: C.obiDark },
    { y: 0.86, hw: 0.21, hd: 0.164, r: 0.1, color: C.obi },
    { y: 0.895, hw: 0.212, hd: 0.165, r: 0.1, color: C.obiLight },
    { y: 0.935, hw: 0.204, hd: 0.158, r: 0.1, color: C.obi },
  ], { seg: 3, subX: 2, capBottom: false, capTop: false });
  b.end(60);
  b.begin(); b.setColor(C.obiLight);
  b.loft(boxRings(0.845, 0.925, 0.03, 0.02, 0.014, 0.012, 0.012, 1, 0.075, 0.162), { seg: 2 });
  b.end(50);
  for (const [x, a] of [[0.06, -0.25], [0.095, 0.3]] as const) {
    b.setTransform(M.clone().makeTranslation(x, 0.85, 0.168).multiply(new THREE.Matrix4().makeRotationZ(a)));
    b.begin(); b.setColor(C.obi);
    b.loft([{ y: -0.12, hw: 0.016, hd: 0.007, r: 0.005, color: C.obiDark }, { y: 0, hw: 0.024, hd: 0.008, r: 0.005 }], { seg: 1 });
    b.end(50);
  }
  b.setTransform(null); b.skin = null;

  // ================================================================ the skirt of hanging plates (kusazuri)
  b.setBone(BONE.hips);
  {
    const levels: Level[] = [
      { y: 0.91, hw: 0.222, hd: 0.174 },
      { y: 0.76, hw: 0.252, hd: 0.2 },
      { y: 0.59, hw: 0.286, hd: 0.23 },
    ];
    const panels = [[0.03, 0.74], [0.8, 1.5], [1.56, 2.3], [2.36, 3.11]];
    b.texMix = 1;
    for (const [a0, a1] of panels) {
      for (const s of [1, -1]) {
        const t0 = s > 0 ? a0 : -a1, t1 = s > 0 ? a1 : -a0;
        b.uvFn = (x, y, z, out) => { kusaUv((Math.atan2(x, z) - t0) / (t1 - t0), y, out); };
        arcBand(b, { levels, t0, t1, n: 3, thick: 0.022, color: WHITE });
      }
    }
    b.uvFn = null; b.texMix = 0;
  }

  // ================================================================ neck: the dark under-cloth collar
  b.setBone(BONE.spine);
  b.begin(); b.setColor(C.navy);
  b.loft(boxRings(1.3, 1.42, 0.09, 0.085, 0.075, 0, 0.02, 2), { seg: 3, capBottom: false });
  b.end(50);

  // ================================================================ head: the mask, eyes painted in front
  b.begin(); b.setBone(BONE.head); b.setColor(WHITE);
  b.uvFn = (x, y, z, out) => { faceUv(x, y, out); b.texMix = z > 0.06 ? 1 : 0; b.faceFlag = b.texMix; };
  b.tint = (_x, _y, z, c) => { if (z <= 0.06) c.copy(C.mask); };
  b.loft(boxRings(HEAD.y0, 1.6, HEAD.hw, 0.13, 0.08, 0.05, 0.03, 3, 0, 0.0), { seg: 3, subX: 2 });
  b.end(50);
  b.uvFn = null; b.tint = null; b.texMix = 0; b.faceFlag = 0;

  // ================================================================ helmet (kabuto): iron bowl, visor, neck guard, crest, horns
  b.begin(); b.setColor(C.iron);
  b.loft([
    { y: 1.555, hw: 0.16, hd: 0.168, r: 0.15, cz: -0.008 },
    { y: 1.64, hw: 0.158, hd: 0.166, r: 0.15, cz: -0.008 },
    { y: 1.7, hw: 0.138, hd: 0.146, r: 0.13, cz: -0.008, color: C.ironLight },
    { y: 1.742, hw: 0.098, hd: 0.104, r: 0.095, cz: -0.008, color: C.ironLight },
    { y: 1.762, hw: 0.05, hd: 0.054, r: 0.05, cz: -0.008 },
    { y: 1.768, hw: 0.012, hd: 0.012, r: 0.012, cz: -0.008 },
  ], { seg: 4, subX: 1 });
  b.end(48);
  // a small knob on top
  b.begin(); b.setColor(C.silverDark);
  b.loft(boxRings(1.76, 1.79, 0.022, 0.022, 0.022, 0.008, 0.012, 2, 0, -0.008), { seg: 2 });
  b.end(60);
  // visor (mabizashi) shading the eyes
  arcBand(b, { levels: [{ y: 1.6, hw: 0.168, hd: 0.176, cz: -0.008 }, { y: 1.575, hw: 0.198, hd: 0.214, cz: -0.008 }], t0: -1.15, t1: 1.15, n: 6, thick: 0.014, color: C.iron });
  // neck guard (shikoro): three flaring rows of red plates with gold edges, round the back of the head
  for (let r = 0; r < 3; r++) {
    const y0 = 1.585 - r * 0.058, y1 = y0 - 0.075, w0 = 0.168 + r * 0.035, w1 = w0 + 0.042;
    arcBand(b, {
      levels: [
        { y: y0, hw: w0, hd: w0 + 0.006, cz: -0.01 },
        { y: y1 + 0.013, hw: w1 - 0.007, hd: w1 - 0.001, cz: -0.01 },
        { y: y1, hw: w1, hd: w1 + 0.006, cz: -0.01, color: C.gold },
      ], t0: 1.05, t1: Math.PI * 2 - 1.05, n: 8, thick: 0.014, color: r === 0 ? C.redDark : C.red,
    });
  }
  // turned-back flaps (fukigaeshi) on either side of the face
  for (const s of [1, -1]) {
    const t0 = s > 0 ? 0.72 : -1.18, t1 = s > 0 ? 1.18 : -0.72;
    arcBand(b, {
      levels: [
        { y: 1.62, hw: 0.172, hd: 0.18, cz: -0.01 },
        { y: 1.5, hw: 0.262, hd: 0.25, cz: -0.01 },
        { y: 1.49, hw: 0.268, hd: 0.255, cz: -0.01, color: C.gold },
      ], t0, t1, n: 3, thick: 0.016, color: C.red,
    });
  }
  // the round crest (maedate) at the front, the crescent horns (kuwagata) rising from it
  b.outline = 0.6;
  sweep(b, along(V(0, 1.655, 0.155), V(0, 0, 1), [0, 0.022]), V(1, 0, 0), () => ngon(10, 0.04, 0.04), (i, k) => (i === 1 && k % 3 === 0 ? C.silverLight : C.silver), 60);
  sweep(b, along(V(0, 1.655, 0.176), V(0, 0, 1), [0, 0.008]), V(1, 0, 0), () => ngon(8, 0.02, 0.02), () => C.silverDark, 60);
  for (const s of [1, -1]) {
    const pts = [[0.022, 1.665, 0.172], [0.075, 1.715, 0.168], [0.135, 1.78, 0.155], [0.178, 1.855, 0.137], [0.196, 1.93, 0.116], [0.188, 1.995, 0.095], [0.16, 2.045, 0.078]];
    const path = pts.map(([x, y, z]) => V(s * x, y, z));
    const wd = [0.05, 0.062, 0.06, 0.05, 0.036, 0.02, 0.004];
    sweep(b, path, V(0, -0.15, 1).normalize(), (i) => [[wd[i] * 0.5, 0], [0, 0.007], [-wd[i] * 0.5, 0], [0, -0.007]], (_i, k) => (k === 1 ? C.silverLight : k === 3 ? C.silverDark : C.silver), 40);
  }
  b.outline = 1;

  // ================================================================ shoulder guards (sode): four stepped rows of red plates
  for (const s of [1, -1]) {
    const armB = s > 0 ? BONE.armL : BONE.armR;
    b.setTransform(s > 0 ? null : M.clone().makeScale(-1, 1, 1));
    b.skin = (_x, y) => { b.boneA = armB; b.boneB = BONE.spine; b.weightB = smooth(y, 1.12, 1.3); };
    const cx = JOINTS.arm[0] + 0.012;
    for (let r = 0; r < 4; r++) {
      const y0 = 1.335 - r * 0.074, y1 = y0 - 0.1, w0 = 0.098 + r * 0.013, w1 = w0 + 0.024;
      arcBand(b, {
        levels: [
          { y: y0, hw: w0, hd: w0 * 1.2, cx },
          { y: y1 + 0.014, hw: w1 - 0.004, hd: (w1 - 0.004) * 1.2, cx },
          { y: y1, hw: w1, hd: w1 * 1.2, cx, color: C.gold },
        ], t0: 0.25, t1: 2.85, n: 4, thick: 0.016, color: r === 0 ? C.redDark : C.red,
      });
    }
  }
  b.setTransform(null); b.skin = null;

  // ================================================================ arms: navy sleeves, armoured forearms, dark gloves
  for (const s of [1, -1]) {
    const armB = s > 0 ? BONE.armL : BONE.armR, foreB = s > 0 ? BONE.foreL : BONE.foreR, handB = s > 0 ? BONE.handL : BONE.handR;
    b.setTransform(s > 0 ? null : M.clone().makeScale(-1, 1, 1));
    const cx = JOINTS.arm[0];
    b.begin(); b.setColor(C.navy);
    b.skin = (_x, y) => { b.boneA = armB; b.boneB = foreB; b.weightB = 1 - smooth(y, 0.97, 1.05); };
    {
      const rings: Ring[] = [];
      for (const [y, w] of [[0.86, 0.058], [0.95, 0.062], [1.03, 0.066], [1.12, 0.066], [1.2, 0.064]] as const) rings.push({ y, hw: w, hd: w * 1.05, r: w * 0.8, cx, cz: 0.004 });
      const yTop = 1.262, rt = 0.045;
      for (let k = 1; k <= 3; k++) { const a = (k / 3) * Math.PI / 2, inset = rt * (1 - Math.cos(a)); rings.push({ y: yTop - rt * (1 - Math.sin(a)), hw: 0.064 - inset, hd: 0.067 - inset, r: Math.max(0.05 - inset * 0.5, 0.008), cx, cz: 0.004 }); }
      b.loft(rings, { seg: 2, capBottom: false });
    }
    b.end(50);
    // ragged cloth hanging under the shoulder guard
    b.setBone(armB);
    jaggedRing(b, { y: 1.1, hw: 0.074, hd: 0.078, cx, cz: 0.004, n: 8, len: 0.06, dir: -1, flare: 0.15, color: C.navyDark });
    // forearm guard (kote): red plates, an iron band, a gold cuff at the wrist
    b.setBone(foreB);
    b.begin(); b.setColor(C.red);
    b.loft([
      { y: 0.85, hw: 0.064, hd: 0.068, r: 0.05, cx, cz: 0.006, color: C.gold },
      { y: 0.875, hw: 0.068, hd: 0.072, r: 0.052, cx, cz: 0.006, color: C.gold },
      { y: 0.878, hw: 0.066, hd: 0.07, r: 0.05, cx, cz: 0.006, color: C.red },
      { y: 0.93, hw: 0.07, hd: 0.074, r: 0.052, cx, cz: 0.006, color: C.red },
      { y: 0.933, hw: 0.066, hd: 0.07, r: 0.05, cx, cz: 0.006, color: C.iron },
      { y: 0.95, hw: 0.068, hd: 0.072, r: 0.05, cx, cz: 0.006, color: C.iron },
      { y: 0.953, hw: 0.066, hd: 0.07, r: 0.05, cx, cz: 0.006, color: C.red },
      { y: 1.0, hw: 0.068, hd: 0.072, r: 0.05, cx, cz: 0.006, color: C.red },
    ], { seg: 2, capTop: false });
    b.end(50);
    // the gloved fist (thumb side forward) and its thumb
    b.setBone(handB);
    b.begin(); b.setColor(C.glove);
    b.loft(boxRings(0.725, 0.855, 0.045, 0.052, 0.03, 0.03, 0.02, 2, cx, 0.006), { seg: 2 });
    b.end();
    b.begin(); b.setColor(C.glove2);
    b.loft(boxRings(0.75, 0.83, 0.019, 0.02, 0.016, 0.016, 0.012, 1, cx + 0.012, 0.056), { seg: 2 });
    b.end();
  }
  b.setTransform(null); b.skin = null;

  // ================================================================ a katana in each fist, ready: forward and a bit up
  {
    const down = V(0, -1, 0);
    for (const s of [1, -1]) {
      const d = V(s * BLADE[0], BLADE[1], BLADE[2]).normalize();
      const edge = down.clone().addScaledVector(d, -down.dot(d)).normalize();
      b.setBone(s > 0 ? PROP_L : PROP_R);
      katana(b, V(s * JOINTS.palm[0], JOINTS.palm[1], JOINTS.palm[2]), d, edge);
    }
  }

  // ================================================================ two more swords slung across the back, hilts over the left shoulder
  b.setBone(BONE.spine);
  backSword(b, V(-0.16, 0.98, -0.205), V(0.17, 1.4, -0.215), V(0, 0, -1));
  backSword(b, V(-0.1, 0.92, -0.235), V(0.22, 1.37, -0.25), V(0, 0, -1));

  // ================================================================ violet flame wings, fanning up and back from the shoulder blades
  for (const s of [1, -1]) {
    b.setTransform(s > 0 ? null : M.clone().makeScale(-1, 1, 1));
    const tongues: [number, number, number, number, number, number, number, number][] = [
      // root x, y, z, dir x, y, z, length, width
      [0.07, 1.24, -0.21, 0.32, 0.88, -0.4, 0.82, 0.22],
      [0.09, 1.17, -0.21, 0.66, 0.62, -0.42, 0.66, 0.22],
      [0.1, 1.09, -0.21, 0.86, 0.22, -0.46, 0.5, 0.2],
      [0.09, 1.01, -0.21, 0.74, -0.3, -0.5, 0.34, 0.16],
    ];
    for (const [x, y, z, dx, dy, dz, len, w] of tongues) {
      const dir = V(dx, dy, dz).normalize();
      flame(b, BONE.spine, [x, y, z], [dir.x, dir.y, dir.z], len, w, 0.05, C.wing, C.wingTip);
    }
  }
  b.setTransform(null);

  // ================================================================ violet-blue will-o'-wisps
  wisp(b, BONE.spine, [0.56, 1.66, 0.06], 0.15, C.wisp, 0);
  wisp(b, BONE.spine, [-0.54, 1.78, 0.0], 0.13, C.wisp, 0.35);
  wisp(b, BONE.spine, [-0.58, 0.74, 0.12], 0.14, C.wisp, 0.7);

  return b.build();
}
