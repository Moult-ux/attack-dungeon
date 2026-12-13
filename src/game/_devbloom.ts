// DEV ONLY (never committed): swaps the stub renderer for a bloom pipeline so glow can be judged.
// Usage from tools/shot.mjs: --eval "import('/src/game/_devbloom.ts').then(m => m.enable(__game.ctx))"
import * as THREE from 'three/webgpu';
import { pass } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';

export function enable(ctx: any, strength = 0.55, radius = 0.6, threshold = 1.0, sky?: number, light?: number) {
  const pipeline = new THREE.RenderPipeline(ctx.render.renderer);
  const scenePass = pass(ctx.scene, ctx.camera);
  const color = scenePass.getTextureNode('output');
  pipeline.outputNode = color.add(bloom(color, strength, radius, threshold));
  ctx.render.render = () => pipeline.render();
  if (sky !== undefined) dusk(ctx, sky, light);
}

/** Fake dusk in the stub world: dark violet sky, dim warm light. */
export function dusk(ctx: any, sky = 0x2a2350, light = 0.35) {
  ctx.scene.background = new THREE.Color(sky);
  if (ctx.scene.fog) ctx.scene.fog.color = new THREE.Color(sky);
  ctx.scene.traverse((o: any) => { if (o.isLight) o.intensity *= light; });
  ctx.env.timeOfDay = ctx.env.timeOfDayTarget = 1;
}
