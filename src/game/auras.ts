/**
 * Three small instanced "aura" primitives shared by crystals, updrafts and the finale — one draw call each:
 *  - Glows:   camera-facing soft halos with a slow four-point star (crystals, belfry beacon)
 *  - Pillars: vertical shafts of light that always face the camera around Y (crystals from afar, updraft columns, finale beam)
 *  - Circles: magic circles drawn on the ground (under crystals, at the foot of updrafts)
 * Each instance has a start and an end time, so appearing / vanishing is animated in the shader with no CPU work.
 */
import * as THREE from 'three/webgpu';
import { atan, attribute, cos, cross, exp, float, floor, fwidth, max, mix, normalize, positionGeometry, sin, smoothstep, step, vec2, vec3 } from './tsl';
import { camPos, camRight, camUp, FAR_FUTURE, fxMesh, glowMaterial, hash1, instAttr, quadGeometry, uDusk, uTime, type N, type RGB } from './shared';

const TAU = Math.PI * 2;

// ================================================================ glows
export class Glows {
  readonly mesh: THREE.Mesh;
  private g0: THREE.InstancedBufferAttribute;
  private g1: THREE.InstancedBufferAttribute;
  private g2: THREE.InstancedBufferAttribute;
  private n = 0;

  constructor(private capacity: number) {
    const g = quadGeometry();
    g.instanceCount = 0;
    this.g0 = instAttr(g, 'aG0', 4, capacity); // centre xyz, size (m)
    this.g1 = instAttr(g, 'aG1', 4, capacity); // colour rgb, phase
    this.g2 = instAttr(g, 'aG2', 4, capacity, true); // t start, t end, bob amplitude, grows with distance (0/1)
    const a0: N = attribute('aG0', 'vec4'), a1: N = attribute('aG1', 'vec4'), a2: N = attribute('aG2', 'vec4');
    const q: N = positionGeometry;

    const phase: N = a1.w;
    const centre: N = a0.xyz.add(vec3(0, sin(uTime.mul(1.6).add(phase.mul(3))).mul(a2.z), 0));
    const toCam: N = camPos.sub(centre);
    const dist: N = toCam.length();
    const appear: N = smoothstep(0, 0.6, uTime.sub(a2.x));
    const k: N = uTime.sub(a2.y).div(0.45).clamp(0, 1); // 0 while alive, 0 -> 1 during the vanish flash
    const size: N = a0.w
      .mul(dist.sub(14).clamp(0, 170).mul(0.02).mul(a2.w).add(1))
      .mul(sin(uTime.mul(2.3).add(phase)).mul(0.07).add(1))
      .mul(appear).mul(k.mul(2.4).add(1)).mul(step(k, 0.999));
    // The quad passes through the centre of what it surrounds: a convex gem hides the middle of its own halo,
    // so the silhouette stays crisp and saturated instead of being washed out by additive light.
    const m = glowMaterial();
    m.positionNode = centre.add(camRight.mul(q.x).add(camUp.mul(q.y)).mul(size.mul(0.5)));

    const r2: N = q.x.mul(q.x).add(q.y.mul(q.y));
    const halo: N = exp(r2.mul(-5.5)).sub(0.0041).max(0);
    const core: N = exp(r2.mul(-34));
    const ang: N = uTime.mul(0.22).add(phase);
    const rx: N = q.x.mul(cos(ang)).add(q.y.mul(sin(ang))), ry: N = q.y.mul(cos(ang)).sub(q.x.mul(sin(ang)));
    const edge: N = float(1).sub(r2.min(1)); // forces the star to zero at the quad border
    const star: N = exp(ry.abs().mul(-30)).mul(exp(rx.abs().mul(-3))).add(exp(rx.abs().mul(-30)).mul(exp(ry.abs().mul(-3)))).mul(edge).mul(edge);
    const life: N = appear.mul(float(1).sub(k)).mul(float(1).sub(k)).toVarying();
    const boost: N = uDusk.mul(0.45).add(0.8);
    m.colorNode = a1.xyz.mul(halo.mul(0.42).add(star.mul(0.4)).add(core.mul(0.5))).mul(life).mul(boost);
    m.opacityNode = halo.mul(0.12).mul(life);

    this.mesh = fxMesh(g, m, 'fx-glows', 30);
  }

