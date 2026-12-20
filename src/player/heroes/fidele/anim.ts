/**
 * Hand-made procedural animation of the "Fidèle" hero. No clips: every pose is a small function writing joint
 * angles into a flat array of channels; a state machine weights the poses from the HeroFrame (idle · locomotion ·
 * jump/fall · land · glide · cheer · slide) with short cross-fades and the blend is applied to the bones.
 *
 * Signature move: the POINTING pose of the drawing (left arm stretched out, index finger, right fist by the side),
 * played as an idle flourish (first after 5 s standing, then every 12 s) and held while `pointing` is set (title).
 *
 * After a warped frame everything restarts from zero: the look depends only on the frames that follow.
 */
import * as THREE from 'three/webgpu';
import { ATTACK_TIME, type HeroFrame, type WeaponKey } from '../types';
import { BONE, J } from './body';
import type { FaceState } from './face';

// ---- channels
const HIP_X = 0, HIP_Y = 1, HIP_Z = 2, HIP_RX = 3, HIP_RY = 4, HIP_RZ = 5;
const SP_RX = 6, SP_RY = 7, SP_RZ = 8, HD_RX = 9, HD_RY = 10, HD_RZ = 11;
/** Arm block (left at ARM_L, right at ARM_R): swing forward, twist, abduction, elbow bend, elbow sideways, hand pitch, hand twist. */
const ARM_L = 12, ARM_R = 19;
const A_SW = 0, A_TW = 1, A_AB = 2, A_EL = 3, A_EZ = 4, A_HX = 5, A_HT = 6;
const FINGER = 26;
/** Leg block: swing forward, turn out, splay, knee bend, foot pitch (+ = toes down). */
const LEG_L = 27, LEG_R = 32;
const L_SW = 0, L_TURN = 1, L_SPLAY = 2, L_KNEE = 3, L_FOOT = 4;
const CHANNELS = 37;

type Pose = Float32Array;
const TAU = Math.PI * 2;
const { smoothstep, clamp, lerp } = THREE.MathUtils;

/** Thigh and shin lengths, for the crouch that keeps the feet under the hips. */
const THIGH = J.leg[1] - J.shin[1], SHIN = J.shin[1] - J.foot[1];

/** Sets both legs so that the hips drop with the feet flat on the ground; returns the drop (m). `a` = thigh angle. */
function crouch(p: Pose, a: number): number {
  const bend = a + Math.asin(clamp((THIGH * Math.sin(a)) / SHIN, -1, 1));
  p[LEG_L + L_SW] = p[LEG_R + L_SW] = a; p[LEG_L + L_KNEE] = p[LEG_R + L_KNEE] = bend; p[LEG_L + L_FOOT] = p[LEG_R + L_FOOT] = a - bend;
  return THIGH * (1 - Math.cos(a)) + SHIN * (1 - Math.cos(bend - a));
}

function arm(p: Pose, o: number, sw: number, ab: number, bend: number, tw = 0, ez = 0, ht = 0, hx = 0): void {
  p[o + A_SW] = sw; p[o + A_AB] = ab; p[o + A_EL] = bend; p[o + A_TW] = tw; p[o + A_EZ] = ez; p[o + A_HT] = ht; p[o + A_HX] = hx;
}
function leg(p: Pose, o: number, sw: number, knee: number, foot = 0, splay = 0.02, turn = 0.1): void {
  p[o + L_SW] = sw; p[o + L_KNEE] = knee; p[o + L_FOOT] = foot; p[o + L_SPLAY] = splay; p[o + L_TURN] = turn;
}

const STATES = ['idle', 'move', 'air', 'land', 'glide', 'cheer', 'slide'] as const;
type State = typeof STATES[number];

/** Seconds standing still before the first pointing flourish, its length, and the time between two of them. */
export const POINT_FIRST = 5.2, POINT_LENGTH = 2.1, POINT_EVERY = 12;

export class Animator {
  /** Expression to show this frame. */
  face: FaceState = 'open';
  /** Hold the pointing pose (title screen). */
  pointing = false;
  /** Squash & stretch impulses the animation wants this frame (cheer hops), to feed `HeroRig.kick`. */
  kick = 0;
  /**
   * Floating heroes (the ghosts): no steps at all. Moving is a glide (leaning into the way, arms trailing behind,
   * a slow sway that ignores the speed), the air has no pedalling, a landing does not crouch, a cheer floats up.
   */
  floating = false;

