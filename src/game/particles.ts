/**
 * One pooled, GPU-animated spark system shared by pickup bursts, the guidance wisp and the fireworks.
 *
 * Particles are STATELESS: each instance stores its birth (origin, velocity, start time, life, colour, size,
 * drag, gravity, swirl, streak) and the vertex shader integrates the motion analytically. Buffers are only
 * re-uploaded when something is emitted — nothing per frame — and the whole pool is a single draw call that is
 * switched off when no spark is alive.
 */
import * as THREE from 'three/webgpu';
import { attribute, dot, exp, float, max, mix, positionGeometry, sin, smoothstep, step, vec2, vec3 } from './tsl';
import { camRight, camUp, fxMesh, glowMaterial, instAttr, quadGeometry, rotY, uDusk, uTime, type N, type RGB } from './shared';

export interface SparkOptions {
  /** seconds */
  life: number;
  /** metres (quad height; streaks are as wide as this) */
  size: number;
  color: RGB;
  /** velocity damping, 1/s (0.05 .. 6) */
  drag?: number;
  /** downward acceleration, m/s² (negative = buoyant) */
  gravity?: number;
  /** rotation of the trajectory around the vertical axis through the origin, rad/s */
  swirl?: number;
  /** length of the motion streak in seconds of travel (0 = round sparkle) */
  streak?: number;
  /** start later (seconds from now) */
  delay?: number;
}

export class SparkPool {
  readonly mesh: THREE.Mesh;
  readonly capacity: number;
  private a0: THREE.InstancedBufferAttribute;
  private a1: THREE.InstancedBufferAttribute;
  private a2: THREE.InstancedBufferAttribute;
  private a3: THREE.InstancedBufferAttribute;
  private cursor = 0;
  private dirty = false;
  private aliveUntil = -1;
  private now = 0;

  constructor(capacity: number) {
    this.capacity = capacity;
    const g = quadGeometry();
    g.instanceCount = capacity;
    this.a0 = instAttr(g, 'aP0', 4, capacity, true); // origin xyz, start time
    this.a1 = instAttr(g, 'aP1', 4, capacity, true); // velocity xyz, life
    this.a2 = instAttr(g, 'aP2', 4, capacity, true); // colour rgb, size
    this.a3 = instAttr(g, 'aP3', 4, capacity, true); // drag, gravity, swirl, streak
    // Everything starts dead (start time far in the future).
    for (let i = 0; i < capacity; i++) { this.a0.array[i * 4 + 3] = 1e6; this.a1.array[i * 4 + 3] = 1; this.a3.array[i * 4] = 1; }

    const p0: N = attribute('aP0', 'vec4'), p1: N = attribute('aP1', 'vec4'), p2: N = attribute('aP2', 'vec4'), p3: N = attribute('aP3', 'vec4');
    const quad: N = positionGeometry;

    const age: N = uTime.sub(p0.w);
    const life: N = p1.w;
    const alive: N = step(0, age).mul(step(age, life));
    const t: N = age.clamp(0, life);
    const k: N = p3.x;
    const gk: N = vec3(0, p3.y.negate().div(k), 0); // terminal velocity G / k
    /** Closed-form position under linear drag + gravity, then swirled around the vertical axis. */
    const at = (tt: N): N => {
      const e: N = float(1).sub(exp(k.mul(tt).negate())).div(k);
      const disp: N = p1.xyz.sub(gk).mul(e).add(gk.mul(tt));
      return p0.xyz.add(rotY(disp, p3.z.mul(tt)));
    };
    const head: N = at(t);
    const tail: N = at(max(t.sub(p3.w), 0));
    const n: N = t.div(life);
    // Pop in, then shrink away; dead particles collapse to a point (zero-area triangles are free).
    const half: N = p2.w.mul(0.5).mul(smoothstep(0, 0.08, n)).mul(float(1).sub(n.mul(n).mul(n))).mul(alive);
    // Screen-plane direction of travel -> the quad stretches from tail to head.
    const d: N = head.sub(tail);
    const dv: N = vec2(dot(d, camRight), dot(d, camUp));
    const len: N = dv.length();
    const dir: N = mix(vec2(1, 0), dv.div(max(len, 1e-5)), step(1e-4, len));
    const axis: N = camRight.mul(dir.x).add(camUp.mul(dir.y));
    const perp: N = camRight.mul(dir.y.negate()).add(camUp.mul(dir.x));
    const along: N = quad.x.mul(0.5).add(0.5);
    const world: N = mix(tail, head, along).add(axis.mul(quad.x).mul(half)).add(perp.mul(quad.y).mul(half));

    const m = glowMaterial();
    m.positionNode = world;

    // Fragment: soft capsule with a white-hot core, twinkling, fading at the end of life.
    const stretch: N = len.div(max(half.mul(2), 1e-4)).add(1).toVarying(); // quad aspect (>= 1)
    const lx: N = quad.x.abs().mul(stretch).sub(stretch.sub(1)).max(0); // 0 along the body, 0..1 in the round caps
    const r2: N = lx.mul(lx).add(quad.y.mul(quad.y));
    const soft: N = exp(r2.mul(-4.5)).sub(0.011).max(0);
    const core: N = exp(r2.mul(-26));
    const seed: N = p0.w.mul(7.13).add(p2.w.mul(91.7)).fract().toVarying();
    const twinkle: N = sin(uTime.mul(31).add(seed.mul(60))).mul(0.3).add(0.7);
    const fade: N = float(1).sub(smoothstep(0.55, 1, n)).mul(twinkle).toVarying();
    const tailFade: N = mix(0.25, 1, along.mul(along)).toVarying(); // streak brighter at the head
    const emit: N = p2.xyz.mul(soft).add(vec3(1.6, 1.5, 1.35).mul(core)).mul(fade).mul(tailFade);
    m.colorNode = emit.mul(uDusk.mul(0.5).add(1));
    m.opacityNode = soft.mul(fade).mul(uDusk.mul(-0.3).add(0.4)).min(1);

    this.mesh = fxMesh(g, m, 'fx-sparks', 40);
    this.mesh.visible = false;
  }

  /** Emit one spark at (x, y, z) with velocity (vx, vy, vz). */
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, o: SparkOptions): void {
    const i = this.cursor * 4;
    this.cursor = (this.cursor + 1) % this.capacity;
    const start = this.now + (o.delay ?? 0);
    const a0 = this.a0.array, a1 = this.a1.array, a2 = this.a2.array, a3 = this.a3.array;
    a0[i] = x; a0[i + 1] = y; a0[i + 2] = z; a0[i + 3] = start;
    a1[i] = vx; a1[i + 1] = vy; a1[i + 2] = vz; a1[i + 3] = o.life;
    a2[i] = o.color[0]; a2[i + 1] = o.color[1]; a2[i + 2] = o.color[2]; a2[i + 3] = o.size;
    a3[i] = Math.min(6, Math.max(0.05, o.drag ?? 1)); a3[i + 1] = o.gravity ?? 0; a3[i + 2] = o.swirl ?? 0; a3[i + 3] = o.streak ?? 0;
    this.dirty = true;
    if (start + o.life > this.aliveUntil) this.aliveUntil = start + o.life;
  }

  /** Call at the start of the frame, before any emitter runs. */
  begin(now: number): void { this.now = now; }

  /** Call once per frame after all emitters ran. */
  flush(): void {
    const now = this.now;
    if (this.dirty) {
      this.a0.needsUpdate = this.a1.needsUpdate = this.a2.needsUpdate = this.a3.needsUpdate = true;
      this.dirty = false;
    }
    this.mesh.visible = now < this.aliveUntil + 0.1;
  }
}