  add(x: number, y: number, z: number, size: number, color: RGB, opts: { phase?: number; start?: number; bob?: number; grow?: boolean } = {}): number {
    const i = this.n++;
    if (i >= this.capacity) throw new Error('Glows: capacity exceeded');
    this.g0.setXYZW(i, x, y, z, size);
    this.g1.setXYZW(i, color[0], color[1], color[2], opts.phase ?? i * 1.7);
    this.g2.setXYZW(i, opts.start ?? -100, FAR_FUTURE, opts.bob ?? 0, opts.grow === false ? 0 : 1);
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = this.n;
    this.g0.needsUpdate = this.g1.needsUpdate = this.g2.needsUpdate = true;
    return i;
  }
  setStart(i: number, t: number): void { this.g2.setX(i, t); this.g2.needsUpdate = true; }
  setEnd(i: number, t: number): void { this.g2.setY(i, t); this.g2.needsUpdate = true; }
}

// ================================================================ pillars
export class Pillars {
  readonly mesh: THREE.Mesh;
  private b0: THREE.InstancedBufferAttribute;
  private b1: THREE.InstancedBufferAttribute;
  private b2: THREE.InstancedBufferAttribute;
  private n = 0;

  constructor(private capacity: number) {
    const g = quadGeometry();
    g.instanceCount = 0;
    this.b0 = instAttr(g, 'aB0', 4, capacity); // base xyz, height
    this.b1 = instAttr(g, 'aB1', 4, capacity); // colour rgb, width
    this.b2 = instAttr(g, 'aB2', 4, capacity, true); // t start, t end, near-fade start, near-fade end (m)
    const a0: N = attribute('aB0', 'vec4'), a1: N = attribute('aB1', 'vec4'), a2: N = attribute('aB2', 'vec4');
    const q: N = positionGeometry;

    const toCam: N = camPos.sub(a0.xyz);
    const flat: N = vec2(toCam.x, toCam.z);
    const dist: N = flat.length();
    const side: N = vec3(toCam.z, 0, toCam.x.negate()).div(max(dist, 1e-3));
    const appear: N = smoothstep(0, 1.4, uTime.sub(a2.x));
    const k: N = uTime.sub(a2.y).div(0.7).clamp(0, 1);
    const width: N = a1.w.mul(dist.min(320).mul(0.011).add(1)).mul(step(k, 0.999));
    const v: N = q.y.mul(0.5).add(0.5);
    const m = glowMaterial();
    m.positionNode = a0.xyz.add(side.mul(q.x).mul(width.mul(0.5))).add(vec3(0, v.mul(a0.w).mul(appear), 0));

    // Faint when the player is standing next to it, clear from far away.
    // (horizontal distance: a shaft is as much in the way from inside it at mid-height as from its foot)
    const near: N = mix(0.1, 1, smoothstep(a2.z, a2.w, dist)).mul(appear).mul(float(1).sub(k)).toVarying();
    const x2: N = q.x.mul(q.x);
    const body: N = exp(x2.mul(-4.5)).sub(0.0111).max(0);
    const core: N = exp(x2.mul(-26));
    const rise: N = float(1).sub(v).max(0).pow(1.6).mul(smoothstep(0, 0.012, v));
    const shimmer: N = sin(v.mul(a0.w).mul(0.9).sub(uTime.mul(3.2)).add(a0.x)).mul(0.12).add(0.88);
    const light: N = body.mul(0.55).add(core.mul(0.34)).mul(rise).mul(shimmer).mul(near);
    m.colorNode = a1.xyz.mul(light).mul(uDusk.mul(0.15).add(0.85));
    m.opacityNode = light.mul(0.16);

    this.mesh = fxMesh(g, m, 'fx-pillars', 20);
  }

