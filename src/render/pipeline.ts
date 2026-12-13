/**
 * Post-processing pipeline (TSL RenderPipeline of r187).
 *
 *   scene pass (HDR half-float, 4x MSAA) → soft bloom chain → ONE composite quad:
 *   bloom add → exposure → tone mapping → grade → vignette → sRGB → dither
 *
 *   'basic' (phones)  : quarter-resolution 4-level bloom with 4-tap filters
 *   'full'            : half-resolution 6-level bloom with 13-tap / tent filters
 *
 * Ambient occlusion (GTAO) was evaluated for the 'high' tier and rejected: with depth-reconstructed normals it draws
 * dotted dark outlines on every silhouette and stipples round surfaces on both backends; fixing that needs a normal
 * MRT attachment on the multisampled pass plus a denoise pass (more GPU time than the rest of the chain together),
 * and it would still print through everything that does not write depth (cloud sea, particles, glows) and dirty the
 * distant haze. The gain — a little contact darkening in an already sunlit, shadowed scene — is not worth it.
 */
import * as THREE from 'three/webgpu';
import { Fn, pass, vec4 } from 'three/tsl';
import { fxaa } from 'three/addons/tsl/display/FXAANode.js';
import { SoftBloomNode } from './bloom';
import { applyTimeOfDay, createLookUniforms, dither, grade, toneMap, type ToneMapName } from './look';

type N = any;

/** 'msaa' = multisampled scene pass (4x) · 'fxaa' = extra full-screen pass on the graded image · 'none'. */
export type AntiAliasing = 'msaa' | 'fxaa' | 'none';

export interface PostPipeline {
  readonly mode: 'basic' | 'full';
  render(): void;
  /** Per-frame uniform updates. */
  update(timeOfDay: number): void;
  dispose(): void;
}

export interface PostPipelineOptions {
  mode: 'basic' | 'full';
  toneMap: ToneMapName;
  exposure: number;
  antialiasing: AntiAliasing;
  /** MSAA sample count of the scene pass when antialiasing is 'msaa'. */
  samples: number;
  bloom: boolean;
}

export function createPostPipeline(renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.Camera, o: PostPipelineOptions): PostPipeline {
  const look = createLookUniforms(o.exposure);

  const scenePass = pass(scene, camera, { samples: o.antialiasing === 'msaa' ? o.samples : 0 });
  const sceneColor: N = scenePass.getTextureNode('output');

  const bloom = o.bloom
    ? new SoftBloomNode(sceneColor, o.mode === 'full' ? { quality: 'high', levels: 6 } : { quality: 'low', levels: 4 })
    : null;

  const graded = Fn(() => {
    let hdr: N = sceneColor.rgb; // must be referenced first: the scene pass has to run before the bloom chain
    if (bloom) hdr = hdr.add(bloom.getTextureNode().rgb.mul(look.bloomStrength));
    const ldr = toneMap(o.toneMap, hdr, look.exposure);
    return vec4(grade(ldr, look), 1);
  })();
  // FXAA wants the final sRGB image: it runs on the graded picture (one more full-screen pass)
  const filtered: N = o.antialiasing === 'fxaa' ? fxaa(graded) : graded;
  const output = vec4(dither(filtered.rgb), 1);

  const pipeline = new THREE.RenderPipeline(renderer, output);
  // tone mapping and the sRGB transfer are done by the composite above
  pipeline.outputColorTransform = false;

  return {
    mode: o.mode,
    render: () => pipeline.render(),
    update: (timeOfDay) => applyTimeOfDay(look, timeOfDay),
    dispose() {
      pipeline.dispose();
      scenePass.dispose();
      bloom?.dispose();
    },
  };
}
