/**
 * Small deterministic helpers shared by the world generators: seeded RNG, value noise, a tileable noise
 * texture for the shaders, and a flat-shaded geometry builder.
 */
import * as THREE from 'three/webgpu';

// ---------------------------------------------------------------- rng
export type Rng = () => number;

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------- value noise (cpu)
function hash3(ix: number, iy: number, iz: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(iz, 2147483647) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** 3D value noise in [0,1]. `period` > 0 makes it tile on that integer lattice period (x,y). */
export function vnoise3(x: number, y: number, z: number, seed = 0, period = 0): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy), uz = fz * fz * (3 - 2 * fz);
  const w = (i: number) => (period > 0 ? ((i % period) + period) % period : i);
  const x0 = w(ix), x1 = w(ix + 1), y0 = w(iy), y1 = w(iy + 1);
  const a = lerp(lerp(hash3(x0, y0, iz, seed), hash3(x1, y0, iz, seed), ux), lerp(hash3(x0, y1, iz, seed), hash3(x1, y1, iz, seed), ux), uy);
  const b = lerp(lerp(hash3(x0, y0, iz + 1, seed), hash3(x1, y0, iz + 1, seed), ux), lerp(hash3(x0, y1, iz + 1, seed), hash3(x1, y1, iz + 1, seed), ux), uy);
  return lerp(a, b, uz);
}

/** Fractal value noise in [0,1]. */
export function fbm3(x: number, y: number, z: number, octaves = 4, seed = 0): number {
  let amp = 0.5, sum = 0, norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * vnoise3(x, y, z, seed + o * 17);
    norm += amp; amp *= 0.5; x *= 2.03; y *= 2.03; z *= 2.03;
  }
  return sum / norm;
}

/**
 * Smooth periodic function of an angle, built from a few integer harmonics: used for island outlines so the
 * silhouette closes on itself. Returns roughly [-1, 1].
 */
export function makeAngularNoise(rng: Rng, harmonics: number[] = [2, 3, 5, 7, 11], falloff = 0.72): (a: number) => number {
  const ph = harmonics.map(() => rng() * Math.PI * 2);
  const am = harmonics.map((_, i) => Math.pow(falloff, i) * (0.6 + rng() * 0.8));
  const norm = am.reduce((s, v) => s + v, 0);
  return (a) => { let s = 0; for (let i = 0; i < harmonics.length; i++) s += am[i] * Math.sin(a * harmonics[i] + ph[i]); return s / norm; };
}

// ---------------------------------------------------------------- shader noise texture
let noiseTex: THREE.DataTexture | null = null;

/**
 * 256² tileable RGBA noise, shared by every world shader (one texture, one sampler):
 *   R = soft fbm (period 4)   G = billowy cloud noise (inverted worley fbm)   B = fine fbm (period 16)   A = white-ish grain
 */
export function getNoiseTexture(): THREE.DataTexture {
  if (noiseTex) return noiseTex;
  const N = 256;
  const data = new Uint8Array(N * N * 4);
  const fbmT = (u: number, v: number, base: number, oct: number, seed: number) => {
    let amp = 0.5, sum = 0, norm = 0, p = base;
    for (let o = 0; o < oct; o++) { sum += amp * vnoise3(u * p, v * p, 0.5, seed + o * 31, p); norm += amp; amp *= 0.5; p *= 2; }
    return sum / norm;
  };
  // tileable worley (F1) on a jittered grid
  const worley = (u: number, v: number, cells: number, seed: number) => {
    const x = u * cells, y = v * cells, ix = Math.floor(x), iy = Math.floor(y);
    let d = 9;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const cx = ix + i, cy = iy + j;
      const wx = ((cx % cells) + cells) % cells, wy = ((cy % cells) + cells) % cells;
      const px = cx + hash3(wx, wy, 1, seed), py = cy + hash3(wx, wy, 2, seed);
      const dd = (px - x) * (px - x) + (py - y) * (py - y);
      if (dd < d) d = dd;
    }
    return Math.sqrt(d);
  };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, i = (y * N + x) * 4;
    const r = fbmT(u, v, 4, 5, 11);
    const billow = 1 - clamp(worley(u, v, 5, 3) * 1.15, 0, 1);
    const billow2 = 1 - clamp(worley(u, v, 11, 7) * 1.2, 0, 1);
    const g = clamp(billow * 0.68 + billow2 * 0.22 + (fbmT(u, v, 8, 3, 5) - 0.5) * 0.25, 0, 1);
    const b = fbmT(u, v, 16, 4, 23);
    const a = hash3(x, y, 9, 77) * 0.6 + fbmT(u, v, 64, 2, 41) * 0.4;
    data[i] = Math.round(clamp((r - 0.5) * 1.9 + 0.5, 0, 1) * 255);
    data[i + 1] = Math.round(g * 255);
    data[i + 2] = Math.round(clamp((b - 0.5) * 1.9 + 0.5, 0, 1) * 255);
    data[i + 3] = Math.round(a * 255);
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.colorSpace = THREE.NoColorSpace;
  t.needsUpdate = true;
  noiseTex = t;
  return t;
}

let cloudTex: THREE.DataTexture | null = null;

/**
 * Billow height + its gradient, derived from the G channel of the noise texture, so the cloud sea gets a
 * per-pixel normal from a single fetch per octave: R = height, G/B = d/du, d/dv (0.5 = flat).
 */
