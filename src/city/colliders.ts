/**
 * Collision proxies. Everything ends up in ONE invisible mesh whose geometry is already in world space
 * (identity transform), registered once with ctx.collision.addStatic().
 *
 * Kit models get an automatic "hull": a coarse height field rasterised from the render mesh (smooth roof you can
 * land on and slide off, vertical walls along the footprint) — ~200–400 triangles instead of thousands.
 */
import * as THREE from 'three/webgpu';
import type { LevelData } from '../core/level';
import type { Kit } from './kit';

interface Hull { pos: Float32Array; idx: Uint16Array | Uint32Array }

const _v = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();

/** Height-field hull of a geometry (in the geometry's own units). `cell` = grid resolution in the same units. */
function buildHull(g: THREE.BufferGeometry, cell: number, minHeight: number): Hull {
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  const nx = Math.max(1, Math.min(16, Math.ceil((bb.max.x - bb.min.x) / cell)));
  const nz = Math.max(1, Math.min(16, Math.ceil((bb.max.z - bb.min.z) / cell)));
  const cx = (bb.max.x - bb.min.x) / nx, cz = (bb.max.z - bb.min.z) / nz;
  const h = new Float32Array(nx * nz).fill(-Infinity);
  const P = g.getAttribute('position'), I = g.getIndex()!;
  const splat = (p: THREE.Vector3) => {
    const i = Math.min(nx - 1, Math.max(0, Math.floor((p.x - bb.min.x) / cx)));
    const j = Math.min(nz - 1, Math.max(0, Math.floor((p.z - bb.min.z) / cz)));
    if (p.y > h[j * nx + i]) h[j * nx + i] = p.y;
  };
  const step = Math.min(cx, cz) * 0.45;
  for (let t = 0; t < I.count; t += 3) {
    _a.fromBufferAttribute(P, I.getX(t)); _b.fromBufferAttribute(P, I.getX(t + 1)); _c.fromBufferAttribute(P, I.getX(t + 2));
    const n = Math.max(1, Math.ceil(Math.max(_a.distanceTo(_b), _b.distanceTo(_c), _c.distanceTo(_a)) / step));
    for (let u = 0; u <= n; u++) for (let w = 0; w <= n - u; w++) {
      const fu = u / n, fw = w / n;
      _v.copy(_a).multiplyScalar(1 - fu - fw).addScaledVector(_b, fu).addScaledVector(_c, fw);
      splat(_v);
    }
  }
  const occ = (i: number, j: number) => i >= 0 && j >= 0 && i < nx && j < nz && h[j * nx + i] > minHeight;
  // Corner heights: max of the occupied cells around the corner, so roof edges keep their height.
  const corner = (i: number, j: number) => {
    let m = 0;
    for (let dj = -1; dj <= 0; dj++) for (let di = -1; di <= 0; di++) if (occ(i + di, j + dj)) m = Math.max(m, h[(j + dj) * nx + (i + di)]);
    return m;
  };
  const pos: number[] = [], idx: number[] = [];
  const quad = (p: number[][]) => { const b = pos.length / 3; for (const q of p) pos.push(q[0], q[1], q[2]); idx.push(b, b + 1, b + 2, b, b + 2, b + 3); };
  const X = (i: number) => bb.min.x + i * cx, Z = (j: number) => bb.min.z + j * cz;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    if (!occ(i, j)) continue;
    const h00 = corner(i, j), h10 = corner(i + 1, j), h01 = corner(i, j + 1), h11 = corner(i + 1, j + 1);
    quad([[X(i), h00, Z(j)], [X(i), h01, Z(j + 1)], [X(i + 1), h11, Z(j + 1)], [X(i + 1), h10, Z(j)]]); // top (CCW seen from above)
    if (!occ(i - 1, j)) quad([[X(i), 0, Z(j)], [X(i), 0, Z(j + 1)], [X(i), h01, Z(j + 1)], [X(i), h00, Z(j)]]);
    if (!occ(i + 1, j)) quad([[X(i + 1), 0, Z(j + 1)], [X(i + 1), 0, Z(j)], [X(i + 1), h10, Z(j)], [X(i + 1), h11, Z(j + 1)]]);
    if (!occ(i, j - 1)) quad([[X(i + 1), 0, Z(j)], [X(i), 0, Z(j)], [X(i), h00, Z(j)], [X(i + 1), h10, Z(j)]]);
    if (!occ(i, j + 1)) quad([[X(i), 0, Z(j + 1)], [X(i + 1), 0, Z(j + 1)], [X(i + 1), h11, Z(j + 1)], [X(i), h01, Z(j + 1)]]);
  }
  return { pos: new Float32Array(pos), idx: new Uint16Array(idx) };
}

export interface ClearZone { x: number; z: number; r: number; label: string }

