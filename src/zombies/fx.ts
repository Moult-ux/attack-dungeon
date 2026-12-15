/**
 * Pooled effects of the zombie night. Nothing is allocated after init(); each pool is ONE draw call, hidden when idle.
 *   sparks   the game's GPU spark pool (src/game/particles.ts): hit sparks, sparkles, dirt, embers, glints
 *   smoke    soft puffs (green smoke of a defeated zombie, dust of a rising one, the fireball's burst)
 *   glows    camera-facing soft lights updated every frame (fireball heads, the halos of racks and potions)
 *   slash    the swoosh of a melee strike (an arc for the sword and the fists, a full ring for the axe)
 *   coins    gold coins popping out of a defeated zombie, then flying into the hero
 */
import * as THREE from 'three/webgpu';
import { SparkPool, type SparkOptions } from '../game/particles';
import { camRight, camUp, fxMesh, glowMaterial, instAttr, quadGeometry, uTime, type N, type RGB } from '../game/shared';
import { attribute, exp, float, max, mix, positionGeometry, smoothstep, step, uniform, vec3 } from '../game/tsl';

// ---------------------------------------------------------------- smoke puffs (stateless, GPU-animated)
export class SmokePool {
  readonly mesh: THREE.Mesh;
  private readonly a: THREE.InstancedBufferAttribute[];
  private cursor = 0;
  private dirty = false;
  private aliveUntil = -1;
  private now = 0;

  constructor(private readonly capacity: number) {
    const g = quadGeometry();
    g.instanceCount = capacity;
    // origin xyz + start · velocity xyz + life · colour rgb + size · growth, rise, drag, spin
    this.a = ['sP0', 'sP1', 'sP2', 'sP3'].map((n) => instAttr(g, n, 4, capacity, true));
    for (let i = 0; i < capacity; i++) { this.a[0].array[i * 4 + 3] = 1e6; this.a[1].array[i * 4 + 3] = 1; }
    const p0: N = attribute('sP0', 'vec4'), p1: N = attribute('sP1', 'vec4'), p2: N = attribute('sP2', 'vec4'), p3: N = attribute('sP3', 'vec4');
    const age: N = uTime.sub(p0.w), life: N = p1.w;
    const alive: N = step(0, age).mul(step(age, life));
    const t: N = age.clamp(0, life), n: N = t.div(life);
    const k: N = p3.z.max(0.05);
    const travel: N = float(1).sub(exp(k.mul(t).negate())).div(k);
    const centre: N = p0.xyz.add(p1.xyz.mul(travel)).add(vec3(0, p3.y, 0).mul(t.mul(t)));
    // cartoon puffs: pop out, grow, then shrink away (rather than fading into a fog)
    const shrink: N = float(1).sub(smoothstep(0.55, 1, n));
    const size: N = p2.w.mul(float(0.45).add(p3.x.mul(smoothstep(0, 1, n.sqrt())))).mul(shrink).mul(alive);
    const q: N = positionGeometry;
    const m = glowMaterial();
    m.positionNode = centre.add(camRight.mul(q.x.mul(size))).add(camUp.mul(q.y.mul(size)));
    const r2: N = q.x.mul(q.x).add(q.y.mul(q.y));
    // a ball with a crisp edge, lit from the upper left (a lighter cap, a cooler rim), slightly self-lit for the night
    const disc: N = float(1).sub(smoothstep(0.72, 0.9, r2));
    const lit: N = q.y.mul(0.6).sub(q.x.mul(0.25)).add(0.5).clamp(0, 1).toVarying();
    const shade: N = mix(float(0.55), float(1.25), lit).sub(smoothstep(0.35, 0.85, r2).mul(0.22));
    const fade: N = smoothstep(0, 0.06, n).mul(float(1).sub(smoothstep(0.8, 1, n))).toVarying();
    const alpha: N = disc.mul(fade).mul(0.92);
    m.colorNode = p2.xyz.mul(shade).mul(alpha);
    m.opacityNode = alpha;
    this.mesh = fxMesh(g, m, 'fx-zsmoke', 41);
    this.mesh.visible = false;
  }

  begin(now: number): void { this.now = now; }

