/**
 * Animation state machine for a rigged glTF character (any model whose clips follow the naming of
 * tools/build-hero.mjs: idle · walk · run · jumpStart · fall · land · cheer · tpose).
 *
 *   ClipMachine      weights the clips from a HeroFrame (idle / walk / run blend by speed, jump → fall → land,
 *                    glide, cheer) with short cross-fades, and advances the mixer.
 *   buildGlideClip   makes the missing "hanging under the glider" clip out of `fall` + `tpose`, and reports where
 *                    the hands end up so the glider's grips can be put there.
 *
 * Nothing here knows about a particular hero: bind it to the Mage's skeleton, to another KayKit adventurer, or to
 * the same skeleton carrying your own rigid parts (attach meshes to the bones: `findBone(model, /^head$/i)`).
 */
import * as THREE from 'three/webgpu';
import type { HeroFrame } from '../types';

export type ClipName = 'idle' | 'walk' | 'run' | 'jumpStart' | 'fall' | 'land' | 'glide' | 'cheer';
export const CLIP_NAMES: readonly ClipName[] = ['idle', 'walk', 'run', 'jumpStart', 'fall', 'land', 'glide', 'cheer'];

export interface ClipMachineOptions {
  /** Where the one-shot clips start, seconds: skip the wind-up so the body reacts the instant the button is pressed. */
  jumpStartAt?: number;
  landStartAt?: number;
  /** Speed of the glide clip (the dangling legs). */
  glideTimeScale?: number;
  /** Ground speed (m/s) at which the walk / run cycles play at their authored speed × the factors below. */
  runSpeed?: number;
}

/** KayKit bone names: `upperarm.l`, `lowerarm.l`, `wrist.l`, `hand.l`, `upperleg.l`, `lowerleg.l`, `foot.l`, `toes.l`, `head`… */
const ARM_BONE = /^(upperarm|lowerarm|wrist|hand)\.?[lr]$/i;
const LEG_OR_HEAD = /^(upperleg|lowerleg|foot|toes)\.?[lr]$|^head$/i;

export function findBone(model: THREE.Object3D, name: RegExp): THREE.Object3D | undefined {
  let found: THREE.Object3D | undefined;
  model.traverse((o) => { if (!found && (o as THREE.Bone).isBone && name.test(o.name)) found = o; });
  return found;
}

export class ClipMachine {
  readonly mixer: THREE.AnimationMixer;
  readonly actions = {} as Record<ClipName, THREE.AnimationAction>;
  private readonly weight = {} as Record<ClipName, number>;
  private readonly goal = {} as Record<ClipName, number>;
  private readonly jumpStartAt: number;
  private readonly landStartAt: number;
  private readonly runSpeed: number;
  private jumpTimer = 0;
  private landTimer = 0;

