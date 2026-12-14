/**
 * Gold coins: ONE instanced draw call for the loose coins hanging on the three trails and the coins of every
 * fountain. The first `loose` instances are the loose coins (they spin and bob in the shader, nothing uploaded);
 * the others are a pool of flying coins animated on the CPU (a few dozen matrices' worth of floats per frame, only
 * while coins fly): a spout in a cone, a bounce or two on the ground, then the magnet that curves each coin into the
 * hero wherever he has run or flown to. `instanceCount` follows the highest live slot, so idle slots cost nothing.
 *
 * The coin is unlit on purpose (like the crystals): warm gold lit by the sun direction, a sky term, a sharp sun glint,
 * a fresnel rim and a stamped star, a little brighter at dusk — it reads as gold in every light.
 */
import * as THREE from 'three/webgpu';
import { uDusk, uSun, uTime } from '../shared';
import { buildCoinGeometry } from './geometry';
import {
  abs, atan, attribute, band, cameraPosition, cos, dot, float, mix, normalize, normalGeometry, positionGeometry, positionWorld, pow,
  reflect, rotY, sin, smoothstep, step, vec2, vec3, type N,
} from './nodes';

/** Radius of a loose coin and of a fountain coin (m). */
export const LOOSE_SIZE = 0.3;
export const FLY_SIZE = 0.13;
const G = 20;
const BOUNCE = 0.42;
/** Free flight before the magnet takes a fountain coin (ground chest / balloon), seconds. */
const FREE_GROUND = 1.15;
const FREE_AIR = 0.42;
const MAGNET = 0.38;

export interface CoinArrival {
  /** Coins arrived this frame that were counted in `economy.inFlight`. */
  counted: number;
  /** All coins arrived this frame (counted or not). */
  total: number;
}

export class Coins {
  readonly mesh: THREE.Mesh;
  readonly capacity: number;
  readonly loose: number;
  private p: THREE.InstancedBufferAttribute; // x, y, z, scale
  private r: THREE.InstancedBufferAttribute; // yaw, tilt, spin rate, spin phase
  // flight state, one entry per slot (loose slots too: a taken loose coin flies)
  private active: Uint8Array;
  private counted: Uint8Array;
  private born: Float32Array;
  private magnetAt: Float32Array;
  private pos: Float32Array;
  private vel: Float32Array;
  private ground: Float32Array;
  private from: Float32Array;
  private size: Float32Array;
  private live = 0;
  private top = 0;
  /** Rest position of each loose coin. */
  private home: Float32Array;
  readonly arrival: CoinArrival = { counted: 0, total: 0 };

