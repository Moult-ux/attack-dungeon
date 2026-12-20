/**
 * THE GHOST BASE — shared by the three ghost heroes (« Le Samouraï fantôme », « La Poupée maudite », « La Sorcière
 * fantôme »). A ghost is built exactly like Le Farceur (one skinned geometry from fidele/build.ts + its ink hull,
 * Le Fidèle's hand-made animation for the upper body), with what makes it a ghost done here, once:
 *
 *  - NO LEGS: a wispy tail, built with `ghostTail()`, waves in the vertex shader (both the body and the ink hull),
 *    trails behind when he moves fast, flows up when he falls. The leg bones still exist (the animation drives them)
 *    but nothing is skinned on them.
 *  - FLOATING: the whole model hovers a few centimetres up and bobs slowly.
 *  - WISPS and FLAMES: will-o'-wisps (`wisp()`) bob around him; flame tongues (`flame()`: wings, the broom's fire)
 *    flicker; both glow, more and more as night falls, like the tail's tip and the glowing parts (`glowPart()`).
 *  - PROPS IN HAND: two prop bones, `PROP_R` on the right hand and `PROP_L` on the left one (Le Fidèle's two bandana
 *    tail bones, re-parented). In « La Nuit des Zombies » the right-hand prop disappears while a weapon is in hand.
 *
 * Vertex flags. Parts that are not textured (texMix 0) do not need their UVs, so the base reads them as flags:
 *   uv = (w, -1)        TAIL   w = 0 where it joins the body … 1 at the tip: how much it waves
 *   uv = (phase, -2)    WISP   bobs on its own phase (0…1), glows
 *   uv = (w, -3)        FLAME  flickers by w (0 at the root … 1 at the tip), glows
 *   uv = (k, -4)        GLOW   static glow of strength k (0…1): eyes made of geometry, an orb, a lightning bolt
 * Use the helpers below, they set the flags. A textured face may glow too: `faceGlow` lights the bright pixels of the
 * face tiles (eyes painted on a dark mask), never the dark ones.
 *
 * Skeleton: Le Fidèle's 18 bones (`BONE`), the joints given by each ghost (`GhostJoints`); legs as Le Fidèle's.
 * Hero frame: origin at the feet (the bottom of the tail floats ≈ 0.1 m up), +Z forward, +X = the character's left.
 */
import * as THREE from 'three/webgpu';
import {
  attribute, cameraPosition, cameraProjectionMatrix, float, max, mix, modelWorldMatrix, normalLocal, positionGeometry,
  positionLocal, screenSize, smoothstep, step, texture, uniform, uv, vec3, vec4, vertexColor, sin, min,
} from 'three/tsl';
import type { GameContext } from '../../../core/types';
import type { HeroAnchor, HeroFrame, HeroMetrics, HeroModel, HeroPose } from '../types';
import { createRimLight } from '../shared/materials';
import { HeroRig } from '../shared/rig';
import { Animator } from '../fidele/anim';
import { BONE, BONE_COUNT } from '../fidele/body';
import { MeshBuilder, type BuiltGeometry, type Ring } from '../fidele/build';

export { BONE, BONE_COUNT, MeshBuilder };
export type { BuiltGeometry, Ring };
export type Vec3 = readonly [number, number, number];

/** Prop bones: the right-hand prop hides while a weapon is in hand (zombie world). */
export const PROP_R = BONE.tailA;
export const PROP_L = BONE.tailB;

/** Le Fidèle's legs (the shared animation computes its crouch from them). Nothing is skinned on them. */
const LEGS = { leg: [0.105, 0.7, 0], shin: [0.12, 0.43, 0], foot: [0.135, 0.085, -0.005] } as const;

