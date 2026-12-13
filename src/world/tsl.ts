/** TSL helpers. */
import { smoothstep } from 'three/tsl';

type Node = any;

/**
 * smoothstep that also accepts descending edges (a > b → falls from 1 to 0).
 * GLSL leaves smoothstep(edge0 >= edge1) undefined and WGSL rejects it, so never pass reversed edges directly.
 */
export const sstep = (a: number, b: number, x: Node): Node => (a <= b ? smoothstep(a, b, x) : smoothstep(b, a, x).oneMinus());
