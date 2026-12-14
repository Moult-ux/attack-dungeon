/**
 * The hero's sparkle pool: one instanced mesh, one draw call, ≤ 2 × CAPACITY triangles.
 * Gold glints and embers shed by the wing tips (« sillages » of the shop), cherry petals, wind streaks at the feet
 * (« Bottes de vent »), confetti when something is bought.
 *
 * Particles are STATELESS on the GPU (same idea as game/particles.ts): each instance stores its birth — origin,
 * velocity, birth time, life, colour, size, drag, gravity, shape, seed — and the vertex shader integrates the motion
 * in closed form. The CPU only writes an instance when it is emitted; nothing is uploaded on frames without
 * emission and the mesh is hidden when nothing is alive. No allocation after construction.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';

/** TSL typings reject valid mixed scalar / vector maths; the graph is validated by compiling it on both back-ends. */
type N = any;
type Fn = (...args: any[]) => any;
const attribute = tsl.attribute as Fn, uniform = tsl.uniform as Fn, float = tsl.float as Fn, vec2 = tsl.vec2 as Fn;
const vec3 = tsl.vec3 as Fn, vec4 = tsl.vec4 as Fn, sin = tsl.sin as Fn, cos = tsl.cos as Fn, exp = tsl.exp as Fn;
const max = tsl.max as Fn, mix = tsl.mix as Fn, step = tsl.step as Fn, smoothstep = tsl.smoothstep as Fn;
const dot = tsl.dot as Fn, abs = tsl.abs as Fn, atan = tsl.atan as Fn;
const positionGeometry: N = tsl.positionGeometry, cameraWorldMatrix: N = tsl.cameraWorldMatrix;

/** What a particle looks like. */
export const Shape = {
  /** Four-point gold glint with a white-hot core (glows). */
  Star: 0,
  /** Soft oval petal, solid colour, spinning and fluttering as it falls. */
  Petal: 1,
  /** Round ember with a hot core (glows). */
  Ember: 2,
  /** Little paper rectangle, flipping (solid colour). */
  Confetti: 3,
  /** Thin wind streak stretched along its motion (soft, pale). */
  Streak: 4,
} as const;
export type Shape = (typeof Shape)[keyof typeof Shape];

const CAPACITY = 192;

export class SparklePool {
  readonly mesh: THREE.Mesh;
  /** Seconds of un-paused player time (set by `begin`). */
  private now = 0;
  private readonly uTime = uniform(0);
  /** 1 at midday … 0.72 at dusk: solid shapes (petals, confetti) follow the light, glows do not. */
  private readonly uLight = uniform(1);
  private readonly a0: THREE.InstancedBufferAttribute;
  private readonly a1: THREE.InstancedBufferAttribute;
  private readonly a2: THREE.InstancedBufferAttribute;
  private readonly a3: THREE.InstancedBufferAttribute;
  private cursor = 0;
  private dirty = false;
  private aliveUntil = -1;
  /** See PlayerEffects.prewarm. */
  prewarm = true;

