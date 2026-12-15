/**
 * Loosely typed TSL functions for the treasure shaders (same reason as game/tsl.ts: the published typings reject
 * valid mixed scalar / vector maths; the graphs are validated by compiling them on both back-ends), plus the small
 * maths helpers the chest, balloon and coin shaders share.
 */
import * as tsl from 'three/tsl';
import * as THREE from 'three/webgpu';

type Fn = (...args: any[]) => any;
export type N = any;

export const attribute = tsl.attribute as Fn;
export const float = tsl.float as Fn;
export const vec2 = tsl.vec2 as Fn;
export const vec3 = tsl.vec3 as Fn;
export const vec4 = tsl.vec4 as Fn;
export const sin = tsl.sin as Fn;
export const cos = tsl.cos as Fn;
export const exp = tsl.exp as Fn;
export const pow = tsl.pow as Fn;
export const max = tsl.max as Fn;
export const min = tsl.min as Fn;
export const mix = tsl.mix as Fn;
export const step = tsl.step as Fn;
export const smoothstep = tsl.smoothstep as Fn;
export const dot = tsl.dot as Fn;
export const normalize = tsl.normalize as Fn;
export const reflect = tsl.reflect as Fn;
export const floor = tsl.floor as Fn;
export const fract = tsl.fract as Fn;
export const abs = tsl.abs as Fn;
export const atan = tsl.atan as Fn;
export const fwidth = tsl.fwidth as Fn;
export const sqrt = tsl.sqrt as Fn;
export const positionGeometry = tsl.positionGeometry as any;
export const normalGeometry = tsl.normalGeometry as any;
export const positionWorld = tsl.positionWorld as any;
export const cameraPosition = tsl.cameraPosition as any;
export const cameraViewMatrix = tsl.cameraViewMatrix as any;

/** sRGB hex → linear vec3 node (the renderer works in linear space). */
export function hex(h: number): N {
  const c = new THREE.Color(h);
  return vec3(c.r, c.g, c.b);
}

/** Rotate around X by `a` about the pivot (py, pz): positive = the +z side goes up. */
export function rotXAbout(p: N, a: N, py: N, pz: N): N {
  const c = cos(a), s = sin(a);
  const dy = p.y.sub(py), dz = p.z.sub(pz);
  return vec3(p.x, dy.mul(c).add(dz.mul(s)).add(py), dz.mul(c).sub(dy.mul(s)).add(pz));
}
/** Rotate a direction around X (same convention as rotXAbout). */
export function rotXDir(n: N, a: N): N {
  const c = cos(a), s = sin(a);
  return vec3(n.x, n.y.mul(c).add(n.z.mul(s)), n.z.mul(c).sub(n.y.mul(s)));
}
/** Rotate around Z (positive = +x side goes up). */
export function rotZ(p: N, a: N): N {
  const c = cos(a), s = sin(a);
  return vec3(p.x.mul(c).sub(p.y.mul(s)), p.x.mul(s).add(p.y.mul(c)), p.z);
}
/** Rotate around Y like `object.rotation.y = a` (forward +z → (sin a, 0, cos a)). */
export function rotY(p: N, a: N): N {
  const c = cos(a), s = sin(a);
  return vec3(p.x.mul(c).add(p.z.mul(s)), p.y, p.z.mul(c).sub(p.x.mul(s)));
}

/** 0..1 hash of a float node. */
export function hash1(x: N): N {
  return float(x).mul(127.1).add(11.7).sin().mul(43758.5453).fract();
}

/** Anti-aliased "inside" mask of a band: 1 where |d| < halfWidth, with a pixel-wide soft edge. */
export function band(d: N, halfWidth: number | N): N {
  const aa = max(fwidth(d), 1e-4);
  return float(1).sub(smoothstep(float(halfWidth).sub(aa), float(halfWidth).add(aa), abs(d)));
}
