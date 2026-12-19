/**
 * Le Farceur — the kids' Christmas drawing: a tall block with a face that is half cheerful, half pitch dark with a
 * glowing eye and grin (and smoke rising from it), a red beanie, bare chest, black trousers and boots, and a present.
 *
 *   body.ts  the whole character modelled in code (Le Fidèle's skeleton and mesh builder)
 *   face.ts  the 512² atlas: the three expressions of the face, the torso, the knit of the beanie
 *
 * The animation is Le Fidèle's (fidele/anim.ts: idle, run, jump, glide, cheer, attacks); his "pointing" flourish
 * becomes the offering of the present — it grows in the hand as the arm goes out. Here on top of it: the pompom
 * bobs on its spring, the smoke sways, and at night the dark half's eye and grin glow.
 * Two draw calls, like Le Fidèle: the lit body and its ink hull.
 */
import * as THREE from 'three/webgpu';
import {
  attribute, cameraPosition, positionGeometry, cameraProjectionMatrix, float, max, min, mix, modelWorldMatrix, normalLocal, positionLocal,
  screenSize, smoothstep, texture, uniform, uv, vec3, vec4, vertexColor,
} from 'three/tsl';
import type { GameContext } from '../../../core/types';
import type { HeroAnchor, HeroFrame, HeroMetrics, HeroModel } from '../types';
import { createRimLight } from '../shared/materials';
import { HeroRig } from '../shared/rig';
import { Animator } from '../fidele/anim';
import { BONE, BONE_COUNT, BONE_DEFS, J, buildBody } from './body';
import { FACE_SHIFT, PALETTE, createAtlas } from './face';

/** Thickness of the ink line up close (m) and its minimum on screen (physical pixels). */
const INK_WIDTH = 0.0105;
const INK_MIN_PX = 1.25;

/**
 * Albedo correction of the GREY parts (hair, bandana, socks) along the day, so they stay the drawing's charcoal: a
 * neutral grey otherwise turns lavender under the midday sky and brown under the golden-hour and dusk sun. Only half
 * of the shift is compensated, so he still sits in the scene's light. [timeOfDay, r, g, b]
 */
const GREY_KEEP: readonly (readonly [number, number, number, number])[] = [
  [0, 1.04, 1.0, 0.95], [0.35, 1.0, 1.0, 1.0], [0.7, 0.86, 0.95, 1.14], [1, 0.84, 0.94, 1.17],
];

class Farceur implements HeroModel {
  readonly root: THREE.Object3D;
  readonly metrics: HeroMetrics = { height: 1.98, cameraHeight: 1.5, radius: 0.3 };
  /** The turnaround of the sheet shows the resting idle (the pointing flourish starts at POINT_FIRST); `run` lands on
   *  the widest stride. */
  readonly sheet = { idle: 3.2, run: 0.74, cheer: 1.44 };

  private readonly rig: HeroRig;
  private readonly rim = createRimLight();
  private readonly anim: Animator;
  private readonly model = new THREE.Group();
  private readonly geometry = new THREE.BufferGeometry();
  private readonly hullGeometry = new THREE.BufferGeometry();
  private readonly skeleton: THREE.Skeleton;
  private readonly atlas = createAtlas();
  private readonly bodyMaterial: THREE.MeshStandardNodeMaterial;
  private readonly inkMaterial: THREE.MeshBasicNodeMaterial;
  private readonly faceShift = uniform(new THREE.Vector2(0, 0));
  /** « La Nuit des Zombies »: the weapon hangs here (KayKit handslot frame, see HeroModel.weaponMount). */
  readonly weaponMount = new THREE.Object3D();
  private readonly greyKeep = uniform(new THREE.Color(1, 1, 1));
  /** Strength of the glow of the dark half's eye and grin (stronger as night falls). */
  private readonly glow = uniform(0.5);
  private readonly bones: THREE.Bone[];
  /** Pompom spring (rad, rad/s) around X and Z. */
  private pom = [0, 0]; private pomVel = [0, 0];