  /** One puff at (x, y, z) drifting at (vx, vy, vz). */
  puff(x: number, y: number, z: number, vx: number, vy: number, vz: number, color: RGB, size: number, life: number, o: { growth?: number; rise?: number; drag?: number; delay?: number } = {}): void {
    const i = this.cursor * 4;
    this.cursor = (this.cursor + 1) % this.capacity;
    const start = this.now + (o.delay ?? 0);
    const [a0, a1, a2, a3] = this.a.map((a) => a.array as Float32Array);
    a0[i] = x; a0[i + 1] = y; a0[i + 2] = z; a0[i + 3] = start;
    a1[i] = vx; a1[i + 1] = vy; a1[i + 2] = vz; a1[i + 3] = life;
    a2[i] = color[0]; a2[i + 1] = color[1]; a2[i + 2] = color[2]; a2[i + 3] = size;
    a3[i] = o.growth ?? 1.2; a3[i + 1] = o.rise ?? 0.4; a3[i + 2] = o.drag ?? 2.5; a3[i + 3] = 0;
    this.dirty = true;
    if (start + life > this.aliveUntil) this.aliveUntil = start + life;
  }

  flush(): void {
    if (this.dirty) { for (const a of this.a) a.needsUpdate = true; this.dirty = false; }
    this.mesh.visible = this.now < this.aliveUntil + 0.1;
  }
}

// ---------------------------------------------------------------- glows (rewritten every frame)
export class GlowPool {
  readonly mesh: THREE.Mesh;
  private readonly a0: THREE.InstancedBufferAttribute;
  private readonly a1: THREE.InstancedBufferAttribute;
  private readonly g: THREE.InstancedBufferGeometry;
  private n = 0;

  constructor(private readonly capacity: number) {
    const g = quadGeometry();
    this.g = g;
    this.a0 = instAttr(g, 'gP0', 4, capacity, true); // centre xyz, size
    this.a1 = instAttr(g, 'gP1', 4, capacity, true); // colour rgb (HDR), core
    g.instanceCount = 0;
    const p0: N = attribute('gP0', 'vec4'), p1: N = attribute('gP1', 'vec4');
    const q: N = positionGeometry;
    const m = glowMaterial();
    m.positionNode = p0.xyz.add(camRight.mul(q.x.mul(p0.w))).add(camUp.mul(q.y.mul(p0.w)));
    const r2: N = q.x.mul(q.x).add(q.y.mul(q.y));
    const soft: N = exp(r2.mul(-4)).sub(0.018).max(0);
    const core: N = exp(r2.mul(-30)).mul(p1.w);
    m.colorNode = p1.xyz.mul(soft).add(vec3(1.5, 1.4, 1.2).mul(core));
    m.opacityNode = soft.mul(0.15).add(core.mul(0.5)).min(1);
    this.mesh = fxMesh(g, m, 'fx-zglow', 42);
    this.mesh.visible = false;
  }

  begin(): void { this.n = 0; }

  add(x: number, y: number, z: number, size: number, r: number, g: number, b: number, core = 0): void {
    if (this.n >= this.capacity) return;
    const i = this.n++ * 4, a0 = this.a0.array as Float32Array, a1 = this.a1.array as Float32Array;
    a0[i] = x; a0[i + 1] = y; a0[i + 2] = z; a0[i + 3] = size;
    a1[i] = r; a1[i + 1] = g; a1[i + 2] = b; a1[i + 3] = core;
  }

  flush(): void {
    this.g.instanceCount = this.n;
    if (this.n > 0) { this.a0.needsUpdate = true; this.a1.needsUpdate = true; }
    this.mesh.visible = this.n > 0;
  }
}

// ---------------------------------------------------------------- the swoosh of a melee strike
export class SlashArc {
  readonly mesh: THREE.Mesh;
  private readonly progress = uniform(1);
  private readonly color = uniform(new THREE.Color(1.6, 1.7, 2.0));
  private t = 1;
  private dur = 0.2;


