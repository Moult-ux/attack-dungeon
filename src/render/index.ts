/**
 * render/ — renderer, post-processing pipeline, adaptive resolution.
 *
 * URL parameters (all optional):
 *   webgl=1      force the WebGL2 backend
 *   fixedres=1   disable the adaptive resolution (it is also off under automation: navigator.webdriver)
 *   adapt=1      force the adaptive resolution on, even under automation (to test it)
 *   aa=msaa|fxaa|none · tm=cite|neutral|aces|agx · exposure=1.0 · bloom=0 · shadowfilter=0   look debugging
 */
import * as THREE from 'three/webgpu';
import type { GameContext, Quality, QualityTier, RenderBundle } from '../core/types';
import { applyTier } from '../core/quality';
import { AdaptiveResolution } from './adaptive';
import { TONE_MAP_CONSTANT, citeToneMapping, readLookParams } from './look';
import { createPostPipeline, type AntiAliasing, type PostPipeline } from './pipeline';
import { installSoftShadows } from './shadows';

/** Drawing-buffer budget in pixels, so a huge or very dense screen never starts at an absurd resolution. */
const PIXEL_BUDGET: Record<QualityTier, number> = { low: 1.3e6, medium: 2.6e6, high: 5.0e6 };
/** Floor of the adaptive resolution, in device pixels per CSS pixel. */
const MIN_PIXEL_RATIO = 0.7;
/** Under this frame rate at the 'low' tier and the resolution floor, post-processing and then shadows are given up. */
const LAST_RESORT_FPS = 28;

/** Extra, optional fields on top of the RenderBundle contract (debugging / tests). */
export interface RenderDebug {
  /** Current renderer pixel ratio. */
  pixelRatio(): number;
  /** Frame rate measured by the adaptive resolution (0 when disabled or not known yet). */
  fps(): number;
  adaptive: AdaptiveResolution | null;
  /** 'none' | 'basic' | 'full' actually running. */
  postFX(): Quality['postFX'];
  antialiasing: AntiAliasing;
}