  private readonly pose = {} as Record<State, Pose>;
  private readonly weight = {} as Record<State, number>;
  private readonly goal = {} as Record<State, number>;
  private readonly out = new Float32Array(CHANNELS);
  private readonly bindHip = new THREE.Vector3();

  private t = 0;
  private idleT = 0;
  private phase = 0;
  private runK = 0;
  private jumpTimer = 0;
  private landTimer = 0;
  private landPower = 0;
  private upness = 0;
  private pointW = 0;
  private pointT = 0;
  private cheerT = 0;
  private cheerU = 0;
  private nextBlink = 2.3;
  private blinkN = 0;
  private blinkLeft = 0;
  private shutLeft = 0;
  private readonly tail = [0, 0];
  private readonly tailVel = [0, 0];
  // « La Nuit des Zombies »: weapon held up in front (hold) and the strike poses (attack)
  private holdW = 0;
  private attackT = -1;
  private attackWeapon: WeaponKey = 'poings';
  private punchLeft = false;

  constructor(private readonly bones: readonly THREE.Bone[]) {
    for (const s of STATES) { this.pose[s] = new Float32Array(CHANNELS); this.weight[s] = s === 'idle' ? 1 : 0; this.goal[s] = 0; }
    this.bindHip.copy(bones[BONE.hips].position);
  }

  // ------------------------------------------------------------------ poses
  private idle(p: Pose, t: number, pw: number, pt: number): void {
    p.fill(0);
    const br = Math.sin(t * 1.9), sway = Math.sin(t * 0.8);
    const d = 0.011 * sway;
    p[HIP_X] = d; p[HIP_Y] = -crouch(p, 0.05) + 0.003 * br; p[HIP_RZ] = -0.01 * sway;
    // feet stay planted while the hips shift
    const comp = d / (THIGH + SHIN);
    const stance = 0.02 + 0.04 * pw;
    p[LEG_L + L_SPLAY] = stance - comp; p[LEG_R + L_SPLAY] = stance + comp;
    p[LEG_L + L_TURN] = p[LEG_R + L_TURN] = 0.14;
    p[SP_RX] = 0.015 + 0.012 * br; p[SP_RZ] = 0.012 * sway; p[SP_RY] = 0.03 * Math.sin(t * 0.6);
    p[HD_RY] = (0.1 * Math.sin(t * 0.53 + 0.4) + 0.04 * Math.sin(t * 1.3)) * (1 - pw);
    p[HD_RX] = -0.02 + 0.015 * Math.sin(t * 0.9); p[HD_RZ] = 0.018 * sway;
    arm(p, ARM_L, 0.02 * Math.sin(t * 0.8), 0.13 + 0.012 * br, 0.2 + 0.02 * br);
    arm(p, ARM_R, -0.02 * Math.sin(t * 0.8), 0.13 + 0.012 * br, 0.2 + 0.02 * br);
    if (pw > 0.001) {
      // ---- the pose of the drawing: left arm out, index pointing, right fist by the side, chest proud
      const jab = Math.exp(-pt * 4.5) * Math.sin(pt * 15) * 0.09 + 0.012 * Math.sin(pt * 3.2);
      const o = ARM_L;
      p[o + A_SW] = lerp(p[o + A_SW], 0.05, pw);
      p[o + A_AB] = lerp(p[o + A_AB], 1.555 + jab, pw);
      p[o + A_TW] = lerp(0, -0.14, pw);
      p[o + A_EL] = lerp(p[o + A_EL], 0.1, pw);
      p[o + A_HT] = (Math.PI / 2) * smoothstep(pw, 0.15, 0.8);
      p[FINGER] = smoothstep(pw, 0.35, 0.9);
      p[ARM_R + A_AB] += 0.07 * pw; p[ARM_R + A_EL] += 0.12 * pw; p[ARM_R + A_SW] -= 0.03 * pw;
      p[SP_RZ] += -0.025 * pw; p[SP_RX] += -0.03 * pw; p[SP_RY] += 0.05 * pw;
      // he glances where he points, then turns back to us with a little nod: « par là ! »
      const glance = smoothstep(pt, 0.05, 0.3) * (1 - smoothstep(pt, 0.75, 1.15));
      const nod = Math.sin(Math.PI * clamp((pt - 1.0) / 0.4, 0, 1));
      p[HD_RY] += 0.32 * glance * pw;
      p[HD_RZ] += 0.03 * pw; p[HD_RX] += (-0.03 + 0.07 * nod) * pw;
      p[HIP_X] += -0.008 * pw;
    }
  }

