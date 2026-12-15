/**
 * « La Nuit des Zombies » — the Mage's weapon pose and strikes, laid procedurally over the KayKit clips (the clip
 * file has no attack clip): after the clips and the HeroRig placed the body, the right arm (both arms for the axe,
 * either fist for a punch) and the chest are turned about the HERO's axes, so the motion does not depend on how
 * each bone's local frame is oriented. Never runs in the Cité (frames carry no weapon there).
 */
import * as THREE from 'three/webgpu';
import { ATTACK_TIME, type HeroFrame, type WeaponKey } from '../types';

const { smoothstep, lerp } = THREE.MathUtils;

/** One arm's offsets from its clip pose: swing forward, abduction (outward), elbow bend, twist (hero-frame radians). */
interface Arm { sw: number; ab: number; el: number; tw: number }
const zero = (a: Arm) => { a.sw = 0; a.ab = 0; a.el = 0; a.tw = 0; };

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

export class MageCombat {
  private holdW = 0;
  private attackT = -1;
  private weapon: WeaponKey = 'poings';
  private punchLeft = false;
  private readonly r: Arm = { sw: 0, ab: 0, el: 0, tw: 0 };
  private readonly l: Arm = { sw: 0, ab: 0, el: 0, tw: 0 };
  private chestYaw = 0;
  // scratch
  private readonly heroQ = new THREE.Quaternion();
  private readonly heroQi = new THREE.Quaternion();
  private readonly parentQ = new THREE.Quaternion();
  private readonly worldQ = new THREE.Quaternion();
  private readonly delta = new THREE.Quaternion();
  private readonly q1 = new THREE.Quaternion();
  private readonly axis = new THREE.Vector3();

  constructor(
    private readonly root: THREE.Object3D,
    private readonly chest: THREE.Object3D | undefined,
    private readonly upperR: THREE.Object3D | undefined, private readonly lowerR: THREE.Object3D | undefined,
    private readonly upperL: THREE.Object3D | undefined, private readonly lowerL: THREE.Object3D | undefined,
  ) {}

  /** Call after the clips and `HeroRig.update()` of the same frame. */
  update(f: HeroFrame): void {
    if (f.warped) { this.holdW = 0; this.attackT = -1; }
    if (f.attack && f.weapon) {
      this.attackT = 0; this.weapon = f.weapon;
      if (f.weapon === 'poings') this.punchLeft = !this.punchLeft;
    }
    const armed = f.weapon !== null && f.weapon !== 'poings';
    const goal = armed ? (f.gliding ? 0 : f.grounded ? 1 : 0.7) : 0;
    this.holdW += (goal - this.holdW) * (1 - Math.exp(-f.dt / 0.09));
    if (this.holdW < 0.001 && this.attackT < 0) return;

    const r = this.r, l = this.l;
    zero(r); zero(l); this.chestYaw = 0;
    // hold: forearm up in front, the blade to the sky
    const h = this.holdW;
    r.sw = 0.3 * h; r.ab = 0.05 * h; r.el = 1.15 * h;

    if (this.attackT >= 0) {
      this.attackT += f.dt;
      const u = this.attackT / ATTACK_TIME[this.weapon];
      if (u >= 1) this.attackT = -1;
      else {
        const aw = smoothstep(u, 0, 0.08) * (1 - smoothstep(u, 0.72, 1));
        const mixA = (a: Arm, sw: number, ab: number, el: number, tw = 0) => {
          a.sw = lerp(a.sw, sw, aw); a.ab = lerp(a.ab, ab, aw); a.el = lerp(a.el, el, aw); a.tw = lerp(a.tw, tw, aw);
        };
        switch (this.weapon) {
          case 'poings': {
            const out = smoothstep(u, 0.05, 0.3) * (1 - smoothstep(u, 0.55, 0.95));
            mixA(this.punchLeft ? l : r, lerp(0.9, 1.5, out), 0.05, lerp(1.7, 0.1, out));
            this.chestYaw = (this.punchLeft ? 0.35 : -0.35) * out * aw;
            break;
          }
          case 'epee': {
            const up = smoothstep(u, 0, 0.22), cut = smoothstep(u, 0.22, 0.5);
            mixA(r, lerp(lerp(0.3, 2.6, up), 0.7, cut), lerp(lerp(0.05, 0.45, up), -0.1, cut), lerp(lerp(1.1, 0.4, up), 0.2, cut), lerp(0.3 * up, -0.5, cut));
            this.chestYaw = lerp(-0.3 * up, 0.4, cut) * aw;
            break;
          }
          case 'hache': {
            const out = smoothstep(u, 0, 0.18);
            mixA(r, 1.2 * out, 1.0 * out, 0.15, -1.3 * out);
            mixA(l, 0.8 * out, 1.1 * out, 0.25);
            break;
          }
          case 'arbalete': {
            const aim = smoothstep(u, 0, 0.15), kick = Math.exp(-Math.max(0, u - 0.15) * 14) * smoothstep(u, 0.1, 0.16);
            mixA(r, lerp(0.3, 1.45 + 0.3 * kick, aim), 0, lerp(1.1, 0.1 + 0.3 * kick, aim));
            this.chestYaw = 0.22 * aim * aw;
            break;
          }
          case 'baton': {
            const lift = smoothstep(u, 0, 0.25), thrust = smoothstep(u, 0.25, 0.45);
            mixA(r, lerp(lerp(0.3, 2.1, lift), 1.4, thrust), 0.05, lerp(lerp(1.1, 0.7, lift), 0.1, thrust));
            this.chestYaw = 0.18 * thrust * aw;
            break;
          }
        }
      }
    }

    // ---- apply about the hero's axes (world = heroQ · local-delta · heroQ⁻¹)
    this.root.updateMatrixWorld(true);
    this.root.getWorldQuaternion(this.heroQ);
    this.heroQi.copy(this.heroQ).invert();
    if (this.chest && this.chestYaw !== 0) this.turn(this.chest, this.q1.setFromAxisAngle(Y, this.chestYaw));
    this.arm(this.upperR, this.lowerR, r, -1);
    this.arm(this.upperL, this.lowerL, l, 1);
  }

  /** side: -1 right arm (on the hero's −X), +1 left. */
  private arm(upper: THREE.Object3D | undefined, lower: THREE.Object3D | undefined, a: Arm, side: number): void {
    if (!upper || (a.sw === 0 && a.ab === 0 && a.el === 0 && a.tw === 0)) return;
    // same order as Le Fidèle's Euler XYZ: abduction, then twist, then swing
    const d = this.q1.setFromAxisAngle(X, -a.sw);
    d.multiply(this.delta.setFromAxisAngle(Y, side * a.tw)).multiply(this.delta.setFromAxisAngle(Z, side * a.ab));
    this.turn(upper, d);
    if (lower && a.el !== 0) {
      // the elbow bends about the (turned) lateral axis
      this.axis.copy(X).applyQuaternion(d);
      this.turn(lower, this.q1.setFromAxisAngle(this.axis, -a.el));
    }
  }

  /** Turn `bone` by `localDelta` given in the hero frame. */
  private turn(bone: THREE.Object3D, localDelta: THREE.Quaternion): void {
    bone.parent!.getWorldQuaternion(this.parentQ);
    // world-space delta
    this.delta.copy(this.heroQ).multiply(localDelta).multiply(this.heroQi);
    this.worldQ.copy(this.parentQ).multiply(bone.quaternion);
    this.worldQ.premultiply(this.delta);
    bone.quaternion.copy(this.parentQ.invert()).multiply(this.worldQ);
    bone.updateMatrixWorld(true);
  }
}
