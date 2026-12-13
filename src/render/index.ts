// STUB — replaced by the render agent.
import * as THREE from 'three/webgpu';
import type { GameContext, RenderBundle } from '../core/types';

export async function createRender(ctx: GameContext): Promise<RenderBundle> {
  const forceWebGL = new URLSearchParams(location.search).get('webgl') === '1';
  const renderer = new THREE.WebGPURenderer({ canvas: ctx.canvas, antialias: true, forceWebGL });
  await renderer.init();
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = ctx.quality.shadows;
  const backend = (renderer.backend as any).isWebGPUBackend ? 'webgpu' : 'webgl2';
  const resize = () => {
    renderer.setPixelRatio(Math.min(devicePixelRatio, ctx.quality.maxPixelRatio));
    renderer.setSize(innerWidth, innerHeight, false);
  };
  return { renderer, backend, resize, render: () => renderer.render(ctx.scene, ctx.camera) };
}
