/**
 * The wings of « L'Ailé » — what he flies with instead of the shared glider. It answers to the same `Glider` calls, so
 * HeroRig opens and closes it exactly when another hero's canopy would (same flight, same trails at the tips), but
 * nothing is mounted: `update()` turns the wing bones of his own skeleton between three attitudes — folded behind the
 * back, half raised (the right one at rest, as in the drawing), spread — and beats them: strongly on take-off, softly
 * while gliding, steadily while hovering in a rising column. No allocation per frame.
 */
import * as THREE from 'three/webgpu';
import type { HeroFrame } from '../types';
import type { Glider } from '../shared/glider';
import { WING } from './atlas';
import { J, X } from './body';

/** One attitude: turn of the arm, then of each finger (rad, + = tip up), length of each finger, size and sweep of the whole. */
interface Attitude { arm: number; turn: readonly number[]; len: readonly number[]; size: number; sweep: number }
const FOLDED: Attitude = { arm: 0.92, turn: [-2.42, -1.78, -1.33, -0.98], len: [0.5, 0.62, 0.72, 0.8], size: 0.62, sweep: 0.8 };
const RAISED: Attitude = { arm: 0.62, turn: [-1.12, -0.86, -0.64, -0.52], len: [0.8, 0.9, 0.93, 0.95], size: 1.08, sweep: 0.12 };
const SPREAD: Attitude = { arm: 0, turn: [0, 0, 0, 0], len: [1, 1, 1, 1], size: 1.06, sweep: 0.12 };

const { lerp, clamp, damp, smoothstep } = THREE.MathUtils;

export class Wings implements Glider {
  readonly group = new THREE.Group();
  readonly tipLeft = new THREE.Vector3();
  readonly tipRight = new THREE.Vector3();
  prewarm = false; // part of the hero's own mesh: always drawn, nothing to warm up
  /** Vertical heave of the body with each beat (m), for index.ts. */
  heave = 0;

  private target = 0;
  private open01 = 0;
  private vel = 0;
  private phase = 0;
  private beat = 0;
  /** Right wing at rest: 1 = half raised … 0 = folded (running, falling, fighting). */
  private raised = 1;
  private flare = 0;

  constructor(private readonly bones: readonly THREE.Bone[]) { this.group.name = 'hero-wings'; }

  get amount(): number { return this.open01; }
  setGrips(): void { /* free hands */ }
  open(): void { if (this.target === 0) this.beat = 1; this.target = 1; }
  close(): void { this.target = 0; }
  snapClosed(): void { this.target = 0; this.open01 = 0; this.vel = 0; this.beat = 0; this.flare = 0; }
  dispose(): void { this.group.removeFromParent(); }

  update(dt: number): void {
    if (this.target === 1) {
      this.vel += (-(this.open01 - 1) * 150 - this.vel * 15) * dt;
      this.open01 += this.vel * dt;
    } else if (this.open01 > 0) {
      this.vel = 0;
      this.open01 = Math.max(0, this.open01 - dt * (1.2 + 4.2 * this.open01));
      if (this.open01 < 0.02) this.open01 = 0;
    }
  }

  /** Puts the bones where they belong this frame; call it after the animation, once `HeroRig.update` moved `amount`. */
  pose(f: HeroFrame): void {
    const dt = f.dt, open = this.open01;
    if (f.warped) { this.raised = f.grounded && f.speed < 1 ? 1 : 0.35; this.phase = 0; this.flare = 0; if (!f.gliding) this.beat = 0; }
    // a jump gives one beat of half-open wings, the double jump another
    if (f.jumped) { this.flare = 1; if (open < 0.2) this.phase = 0; }
    this.flare = Math.max(0, this.flare - dt * 2.4);
    const calm = f.inUpdraft ? 0.5 : 0.16 + 0.1 * smoothstep(f.velocity.y, -1, 3);
    this.beat = f.gliding ? damp(this.beat, calm, 1.5, dt) : damp(this.beat, 0, 6, dt);
    this.phase += dt * Math.PI * 2 * (f.gliding ? lerp(0.62, 2.1, clamp(this.beat, 0, 1)) + (f.inUpdraft ? 0.35 : 0) : 2.6);
    const still = f.grounded ? 1 - 0.45 * smoothstep(f.speed, 0.5, 5) : 0.5;
    this.raised = damp(this.raised, f.attack ? 0.4 : still, 7, dt);

    const flare = Math.sin(Math.PI * Math.min(1, this.flare)) * (1 - Math.min(1, open)) * 0.55;
    const k = Math.max(open, flare), amp = this.beat * Math.min(1, open) + flare * 0.8;
    const s = Math.sin(this.phase), late = Math.sin(this.phase - 0.95);
    this.heave = -0.085 * this.beat * Math.min(1, open) * Math.sin(this.phase + 0.5);
    const breath = Math.sin(f.time * 1.6) * 0.03, run = f.grounded ? Math.min(1, f.speed / 7) : 0;
    const bank = clamp(f.turnRate * 0.12, -0.2, 0.2) * Math.min(1, open);
    for (const side of [1, -1]) {
      const b = side > 0 ? X.wingL : X.wingR, rest = side > 0 ? 0 : this.raised;
      const mix = (fold: number, up: number, wide: number) => lerp(lerp(fold, up, rest), wide, k);
      const base = this.bones[b], arm = this.bones[b + 1];
      const sweep = mix(FOLDED.sweep, RAISED.sweep, SPREAD.sweep) + run * 0.12 * (1 - k) * (1 + 0.5 * Math.sin(f.time * 17)) + amp * 0.62 * s;
      base.rotation.set(0, side * sweep, side * (breath * (1 - k) - bank * side));
      base.scale.setScalar(mix(FOLDED.size, RAISED.size, SPREAD.size));
      arm.rotation.set(0, 0, side * (mix(FOLDED.arm, RAISED.arm, SPREAD.arm) + 0.1 * amp * late));
      for (let i = 0; i < 4; i++) {
        const fin = this.bones[b + 2 + i];
        fin.rotation.set(0, side * amp * (0.42 - 0.06 * i) * late, side * (mix(FOLDED.turn[i], RAISED.turn[i], SPREAD.turn[i]) + breath * 0.6 * (1 - k)));
        fin.scale.setScalar(mix(FOLDED.len[i], RAISED.len[i], SPREAD.len[i]));
      }
    }
  }

  /** The tip of a wing (the end of its first finger), world space. */
  tip(left: boolean, out: THREE.Vector3): THREE.Vector3 {
    const t = WING.tips[0], w = WING.wrist;
    return this.bones[(left ? X.wingL : X.wingR) + 2].localToWorld(out.set((left ? 1 : -1) * (t[0] - w[0]), t[1] - w[1], 0));
  }

  /** Height of the shoulder blades (the pivot of the wings), for framing. */
  static readonly pivot = J.wing[1];
}
