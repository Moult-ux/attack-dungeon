/**
 * Le Canonnier — from the kids' drawing: golden hair in flames, black headband, a star on the cheek, crossed straps,
 * a sword on his back and a gun in each hand.
 *
 *   body.ts  the whole character modelled in code (Le Fidèle's skeleton and mesh builder, plus eight bones)
 *   face.ts  the 512² atlas: the three expressions, the shirt, the trousers, the hatching of the big cannon
 *
 * The animation is Le Fidèle's (fidele/anim.ts); here on top of it:
 *  - THE GUNS. On the ground he carries them at the hip, muzzles forward. A bare-fisted attack (« La Nuit des Zombies »,
 *    the arena) is the same blow as everyone's, but it looks like a shot: the arm goes straight out and little white
 *    triangles burst from the muzzle, left and right in turn. They are a picture, not projectiles: reach and strength
 *    belong to src/zombies. His idle flourish is the pose of the drawing (both arms out, shooting); winning, he
 *    shoots at the sky.
 *  - STOWING. A found weapon in the right hand sends the blaster to his back; under the glider both guns go there.
 *  - The headband tails float to his left and stream in the wind of the run.
 * Two draw calls, like the other heroes: the lit body and its ink hull.
 */
import * as THREE from 'three/webgpu';
import {
  attribute, cameraPosition, cameraProjectionMatrix, float, max, min, mix, modelWorldMatrix, normalLocal, positionLocal,
  screenSize, smoothstep, step, texture, uniform, uv, vec3, vec4, vertexColor,
} from 'three/tsl';
import type { GameContext } from '../../../core/types';
import { ATTACK_TIME, type HeroAnchor, type HeroFrame, type HeroMetrics, type HeroModel } from '../types';
import { createRimLight } from '../shared/materials';
import { HeroRig } from '../shared/rig';
import { Animator } from '../fidele/anim';
import { BONE, BONE_COUNT, BONE_DEFS, J, buildBody } from './body';
import { FACE_SHIFT, PALETTE, createAtlas } from './face';

/** Thickness of the ink line up close (m) and its minimum on screen (physical pixels). */
const INK_WIDTH = 0.0105;
const INK_MIN_PX = 1.25;
/** Albedo correction of the grey parts along the day, so they stay charcoal (see Le Fidèle). [timeOfDay, r, g, b] */
const GREY_KEEP: readonly (readonly [number, number, number, number])[] = [
  [0, 1.04, 1.0, 0.95], [0.35, 1.0, 1.0, 1.0], [0.7, 0.86, 0.95, 1.14], [1, 0.84, 0.94, 1.17],
];
/** Seconds of a muzzle burst, how far the triangles fly (m), and of a gun's trip between hand and back. */
const SHOT_TIME = 0.24, SHOT_REACH = 0.5, STOW_TIME = 0.2;
/** Seconds between two shots of the flourish (title screen, idle). */
const FLOURISH_EVERY = 0.62;

const { smoothstep: smooth, lerp, clamp } = THREE.MathUtils;

/** Arm pose, in the channels of fidele/anim.ts: swing forward, abduction, elbow, twist, hand twist. */
interface ArmPose { sw: number; ab: number; el: number; tw: number; ht: number }

/** One gun: its bones, its arm, where it is, its running burst. `side` +1 = left. */
interface Gun {
  side: 1 | -1;
  bone: number; flash: number; shot: number; arm: number; fore: number; hand: number;
  /** 0 = in the fist … 1 = on his back. */
  stow: number;
  /** Seconds since the last shot (negative: it leaves in that long). */
  t: number;
  /** How much the pose of this file replaces the shared animation on this arm. */
  carry: number;
  back: { p: THREE.Vector3; q: THREE.Quaternion };
  pose: ArmPose;
}

const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _e = new THREE.Euler();
const _d = new THREE.Vector3(), PLUS_X = new THREE.Vector3(1, 0, 0), _q2 = new THREE.Quaternion();
const PALM = new THREE.Matrix4();

