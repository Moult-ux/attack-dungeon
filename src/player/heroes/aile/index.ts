/**
 * L'Ailé — the kids' drawing of a masked, horned fighter in black and white, with bat wings, a ringed tail, a patterned
 * sword, a scythe across the back and a smiling sun-wheel on a tray. HE FLIES WITH HIS WINGS: no canopy, no grips.
 *
 *   body.ts   the whole character modelled in code (Le Fidèle's skeleton + wings, tail, scythe, wheel)
 *   atlas.ts  the 1024² texture: faces, wing membrane, patterns        kit.ts  tubes, sheets and flat outlines
 *   wings.ts  the wings, driven through the same calls as the shared glider
 *
 * The body is animated by Le Fidèle's Animator; on top of it, here: the left arm carries the tray level like a waiter,
 * the sword is kept upright (or ahead), the bare-hands blow of the zombie worlds becomes a cut of that sword, the tail
 * follows, and in flight he lies forward, sword first, legs trailing, instead of hanging from a wing.
 * Two draw calls, like Le Fidèle: the lit body and its ink hull.
 */
import * as THREE from 'three/webgpu';
import {
  attribute, cameraPosition, cameraProjectionMatrix, float, max, mix, modelWorldMatrix, normalLocal, positionLocal,
  screenSize, step, texture, uniform, uv, vec3, vec4, vertexColor,
} from 'three/tsl';
import type { GameContext } from '../../../core/types';
import { ATTACK_TIME, type HeroAnchor, type HeroFrame, type HeroMetrics, type HeroModel } from '../types';
import { createRimLight } from '../shared/materials';
import { HeroRig } from '../shared/rig';
import { Animator } from '../fidele/anim';
import { FACE_SHIFT, PALETTE, createAtlas } from './atlas';
import { BONE, BONE_DEFS, J, PROP_L, PROP_R, X, buildBody } from './body';
import { Wings } from './wings';

const INK_WIDTH = 0.0105, INK_MIN_PX = 1.25;
/** How far he lies forward in flight (rad), on top of the rig's own swing: cruising, and hovering in a column of air. */
const PRONE = 0.78, HOVER = 0.12;
const { clamp, lerp, damp, smoothstep } = THREE.MathUtils;

const _q = new THREE.Quaternion(), _t = new THREE.Quaternion(), _e = new THREE.Euler();
const _d = new THREE.Vector3();
const ARM_CHAIN_L = [BONE.hips, BONE.spine, BONE.armL, BONE.foreL, BONE.handL];
const ARM_CHAIN_R = [BONE.hips, BONE.spine, BONE.armR, BONE.foreR, BONE.handR];

class Aile implements HeroModel {
  readonly root: THREE.Object3D;
  readonly metrics: HeroMetrics = { height: 2.06, cameraHeight: 1.5, radius: 0.9 };
  readonly sheet = { idle: 3.2, run: 0.74, cheer: 1.44, glide: 2.2 };
  readonly weaponMount = new THREE.Object3D();
  readonly handsFree = true;

  private readonly rig: HeroRig;
  private readonly rim = createRimLight();
  private readonly anim: Animator;
  private readonly wings: Wings;
  private readonly pivot = new THREE.Group();
  private readonly model = new THREE.Group();
  private readonly geometry = new THREE.BufferGeometry();
  private readonly hullGeometry = new THREE.BufferGeometry();
  private readonly skeleton: THREE.Skeleton;
  private readonly bones: THREE.Bone[] = [];
  private readonly atlas = createAtlas();
  private readonly bodyMaterial: THREE.MeshStandardNodeMaterial;
  private readonly inkMaterial: THREE.MeshBasicNodeMaterial;
  private readonly faceShift = uniform(new THREE.Vector2(0, 0));
  private readonly glow = uniform(1);
  private readonly lift01 = uniform(1);
  /** 0 = on his feet … 1 = flying pose. */
  private fly = 0;
  private prone = 0;
  private carry = 1;
  private armed = 0;
  private strikeT = -1;
  private strikeSide = 1;
  private trail = 0;
  private lift = 0;
  private sway = 0;

