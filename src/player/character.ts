/**
 * The hero: model, materials, animation state machine (idle / walk / run / jump / fall / land / glide / cheer),
 * procedural lean, squash & stretch, and the glider it carries.
 *
 * Hierarchy:  root (feet position + yaw) → tilt (bank + attitude, pivot at chest height) → lean (body swing, pivot at
 *             the hands) → squash → model.   The glider hangs off `tilt`, so the body can trail behind the wing.
 */
import * as THREE from 'three/webgpu';
import { float, normalView, positionViewDirection, saturation, texture, uniform } from 'three/tsl';
import type { GameContext } from '../core/types';
import type { PlayerController } from './controller';
import { createGlider, type Glider } from './glider';

/** Body scale: the mage is ≈ 1.75 m to the hat brim, ≈ 2.1 m to the tip of the hat. */
const MODEL_SCALE = 0.78;
const TILT_PIVOT = 1.05;
/** Height of the hands on the grips: the body swings around this line while gliding. */
const LEAN_PIVOT = 1.2;
const ARM_BONE = /^(upperarm|lowerarm|wrist|hand)\.?[lr]$/i;
const LEG_OR_HEAD = /^(upperleg|lowerleg|foot|toes)\.?[lr]$|^head$/i;

type ClipName = 'idle' | 'walk' | 'run' | 'jumpStart' | 'fall' | 'land' | 'glide' | 'cheer';
const CLIPS: ClipName[] = ['idle', 'walk', 'run', 'jumpStart', 'fall', 'land', 'glide', 'cheer'];
/** Where the one-shot clips start: skip the wind-up so the body reacts the instant the button is pressed. */
const JUMP_START_AT = 0.3;
const LAND_START_AT = 0.1;

const C_RIM_DAY = new THREE.Color(0.62, 0.82, 1.0);
const C_RIM_DUSK = new THREE.Color(1.0, 0.62, 0.42);

export class Character {
  readonly root = new THREE.Group();
  readonly tilt = new THREE.Group();
  readonly glider: Glider;
  private readonly lean = new THREE.Group();
  private readonly squash = new THREE.Group();
  private readonly model: THREE.Object3D;
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions = {} as Record<ClipName, THREE.AnimationAction>;
  private readonly weight = {} as Record<ClipName, number>;
  private readonly goal = {} as Record<ClipName, number>;
  private readonly rim = uniform(new THREE.Color().copy(C_RIM_DAY));

  private jumpTimer = 0;
  private landTimer = 0;
  private stretch = 1;
  private stretchVel = 0;
  private pitch = 0;
  private roll = 0;
  private swing = 0;
  private yOffset = 0;
  private lastY = 0;
  private lastYaw = 0;
  private wasGrounded = false;
  private yawRate = 0;
  private warp = -1;

  static async load(ctx: GameContext): Promise<Character> {
    const gltf = await ctx.assets.gltf('characters/hero.glb');
    return new Character(gltf.scene, gltf.animations);
  }