/** Orientation of a slung gun, in the spine's frame: `aim` where the muzzle points, `up` where the sights point. */
function slung(aim: readonly number[], up: readonly number[]): THREE.Quaternion {
  // in the bind pose the muzzle points to −Y and the sights to +Z
  const f = new THREE.Vector3(...(aim as [number, number, number])).normalize();
  const u = new THREE.Vector3(...(up as [number, number, number])); u.addScaledVector(f, -u.dot(f)).normalize();
  const y = f.clone().negate(), x = new THREE.Vector3().crossVectors(y, u);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, u));
}

class Canonnier implements HeroModel {
  readonly root: THREE.Object3D;
  readonly metrics: HeroMetrics = { height: 2.04, cameraHeight: 1.5, radius: 0.45 };
  readonly sheet = { idle: 3.2, run: 0.74, cheer: 1.44 };

  private readonly rig: HeroRig;
  private readonly rim = createRimLight();
  private readonly anim: Animator;
  private readonly model = new THREE.Group();
  private readonly geometry = new THREE.BufferGeometry();
  private readonly hullGeometry = new THREE.BufferGeometry();
  private readonly skeleton: THREE.Skeleton;
  private readonly bones: THREE.Bone[] = [];
  private readonly atlas = createAtlas();
  private readonly bodyMaterial: THREE.MeshStandardNodeMaterial;
  private readonly inkMaterial: THREE.MeshBasicNodeMaterial;
  private readonly faceShift = uniform(new THREE.Vector2(0, 0));
  private readonly greyKeep = uniform(new THREE.Color(1, 1, 1));
  /** « La Nuit des Zombies »: the weapon hangs here (KayKit handslot frame, see HeroModel.weaponMount). */
  readonly weaponMount = new THREE.Object3D();

