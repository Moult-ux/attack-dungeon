/**
 * Geometry accumulator: everything static on an island (kit models + procedural pieces) is baked into ONE
 * BufferGeometry that uses ONE material (see materials.ts) → one draw call per island chunk.
 *
 * Vertex layout: position, normal, uv (into the KayKit gradient atlas), color (rgb tint × baked AO),
 * glow (x = night-light strength, y = time-of-day threshold at which it switches on).
 */
import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Kit } from './kit';

/** KayKit team colours = a U shift of the roof swatch (atlas column 0, bottom row). */
export const TEAM = { blue: 0, red: 1, yellow: 2, green: 3 } as const;
export type Team = keyof typeof TEAM;

/** Top of the pure white swatch: procedural pieces sample white and take their colour from the vertex colour. */
const WHITE_U = 1.5 / 8, WHITE_V = 0.004;

export interface KitOpts {
  /** Roof / banner colour. A THREE.Color gives a custom roof (keeps the swatch's top→bottom shading). */
  team?: Team | THREE.Color;
  /** Multiplies the whole model. */
  tint?: THREE.Color;
  /** 0..1: share of this model's windows that light up at dusk (default 1). */
  lit?: number;
}

export interface ShapeOpts extends GeoOpts {
  yaw?: number; pitch?: number; roll?: number;
  /** Chamfer radius of a box. */
  bevel?: number;
  sides?: number; open?: boolean;
  /** Faceted shading. */
  flat?: boolean;
  detail?: number;
  scale?: number | [number, number, number];
}

function smoothSphere(g: THREE.BufferGeometry) {
  const P = g.getAttribute('position'), N = g.getAttribute('normal');
  for (let i = 0; i < P.count; i++) { _v.fromBufferAttribute(P, i).normalize(); N.setXYZ(i, _v.x, _v.y, _v.z); }
}

export interface GeoOpts {
  /** Night-light strength (0 = none). */
  glow?: number;
  /** timeOfDay at which the glow switches on (default 0.5). */
  glowAt?: number;
  /** Vertical gradient: colour multiplier at the bottom of the piece (top is 1). */
  shadeBottom?: number;
}

const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _nm = new THREE.Matrix3(), _c = new THREE.Color();
const _white = new THREE.Color(1, 1, 1);
const _m2 = new THREE.Matrix4();