  constructor(private readonly ctx: GameContext) {
    // ---------------------------------------------------------------- geometry (one buffer set, two views)
    const g = buildBody();
    const attr = (array: Float32Array, size: number) => new THREE.BufferAttribute(array, size);
    const position = attr(g.position, 3), color = attr(g.color, 3), ow = attr(g.ow, 1);
    const skinIndex = new THREE.BufferAttribute(g.skinIndex, 4), skinWeight = attr(g.skinWeight, 4);
    const index = new THREE.BufferAttribute(g.position.length / 3 > 65535 ? g.index : new Uint16Array(g.index), 1);
    for (const geo of [this.geometry, this.hullGeometry]) {
      geo.setAttribute('position', position);
      geo.setAttribute('color', color);
      geo.setAttribute('skinIndex', skinIndex);
      geo.setAttribute('skinWeight', skinWeight);
      geo.setIndex(index);
      geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.5);
      geo.boundingBox = new THREE.Box3(new THREE.Vector3(-0.9, -0.2, -0.9), new THREE.Vector3(0.9, 2.1, 0.9));
    }
    this.geometry.setAttribute('normal', attr(g.normal, 3));
    this.geometry.setAttribute('uv', attr(g.uv, 2));
    this.geometry.setAttribute('fx', attr(g.fx, 2));
    this.hullGeometry.setAttribute('normal', attr(g.onormal, 3));
    this.hullGeometry.setAttribute('ow', ow);

    // ---------------------------------------------------------------- skeleton
    const bones: THREE.Bone[] = [];
    for (let i = 0; i < BONE_COUNT; i++) {
      const [parent, x, y, z] = BONE_DEFS[i];
      const bone = new THREE.Bone();
      bone.name = `farceur-bone-${i}`;
      if (parent < 0) { bone.position.set(x, y, z); this.model.add(bone); }
      else { const p = BONE_DEFS[parent]; bone.position.set(x - p[1], y - p[2], z - p[3]); bones[parent].add(bone); }
      bones.push(bone);
    }
    this.model.updateMatrixWorld(true);
    this.skeleton = new THREE.Skeleton(bones);
    this.bones = bones;

    // ---------------------------------------------------------------- materials
    // Body: vertex colours, replaced by the atlas where `fx.x` says so (face, shirt folds, trouser streaks).
    const fx = attribute('fx', 'vec2');
    const tint = vertexColor(0).rgb;
    const map = texture(this.atlas, uv().add(this.faceShift.mul(fx.y)));
    // low-saturation vertex colours (and no texture) = the grey parts, which get the time-of-day correction
    const sat = max(tint.r, tint.g, tint.b).sub(min(tint.r, tint.g, tint.b));
    const grey = float(1).sub(smoothstep(0.03, 0.1, sat)).mul(float(1).sub(fx.x));
    const base = tint.mul(mix(vec3(1, 1, 1), map.rgb, fx.x)).mul(mix(vec3(1, 1, 1), this.greyKeep, grey));
    const body = new THREE.MeshStandardNodeMaterial({ roughness: 0.88, metalness: 0 });
    body.colorNode = base;
    // The face glows a touch on its own; the white eye and grin of the dark half (+X) glow for real.
    const glowMask = fx.y.mul(smoothstep(0.004, 0.012, positionGeometry.x)).mul(smoothstep(0.6, 0.85, map.g));
    body.emissiveNode = this.rim.emissive(base, 0.22, 2.8, 0.09).add(base.mul(fx.y.mul(0.1))).add(base.mul(glowMask.mul(this.glow)));
    this.bodyMaterial = body;