  private move(p: Pose, k: number, phase: number, t: number): void {
    p.fill(0);
    const r = smoothstep(k, 0.42, 0.9);
    const psi = phase * TAU, s = Math.sin(psi);
    const amp = lerp(0.48, 0.98, r);
    for (let i = 0; i < 2; i++) {
      const o = i === 0 ? LEG_L : LEG_R, a = psi + i * Math.PI;
      const sw = lerp(0.04, 0.22, r) + amp * Math.sin(a);
      const lift = Math.pow(Math.max(0, Math.cos(a + 0.6)), 1.3);
      const knee = lerp(0.14, 0.3, r) + lerp(0.75, 1.45, r) * lift;
      const pitch = -lerp(0.25, 0.42, r) * Math.sin(a) + lerp(0.5, 0.9, r) * lift;
      leg(p, o, sw, knee, clamp(pitch - (knee - sw), -0.9, 0.9), 0.03, 0.06);
    }
    // the hips ride at the height that keeps the lower foot on the ground, plus the flight of each running stride
    const reachL = THIGH * Math.cos(p[LEG_L + L_SW]) + SHIN * Math.cos(p[LEG_L + L_KNEE] - p[LEG_L + L_SW]);
    const reachR = THIGH * Math.cos(p[LEG_R + L_SW]) + SHIN * Math.cos(p[LEG_R + L_KNEE] - p[LEG_R + L_SW]);
    p[HIP_Y] = Math.max(reachL, reachR) - (THIGH + SHIN) + lerp(0.0, 0.055, r) * Math.max(0, -Math.cos(2 * psi));
    p[HIP_RY] = -lerp(0.1, 0.2, r) * s;
    p[HIP_RZ] = 0.04 * s;
    p[HIP_RX] = lerp(0.0, 0.06, r);
    p[SP_RX] = lerp(0.05, 0.13, r) + 0.03 * Math.cos(2 * psi);
    p[SP_RY] = lerp(0.22, 0.44, r) * s;
    p[SP_RZ] = -0.035 * s;
    p[HD_RY] = -(p[HIP_RY] + p[SP_RY]) * 0.85;
    p[HD_RX] = -lerp(0.03, 0.16, r) + 0.02 * Math.cos(2 * psi + 0.6);
    p[HD_RZ] = 0.02 * s;
    // arms swing against the legs, elbows bent like a sprinter when running
    arm(p, ARM_L, lerp(0.0, 0.12, r) - lerp(0.5, 1.05, r) * s, lerp(0.12, 0.24, r), lerp(0.45, 1.45, r) - 0.3 * s * r, 0.1 * r);
    arm(p, ARM_R, lerp(0.0, 0.12, r) + lerp(0.5, 1.05, r) * s, lerp(0.12, 0.24, r), lerp(0.45, 1.45, r) + 0.3 * s * r, 0.1 * r);
    void t;
  }

  /** Floating heroes moving: one smooth glide, whatever the speed (no stride, no hip swing). */
  private drift(p: Pose, k: number, t: number): void {
    p.fill(0);
    const r = smoothstep(k, 0.1, 1.1);
    const sway = Math.sin(t * 1.5), roll = Math.sin(t * 0.9 + 0.7);
    p[HIP_RX] = lerp(0.06, 0.2, r);
    p[HIP_RZ] = 0.025 * roll;
    p[SP_RX] = lerp(0.04, 0.12, r) + 0.015 * sway;
    p[SP_RZ] = 0.02 * roll;
    p[HD_RX] = -lerp(0.06, 0.24, r) - 0.015 * sway;
    p[HD_RZ] = -0.02 * roll;
    // arms float behind like sleeves in the wind, drifting a little out of step with each other
    const wl = Math.sin(t * 1.7), wr = Math.sin(t * 1.7 + 1.9);
    arm(p, ARM_L, -lerp(0.12, 0.55, r) + 0.05 * wl, lerp(0.2, 0.36, r) + 0.04 * wl, lerp(0.3, 0.22, r) + 0.06 * wr);
    arm(p, ARM_R, -lerp(0.12, 0.55, r) + 0.05 * wr, lerp(0.2, 0.36, r) + 0.04 * wr, lerp(0.3, 0.22, r) + 0.06 * wl);
  }

