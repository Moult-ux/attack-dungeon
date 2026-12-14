import type * as THREE from 'three/webgpu';

export interface DisposeOptions {
  /** Also dispose the geometries (only for geometries this hero created itself — never for `ctx.assets` ones). */
  geometries?: boolean;
  /** Also dispose the textures referenced by classic material slots (only for textures this hero generated itself). */
  textures?: boolean;
}

/**
 * Frees the GPU side of everything under `root`: materials always (a hero creates its own), skeletons (bone
 * textures), and on request geometries / textures. Detaches `root` from its parent.
 */
export function disposeObject(root: THREE.Object3D, o: DisposeOptions = {}): void {
  root.removeFromParent();
  const seen = new Set<unknown>();
  root.traverse((obj) => {
    const mesh = obj as THREE.SkinnedMesh;
    if (!mesh.isMesh) return;
    if (mesh.isSkinnedMesh && mesh.skeleton && !seen.has(mesh.skeleton)) { seen.add(mesh.skeleton); mesh.skeleton.dispose(); }
    if (o.geometries && mesh.geometry && !seen.has(mesh.geometry)) { seen.add(mesh.geometry); mesh.geometry.dispose(); }
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (!m || seen.has(m)) continue;
      seen.add(m);
      if (o.textures) for (const v of Object.values(m)) { const t = v as THREE.Texture; if (t && t.isTexture && !seen.has(t)) { seen.add(t); t.dispose(); } }
      m.dispose();
    }
  });
}