/** Joints of a ghost, left side (the right side is mirrored), metres, hero frame. */
export interface GhostJoints {
  hips: Vec3; spine: Vec3; head: Vec3;
  arm: Vec3; fore: Vec3; hand: Vec3; finger: Vec3;
  /** Centre of the left fist (palm anchor; the right one is mirrored — the weapon mount hangs there). */
  palm: Vec3;
  /** Centre of the head (camera, effects). */
  headCentre: Vec3;
  /** Pivots of the two prop bones (in the right hand: give the LEFT-side coordinates, they are mirrored). */
  propR: Vec3; propL: Vec3;
  /** Where the running dust is born (the tip of the tail), left side. */
  sole: Vec3;
}

/** [parent, x, y, z] per bone, in BONE order, from the joints. */
export function boneDefs(j: GhostJoints): (readonly [number, number, number, number])[] {
  const m = (p: Vec3): Vec3 => [-p[0], p[1], p[2]];
  return [
    [-1, ...j.hips], [BONE.hips, ...j.spine], [BONE.spine, ...j.head],
    [BONE.spine, ...j.arm], [BONE.armL, ...j.fore], [BONE.foreL, ...j.hand], [BONE.handL, ...j.finger],
    [BONE.spine, ...m(j.arm)], [BONE.armR, ...m(j.fore)], [BONE.foreR, ...m(j.hand)],
    [BONE.hips, ...LEGS.leg], [BONE.legL, ...LEGS.shin], [BONE.shinL, ...LEGS.foot],
    [BONE.hips, ...m(LEGS.leg)], [BONE.legR, ...m(LEGS.shin)], [BONE.shinR, ...m(LEGS.foot)],
    [BONE.handR, ...m(j.propR)], [BONE.handL, ...j.propL],
  ];
}

// ====================================================================================== builder helpers

const FLAG = { tail: -1, wisp: -2, flame: -3, glow: -4 } as const;

/**
 * The ghost's tail: a soft tapering column from `top` (where it leaves the body, ring `topRing`) down to a curled
 * point at `tipY`. Skinned on the hips. Colours go from `color` at the top to `tipColor` at the tip (it glows there).
 */
export function ghostTail(b: MeshBuilder, o: {
  top: number; tipY?: number; hw: number; hd: number; r?: number; cz?: number;
  color: THREE.Color; tipColor: THREE.Color; curl?: number; rings?: number;
}): void {
  const n = o.rings ?? 12, tipY = o.tipY ?? 0.1, curl = o.curl ?? 1;
  const rings: Ring[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const y = o.top + (tipY - o.top) * t;
    // full at the top, a soft belly, then thinning to a point that curls back and to the side
    const k = Math.max(0.035, (1 - Math.pow(t, 1.6)) * (1 + 0.12 * Math.sin(t * Math.PI)));
    rings.push({
      y, hw: o.hw * k, hd: o.hd * k, r: Math.min((o.r ?? Math.min(o.hw, o.hd)) * k, o.hw * k, o.hd * k),
      cx: 0.06 * curl * Math.pow(t, 2.2) * Math.sin(t * 4), cz: (o.cz ?? 0) - 0.14 * curl * Math.pow(t, 1.8),
      color: o.color.clone().lerp(o.tipColor, smooth01(t)),
    });
  }
  b.setBone(BONE.hips);
  b.uvFn = (_x, y, _z, out) => out.set(THREE.MathUtils.clamp((o.top - y) / (o.top - tipY), 0, 1), FLAG.tail);
  b.loft(rings, { seg: 3, capTop: false });
  b.end(60);
  b.uvFn = null;
}

/**
 * A will-o'-wisp: a round flame whose tip licks up and curls to one side, with a pale glowing core bulging at its
 * front (the swirl of the drawing), `size` tall, bobbing on its own `phase` (0…1).
 */
