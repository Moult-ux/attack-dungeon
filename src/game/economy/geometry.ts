/**
 * Procedural geometry of the treasure: the chest (one shape for the three tiers — colours, bands and studs are drawn
 * by the shader), the balloon that carries the airborne ones, and the gold coin.
 *
 * Every vertex carries `aSurf` (vec4): x = surface kind (see SURF), y = part (0 body, 1 lid — turns around the hinge,
 * 2 gold heap — sinks while the coins fly out), z = baked occlusion (1 open air … 0.4 deep corner), w = spare.
 * Chunky silhouettes come from the triangles (bevelled body, barrel lid with overhang, lock, feet); planks, iron or
 * gold bands, studs and the keyhole come from the fragment shader, so a chest costs ≈ 230 triangles.
 *
 * Units: metres for the wooden chest (tier scale 1). Local frame: y up, +z = front (the lock), the base at y = 0.
 */
import * as THREE from 'three/webgpu';

export const SURF = { shell: 0, gold: 1, gem: 2, inside: 3, heap: 4, iron: 5 } as const;
export const PART = { body: 0, lid: 1, heap: 2 } as const;

/** Main dimensions of the wooden chest (the shader patterns read the same numbers). */
export const CHEST = {
  /** half width (x), half depth (z) of the body */
  hw: 0.45, hd: 0.3,
  /** feet height: the body starts here */
  foot: 0.07,
  /** top of the body = hinge height */
  hb: 0.48,
  /** lid: overhang around the body, lip height, total height above the hinge */
  over: 0.03, lip: 0.07, hl: 0.25,
  /** wall thickness of the open box, depth of its floor */
  wall: 0.055, floor: 0.16,
} as const;

/** Hinge line of the lid (local y, z): the back edge of the lid's underside. */
export const HINGE = { y: CHEST.hb, z: -(CHEST.hd + CHEST.over) } as const;

type V3 = [number, number, number];

class Builder {
  pos: number[] = [];
  nrm: number[] = [];
  surf: number[] = [];
  index: number[] = [];
  private s: V3 = [0, 0, 1];
  private part = 0;

  set(kind: number, part: number): this { this.s = [kind, part, 1]; this.part = part; return this; }

  vert(p: V3, n: V3, ao = 1): number {
    const i = this.pos.length / 3;
    this.pos.push(p[0], p[1], p[2]);
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    this.nrm.push(n[0] / l, n[1] / l, n[2] / l);
    this.surf.push(this.s[0], this.part, ao, 0);
    return i;
  }

  /** Flat polygon (convex, any winding): oriented so its normal points away from `inside`. */
  poly(pts: V3[], inside: V3, ao: number[] | number = 1): void {
    const [a, b, c] = pts;
    let n = cross(sub(b, a), sub(c, a));
    const cen = centroid(pts);
    if (dot(n, sub(cen, inside)) < 0) { pts = pts.slice().reverse(); n = scale(n, -1); if (Array.isArray(ao)) ao = ao.slice().reverse(); }
    const ids = pts.map((p, i) => this.vert(p, n, Array.isArray(ao) ? ao[i] : ao));
    for (let i = 1; i + 1 < ids.length; i++) this.index.push(ids[0], ids[i], ids[i + 1]);
  }

  /** Smooth quad strip already oriented by the caller (a, b, c, d counter-clockwise seen from outside). */
  quadIdx(a: number, b: number, c: number, d: number): void { this.index.push(a, b, c, a, c, d); }

  geometry(): THREE.InstancedBufferGeometry {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.nrm), 3));
    g.setAttribute('aSurf', new THREE.BufferAttribute(new Float32Array(this.surf), 4));
    g.setIndex(this.index);
    return g;
  }
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const centroid = (pts: V3[]): V3 => scale(pts.reduce((s, p) => add(s, p), [0, 0, 0] as V3), 1 / pts.length);

/**
 * Chamfered box between `lo` and `hi` (chamfer `c`): 6 faces, 12 bevels, 8 corner triangles, flat shaded.
 * `skip` leaves faces out ('+y' for an open box). `aoBottom` darkens the vertices at the bottom (contact shadow).
 */