  constructor(private readonly ctx: GameContext) {
    // ---------------------------------------------------------------- geometry (one buffer set, two views)
    const g = buildBody();
    const attr = (array: Float32Array, size: number) => new THREE.BufferAttribute(array, size);
    const position = attr(g.position, 3), color = attr(g.color, 3);
    const skinIndex = new THREE.BufferAttribute(g.skinIndex, 4), skinWeight = attr(g.skinWeight, 4);
    const index = new THREE.BufferAttribute(g.position.length / 3 > 65535 ? g.index : new Uint16Array(g.index), 1);
    for (const geo of [this.geometry, this.hullGeometry]) {
      geo.setAttribute('position', position);
      geo.setAttribute('color', color);
      geo.setAttribute('skinIndex', skinIndex);
      geo.setAttribute('skinWeight', skinWeight);
      geo.setIndex(index);
      geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 2.2);
      geo.boundingBox = new THREE.Box3(new THREE.Vector3(-2, -0.3, -2), new THREE.Vector3(2, 2.6, 2));
    }
    this.geometry.setAttribute('normal', attr(g.normal, 3));
    this.geometry.setAttribute('uv', attr(g.uv, 2));
    this.geometry.setAttribute('fx', attr(g.fx, 2));
    this.hullGeometry.setAttribute('normal', attr(g.onormal, 3));
    this.hullGeometry.setAttribute('ow', attr(g.ow, 1));

    // ---------------------------------------------------------------- skeleton
    const bones = this.bones;
    BONE_DEFS.forEach(([parent, x, y, z], i) => {
      const bone = new THREE.Bone();
      bone.name = `aile-bone-${i}`;
      if (parent < 0) { bone.position.set(x, y, z); this.model.add(bone); }
      else { const p = BONE_DEFS[parent]; bone.position.set(x - p[1], y - p[2], z - p[3]); bones[parent].add(bone); }
      bones.push(bone);
    });
    this.model.updateMatrixWorld(true);
    this.skeleton = new THREE.Skeleton(bones);

    // ---------------------------------------------------------------- materials
    const fx = attribute('fx', 'vec2');
    const tint = vertexColor(0).rgb;
    const map = texture(this.atlas, uv().add(this.faceShift.mul(fx.y)));
    const base = tint.mul(mix(vec3(1, 1, 1), map.rgb, fx.x));
    const body = new THREE.MeshStandardNodeMaterial({ roughness: 0.8, metalness: 0 });
    body.colorNode = base;
    // Black on black must stay readable: a stronger rim than the other heroes', and a breath of violet everywhere.
    const glowMask = step(uv().y, -0.5).mul(uv().x);
    body.emissiveNode = this.rim.emissive(base, 0.42, 2.3, 0.14).add(vec3(0.012, 0.0095, 0.021).mul(this.lift01)).add(base.mul(fx.y.mul(0.1))).add(base.mul(glowMask.mul(this.glow)));
    this.bodyMaterial = body;

