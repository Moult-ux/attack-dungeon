/**
 * HeroRig — the procedural half of a hero that every model can share: placement, lean & bank, squash & stretch,
 * step smoothing and the glider. A hero builds its body however it likes (glTF, boxes, skinned or rigid), adds it
 * to `rig.body`, animates the limbs itself and calls `rig.update(frame)` once per frame.
 *
 * Hierarchy:  root (feet position + yaw) → tilt (bank + attitude, pivot at chest height) → lean (body swing, pivot at
 *             the hands) → body (squash & stretch about the feet) → your model.
 *             The glider hangs off `tilt`, so the body can trail behind the wing.
 */
import * as THREE from 'three/webgpu';
import type { HeroAnchor, HeroFrame } from '../types';
import { createGlider, type Glider } from './glider';

export interface HeroRigOptions {
  /** Height (m above the feet) of the pivot of bank and pitch — about the chest. Default 1.05. */
  tiltPivot?: number;
  /** Height of the hands on the grips: the body swings around this line while gliding. Default 1.2. */
  leanPivot?: number;
  /**
   * Uniform scale of the shared glider (1 = 4.5 m span, crest 2.8 m above the feet). A small hero can carry a
   * smaller wing; grips given to `setGrips()` stay in hero-local metres.
   */
  gliderScale?: number;
  /** Strength of squash & stretch (1 = the Mage's, 0 = rigid). */
  squash?: number;
  /** What the hero flies with instead of the shared glider (its own wings). HeroRig drives and disposes it. */
  glider?: Glider;
  /** Height of the head centre, for the 'head' anchor when no object is bound to it. Default 1.5. */
  headHeight?: number;
}

export class HeroRig {
  readonly root = new THREE.Group();
  readonly tilt = new THREE.Group();
  readonly lean = new THREE.Group();
  /** Add your model here. Its local frame is the hero's: origin at the feet, +Z forward, +X left. */
  readonly body = new THREE.Group();
  readonly glider: Glider;
  /** See `HeroModel.prewarm`. */
  get prewarm(): boolean { return this.glider.prewarm; }
  set prewarm(v: boolean) { this.glider.prewarm = v; }
  get gliderAmount(): number { return this.glider.amount; }
  /** Current squash & stretch factor along Y (1 = rest), e.g. to counter-scale a part that must not deform. */
  stretch = 1;

  private readonly gliderMount = new THREE.Group();
  private readonly gliderScale: number;
  private readonly squashK: number;
  private readonly gripL = new THREE.Vector3(0.5, 1.15, 0.05);
  private readonly gripR = new THREE.Vector3(-0.5, 1.15, 0.05);
  private readonly anchorObjects: Partial<Record<HeroAnchor, THREE.Object3D>> = {};
  private readonly headHeight: number;
  private stretchVel = 0;
  private pitch = 0;
  private roll = 0;
  private swing = 0;
  private yOffset = 0;
  private lastY = 0;
  private lastYaw = 0;
  private wasGrounded = false;
  private yawRate = 0;

  constructor(o: HeroRigOptions = {}) {
    const tiltPivot = o.tiltPivot ?? 1.05, leanPivot = o.leanPivot ?? 1.2;
    this.gliderScale = o.gliderScale ?? 1;
    this.squashK = o.squash ?? 1;
    this.headHeight = o.headHeight ?? 1.5;
    this.root.name = 'player';
    this.tilt.position.y = tiltPivot;
    this.lean.position.y = leanPivot - tiltPivot;
    this.body.position.y = -leanPivot;
    this.lean.add(this.body);
    this.tilt.add(this.lean);
    this.root.add(this.tilt);

    this.glider = o.glider ?? createGlider();
    this.gliderMount.position.y = -tiltPivot;
    this.gliderMount.scale.setScalar(this.gliderScale);
    this.gliderMount.add(this.glider.group);
    this.tilt.add(this.gliderMount);
    this.setGrips(this.gripL, this.gripR);
  }

  /**
   * Where the palms are in the glide pose, hero-local metres (origin at the feet, +X = the character's left).
   * The glider's struts and handles are rebuilt to end there.
   */
  setGrips(left: THREE.Vector3, right: THREE.Vector3): void {
    if (left !== this.gripL) this.gripL.copy(left);
    if (right !== this.gripR) this.gripR.copy(right);
    const s = 1 / this.gliderScale;
    this.glider.setGrips(left.clone().multiplyScalar(s), right.clone().multiplyScalar(s));
  }

  /** Bind an anchor to an object (a bone, a mesh, an empty): its world position is the anchor. */
  setAnchor(anchor: Exclude<HeroAnchor, 'wingTipL' | 'wingTipR'>, object: THREE.Object3D | null | undefined): void {
    if (object) this.anchorObjects[anchor] = object; else delete this.anchorObjects[anchor];
  }

