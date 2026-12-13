/**
 * The 12 crystals: faceted gems (cyan shell, magenta heart, fresnel rim, sun glints) with three little shards
 * orbiting each one, an armillary of two turning rings around the airborne ones ("fly through me"), plus the
 * shared auras (halo, distant light pillar, magic circle on the ground). Bobbing, turning and the pickup
 * punch are all computed in the vertex shader: 2 draw calls here + 3 shared ones.
 */
import * as THREE from 'three/webgpu';
import { attribute, cos, dot, float, mix, normalize, normalWorld, positionGeometry, positionWorld, pow, reflect, sin, smoothstep, step, vec3 } from './tsl';
import type { GameContext } from '../core/types';
import type { Circles, Glows, Pillars } from './auras';
import { camPos, FAR_FUTURE, fxMesh, instAttr, PAL, rotY, uDusk, uSun, uTime, type N } from './shared';

const GEM_SCALE = 1;
const HALO_RADIUS = 2.05;

interface Item {
  id: string;
  airborne: boolean;
  pos: THREE.Vector3;
  taken: boolean;
  glow: number;
  pillar: number;
  circle: number;
}

/** Non-indexed faceted geometry: `position` is relative to the centre of its part, `aOrb` = orbit radius, orbit phase, orbit height, facet random. */
function buildGemGeometry(): THREE.InstancedBufferGeometry {
  const pos: number[] = [], orb: number[] = [];
  let facet = 0;
  const tri = (a: number[], b: number[], c: number[], o: readonly [number, number, number]) => {
    // Make every face wind counter-clockwise seen from outside (the parts are convex around their centre).
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const out = nx * (a[0] + b[0] + c[0]) + ny * (a[1] + b[1] + c[1]) + nz * (a[2] + b[2] + c[2]);
    const [p, q, r] = out >= 0 ? [a, b, c] : [a, c, b];
    const rnd = ((Math.sin(++facet * 91.17) * 43758.5453) % 1 + 1) % 1;
    for (const v of [p, q, r]) { pos.push(v[0], v[1], v[2]); orb.push(o[0], o[1], o[2], rnd); }
  };
  /** Two offset rings between two tips: the classic chunky crystal. */
  const crystal = (sides: number, tipTop: number, yA: number, rA: number, yB: number, rB: number, tipBot: number, o: readonly [number, number, number]) => {
    const A: number[][] = [], B: number[][] = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2, b = ((i + 0.5) / sides) * Math.PI * 2;
      A.push([Math.cos(a) * rA, yA, Math.sin(a) * rA]);
      B.push([Math.cos(b) * rB, yB, Math.sin(b) * rB]);
    }
    const top = [0, tipTop, 0], bot = [0, tipBot, 0];
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      tri(top, A[i], A[j], o);
      tri(A[i], B[i], A[j], o);
      tri(A[j], B[i], B[j], o);
      tri(bot, B[j], B[i], o);
    }
  };
  crystal(6, 0.74, 0.2, 0.4, -0.26, 0.3, -0.7, [0, 0, 0]);
  crystal(4, 0.2, 0.03, 0.085, -0.04, 0.07, -0.17, [0.8, 0.0, -0.22]);
  crystal(4, 0.17, 0.03, 0.075, -0.04, 0.06, -0.15, [0.72, 2.3, 0.12]);
  crystal(4, 0.22, 0.03, 0.09, -0.04, 0.075, -0.19, [0.86, 4.3, 0.36]);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('aOrb', new THREE.BufferAttribute(new Float32Array(orb), 4));
  return g;
}

/** Two thin tori (vertical gate + tilted inner ring). `aRing` = ring index, u around the ring, v around the tube. */
function buildHaloGeometry(): THREE.InstancedBufferGeometry {
  const pos: number[] = [], ring: number[] = [], index: number[] = [];
  const add = (radius: number, tube: number, tilt: number, id: number) => {
    const t = new THREE.TorusGeometry(radius, tube, 5, 56);
    t.rotateX(tilt);
    const base = pos.length / 3, p = t.attributes.position, uv = t.attributes.uv;
    for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); ring.push(id, uv.getX(i), uv.getY(i)); }
    const ix = t.index!;
    for (let i = 0; i < ix.count; i++) index.push(base + ix.getX(i));
    t.dispose();
  };
  add(HALO_RADIUS, 0.055, 0, 0);
  add(HALO_RADIUS * 0.78, 0.04, 1.12, 1);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('aRing', new THREE.BufferAttribute(new Float32Array(ring), 3));
  g.setIndex(index);
  return g;
}

export class Crystals {
  readonly items: Item[] = [];
  private gemState: THREE.InstancedBufferAttribute;
  private haloState: THREE.InstancedBufferAttribute | null = null;
  private haloIndex = new Map<number, number>();
  private meshes: THREE.Mesh[] = [];
  private remaining = 0;
  private hideAt = FAR_FUTURE;