  /** Floating heroes in the air: arms open a little, rising or sinking, no kicking legs. */
  private hover(p: Pose, up: number, t: number): void {
    p.fill(0);
    const w = Math.sin(t * 2.1);
    p[HIP_RX] = lerp(0.12, -0.04, up);
    p[SP_RX] = lerp(0.08, -0.06, up);
    p[HD_RX] = lerp(0.1, -0.16, up);
    arm(p, ARM_L, lerp(-0.25, 0.1, up), lerp(0.75, 0.55, up) + 0.08 * w, 0.35);
    arm(p, ARM_R, lerp(-0.25, 0.1, up), lerp(0.75, 0.55, up) - 0.08 * w, 0.35);
  }

  private air(p: Pose, up: number, t: number): void {
    p.fill(0);
    const f = Math.sin(t * 13), g = Math.sin(t * 9);
    const dn = 1 - up;
    // rising: one fist punched at the sky, one knee up. falling: arms thrown up, legs pedalling.
    p[HIP_RX] = lerp(0.1, -0.06, up);
    p[SP_RX] = lerp(0.12, -0.1, up); p[SP_RY] = 0.16 * up; p[SP_RZ] = 0.04 * f * dn;
    p[HD_RX] = lerp(0.22, -0.2, up); p[HD_RY] = -0.1 * up;
    arm(p, ARM_R, lerp(0.25, 2.6, up), lerp(2.05 - 0.22 * f, 0.5, up), lerp(0.4 - 0.15 * f, 0.25, up), 0, 0.2 * dn);
    arm(p, ARM_L, lerp(0.25, -0.65, up), lerp(2.05 + 0.22 * f, 0.42, up), lerp(0.4 + 0.15 * f, 0.55, up), 0, 0.2 * dn);
    leg(p, LEG_L, lerp(0.45 + 0.28 * g, 1.05, up), lerp(0.95 + 0.3 * Math.sin(t * 9 + 1), 1.5, up), lerp(0.3, 0.35, up), 0.1 * dn + 0.02);
    leg(p, LEG_R, lerp(-0.05 - 0.28 * g, -0.4, up), lerp(0.7 - 0.3 * Math.sin(t * 9 + 1), 0.35, up), lerp(0.3, 0.65, up), 0.1 * dn + 0.02);
  }

  private land(p: Pose, power: number): void {
    p.fill(0);
    const c = clamp(power, 0.25, 1);
    p[HIP_Y] = -crouch(p, 0.85 * c);
    p[LEG_L + L_SPLAY] = p[LEG_R + L_SPLAY] = 0.06; p[LEG_L + L_TURN] = p[LEG_R + L_TURN] = 0.2;
    p[SP_RX] = 0.42 * c; p[HD_RX] = -0.25 * c; p[HIP_RX] = 0.05 * c;
    arm(p, ARM_L, -0.35 * c, 0.2 + 0.75 * c, 0.3 + 0.5 * c);
    arm(p, ARM_R, -0.35 * c, 0.2 + 0.75 * c, 0.3 + 0.5 * c);
  }

  private glide(p: Pose, t: number, updraft: boolean, turn: number): void {
    p.fill(0);
    // hanging from the two grips, arms in a Y; the legs trail and paddle lazily (they kick in a rising column)
    const a = t * (updraft ? 5.2 : 2.2), k = updraft ? 2.2 : 1;
    arm(p, ARM_L, 0.14, 2.52, 0.12, 0, 0.42);
    arm(p, ARM_R, 0.14, 2.52, 0.12, 0, 0.42);
    p[SP_RX] = -0.04; p[HIP_RX] = 0.1;
    p[HD_RX] = updraft ? -0.28 : -0.34; p[HD_RY] = clamp(turn * 0.28, -0.45, 0.45); p[HD_RZ] = clamp(-turn * 0.08, -0.15, 0.15);
    leg(p, LEG_L, (updraft ? 0.15 : -0.22) + 0.1 * k * Math.sin(a), 0.5 + 0.16 * k * Math.sin(a + 0.9), 0.5, 0.05);
    leg(p, LEG_R, (updraft ? 0.2 : 0.12) + 0.1 * k * Math.sin(a + Math.PI), 0.82 + 0.16 * k * Math.sin(a + 0.9 + Math.PI), 0.55, 0.05);
  }

