/**
 * The packed KayKit models (public/assets/kit.glb, built by tools/build-assets.mjs).
 * Geometry is in MODEL units (miniature); multiply by KIT_SCALE to get metres.
 */
import * as THREE from 'three/webgpu';
import type { GameContext } from '../core/types';

/** One global scale: a kit door (≈0.25 units) becomes ≈2 m, a small house ≈ 6.5 m wide. */
export const KIT_SCALE = 8;

export interface Kit {
  atlas: THREE.Texture;
  geometry(name: string): THREE.BufferGeometry;
  /** Pivot of a split part (e.g. 'windmill_fan') inside its parent model, model units. */
  pivot(name: string): THREE.Vector3;
  has(name: string): boolean;
  names(): string[];
}

export async function loadKit(ctx: GameContext): Promise<Kit> {
  const { scene } = await ctx.assets.gltf('kit.glb');
  const geos = new Map<string, THREE.BufferGeometry>();
  const pivots = new Map<string, THREE.Vector3>();
  let atlas: THREE.Texture | null = null;
  for (const child of scene.children) {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) continue;
    geos.set(mesh.name, mesh.geometry);
    pivots.set(mesh.name, mesh.position.clone());
    atlas ??= (mesh.material as THREE.MeshStandardMaterial).map;
  }
  if (!atlas) throw new Error('kit.glb: atlas texture missing');
  // A gradient atlas: no mipmaps (swatches would bleed into each other), plain bilinear.
  atlas.generateMipmaps = false;
  atlas.minFilter = THREE.LinearFilter; atlas.magFilter = THREE.LinearFilter;
  atlas.wrapS = atlas.wrapT = THREE.ClampToEdgeWrapping;
  atlas.needsUpdate = true;
  return {
    atlas,
    geometry(name) { const g = geos.get(name); if (!g) throw new Error(`kit: unknown model "${name}"`); return g; },
    pivot(name) { return pivots.get(name) ?? new THREE.Vector3(); },
    has: (name) => geos.has(name),
    names: () => [...geos.keys()],
  };
}