  private constructor(model: THREE.Object3D, clips: THREE.AnimationClip[]) {
    this.model = model;
    this.root.name = 'player';
    model.scale.setScalar(MODEL_SCALE);

    // ---- material: the palette texture, a touch more saturated, with a soft sky-coloured rim so the
    //      silhouette reads against grass, stone and sky alike.
    model.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if (!mesh.isMesh) return;
      const old = mesh.material as THREE.MeshStandardMaterial;
      const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.82, metalness: 0 });
      if (old.map) {
        // Lift the darkest palette entries (navy robe, hat) so nothing ever reads as black, then saturate a little.
        const base = saturation(texture(old.map).rgb.pow(0.8), float(1.15)).mul(1.05);
        mat.colorNode = base;
        const fresnel = float(1).sub(normalView.dot(positionViewDirection).saturate()).pow(2.6);
        mat.emissiveNode = this.rim.mul(fresnel.mul(0.3)).add(base.mul(0.07));
      } else mat.color.copy(old.color);
      mesh.material = mat;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
    });

    // ---- animation
    this.mixer = new THREE.AnimationMixer(model);
    const byName = new Map(clips.map((c) => [c.name, c]));
    const fall = byName.get('fall'), tpose = byName.get('tpose');
    const grips = { left: new THREE.Vector3(0.5, 1.15, 0.05), right: new THREE.Vector3(-0.5, 1.15, 0.05) };
    if (fall) byName.set('glide', buildGlideClip(model, fall, tpose, grips));
    for (const name of CLIPS) {
      const clip = byName.get(name) ?? byName.get('idle') ?? clips[0];
      const action = this.mixer.clipAction(clip);
      if (name === 'jumpStart' || name === 'land') { action.setLoop(THREE.LoopOnce, 1); action.clampWhenFinished = true; }
      action.enabled = true;
      action.setEffectiveWeight(name === 'idle' ? 1 : 0);
      action.play();
      this.actions[name] = action;
      this.weight[name] = name === 'idle' ? 1 : 0;
      this.goal[name] = 0;
    }
    this.actions.glide.timeScale = 0.7;

    // ---- hierarchy
    this.tilt.position.y = TILT_PIVOT;
    this.lean.position.y = LEAN_PIVOT - TILT_PIVOT;
    this.squash.position.y = -LEAN_PIVOT;
    this.squash.add(model);
    this.lean.add(this.squash);
    this.tilt.add(this.lean);
    this.root.add(this.tilt);

    this.glider = createGlider();
    this.glider.setGrips(grips.left, grips.right);
    const gliderMount = new THREE.Group();
    gliderMount.position.y = -TILT_PIVOT;
    gliderMount.add(this.glider.group);
    this.tilt.add(gliderMount);
  }

  /** Wing tip in world space (for trails). */
  getWingTip(left: boolean, out: THREE.Vector3): THREE.Vector3 {
    return this.glider.group.localToWorld(out.copy(left ? this.glider.tipLeft : this.glider.tipRight));
  }

  update(dt: number, ctrl: PlayerController, ctx: GameContext): void {
    const p = ctrl.renderPos;
    const speed = Math.hypot(ctrl.vel.x, ctrl.vel.z);
    const warped = ctrl.warpCount !== this.warp;
    if (warped) {
      this.warp = ctrl.warpCount;
      this.yOffset = 0; this.lastY = p.y; this.lastYaw = ctrl.renderYaw; this.pitch = 0; this.roll = 0; this.swing = 0;
      this.jumpTimer = 0; this.landTimer = 0;
    }

    // ---------------------------------------------------------------- one-shot triggers
    if (ctrl.justJumped) {
      this.jumpTimer = this.actions.jumpStart.getClip().duration - JUMP_START_AT;
      this.actions.jumpStart.reset(); this.actions.jumpStart.time = JUMP_START_AT;
      this.landTimer = 0;
      this.stretchVel += 3.4;
    }
    if (ctrl.justLanded > 0) {
      const impact = ctrl.justLanded;
      this.stretchVel -= Math.min(1.2 + impact * 0.22, 5);
      if (impact > 9 && speed < 3.5) {
        this.landTimer = 0.42;
        this.actions.land.reset(); this.actions.land.time = LAND_START_AT;
      }
      this.jumpTimer = 0;
    }
    if (ctrl.justOpened) this.stretchVel += 2.2;
    this.jumpTimer = Math.max(0, this.jumpTimer - dt);
    this.landTimer = Math.max(0, this.landTimer - dt);
    if (speed > 3.5) this.landTimer = Math.min(this.landTimer, 0.1);

    // ---------------------------------------------------------------- pick the pose
    const g = this.goal;
    for (const n of CLIPS) g[n] = 0;
    let tau = 0.09;
    if (ctrl.gliding) { g.glide = 1; tau = 0.11; }
    else if (!ctrl.grounded && (ctrl.airTime > 0.1 || this.jumpTimer > 0)) {
      if (this.jumpTimer > 0.04) { g.jumpStart = 1; tau = 0.05; } else { g.fall = 1; tau = 0.14; }
    } else if (this.landTimer > 0.1) { g.land = 1; tau = 0.05; }
    else if (ctx.game.phase === 'won' && speed < 0.6) { g.cheer = 1; tau = 0.2; }
    else {
      const k = speed / 7;
      const run = THREE.MathUtils.smoothstep(k, 0.42, 0.85);
      const move = THREE.MathUtils.smoothstep(k, 0.02, 0.22);
      g.idle = 1 - move; g.walk = move * (1 - run); g.run = move * run;
      this.actions.run.timeScale = 0.55 + 0.75 * k;
      this.actions.walk.timeScale = THREE.MathUtils.clamp(speed / 2.6, 0.7, 1.7);
      tau = this.landTimer > 0 ? 0.12 : 0.1;
    }
    const kf = 1 - Math.exp(-dt / tau);
    let sum = 0;
    for (const n of CLIPS) { this.weight[n] += (g[n] - this.weight[n]) * kf; sum += this.weight[n]; }
    for (const n of CLIPS) this.actions[n].setEffectiveWeight(this.weight[n] / (sum || 1));
    this.mixer.update(dt);

    // ---------------------------------------------------------------- squash & stretch (spring)
    this.stretchVel += (-(this.stretch - 1) * 240 - this.stretchVel * 17) * dt;
    this.stretch = THREE.MathUtils.clamp(this.stretch + this.stretchVel * dt, 0.62, 1.32);
    const wide = 1 / Math.sqrt(this.stretch);
    this.squash.scale.set(wide, this.stretch, wide);

    // ---------------------------------------------------------------- lean & bank
    const yaw = ctrl.renderYaw;
    if (dt > 1e-5) {
      let d = yaw - this.lastYaw; d -= Math.PI * 2 * Math.floor((d + Math.PI) / (Math.PI * 2));
      this.yawRate += (THREE.MathUtils.clamp(d / dt, -12, 12) - this.yawRate) * (1 - Math.exp(-10 * dt));
    }
    this.lastYaw = yaw;
    // pitch/roll move the whole assembly (wing included); swing only the body, hanging from the hands.
    let pitchGoal = 0, rollGoal = 0, swingGoal = 0;
    if (ctrl.gliding) {
      const fast = Math.min(speed / 12, 1);
      if (ctrl.inUpdraft) { pitchGoal = -0.1; rollGoal = Math.sin(ctx.elapsed * 2.1) * 0.07; swingGoal = -0.08; }
      else {
        pitchGoal = -0.06 + Math.sin(ctx.elapsed * 1.3) * 0.02;
        rollGoal = THREE.MathUtils.clamp(-ctrl.turnRate * 0.23, -0.6, 0.6) * (0.35 + 0.65 * fast) + Math.sin(ctx.elapsed * 1.9) * 0.025;
        swingGoal = 0.04 + fast * 0.36 + Math.sin(ctx.elapsed * 2.3) * 0.03;
      }
    } else if (ctrl.grounded) {
      pitchGoal = Math.min(speed / 7, 1) * 0.1;
      rollGoal = THREE.MathUtils.clamp(-this.yawRate * 0.035, -0.22, 0.22) * Math.min(speed / 4, 1);
    } else pitchGoal = THREE.MathUtils.clamp(-ctrl.vel.y * 0.006, -0.08, 0.14);
    const kl = 1 - Math.exp(-(ctrl.gliding ? 5.5 : 9) * dt);
    this.pitch += (pitchGoal - this.pitch) * kl;
    this.roll += (rollGoal - this.roll) * kl;
    this.swing += (swingGoal - this.swing) * (1 - Math.exp(-4 * dt));
    this.tilt.rotation.set(this.pitch, 0, this.roll);
    this.lean.rotation.x = this.swing;

    // ---------------------------------------------------------------- placement (step pops are smoothed out)
    if (!warped && ctrl.grounded) {
      const dy = p.y - this.lastY;
      const allow = speed * dt * 1.3 + 0.012;
      if (Math.abs(dy) > allow && (this.wasGrounded || ctrl.justLanded > 0) && Math.abs(dy) < 0.8) this.yOffset -= dy - Math.sign(dy) * allow;
    }
    this.yOffset = THREE.MathUtils.clamp(this.yOffset, -0.6, 0.6) * Math.exp(-16 * dt);
    this.lastY = p.y; this.wasGrounded = ctrl.grounded;
    this.root.position.set(p.x, p.y + this.yOffset, p.z);
    this.root.rotation.y = yaw;

    // ---------------------------------------------------------------- glider
    if (ctrl.gliding) this.glider.open(); else this.glider.close();
    this.glider.update(dt, speed);

    // Rim light follows the sky: cool at midday, warm at dusk.
    (this.rim.value as THREE.Color).copy(C_RIM_DAY).lerp(C_RIM_DUSK, THREE.MathUtils.smoothstep(ctx.env.timeOfDay, 0.35, 0.95));
  }
}