  /** One hop of joy per period: crouch, leap with both fists thrown up, land. */
  private cheer(p: Pose, t: number): void {
    p.fill(0);
    const T = 0.95, n = Math.floor(t / T), u = t / T - n, sgn = n % 2 === 0 ? 1 : -1;
    let c = 0, lift = 0, v = 0;
    if (u < 0.22) c = Math.sin((Math.PI * u) / 0.22) * 0.55;
    else if (u < 0.8) { v = (u - 0.22) / 0.58; lift = 0.2 * 4 * v * (1 - v); }
    else c = Math.sin((Math.PI * (u - 0.8)) / 0.2) * 0.45;
    const tuck = Math.sin(Math.PI * v);
    p[HIP_Y] = -crouch(p, 0.8 * c) + lift;
    if (v > 0) {
      leg(p, sgn > 0 ? LEG_L : LEG_R, 0.75 * tuck, 1.25 * tuck, 0.5 * tuck, 0.1);
      leg(p, sgn > 0 ? LEG_R : LEG_L, -0.15 * tuck, 1.0 * tuck, 0.6 * tuck, 0.14);
    } else { p[LEG_L + L_SPLAY] = p[LEG_R + L_SPLAY] = 0.07; p[LEG_L + L_TURN] = p[LEG_R + L_TURN] = 0.18; }
    const up = smoothstep(u, 0.1, 0.3) * (1 - smoothstep(u, 0.74, 0.98));
    const pump = 0.12 * Math.sin(t * 17) * up;
    // two fists punched at the sky (no lone raised finger: seen from the front it reads as a rude gesture)
    arm(p, ARM_L, 0.2, lerp(0.45, 2.62, up) + pump, lerp(1.7, 0.3, up), 0, 0.12 * up);
    arm(p, ARM_R, 0.2, lerp(0.45, 2.62, up) - pump, lerp(1.7, 0.3, up), 0, 0.12 * up);
    p[SP_RX] = 0.3 * c - 0.12 * up; p[SP_RY] = 0.16 * sgn * up; p[SP_RZ] = 0.05 * sgn * up;
    p[HD_RX] = -0.2 * up + 0.1 * c; p[HD_RZ] = 0.1 * sgn * up; p[HD_RY] = -0.1 * sgn * up;
    this.cheerU = u;
  }

  private slide(p: Pose, t: number): void {
    p.fill(0);
    const w = Math.sin(t * 11);
    p[HIP_Y] = -crouch(p, 0.55);
    p[SP_RX] = -0.22; p[HD_RX] = 0.15;
    arm(p, ARM_L, -0.2, 1.25 + 0.2 * w, 0.4);
    arm(p, ARM_R, -0.2, 1.25 - 0.2 * w, 0.4);
    p[LEG_L + L_SPLAY] = p[LEG_R + L_SPLAY] = 0.12;
  }