function chamferBox(B: Builder, lo: V3, hi: V3, c: number, skip: string[] = [], aoBottom = 1): void {
  const cen = scale(add(lo, hi), 0.5), h = scale(sub(hi, lo), 0.5);
  const ao = (p: V3) => (p[1] < cen[1] - h[1] * 0.5 ? aoBottom : 1);
  /** Vertex of face (axis a, sign s) at corner signs (s1, s2) on the two other axes. */
  const fv = (a: number, s: number, s1: number, s2: number): V3 => {
    const o = [(a + 1) % 3, (a + 2) % 3];
    const p: V3 = [0, 0, 0];
    p[a] = cen[a] + s * h[a];
    p[o[0]] = cen[o[0]] + s1 * (h[o[0]] - c);
    p[o[1]] = cen[o[1]] + s2 * (h[o[1]] - c);
    return p;
  };
  const face = (a: number, s: number) => `${s > 0 ? '+' : '-'}${'xyz'[a]}`;
  const poly = (pts: V3[]) => B.poly(pts, cen, pts.map(ao));
  for (let a = 0; a < 3; a++) for (const s of [-1, 1]) {
    if (skip.includes(face(a, s))) continue;
    poly([fv(a, s, -1, -1), fv(a, s, 1, -1), fv(a, s, 1, 1), fv(a, s, -1, 1)]);
  }
  // signed coordinate of a face vertex along an axis, expressed as the (s1, s2) slot of that face
  const fvAt = (a: number, s: number, signs: Record<number, number>): V3 => {
    const o = [(a + 1) % 3, (a + 2) % 3];
    return fv(a, s, signs[o[0]], signs[o[1]]);
  };
  // bevels: between face (a, sa) and face (b, sb), along axis k
  for (let a = 0; a < 3; a++) for (let b = a + 1; b < 3; b++) {
    const k = 3 - a - b;
    for (const sa of [-1, 1]) for (const sb of [-1, 1]) {
      if (skip.includes(face(a, sa)) && skip.includes(face(b, sb))) continue;
      const pts: V3[] = [];
      for (const sk of [-1, 1]) pts.push(fvAt(a, sa, { [b]: sb, [k]: sk }));
      for (const sk of [1, -1]) pts.push(fvAt(b, sb, { [a]: sa, [k]: sk }));
      poly(pts);
    }
  }
  // corners
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    const signs = { 0: sx, 1: sy, 2: sz };
    poly([fvAt(0, sx, signs), fvAt(1, sy, signs), fvAt(2, sz, signs)]);
  }
}