  private readonly gunL: Gun = {
    side: 1, bone: BONE.gunL, flash: BONE.flashL, shot: BONE.shotL, arm: BONE.armL, fore: BONE.foreL, hand: BONE.handL, stow: 0, t: 9, carry: 1,
    // on the back: along the spine, muzzle up on his left, lying flat
    back: { p: new THREE.Vector3(0.02, 0.18, -0.25), q: slung([0.32, 1, 0], [1, 0, 0]) }, pose: { sw: 0, ab: 0, el: 0, tw: 0, ht: 0 },
  };
  private readonly gunR: Gun = {
    side: -1, bone: BONE.gunR, flash: BONE.flashR, shot: BONE.shotR, arm: BONE.armR, fore: BONE.foreR, hand: BONE.handR, stow: 0, t: 9, carry: 1,
    // on the back: slantwise over the sheath, muzzle down on his right
    back: { p: new THREE.Vector3(0.06, 0.32, -0.225), q: slung([-0.62, -1, 0], [1, 0, 0]) }, pose: { sw: 0, ab: 0, el: 0, tw: 0, ht: 0 },
  };
  private attackT = -1;
  private attackLeft = false;
  private axeT = 0;
  private flourishT = 0;
  private flourishLeft = false;
  /** Headband tails: direction of the near and far halves (head frame) and their speed. */
  private readonly tails = [0, 1].map(() => ({ d: new THREE.Vector3(1, 0, 0), v: new THREE.Vector3(), far: new THREE.Vector3(1, 0, 0) }));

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
      geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 1.7);
      geo.boundingBox = new THREE.Box3(new THREE.Vector3(-1.1, -0.2, -1.1), new THREE.Vector3(1.1, 2.3, 1.1));
    }
    this.geometry.setAttribute('normal', attr(g.normal, 3));
    this.geometry.setAttribute('uv', attr(g.uv, 2));
    this.geometry.setAttribute('fx', attr(g.fx, 2));
    this.hullGeometry.setAttribute('normal', attr(g.onormal, 3));
    this.hullGeometry.setAttribute('ow', ow);

    // ---------------------------------------------------------------- skeleton
    const bones = this.bones;
    for (let i = 0; i < BONE_COUNT; i++) {
      const [parent, x, y, z] = BONE_DEFS[i];
      const bone = new THREE.Bone();
      bone.name = `canonnier-bone-${i}`;
      if (parent < 0) { bone.position.set(x, y, z); this.model.add(bone); }
      else { const p = BONE_DEFS[parent]; bone.position.set(x - p[1], y - p[2], z - p[3]); bones[parent].add(bone); }
      bones.push(bone);
    }
    this.model.updateMatrixWorld(true);
    this.skeleton = new THREE.Skeleton(bones);

    // ---------------------------------------------------------------- materials
    const fx = attribute('fx', 'vec2');
    const tint = vertexColor(0).rgb;
    const map = texture(this.atlas, uv().add(this.faceShift.mul(fx.y)));
    const raw = tint.mul(mix(vec3(1, 1, 1), map.rgb, fx.x));
    // low-saturation colours = the charcoal parts, which get the time-of-day correction (never the face)
    const sat = max(raw.r, raw.g, raw.b).sub(min(raw.r, raw.g, raw.b));
    const grey = float(1).sub(smoothstep(0.03, 0.1, sat)).mul(float(1).sub(fx.y));
    const base = raw.mul(mix(vec3(1, 1, 1), this.greyKeep, grey));
    const body = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0 });
    body.colorNode = base;
    // The face glows a touch on its own (it stays readable with the sun behind him); the shots glow for real.
    const shot = float(1).sub(step(-3.5, uv().y)).mul(float(1).sub(fx.x));
    body.emissiveNode = this.rim.emissive(base, 0.22, 2.8, 0.09).add(base.mul(fx.y.mul(0.1))).add(base.mul(shot.mul(1.3)));
    this.bodyMaterial = body;

    // Ink: the same skinned geometry, back faces only, inflated along the smooth normals.
    const ink = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide });
    const inkColor = new THREE.Color(PALETTE.ink);
    const dist = cameraPosition.sub(modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz).length();
    const pixel = dist.mul(2).div((cameraProjectionMatrix as any).element(1).element(1).mul(screenSize.y));
    const width = max(float(INK_WIDTH), pixel.mul(INK_MIN_PX)).mul(attribute('ow', 'float'));
    ink.positionNode = positionLocal.add(normalLocal.normalize().mul(width));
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
    makeMesh(this.hullGeometry, ink, 'hero-ink');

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
    this.guns(f);
    this.headband(f);
    this.rig.update(f);
    this.rim.update(f.timeOfDay);
    const tod = clamp(f.timeOfDay, 0, 1), keep = this.greyKeep.value as THREE.Color;
    for (let i = 1; i < GREY_KEEP.length; i++) {
      const a = GREY_KEEP[i - 1], b = GREY_KEEP[i];
      if (tod > b[0] && i < GREY_KEEP.length - 1) continue;
      const k = smooth(tod, a[0], b[0]);
      keep.setRGB(lerp(a[1], b[1], k), lerp(a[2], b[2], k), lerp(a[3], b[3], k));
      break;
    }
    const shift = FACE_SHIFT[this.anim.face];
    (this.faceShift.value as THREE.Vector2).set(shift[0], shift[1]);
  }

  /** The arms that carry the guns, the shots, and the guns themselves (after the shared animation). */
  private guns(f: HeroFrame): void {
    const dt = f.dt, b = this.bones, L = this.gunL, R = this.gunR;
    const armed = f.weapon !== null && f.weapon !== 'poings';
    if (f.warped) { this.attackT = -1; this.attackLeft = false; this.axeT = 0; this.flourishT = 0; this.flourishLeft = false; L.t = R.t = 9; }

    // ---- a bare-fisted attack: the same hand as the shared animation's punch (it turns the shoulders with it)
    if (f.attack && f.weapon === 'poings') { this.attackT = 0; this.attackLeft = !this.attackLeft; this.fire(this.attackLeft ? L : R, 0.07); }
    if (f.attack && f.weapon === 'hache') this.axeT = ATTACK_TIME.hache;
    else this.axeT = Math.max(0, this.axeT - dt);
    let aim = 0, recoil = 0;
    if (this.attackT >= 0) {
      this.attackT += dt;
      const u = this.attackT / ATTACK_TIME.poings;
      if (u >= 1.25) this.attackT = -1;
      else { aim = smooth(u, 0, 0.2) * (1 - smooth(u, 0.85, 1.25)); recoil = smooth(u, 0.24, 0.34) * (1 - smooth(u, 0.34, 0.8)); }
    }

    // ---- the flourish: the shared animation shows it by unfolding the pointing finger (there is none here)
    const point = clamp((b[BONE.fingerL].scale.x - 0.02) / 0.98, 0, 1);
    b[BONE.fingerL].scale.setScalar(1);
    if (point > 0.95) {
      this.flourishT -= dt;
      if (this.flourishT <= 0) { this.flourishT = FLOURISH_EVERY; this.flourishLeft = !this.flourishLeft; this.fire(this.flourishLeft ? L : R, 0); }
    } else this.flourishT = 0.1;
    if (f.cheering && this.anim.kick > 0) { this.fire(L, 0.12); this.fire(R, 0.12); }

    const t = f.time, run = Math.min(1, f.speed / 7);
    for (const gun of [L, R]) {
      const left = gun === L;
      // ---- how much of the carried pose: not under the wing, in the air, in a slide or in a cheer; nor with a found weapon
      const free = f.gliding || f.sliding || f.dead || (f.cheering && f.speed < 0.6) || (left ? this.axeT > 0 : armed);
      const goal = free ? 0 : f.grounded || f.airTime < 0.1 ? 1 : 0.25;
      gun.carry += (goal - gun.carry) * (f.warped ? 1 : 1 - Math.exp(-dt / 0.09));
      const punch = this.attackLeft === left ? aim : 0, kick = this.attackLeft === left ? recoil : gun.t >= 0 ? 0.6 * Math.exp(-gun.t * 14) : 0;
      // ---- carried at the hip, muzzle forward, a little out and down; the big cannon hangs lower
      const br = Math.sin(t * 1.9 + (left ? 0 : 0.6)), pose = gun.pose;
      pose.sw = lerp(-0.22, -0.3, run) + 0.012 * br; pose.ab = lerp(left ? 0.42 : 0.4, 0.34, run);
      pose.el = lerp(left ? 1.12 : 1.26, 1.4, run) + 0.02 * br; pose.tw = lerp(0.42, 0.12, run); pose.ht = 0;
      this.arm(gun, pose, gun.carry * lerp(1, 0.86, run) * (1 - punch) * (1 - point));
      if (!left && point > 0) { // the flourish: the right arm out too, like in the drawing (the left one is the shared pose)
        pose.sw = 0.05; pose.ab = 1.53 + 0.02 * Math.sin(t * 3.2); pose.el = 0.08; pose.tw = -0.14; pose.ht = Math.PI / 2;
        this.arm(gun, pose, point);
      }
      if (point > 0) b[gun.fore].rotation.z += gun.side * 0.16 * kick * point;
      if (punch > 0) { // straight ahead, a little outward: the chase camera sees the burst past his shoulder
        pose.sw = lerp(1.5, 1.62, recoil); pose.ab = 0.2;
        pose.el = lerp(0.05, 0.42, recoil); pose.tw = 0.05; pose.ht = 0;
        this.arm(gun, pose, punch);
      }

      // ---- fist ↔ back: it shrinks out of one place and grows in the other
      const stowGoal = f.gliding || (!left && armed) ? 1 : 0;
      gun.stow = f.warped || dt === 0 ? stowGoal : clamp(gun.stow + Math.sign(stowGoal - gun.stow) * Math.min(Math.abs(stowGoal - gun.stow), dt / STOW_TIME), 0, 1);
      const bone = b[gun.bone], size = Math.max(0.001, Math.abs(1 - 2 * gun.stow));
      if (gun.stow < 0.5) {
        const A = b[gun.arm], F = b[gun.fore], H = b[gun.hand];
        A.updateMatrix(); F.updateMatrix(); H.updateMatrix();
        PALM.makeTranslation(gun.side * (J.palm[0] - J.hand[0]), J.palm[1] - J.hand[1], J.palm[2] - J.hand[2]);
        _m.multiplyMatrices(A.matrix, F.matrix).multiply(H.matrix).multiply(PALM).decompose(_p, _q, _s);
        bone.position.copy(_p); bone.quaternion.copy(_q);
      } else { bone.position.copy(gun.back.p); bone.quaternion.copy(gun.back.q); }
      bone.scale.setScalar(size);

      // ---- the burst: the flame pops at the muzzle, the triangles fly out and shrink
      gun.t += dt;
      const u = gun.t / SHOT_TIME, on = u >= 0 && u < 1 && gun.stow < 0.5;
      b[gun.flash].scale.setScalar(on ? Math.max(0.001, smooth(u, 0, 0.18) * (1 - smooth(u, 0.35, 0.75))) : 0.001);
      const s = b[gun.shot];
      s.scale.setScalar(on ? Math.max(0.001, smooth(u, 0, 0.12) * (1 - smooth(u, 0.7, 1))) : 0.001);
      s.position.copy(b[gun.flash].position); s.position.y -= on ? 0.04 + SHOT_REACH * (1 - (1 - u) * (1 - u)) : 0;
    }
  }

  private fire(gun: Gun, delay: number): void { gun.t = -delay; }

  /** Turns an arm toward `p` by `w` (same angles and order as fidele/anim.ts `apply`). */
  private arm(gun: Gun, p: ArmPose, w: number): void {
    if (w <= 0.001) return;
    const b = this.bones, s = gun.side;
    b[gun.arm].quaternion.slerp(_q.setFromEuler(_e.set(-p.sw, s * p.tw, s * p.ab)), w);
    b[gun.fore].quaternion.slerp(_q.setFromEuler(_e.set(-p.el, 0, 0)), w);
    b[gun.hand].quaternion.slerp(_q.setFromEuler(_e.set(0, s * p.ht, 0)), w);
  }

  /** The tails float to his left; the wind of the run and of a fall carries them, each half a little later than the other. */
  private headband(f: HeroFrame): void {
    const t = f.time, dt = f.dt, sin = Math.sin(f.yaw), cos = Math.cos(f.yaw);
    const fwd = f.velocity.x * sin + f.velocity.z * cos, across = f.velocity.x * cos - f.velocity.z * sin;
    const windy = Math.min(1, (Math.abs(fwd) + Math.abs(f.velocity.y)) / 7);
    for (let i = 0; i < 2; i++) {
      const tail = this.tails[i], ph = i * 1.7;
      const rest = _d.set(0.92, i === 0 ? 0.03 : -0.42, -0.34);
      rest.x -= across * 0.1; rest.y -= clamp(f.velocity.y, -20, 20) * 0.09; rest.z -= fwd * 0.26;
      rest.y += lerp(0.09, 0.2, windy) * Math.sin(t * lerp(1.7, 11, windy) + ph);
      rest.z += lerp(0.07, 0.12, windy) * Math.sin(t * lerp(1.2, 8, windy) + ph * 2);
      rest.x = Math.max(rest.x, 0.3); // beside the head, never through it
      rest.normalize();
      if (f.warped || dt === 0) { tail.d.copy(rest); tail.v.set(0, 0, 0); tail.far.copy(rest); }
      else {
        for (const k of ['x', 'y', 'z'] as const) { tail.v[k] += ((rest[k] - tail.d[k]) * 150 - tail.v[k] * 15) * dt; tail.d[k] += tail.v[k] * dt; }
        tail.d.normalize();
        tail.far.lerp(tail.d, 1 - Math.exp(-dt * 9)).normalize();
      }
      const near = this.bones[i === 0 ? BONE.tailA : BONE.tailB], far = this.bones[i === 0 ? BONE.tailA2 : BONE.tailB2];
      near.quaternion.setFromUnitVectors(PLUS_X, tail.d);
      _p.copy(tail.far); _p.y += lerp(0.1, 0.24, windy) * Math.sin(t * lerp(1.7, 11, windy) + ph - 1.3);
      _q2.setFromUnitVectors(PLUS_X, _p.normalize());
      far.quaternion.copy(near.quaternion).invert().multiply(_q2);
    }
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
  return new Canonnier(ctx);
}