  constructor() {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.instanceCount = CAPACITY;
    const inst = (name: string) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4);
      a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    };
    this.a0 = inst('aQ0'); // origin xyz, birth time
    this.a1 = inst('aQ1'); // velocity xyz, life
    this.a2 = inst('aQ2'); // colour rgb (linear HDR), size
    this.a3 = inst('aQ3'); // drag, gravity, shape, seed
    for (let i = 0; i < CAPACITY; i++) { this.a0.array[i * 4 + 3] = 1e6; this.a1.array[i * 4 + 3] = 1; this.a3.array[i * 4] = 1; }
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);

    const q0: N = attribute('aQ0', 'vec4'), q1: N = attribute('aQ1', 'vec4'), q2: N = attribute('aQ2', 'vec4'), q3: N = attribute('aQ3', 'vec4');
    const quad: N = positionGeometry;
    const camRight: N = cameraWorldMatrix.mul(vec4(1, 0, 0, 0)).xyz, camUp: N = cameraWorldMatrix.mul(vec4(0, 1, 0, 0)).xyz;
    const shape: N = q3.z, seed: N = q3.w;
    // one-hot shape masks (shape is an integer stored in a float)
    const isStar: N = float(1).sub(step(0.5, shape));
    const isPetal: N = step(0.5, shape).mul(float(1).sub(step(1.5, shape)));
    const isEmber: N = step(1.5, shape).mul(float(1).sub(step(2.5, shape)));
    const isConf: N = step(2.5, shape).mul(float(1).sub(step(3.5, shape)));
    const isStreak: N = step(3.5, shape);

    const age: N = this.uTime.sub(q0.w);
    const life: N = q1.w;
    const alive: N = step(0, age).mul(step(age, life));
    const t: N = age.clamp(0, life);
    const n: N = t.div(life);
    // closed-form motion under linear drag k and gravity G: x(t) = x0 + (v0 − g/k)(1 − e^{−kt})/k + (g/k) t
    const k: N = q3.x;
    const gk: N = vec3(0, q3.y.negate().div(k), 0);
    const ek: N = exp(k.mul(t).negate());
    let centre: N = q0.xyz.add(q1.xyz.sub(gk).mul(float(1).sub(ek).div(k))).add(gk.mul(t));
    const vel: N = q1.xyz.sub(gk).mul(ek).add(gk);
    // petals and confetti sway sideways as they fall
    const sway: N = sin(age.mul(3.1).add(seed.mul(40))).mul(isPetal.mul(0.35).add(isConf.mul(0.18))).mul(smoothstep(0, 0.3, n));
    centre = centre.add(camRight.mul(sway));

    // size: pop in, hold, shrink away (petals and confetti keep their size and fade instead)
    const solid: N = isPetal.add(isConf);
    const grow: N = smoothstep(0, 0.12, n);
    const shrink: N = mix(float(1).sub(n.mul(n).mul(n)), float(1), solid);
    const half: N = q2.w.mul(grow).mul(shrink).mul(alive);
    // orientation in the screen plane: spinning, or along the motion for streaks
    const vs: N = vec2(dot(vel, camRight), dot(vel, camUp));
    const motionAngle: N = atan(vs.y, vs.x.add(1e-5));
    const spinRate: N = isStar.mul(0.8).add(isPetal.mul(2.4)).add(isConf.mul(6.5)).mul(seed.sub(0.5).sign());
    const angle: N = mix(seed.mul(6.283).add(spinRate.mul(age)), motionAngle, isStreak);
    // aspect: petals 0.62 × 1, confetti flips (width follows cos), streaks 5 × 0.22
    const flip: N = abs(cos(age.mul(7.0).add(seed.mul(20)))).mul(0.8).add(0.2);
    const sx: N = float(1).add(isPetal.mul(-0.38)).add(isConf.mul(flip.mul(0.62).sub(1))).add(isStreak.mul(4));
    const sy: N = float(1).add(isStreak.mul(-0.78)).add(isConf.mul(-0.4));
    const ca: N = cos(angle), sa: N = sin(angle);
    const ax: N = camRight.mul(ca).add(camUp.mul(sa));
    const ay: N = camRight.mul(sa.negate()).add(camUp.mul(ca));
    // never a big blot right in front of the lens (petals falling past the chase camera)
    const near: N = smoothstep(1.0, 3.2, centre.sub(tsl.cameraPosition as N).length()).toVarying();
    const world: N = centre.add(ax.mul(quad.x.mul(sx).mul(half))).add(ay.mul(quad.y.mul(sy).mul(half)));

    const m = new THREE.MeshBasicNodeMaterial();
    m.transparent = true;
    m.depthWrite = false;
    m.fog = false;
    m.side = THREE.DoubleSide;
    m.forceSinglePass = true;
    // Premultiplied: colour = emitted light, opacity = how much of the background it hides (0 = pure glow).
    m.blending = THREE.CustomBlending;
    m.blendEquation = THREE.AddEquation;
    m.blendSrc = THREE.OneFactor;
    m.blendDst = THREE.OneMinusSrcAlphaFactor;
    m.blendSrcAlpha = THREE.ZeroFactor;
    m.blendDstAlpha = THREE.OneFactor;
    m.positionNode = world;

    // ---- fragment: one mask per shape, in quad space (x, y in −1..1)
    const px: N = quad.x, py: N = quad.y;
    const r2: N = px.mul(px).add(py.mul(py));
    const core: N = exp(r2.mul(-22));
    // star: two thin crossed spikes + round glow
    const spikes: N = exp(px.mul(px).mul(-38)).mul(float(1).sub(abs(py))).add(exp(py.mul(py).mul(-38)).mul(float(1).sub(abs(px)))).max(0);
    const starMask: N = spikes.mul(0.85).add(exp(r2.mul(-7)).mul(0.6)).min(1);
    // petal: oval with a soft rim, a little darker at the base
    const petalMask: N = smoothstep(1.0, 0.72, r2.sqrt());
    const emberMask: N = exp(r2.mul(-3.2)).sub(0.03).max(0);
    const confMask: N = step(abs(px), 0.92).mul(step(abs(py), 0.92));
    const streakMask: N = exp(py.mul(py).mul(-6)).mul(smoothstep(1, 0.2, abs(px)));
    const mask: N = starMask.mul(isStar).add(petalMask.mul(isPetal)).add(emberMask.mul(isEmber)).add(confMask.mul(isConf)).add(streakMask.mul(isStreak));

    const twinkle: N = sin(this.uTime.mul(29).add(seed.mul(60))).mul(0.28).add(0.72);
    const glowy: N = isStar.add(isEmber);
    const fade: N = float(1).sub(smoothstep(mix(0.6, 0.7, solid), 1, n)).mul(mix(float(1), twinkle, glowy)).toVarying();
    const light: N = mix(float(1), this.uLight, solid);
    const shadeK: N = mix(float(1), py.mul(0.12).add(0.9), isPetal); // petals: lighter tip
    const hot: N = vec3(1.5, 1.4, 1.25).mul(core).mul(glowy);
    const colour: N = q2.xyz.mul(light).mul(shadeK).mul(mask).add(hot).mul(fade);
    // how much it hides: solid things are opaque, glows mostly add
    const hide: N = isStar.mul(0.6).add(isEmber.mul(0.65)).add(isPetal.mul(0.95)).add(isConf).add(isStreak.mul(0.35));
    m.colorNode = colour.mul(near);
    m.opacityNode = mask.mul(hide).mul(fade).mul(near).min(1);

    this.mesh = new THREE.Mesh(g, m);
    this.mesh.name = 'player-sparkles';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 5;
    this.mesh.visible = false;
  }

  /** Start of the frame: advance the clock (seconds of player time) and the light (time of day 0..1). */
  begin(dt: number, timeOfDay: number): void {
    this.now += dt;
    this.uTime.value = this.now;
    this.uLight.value = 1 - 0.28 * timeOfDay;
  }

  /**
   * One particle at (x, y, z) moving at (vx, vy, vz) m/s. `rgb` = linear HDR colour (channels ≥ 2 bloom),
   * `size` = half-size in metres, `gravity` m/s² (negative rises), `drag` 1/s.
   */
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, r: number, g: number, b: number,
    size: number, life: number, gravity: number, drag: number, shape: Shape): void {
    const i = this.cursor * 4;
    this.cursor = (this.cursor + 1) % CAPACITY;
    const a0 = this.a0.array, a1 = this.a1.array, a2 = this.a2.array, a3 = this.a3.array;
    a0[i] = x; a0[i + 1] = y; a0[i + 2] = z; a0[i + 3] = this.now;
    a1[i] = vx; a1[i + 1] = vy; a1[i + 2] = vz; a1[i + 3] = Math.max(0.05, life);
    a2[i] = r; a2[i + 1] = g; a2[i + 2] = b; a2[i + 3] = size;
    a3[i] = Math.min(8, Math.max(0.05, drag)); a3[i + 1] = gravity; a3[i + 2] = shape; a3[i + 3] = Math.random();
    this.dirty = true;
    if (this.now + life > this.aliveUntil) this.aliveUntil = this.now + life;
  }

  /** Forget every live particle (studio, hero swap). */
  clear(): void {
    const a0 = this.a0.array;
    for (let i = 0; i < CAPACITY; i++) a0[i * 4 + 3] = 1e6;
    this.a0.needsUpdate = true;
    this.aliveUntil = -1;
  }

  /** End of the frame, after every emitter ran: upload what was emitted, hide the mesh when nothing is alive. */
  flush(): void {
    if (this.dirty) {
      this.a0.needsUpdate = this.a1.needsUpdate = this.a2.needsUpdate = this.a3.needsUpdate = true;
      this.dirty = false;
    }
    this.mesh.visible = this.prewarm || this.now < this.aliveUntil + 0.05;
  }
}