export function wisp(b: MeshBuilder, bone: number, at: Vec3, size: number, color: THREE.Color, phase: number): void {
  const [x, y, z] = at, R = size * 0.34;
  const side = phase < 0.5 ? 1 : -1;
  const rings: Ring[] = [];
  const prof = [[0, 0.12], [0.06, 0.62], [0.18, 0.95], [0.32, 1], [0.46, 0.84], [0.6, 0.6], [0.72, 0.4], [0.84, 0.22], [0.94, 0.09], [1, 0.02]];
  for (const [t, k] of prof) {
    const curl = side * size * (0.05 * t + 0.26 * Math.pow(t, 3));
    rings.push({ y: y + size * t, hw: R * k, hd: R * k * 0.9, r: R * k * 0.9, cx: x + curl, cz: z - size * 0.06 * t * t, color: color.clone().lerp(WHITE, (1 - t) * 0.22) });
  }
  b.setBone(bone);
  const prev = b.outline; b.outline = 0.55;
  b.uvFn = (_x, _y, _z, out) => out.set(phase, FLAG.wisp);
  b.loft(rings, { seg: 3 });
  b.end(70);
  // the core: a pale lens bulging out of the front of the belly
  const r = R * 0.52, cy = y + size * 0.3;
  b.outline = 0;
  const core = color.clone().lerp(WHITE, 0.72);
  const coreRings: Ring[] = [];
  for (const [t, k] of [[-1, 0.05], [-0.7, 0.72], [-0.3, 0.97], [0.15, 0.97], [0.55, 0.72], [0.85, 0.35], [1, 0.05]]) {
    coreRings.push({ y: cy + r * t, hw: r * k, hd: r * k * 0.55, r: r * k * 0.55, cx: x + side * size * 0.02, cz: z + R * 0.62, color: core });
  }
  b.loft(coreRings, { seg: 3 });
  b.end(70);
  b.uvFn = null; b.outline = prev;
}

/**
 * A flame tongue: a flat teardrop rising from `root` along `dir` (unit, roughly up), `length` long, `width` wide,
 * `thick` thick, lighter toward the tip. Flickers in the shader, glows. Use several for wings or a fire.
 */
export function flame(b: MeshBuilder, bone: number, root: Vec3, dir: Vec3, length: number, width: number, thick: number, color: THREE.Color, tipColor: THREE.Color): void {
  const up = new THREE.Vector3(...dir).normalize();
  const m = new THREE.Matrix4().makeTranslation(root[0], root[1], root[2])
    .multiply(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), up)));
  const rings: Ring[] = [];
  for (const [t, k, s] of [[0, 0.2, 0], [0.12, 0.75, 0.02], [0.3, 1, 0.05], [0.5, 0.85, 0.1], [0.7, 0.55, 0.17], [0.86, 0.28, 0.25], [1, 0.03, 0.32]]) {
    rings.push({ y: length * t, hw: width * 0.5 * k, hd: thick * 0.5 * k, r: thick * 0.5 * k, cx: width * s, color: color.clone().lerp(tipColor, t) });
  }
  const prevX = b.xform;
  b.setBone(bone);
  b.setTransform(prevX ? prevX.clone().multiply(m) : m);
  const prev = b.outline; b.outline = 0.45;
  // flicker weight = height along the tongue, measured in hero space (uvFn sees transformed positions)
  const rootW = new THREE.Vector3(...root), upW = up.clone();
  if (prevX) { rootW.applyMatrix4(prevX); upW.transformDirection(prevX); }
  b.uvFn = (x, y, z, out) => out.set(THREE.MathUtils.clamp(_v.set(x, y, z).sub(rootW).dot(upW) / length, 0, 1), FLAG.flame);
  b.loft(rings, { seg: 2 });
  b.end(70);
  b.uvFn = null; b.outline = prev;
  b.setTransform(prevX);
}

/**
 * A ring of jagged cloth teeth (a tattered hem, a spiky collar, a ragged cuff): `n` triangles around the ellipse
 * (`hw`, `hd`) at height `y`, pointing down (`dir` −1) or up (+1), `len` long (varied a little), flaring out by
 * `flare` (fraction of the radius). Double-sided, no ink line. Uses the current bone / skinning and transform.
 */