  constructor(loosePositions: readonly (readonly [number, number, number])[], flying: number) {
    this.loose = loosePositions.length;
    this.capacity = this.loose + flying;
    const n = this.capacity;
    const g = buildCoinGeometry();
    const attr = (name: string) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
      a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    };
    this.p = attr('aK0');
    this.r = attr('aK1');
    this.active = new Uint8Array(n); this.counted = new Uint8Array(n);
    this.born = new Float32Array(n); this.magnetAt = new Float32Array(n);
    this.pos = new Float32Array(n * 3); this.vel = new Float32Array(n * 3); this.from = new Float32Array(n * 3);
    this.ground = new Float32Array(n); this.size = new Float32Array(n);
    this.home = new Float32Array(this.loose * 3);
    loosePositions.forEach((c, i) => {
      this.home.set(c, i * 3);
      this.showLoose(i);
      // loose coins: negative scale = bob in the shader; slow spin, each with its own phase
      this.r.setXYZW(i, 0, 0, 2.4, i * 0.9);
    });
    g.instanceCount = this.top = this.loose;
    this.mesh = new THREE.Mesh(g, material());
    this.mesh.name = 'treasure-coins';
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
  }

  get flying(): number { return this.live; }

  showLoose(i: number): void {
    this.p.setXYZW(i, this.home[i * 3], this.home[i * 3 + 1], this.home[i * 3 + 2], -LOOSE_SIZE);
    this.active[i] = 0;
    this.p.needsUpdate = true;
  }

  hideLoose(i: number): void {
    this.p.setW(i, 0);
    this.active[i] = 0;
    this.p.needsUpdate = true;
  }

  /** Loose coin `i` leans toward the hero (magnet before the touch): `k` 0..1, toward (tx, ty, tz). */
  lean(i: number, k: number, tx: number, ty: number, tz: number): void {
    if (this.active[i]) return;
    const hx = this.home[i * 3], hy = this.home[i * 3 + 1], hz = this.home[i * 3 + 2];
    const s = k * k * 0.45;
    this.p.setXYZ(i, hx + (tx - hx) * s, hy + (ty - hy) * s, hz + (tz - hz) * s);
    this.p.needsUpdate = true;
  }

  /** A taken loose coin flies into the hero at once. */
  takeLoose(i: number, now: number, counted: boolean): void {
    const x = this.p.getX(i), y = this.p.getY(i), z = this.p.getZ(i);
    this.start(i, now, x, y, z, 0, 3, 0, y - 10, LOOSE_SIZE, counted, now);
    this.r.setXYZW(i, 0, 0, 14, i);
    this.r.needsUpdate = true;
  }

  /**
   * A fountain of `count` coins out of a chest's mouth at (x, y, z), facing `yaw`. Coins leave one after the other
   * (`spacing` s), bounce on `groundY` (or never, for a balloon), then home in on the hero.
   * Returns how many could be spawned (the pool may be short when several chests open at once).
   */
  fountain(x: number, y: number, z: number, yaw: number, count: number, spacing: number, groundY: number, airborne: boolean, now: number, counted: boolean): number {
    let made = 0;
    for (let slot = this.loose; slot < this.capacity && made < count; slot++) {
      if (this.active[slot]) continue;
      const delay = made * spacing;
      // a cone, biased toward the front of the chest so the coins fly at the player who opened it
      const a = yaw + (Math.random() - 0.5) * Math.PI * 1.5;
      const h = 0.8 + Math.random() * 1.6;
      const vy = 8.4 + Math.random() * 2.6;
      const free = (airborne ? FREE_AIR : FREE_GROUND) + Math.random() * 0.22;
      this.start(slot, now + delay, x, y, z, Math.sin(a) * h, vy, Math.cos(a) * h, airborne ? -1e9 : groundY, FLY_SIZE * (0.9 + Math.random() * 0.2), counted, now + delay + free);
      this.r.setXYZW(slot, Math.random() * 6.28, (Math.random() - 0.5) * 1.6, 9 + Math.random() * 7, Math.random() * 6.28);
      made++;
    }
    this.r.needsUpdate = true;
    return made;
  }

  private start(i: number, born: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, ground: number, size: number, counted: boolean, magnetAt: number): void {
    if (!this.active[i]) this.live++;
    this.active[i] = 1;
    this.counted[i] = counted ? 1 : 0;
    this.born[i] = born; this.magnetAt[i] = magnetAt;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.ground[i] = ground; this.size[i] = size;
    if (i + 1 > this.top) this.top = i + 1;
    this.p.setW(i, 0);
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = this.top;
  }

  /** Forget the « counted » flag of every flying coin (the purse was reset under them). */
  uncountAll(): number {
    let n = 0;
    for (let i = 0; i < this.capacity; i++) if (this.active[i] && this.counted[i]) { this.counted[i] = 0; n++; }
    return n;
  }

  /** Coins still flying that are counted in `inFlight`. */
  countedInFlight(): number {
    let n = 0;
    for (let i = 0; i < this.capacity; i++) if (this.active[i] && this.counted[i]) n++;
    return n;
  }

  /**
   * Move every flying coin; (tx, ty, tz) = the hero's chest. Fills `arrival` with the coins that reached him this
   * frame and `onArrive(x, y, z)` is called for each (sparks).
   */
  update(dt: number, now: number, tx: number, ty: number, tz: number, onArrive: (x: number, y: number, z: number) => void): CoinArrival {
    const out = this.arrival;
    out.counted = 0; out.total = 0;
    if (this.live === 0) return out;
    const P = this.p.array as Float32Array;
    const step = Math.min(dt, 0.05);
    let top = this.loose;
    for (let i = 0; i < this.capacity; i++) {
      if (!this.active[i]) continue;
      const j = i * 3;
      if (now < this.born[i]) { P[i * 4 + 3] = 0; top = i + 1; continue; }
      if (now < this.magnetAt[i]) {
        // free flight: gravity, a bounce or two on the ground, a little drag
        const v = this.vel, p = this.pos;
        v[j + 1] -= G * step;
        p[j] += v[j] * step; p[j + 1] += v[j + 1] * step; p[j + 2] += v[j + 2] * step;
        if (p[j + 1] < this.ground[i] && v[j + 1] < 0) {
          p[j + 1] = this.ground[i];
          v[j + 1] = -v[j + 1] * BOUNCE; v[j] *= 0.55; v[j + 2] *= 0.55;
          if (v[j + 1] < 0.6) v[j + 1] = 0;
        }
        this.from[j] = p[j]; this.from[j + 1] = p[j + 1]; this.from[j + 2] = p[j + 2];
        const pop = Math.min(1, (now - this.born[i]) / 0.08);
        P[i * 4] = p[j]; P[i * 4 + 1] = p[j + 1] + this.size[i] * 0.9; P[i * 4 + 2] = p[j + 2]; P[i * 4 + 3] = this.size[i] * pop;
      } else {
        // magnet: ease-in toward the hero's chest, with a little lift so the coins curve in
        const k = Math.min(1, (now - this.magnetAt[i]) / MAGNET);
        const e = k * k;
        const lift = Math.sin(Math.PI * k) * 0.9 * (1 - k);
        const fx = this.from[j], fy = this.from[j + 1], fz = this.from[j + 2];
        P[i * 4] = fx + (tx - fx) * e;
        P[i * 4 + 1] = fy + (ty - fy) * e + lift;
        P[i * 4 + 2] = fz + (tz - fz) * e;
        P[i * 4 + 3] = this.size[i] * (1 - 0.45 * smooth(0.6, 1, k));
        if (k >= 1) {
          this.active[i] = 0;
          this.live--;
          P[i * 4 + 3] = 0;
          out.total++;
          if (this.counted[i]) out.counted++;
          onArrive(tx, ty, tz);
          continue;
        }
      }
      top = i + 1;
    }
    this.p.needsUpdate = true;
    if (top !== this.top) { this.top = top; (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = top; }
    return out;
  }
}

