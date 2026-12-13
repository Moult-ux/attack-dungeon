import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Assets } from './types';

/**
 * Some hosts only serve a fixed list of file types and refuse .glb. For those, `npm run build:artifact`
 * ships each model as `<name>.glb.json` — `{ "glb": "<base64 of the GLB>" }` — and sets VITE_PACK_GLB=1.
 */
const PACKED = import.meta.env.VITE_PACK_GLB === '1';

async function loadPacked(loader: GLTFLoader, glbUrl: string) {
  const res = await fetch(`${glbUrl}.json`);
  if (!res.ok) throw new Error(`${glbUrl}.json: HTTP ${res.status}`);
  const { glb } = (await res.json()) as { glb: string };
  const bin = atob(glb);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  // GLTFLoader picks its texture loader synchronously inside parse(). Hide createImageBitmap for that instant so it
  // uses plain <img> elements on blob: URLs (always allowed) instead of fetch(blob:), which a strict CSP may refuse.
  const g = globalThis as any;
  const cib = g.createImageBitmap;
  g.createImageBitmap = undefined;
  try {
    return loader.parseAsync(bytes.buffer, ''); // the parser (and its texture loader) is created before this returns
  } finally {
    g.createImageBitmap = cib;
  }
}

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
        p = (PACKED ? loadPacked(gltfLoader, url(path)) : gltfLoader.loadAsync(url(path)))
          .then((g) => ({ scene: g.scene as unknown as THREE.Group, animations: g.animations }));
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
