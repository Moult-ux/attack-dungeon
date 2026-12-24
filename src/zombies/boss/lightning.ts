/**
 * Cornéclair's lightning, two pooled effects of one draw call each, hidden when idle:
 *   Bolts   the drawing's bolts: comic zigzags pointed at both ends, a white heart in a yellow edge. They pop, hold and
 *           thin out (never a strobe): crackling between the horns, or falling from the sky on a marked spot.
 *   Marks   the warnings on the ground: a yellow circle that fills up until the bolt falls, and the red fan in front of
 *           him while he draws his claw back. Rewritten every frame.
 */
import * as THREE from 'three/webgpu';
import { camPos, fxMesh, glowMaterial, instAttr, uTime, type N } from '../../game/shared';
import { attribute, atan, cross, float, floor, max, mix, normalize, sin, smoothstep, step, vec3 } from '../../game/tsl';

const JOINTS = 9;

export class Bolts {
  readonly mesh: THREE.Mesh;
  private readonly a: THREE.InstancedBufferAttribute[];
  private cursor = 0;
  private dirty = false;
  private until = -1;
  private now = 0;

  constructor(private readonly capacity: number) {
    const g = new THREE.InstancedBufferGeometry();
    const pos: number[] = [], idx: number[] = [];
    // x = along (0…1), y = side (−1…1), z = joint number
    for (let i = 0; i < JOINTS; i++) for (const s of [-1, 1]) pos.push(i / (JOINTS - 1), s, i);
    for (let i = 0; i < JOINTS - 1; i++) { const k = i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.instanceCount = capacity;
    // from xyz + start · to xyz + life · width, zigzag amplitude, seed, brightness
    this.a = ['bA', 'bB', 'bC'].map((n) => instAttr(g, n, 4, capacity, true));
    for (let i = 0; i < capacity; i++) { this.a[0].array[i * 4 + 3] = 1e6; this.a[1].array[i * 4 + 3] = 1; }
    const A: N = attribute('bA', 'vec4'), B: N = attribute('bB', 'vec4'), C: N = attribute('bC', 'vec4');
    const p: N = attribute('position', 'vec3');
    const age: N = uTime.sub(A.w), n: N = age.div(B.w).clamp(0, 1);
    const alive: N = step(0, age).mul(step(age, B.w));
    const axis: N = B.xyz.sub(A.xyz), centre: N = mix(A.xyz, B.xyz, p.x);
    const side: N = normalize(cross(normalize(axis), normalize(camPos.sub(centre))));
    // joints alternate left and right, unevenly; both ends pinned; the shape shifts once in its life
    const seed: N = C.z.add(floor(n.mul(2)).mul(7.3));
    const h: N = sin(p.z.mul(12.9898).add(seed.mul(78.233))).mul(43758.5453).fract();
    const odd: N = p.z.mul(0.5).fract().mul(4).sub(1);
    const pinned: N = step(0.01, p.x).mul(step(p.x, 0.99));
    const kink: N = odd.mul(h.mul(0.75).add(0.25)).mul(C.y).mul(pinned);
    const taper: N = p.x.mul(float(1).sub(p.x)).mul(4).pow(0.55);
    const show: N = smoothstep(0, 0.1, n).mul(float(1).sub(smoothstep(0.5, 1, n))).mul(alive);
    const m = glowMaterial();
    m.positionNode = centre.add(side.mul(kink.add(p.y.mul(C.x).mul(taper).mul(show))));
    const s: N = p.y.toVarying().abs();
    const core: N = float(1).sub(smoothstep(0.35, 0.6, s));
    m.colorNode = mix(vec3(1.9, 1.25, 0.12), vec3(2.3, 2.2, 1.7), core).mul(C.w);
    m.opacityNode = float(0.95).mul(C.w);
    this.mesh = fxMesh(g, m, 'fx-zbolts', 44);
    this.mesh.visible = false;
  }

  begin(now: number): void { this.now = now; }

  add(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, width: number, amp: number, life: number, light = 1, delay = 0): void {
    const i = this.cursor * 4;
    this.cursor = (this.cursor + 1) % this.capacity;
    const [a, b, c] = this.a.map((o) => o.array as Float32Array);
    a[i] = x0; a[i + 1] = y0; a[i + 2] = z0; a[i + 3] = this.now + delay;
    b[i] = x1; b[i + 1] = y1; b[i + 2] = z1; b[i + 3] = life;
    c[i] = width; c[i + 1] = amp; c[i + 2] = Math.random(); c[i + 3] = light;
    this.until = Math.max(this.until, this.now + delay + life);
    this.dirty = true;
  }

  clear(): void { for (let i = 0; i < this.capacity; i++) this.a[0].array[i * 4 + 3] = 1e6; this.until = -1; this.dirty = true; }

  flush(force: boolean): void {
    if (this.dirty) { for (const o of this.a) o.needsUpdate = true; this.dirty = false; }
    this.mesh.visible = force || this.now < this.until + 0.05;
  }
}

export class Marks {
  readonly mesh: THREE.Mesh;
  private readonly a0: THREE.InstancedBufferAttribute;
  private readonly a1: THREE.InstancedBufferAttribute;
  private readonly g: THREE.InstancedBufferGeometry;
  private n = 0;