  // ------------------------------------------------------------------ per frame
  update(f: HeroFrame): void {
    const dt = f.dt, speed = f.speed;
    this.kick = 0;
    if (f.warped) {
      this.t = 0; this.idleT = 0; this.phase = 0; this.jumpTimer = 0; this.landTimer = 0; this.landPower = 0;
      this.pointW = this.pointing ? 1 : 0; this.pointT = this.pointing ? 5 : 0; this.cheerT = 0; this.cheerU = 0;
      this.nextBlink = 2.3; this.blinkN = 0; this.blinkLeft = 0; this.shutLeft = 0;
      this.tail[0] = this.tail[1] = 0; this.tailVel[0] = this.tailVel[1] = 0;
      this.runK = speed / 7; this.upness = f.velocity.y > 0 ? 1 : 0;
    }
    this.t += dt;
    const t = this.t;

    // ---------------------------------------------------------------- one-shots
    if (f.jumped) { this.jumpTimer = 0.3; this.landTimer = 0; this.upness = 1; }
    if (f.landed > 0) {
      this.jumpTimer = 0;
      if (f.landed > 8 && speed < 3.5) { this.landTimer = 0.3; this.landPower = clamp((f.landed - 4) / 14, 0.3, 1); }
      if (f.landed > 17) this.shutLeft = 0.16;
    }
    this.jumpTimer = Math.max(0, this.jumpTimer - dt);
    this.landTimer = Math.max(0, this.landTimer - dt);
    if (speed > 3.5) this.landTimer = Math.min(this.landTimer, 0.08);

    // ---------------------------------------------------------------- which pose
    const g = this.goal;
    for (const s of STATES) g[s] = 0;
    let tau = 0.1;
    const airborne = !f.grounded && (f.airTime > 0.1 || this.jumpTimer > 0);
    if (f.gliding) { g.glide = 1; tau = 0.11; }
    else if (f.sliding && !f.dead) { g.slide = 1; tau = 0.12; }
    else if (airborne) { g.air = 1; tau = this.jumpTimer > 0 ? 0.05 : 0.09; }
    else if (this.landTimer > 0.1 && !this.floating) { g.land = 1; tau = 0.045; }
    else if (f.cheering && speed < 0.6) { g.cheer = 1; tau = 0.16; }
    else {
      const m = smoothstep(speed, 0.15, 1.5);
      g.idle = 1 - m; g.move = m;
      tau = this.landTimer > 0 ? 0.13 : 0.1;
    }
    const kf = f.warped ? 1 : 1 - Math.exp(-dt / tau);
    let sum = 0;
    for (const s of STATES) { this.weight[s] += (g[s] - this.weight[s]) * kf; sum += this.weight[s]; }
    const w = this.weight;

    // ---------------------------------------------------------------- clocks
    const k = speed / 7;
    this.runK += (k - this.runK) * (f.warped ? 1 : 1 - Math.exp(-dt / 0.12));
    if (f.grounded && speed > 0.15) this.phase = (this.phase + dt * (0.95 + 0.75 * Math.min(k, 1.3))) % 1;
    else if (g.idle === 1 && w.move < 0.02) this.phase = 0;
    this.upness += (smoothstep(f.velocity.y, -3, 4) - this.upness) * (1 - Math.exp(-dt / 0.1));
    const still = g.idle > 0.98 && f.grounded;
    // a fight (zombie world): no idle flourish with a weapon in hand, and every blow restarts the idle clock
    this.idleT = still && !f.attack ? this.idleT + dt : 0;
    if (f.weapon !== null && f.weapon !== 'poings') this.idleT = Math.min(this.idleT, POINT_FIRST - 0.5);
    let wantPoint = this.pointing && still;
    if (!wantPoint && this.idleT > POINT_FIRST) wantPoint = (this.idleT - POINT_FIRST) % POINT_EVERY < POINT_LENGTH;
    if (wantPoint && this.pointW < 0.02) this.pointT = 0;
    this.pointT += dt;
    this.pointW += ((wantPoint ? 1 : 0) - this.pointW) * (1 - Math.exp(-dt / (wantPoint ? 0.085 : 0.14)));
    if (w.cheer > 0.01) {
      const before = this.cheerU;
      this.cheerT += dt;
      this.cheer(this.pose.cheer, this.cheerT);
      if (w.cheer > 0.6) {
        if (before < 0.22 && this.cheerU >= 0.22) this.kick = 2.4;
        if (before < 0.8 && this.cheerU >= 0.8) this.kick = -2.6;
      }
    } else { this.cheerT = 0; this.cheerU = 0; }

    // ---------------------------------------------------------------- poses → blend
    if (w.idle > 0.001) this.idle(this.pose.idle, t, this.pointW, this.pointT);
    if (w.move > 0.001) {
      if (this.floating) this.drift(this.pose.move, this.runK, t); else this.move(this.pose.move, this.runK, this.phase, t);
    }
    if (w.air > 0.001) {
      if (this.floating) this.hover(this.pose.air, f.dead ? 0 : this.upness, t); else this.air(this.pose.air, f.dead ? 0 : this.upness, t);
    }
    if (w.land > 0.001) this.land(this.pose.land, this.landPower);
    if (w.glide > 0.001) this.glide(this.pose.glide, t, f.inUpdraft, f.turnRate);
    if (w.slide > 0.001) this.slide(this.pose.slide, t);
    const o = this.out.fill(0);
    for (const s of STATES) {
      const ws = w[s] / (sum || 1);
      if (ws <= 0.001) continue;
      const p = this.pose[s];
      for (let i = 0; i < CHANNELS; i++) o[i] += p[i] * ws;
    }
    if (this.floating) {
      // no legs to stand on: nothing crouches or kicks (the cheer just floats up and down)
      o[HIP_Y] = Math.max(0, o[HIP_Y]);
      for (let i = LEG_L; i < LEG_R + 5; i++) o[i] = 0;
      this.kick = 0;
    }
    this.combat(o, f, w.glide);
    this.apply(o);

    // ---------------------------------------------------------------- bandana tails: gravity against the wind of the run
    const b = this.bones;
    const fx = Math.sin(f.yaw), fz = Math.cos(f.yaw);
    const fwd = f.velocity.x * fx + f.velocity.z * fz;
    const dy = -1 + clamp(-f.velocity.y, -30, 30) * 0.2, dz = -fwd * 0.2 - 0.12;
    let target = Math.atan2(-dz, -dy);
    if (target < -Math.PI / 2) target += TAU;
    target = clamp(target, -0.3, 2.85);
    const windy = Math.min(1, (Math.abs(fwd) + Math.abs(f.velocity.y)) / 7);
    for (let i = 0; i < 2; i++) {
      if (f.warped) { this.tail[i] = target; this.tailVel[i] = 0; }
      const om = i === 0 ? 15 : 11;
      this.tailVel[i] += ((target - this.tail[i]) * om * om - this.tailVel[i] * om * 1.3) * dt;
      this.tail[i] += this.tailVel[i] * dt;
      const flutter = Math.sin(t * (i === 0 ? 19 : 23) + i * 2) * 0.16 * windy + Math.sin(t * 1.7 + i) * 0.04;
      const bone = b[i === 0 ? BONE.tailA : BONE.tailB];
      // the head nods: keep the tails hanging in the body's frame
      bone.rotation.set(this.tail[i] + flutter - o[HD_RX], 0, (i === 0 ? 1 : -1) * (0.1 + 0.12 * windy * Math.sin(t * 13 + i)));
    }

    // ---------------------------------------------------------------- face
    if (t >= this.nextBlink) {
      this.blinkLeft = 0.12;
      this.blinkN++;
      // deterministic irregular rhythm: 2.6 … 4.8 s between blinks
      const h = Math.sin(this.blinkN * 12.9898) * 43758.5453;
      this.nextBlink = t + 2.6 + 2.2 * (h - Math.floor(h));
    }
    this.blinkLeft = Math.max(0, this.blinkLeft - dt);
    this.shutLeft = Math.max(0, this.shutLeft - dt);
    this.face = w.cheer > 0.5 ? 'happy' : this.blinkLeft > 0 || this.shutLeft > 0 ? 'blink' : 'open';
  }