// ================================================================ chest
export function buildChestGeometry(): THREE.InstancedBufferGeometry {
  const B = new Builder();
  const { hw, hd, foot, hb, over, lip, hl, wall, floor } = CHEST;

  // ---- body: an open chamfered box (no top), the rim, the inside walls and floor
  B.set(SURF.shell, PART.body);
  chamferBox(B, [-hw, foot, -hd], [hw, hb, hd], 0.035, ['+y'], 0.62);
  const c = 0.035;
  const outer: V3[] = [[-hw + c, hb, -hd + c], [hw - c, hb, -hd + c], [hw - c, hb, hd - c], [-hw + c, hb, hd - c]];
  const inner: V3[] = [[-hw + wall, hb, -hd + wall], [hw - wall, hb, -hd + wall], [hw - wall, hb, hd - wall], [-hw + wall, hb, hd - wall]];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    B.poly([outer[i], outer[j], inner[j], inner[i]], [0, hb - 1, 0]);
  }
  B.set(SURF.inside, PART.body);
  const deep: V3[] = inner.map((p) => [p[0], floor, p[2]]);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    // inside walls face the centre: "inside" point far outside the wall
    const mid = scale(add(inner[i], inner[j]), 0.5);
    B.poly([inner[i], inner[j], deep[j], deep[i]], [mid[0] * 3, (hb + floor) / 2, mid[2] * 3], [1, 1, 0.45, 0.45]);
  }
  B.poly(deep, [0, floor + 1, 0], 0.4);

  // ---- feet: four chunky blocks under the corners
  B.set(SURF.iron, PART.body);
  const f = 0.075;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * (hw - f * 0.75), z = sz * (hd - f * 0.75);
    chamferBox(B, [x - f, 0, z - f], [x + f, foot + 0.02, z + f], 0.018, ['-y', '+y'], 0.7);
  }

  // ---- gold heap inside (seen only while the chest opens: it sinks as the coins fly out)
  B.set(SURF.heap, PART.heap);
  {
    const cx = 0, cz = 0, ry = hb - 0.03, n = 7;
    const rx = hw - wall - 0.02, rz = hd - wall - 0.02;
    const top = B.vert([cx, ry + 0.07, cz], [0, 1, 0]);
    const ring1: number[] = [], ring2: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const wob = 1 + 0.12 * Math.sin(i * 2.7);
      ring1.push(B.vert([Math.cos(a) * rx * 0.55 * wob, ry + 0.035, Math.sin(a) * rz * 0.55 * wob], [Math.cos(a) * 0.5, 1, Math.sin(a) * 0.5]));
      ring2.push(B.vert([Math.cos(a) * rx, ry - 0.03, Math.sin(a) * rz], [Math.cos(a), 0.6, Math.sin(a)], 0.7));
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      B.index.push(top, ring1[j], ring1[i]);
      B.quadIdx(ring1[i], ring1[j], ring2[j], ring2[i]);
    }
    // (winding: seen from above, counter-clockwise = i → j reversed; fixed below by checking one triangle)
  }

  // ---- lid: a barrel profile (front lip, elliptic arc, back lip, flat underside), bevelled at both ends
  B.set(SURF.shell, PART.lid);
  {
    const D = hd + over, X = hw + over, bev = 0.03, N = 6;
    // closed profile in (z, y), counter-clockwise seen from +x: front-bottom → arc → back-bottom → (underside)
    const prof: [number, number][] = [[D, hb]];
    for (let i = 0; i <= N; i++) {
      const th = (i / N) * Math.PI;
      prof.push([D * Math.cos(th), hb + lip + (hl - lip) * Math.sin(th)]);
    }
    prof.push([-D, hb]);
    // smooth normals on the arc, flat on the lips and the underside
    const arcNormal = (th: number): [number, number] => {
      const nz = Math.cos(th) / D, ny = Math.sin(th) / (hl - lip);
      const l = Math.hypot(nz, ny);
      return [nz / l, ny / l];
    };
    const segN = (i: number): [number, number] => {
      const a = prof[i], b = prof[(i + 1) % prof.length];
      const dz = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dz, dy);
      return [dy / l, -dz / l];
    };
    const centre: [number, number] = [0, hb + hl * 0.4];
    const inset = (p: [number, number]): [number, number] => {
      const dz = p[0] - centre[0], dy = p[1] - centre[1], l = Math.hypot(dz, dy);
      return [p[0] - (dz / l) * bev, Math.max(hb + bev * 0.4, p[1] - (dy / l) * bev)];
    };
    const P = prof.length;
    for (let i = 0; i < P; i++) {
      const j = (i + 1) % P;
      const a = prof[i], b = prof[j];
      const isArc = (k: number) => k >= 1 && k <= N + 1;
      const smooth = isArc(i) && isArc(j);
      const na = smooth ? arcNormal(((i - 1) / N) * Math.PI) : segN(i);
      const nb = smooth ? arcNormal(((j - 1) / N) * Math.PI) : segN(i);
      const under = i === P - 1;
      if (under) B.set(SURF.inside, PART.lid); else B.set(SURF.shell, PART.lid);
      const v0 = B.vert([-X + bev, a[1], a[0]], [0, na[1], na[0]], under ? 0.6 : 1);
      const v1 = B.vert([X - bev, a[1], a[0]], [0, na[1], na[0]], under ? 0.6 : 1);
      const v2 = B.vert([X - bev, b[1], b[0]], [0, nb[1], nb[0]], under ? 0.6 : 1);
      const v3 = B.vert([-X + bev, b[1], b[0]], [0, nb[1], nb[0]], under ? 0.6 : 1);
      // outward = away from the profile centre
      const out = sub([0, (a[1] + b[1]) / 2, (a[0] + b[0]) / 2], [0, centre[1], centre[0]]);
      const n = cross(sub([X, b[1], b[0]], [-X, a[1], a[0]]), sub([X, a[1], a[0]], [-X, a[1], a[0]]));
      if (dot(n, out) > 0) B.quadIdx(v0, v3, v2, v1); else B.quadIdx(v0, v1, v2, v3);
    }
    // bevel rings and end caps
    B.set(SURF.shell, PART.lid);
    for (const sx of [-1, 1]) {
      const xin = sx * (X - bev), xout = sx * X;
      const cap: V3[] = prof.map((p) => { const q = inset(p); return [xout, q[1], q[0]]; });
      for (let i = 0; i < P; i++) {
        const j = (i + 1) % P;
        B.poly([[xin, prof[i][1], prof[i][0]], [xin, prof[j][1], prof[j][0]], cap[j], cap[i]], [0, centre[1], centre[0]]);
      }
      B.poly(cap, [0, centre[1], centre[0]]);
    }
  }

  // ---- lock: a chunky gold shield hanging from the front lip, with a gem (or a keyhole knob) on it
  B.set(SURF.gold, PART.lid);
  {
    const z0 = hd + over, z1 = z0 + 0.045, cy = hb - 0.005;
    const shield: [number, number][] = [[-0.085, cy + 0.075], [0.085, cy + 0.075], [0.1, cy + 0.0], [0.07, cy - 0.085], [0, cy - 0.12], [-0.07, cy - 0.085], [-0.1, cy + 0.0]];
    const front: V3[] = shield.map(([x, y]) => [x, y, z1]);
    const back: V3[] = shield.map(([x, y]) => [x, y, z0 - 0.01]);
    const inside: V3 = [0, cy, (z0 + z1) / 2];
    B.poly(front, inside);
    for (let i = 0; i < shield.length; i++) {
      const j = (i + 1) % shield.length;
      B.poly([front[i], front[j], back[j], back[i]], inside);
    }
    // cabochon
    B.set(SURF.gem, PART.lid);
    const gz = z1, gy = cy - 0.012, r = 0.05, n = 6;
    const tip = B.vert([0, gy, gz + 0.045], [0, 0, 1]);
    const r1: number[] = [], r2: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.PI / 6;
      const ca = Math.cos(a), sa = Math.sin(a);
      r1.push(B.vert([ca * r * 0.6, gy + sa * r * 0.6, gz + 0.034], [ca * 0.7, sa * 0.7, 1]));
      r2.push(B.vert([ca * r, gy + sa * r, gz + 0.004], [ca, sa, 0.35]));
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      B.index.push(tip, r1[i], r1[j]);
      B.quadIdx(r1[i], r2[i], r2[j], r1[j]);
    }
  }

  return fixWinding(B.geometry());
}