export function getCloudTexture(): THREE.DataTexture {
  if (cloudTex) return cloudTex;
  const src = getNoiseTexture().image.data as Uint8Array;
  const N = 256, data = new Uint8Array(N * N * 4);
  // soften the billows a little first (3x3 box) so the gradient is not dominated by 8-bit steps
  const h = new Float32Array(N * N);
  const at = (x: number, y: number) => src[((((y % N) + N) % N) * N + (((x % N) + N) % N)) * 4 + 1] / 255;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let sum = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) sum += at(x + i, y + j);
    h[y * N + x] = sum / 9;
  }
  const hs = (x: number, y: number) => h[(((y % N) + N) % N) * N + (((x % N) + N) % N)];
  const K = 7;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = (y * N + x) * 4;
    data[i] = Math.round(hs(x, y) * 255);
    data[i + 1] = Math.round(clamp(0.5 + (hs(x + 1, y) - hs(x - 1, y)) * K, 0, 1) * 255);
    data[i + 2] = Math.round(clamp(0.5 + (hs(x, y + 1) - hs(x, y - 1)) * K, 0, 1) * 255);
    data[i + 3] = 255;
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.colorSpace = THREE.NoColorSpace;
  t.needsUpdate = true;
  cloudTex = t;
  return t;
}
/** Scale that turns the stored gradient channels back into dh per texel. */
export const CLOUD_GRAD_SCALE = 1 / 7 / 2;

// ---------------------------------------------------------------- geometry builder
/**
 * Accumulates non-indexed triangles with face normals (chunky, faceted look) and per-vertex colours.
 * Optional extra float attribute `aux` (vec4) for shader data.
 */
export class Builder {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  aux: number[] = [];
  uvs: number[] = [];
  private useAux: boolean;
  private useUv: boolean;
  constructor(opts: { aux?: boolean; uv?: boolean } = {}) { this.useAux = !!opts.aux; this.useUv = !!opts.uv; }

  get triangles() { return this.pos.length / 9; }

  /** Push one vertex with an explicit normal. */
  vert(p: ArrayLike<number>, n: ArrayLike<number>, c: ArrayLike<number>, aux?: ArrayLike<number>, uv?: ArrayLike<number>) {
    this.pos.push(p[0], p[1], p[2]);
    this.nor.push(n[0], n[1], n[2]);
    this.col.push(c[0], c[1], c[2]);
    if (this.useAux) this.aux.push(aux?.[0] ?? 0, aux?.[1] ?? 0, aux?.[2] ?? 0, aux?.[3] ?? 0);
    if (this.useUv) this.uvs.push(uv?.[0] ?? 0, uv?.[1] ?? 0);
  }

  /** Flat triangle (counter-clockwise = front). */
  tri(a: ArrayLike<number>, b: ArrayLike<number>, c: ArrayLike<number>, ca: ArrayLike<number>, cb: ArrayLike<number> = ca, cc: ArrayLike<number> = ca,
      xa?: ArrayLike<number>, xb?: ArrayLike<number>, xc?: ArrayLike<number>) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-10) return;
    nx /= l; ny /= l; nz /= l;
    const n = [nx, ny, nz];
    this.vert(a, n, ca, xa); this.vert(b, n, cb, xb); this.vert(c, n, cc, xc);
  }

  /** Flat quad a-b-c-d (counter-clockwise), split along the shorter diagonal. */
  quad(a: ArrayLike<number>, b: ArrayLike<number>, c: ArrayLike<number>, d: ArrayLike<number>,
       ca: ArrayLike<number>, cb: ArrayLike<number> = ca, cc: ArrayLike<number> = ca, cd: ArrayLike<number> = ca,
       xa?: ArrayLike<number>, xb?: ArrayLike<number>, xc?: ArrayLike<number>, xd?: ArrayLike<number>) {
    const d1 = (a[0] - c[0]) ** 2 + (a[1] - c[1]) ** 2 + (a[2] - c[2]) ** 2;
    const d2 = (b[0] - d[0]) ** 2 + (b[1] - d[1]) ** 2 + (b[2] - d[2]) ** 2;
    if (d1 <= d2) { this.tri(a, b, c, ca, cb, cc, xa, xb, xc); this.tri(a, c, d, ca, cc, cd, xa, xc, xd); }
    else { this.tri(a, b, d, ca, cb, cd, xa, xb, xd); this.tri(b, c, d, cb, cc, cd, xb, xc, xd); }
  }

  /** Axis-aligned box in a local frame given by a matrix. */
  box(m: THREE.Matrix4, sx: number, sy: number, sz: number, color: ArrayLike<number>, aux?: ArrayLike<number>) {
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const v = (x: number, y: number, z: number) => { _v.set(x, y, z).applyMatrix4(m); return [_v.x, _v.y, _v.z]; };
    const p = [v(-hx, -hy, -hz), v(hx, -hy, -hz), v(hx, hy, -hz), v(-hx, hy, -hz), v(-hx, -hy, hz), v(hx, -hy, hz), v(hx, hy, hz), v(-hx, hy, hz)];
    const q = (a: number, b: number, c: number, d: number) => this.quad(p[a], p[b], p[c], p[d], color, color, color, color, aux, aux, aux, aux);
    q(4, 5, 6, 7); q(1, 0, 3, 2); q(5, 1, 2, 6); q(0, 4, 7, 3); q(7, 6, 2, 3); q(0, 1, 5, 4);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (this.useAux) g.setAttribute('aux', new THREE.Float32BufferAttribute(this.aux, 4));
    if (this.useUv) g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}
const _v = new THREE.Vector3();

/** sRGB hex → linear rgb triple (vertex colours are stored linear). */
export function lin(hex: number): [number, number, number] {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
}
export const mixc = (a: ArrayLike<number>, b: ArrayLike<number>, t: number): [number, number, number] =>
  [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const mulc = (a: ArrayLike<number>, k: number): [number, number, number] => [a[0] * k, a[1] * k, a[2] * k];
