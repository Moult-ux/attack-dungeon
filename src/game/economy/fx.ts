/**
 * Treasure FX: ONE draw call of instanced quads for everything around the chests that is not a coin.
 *   kind 0  glint      a four-point gold star flashing for 0.5 s every 4–7 s (twice as often at dusk), with a minimum
 *                      size on screen so it still reads at 100 m; royal chests alternate gold and turquoise
 *   kind 1  halo       a soft gold glow that fades in with timeOfDay (weaker than any crystal signal: no pillar)
 *   kind 2  shadow     a soft contact blob under each ground chest (nothing new casts real shadows)
 *   kind 3  rays       the fan of light that bursts out of an opening chest
 *   kind 4  confetti   red and cream paper from a popped balloon (pooled, stateless: drag + gravity + flutter)
 * Like the gameplay effects, every quad computes its world position in the vertex shader from per-instance data
 * (start / end times, phase), so attributes are only uploaded when something happens.
 */
import * as THREE from 'three/webgpu';
import { FAR_FUTURE, camPos, camRight, camUp, glowMaterial, uDusk, uTime } from '../shared';
import {
  abs, atan, attribute, cos, exp, float, floor, fract, max, mix, normalize, pow, positionGeometry, sin, smoothstep, step, vec2, vec3, type N,
} from './nodes';

export const FX = { glint: 0, halo: 1, shadow: 2, rays: 3, confetti: 4 } as const;

export class TreasureFx {
  readonly mesh: THREE.Mesh;
  private a0: THREE.InstancedBufferAttribute;
  private a1: THREE.InstancedBufferAttribute;
  private a2: THREE.InstancedBufferAttribute;
  private a3: THREE.InstancedBufferAttribute;
  private n = 0;
  private confettiFirst = -1;
  private confettiCount = 0;
  private confettiCursor = 0;
  private now = 0;
  private dirty = false;

  constructor(private capacity: number, confetti: number) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.instanceCount = 0;
    const attr = (name: string, dynamic: boolean) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
      if (dynamic) a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    };
    this.a0 = attr('aF0', true); // centre xyz, size
    this.a1 = attr('aF1', false); // colour rgb, kind
    this.a2 = attr('aF2', true); // t start, t end, phase, period
    this.a3 = attr('aF3', true); // ground normal / velocity xyz, extra (shadow strength, confetti spin)
    this.mesh = new THREE.Mesh(g, material());
    this.mesh.name = 'treasure-fx';
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.renderOrder = 35;
    this.confettiCount = confetti;
    void this.capacity;
  }

  /** Add a permanent quad; returns its index. Call every `add` before `reserveConfetti`. */
  add(kind: number, x: number, y: number, z: number, size: number, color: readonly [number, number, number], o: { start?: number; end?: number; phase?: number; period?: number; v?: readonly [number, number, number]; extra?: number } = {}): number {
    const i = this.n++;
    if (i >= this.capacity) throw new Error('TreasureFx: capacity exceeded');
    this.a0.setXYZW(i, x, y, z, size);
    this.a1.setXYZW(i, color[0], color[1], color[2], kind);
    this.a2.setXYZW(i, o.start ?? -100, o.end ?? FAR_FUTURE, o.phase ?? 0, o.period ?? 5);
    const v = o.v ?? [0, 1, 0];
    this.a3.setXYZW(i, v[0], v[1], v[2], o.extra ?? 1);
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = this.n;
    this.dirty = true;
    return i;
  }

  /** The confetti pool comes last (drawn on top of the halos). */
  reserveConfetti(): void {
    this.confettiFirst = this.n;
    for (let i = 0; i < this.confettiCount; i++) this.add(FX.confetti, 0, -1000, 0, 0.1, [1, 1, 1], { start: FAR_FUTURE, end: FAR_FUTURE });
  }

  setTimes(i: number, start: number, end: number): void { this.a2.setX(i, start); this.a2.setY(i, end); this.dirty = true; }
  setEnd(i: number, end: number): void { this.a2.setY(i, end); this.dirty = true; }
  moveTo(i: number, x: number, y: number, z: number, nx = 0, ny = 1, nz = 0): void {
    this.a0.setXYZ(i, x, y, z);
    this.a3.setXYZ(i, nx, ny, nz);
    this.dirty = true;
  }

  begin(now: number): void { this.now = now; }

  /** One paper confetto from (x, y, z) with velocity (vx, vy, vz). */
  confetto(x: number, y: number, z: number, vx: number, vy: number, vz: number, color: readonly [number, number, number], delay = 0): void {
    if (this.confettiFirst < 0) return;
    const i = this.confettiFirst + this.confettiCursor;
    this.confettiCursor = (this.confettiCursor + 1) % this.confettiCount;
    const t = this.now + delay;
    this.a0.setXYZW(i, x, y, z, 0.075 + Math.random() * 0.05);
    this.a1.setXYZ(i, color[0], color[1], color[2]);
    this.a2.setXYZW(i, t, t + 2.6 + Math.random() * 1.6, Math.random() * 6.28, 0);
    this.a3.setXYZW(i, vx, vy, vz, 5 + Math.random() * 9);
    this.dirty = true;
  }

  flush(): void {
    if (!this.dirty) return;
    this.dirty = false;
    this.a0.needsUpdate = this.a1.needsUpdate = this.a2.needsUpdate = this.a3.needsUpdate = true;
  }
}