  constructor(ctx: GameContext, private glows: Glows, private pillars: Pillars, private circles: Circles) {
    const list = ctx.level.crystals;
    const count = list.length;

    // ------------------------------------------------------------ gems
    const g = buildGemGeometry();
    g.instanceCount = count;
    const centre = instAttr(g, 'aC', 4, count); // centre xyz, phase
    this.gemState = instAttr(g, 'aS', 2, count, true); // collect time, base scale
    list.forEach((c, i) => {
      const phase = (i * 2.399) % (Math.PI * 2);
      centre.setXYZW(i, c.position[0], c.position[1], c.position[2], phase);
      this.gemState.setXY(i, FAR_FUTURE, GEM_SCALE * (c.airborne ? 1.25 : 1));
    });

    const aC: N = attribute('aC', 'vec4'), aS: N = attribute('aS', 'vec2'), orb: N = attribute('aOrb', 'vec4');
    const phase: N = aC.w;
    const k: N = uTime.sub(aS.x).div(0.4).clamp(0, 1); // 0 until collected, then 0 -> 1
    const scale: N = smoothstep(0, 0.22, k).mul(0.85).add(1).mul(float(1).sub(smoothstep(0.3, 1, k))).mul(aS.y);
    const spin: N = uTime.mul(0.85).add(phase).add(k.mul(k).mul(11));
    const isShard: N = step(0.01, orb.x);
    const local: N = rotY(positionGeometry, spin.mul(isShard.mul(1.6).add(1)).add(orb.y.mul(3)));
    const th: N = orb.y.add(uTime.mul(1.25)).add(phase);
    const partCentre: N = vec3(cos(th).mul(orb.x), orb.z.add(sin(uTime.mul(2.1).add(orb.y.mul(5))).mul(0.09).mul(isShard)), sin(th).mul(orb.x)).mul(k.mul(2.2).add(1));
    const bob: N = sin(uTime.mul(1.6).add(phase.mul(3))).mul(0.14);
    const gem = new THREE.MeshBasicNodeMaterial();
    (gem as any).flatShading = true; // facet normals from screen-space derivatives (no normal attribute needed)
    gem.fog = false;
    gem.positionNode = aC.xyz.add(vec3(0, bob, 0)).add(partCentre.add(local).mul(scale));

    // Shading. Smooth pseudo-normal (direction from the heart) vs. the flat facet normal gives the depth of a cut gem:
    // facets that face the eye show the magenta heart, glancing facets turn to a bright cyan rim.
    const nSmooth: N = normalize(local.mul(vec3(1, 0.55, 1))).toVarying();
    const view: N = normalize(camPos.sub(positionWorld));
    const nFlat: N = normalWorld;
    const ndv: N = dot(nFlat, view).clamp(0, 1);
    const fresnel: N = pow(float(1).sub(ndv), 3);
    const heart: N = pow(dot(normalize(mix(nSmooth, nFlat, 0.3)), view).clamp(0, 1), 3.6);
    const sky: N = nFlat.y.mul(0.5).add(0.5);
    // Deep sapphire in the facets that look down, bright cyan in those that catch the sky; every facet a little different.
    const body: N = mix(vec3(0.0, 0.1, 0.46), vec3(0.0, 0.5, 0.95), sky.mul(0.62).add(orb.w.mul(0.42)).clamp(0, 1));
    const refl: N = reflect(view.negate(), nFlat);
    const glint: N = pow(dot(refl, uSun).clamp(0, 1), 9).add(pow(dot(refl, normalize(vec3(-0.35, 0.8, 0.45))).clamp(0, 1), 12).mul(0.5));
    // A band of light that keeps sweeping up through the stone: facets flash one after the other.
    const sweep: N = pow(sin(local.y.mul(2.6).sub(uTime.mul(1.7)).add(phase).add(orb.w.mul(1.2))).mul(0.5).add(0.5), 10);
    const lit: N = mix(body, vec3(1.2, 0.02, 0.66), heart.mul(float(1).sub(isShard.mul(0.55))))
      .add(vec3(0.15, 1.3, 2.1).mul(fresnel.mul(1.25)))
      .add(vec3(0.5, 0.9, 1.0).mul(glint))
      .add(vec3(0.35, 1.0, 1.25).mul(sweep.mul(0.5)));
    gem.colorNode = lit.mul(uDusk.mul(0.25).add(1));
    this.meshes.push(fxMesh(g, gem, 'crystals'));

    // ------------------------------------------------------------ armillary rings around airborne crystals
    const air = list.map((c, i) => (c.airborne ? i : -1)).filter((i) => i >= 0);
    if (air.length) {
      const hg = buildHaloGeometry();
      hg.instanceCount = air.length;
      const hc = instAttr(hg, 'aC', 4, air.length);
      this.haloState = instAttr(hg, 'aS', 1, air.length, true);
      air.forEach((ci, hi) => {
        const c = list[ci];
        hc.setXYZW(hi, c.position[0], c.position[1], c.position[2], (ci * 2.399) % (Math.PI * 2));
        this.haloState!.setX(hi, FAR_FUTURE);
        this.haloIndex.set(ci, hi);
      });
      const hC: N = attribute('aC', 'vec4'), hS: N = attribute('aS', 'float'), ring: N = attribute('aRing', 'vec3');
      const hk: N = uTime.sub(hS).div(0.5).clamp(0, 1);
      const hScale: N = smoothstep(0, 0.3, hk).mul(0.7).add(1).mul(float(1).sub(smoothstep(0.35, 1, hk)));
      const dir: N = mix(float(1), float(-1.55), ring.x);
      const hLocal: N = rotY(positionGeometry, hC.w.add(uTime.mul(0.42).mul(dir)).add(hk.mul(hk).mul(9)));
      const hBob: N = sin(uTime.mul(1.6).add(hC.w.mul(3))).mul(0.14);
      const halo = new THREE.MeshBasicNodeMaterial();
      halo.fog = false;
      halo.positionNode = hC.xyz.add(vec3(0, hBob, 0)).add(hLocal.mul(hScale));
      // A comet of light chases around each ring; the tube gets a little roundness from v.
      const comet: N = pow(ring.y.mul(2).add(uTime.mul(0.35).mul(dir)).fract(), 6);
      const round: N = cos(ring.z.mul(Math.PI * 2)).mul(0.22).add(0.78);
      const base: N = mix(vec3(...PAL.gold), vec3(...PAL.turquoise), ring.x);
      const hot: N = mix(vec3(...PAL.goldHot), vec3(...PAL.cyanHot), ring.x);
      halo.colorNode = base.mul(round).mul(0.85).add(hot.mul(comet).mul(1.1)).mul(uDusk.mul(0.45).add(1));
      this.meshes.push(fxMesh(hg, halo, 'crystal-halos'));
    }

    ctx.scene.add(...this.meshes);
    this.remaining = count;

    // ------------------------------------------------------------ auras
    list.forEach((c, i) => {
      const [x, y, z] = c.position;
      const phase = (i * 2.399) % (Math.PI * 2);
      const glow = this.glows.add(x, y, z, c.airborne ? 4.4 : 3.3, PAL.cyan, { phase, bob: 0.14 });
      const pillar = this.pillars.add(x, y - 0.2, z, c.airborne ? 46 : 62, 1.5, [0.12, 1.1, 1.7], { nearStart: 14, nearEnd: 52 });
      // Ground crystals get their circle in settle(), once the collision world can tell where the ground is.
      const circle = c.airborne ? -1 : this.circles.add(x, y - 1.24, z, 1.25, [0, 1, 0], [0.0, 0.7, 1.15], [1.35, 0.04, 0.75], 12, i * 0.37);
      this.items.push({ id: c.id, airborne: c.airborne, pos: new THREE.Vector3(x, y, z), taken: false, glow, pillar, circle });
    });
  }