/** Tiny deterministic RNG (mulberry32) so the city is identical on every load. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export class Builder {
  private pos: number[] = [];
  private nor: number[] = [];
  private uv: number[] = [];
  private col: number[] = [];
  private glow: number[] = [];
  private idx: number[] = [];
  private rand = rng(1234);
  private stack: THREE.Matrix4[] = [];
  private top: THREE.Matrix4 | null = null;

  constructor(private kit: Kit) {}

  /** Everything added inside `fn` is additionally transformed by `m` (nestable). */
  with(m: THREE.Matrix4, fn: () => void): this {
    const prev = this.top;
    this.top = prev ? prev.clone().multiply(m) : m;
    this.stack.push(this.top);
    fn();
    this.stack.pop();
    this.top = prev;
    return this;
  }
  private world(m: THREE.Matrix4 | null): THREE.Matrix4 | null {
    if (!this.top) return m;
    return m ? _m2.multiplyMatrices(this.top, m).clone() : this.top;
  }
  /** Current transform applied to a local point (for fx / colliders placed alongside geometry). */
  point(x: number, y: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
    out.set(x, y, z); if (this.top) out.applyMatrix4(this.top); return out;
  }
  matrix(m: THREE.Matrix4): THREE.Matrix4 { return this.top ? this.top.clone().multiply(m) : m; }

  get triangles() { return this.idx.length / 3; }
  get empty() { return this.idx.length === 0; }

  /** Append a kit model (model units × the matrix). */
  kitModel(name: string, m0: THREE.Matrix4, o: KitOpts = {}): this {
    const m = this.world(m0)!;
    const g = this.kit.geometry(name);
    const P = g.getAttribute('position'), N = g.getAttribute('normal'), U = g.getAttribute('uv'), C = g.getAttribute('color'), I = g.getIndex()!;
    const base = this.pos.length / 3;
    _nm.getNormalMatrix(m);
    const flip = m.determinant() < 0;
    const teamShift = typeof o.team === 'string' ? TEAM[o.team] / 8 : 0;
    const custom = o.team instanceof THREE.Color ? o.team : null;
    const tint = o.tint ?? _white;
    const lit = o.lit ?? 1;
    // Windows of one model switch on together-ish: a base threshold per model + a little per-pane variation.
    const modelAt = 0.42 + this.rand() * 0.3;
    const modelLit = this.rand() < lit;
    for (let i = 0; i < P.count; i++) {
      _v.fromBufferAttribute(P, i).applyMatrix4(m); this.pos.push(_v.x, _v.y, _v.z);
      _n.fromBufferAttribute(N, i).applyMatrix3(_nm).normalize(); this.nor.push(_n.x, _n.y, _n.z);
      let u = U.getX(i), v = U.getY(i);
      const ao = C ? C.getX(i) : 1;
      let r = ao * tint.r, gg = ao * tint.g, b = ao * tint.b;
      const sx = Math.floor(u * 8), sy = Math.floor(v * 4);
      if (sx === 0 && sy === 3) {
        if (custom) { const t = (v - 0.75) * 4; const k = 1 - 0.5 * t; u = WHITE_U; v = WHITE_V; r *= custom.r * k; gg *= custom.g * k; b *= custom.b * k; }
        else u += teamShift;
      }
      this.uv.push(u, v);
      this.col.push(r, gg, b);
      // COLOR_0.a = window-pane mask baked by tools/build-assets.mjs
      const w = C && C.itemSize > 3 ? C.getW(i) : 0;
      this.glow.push(modelLit ? w : 0, modelAt + (w > 0 ? ((i * 7919) % 13) * 0.006 : 0));
    }
    if (flip) for (let i = 0; i < I.count; i += 3) this.idx.push(base + I.getX(i), base + I.getX(i + 2), base + I.getX(i + 1));
    else for (let i = 0; i < I.count; i++) this.idx.push(base + I.getX(i));
    return this;
  }

  /** Append any geometry in a flat colour (linear-sRGB handled by THREE.Color). */
  geo(g: THREE.BufferGeometry, m0: THREE.Matrix4 | null, color: THREE.ColorRepresentation, o: GeoOpts = {}): this {
    const m = this.world(m0);
    const P = g.getAttribute('position'), N = g.getAttribute('normal'), I = g.getIndex();
    const C = g.getAttribute('color');
    const base = this.pos.length / 3;
    if (m) _nm.getNormalMatrix(m);
    _c.set(color);
    const glow = o.glow ?? 0, glowAt = o.glowAt ?? 0.5;
    let y0 = 0, y1 = 1;
    if (o.shadeBottom !== undefined) { g.computeBoundingBox(); y0 = g.boundingBox!.min.y; y1 = Math.max(g.boundingBox!.max.y, y0 + 1e-4); }
    for (let i = 0; i < P.count; i++) {
      _v.fromBufferAttribute(P, i);
      let k = 1;
      if (o.shadeBottom !== undefined) k = o.shadeBottom + (1 - o.shadeBottom) * ((_v.y - y0) / (y1 - y0));
      if (m) _v.applyMatrix4(m);
      this.pos.push(_v.x, _v.y, _v.z);
      _n.fromBufferAttribute(N, i); if (m) _n.applyMatrix3(_nm).normalize();
      this.nor.push(_n.x, _n.y, _n.z);
      this.uv.push(WHITE_U, WHITE_V);
      if (C) this.col.push(_c.r * k * C.getX(i), _c.g * k * C.getY(i), _c.b * k * C.getZ(i));
      else this.col.push(_c.r * k, _c.g * k, _c.b * k);
      this.glow.push(glow, glowAt);
    }
    const flip = m ? m.determinant() < 0 : false;
    const n = I ? I.count : P.count;
    for (let i = 0; i < n; i += 3) {
      const a = I ? I.getX(i) : i, b = I ? I.getX(i + 1) : i + 1, c = I ? I.getX(i + 2) : i + 2;
      if (flip) this.idx.push(base + a, base + c, base + b); else this.idx.push(base + a, base + b, base + c);
    }
    return this;
  }

  // ---- procedural shapes (centre-based unless noted) ----
  box(x: number, y: number, z: number, w: number, h: number, d: number, color: THREE.ColorRepresentation, o: ShapeOpts = {}): this {
    const g = o.bevel ? new RoundedBoxGeometry(w, h, d, 1, Math.min(o.bevel, w / 2.01, h / 2.01, d / 2.01)) : new THREE.BoxGeometry(w, h, d);
    return this.geo(g, trs(x, y, z, o.yaw ?? 0, 1, o.pitch ?? 0, o.roll ?? 0), color, o);
  }
  /** Vertical cylinder / cone standing on y0. */
  cyl(x: number, y0: number, z: number, rBot: number, rTop: number, h: number, color: THREE.ColorRepresentation, o: ShapeOpts = {}): this {
    let g: THREE.BufferGeometry = new THREE.CylinderGeometry(rTop, rBot, h, o.sides ?? 10, 1, o.open ?? false);
    if (o.flat) { g = g.toNonIndexed(); g.computeVertexNormals(); }
    return this.geo(g, trs(x, y0 + h / 2, z, o.yaw ?? 0, 1, o.pitch ?? 0, o.roll ?? 0), color, o);
  }
  /** Cylinder centred at (x, y, z) whose axis is the local Z (a disc / drum facing forward). */
  drum(x: number, y: number, z: number, r: number, len: number, color: THREE.ColorRepresentation, o: ShapeOpts = {}): this {
    const g = new THREE.CylinderGeometry(r, r, len, o.sides ?? 12, 1, false);
    g.rotateX(Math.PI / 2);
    return this.geo(g, trs(x, y, z, o.yaw ?? 0, o.scale ?? 1, o.pitch ?? 0, o.roll ?? 0), color, o);
  }
  /** Surface of revolution; profile = [radius, height] pairs from bottom to top, placed with its y = 0 at y0. */
  lathe(x: number, y0: number, z: number, profile: readonly (readonly [number, number])[], color: THREE.ColorRepresentation, o: ShapeOpts = {}): this {
    let g: THREE.BufferGeometry = new THREE.LatheGeometry(profile.map((p) => new THREE.Vector2(Math.max(p[0], 1e-4), p[1])), o.sides ?? 12);
    if (o.flat) { g = g.toNonIndexed(); g.computeVertexNormals(); }
    return this.geo(g, trs(x, y0, z, o.yaw ?? 0, o.scale ?? 1, o.pitch ?? 0, o.roll ?? 0), color, o);
  }
  /** Faceted blob (icosphere), optionally squashed. */
  blob(x: number, y: number, z: number, r: number, color: THREE.ColorRepresentation, o: ShapeOpts = {}): this {
    const g = new THREE.IcosahedronGeometry(r, o.detail ?? 1);
    if (!o.flat) { /* icosahedron is non-indexed and faceted by default; smooth it */ smoothSphere(g); }
    return this.geo(g, trs(x, y, z, o.yaw ?? 0, o.scale ?? 1, o.pitch ?? 0, o.roll ?? 0), color, o);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    const count = this.pos.length / 3;
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    // Normals as normalized int8 ×4 and colours as uint8: half the vertex memory of floats.
    const nrm = new Int8Array(count * 4);
    for (let i = 0; i < count; i++) { nrm[i * 4] = Math.round(this.nor[i * 3] * 127); nrm[i * 4 + 1] = Math.round(this.nor[i * 3 + 1] * 127); nrm[i * 4 + 2] = Math.round(this.nor[i * 3 + 2] * 127); }
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 4, true));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('glow', new THREE.Float32BufferAttribute(this.glow, 2));
    g.setIndex(count > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    this.pos = []; this.nor = []; this.uv = []; this.col = []; this.glow = []; this.idx = [];
    return g;
  }
}

/** Compose a TRS matrix: position, yaw (radians around Y), uniform or per-axis scale. */
export function trs(x: number, y: number, z: number, yaw = 0, s: number | [number, number, number] = 1, pitch = 0, roll = 0): THREE.Matrix4 {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, roll, 'YXZ'));
  const sc = typeof s === 'number' ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s);
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, sc);
}