  constructor() {
    // a flat ring sector in the XZ plane: u along the angle (0 = start of the swing), v across (0 inner, 1 outer)
    const seg = 28, g = new THREE.BufferGeometry();
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (let i = 0; i <= seg; i++) for (let j = 0; j < 2; j++) { pos.push(i / seg, j, 0); uv.push(i / seg, j); }
    for (let i = 0; i < seg; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    const m = glowMaterial();
    const u: N = attribute('uv', 'vec2');
    this.span = uniform(2);
    this.inner = uniform(0.5);
    this.outer = uniform(2.2);
    // the sector is swept by the blade: drawn up to `progress`, brightest at the leading edge, fading behind it
    const ang: N = u.x.sub(0.5).mul(this.span);
    const rad: N = mix(this.inner, this.outer, u.y);
    m.positionNode = vec3(ang.sin().mul(rad), u.y.mul(0.12).add(u.x.mul(0.08)), ang.cos().mul(rad));
    const head: N = this.progress.mul(1.25);
    const behind: N = head.sub(u.x);
    const trail: N = step(0, behind).mul(exp(behind.mul(-3.2)));
    const edge: N = smoothstep(0, 0.35, u.y).mul(float(1).sub(smoothstep(0.75, 1, u.y)));
    const fade: N = float(1).sub(smoothstep(0.55, 1, this.progress));
    const k: N = trail.mul(edge).mul(fade).mul(max(u.y, 0.3));
    m.colorNode = this.color.mul(k);
    m.opacityNode = k.mul(0.35).min(1);
    this.mesh = fxMesh(g, m, 'fx-zslash', 43);
    this.mesh.matrixAutoUpdate = true;
    this.mesh.visible = false;
  }

  private readonly span: ReturnType<typeof uniform>;
  private readonly inner: ReturnType<typeof uniform>;
  private readonly outer: ReturnType<typeof uniform>;

  /** A swing centred on `yaw` (radians), `span` wide (2π = ring), between radii `r0` and `r1`, at (x, y, z). */
  swing(x: number, y: number, z: number, yaw: number, span: number, r0: number, r1: number, dur: number, rgb: RGB, mirror = false, lead = 0, tilt = 0): void {
    this.mesh.position.set(x, y, z);
    // yaw first, then the roll about the facing axis (a diagonal slash)
    this.mesh.rotation.set(0, yaw, tilt, 'YXZ');
    this.mesh.scale.set(mirror ? -1 : 1, 1, 1);
    this.span.value = span; this.inner.value = r0; this.outer.value = r1;
    (this.color.value as THREE.Color).setRGB(rgb[0], rgb[1], rgb[2]);
    // `lead` seconds of wind-up before the blade sweeps
    this.t = -lead / dur; this.dur = dur;
    this.progress.value = 0;
    this.mesh.visible = false;
  }

  update(dt: number): void {
    if (this.t >= 1) { this.mesh.visible = false; return; }
    this.t = Math.min(1, this.t + dt / this.dur);
    this.mesh.visible = this.t > 0;
    this.progress.value = Math.max(0, this.t);
  }
}

// ---------------------------------------------------------------- coins
interface Coin { active: boolean; t: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; spin: number; sx: number; sy: number; sz: number }
export class CoinPops {
  readonly mesh: THREE.InstancedMesh;
  private readonly coins: Coin[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  /** Called when a coin reaches the hero (sound, sparkle). */
  onArrive: (x: number, y: number, z: number) => void = () => {};

  constructor(capacity: number) {
    const geo = new THREE.CylinderGeometry(0.17, 0.17, 0.045, 16, 1).rotateX(Math.PI / 2);
    const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.35, metalness: 0.2 });
    mat.colorNode = vec3(1.0, 0.68, 0.12);
    mat.emissiveNode = vec3(1.25, 0.72, 0.1);
    this.mesh = new THREE.InstancedMesh(geo, mat, capacity);
    this.mesh.name = 'fx-zcoins';
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < capacity; i++) this.coins.push({ active: false, t: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, spin: 0, sx: 0, sy: 0, sz: 0 });
  }

  /** `n` coins out of (x, y, z). */
  pop(x: number, y: number, z: number, n: number): void {
    for (let k = 0; k < n; k++) {
      const c = this.coins.find((o) => !o.active);
      if (!c) return;
      const a = Math.random() * Math.PI * 2, sp = 0.8 + Math.random() * 1.2;
      c.active = true; c.t = -k * 0.12;
      c.x = x; c.y = y; c.z = z; c.vx = Math.cos(a) * sp; c.vz = Math.sin(a) * sp; c.vy = 5.5 + Math.random() * 1.5;
      c.spin = Math.random() * 6;
    }
  }

  /** `target` = the hero's chest. */
  update(dt: number, target: THREE.Vector3): void {
    let n = 0;
    for (const c of this.coins) {
      if (!c.active) continue;
      c.t += dt;
      if (c.t < 0) continue;
      c.spin += dt * 9;
      if (c.t < 0.75) {
        // pop up and hang
        c.vy -= 14 * dt; c.vx *= Math.exp(-2 * dt); c.vz *= Math.exp(-2 * dt);
        c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt;
        c.sx = c.x; c.sy = c.y; c.sz = c.z;
      } else {
        // then fly into the hero, faster and faster
        const u = Math.min(1, (c.t - 0.75) / 0.38), e = u * u;
        c.x = c.sx + (target.x - c.sx) * e; c.z = c.sz + (target.z - c.sz) * e;
        c.y = c.sy + (target.y - c.sy) * e + Math.sin(Math.PI * u) * 0.8;
        if (u >= 1) { c.active = false; this.onArrive(c.x, c.y, c.z); continue; }
      }
      const shrink = c.t > 0.75 ? 1 - Math.max(0, (c.t - 1.0) / 0.13) * 0.6 : Math.min(1, c.t / 0.08);
      this.p.set(c.x, c.y, c.z);
      this.q.setFromEuler(this.e.set(0, c.spin, 0));
      this.s.setScalar(Math.max(0.05, shrink));
      this.mesh.setMatrixAt(n++, this.m.compose(this.p, this.q, this.s));
    }
    this.mesh.count = n;
    if (n > 0) this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.visible = n > 0;
  }

  clear(): void { for (const c of this.coins) c.active = false; this.mesh.count = 0; this.mesh.visible = false; }
}