/**
 * Builds the "hanging under the glider" clip: legs and head keep the dangling motion of the fall clip, the torso
 * is held still and the arms are raised from the T-pose into a Y so the hands meet the grips.
 * Also reports where the hands end up (in the model root's frame, scale applied) so the grips can be put there.
 */
function buildGlideClip(model: THREE.Object3D, fall: THREE.AnimationClip, tpose: THREE.AnimationClip | undefined, grips: { left: THREE.Vector3; right: THREE.Vector3 }): THREE.AnimationClip {
  const bones = new Map<string, THREE.Object3D>();
  model.traverse((o) => { if ((o as THREE.Bone).isBone) bones.set(o.name, o); });
  const saved = new Map<THREE.Object3D, { q: THREE.Quaternion; p: THREE.Vector3 }>();
  for (const b of bones.values()) saved.set(b, { q: b.quaternion.clone(), p: b.position.clone() });

  const applyFirstFrame = (clip: THREE.AnimationClip, filter: (bone: string) => boolean) => {
    for (const t of clip.tracks) {
      const dot = t.name.lastIndexOf('.');
      const bone = bones.get(t.name.slice(0, dot)), prop = t.name.slice(dot + 1);
      if (!bone || !filter(bone.name)) continue;
      if (prop === 'quaternion') bone.quaternion.fromArray(t.values, 0);
      else if (prop === 'position') bone.position.fromArray(t.values, 0);
    }
  };
  applyFirstFrame(fall, () => true);
  if (tpose) applyFirstFrame(tpose, (n) => ARM_BONE.test(n));

  // Raise the arms. Rotations are expressed in the model frame (Z = forward) and converted to bone-local.
  const pq = new THREE.Quaternion(), dq = new THREE.Quaternion(), e = new THREE.Euler();
  const rotateWorld = (bone: THREE.Object3D | undefined, rx: number, ry: number, rz: number) => {
    if (!bone || !bone.parent) return;
    model.updateMatrixWorld(true);
    bone.parent.getWorldQuaternion(pq);
    dq.setFromEuler(e.set(rx, ry, rz, 'ZYX'));
    // local' = P⁻¹ · D · P · local
    bone.quaternion.premultiply(pq).premultiply(dq).premultiply(pq.clone().invert());
  };
  const find = (re: RegExp) => [...bones.values()].find((b) => re.test(b.name));
  for (const s of [1, -1]) {
    const side = s > 0 ? 'l' : 'r';
    rotateWorld(find(new RegExp(`^upperarm\\.?${side}$`, 'i')), 0, -0.18 * s, 0.62 * s);
    rotateWorld(find(new RegExp(`^lowerarm\\.?${side}$`, 'i')), 0, 0, 0.5 * s);
  }
  model.updateMatrixWorld(true);
  const handL = find(/^hand\.?l$/i), handR = find(/^hand\.?r$/i);
  const inv = new THREE.Matrix4().copy(model.matrixWorld).invert();
  const scale = model.scale.x;
  if (handL) grips.left.copy(handL.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv)).multiplyScalar(scale);
  if (handR) grips.right.copy(handR.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv)).multiplyScalar(scale);

  const tracks: THREE.KeyframeTrack[] = [];
  for (const t of fall.tracks) {
    const dot = t.name.lastIndexOf('.');
    const boneName = t.name.slice(0, dot), prop = t.name.slice(dot + 1);
    const bone = bones.get(boneName);
    if (!bone) continue;
    if (LEG_OR_HEAD.test(boneName)) { tracks.push(t.clone()); continue; }
    // Torso and arms: frozen in the constructed pose.
    if (prop === 'quaternion') tracks.push(new THREE.QuaternionKeyframeTrack(t.name, [0], bone.quaternion.toArray()));
    else if (prop === 'position') tracks.push(new THREE.VectorKeyframeTrack(t.name, [0], bone.position.toArray()));
  }
  // Bones the fall clip does not animate but the pose changed (none in practice) keep their rest values.
  for (const [b, s] of saved) { b.quaternion.copy(s.q); b.position.copy(s.p); }
  model.updateMatrixWorld(true);
  return new THREE.AnimationClip('glide', fall.duration, tracks);
}