export async function createRender(ctx: GameContext): Promise<RenderBundle & { debug: RenderDebug }> {
  const params = new URLSearchParams(location.search);
  const q = ctx.quality;
  const look = readLookParams();

  const renderer = new THREE.WebGPURenderer({
    canvas: ctx.canvas,
    forceWebGL: params.get('webgl') === '1',
    // The scene is drawn into our own multisampled HDR target; the canvas only needs MSAA without post-processing.
    antialias: q.postFX === 'none',
    alpha: false,
    stencil: false,
    powerPreference: 'high-performance',
  });
  await renderer.init();

  const backendImpl = renderer.backend as unknown as { isWebGPUBackend?: boolean; compatibilityMode?: boolean | null };
  const backend: RenderBundle['backend'] = backendImpl.isWebGPUBackend ? 'webgpu' : 'webgl2';

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // Our own tone curve (look.ts), registered as the renderer's "custom" tone mapping so that the direct path
  // (postFX 'none') and the post pipeline, which applies it in its composite, produce the same colours.
  renderer.library.addToneMapping(citeToneMapping, THREE.CustomToneMapping);
  renderer.toneMapping = TONE_MAP_CONSTANT[look.toneMap];
  renderer.toneMappingExposure = look.exposure;

  // Soft stylised shadows: PCF (hardware comparison filtering) with our own noise-free tent filter, see shadows.ts.
  // The penumbra width is `light.shadow.radius`, in shadow-map texels (world/ owns the light; 1–2.5).
  renderer.shadowMap.enabled = q.shadows;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const softShadows = params.get('shadowfilter') !== '0';
  let shadowLightsDirty = true;

  // ---------------------------------------------------------------- capabilities
  // The pipeline renders the scene into a half-float target. Every WebGL2 device of the last years can (three.js
  // itself assumes it), but if the extension is missing the game must still show up: direct rendering.
  let postSupported = true;
  // 4x MSAA on the HDR scene pass is clean on both backends and nearly free on tile-based phone GPUs.
  let msaaSamples = 4;
  if (backend === 'webgl2') {
    const gl = (renderer.backend as unknown as { gl?: WebGL2RenderingContext }).gl;
    if (gl) {
      if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) postSupported = false;
      // a few mobile GPUs multisample float targets with fewer samples, or not at all
      const supported = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES) as Int32Array | null;
      msaaSamples = 0;
      if (supported) for (const n of supported) if (n <= 4 && n > msaaSamples) msaaSamples = n;
    }
  } else if (backendImpl.compatibilityMode === true) {
    msaaSamples = 0; // WebGPU compatibility mode cannot multisample (three disables it there as well)
  }

  // ---------------------------------------------------------------- anti-aliasing
  // MSAA whenever the device can; FXAA on the graded image otherwise. `?aa=` overrides for comparisons.
  const aaParam = params.get('aa');
  let antialiasing: AntiAliasing = aaParam === 'msaa' || aaParam === 'fxaa' || aaParam === 'none' ? aaParam : 'msaa';
  if (antialiasing === 'msaa' && msaaSamples < 2) antialiasing = 'fxaa';

  // ---------------------------------------------------------------- pipeline
  let pipeline: PostPipeline | null = null;
  let pipelineMode: Quality['postFX'] | null = null;
  const rebuildPipeline = () => {
    const mode = postSupported ? q.postFX : 'none';
    if (mode === pipelineMode) return;
    pipelineMode = mode;
    pipeline?.dispose();
    pipeline = mode === 'none' ? null : createPostPipeline(renderer, ctx.scene, ctx.camera, {
      mode,
      toneMap: look.toneMap,
      exposure: look.exposure,
      antialiasing,
      samples: msaaSamples,
      bloom: params.get('bloom') !== '0',
    });
  };

  // ---------------------------------------------------------------- resolution
  const maxRatio = () => {
    const css = Math.max(1, innerWidth * innerHeight);
    const budget = Math.sqrt(PIXEL_BUDGET[q.tier] / css);
    return Math.max(0.5, Math.min(window.devicePixelRatio || 1, q.maxPixelRatio, budget));
  };
  const applySize = (ratio: number) => {
    renderer.setPixelRatio(ratio);
    renderer.setSize(Math.max(1, innerWidth), Math.max(1, innerHeight), false);
  };

  const tierForced = params.has('q');
  const adaptiveOn = params.get('fixedres') !== '1' && (params.get('adapt') === '1' || !navigator.webdriver);
  const adaptive = adaptiveOn ? new AdaptiveResolution({
    maxRatio,
    minRatio: () => MIN_PIXEL_RATIO,
    applyRatio: applySize,
    dropQuality: (fps) => {
      // a tier forced in the URL is respected: only the resolution adapts
      if (tierForced) return false;
      if (q.tier === 'high') applyTier(q, 'medium');
      else if (q.tier === 'medium') applyTier(q, 'low');
      // Last resorts below the 'low' preset, only when the game is really struggling (they cost a lot of beauty):
      // no post-processing, then no shadows.
      else if (fps >= LAST_RESORT_FPS) return false;
      else if (q.postFX !== 'none') q.postFX = 'none';
      else if (q.shadows) q.shadows = false;
      else return false;
      ctx.events.emit('quality:changed', { tier: q.tier });
      return true;
    },
  }) : null;

  const resize = () => {
    applySize(adaptive ? adaptive.clamp() : maxRatio());
    adaptive?.pause();
  };

  // ---------------------------------------------------------------- quality changes (ours or anyone's)
  const applyShadows = () => {
    if (renderer.shadowMap.enabled === q.shadows) return;
    renderer.shadowMap.enabled = q.shadows;
    // shadow sampling is compiled into the lit materials: they have to be rebuilt once
    ctx.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      if (Array.isArray(m)) for (const x of m) x.needsUpdate = true;
      else if (m) m.needsUpdate = true;
    });
  };
  ctx.events.on('quality:changed', () => {
    shadowLightsDirty = true; // world/ may rebuild its light: look again on the next frame
    applyShadows();
    rebuildPipeline();
    applySize(adaptive ? adaptive.clamp() : maxRatio());
    adaptive?.pause(3000);
  });
  document.addEventListener('visibilitychange', () => adaptive?.pause());

  rebuildPipeline();
  resize();

  const render = () => {
    if (shadowLightsDirty) {
      shadowLightsDirty = false;
      if (softShadows) installSoftShadows(ctx.scene, q.tier === 'low');
    }
    adaptive?.frame(performance.now());
    if (pipeline) {
      pipeline.update(ctx.env.timeOfDay);
      pipeline.render();
    } else {
      renderer.render(ctx.scene, ctx.camera);
    }
  };

  const debug: RenderDebug = {
    pixelRatio: () => renderer.getPixelRatio(),
    fps: () => adaptive?.fps ?? 0,
    adaptive,
    postFX: () => (pipeline ? pipeline.mode : 'none'),
    antialiasing,
  };

  return { renderer, backend, render, resize, debug };
}
