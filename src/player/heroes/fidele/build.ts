/**
 * Tiny mesh builder for the "Fidèle" hero: every part of the character is lofted / assembled here in code and
 * merged into ONE skinned geometry (one draw call), with everything the two materials need per vertex:
 *
 *   position · normal (shading, crease-aware) · onormal (smooth, for the ink hull) · color (linear RGB)
 *   uv + fx (x = how much of the atlas texture replaces the vertex colour, y = 1 on the face: its UVs are shifted
 *   to change the expression) · ow (ink width factor) · skinIndex / skinWeight (two bones per vertex)
 *
 * A part is built between `begin()` and `end(crease)`: vertices are shared inside the part, `end` computes
 * crease-aware shading normals (area-weighted, so large flat faces stay flat next to a small bevel) and the smooth
 * hull normals (angle-weighted over welded positions), then appends the part to the output arrays.
 */
import * as THREE from 'three/webgpu';

export interface Ring {
  /** Height of the ring. */
  y: number;
  /** Outer half-extents along X and Z, and corner radius of the rounded rectangle. */
  hw: number; hd: number; r: number;
  /** Centre offset. */
  cx?: number; cz?: number;
  /** Optional colour of this ring (defaults to the builder's current colour). */
  color?: THREE.Color;
}

export interface LoftOptions {
  /** Segments per rounded corner (default 3). */
  seg?: number;
  /** Subdivisions of the flat front/back edges (along X) and left/right edges (along Z). Default 1. */
  subX?: number; subZ?: number;
  capBottom?: boolean; capTop?: boolean;
}

export interface BuiltGeometry {
  position: Float32Array; normal: Float32Array; onormal: Float32Array; color: Float32Array; uv: Float32Array;
  fx: Float32Array; ow: Float32Array; skinIndex: Uint16Array; skinWeight: Float32Array; index: Uint32Array;
  triangles: number;
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _n = new THREE.Vector3();

export class MeshBuilder {
  /** Current colour (linear). */
  readonly color = new THREE.Color(1, 1, 1);
  /** Ink width factor of the vertices being added. */
  outline = 1;
  /** Skinning of the vertices being added: `skin(x, y, z)` must set `boneA`, `boneB`, `weightB`. */
  boneA = 0; boneB = 0; weightB = 0;
  skin: ((x: number, y: number, z: number) => void) | null = null;
  /** Per-vertex hooks, applied in this order: warp (in part space), transform, then uv / tint (in hero space). */
  warp: ((p: THREE.Vector3) => void) | null = null;
  xform: THREE.Matrix4 | null = null;
  uvFn: ((x: number, y: number, z: number, out: THREE.Vector2) => void) | null = null;
  tint: ((x: number, y: number, z: number, c: THREE.Color) => void) | null = null;
  /** fx attribute of the vertices being added. */
  texMix = 0; faceFlag = 0;

  // ---- current part (indexed)
  private P: number[] = []; private C: number[] = []; private U: number[] = []; private F: number[] = [];
  private W: number[] = []; private SI: number[] = []; private SW: number[] = []; private T: number[] = [];
  private flip = false;
  // ---- output
  private oP: number[] = []; private oN: number[] = []; private oO: number[] = []; private oC: number[] = [];
  private oU: number[] = []; private oF: number[] = []; private oW: number[] = []; private oSI: number[] = [];
  private oSW: number[] = []; private oI: number[] = [];
  private readonly tmpUv = new THREE.Vector2();
  private readonly tmpCol = new THREE.Color();
  private readonly tmpP = new THREE.Vector3();

  /** Sets a single bone for what follows. */
  setBone(bone: number): this { this.skin = null; this.boneA = bone; this.boneB = bone; this.weightB = 0; return this; }
  setColor(c: THREE.Color): this { this.color.copy(c); return this; }
  /** Transform applied to the vertices that follow (null = identity). A mirroring transform flips the winding. */
  setTransform(m: THREE.Matrix4 | null): this { this.xform = m; this.flip = !!m && m.determinant() < 0; return this; }

  begin(): void { this.P.length = this.C.length = this.U.length = this.F.length = this.W.length = this.SI.length = this.SW.length = this.T.length = 0; }

  v(x: number, y: number, z: number, color?: THREE.Color): number {
    const p = this.tmpP.set(x, y, z);
    if (this.warp) this.warp(p);
    if (this.xform) p.applyMatrix4(this.xform);
    if (this.skin) this.skin(p.x, p.y, p.z);
    const c = this.tmpCol.copy(color ?? this.color);
    if (this.tint) this.tint(p.x, p.y, p.z, c);
    const uv = this.tmpUv.set(0, 0);
    if (this.uvFn) this.uvFn(p.x, p.y, p.z, uv);
    const i = this.P.length / 3;
    this.P.push(p.x, p.y, p.z); this.C.push(c.r, c.g, c.b); this.U.push(uv.x, uv.y); this.F.push(this.texMix, this.faceFlag);
    this.W.push(this.outline); this.SI.push(this.boneA, this.boneB); this.SW.push(this.weightB);
    return i;
  }

