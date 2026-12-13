// STUB — replaced by the player agent (three-mesh-bvh).
import * as THREE from 'three/webgpu';
import type { CollisionWorld } from '../core/types';

export function createCollisionWorld(): CollisionWorld {
  const meshes: THREE.Object3D[] = [];
  const ray = new THREE.Raycaster();
  return {
    addStatic(root) { root.updateMatrixWorld(true); root.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o); }); },
    build() {},
    raycast(origin, dir, maxDistance) {
      ray.set(origin, dir); ray.far = maxDistance;
      const hit = ray.intersectObjects(meshes, false)[0];
      if (!hit) return null;
      const normal = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : new THREE.Vector3(0, 1, 0);
      return { point: hit.point, normal, distance: hit.distance };
    },
  };
}