  /** After collision.build(): lay each ground circle on whatever is really under its crystal (plaza, bridge planks, tower top). */
  settle(ctx: GameContext): void {
    const origin = new THREE.Vector3(), down = new THREE.Vector3(0, -1, 0);
    for (const it of this.items) {
      if (it.circle < 0) continue;
      const hit = ctx.collision.raycast(origin.copy(it.pos), down, 4);
      if (hit && hit.normal.y > 0.6) {
        const n = hit.normal;
        this.circles.place(it.circle, hit.point.x + n.x * 0.07, hit.point.y + n.y * 0.07, hit.point.z + n.z * 0.07, [n.x, n.y, n.z]);
      }
    }
  }

  /** Once per frame: stop drawing the gems when every one of them is gone. */
  update(now: number): void {
    if (now >= this.hideAt) { for (const m of this.meshes) m.visible = false; this.hideAt = FAR_FUTURE; }
  }

  /** Start the pickup animation of crystal `i` at time `now`. */
  collect(i: number, now: number): void {
    const it = this.items[i];
    if (it.taken) return;
    it.taken = true;
    if (--this.remaining === 0) this.hideAt = now + 1.2; // nothing left to draw once the last pickup animation is over
    this.gemState.setX(i, now);
    this.gemState.needsUpdate = true;
    const hi = this.haloIndex.get(i);
    if (hi !== undefined && this.haloState) { this.haloState.setX(hi, now); this.haloState.needsUpdate = true; }
    this.glows.setEnd(it.glow, now);
    this.pillars.setEnd(it.pillar, now);
    if (it.circle >= 0) this.circles.setEnd(it.circle, now);
  }
}