const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function material(): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial();
  m.name = 'treasure-coin';
  m.fog = false;
  const k0: N = attribute('aK0', 'vec4'), k1: N = attribute('aK1', 'vec4');
  const pL: N = positionGeometry, nL: N = normalGeometry;
  const size: N = abs(k0.w);
  const loose: N = step(k0.w, -1e-4);
  const bob: N = sin(uTime.mul(2.1).add(k1.w)).mul(0.12).mul(loose);
  const spin: N = uTime.mul(k1.z).add(k1.w);
  // spin around the coin's own vertical axis (a classic spinning coin), then tilt, then yaw
  const rot = (v: N): N => {
    const s1: N = rotY(v, spin);
    const c = cos(k1.y), s = sin(k1.y);
    const t: N = vec3(s1.x, s1.y.mul(c).sub(s1.z.mul(s)), s1.y.mul(s).add(s1.z.mul(c)));
    return rotY(t, k1.x);
  };
  m.positionNode = rot(pL).mul(size).add(k0.xyz).add(vec3(0, bob, 0));
  const n: N = normalize(rot(nL).toVarying('vCoinNormal'));

  // stamped star and a raised ring on both faces
  const face: N = step(0.85, abs(nL.z));
  const r: N = vec2(pL.x, pL.y).length();
  const th: N = atan(pL.y, pL.x).add(1.5708);
  const starR: N = cos(th.mul(5)).mul(0.5).add(0.5).pow(2.2).mul(0.3).add(0.22);
  const starIn: N = float(1).sub(smoothstep(starR.sub(0.03), starR.add(0.03), r)).mul(face);
  const ring: N = band(r.sub(0.66), 0.05).mul(face);

  const view: N = normalize(cameraPosition.sub(positionWorld));
  const sun: N = dot(n, uSun).clamp(0, 1);
  const sky: N = n.y.mul(0.5).add(0.5);
  const deep = vec3(0.42, 0.17, 0.015), base = vec3(1.0, 0.63, 0.1), light = vec3(1.25, 0.95, 0.4);
  let col: N = mix(deep, base, sky.mul(0.45).add(sun.mul(0.55)).clamp(0, 1));
  col = mix(col, light, sun.mul(sun).mul(0.45));
  // the star is polished (brighter), the ring a little darker groove around it
  col = col.mul(mix(float(1), float(1.22), starIn)).mul(mix(float(1), float(0.72), ring));
  const glint: N = pow(dot(reflect(view.negate(), n), uSun).clamp(0, 1), 28).mul(1.7);
  const fres: N = pow(float(1).sub(dot(n, view).clamp(0, 1)), 3);
  const rim: N = vec3(1.4, 1.0, 0.35).mul(fres.mul(0.7));
  const dusk: N = uDusk;
  m.colorNode = col.mul(mix(1, 0.85, dusk)).add(vec3(1.2, 0.85, 0.3).mul(glint)).add(rim).add(base.mul(mix(0.04, 0.38, dusk)));
  return m;
}