    // Ink: the same skinned geometry, back faces only, inflated along the smooth normals.
    const ink = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide });
    const inkColor = new THREE.Color(PALETTE.ink);
    const dist = cameraPosition.sub(modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz).length();
    const pixel = dist.mul(2).div((cameraProjectionMatrix as any).element(1).element(1).mul(screenSize.y));
    const width = max(float(INK_WIDTH), pixel.mul(INK_MIN_PX)).mul(attribute('ow', 'float'));
    ink.positionNode = positionLocal.add(normalLocal.normalize().mul(width));
    // A hint of the fill colour in the line keeps it from reading as a hole at dusk; it stays ink.
    ink.colorNode = vec3(inkColor.r, inkColor.g, inkColor.b).add(vertexColor(0).rgb.mul(0.035));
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
    const inkMesh = makeMesh(this.hullGeometry, ink, 'hero-ink');
    inkMesh.castShadow = false; inkMesh.receiveShadow = false;

    // ---------------------------------------------------------------- anchors
    const anchor = (bone: number, joint: readonly number[], at: readonly number[], mirror = false) => {
      const o = new THREE.Object3D();
      o.position.set((at[0] - joint[0]) * (mirror ? -1 : 1), at[1] - joint[1], at[2] - joint[2]);
      bones[bone].add(o);
      return o;
    };
    const palmL = anchor(BONE.handL, J.hand, J.palm), palmR = anchor(BONE.handR, J.hand, J.palm, true);
    const head = anchor(BONE.head, J.head, J.headCentre);
    const soleL = anchor(BONE.footL, J.foot, J.sole), soleR = anchor(BONE.footR, J.foot, J.sole, true);
    // Same hand frame and weapon hold as Le Fidèle (shared animation): a sword of ≈ 0.95 m.
    this.weaponMount.name = 'hero-weapon-mount';
    this.weaponMount.rotation.set(Math.PI / 2 - 0.15, 0, 0.65);
    this.weaponMount.scale.setScalar(0.55);
    palmR.add(this.weaponMount);

    // ---------------------------------------------------------------- animation; the grips go where the hands are
    this.anim = new Animator(bones);
    this.anim.setGlidePose();
    this.model.updateMatrixWorld(true);
    const gripL = palmL.getWorldPosition(new THREE.Vector3()), gripR = palmR.getWorldPosition(new THREE.Vector3());
    this.rig = new HeroRig({ tiltPivot: 1.05, leanPivot: gripL.y, headHeight: J.headCentre[1] });
    this.root = this.rig.root;
    this.rig.body.add(this.model);
    this.rig.setGrips(gripL, gripR);
    this.rig.setAnchor('head', head);
    this.rig.setAnchor('handL', palmL);
    this.rig.setAnchor('handR', palmR);
    this.rig.setAnchor('footL', soleL);
    this.rig.setAnchor('footR', soleR);
  }

  get gliderAmount(): number { return this.rig.gliderAmount; }
  get prewarm(): boolean { return this.rig.prewarm; }
  set prewarm(v: boolean) { this.rig.prewarm = v; }

  update(f: HeroFrame): void {
    const phase = this.ctx.game.phase;
    this.anim.pointing = phase === 'title' || phase === 'loading';
    this.anim.update(f);
    if (this.anim.kick !== 0) this.rig.kick(this.anim.kick);
    this.rig.update(f);
    this.rim.update(f.timeOfDay);
    const tod = THREE.MathUtils.clamp(f.timeOfDay, 0, 1), keep = this.greyKeep.value as THREE.Color;
    for (let i = 1; i < GREY_KEEP.length; i++) {
      const a = GREY_KEEP[i - 1], b = GREY_KEEP[i];
      if (tod > b[0] && i < GREY_KEEP.length - 1) continue;
      const k = THREE.MathUtils.smoothstep(tod, a[0], b[0]);
      keep.setRGB(a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, a[3] + (b[3] - a[3]) * k);
      break;
    }
    // the pompom on its spring: it lags behind the head's moves and the jumps, then wobbles back
    const t = f.time, dt = f.dt;
    const fwd = f.velocity.x * Math.sin(f.yaw) + f.velocity.z * Math.cos(f.yaw);
    const targetX = THREE.MathUtils.clamp(-fwd * 0.04 + f.velocity.y * 0.025, -0.6, 0.6), targetZ = 0.06 * Math.sin(t * 1.3);
    for (let i = 0; i < 2; i++) {
      const target = i === 0 ? targetX : targetZ;
      if (f.warped) { this.pom[i] = target; this.pomVel[i] = 0; }
      this.pomVel[i] += ((target - this.pom[i]) * 140 - this.pomVel[i] * 7) * dt;
      this.pom[i] += this.pomVel[i] * dt;
    }
    this.bones[BONE.tailA].rotation.set(this.pom[0], 0, this.pom[1]);
    // the smoke sways and breathes
    const smoke = this.bones[BONE.tailB];
    smoke.rotation.set(0.07 * Math.sin(t * 1.7) - Math.min(0.35, Math.abs(fwd) * 0.04), 0, -0.1 + 0.09 * Math.sin(t * 2.3));
    smoke.scale.set(1, 0.9 + 0.12 * Math.sin(t * 3.1), 1);
    this.glow.value = 0.5 + 2.2 * tod;
    const shift = FACE_SHIFT[this.anim.face];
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

export async function createHero(ctx: GameContext): Promise<HeroModel> {
  return new Farceur(ctx);
}