function material(): THREE.MeshBasicNodeMaterial {
  const m = glowMaterial();
  const f0: N = attribute('aF0', 'vec4'), f1: N = attribute('aF1', 'vec4'), f2: N = attribute('aF2', 'vec4'), f3: N = attribute('aF3', 'vec4');
  const q: N = positionGeometry;
  const kind: N = f1.w;
  const is = (k: number): N => step(abs(kind.sub(k)), 0.5);
  const isGlint = is(FX.glint), isHalo = is(FX.halo), isShadow = is(FX.shadow), isRays = is(FX.rays), isConf = is(FX.confetti);
  const age: N = uTime.sub(f2.x);
  const toEnd: N = uTime.sub(f2.y); // > 0 once ended
  const alive: N = step(0, age).mul(step(toEnd, 0.6));
  const ending: N = float(1).sub(smoothstep(0, 0.6, toEnd)); // 1 while alive, fades in 0.6 s after the end
  const phase: N = f2.z, period: N = f2.w;
  const centre: N = f0.xyz;
  const toCam: N = camPos.sub(centre);
  const dist: N = toCam.length();
  const dirCam: N = toCam.div(max(dist, 1e-3));

  // ---- glint: flashes on two interleaved cycles (the second one only at dusk), min size on screen
  const cycA: N = uTime.add(phase).div(period);
  const cycB: N = cycA.add(0.5);
  const flashOf = (c: N): N => {
    const tin: N = fract(c).mul(period);
    return smoothstep(0, 0.07, tin).mul(float(1).sub(smoothstep(0.07, 0.5, tin)));
  };
  const duskK: N = smoothstep(0.35, 0.9, uDusk);
  const flashA: N = flashOf(cycA), flashB: N = flashOf(cycB).mul(duskK);
  const flash: N = max(flashA, flashB);
  const glintSize: N = max(f0.w, dist.mul(0.042)).mul(flash.mul(0.6).add(0.4)).mul(mix(1, 1.25, duskK));
  // royal: odd cycles turquoise
  const alt: N = fract(floor(mix(cycA, cycB, step(flashA, flashB))).mul(0.5)).mul(2).mul(step(0.5, f3.w.sub(1)));
  const glintCol: N = mix(f1.xyz, vec3(0.1, 1.6, 1.5), alt);

  // ---- halo: grows with dusk, never as big as a crystal's
  const haloK: N = smoothstep(0.2, 0.95, uDusk).mul(0.42).add(0.04);
  const haloSize: N = f0.w.mul(dist.sub(12).clamp(0, 120).mul(0.012).add(1)).mul(sin(uTime.mul(1.9).add(phase)).mul(0.06).add(1));

  // ---- rays: a fan rising from the chest for ~1.3 s
  const rayK: N = smoothstep(0, 0.08, age).mul(float(1).sub(smoothstep(0.25, 1.4, age)));

  // ---- camera-facing (glint, halo) — pulled 0.5 m toward the camera so the chest does not hide its own glint
  const billSize: N = mix(haloSize, glintSize, isGlint).mul(alive);
  // the glint comes 0.55 m toward the camera (the chest must not hide its own glint); an airborne halo goes 0.7 m
  // behind the chest, so the chest stays crisp in front of its glow
  const bill: N = centre.add(dirCam.mul(mix(-0.7, 0.55, isGlint))).add(camRight.mul(q.x).add(camUp.mul(q.y)).mul(billSize.mul(0.5)));
  // ---- rays: vertical quad turning around Y to face the camera
  const flat: N = vec2(toCam.x, toCam.z);
  const side: N = vec3(toCam.z, 0, toCam.x.negate()).div(max(flat.length(), 1e-3));
  const v: N = q.y.mul(0.5).add(0.5);
  const rays: N = centre.add(side.mul(q.x).mul(f0.w.mul(0.75)).mul(v.mul(0.8).add(0.35))).add(vec3(0, v.mul(f0.w).mul(rayK.mul(0.4).add(0.6)), 0)).add(dirCam.mul(0.3));
  // ---- shadow: lies on the ground (normal in aF3)
  const nrm: N = normalize(f3.xyz);
  const ref: N = mix(vec3(1, 0, 0), vec3(0, 0, 1), step(0.9, abs(nrm.x)));
  const t1: N = normalize(ref.sub(nrm.mul(ref.dot(nrm))));
  const t2: N = nrm.cross(t1);
  const shadow: N = centre.add(nrm.mul(0.03)).add(t1.mul(q.x).add(t2.mul(q.y)).mul(f0.w));
  // ---- confetti: closed-form drag + gravity, fluttering
  const k = 2.2, G = 4.5;
  const ct: N = age.clamp(0, 10);
  const e: N = float(1).sub(exp(ct.mul(-k))).div(k);
  const term: N = vec3(0, -G / k, 0);
  const cPos: N = centre.add(f3.xyz.sub(term).mul(e)).add(term.mul(ct))
    .add(vec3(sin(ct.mul(3.1).add(phase)), 0, cos(ct.mul(2.7).add(phase))).mul(0.25).mul(smoothstep(0.2, 1.2, ct)));
  const spin: N = ct.mul(f3.w).add(phase);
  const ca: N = cos(spin), sa: N = sin(spin);
  // the paper turns around a tilted axis: its width shrinks and grows (flutter)
  const cAlive: N = step(0, age).mul(step(uTime, f2.y));
  const cRight: N = camRight.mul(ca).add(camUp.mul(sa)).mul(abs(cos(spin.mul(0.7).add(phase))).mul(0.85).add(0.15));
  const cUp: N = camUp.mul(ca).sub(camRight.mul(sa));
  const conf: N = cPos.add(cRight.mul(q.x).add(cUp.mul(q.y.mul(0.6))).mul(f0.w.mul(cAlive)));

  // ---- halo of a ground chest: a pool of warm light on the ground around it (aF3.w = 1), size grows a little at dusk
  const pool: N = centre.add(nrm.mul(0.035)).add(t1.mul(q.x).add(t2.mul(q.y)).mul(f0.w.mul(alive).mul(uDusk.mul(0.25).add(0.9))));
  const groundHalo: N = step(0.5, f3.w).mul(isHalo);
  const airHalo: N = isHalo.sub(groundHalo);
  m.positionNode = bill.mul(isGlint.add(airHalo)).add(pool.mul(groundHalo)).add(rays.mul(isRays)).add(shadow.mul(isShadow)).add(conf.mul(isConf));

  // ------------------------------------------------------------ fragment
  const r2: N = q.x.mul(q.x).add(q.y.mul(q.y));
  const edge: N = float(1).sub(r2.min(1));
  const ang: N = uTime.mul(0.3).add(phase);
  const rx: N = q.x.mul(cos(ang)).add(q.y.mul(sin(ang))), ry: N = q.y.mul(cos(ang)).sub(q.x.mul(sin(ang)));
  const star: N = exp(ry.abs().mul(-26)).mul(exp(rx.abs().mul(-2.6))).add(exp(rx.abs().mul(-26)).mul(exp(ry.abs().mul(-2.6)))).mul(edge).mul(edge);
  const small: N = exp(abs(rx.add(ry)).mul(-40)).mul(exp(abs(rx.sub(ry)).mul(-6))).add(exp(abs(rx.sub(ry)).mul(-40)).mul(exp(abs(rx.add(ry)).mul(-6)))).mul(edge).mul(0.35);
  const core: N = exp(r2.mul(-30));
  const glintL: N = star.add(small).add(core.mul(0.8)).mul(flash).mul(mix(1.2, 2.0, duskK)).mul(ending);
  const haloL: N = exp(r2.mul(mix(-4.5, -2.6, groundHalo))).sub(mix(0.011, 0.074, groundHalo)).max(0).mul(haloK).mul(mix(1, 0.9, groundHalo)).mul(ending);
  const shadowA: N = exp(r2.mul(-3.4)).sub(0.033).max(0).mul(0.62).mul(f3.w);
  // rays: angular stripes from the chest's mouth, brighter at the bottom
  const ra: N = atan(q.x, v.add(0.35));
  const stripes: N = pow(abs(sin(ra.mul(6.5).add(phase).add(uTime.mul(0.6)))), 3).mul(0.75).add(0.25);
  const raysL: N = stripes.mul(pow(float(1).sub(v), 1.4)).mul(exp(q.x.mul(q.x).mul(-2.2))).mul(rayK);
  // confetti: paper lit by the sky, a glint when it faces the camera
  const flutterLit: N = abs(cos(spin.mul(0.7).add(phase))).mul(0.4).add(0.6);
  const confFade: N = float(1).sub(smoothstep(0.7, 1, age.div(max(f2.y.sub(f2.x), 0.1))));
  const confCol: N = f1.xyz.mul(flutterLit).mul(mix(1, 0.6, uDusk));

  const colour: N = glintCol.mul(glintL).mul(isGlint)
    .add(f1.xyz.mul(haloL).mul(isHalo))
    .add(f1.xyz.mul(raysL).mul(isRays))
    .add(confCol.mul(confFade).mul(isConf));
  const opacity: N = glintL.mul(0.08).mul(isGlint)
    .add(haloL.mul(0.1).mul(isHalo))
    .add(shadowA.mul(isShadow))
    .add(raysL.mul(0.05).mul(isRays))
    .add(confFade.mul(isConf));
  m.colorNode = colour;
  m.opacityNode = opacity.min(1);
  return m;
}