  /**
   * « La Nuit des Zombies » (frames carry no weapon in the Cité: nothing happens there). With a weapon in hand the
   * right forearm comes up in front so the blade points to the sky and the run swings that arm less; an attack
   * overrides the arm (and twists the chest) along its own little timeline.
   */
  private combat(o: Float32Array, f: HeroFrame, glide: number): void {
    const dt = f.dt;
    if (f.warped) { this.holdW = 0; this.attackT = -1; }
    if (f.attack && f.weapon) {
      this.attackT = 0; this.attackWeapon = f.weapon;
      if (f.weapon === 'poings') this.punchLeft = !this.punchLeft;
    }
    const armed = f.weapon !== null && f.weapon !== 'poings';
    const holdGoal = armed ? (1 - glide) * (f.grounded ? 1 : 0.7) : 0;
    this.holdW += (holdGoal - this.holdW) * (1 - Math.exp(-dt / 0.09));
    const R = ARM_R;
    if (this.holdW > 0.001) {
      const h = this.holdW;
      o[R + A_SW] = lerp(o[R + A_SW], 0.32 + 0.12 * o[R + A_SW], h);
      o[R + A_AB] = lerp(o[R + A_AB], 0.3, h);
      o[R + A_EL] = lerp(o[R + A_EL], 0.95, h);
      o[R + A_TW] = lerp(o[R + A_TW], -0.12, h);
      o[R + A_HX] = lerp(o[R + A_HX], -0.15, h);
    }
    if (this.attackT < 0) return;
    const T = ATTACK_TIME[this.attackWeapon];
    this.attackT += dt;
    const u = this.attackT / T;
    if (u >= 1) { this.attackT = -1; return; }
    // in fast, out a little slower
    const aw = smoothstep(u, 0, 0.08) * (1 - smoothstep(u, 0.72, 1));
    const set = (i: number, v: number) => { o[i] = lerp(o[i], v, aw); };
    switch (this.attackWeapon) {
      case 'poings': {
        // a jab: the fist shoots straight out, the shoulders turn into it
        const A = this.punchLeft ? ARM_L : ARM_R, side = this.punchLeft ? 1 : -1;
        const out = smoothstep(u, 0.05, 0.3) * (1 - smoothstep(u, 0.55, 0.95));
        set(A + A_SW, lerp(0.9, 1.55, out)); set(A + A_AB, 0.12); set(A + A_EL, lerp(1.9, 0.08, out)); set(A + A_TW, 0);
        set(SP_RY, side * 0.38 * out); set(HD_RY, -side * 0.25 * out);
        break;
      }
      case 'epee': {
        // wind up high on the right, slash down across the front, follow through low on the left
        const up = smoothstep(u, 0, 0.22), cut = smoothstep(u, 0.22, 0.5);
        set(R + A_SW, lerp(lerp(0.4, 2.7, up), 0.75, cut));
        set(R + A_AB, lerp(lerp(0.2, 0.55, up), -0.05, cut));
        set(R + A_EL, lerp(lerp(1.2, 0.5, up), 0.25, cut));
        set(R + A_TW, lerp(0.3 * up, -0.55, cut));
        set(SP_RY, lerp(-0.35 * up, 0.42, cut)); set(SP_RX, 0.12 * cut);
        break;
      }
      case 'hache': {
        // both arms out, the big axe held flat: the body is spun round once by the player module (yaw)
        const out = smoothstep(u, 0, 0.18);
        set(R + A_SW, 1.25 * out); set(R + A_AB, lerp(0.2, 1.05, out)); set(R + A_EL, 0.15); set(R + A_TW, -1.35 * out);
        set(ARM_L + A_SW, 0.9 * out); set(ARM_L + A_AB, lerp(0.2, 1.2, out)); set(ARM_L + A_EL, 0.25);
        set(SP_RX, -0.08); set(HD_RX, -0.1);
        break;
      }
      case 'arbalete': {
        // arm straight out at the target, a kick of recoil
        const aim = smoothstep(u, 0, 0.15), kick = Math.exp(-Math.max(0, u - 0.15) * 14) * smoothstep(u, 0.1, 0.16);
        set(R + A_SW, lerp(0.4, 1.5 + 0.35 * kick, aim)); set(R + A_AB, 0.04); set(R + A_EL, lerp(1.2, 0.06 + 0.3 * kick, aim)); set(R + A_TW, 0);
        set(R + A_HX, 0); set(SP_RY, 0.25 * aim); set(HD_RY, -0.2 * aim);
        break;
      }
      case 'baton': {
        // raise the staff, then thrust it forward: the fireball leaves from its head
        const lift = smoothstep(u, 0, 0.25), thrust = smoothstep(u, 0.25, 0.45);
        set(R + A_SW, lerp(lerp(0.4, 2.2, lift), 1.45, thrust)); set(R + A_AB, 0.1);
        set(R + A_EL, lerp(lerp(1.2, 0.8, lift), 0.1, thrust)); set(R + A_TW, 0);
        set(SP_RX, lerp(-0.12 * lift, 0.16, thrust)); set(SP_RY, 0.2 * thrust);
        break;
      }
    }
  }