/**
 * Hand-indexed smooth parts (the heap, the gem, the lid strip) are written with a winding convention that is easy to
 * get backwards; this flips any triangle whose face normal disagrees with its vertex normals.
 */
function fixWinding(g: THREE.BufferGeometry): THREE.BufferGeometry & THREE.InstancedBufferGeometry {
  const p = g.attributes.position.array as Float32Array, n = g.attributes.normal.array as Float32Array;
  const idx = g.index!.array as Uint16Array | Uint32Array;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
    const nx = n[a] + n[b] + n[c], ny = n[a + 1] + n[b + 1] + n[c + 1], nz = n[a + 2] + n[b + 2] + n[c + 2];
    if (fx * nx + fy * ny + fz * nz < 0) { const s = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = s; }
  }
  return g as THREE.BufferGeometry & THREE.InstancedBufferGeometry;
}

// ================================================================ balloon
/**
 * Striped hot-air balloon that carries an airborne chest: an 8-gore envelope (gores alternate red / cream through
 * `aSurf.x`: 0 red, 1 cream, 2 rope / wood), a wooden hoop and four ropes down to the chest's corners.
 * Local frame: the chest's base at y = 0, so the same instance transform places both.
 */
export const BALLOON = { cy: 3.05, r: 1.25, hoopY: 1.55 } as const;