    const ink = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide });
    const inkColor = new THREE.Color(PALETTE.ink);
    const dist = cameraPosition.sub(modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz).length();
    const pixel = dist.mul(2).div((cameraProjectionMatrix as any).element(1).element(1).mul(screenSize.y));
    ink.positionNode = positionLocal.add(normalLocal.normalize().mul(max(float(INK_WIDTH), pixel.mul(INK_MIN_PX)).mul(attribute('ow', 'float'))));
    ink.colorNode = vec3(inkColor.r, inkColor.g, inkColor.b).add(vertexColor(0).rgb.mul(0.03));
    this.inkMaterial = ink;

    const makeMesh = (geo: THREE.BufferGeometry, mat: THREE.Material, name: string, shadow: boolean) => {
      const mesh = new THREE.SkinnedMesh(geo, mat);
      mesh.name = name;
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = shadow;
      mesh.bind(this.skeleton, new THREE.Matrix4());
      this.model.add(mesh);
    };
    makeMesh(this.geometry, body, 'hero', true);
    makeMesh(this.hullGeometry, ink, 'hero-ink', false);

    // ---------------------------------------------------------------- anchors, weapon mount
    const anchor = (bone: number, joint: readonly number[], at: readonly number[], mirror = false) => {
      const o = new THREE.Object3D();
      o.position.set((at[0] - joint[0]) * (mirror ? -1 : 1), at[1] - joint[1], at[2] - joint[2]);
      bones[bone].add(o);
      return o;
    };
    const palmL = anchor(BONE.handL, J.hand, J.palm), palmR = anchor(BONE.handR, J.hand, J.palm, true);
    this.weaponMount.name = 'hero-weapon-mount';
    this.weaponMount.rotation.set(Math.PI / 2 - 0.15, 0, 0.65);
    this.weaponMount.scale.setScalar(0.55);
    palmR.add(this.weaponMount);

    // ---------------------------------------------------------------- rig: his wings in place of the canopy
    this.anim = new Animator(bones);
    this.wings = new Wings(bones);
    this.rig = new HeroRig({ tiltPivot: 1.05, leanPivot: Wings.pivot, headHeight: J.headCentre[1], glider: this.wings });
    this.root = this.rig.root;
    this.pivot.position.y = Wings.pivot; this.model.position.y = -Wings.pivot;
    this.pivot.add(this.model);
    this.rig.body.add(this.pivot);
    this.rig.setAnchor('head', anchor(BONE.head, J.head, J.headCentre));
    this.rig.setAnchor('handL', palmL);
    this.rig.setAnchor('handR', palmR);
    this.rig.setAnchor('footL', anchor(BONE.footL, J.foot, J.sole));
    this.rig.setAnchor('footR', anchor(BONE.footR, J.foot, J.sole, true));
  }

  get gliderAmount(): number { return this.rig.gliderAmount; }
  get prewarm(): boolean { return this.rig.prewarm; }
  set prewarm(v: boolean) { this.rig.prewarm = v; }

  update(f: HeroFrame): void {
    const b = this.bones, dt = f.dt, t = f.time;
    this.anim.update(f);
    if (this.anim.kick !== 0) this.rig.kick(this.anim.kick);
    this.rig.update(f);
    this.wings.pose(f);

    // ---------------------------------------------------------------- the flying pose
    const snap = f.warped;
    this.fly = snap ? (f.gliding ? 1 : 0) : damp(this.fly, f.gliding ? 1 : 0, f.gliding ? 7 : 10, dt);
    const fast = Math.min(1, f.speed / 9), fly = this.fly;
    const lie = f.gliding ? (f.inUpdraft ? HOVER : lerp(0.3, PRONE, fast)) : 0;
    this.prone = snap ? lie : damp(this.prone, lie, 4.5, dt);
    this.pivot.rotation.x = this.prone;
    this.pivot.position.y = Wings.pivot + this.wings.heave;
    if (fly > 0.001) {
      const kick = Math.sin(t * 2.4) * 0.07, up = 1 - smoothstep(this.prone, HOVER, PRONE);
      this.turn(BONE.legL, 0.16 + kick - 0.3 * up, 0.1, 0.05, fly); this.turn(BONE.shinL, 0.24 + 0.5 * up, 0, 0, fly); this.turn(BONE.footL, 0.62, 0, 0, fly);
      this.turn(BONE.legR, -0.04 - kick - 0.1 * up, -0.1, -0.05, fly); this.turn(BONE.shinR, 0.5 + 0.35 * up, 0, 0, fly); this.turn(BONE.footR, 0.62, 0, 0, fly);
      this.turn(BONE.spine, -0.1, 0, 0, fly);
      this.turn(BONE.head, -0.62 * (this.prone / PRONE) - 0.12, clamp(f.turnRate * 0.25, -0.4, 0.4), 0, fly);
      // sword arm thrown forward when he dives along, held out to the side when he hovers
      this.turn(BONE.armR, lerp(-2.35, -0.35, up), 0, lerp(-0.3, -0.75, up), fly); this.turn(BONE.foreR, lerp(-0.2, -0.65, up), 0, 0, fly); this.turn(BONE.handR, 0, 0, 0, fly);
    }

    // ---------------------------------------------------------------- the right arm: sword half raised, bare-hands blow = a cut
    const holding = f.weapon !== null && f.weapon !== 'poings';
    this.armed = snap ? (holding ? 1 : 0) : damp(this.armed, holding ? 1 : 0, 18, dt);
    const cheer = this.anim.face === 'happy' ? 1 : 0;
    if (!holding && fly < 0.999) {
      const run = f.grounded ? Math.min(1, f.speed / 7) : 0, air = f.grounded ? 0 : 1, k = (1 - fly) * (1 - cheer) * (1 - 0.65 * air);
      const swing = b[BONE.armR].rotation.x;
      this.turn(BONE.armR, lerp(-0.3, 0.25, run) + swing * 0.2, lerp(-0.3, 0, run), lerp(-0.42, -0.5, run), k);
      this.turn(BONE.foreR, lerp(-1.0, -0.62, run), 0, 0, k); this.turn(BONE.handR, 0, 0, 0, k);
    }
    if (snap) this.strikeT = -1;
    if (f.attack && f.weapon === 'poings') { this.strikeT = 0; this.strikeSide = -this.strikeSide; }
    let cut = 0, blow = 0;
    if (this.strikeT >= 0) {
      this.strikeT += dt;
      const u = this.strikeT / ATTACK_TIME.poings;
      if (u >= 1) this.strikeT = -1;
      else {
        blow = smoothstep(u, 0, 0.1) * (1 - smoothstep(u, 0.75, 1)); cut = smoothstep(u, 0.14, 0.52);
        const sweep = this.strikeSide > 0 ? cut : 1 - cut; // right to left, then back
        this.turn(BONE.armR, -1.25, lerp(-1.0, 0.75, sweep), 0, blow); this.turn(BONE.foreR, -0.25, 0, 0, blow); this.turn(BONE.handR, 0, 0, 0, blow);
        b[BONE.spine].rotation.y = lerp(b[BONE.spine].rotation.y, lerp(-0.4, 0.45, sweep), blow);
        b[BONE.head].rotation.y = lerp(b[BONE.head].rotation.y, -lerp(-0.3, 0.35, sweep), blow);
      }
    }

    // ---------------------------------------------------------------- the left arm: the tray, always level
    const want = cheer ? 0.55 : 1;
    this.carry = snap ? want : damp(this.carry, want, 9, dt);
    const bob = 0.03 * Math.sin(t * 1.9);
    this.turn(BONE.armL, lerp(-0.3, -0.75, fly) + bob, lerp(0.45, 0.2, fly), 0.36, this.carry);
    this.turn(BONE.foreL, lerp(-1.42, -1.15, fly) - bob, 0, 0, this.carry); this.turn(BONE.handL, 0, 0, 0, this.carry);

    // ---------------------------------------------------------------- props, aimed in the model's frame
    const flat = -this.pivot.rotation.x - this.rig.lean.rotation.x;
    this.aim(PROP_L, ARM_CHAIN_L, _e.set(flat * fly, 0.12, 0));
    const run = f.grounded ? Math.min(1, f.speed / 7) : 0;
    _e.set(lerp(lerp(0.1, 0.5, run), 0.12, fly), 0, lerp(lerp(0.07, 0.42, run), 0.1, fly));
    this.aim(PROP_R, ARM_CHAIN_R, _e);
    if (blow > 0) {
      // the blade points where the arm points
      _d.set(0, -1, 0).applyQuaternion(this.chain(ARM_CHAIN_R, _q));
      _t.setFromUnitVectors(_up, _d).premultiply(_q.invert());
      b[PROP_R].quaternion.slerp(_t, blow);
    }
    b[PROP_L].scale.setScalar(1);
    b[PROP_R].scale.setScalar(Math.max(0.001, 1 - this.armed));
    b[X.wheel].rotation.set(0, 0, -t * (0.7 + 1.6 * fly) % (Math.PI * 2));

    // ---------------------------------------------------------------- scythe: swings with the run, hangs along the legs in flight
    b[X.scythe].rotation.set(0, 0, lerp(0.02 * Math.sin(t * 1.6) + 0.05 * run * Math.sin(t * 9), -2.15, fly));
    b[X.scythe].scale.setScalar(lerp(1, 0.8, fly));

    // ---------------------------------------------------------------- tail: curls at rest, streams behind
    const fwd = f.velocity.x * Math.sin(f.yaw) + f.velocity.z * Math.cos(f.yaw);
    const kt = snap || dt === 0 ? 1 : 1 - Math.exp(-dt * 5);
    this.trail += (clamp(fwd / 7, 0, 1) * (1 - fly) - this.trail) * kt;
    this.lift += (clamp(-f.velocity.y * 0.03, -0.3, 0.45) * (f.grounded ? 0 : 1) * (1 - fly) - this.lift) * kt;
    this.sway += (clamp(-f.turnRate * 0.3, -0.5, 0.5) - this.sway) * kt;
    for (let i = 0; i < X.tailCount; i++) {
      const w = Math.sin(t * lerp(1.5, 3.4, Math.max(this.trail, fly)) - i * 0.75), a = 0.05 + 0.018 * i;
      const bone = b[X.tail + i];
      // at rest: the curl of the drawing, waving; running: turned behind him; flying: uncurled along the legs
      bone.rotation.set(0.05 * w * this.trail + (i ? 0.12 : -0.15) * fly + this.lift * 0.2, (i === 0 ? 0.75 * this.trail + 0.5 * fly : 0.06 * this.trail) + a * 0.6 * w, a * w * (1 - 0.4 * fly) + (i === 0 ? -0.6 * fly + this.lift * 0.6 : -0.3 * fly) + this.sway * 0.25);
    }

    // ---------------------------------------------------------------- face, light
    this.rim.update(f.timeOfDay);
    this.lift01.value = 1 + 1.6 * clamp(f.timeOfDay, 0, 1);
    this.glow.value = 0.8 + 2.2 * clamp(f.timeOfDay, 0, 1);
    const shift = FACE_SHIFT[this.anim.face];
    (this.faceShift.value as THREE.Vector2).set(shift[0], shift[1]);
  }

  /** Blends a bone's rotation toward (x, y, z) by k. */
  private turn(bone: number, x: number, y: number, z: number, k: number): void {
    const r = this.bones[bone].rotation;
    r.set(lerp(r.x, x, k), lerp(r.y, y, k), lerp(r.z, z, k));
  }

  /** Orientation of the end of a bone chain in the model's frame. */
  private chain(ids: readonly number[], out: THREE.Quaternion): THREE.Quaternion {
    out.identity();
    for (const i of ids) out.multiply(this.bones[i].quaternion);
    return out;
  }

  /** Turns a prop so that it stands at `e` in the model's frame, whatever the arm does. */
  private aim(prop: number, ids: readonly number[], e: THREE.Euler): void {
    this.bones[prop].quaternion.copy(this.chain(ids, _q).invert()).multiply(_t.setFromEuler(e));
  }

  getAnchor(anchor: HeroAnchor, out: THREE.Vector3): THREE.Vector3 {
    if (anchor === 'wingTipL' || anchor === 'wingTipR') return this.wings.tip(anchor === 'wingTipL', out);
    return this.rig.getAnchor(anchor, out);
  }

  dispose(): void {
    this.rig.dispose();
    this.pivot.removeFromParent();
    this.geometry.dispose();
    this.hullGeometry.dispose();
    this.bodyMaterial.dispose();
    this.inkMaterial.dispose();
    this.skeleton.dispose();
    this.atlas.dispose();
  }
}

const _up = new THREE.Vector3(0, 1, 0);

export async function createHero(ctx: GameContext): Promise<HeroModel> {
  return new Aile(ctx);
}