export function jaggedRing(b: MeshBuilder, o: {
  y: number; hw: number; hd: number; cx?: number; cz?: number; n: number; len: number; dir: 1 | -1; flare?: number; color: THREE.Color;
}): void {
  const cx = o.cx ?? 0, cz = o.cz ?? 0, flare = o.flare ?? 0.15;
  const prev = b.outline; b.outline = 0;
  b.setColor(o.color);
  const P = (a: number, r: number, y: number) => b.v(cx + Math.sin(a) * o.hw * r, y, cz + Math.cos(a) * o.hd * r);
  for (let k = 0; k < o.n; k++) {
    const a0 = (k / o.n) * Math.PI * 2, a1 = ((k + 1) / o.n) * Math.PI * 2, am = (a0 + a1) / 2;
    const h = Math.sin(k * 12.9898) * 43758.5453, vary = 0.7 + 0.45 * (h - Math.floor(h));
    const tipY = o.y + o.dir * o.len * vary;
    // outward face, then the same triangle the other way round on its own vertices (seen from inside)
    for (const back of [false, true]) {
      const p0 = P(a0, 1, o.y), p1 = P(a1, 1, o.y), t = P(am, 1 + flare, tipY);
      if ((o.dir < 0) !== back) b.tri(p0, t, p1); else b.tri(p0, p1, t);
    }
  }
  b.end(80);
  b.outline = prev;
}

/** Runs `build` with every vertex flagged as a static glow of strength `k` (0…1). Keep texMix at 0 inside. */
export function glowPart(b: MeshBuilder, k: number, build: () => void): void {
  const prev = b.uvFn;
  b.uvFn = (_x, _y, _z, out) => out.set(k, FLAG.glow);
  build();
  b.uvFn = prev;
}

const WHITE = new THREE.Color(1, 1, 1);
const _v = new THREE.Vector3();
function smooth01(t: number): number { return t * t * (3 - 2 * t); }

// ====================================================================================== the hero

export interface GhostSpec {
  /** Prefix of bone and texture names (the key). */
  key: string;
  joints: GhostJoints;
  build(): BuiltGeometry;
  /** The atlas (the face tiles must follow `faceShift`); the hero disposes it. */
  atlas(): THREE.CanvasTexture;
  /** UV shift per expression, as Le Fidèle's / Le Farceur's FACE_SHIFT. */
  faceShift: Record<'open' | 'blink' | 'happy', readonly [number, number]>;
  metrics: HeroMetrics;
  /** 0 = the face never glows; 1 = its bright pixels (eyes on a dark mask) glow like the wisps. */
  faceGlow: number;
  /** Height of the hover above the ground (m) and the amplitude of the bob. Defaults 0.06 / 0.035. */
  hover?: number; bob?: number;
  sheet?: Partial<Record<HeroPose, number>>;
  /** Weapon mount in the right palm (KayKit handslot frame, see HeroModel.weaponMount): rotation and scale. */
  weaponRotation?: Vec3; weaponScale?: number;
  /** Per-frame extra (props that sway, a broom that tilts…): called after the animation, before the rig. */
  update?(bones: readonly THREE.Bone[], f: HeroFrame): void;
}

const INK_WIDTH = 0.0105, INK_MIN_PX = 1.25;
const INK = new THREE.Color('#1d1b24');

class GhostHero implements HeroModel {
  readonly root: THREE.Object3D;
  readonly metrics: HeroMetrics;
  readonly sheet?: Partial<Record<HeroPose, number>>;
  readonly weaponMount = new THREE.Object3D();