  /**
   * @param model  root of the rig the clips animate (the tracks address its bones by name)
   * @param clips  any list containing the names above; a missing one falls back to `idle`
   */
  constructor(private readonly model: THREE.Object3D, clips: readonly THREE.AnimationClip[], o: ClipMachineOptions = {}) {
    this.jumpStartAt = o.jumpStartAt ?? 0.3;
    this.landStartAt = o.landStartAt ?? 0.1;
    this.runSpeed = o.runSpeed ?? 7;
    this.mixer = new THREE.AnimationMixer(model);
    const byName = new Map(clips.map((c) => [c.name, c]));
    for (const name of CLIP_NAMES) {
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
    this.actions.glide.timeScale = o.glideTimeScale ?? 0.7;
  }

  update(f: HeroFrame): void {
    const dt = f.dt, speed = f.speed;
    if (f.warped) {
      this.jumpTimer = 0; this.landTimer = 0;
      // Cycles restart: what follows a warp depends only on what follows (reproducible character sheets).
      for (const n of CLIP_NAMES) { this.actions[n].time = 0; this.weight[n] = 0; }
      this.weight.idle = 1;
    }

    // ---------------------------------------------------------------- one-shot triggers
    if (f.jumped) {
      this.jumpTimer = this.actions.jumpStart.getClip().duration - this.jumpStartAt;
      this.actions.jumpStart.reset(); this.actions.jumpStart.time = this.jumpStartAt;
      this.landTimer = 0;
    }
    if (f.landed > 0) {
      if (f.landed > 9 && speed < 3.5) {
        this.landTimer = 0.42;
        this.actions.land.reset(); this.actions.land.time = this.landStartAt;
      }
      this.jumpTimer = 0;
    }
    this.jumpTimer = Math.max(0, this.jumpTimer - dt);
    this.landTimer = Math.max(0, this.landTimer - dt);
    if (speed > 3.5) this.landTimer = Math.min(this.landTimer, 0.1);

    // ---------------------------------------------------------------- pick the pose
    const g = this.goal;
    for (const n of CLIP_NAMES) g[n] = 0;
    let tau = 0.09;
    if (f.gliding) { g.glide = 1; tau = 0.11; }
    else if (!f.grounded && (f.airTime > 0.1 || this.jumpTimer > 0)) {
      if (this.jumpTimer > 0.04) { g.jumpStart = 1; tau = 0.05; } else { g.fall = 1; tau = 0.14; }
    } else if (this.landTimer > 0.1) { g.land = 1; tau = 0.05; }
    else if (f.cheering && speed < 0.6) { g.cheer = 1; tau = 0.2; }
    else {
      const k = speed / this.runSpeed;
      const run = THREE.MathUtils.smoothstep(k, 0.42, 0.85);
      const move = THREE.MathUtils.smoothstep(k, 0.02, 0.22);
      g.idle = 1 - move; g.walk = move * (1 - run); g.run = move * run;
      this.actions.run.timeScale = 0.55 + 0.75 * k;
      this.actions.walk.timeScale = THREE.MathUtils.clamp(speed / 2.6, 0.7, 1.7);
      tau = this.landTimer > 0 ? 0.12 : 0.1;
    }
    const kf = 1 - Math.exp(-dt / tau);
    let sum = 0;
    for (const n of CLIP_NAMES) { this.weight[n] += (g[n] - this.weight[n]) * kf; sum += this.weight[n]; }
    for (const n of CLIP_NAMES) this.actions[n].setEffectiveWeight(this.weight[n] / (sum || 1));
    this.mixer.update(dt);
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.model);
  }
}

export interface GlideClipOptions {
  /** How far the upper arms are raised from the T-pose toward a Y, radians (default 0.62), and swept back (0.18). */
  raise?: number;
  sweep?: number;
  /** Extra bend of the forearms toward the grips, radians (default 0.5). */
  bend?: number;
}

/**
 * Builds the "hanging under the glider" clip: legs and head keep the dangling motion of the fall clip, the torso
 * is held still and the arms are raised from the T-pose into a Y so the hands meet the grips.
 * Also reports where the hands end up (in the model root's frame, scale applied) so the grips can be put there.
 */
export function buildGlideClip(
  model: THREE.Object3D, fall: THREE.AnimationClip, tpose: THREE.AnimationClip | undefined,
  grips: { left: THREE.Vector3; right: THREE.Vector3 }, o: GlideClipOptions = {},
): THREE.AnimationClip {
  const bones = new Map<string, THREE.Object3D>();
  model.traverse((b) => { if ((b as THREE.Bone).isBone) bones.set(b.name, b); });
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
  const raise = o.raise ?? 0.62, sweep = o.sweep ?? 0.18, bend = o.bend ?? 0.5;
  for (const s of [1, -1]) {
    const side = s > 0 ? 'l' : 'r';
    rotateWorld(find(new RegExp(`^upperarm\\.?${side}$`, 'i')), 0, -sweep * s, raise * s);
    rotateWorld(find(new RegExp(`^lowerarm\\.?${side}$`, 'i')), 0, 0, bend * s);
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