  add(x: number, y: number, z: number, height: number, width: number, color: RGB, opts: { start?: number; nearStart?: number; nearEnd?: number } = {}): number {
    const i = this.n++;
    if (i >= this.capacity) throw new Error('Pillars: capacity exceeded');
    this.b0.setXYZW(i, x, y, z, height);
    this.b1.setXYZW(i, color[0], color[1], color[2], width);
    this.b2.setXYZW(i, opts.start ?? -100, FAR_FUTURE, opts.nearStart ?? -2, opts.nearEnd ?? -1);
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = this.n;
    this.b0.needsUpdate = this.b1.needsUpdate = this.b2.needsUpdate = true;
    return i;
  }
  setStart(i: number, t: number): void { this.b2.setX(i, t); this.b2.needsUpdate = true; }
  setEnd(i: number, t: number): void { this.b2.setY(i, t); this.b2.needsUpdate = true; }
}

// ================================================================ magic circles
export class Circles {
  readonly mesh: THREE.Mesh;
  private r0: THREE.InstancedBufferAttribute;
  private r1: THREE.InstancedBufferAttribute;
  private r2: THREE.InstancedBufferAttribute;
  private r3: THREE.InstancedBufferAttribute;
  private n = 0;

  constructor(private capacity: number) {
    const g = quadGeometry();
    g.instanceCount = 0;
    this.r0 = instAttr(g, 'aR0', 4, capacity); // centre xyz, radius
    this.r1 = instAttr(g, 'aR1', 4, capacity); // ground normal xyz, phase
    this.r2 = instAttr(g, 'aR2', 4, capacity, true); // line colour rgb, t end
    this.r3 = instAttr(g, 'aR3', 4, capacity); // accent colour rgb, rune cells around the band
    const a0: N = attribute('aR0', 'vec4'), a1: N = attribute('aR1', 'vec4'), a2: N = attribute('aR2', 'vec4'), a3: N = attribute('aR3', 'vec4');
    const q: N = positionGeometry;

    const nrm: N = normalize(a1.xyz);
    const tx: N = normalize(cross(nrm, vec3(0, 0, 1)));
    const tz: N = cross(tx, nrm);
    const k: N = uTime.sub(a2.w).div(0.55).clamp(0, 1);
    const radius: N = a0.w.mul(k.mul(1.5).add(1)).mul(step(k, 0.999));
    const m = glowMaterial();
    m.positionNode = a0.xyz.add(tx.mul(q.x).add(tz.mul(q.y)).mul(radius));

    const p: N = vec2(q.x, q.y);
    const r: N = p.length();
    const th: N = atan(p.y, p.x);
    const aa: N = max(fwidth(r), 0.003);
    const band = (c: N, w: number): N => float(1).sub(smoothstep(float(w), aa.add(w), r.sub(c).abs()));
    const phase: N = a1.w;
    // two rims
    const rims: N = band(float(0.95), 0.02).add(band(float(0.75), 0.012));
    // rune band: a ring of little dot-matrix glyphs turning slowly
    const cells: N = a3.w;
    const turn: N = th.div(TAU).add(uTime.mul(0.012)).add(phase);
    const cu: N = turn.mul(cells).fract(), ci: N = floor(turn.mul(cells));
    const cv: N = r.sub(0.785).div(0.135);
    const gx: N = floor(cu.mul(3)), gy: N = floor(cv.mul(3));
    const on: N = step(0.42, hash1(ci.mul(7.31).add(gx.mul(3.17)).add(gy.mul(1.73)).add(floor(phase.mul(17)))));
    const bx: N = cu.mul(3).fract(), by: N = cv.mul(3).fract();
    const block: N = smoothstep(0.08, 0.2, bx).mul(smoothstep(0.92, 0.8, bx)).mul(smoothstep(0.08, 0.2, by)).mul(smoothstep(0.92, 0.8, by));
    const inBand: N = step(0, cv).mul(step(cv, 1)).mul(step(0.12, cu)).mul(step(cu, 0.88));
    const detail: N = float(1).sub(smoothstep(0.012, 0.035, aa)); // glyphs melt into a soft band far away
    const glyphs: N = on.mul(block).mul(inBand).mul(detail).add(inBand.mul(float(1).sub(detail)).mul(0.3));
    // hexagram: two triangles, slowly turning the other way
    const poly = (nSides: number, rot: N, size: number): N => {
      const seg = TAU / nSides;
      const a: N = th.add(rot).div(seg).fract().mul(seg).sub(seg / 2);
      return band(float(size * Math.cos(Math.PI / nSides)).div(cos(a)), 0.011);
    };
    const spin: N = uTime.mul(-0.14).add(phase.mul(3));
    const star: N = poly(3, spin, 0.75).add(poly(3, spin.add(Math.PI), 0.75)).min(1).mul(step(r, 0.75));
    const inner: N = poly(6, uTime.mul(0.2), 0.4);
    // breathing centre + a ripple running outward
    const pr: N = uTime.mul(0.4).add(phase).fract();
    const ripple: N = band(pr.mul(0.72), 0.035).mul(float(1).sub(pr));
    const centre: N = exp(r.mul(r).mul(-7)).mul(sin(uTime.mul(2).add(phase.mul(9))).mul(0.12).add(0.3));
    const fill: N = float(1).sub(smoothstep(0.7, 0.96, r)).mul(0.07);

    const life: N = float(1).sub(k).mul(float(1).sub(k)).toVarying();
    const lines: N = rims.add(star.mul(0.8)).add(inner.mul(0.6)).min(1.2);
    const accent: N = glyphs.mul(0.95).add(ripple.mul(0.8));
    const boost: N = uDusk.mul(0.6).add(0.85);
    m.colorNode = a2.xyz.mul(lines.add(centre).add(fill)).add(a3.xyz.mul(accent)).mul(life).mul(boost);
    // Lines partly hide the ground so they stay readable on sunlit cobbles and grass.
    m.opacityNode = lines.mul(0.85).add(accent.mul(0.85)).add(centre.mul(0.5)).add(fill).min(0.9).mul(life);
    m.polygonOffset = true;
    m.polygonOffsetFactor = -2;
    m.polygonOffsetUnits = -2;

    this.mesh = fxMesh(g, m, 'fx-circles', 10);
  }

  add(x: number, y: number, z: number, radius: number, normal: readonly [number, number, number], line: RGB, accent: RGB, cells: number, phase = 0): number {
    const i = this.n++;
    if (i >= this.capacity) throw new Error('Circles: capacity exceeded');
    this.r0.setXYZW(i, x, y, z, radius);
    this.r1.setXYZW(i, normal[0], normal[1], normal[2], phase);
    this.r2.setXYZW(i, line[0], line[1], line[2], FAR_FUTURE);
    this.r3.setXYZW(i, accent[0], accent[1], accent[2], cells);
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = this.n;
    this.r0.needsUpdate = this.r1.needsUpdate = this.r2.needsUpdate = this.r3.needsUpdate = true;
    return i;
  }
  /** Move / re-orient a circle (used once the ground under a crystal is known). */
  place(i: number, x: number, y: number, z: number, normal: readonly [number, number, number]): void {
    this.r0.setXYZ(i, x, y, z);
    this.r1.setXYZ(i, normal[0], normal[1], normal[2]);
    this.r0.needsUpdate = this.r1.needsUpdate = true;
  }
  setEnd(i: number, t: number): void { this.r2.setW(i, t); this.r2.needsUpdate = true; }
}