  private readonly rig: HeroRig;
  private readonly rim = createRimLight();
  private readonly anim: Animator;
  private readonly model = new THREE.Group();
  private readonly geometry = new THREE.BufferGeometry();
  private readonly hullGeometry = new THREE.BufferGeometry();
  private readonly skeleton: THREE.Skeleton;
  private readonly bones: THREE.Bone[] = [];
  private readonly atlas: THREE.CanvasTexture;
  private readonly bodyMaterial: THREE.MeshStandardNodeMaterial;
  private readonly inkMaterial: THREE.MeshBasicNodeMaterial;
  private readonly faceShift = uniform(new THREE.Vector2(0, 0));
  private readonly time = uniform(0);
  private readonly glow = uniform(1);
  /** Tail: trail backwards (m), lift (m), side lean (m). */
  private readonly trail = uniform(0);
  private readonly lift = uniform(0);
  private readonly side = uniform(0);
  private trailS = 0; private liftS = 0; private sideS = 0;

  constructor(private readonly ctx: GameContext, private readonly spec: GhostSpec) {
    this.metrics = spec.metrics;
    this.sheet = spec.sheet;
    this.atlas = spec.atlas();
    const j = spec.joints;

    // ---------------------------------------------------------------- geometry
    const g = spec.build();
    const attr = (array: Float32Array, size: number) => new THREE.BufferAttribute(array, size);
    const position = attr(g.position, 3), color = attr(g.color, 3), ow = attr(g.ow, 1), uvA = attr(g.uv, 2);
    const skinIndex = new THREE.BufferAttribute(g.skinIndex, 4), skinWeight = attr(g.skinWeight, 4);
    const index = new THREE.BufferAttribute(g.position.length / 3 > 65535 ? g.index : new Uint16Array(g.index), 1);
    for (const geo of [this.geometry, this.hullGeometry]) {
      geo.setAttribute('position', position);
      geo.setAttribute('color', color);
      geo.setAttribute('uv', uvA);
      geo.setAttribute('skinIndex', skinIndex);
      geo.setAttribute('skinWeight', skinWeight);
      geo.setIndex(index);
      geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 1.7);
      geo.boundingBox = new THREE.Box3(new THREE.Vector3(-1.1, -0.2, -1.1), new THREE.Vector3(1.1, 2.3, 1.1));
    }
    this.geometry.setAttribute('normal', attr(g.normal, 3));
    this.geometry.setAttribute('fx', attr(g.fx, 2));
    this.hullGeometry.setAttribute('normal', attr(g.onormal, 3));
    this.hullGeometry.setAttribute('ow', ow);

    // ---------------------------------------------------------------- skeleton
    const defs = boneDefs(j);
    for (let i = 0; i < BONE_COUNT; i++) {
      const [parent, x, y, z] = defs[i];
      const bone = new THREE.Bone();
      bone.name = `${spec.key}-bone-${i}`;
      if (parent < 0) { bone.position.set(x, y, z); this.model.add(bone); }
      else { const p = defs[parent]; bone.position.set(x - p[1], y - p[2], z - p[3]); this.bones[parent].add(bone); }
      this.bones.push(bone);
    }
    this.model.updateMatrixWorld(true);
    this.skeleton = new THREE.Skeleton(this.bones);

    // ---------------------------------------------------------------- the ghost's motion (both materials)
    const flagY = uv().y;
    const isTail = step(flagY, -0.5).mul(step(-1.5, flagY));
    const isWisp = step(flagY, -1.5).mul(step(-2.5, flagY));
    const isFlame = step(flagY, -2.5).mul(step(-3.5, flagY));
    const isGlow = step(flagY, -3.5).mul(step(-4.5, flagY));
    const w = uv().x;
    const t = this.time;
    const wt = isTail.mul(w.pow(1.4));
    const tailOffset = vec3(
      sin(t.mul(3.1).sub(w.mul(4.6))).mul(0.085).add(this.side).mul(wt),
      this.lift.mul(w).mul(isTail),
      sin(t.mul(2.3).sub(w.mul(3.9))).mul(0.05).sub(this.trail).mul(wt),
    );
    const wispOffset = vec3(sin(t.mul(1.3).add(w.mul(9.0))).mul(0.025), sin(t.mul(2.1).add(w.mul(6.283))).mul(0.045), 0).mul(isWisp);
    const fw = isFlame.mul(w);
    const flameOffset = vec3(sin(t.mul(9.0).add(positionGeometry.y.mul(23.0))).mul(0.022), sin(t.mul(6.5).add(positionGeometry.x.mul(17.0))).mul(0.016), sin(t.mul(7.7).add(positionGeometry.y.mul(13.0))).mul(0.018)).mul(fw);
    const ghostPos = positionLocal.add(tailOffset).add(wispOffset).add(flameOffset);