  tri(a: number, b: number, c: number): void { if (this.flip) this.T.push(a, c, b); else this.T.push(a, b, c); }
  quad(a: number, b: number, c: number, d: number): void { this.tri(a, b, c); this.tri(a, c, d); }

  /** Rounded-rectangle ring, counter-clockwise seen from above, starting on the +X side. Returns the vertex ids. */
  ring(g: Ring, seg: number, subX: number, subZ: number): number[] {
    const ids: number[] = [];
    const r = Math.max(0, Math.min(g.r, g.hw, g.hd));
    const ix = g.hw - r, iz = g.hd - r, cx = g.cx ?? 0, cz = g.cz ?? 0;
    const sx = [1, -1, -1, 1], sz = [1, 1, -1, -1];
    for (let c = 0; c < 4; c++) {
      for (let j = 0; j <= seg; j++) {
        const a = (c + j / seg) * Math.PI / 2;
        ids.push(this.v(cx + sx[c] * ix + Math.cos(a) * r, g.y, cz + sz[c] * iz + Math.sin(a) * r, g.color));
      }
      // flat edge toward the next corner
      const n = c % 2 === 0 ? subX : subZ;
      for (let k = 1; k < n; k++) {
        const t = k / n;
        const x0 = sx[c] * ix + Math.cos((c + 1) * Math.PI / 2) * r, z0 = sz[c] * iz + Math.sin((c + 1) * Math.PI / 2) * r;
        const c2 = (c + 1) % 4;
        const x1 = sx[c2] * ix + Math.cos((c + 1) * Math.PI / 2) * r, z1 = sz[c2] * iz + Math.sin((c + 1) * Math.PI / 2) * r;
        ids.push(this.v(cx + x0 + (x1 - x0) * t, g.y, cz + z0 + (z1 - z0) * t, g.color));
      }
    }
    return ids;
  }

  /** Lofts rings listed from bottom to top. */
  loft(rings: Ring[], o: LoftOptions = {}): void {
    const seg = o.seg ?? 3, subX = o.subX ?? 1, subZ = o.subZ ?? 1;
    let prev: number[] | null = null;
    for (let i = 0; i < rings.length; i++) {
      const g = rings[i];
      const cur = this.ring(g, seg, subX, subZ);
      const n = cur.length;
      if (i === 0 && o.capBottom !== false) {
        const c = this.v(g.cx ?? 0, g.y, g.cz ?? 0, g.color);
        for (let k = 0; k < n; k++) this.tri(c, cur[k], cur[(k + 1) % n]);
      }
      if (prev) for (let k = 0; k < n; k++) this.quad(prev[k], cur[k], cur[(k + 1) % n], prev[(k + 1) % n]);
      if (i === rings.length - 1 && o.capTop !== false) {
        const c = this.v(g.cx ?? 0, g.y, g.cz ?? 0, g.color);
        for (let k = 0; k < n; k++) this.tri(c, cur[(k + 1) % n], cur[k]);
      }
      prev = cur;
    }
  }