  private apply(o: Float32Array): void {
    const b = this.bones;
    b[BONE.hips].position.set(this.bindHip.x + o[HIP_X], this.bindHip.y + o[HIP_Y], this.bindHip.z + o[HIP_Z]);
    b[BONE.hips].rotation.set(o[HIP_RX], o[HIP_RY], o[HIP_RZ]);
    b[BONE.spine].rotation.set(o[SP_RX], o[SP_RY], o[SP_RZ]);
    b[BONE.head].rotation.set(o[HD_RX], o[HD_RY], o[HD_RZ]);
    let a = ARM_L;
    b[BONE.armL].rotation.set(-o[a + A_SW], o[a + A_TW], o[a + A_AB]);
    b[BONE.foreL].rotation.set(-o[a + A_EL], 0, o[a + A_EZ]);
    b[BONE.handL].rotation.set(o[a + A_HX], o[a + A_HT], 0);
    a = ARM_R;
    b[BONE.armR].rotation.set(-o[a + A_SW], -o[a + A_TW], -o[a + A_AB]);
    b[BONE.foreR].rotation.set(-o[a + A_EL], 0, -o[a + A_EZ]);
    b[BONE.handR].rotation.set(o[a + A_HX], -o[a + A_HT], 0);
    b[BONE.fingerL].scale.setScalar(Math.max(0.02, o[FINGER]));
    let l = LEG_L;
    b[BONE.legL].rotation.set(-o[l + L_SW], o[l + L_TURN], o[l + L_SPLAY]);
    b[BONE.shinL].rotation.x = o[l + L_KNEE];
    b[BONE.footL].rotation.x = o[l + L_FOOT];
    l = LEG_R;
    b[BONE.legR].rotation.set(-o[l + L_SW], -o[l + L_TURN], -o[l + L_SPLAY]);
    b[BONE.shinR].rotation.x = o[l + L_KNEE];
    b[BONE.footR].rotation.x = o[l + L_FOOT];
  }

  /** Puts the bones in the pure glide pose (to measure where the hands hold the grips). */
  setGlidePose(): void {
    this.glide(this.pose.glide, 0, false, 0);
    this.apply(this.pose.glide);
  }
}
