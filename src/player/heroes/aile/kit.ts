/**
 * Three small shapes on top of fidele/build.ts's MeshBuilder, for the parts of « L'Ailé » a stack of rounded boxes
 * cannot make: `sweep` (a tube or ribbon along a path: tail, horns' spikes, hair locks, strap), `sheet` (a thin closed
 * surface given by a function: wing membrane, crown, shoulder pieces) and `extrude` (a flat outline given a thickness:
 * scythe blades, horns). None of them calls `begin()` / `end()`: the caller groups them into parts.
 */
import * as THREE from 'three/webgpu';
import type { MeshBuilder } from '../fidele/build';

export type P3 = readonly [number, number, number];
export const v3 = (p: P3) => new THREE.Vector3(p[0], p[1], p[2]);

export interface SweepPoint {
  at: P3;
  /** Half sizes of the section: along the reference direction, and across it. */
  a: number; b: number;
  color?: THREE.Color;
  /** Direction `a` is measured along (default: the sweep's `ref`). */
  ref?: P3;
}

/** A closed tube through `pts`. `sides` 4 with `box` gives a rectangular ribbon. `pre(i)` runs before each ring. */
export function sweep(b: MeshBuilder, pts: readonly SweepPoint[], o: { sides?: number; ref?: P3; box?: boolean; loop?: boolean; pre?: (i: number) => void } = {}): void {
  const n = pts.length, sides = o.sides ?? 6, P = pts.map((p) => v3(p.at));
  const T = new THREE.Vector3(), N = new THREE.Vector3(), B = new THREE.Vector3(), d = new THREE.Vector3();
  const rings: number[][] = [];
  for (let i = 0; i < n; i++) {
    // (two rings at the same place, for a clean colour change, get the same tangent and so the same vertices)
    let lo = i, hi = i;
    if (o.loop) { lo = (i - 1 + n) % n; hi = (i + 1) % n; }
    else {
      while (lo > 0 && P[lo].distanceToSquared(P[i]) < 1e-10) lo--;
      while (hi < n - 1 && P[hi].distanceToSquared(P[i]) < 1e-10) hi++;
    }
    T.copy(P[hi]).sub(P[lo]);
    if (T.lengthSq() < 1e-12) T.set(0, 1, 0);
    T.normalize();
    N.copy(v3(pts[i].ref ?? o.ref ?? [0, 0, 1]));
    N.addScaledVector(T, -N.dot(T));
    if (N.lengthSq() < 1e-8) N.set(1, 0, 0).addScaledVector(T, -T.x);
    N.normalize();
    B.crossVectors(T, N);
    o.pre?.(i);
    const ids: number[] = [];
    for (let k = 0; k < sides; k++) {
      const a = ((k + (o.box ? 0.5 : 0)) / sides) * Math.PI * 2, s = o.box ? Math.SQRT2 : 1;
      d.copy(P[i]).addScaledVector(N, Math.cos(a) * pts[i].a * s).addScaledVector(B, Math.sin(a) * pts[i].b * s);
      ids.push(b.v(d.x, d.y, d.z, pts[i].color));
    }
    rings.push(ids);
  }
  const m = o.loop ? n : n - 1;
  for (let i = 0; i < m; i++) {
    const p = rings[i], q = rings[(i + 1) % n];
    for (let k = 0; k < sides; k++) { const l = (k + 1) % sides; b.quad(p[k], p[l], q[l], q[k]); }
  }
  if (o.loop) return;
  for (const end of [0, n - 1]) {
    o.pre?.(end);
    const c = b.v(P[end].x, P[end].y, P[end].z, pts[end].color), r = rings[end];
    for (let k = 0; k < sides; k++) { const l = (k + 1) % sides; if (end) b.tri(c, r[k], r[l]); else b.tri(c, r[l], r[k]); }
  }
}

/** Points along a quadratic curve, `a` × the taper profile wide: a lock of hair, a claw. */
export function lock(b: MeshBuilder, p0: P3, p1: P3, p2: P3, a: number, flat: number, root: THREE.Color, tip: THREE.Color, o: { ref?: P3; n?: number; sides?: number; belly?: number } = {}): void {
  const n = o.n ?? 4, belly = o.belly ?? 0.35;
  const pts: SweepPoint[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    const w = (t < belly ? 0.75 + 0.25 * (t / belly) : Math.pow(1 - (t - belly) / (1 - belly), 0.85)) + 0.02;
    pts.push({
      at: [u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1], u * u * p0[2] + 2 * u * t * p1[2] + t * t * p2[2]],
      a: a * flat * w, b: a * w, color: root.clone().lerp(tip, t * t),
    });
  }
  sweep(b, pts, { sides: o.sides ?? 5, ref: o.ref });
}

/**
 * A thin closed sheet over the grid `f(u, v)`, u and v in 0…1, `th` thick. The front face is the side of ∂u × ∂v.
 * `pre(u, v)` runs before the vertices of each grid point (to set the skinning).
 */