  constructor(private readonly capacity: number) {
    const g = new THREE.InstancedBufferGeometry();
    // a disc seen from above, finely cut so it may be a fan: x = angle −1…1, y = radius 0…1
    const seg = 40, pos: number[] = [], idx: number[] = [];
    for (let i = 0; i <= seg; i++) for (const r of [0, 1]) pos.push((i / seg) * 2 - 1, r, 0);
    for (let i = 0; i < seg; i++) { const k = i * 2; idx.push(k, k + 1, k + 3); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    this.g = g;
    this.a0 = instAttr(g, 'mA', 4, capacity, true); // centre xyz, radius
    this.a1 = instAttr(g, 'mB', 4, capacity, true); // progress 0…1, yaw, half angle, kind (0 lightning, 1 claw)
    g.instanceCount = 0;
    const A: N = attribute('mA', 'vec4'), B: N = attribute('mB', 'vec4'), p: N = attribute('position', 'vec3');
    const ang: N = B.y.add(p.x.mul(B.z));
    const q: N = vec3(ang.sin().mul(p.y), 0, ang.cos().mul(p.y)); // unit disc
    const m = glowMaterial();
    m.positionNode = A.xyz.add(q.mul(A.w));
    m.polygonOffset = true; m.polygonOffsetFactor = -4; m.polygonOffsetUnits = -4;
    const flat: N = q.xz.toVarying(), r: N = flat.length();
    const kind: N = B.w.toVarying(), prog: N = B.x.toVarying(), half: N = B.z.toVarying();
    // the angle inside the fan, from the interpolated disc position (exact at every pixel)
    const edge: N = smoothstep(0.86, 0.93, r).mul(float(1).sub(smoothstep(0.975, 1, r)));
    const fill: N = float(1).sub(smoothstep(prog.sub(0.05), prog, r));
    const spokes: N = smoothstep(0.55, 0.95, sin(atan(flat.x, flat.y).mul(6).add(r.mul(9)).sub(uTime.mul(3)))).mul(0.12);
    const soft: N = smoothstep(0, 0.12, prog);
    const k: N = max(edge.mul(0.95), fill.mul(0.34).add(0.13).add(spokes)).mul(soft).mul(step(0, half));
    const rgb: N = mix(vec3(1.7, 1.15, 0.12), vec3(1.7, 0.22, 0.12), kind);
    m.colorNode = rgb.mul(k);
    m.opacityNode = k.mul(0.7);
    this.mesh = fxMesh(g, m, 'fx-zmarks', 39);
    this.mesh.visible = false;
  }

  begin(): void { this.n = 0; }

  /** A circle (`half` = π) or a fan toward `yaw`; `progress` 0…1 fills it from the centre. */
  add(x: number, y: number, z: number, radius: number, progress: number, claw = false, yaw = 0, half = Math.PI): void {
    if (this.n >= this.capacity) return;
    const i = this.n++ * 4, a = this.a0.array as Float32Array, b = this.a1.array as Float32Array;
    a[i] = x; a[i + 1] = y + 0.09; a[i + 2] = z; a[i + 3] = radius;
    b[i] = progress; b[i + 1] = yaw; b[i + 2] = half; b[i + 3] = claw ? 1 : 0;
  }

  flush(): void {
    this.g.instanceCount = this.n;
    if (this.n > 0) { this.a0.needsUpdate = true; this.a1.needsUpdate = true; }
    this.mesh.visible = this.n > 0;
  }
}
