/**
 * Shared building blocks for every gameplay effect: clock / mood uniforms, palette, the "glow" blend mode,
 * camera-facing helpers and a tiny instanced-geometry builder.
 *
 * Every effect mesh sits at the origin with an identity matrix and computes WORLD positions in its
 * `positionNode` from instanced attributes, so nothing is uploaded per frame (only when something happens).
 */
import * as THREE from 'three/webgpu';
import { cameraPosition, cameraWorldMatrix, cos, float, sin, uniform, vec3, vec4 } from './tsl';

/** TSL nodes are loosely typed on purpose: the node graph is validated by the two shader back-ends. */
export type N = any;

/** ctx.elapsed, pushed once per frame by the game module. */
export const uTime = uniform(0);
/** ctx.env.timeOfDay (0 midday .. 1 dusk): magic glows harder when the sky gets darker. */
export const uDusk = uniform(0);
/** Unit vector toward the sun (for gem glints). */
export const uSun = uniform(new THREE.Vector3(0.5, 0.8, 0.3));

/** "Never" for start / end time attributes. */
export const FAR_FUTURE = 1e6;

// ---------------------------------------------------------------- palette
// Linear HDR. Glow needs a channel well above 1 (bloom) but one channel near 0, otherwise the tone mapper
// turns every effect into the same white.
export const PAL = {
  cyan: [0.03, 0.85, 1.35],
  cyanDeep: [0.0, 0.22, 0.62],
  cyanHot: [0.25, 1.7, 2.4],
  magenta: [1.5, 0.03, 0.8],
  turquoise: [0.0, 1.25, 0.95],
  gold: [1.9, 1.0, 0.06],
  goldHot: [2.8, 1.8, 0.35],
  white: [2.2, 2.1, 1.9],
  lime: [0.45, 2.0, 0.1],
  violet: [0.9, 0.25, 2.4],
  rose: [2.4, 0.25, 0.75],
} as const satisfies Record<string, readonly [number, number, number]>;
export type RGB = readonly [number, number, number];

// ---------------------------------------------------------------- camera helpers (world space)
export const camRight: N = (cameraWorldMatrix as N).mul(vec4(1, 0, 0, 0)).xyz;
export const camUp: N = (cameraWorldMatrix as N).mul(vec4(0, 1, 0, 0)).xyz;
export const camPos: N = cameraPosition;

/** Rotate a vec3 around the Y axis. */
export function rotY(p: N, angle: N): N {
  const c = cos(angle), s = sin(angle);
  return vec3(p.x.mul(c).add(p.z.mul(s)), p.y, p.z.mul(c).sub(p.x.mul(s)));
}

/** Cheap 1D hash 0..1 from a float node. */
export function hash1(x: N): N {
  return float(x).mul(127.1).add(11.7).sin().mul(43758.5453).fract();
}

// ---------------------------------------------------------------- materials
/**
 * Unlit effect material. `colorNode` is the emitted light (HDR, already multiplied by its own mask) and
 * `opacityNode` says how much of the background it hides: 0 = pure additive glow, 1 = opaque.
 * A little occlusion keeps turquoise / gold readable against the bright midday sky where pure additive washes out.
 */
export function glowMaterial(): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial();
  m.transparent = true;
  m.depthWrite = false;
  m.fog = false;
  m.side = THREE.DoubleSide;
  m.forceSinglePass = true;
  m.blending = THREE.CustomBlending;
  m.blendEquation = THREE.AddEquation;
  m.blendSrc = THREE.OneFactor;
  m.blendDst = THREE.OneMinusSrcAlphaFactor;
  m.blendSrcAlpha = THREE.ZeroFactor;
  m.blendDstAlpha = THREE.OneFactor;
  return m;
}

// ---------------------------------------------------------------- geometry
/** Unit quad, xy in [-1, 1], `position` only (uv is derived in the shader to save a vertex buffer). */
export function quadGeometry(): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

/** Add an instanced attribute and return its backing array. */
export function instAttr(g: THREE.InstancedBufferGeometry, name: string, itemSize: number, count: number, dynamic = false): THREE.InstancedBufferAttribute {
  const a = new THREE.InstancedBufferAttribute(new Float32Array(count * itemSize), itemSize);
  if (dynamic) a.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute(name, a);
  return a;
}

/** Effect meshes compute their own positions: never cull, never cast / receive shadows, draw after opaque things. */
export function fxMesh(g: THREE.BufferGeometry, m: THREE.Material, name: string, renderOrder = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(g, m);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = renderOrder;
  return mesh;
}

/** Deterministic PRNG (mulberry32) so the level dressing is identical on every load. */
export function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