  /**
   * Finishes the part: crease-aware shading normals + smooth hull normals, then appends it to the output.
   * @param creaseDeg faces meeting at more than this angle keep a hard edge (0 = fully faceted)
   */
  end(creaseDeg = 44): void {
    const P = this.P, T = this.T, nv = P.length / 3, nt = T.length / 3;
    // weld by position
    const weld = new Int32Array(nv), keys = new Map<string, number>();
    for (let i = 0; i < nv; i++) {
      const k = `${Math.round(P[i * 3] * 5000)},${Math.round(P[i * 3 + 1] * 5000)},${Math.round(P[i * 3 + 2] * 5000)}`;
      let id = keys.get(k);
      if (id === undefined) { id = keys.size; keys.set(k, id); }
      weld[i] = id;
    }
    const nw = keys.size;
    // face normals (unit) + areas; faces per weld
    const fn = new Float32Array(nt * 3), fa = new Float32Array(nt);
    const faces: number[][] = Array.from({ length: nw }, () => []);
    const hull = new Float32Array(nw * 3);
    for (let t = 0; t < nt; t++) {
      const i0 = T[t * 3], i1 = T[t * 3 + 1], i2 = T[t * 3 + 2];
      _a.fromArray(P, i0 * 3); _b.fromArray(P, i1 * 3); _c.fromArray(P, i2 * 3);
      _n.crossVectors(_b.clone().sub(_a), _c.clone().sub(_a));
      const area = _n.length() / 2;
      fa[t] = area;
      if (area < 1e-10) continue;
      _n.normalize(); fn[t * 3] = _n.x; fn[t * 3 + 1] = _n.y; fn[t * 3 + 2] = _n.z;
      const pts = [_a, _b, _c], idx = [i0, i1, i2];
      for (let k = 0; k < 3; k++) {
        const e1 = pts[(k + 1) % 3].clone().sub(pts[k]).normalize(), e2 = pts[(k + 2) % 3].clone().sub(pts[k]).normalize();
        const ang = Math.acos(THREE.MathUtils.clamp(e1.dot(e2), -1, 1));
        const w = weld[idx[k]];
        faces[w].push(t);
        hull[w * 3] += _n.x * ang; hull[w * 3 + 1] += _n.y * ang; hull[w * 3 + 2] += _n.z * ang;
      }
    }
    const cosCrease = Math.cos(THREE.MathUtils.degToRad(creaseDeg));
    const emitted = new Map<string, number>();
    for (let t = 0; t < nt; t++) {
      if (fa[t] < 1e-10) continue;
      const nx = fn[t * 3], ny = fn[t * 3 + 1], nz = fn[t * 3 + 2];
      for (let k = 0; k < 3; k++) {
        const i = T[t * 3 + k], w = weld[i];
        let sx = 0, sy = 0, sz = 0;
        for (const f of faces[w]) {
          const d = fn[f * 3] * nx + fn[f * 3 + 1] * ny + fn[f * 3 + 2] * nz;
          if (d >= cosCrease - 1e-4) { sx += fn[f * 3] * fa[f]; sy += fn[f * 3 + 1] * fa[f]; sz += fn[f * 3 + 2] * fa[f]; }
        }
        const l = Math.hypot(sx, sy, sz) || 1;
        sx /= l; sy /= l; sz /= l;
        const key = `${i}|${Math.round(sx * 500)},${Math.round(sy * 500)},${Math.round(sz * 500)}`;
        let id = emitted.get(key);
        if (id === undefined) {
          id = this.oP.length / 3;
          emitted.set(key, id);
          this.oP.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
          this.oN.push(sx, sy, sz);
          const hl = Math.hypot(hull[w * 3], hull[w * 3 + 1], hull[w * 3 + 2]) || 1;
          this.oO.push(hull[w * 3] / hl, hull[w * 3 + 1] / hl, hull[w * 3 + 2] / hl);
          this.oC.push(this.C[i * 3], this.C[i * 3 + 1], this.C[i * 3 + 2]);
          this.oU.push(this.U[i * 2], this.U[i * 2 + 1]);
          this.oF.push(this.F[i * 2], this.F[i * 2 + 1]);
          this.oW.push(this.W[i]);
          const wb = this.SW[i];
          this.oSI.push(this.SI[i * 2], this.SI[i * 2 + 1], 0, 0);
          this.oSW.push(1 - wb, wb, 0, 0);
        }
        this.oI.push(id);
      }
    }
    this.begin();
  }

  /** Vertices emitted so far (for `paintSince`). */
  get count(): number { return this.oP.length / 3; }

  /** Multiplies the colour of the vertices emitted since `from` by a factor depending on the position. */
  shadeSince(from: number, fn: (x: number, y: number, z: number) => number): void {
    for (let i = from; i < this.count; i++) {
      const k = fn(this.oP[i * 3], this.oP[i * 3 + 1], this.oP[i * 3 + 2]);
      this.oC[i * 3] *= k; this.oC[i * 3 + 1] *= k; this.oC[i * 3 + 2] *= k;
    }
  }

  build(): BuiltGeometry {
    return {
      position: new Float32Array(this.oP), normal: new Float32Array(this.oN), onormal: new Float32Array(this.oO),
      color: new Float32Array(this.oC), uv: new Float32Array(this.oU), fx: new Float32Array(this.oF),
      ow: new Float32Array(this.oW), skinIndex: new Uint16Array(this.oSI), skinWeight: new Float32Array(this.oSW),
      index: new Uint32Array(this.oI), triangles: this.oI.length / 3,
    };
  }
}

/**
 * Rings of a rounded box between `y0` and `y1`: horizontal corner radius `rh`, bevel radius `rb` at the bottom and
 * `rt` at the top (0 = sharp), `n` bevel steps. The caller may then taper or shift individual rings.
 */
export function boxRings(y0: number, y1: number, hw: number, hd: number, rh: number, rb: number, rt: number, n = 3, cx = 0, cz = 0): Ring[] {
  const rings: Ring[] = [];
  const at = (y: number, inset: number) => rings.push({ y, hw: hw - inset, hd: hd - inset, r: Math.max(rh - inset, 0.0005), cx, cz });
  if (rb > 0) for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI / 2; at(y0 + rb * (1 - Math.cos(a)), rb * (1 - Math.sin(a))); }
  at(y0 + rb, 0);
  at(y1 - rt, 0);
  if (rt > 0) for (let k = 1; k <= n; k++) { const a = (k / n) * Math.PI / 2; at(y1 - rt * (1 - Math.sin(a)), rt * (1 - Math.cos(a))); }
  return rings;
}