export function buildBalloonGeometry(): THREE.InstancedBufferGeometry {
  const B = new Builder();
  const { cy, r, hoopY } = BALLOON;
  const G = 8, rings = 7;
  // profile: a teardrop, from the top (t = 0) to the neck (t = 1)
  const prof = (t: number): [number, number] => {
    const th = t * Math.PI * 0.86;
    const rad = Math.sin(th) * r * (1 - 0.18 * t * t);
    const y = cy + Math.cos(th) * r * (t < 0.5 ? 1 : 1 + (t - 0.5) * 0.5);
    return [rad, y];
  };
  // every gore owns its vertices so the stripes are crisp (flat colour per gore, smooth normals inside it)
  for (let gI = 0; gI < G; gI++) {
    B.set(gI % 2, 0);
    const a0 = (gI / G) * Math.PI * 2, a1 = ((gI + 1) / G) * Math.PI * 2;
    const ids: number[][] = [];
    for (let k = 0; k <= rings; k++) {
      const t = k / rings;
      const [rad, y] = prof(t);
      const t0 = Math.max(0, t - 0.01), t1 = Math.min(1, t + 0.01);
      const [ra, ya] = prof(t0), [rb, yb] = prof(t1);
      // outward normal of the profile: (−dy, dr) along the way down
      let nr = -(yb - ya), ny = rb - ra;
      const nl = Math.hypot(nr, ny) || 1; nr /= nl; ny /= nl;
      const row: number[] = [];
      for (const a of [a0, (a0 + a1) / 2, a1]) {
        // gores bulge a little between the seams
        const bulge = a === (a0 + a1) / 2 ? 1.06 : 1;
        row.push(B.vert([Math.cos(a) * rad * bulge, y, Math.sin(a) * rad * bulge], [Math.cos(a) * nr, ny, Math.sin(a) * nr], t > 0.85 ? 0.75 : 1));
      }
      ids.push(row);
    }
    for (let k = 0; k < rings; k++) for (let m = 0; m < 2; m++) B.quadIdx(ids[k][m], ids[k][m + 1], ids[k + 1][m + 1], ids[k + 1][m]);
  }
  // hoop under the neck
  B.set(2, 0);
  const [neckR, neckY] = prof(1);
  const hr = neckR * 0.95, n = 8;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, b = ((i + 1) / n) * Math.PI * 2;
    const p = (ang: number, y: number, rr: number): V3 => [Math.cos(ang) * rr, y, Math.sin(ang) * rr];
    B.poly([p(a, neckY - 0.02, hr), p(b, neckY - 0.02, hr), p(b, neckY - 0.11, hr), p(a, neckY - 0.11, hr)], [0, neckY, 0]);
  }
  // ropes: thin vertical strips (two crossed quads each) from the hoop to the chest's lid corners
  const top = neckY - 0.1;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const a: V3 = [sx * hr * 0.7, top, sz * hr * 0.7], b: V3 = [sx * (CHEST.hw - 0.02), CHEST.hb + 0.05, sz * (CHEST.hd - 0.02)];
    const w = 0.014;
    for (const side of [[w, 0, 0], [0, 0, w]] as V3[]) {
      const q: V3[] = [add(a, scale(side, -1)), add(a, side), add(b, side), add(b, scale(side, -1))];
      const nn = cross(sub(q[1], q[0]), sub(q[3], q[0]));
      const ids = q.map((v) => B.vert(v, nn, 0.9));
      B.quadIdx(ids[0], ids[1], ids[2], ids[3]);
    }
  }
  void hoopY;
  return fixWinding(B.geometry());
}

// ================================================================ coin
/** Coin radius and half thickness at scale 1 (the face is in the local xy plane, +z out of the « heads » side). */
export const COIN = { r: 1, h: 0.16 } as const;

/** A chunky 10-sided disc with a double chamfer (60 triangles); the stamped star is drawn by the shader. */
export function buildCoinGeometry(): THREE.InstancedBufferGeometry {
  const B = new Builder();
  const n = 10, r = COIN.r, h = COIN.h, ri = r * 0.8;
  for (const s of [1, -1]) {
    const c = B.vert([0, 0, s * h], [0, 0, s]);
    const inner: number[] = [], outer: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      inner.push(B.vert([Math.cos(a) * ri, Math.sin(a) * ri, s * h], [0, 0, s]));
    }
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      outer.push(B.vert([Math.cos(a) * r, Math.sin(a) * r, 0], [Math.cos(a), Math.sin(a), s * 0.9]));
    }
    // the chamfer needs its own copies of the inner ring with the chamfer normal
    const innerB: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      innerB.push(B.vert([Math.cos(a) * ri, Math.sin(a) * ri, s * h], [Math.cos(a) * 0.55, Math.sin(a) * 0.55, s]));
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      B.index.push(c, inner[i], inner[j]);
      B.quadIdx(innerB[i], outer[i], outer[j], innerB[j]);
    }
  }
  return fixWinding(B.geometry());
}