  /**
   * `HeroModel.getAnchor`. Wing tips come from the glider. The others from the object bound with `setAnchor()`, or a
   * sensible fallback: head on the axis at `headHeight`, hands on the grips, feet on the ground 0.14 m either side.
   */
  getAnchor(anchor: HeroAnchor, out: THREE.Vector3): THREE.Vector3 {
    if (anchor === 'wingTipL' || anchor === 'wingTipR') {
      return this.glider.group.localToWorld(out.copy(anchor === 'wingTipL' ? this.glider.tipLeft : this.glider.tipRight));
    }
    const bound = this.anchorObjects[anchor];
    if (bound) return bound.getWorldPosition(out);
    switch (anchor) {
      case 'head': return this.body.localToWorld(out.set(0, this.headHeight, 0));
      case 'handL': return this.gliderMount.localToWorld(out.copy(this.gripL).divideScalar(this.gliderScale));
      case 'handR': return this.gliderMount.localToWorld(out.copy(this.gripR).divideScalar(this.gliderScale));
      case 'footL': return this.root.localToWorld(out.set(0.14, 0, 0));
      default: return this.root.localToWorld(out.set(-0.14, 0, 0));
    }
  }

  /** Give the squash & stretch spring a kick (+ = stretch up, − = squash). The rig already reacts to jump / land / glider. */
  kick(impulse: number): void { this.stretchVel += impulse; }

  update(f: HeroFrame): void {
    const dt = f.dt, p = f.position, speed = f.speed;
    if (f.warped) {
      this.yOffset = 0; this.lastY = p.y; this.lastYaw = f.yaw; this.pitch = 0; this.roll = 0; this.swing = 0;
      this.yawRate = 0; this.stretch = 1; this.stretchVel = 0; this.wasGrounded = f.grounded;
      if (!f.gliding) this.glider.snapClosed();
    }

    // ---------------------------------------------------------------- squash & stretch (spring)
    if (f.jumped) this.stretchVel += 3.4 * this.squashK;
    if (f.landed > 0) this.stretchVel -= Math.min(1.2 + f.landed * 0.22, 5) * this.squashK;
    if (f.gliderOpened) this.stretchVel += 2.2 * this.squashK;
    this.stretchVel += (-(this.stretch - 1) * 240 - this.stretchVel * 17) * dt;
    this.stretch = THREE.MathUtils.clamp(this.stretch + this.stretchVel * dt, 0.62, 1.32);
    const wide = 1 / Math.sqrt(this.stretch);
    this.body.scale.set(wide, this.stretch, wide);

    // ---------------------------------------------------------------- lean & bank
    const yaw = f.yaw;
    if (dt > 1e-5) {
      let d = yaw - this.lastYaw; d -= Math.PI * 2 * Math.floor((d + Math.PI) / (Math.PI * 2));
      this.yawRate += (THREE.MathUtils.clamp(d / dt, -12, 12) - this.yawRate) * (1 - Math.exp(-10 * dt));
    }
    this.lastYaw = yaw;
    // pitch/roll move the whole assembly (wing included); swing only the body, hanging from the hands.
    let pitchGoal = 0, rollGoal = 0, swingGoal = 0;
    if (f.gliding) {
      const fast = Math.min(speed / 12, 1);
      if (f.inUpdraft) { pitchGoal = -0.1; rollGoal = Math.sin(f.time * 2.1) * 0.07; swingGoal = -0.08; }
      else {
        pitchGoal = -0.06 + Math.sin(f.time * 1.3) * 0.02;
        rollGoal = THREE.MathUtils.clamp(-f.turnRate * 0.23, -0.6, 0.6) * (0.35 + 0.65 * fast) + Math.sin(f.time * 1.9) * 0.025;
        swingGoal = 0.04 + fast * 0.36 + Math.sin(f.time * 2.3) * 0.03;
      }
    } else if (f.grounded) {
      pitchGoal = Math.min(speed / 7, 1) * 0.1;
      rollGoal = THREE.MathUtils.clamp(-this.yawRate * 0.035, -0.22, 0.22) * Math.min(speed / 4, 1);
    } else pitchGoal = THREE.MathUtils.clamp(-f.velocity.y * 0.006, -0.08, 0.14);
    const kl = 1 - Math.exp(-(f.gliding ? 5.5 : 9) * dt);
    this.pitch += (pitchGoal - this.pitch) * kl;
    this.roll += (rollGoal - this.roll) * kl;
    this.swing += (swingGoal - this.swing) * (1 - Math.exp(-4 * dt));
    this.tilt.rotation.set(this.pitch, 0, this.roll);
    this.lean.rotation.x = this.swing;

    // ---------------------------------------------------------------- placement (step pops are smoothed out)
    if (!f.warped && f.grounded) {
      const dy = p.y - this.lastY;
      const allow = speed * dt * 1.3 + 0.012;
      if (Math.abs(dy) > allow && (this.wasGrounded || f.landed > 0) && Math.abs(dy) < 0.8) this.yOffset -= dy - Math.sign(dy) * allow;
    }
    this.yOffset = THREE.MathUtils.clamp(this.yOffset, -0.6, 0.6) * Math.exp(-16 * dt);
    this.lastY = p.y; this.wasGrounded = f.grounded;
    this.root.position.set(p.x, p.y + this.yOffset, p.z);
    this.root.rotation.y = yaw;

    // ---------------------------------------------------------------- glider
    if (f.gliding) this.glider.open(); else this.glider.close();
    this.glider.update(dt, speed);
  }

  /** Hand positions the glider was built for, hero-local (read-only). */
  get grips(): { left: THREE.Vector3; right: THREE.Vector3 } { return { left: this.gripL, right: this.gripR }; }

  /** Disposes the glider and detaches the root. The body's materials / geometries are the hero's business. */
  dispose(): void {
    this.glider.dispose();
    this.root.removeFromParent();
  }
}