export function sheet(b: MeshBuilder, nu: number, nv: number, th: number, f: (u: number, v: number, out: THREE.Vector3) => void, pre?: (u: number, v: number) => void, color?: (u: number, v: number, front: boolean) => THREE.Color): void {
  const G: THREE.Vector3[][] = [];
  for (let i = 0; i <= nu; i++) { G.push([]); for (let j = 0; j <= nv; j++) { const p = new THREE.Vector3(); f(i / nu, j / nv, p); G[i].push(p); } }
  const du = new THREE.Vector3(), dv = new THREE.Vector3(), nn = new THREE.Vector3(), p = new THREE.Vector3();
  const F: number[][] = [], K: number[][] = [];
  for (let i = 0; i <= nu; i++) {
    F.push([]); K.push([]);
    for (let j = 0; j <= nv; j++) {
      du.copy(G[Math.min(nu, i + 1)][j]).sub(G[Math.max(0, i - 1)][j]);
      dv.copy(G[i][Math.min(nv, j + 1)]).sub(G[i][Math.max(0, j - 1)]);
      nn.crossVectors(du, dv).normalize();
      const u = i / nu, v = j / nv;
      pre?.(u, v);
      p.copy(G[i][j]).addScaledVector(nn, th / 2); F[i].push(b.v(p.x, p.y, p.z, color?.(u, v, true)));
      p.copy(G[i][j]).addScaledVector(nn, -th / 2); K[i].push(b.v(p.x, p.y, p.z, color?.(u, v, false)));
    }
  }
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    b.quad(F[i][j], F[i + 1][j], F[i + 1][j + 1], F[i][j + 1]);
    b.quad(K[i][j], K[i][j + 1], K[i + 1][j + 1], K[i + 1][j]);
  }
  for (let i = 0; i < nu; i++) { b.quad(K[i][0], K[i + 1][0], F[i + 1][0], F[i][0]); b.quad(F[i][nv], F[i + 1][nv], K[i + 1][nv], K[i][nv]); }
  for (let j = 0; j < nv; j++) { b.quad(F[0][j], F[0][j + 1], K[0][j + 1], K[0][j]); b.quad(K[nu][j], K[nu][j + 1], F[nu][j + 1], F[nu][j]); }
}

/** A flat outline (x, y pairs, any winding) in the plane z = `z`, `half(x, y)` thick on each side. */
export function extrude(b: MeshBuilder, flat: readonly number[], z: number, half: number | ((x: number, y: number) => number), color?: (x: number, y: number) => THREE.Color): void {
  let pts: THREE.Vector2[] = [];
  for (let i = 0; i < flat.length; i += 2) pts.push(new THREE.Vector2(flat[i], flat[i + 1]));
  if (THREE.ShapeUtils.isClockWise(pts)) pts = pts.reverse();
  const h = typeof half === 'number' ? () => half : half;
  const F = pts.map((p) => b.v(p.x, p.y, z + h(p.x, p.y), color?.(p.x, p.y)));
  const K = pts.map((p) => b.v(p.x, p.y, z - h(p.x, p.y), color?.(p.x, p.y)));
  for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(pts, [])) { b.tri(F[i], F[j], F[k]); b.tri(K[i], K[k], K[j]); }
  for (let i = 0; i < pts.length; i++) { const j = (i + 1) % pts.length; b.quad(K[i], K[j], F[j], F[i]); }
}

/** Rounds a closed outline (flat x, y list): adds `sub` points per side along a spline, but keeps its sharp corners sharp. */
export function rounded(p: readonly number[], sub = 2, corner = 0.95): number[] {
  const n = p.length / 2, out: number[] = [], x = (i: number) => p[((i + n) % n) * 2], y = (i: number) => p[((i + n) % n) * 2 + 1];
  const sharp = (i: number) => {
    const a = Math.atan2(y(i) - y(i - 1), x(i) - x(i - 1)), b = Math.atan2(y(i + 1) - y(i), x(i + 1) - x(i));
    return Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a))) > corner;
  };
  // tangent at a point, seen from the side i → i + 1 (a corner takes the direction of the side itself)
  for (let i = 0; i < n; i++) {
    const L = Math.hypot(x(i + 1) - x(i), y(i + 1) - y(i));
    const tan = (j: number): [number, number] => {
      if (sharp(j)) return [x(i + 1) - x(i), y(i + 1) - y(i)];
      const dx = x(j + 1) - x(j - 1), dy = y(j + 1) - y(j - 1), l = Math.hypot(dx, dy) || 1;
      return [(dx / l) * L, (dy / l) * L];
    };
    const [ax, ay] = tan(i), [bx, by] = tan(i + 1);
    for (let k = 0; k <= sub; k++) {
      const t = k / (sub + 1), t2 = t * t, t3 = t2 * t, h0 = 2 * t3 - 3 * t2 + 1, h1 = t3 - 2 * t2 + t, h2 = 3 * t2 - 2 * t3, h3 = t3 - t2;
      out.push(h0 * x(i) + h1 * ax + h2 * x(i + 1) + h3 * bx, h0 * y(i) + h1 * ay + h2 * y(i + 1) + h3 * by);
    }
  }
  return out;
}
