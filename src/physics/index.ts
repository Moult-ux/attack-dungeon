/**
 * Static collision world on three-mesh-bvh.
 *
 * Everything registered with addStatic() is baked (world space, positions only) into ONE merged geometry with
 * one BVH. All queries are double-sided and allocation-free except the public `raycast()` of the contract,
 * which returns a fresh RayHit the caller may keep.
 *
 * Extra methods used by the player controller and the camera rig (cast `ctx.collision` to `BvhCollisionWorld`):
 *   raycastInto()     ray query writing into a caller-owned hit
 *   resolveCapsule()  pushes a capsule out of the geometry (depenetration), reports what it touched
 */
import * as THREE from 'three/webgpu';
import { MeshBVH, type ExtendedTriangle } from 'three-mesh-bvh';
import type { CollisionWorld, RayHit } from '../core/types';

export interface CapsuleContact {
  /** Something was touched. */
  hit: boolean;
  /** Total displacement applied to the capsule. */
  push: THREE.Vector3;
  /** Touched a surface facing down (ceiling / overhang). */
  ceiling: boolean;
}

export const createRayHit = (): RayHit => ({ point: new THREE.Vector3(), normal: new THREE.Vector3(0, 1, 0), distance: 0 });

export class BvhCollisionWorld implements CollisionWorld {
  private meshes: THREE.Mesh[] = [];
  private bvh: MeshBVH | null = null;
  private built = false;
  private dirty = false;
  /** Number of triangles in the merged collision geometry (debug / budgets). */
  triangleCount = 0;

  // -- ray query scratch
  private ray = new THREE.Ray();
  private rayMax = 0;
  private rayBest = 0;
  private rayNormal = new THREE.Vector3();
  private v0 = new THREE.Vector3();
  private v1 = new THREE.Vector3();

  // -- capsule query scratch
  private box = new THREE.Box3();
  private seg = new THREE.Line3();
  private capR = 0;
  private capFlatten = 0;
  private capCeiling = false;
  private capHit = false;
  private triPoint = new THREE.Vector3();
  private capPoint = new THREE.Vector3();
  private dir = new THREE.Vector3();
  private startBefore = new THREE.Vector3();

  private readonly rayCallbacks = {
    boundsTraverseOrder: (box: THREE.Box3) => box.distanceToPoint(this.ray.origin),
    intersectsBounds: (box: THREE.Box3, _isLeaf: boolean, score: number | undefined) => {
      // `score` is the distance returned by boundsTraverseOrder.
      if (score !== undefined && score > this.rayBest) return false;
      return this.ray.intersectsBox(box);
    },
    intersectsTriangle: (tri: ExtendedTriangle) => {
      const p = this.ray.intersectTriangle(tri.a, tri.b, tri.c, false, this.v0);
      if (!p) return false;
      const d = p.distanceTo(this.ray.origin);
      if (d < this.rayBest) {
        this.rayBest = d;
        tri.getNormal(this.rayNormal);
      }
      return false;
    },
  };

  private readonly capsuleCallbacks = {
    intersectsBounds: (box: THREE.Box3) => box.intersectsBox(this.box),
    intersectsTriangle: (tri: ExtendedTriangle) => {
      const dist = tri.closestPointToSegment(this.seg, this.triPoint, this.capPoint);
      if (dist >= this.capR) return false;
      const dir = this.dir;
      if (dist > 1e-5) dir.subVectors(this.capPoint, this.triPoint).divideScalar(dist);
      else {
        // The axis itself touches the triangle: leave along the face normal, on the side the capsule came from.
        tri.getNormal(dir);
        if (dir.dot(this.v1.subVectors(this.startBefore, this.triPoint)) < 0) dir.negate();
      }
      let depth = this.capR - dist;
      if (dir.y < -0.05) this.capCeiling = true;
      // Surfaces that face upward but are too steep to stand on act as walls: push out horizontally only,
      // otherwise walking into them would ratchet the capsule upward.
      if (dir.y > 0.02 && dir.y < this.capFlatten) {
        const h = Math.hypot(dir.x, dir.z);
        if (h > 0.2) { depth = Math.min(depth / h, this.capR); dir.set(dir.x / h, 0, dir.z / h); }
      }
      this.seg.start.addScaledVector(dir, depth);
      this.seg.end.addScaledVector(dir, depth);
      this.capHit = true;
      return false;
    },
  };