/** All the pools together, plus a few ready-made bursts. */
export class ZombieFx {
  readonly sparks = new SparkPool(420);
  readonly smoke = new SmokePool(96);
  readonly glows = new GlowPool(24);
  readonly slash = new SlashArc();
  readonly coins = new CoinPops(24);

  constructor(scene: THREE.Scene) {
    scene.add(this.sparks.mesh, this.smoke.mesh, this.glows.mesh, this.slash.mesh, this.coins.mesh);
  }

  begin(now: number): void {
    uTime.value = now;
    this.sparks.begin(now); this.smoke.begin(now); this.glows.begin();
  }

  end(dt: number, heroChest: THREE.Vector3): void {
    this.sparks.flush(); this.smoke.flush(); this.glows.flush(); this.slash.update(dt); this.coins.update(dt, heroChest);
  }

  /** Radial burst of sparks. */
  burst(x: number, y: number, z: number, n: number, speed: number, o: SparkOptions, up = 0.5): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, e = (Math.random() * 2 - 1) * 0.9 + up;
      const s = speed * (0.55 + Math.random() * 0.6);
      this.sparks.emit(x, y, z, Math.cos(a) * s, e * s, Math.sin(a) * s, o);
    }
  }

  /** A blow lands: white-gold streaks spraying away from the hero, a small flash. */
  hit(x: number, y: number, z: number, dx: number, dz: number, big: boolean): void {
    const n = big ? 16 : 9;
    for (let i = 0; i < n; i++) {
      const a = Math.atan2(dz, dx) + (Math.random() - 0.5) * 2.2, s = 5 + Math.random() * 6;
      this.sparks.emit(x, y, z, Math.cos(a) * s, 1 + Math.random() * 4, Math.sin(a) * s,
        { life: 0.25 + Math.random() * 0.2, size: big ? 0.16 : 0.12, color: i % 3 ? [2.4, 2.1, 1.2] : [2.6, 2.6, 2.5], drag: 4, gravity: 9, streak: 0.05 });
    }
    this.sparks.emit(x, y, z, 0, 0, 0, { life: 0.12, size: big ? 1.3 : 0.9, color: [2.2, 2.1, 1.8], drag: 1 });
  }

  /** The defeat: a puff of mint-green smoke, gold and mint sparkles. */
  pop(x: number, y: number, z: number, scale: number): void {
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + Math.random() * 0.5, s = 1.8 + Math.random() * 1.8;
      this.smoke.puff(x + Math.cos(a) * 0.2, y + (Math.random() - 0.3) * 0.6 * scale, z + Math.sin(a) * 0.2, Math.cos(a) * s, 0.4 + Math.random() * 1.6, Math.sin(a) * s,
        i % 3 === 0 ? [0.7, 1.0, 0.72] : [0.38, 0.86, 0.55], (0.36 + Math.random() * 0.24) * scale, 0.7 + Math.random() * 0.35, { growth: 1.5, rise: 0.6, drag: 3.2 });
    }
    this.burst(x, y, z, 14, 5, { life: 0.9, size: 0.17, color: [2.4, 1.7, 0.3], drag: 2.5, gravity: 3, swirl: 1.5 }, 0.8);
    this.burst(x, y, z, 10, 4, { life: 1.0, size: 0.14, color: [0.6, 2.4, 0.9], drag: 2.2, gravity: -0.6, swirl: -2 }, 0.9);
  }
}
