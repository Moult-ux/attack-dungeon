/**
 * Loosely typed re-exports of the TSL functions used by the gameplay effects.
 * The published typings are stricter than the runtime (they reject valid mixed scalar / vector maths), and the
 * node graphs here are validated by actually compiling them on both back-ends, so `any` keeps the shader code readable.
 */
import * as tsl from 'three/tsl';

type Fn = (...args: any[]) => any;

export const attribute = tsl.attribute as Fn;
export const uniform = tsl.uniform as Fn;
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
export const cross = tsl.cross as Fn;
export const normalize = tsl.normalize as Fn;
export const reflect = tsl.reflect as Fn;
export const floor = tsl.floor as Fn;
export const atan = tsl.atan as Fn;
export const fwidth = tsl.fwidth as Fn;
export const positionGeometry = tsl.positionGeometry as any;
export const positionWorld = tsl.positionWorld as any;
export const normalWorld = tsl.normalWorld as any;
export const cameraPosition = tsl.cameraPosition as any;
export const cameraWorldMatrix = tsl.cameraWorldMatrix as any;