/** The places the brief wants free and walkable. */
export function clearZones(level: LevelData): ClearZone[] {
  const z: ClearZone[] = [];
  for (const c of level.crystals) if (!c.airborne) z.push({ x: c.position[0], z: c.position[2], r: 3, label: `crystal ${c.id}` });
  for (const u of level.updrafts) z.push({ x: u.base[0], z: u.base[2], r: u.radius + 3, label: `updraft ${u.id}` });
  for (const i of level.islands) z.push({ x: i.respawn[0], z: i.respawn[2], r: 3, label: `respawn ${i.id}` });
  z.push({ x: level.spawn.position[0], z: level.spawn.position[2], r: 3, label: 'spawn' });
  // the golden rug in front of « Chez Chouette » (the shop's own dais is registered without the check)
  if (!level.zombies) z.push({ x: level.shop.rug.position[0], z: level.shop.rug.position[2], r: 1.3, label: 'shop rug' });
  // « La Nuit des Zombies »: weapon caches, potions and zombie spawn points keep 1.5 m of free ground around them
  // (the crossbow cache stands on the watchtower platform, whose own colliders are registered without the check)
  const zl = level.zombies;
  if (zl) {
    for (const c of zl.caches) z.push({ x: c.position[0], z: c.position[2], r: 1.5, label: `cache ${c.id}` });
    for (const p of zl.potions) z.push({ x: p.position[0], z: p.position[2], r: 1.5, label: `potion ${p.id}` });
    for (const s of zl.spawns) z.push({ x: s.position[0], z: s.position[2], r: 1.5, label: `spawn ${s.id}` });
  }
  for (const b of level.bridges) { z.push({ x: b.from[0], z: b.from[2], r: 4, label: `bridge ${b.id} from` }); z.push({ x: b.to[0], z: b.to[2], r: 4, label: `bridge ${b.id} to` }); }
  return z;
}

export class Colliders {
  private pos: number[] = [];
  private idx: number[] = [];
  private hulls = new Map<string, Hull>();
  private zones: ClearZone[];
  /** Filled in dev builds: human-readable clearance violations. */
  readonly violations: string[] = [];
  private box = new THREE.BoxGeometry(1, 1, 1);

  constructor(private kit: Kit, level: LevelData, private topY: (x: number, z: number) => number) {
    this.zones = clearZones(level);
  }

  private append(P: ArrayLike<number>, I: ArrayLike<number>, m: THREE.Matrix4, label: string, check = true) {
    const base = this.pos.length / 3;
    const flip = m.determinant() < 0;
    let minY = Infinity;
    const first = this.pos.length;
    for (let i = 0; i < P.length; i += 3) { _v.set(P[i], P[i + 1], P[i + 2]).applyMatrix4(m); this.pos.push(_v.x, _v.y, _v.z); minY = Math.min(minY, _v.y); }
    for (let i = 0; i < I.length; i += 3) { if (flip) this.idx.push(base + I[i], base + I[i + 2], base + I[i + 1]); else this.idx.push(base + I[i], base + I[i + 1], base + I[i + 2]); }
    if (check && import.meta.env.DEV) {
      // Only things that reach down to the ground can block a walking player.
      for (const z of this.zones) {
        const ground = this.topY(z.x, z.z);
        if (minY > ground + 2.6) continue;
        for (let i = first; i < this.pos.length; i += 3) {
          if (this.pos[i + 1] > ground + 2.6) continue;
          const d = Math.hypot(this.pos[i] - z.x, this.pos[i + 2] - z.z);
          if (d < z.r) { this.violations.push(`${label} is ${(z.r - d).toFixed(2)} m inside the clear zone of ${z.label}`); break; }
        }
      }
    }
  }

  /** Automatic hull of a kit model placed with matrix `m` (model units → world). */
  kitHull(name: string, m: THREE.Matrix4, cellMetres = 0.7): this {
    const scale = _v.setFromMatrixScale(m).x;
    const key = `${name}@${(cellMetres / scale).toFixed(3)}`;
    let hull = this.hulls.get(key);
    if (!hull) { hull = buildHull(this.kit.geometry(name), cellMetres / scale, 0.2 / scale); this.hulls.set(key, hull); }
    this.append(hull.pos, hull.idx, m, name);
    return this;
  }

  /** Solid box: centre matrix × unit cube scaled by (sx, sy, sz). */
  boxAt(x: number, y: number, z: number, sx: number, sy: number, sz: number, yaw = 0, label = 'box', check = true): this {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(sx, sy, sz));
    this.append(this.box.getAttribute('position').array, this.box.getIndex()!.array, m, label, check);
    return this;
  }

  /** Any low-poly geometry (indexed), already shaped; `m` places it. */
  mesh(g: THREE.BufferGeometry, m: THREE.Matrix4, label = 'mesh', check = true): this {
    const idx = g.getIndex();
    const P = g.getAttribute('position');
    const I = idx ? idx.array : Array.from({ length: P.count }, (_, i) => i);
    this.append(P.array, I, m, label, check);
    return this;
  }

  /** Vertical cylinder (8-sided by default) from y0 to y1. */
  cylinder(x: number, z: number, y0: number, y1: number, r: number, label = 'cylinder', sides = 8, check = true): this {
    const g = new THREE.CylinderGeometry(r, r, y1 - y0, sides, 1, false);
    this.mesh(g, new THREE.Matrix4().makeTranslation(x, (y0 + y1) / 2, z), label, check);
    g.dispose();
    return this;
  }

  get triangles() { return this.idx.length / 3; }

  build(): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setIndex(new THREE.Uint32BufferAttribute(this.idx, 1));
    g.computeVertexNormals(); g.computeBoundingBox(); g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xff00ff, wireframe: true }));
    mesh.name = 'city-colliders';
    mesh.visible = false;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrixWorld(true);
    return mesh;
  }
}