  addStatic(root: THREE.Object3D): void {
    root.updateWorldMatrix(true, true);
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.geometry?.attributes?.position && !this.meshes.includes(m)) this.meshes.push(m);
    });
    // Late registrations (after build) are picked up lazily by the next query.
    if (this.built) this.dirty = true;
  }

  build(): void {
    this.built = true;
    this.dirty = false;
    const _m = new THREE.Matrix4(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
    const _ab = new THREE.Vector3(), _ac = new THREE.Vector3();
    const out: number[] = [];
    const pushTris = (geo: THREE.BufferGeometry, matrix: THREE.Matrix4) => {
      const pos = geo.attributes.position;
      const index = geo.index;
      const n = index ? index.count : pos.count;
      for (let i = 0; i + 2 < n; i += 3) {
        const ia = index ? index.getX(i) : i, ib = index ? index.getX(i + 1) : i + 1, ic = index ? index.getX(i + 2) : i + 2;
        _a.fromBufferAttribute(pos, ia).applyMatrix4(matrix);
        _b.fromBufferAttribute(pos, ib).applyMatrix4(matrix);
        _c.fromBufferAttribute(pos, ic).applyMatrix4(matrix);
        // Skip degenerate triangles (they have no normal and can only cause trouble).
        if (_ab.subVectors(_b, _a).cross(_ac.subVectors(_c, _a)).lengthSq() < 1e-12) continue;
        if (!Number.isFinite(_a.x + _a.y + _a.z + _b.x + _b.y + _b.z + _c.x + _c.y + _c.z)) continue;
        out.push(_a.x, _a.y, _a.z, _b.x, _b.y, _b.z, _c.x, _c.y, _c.z);
      }
    };
    for (const mesh of this.meshes) {
      mesh.updateWorldMatrix(true, false);
      const inst = mesh as THREE.InstancedMesh;
      if (inst.isInstancedMesh) {
        for (let i = 0; i < inst.count; i++) {
          inst.getMatrixAt(i, _m);
          pushTris(mesh.geometry, _m.premultiply(mesh.matrixWorld));
        }
      } else pushTris(mesh.geometry, mesh.matrixWorld);
    }
    this.triangleCount = out.length / 9;
    if (!out.length) { this.bvh = null; return; }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(out), 3));
    this.bvh = new MeshBVH(geo, { targetLeafSize: 8, verbose: false } as any);
  }

  private ready(): MeshBVH | null {
    if (this.dirty) this.build();
    return this.bvh;
  }

  /** Allocation-free ray query. `dir` must be normalized. The normal always faces the ray origin. */
  raycastInto(origin: THREE.Vector3, dir: THREE.Vector3, maxDistance: number, out: RayHit): boolean {
    const bvh = this.ready();
    if (!bvh) return false;
    this.ray.origin.copy(origin);
    this.ray.direction.copy(dir);
    this.rayMax = maxDistance;
    this.rayBest = maxDistance;
    bvh.shapecast(this.rayCallbacks as any);
    if (this.rayBest >= this.rayMax) return false;
    out.distance = this.rayBest;
    out.point.copy(origin).addScaledVector(dir, this.rayBest);
    out.normal.copy(this.rayNormal);
    if (out.normal.dot(dir) > 0) out.normal.negate();
    return true;
  }

  raycast(origin: THREE.Vector3, dir: THREE.Vector3, maxDistance: number): RayHit | null {
    const hit = createRayHit();
    return this.raycastInto(origin, dir, maxDistance, hit) ? hit : null;
  }

  /**
   * Pushes the capsule (segment `start`–`end`, `radius`) out of the static world. `start` and `end` are moved in place.
   * `steepCos`: upward-facing contacts whose normal.y is below this value are treated as walls (horizontal push only).
   */
  resolveCapsule(start: THREE.Vector3, end: THREE.Vector3, radius: number, steepCos: number, out: CapsuleContact): CapsuleContact {
    out.hit = false; out.ceiling = false; out.push.set(0, 0, 0);
    const bvh = this.ready();
    if (!bvh) return out;
    this.startBefore.copy(start);
    this.capR = radius; this.capFlatten = steepCos;
    this.capHit = false; this.capCeiling = false;
    this.seg.start.copy(start); this.seg.end.copy(end);
    // A few passes so corners (two or three surfaces at once) settle.
    for (let pass = 0; pass < 3; pass++) {
      const before = this.v0.copy(this.seg.start);
      this.box.makeEmpty().expandByPoint(this.seg.start).expandByPoint(this.seg.end);
      this.box.min.addScalar(-radius); this.box.max.addScalar(radius);
      const hadHit: boolean = this.capHit;
      this.capHit = false;
      bvh.shapecast(this.capsuleCallbacks as any);
      const moved = this.capHit && before.distanceToSquared(this.seg.start) > 1e-10;
      this.capHit = this.capHit || hadHit;
      if (!moved) break;
    }
    if (this.capHit) {
      out.hit = true; out.ceiling = this.capCeiling;
      out.push.subVectors(this.seg.start, start);
      start.copy(this.seg.start); end.copy(this.seg.end);
    }
    return out;
  }
}

export function createCollisionWorld(): CollisionWorld {
  return new BvhCollisionWorld();
}
