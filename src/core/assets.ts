import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Assets } from './types';

export function createAssets(): Assets {
  const gltfLoader = new GLTFLoader();
  const texLoader = new THREE.TextureLoader();
  const gltfCache = new Map<string, Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>>();
  const texCache = new Map<string, Promise<THREE.Texture>>();
  const url = (path: string) => `${import.meta.env.BASE_URL}assets/${path.replace(/^\/+/, '')}`;
  return {
    url,
    gltf(path) {
      let p = gltfCache.get(path);
      if (!p) {
        p = gltfLoader.loadAsync(url(path)).then((g) => ({ scene: g.scene as unknown as THREE.Group, animations: g.animations }));
        gltfCache.set(path, p);
      }
      return p;
    },
    texture(path) {
      let p = texCache.get(path);
      if (!p) { p = texLoader.loadAsync(url(path)); texCache.set(path, p); }
      return p;
    },
  };
}