    // ---------------------------------------------------------------- materials
    const fx = attribute('fx', 'vec2');
    const tint = vertexColor(0).rgb;
    const map = texture(this.atlas, uv().add(this.faceShift.mul(fx.y)));
    const base = tint.mul(mix(vec3(1, 1, 1), map.rgb, fx.x));
    const body = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0 });
    body.positionNode = ghostPos;
    body.colorNode = base;
    const bright = max(map.r, max(map.g, map.b));
    const faceGlowMask = fx.y.mul(smoothstep(0.5, 0.8, bright)).mul(spec.faceGlow);
    const glowMask = isWisp.add(isFlame).add(isGlow.mul(w)).add(wt.mul(0.55)).add(faceGlowMask);
    body.emissiveNode = this.rim.emissive(base, 0.22, 2.8, 0.09).add(base.mul(fx.y.mul(0.08))).add(base.mul(glowMask.mul(this.glow)));
    this.bodyMaterial = body;

    const ink = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide });
    const dist = cameraPosition.sub(modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz).length();
    const pixel = dist.mul(2).div((cameraProjectionMatrix as any).element(1).element(1).mul(screenSize.y));
    const width = max(float(INK_WIDTH), pixel.mul(INK_MIN_PX)).mul(attribute('ow', 'float'));
    ink.positionNode = ghostPos.add(normalLocal.normalize().mul(width));
    // glowing parts get a coloured line (a dark line around a flame reads as a hole)
    const lineGlow = min(isWisp.add(isFlame).add(wt), 1);
    ink.colorNode = mix(vec3(INK.r, INK.g, INK.b).add(tint.mul(0.035)), tint.mul(0.55), lineGlow);
    this.inkMaterial = ink;

    const makeMesh = (geo: THREE.BufferGeometry, mat: THREE.Material, name: string) => {
      const mesh = new THREE.SkinnedMesh(geo, mat);
      mesh.name = name;
      mesh.frustumCulled = false;
      mesh.bind(this.skeleton, new THREE.Matrix4());
      this.model.add(mesh);
      return mesh;
    };
    const bodyMesh = makeMesh(this.geometry, body, 'hero');
    bodyMesh.castShadow = true; bodyMesh.receiveShadow = true;
    makeMesh(this.hullGeometry, ink, 'hero-ink');

    // ---------------------------------------------------------------- anchors
    const bones = this.bones;
    const anchor = (bone: number, joint: Vec3, at: Vec3, mirror = false) => {
      const o = new THREE.Object3D();
      o.position.set((at[0] - joint[0]) * (mirror ? -1 : 1), at[1] - joint[1], at[2] - joint[2]);
      bones[bone].add(o);
      return o;
    };
    const palmL = anchor(BONE.handL, j.hand, j.palm), palmR = anchor(BONE.handR, j.hand, j.palm, true);
    const head = anchor(BONE.head, j.head, j.headCentre);
    const soleL = anchor(BONE.hips, j.hips, j.sole), soleR = anchor(BONE.hips, j.hips, j.sole, true);
    this.weaponMount.name = 'hero-weapon-mount';
    const wr = spec.weaponRotation ?? [Math.PI / 2 - 0.15, 0, 0.65];
    this.weaponMount.rotation.set(wr[0], wr[1], wr[2]);
    this.weaponMount.scale.setScalar(spec.weaponScale ?? 0.55);
    palmR.add(this.weaponMount);

    // ---------------------------------------------------------------- animation; the grips go where the hands are
    this.anim = new Animator(bones);
    this.anim.floating = true;
    this.anim.setGlidePose();
    this.model.updateMatrixWorld(true);
    const gripL = palmL.getWorldPosition(new THREE.Vector3()), gripR = palmR.getWorldPosition(new THREE.Vector3());
    this.rig = new HeroRig({ tiltPivot: 1.05, leanPivot: gripL.y, headHeight: j.headCentre[1] });
    this.root = this.rig.root;
    this.rig.body.add(this.model);
    this.rig.setGrips(gripL, gripR);
    this.rig.setAnchor('head', head);
    this.rig.setAnchor('handL', palmL);
    this.rig.setAnchor('handR', palmR);
    this.rig.setAnchor('footL', soleL);
    this.rig.setAnchor('footR', soleR);
  }

  readonly floating = true;
  get gliderAmount(): number { return this.rig.gliderAmount; }
  get prewarm(): boolean { return this.rig.prewarm; }
  set prewarm(v: boolean) { this.rig.prewarm = v; }

  update(f: HeroFrame): void {
    const phase = this.ctx.game.phase;
    this.anim.pointing = phase === 'title' || phase === 'loading';
    this.anim.update(f);
    if (this.anim.kick !== 0) this.rig.kick(this.anim.kick);

    // props: steady in the hands; the right one hides behind a weapon
    const b = this.bones;
    const armed = f.weapon !== null && f.weapon !== 'poings';
    b[PROP_R].rotation.set(0, 0, 0); b[PROP_R].scale.setScalar(armed ? 0.001 : 1);
    b[PROP_L].rotation.set(0, 0, 0); b[PROP_L].scale.setScalar(1);
    this.spec.update?.(b, f);

    // hover and bob
    const s = this.spec, t = f.time, dt = f.dt;
    this.model.position.y = (s.hover ?? 0.06) + (s.bob ?? 0.035) * Math.sin(t * 1.8);

    // the tail: trails behind with the speed, flows up while falling, leans into turns
    const fwd = f.velocity.x * Math.sin(f.yaw) + f.velocity.z * Math.cos(f.yaw);
    const trailT = THREE.MathUtils.clamp(Math.abs(fwd) / 9, 0, 1) * 0.32 * Math.sign(fwd || 1);
    const liftT = THREE.MathUtils.clamp(-f.velocity.y * 0.012, -0.08, 0.3) * (f.grounded ? 0 : 1);
    const sideT = THREE.MathUtils.clamp(-f.turnRate * 0.06, -0.15, 0.15);
    const k = f.warped || dt === 0 ? 1 : 1 - Math.exp(-dt * 6);
    this.trailS += (trailT - this.trailS) * k; this.liftS += (liftT - this.liftS) * k; this.sideS += (sideT - this.sideS) * k;
    this.trail.value = this.trailS; this.lift.value = this.liftS; this.side.value = this.sideS;
    this.time.value = t;

    this.rig.update(f);
    this.rim.update(f.timeOfDay);
    this.glow.value = 0.9 + 1.8 * THREE.MathUtils.clamp(f.timeOfDay, 0, 1);
    const shift = s.faceShift[this.anim.face];
    (this.faceShift.value as THREE.Vector2).set(shift[0], shift[1]);
  }

  getAnchor(anchor: HeroAnchor, out: THREE.Vector3): THREE.Vector3 {
    return this.rig.getAnchor(anchor, out);
  }

  dispose(): void {
    this.rig.dispose();
    this.model.removeFromParent();
    this.geometry.dispose();
    this.hullGeometry.dispose();
    this.bodyMaterial.dispose();
    this.inkMaterial.dispose();
    this.skeleton.dispose();
    this.atlas.dispose();
  }
}

export function createGhost(ctx: GameContext, spec: GhostSpec): HeroModel {
  return new GhostHero(ctx, spec);
}
