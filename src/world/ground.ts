/**
 * Shared TSL colour functions for the ground: the painted grass tint (sampled both by the island tops and by
 * the grass tufts so blades melt into the ground they stand on) and the procedural radial cobbles of the plaza.
 */
import * as THREE from 'three/webgpu';
import { Fn, vec2, vec3, float, mix, smoothstep, texture, color, floor, fract, sin, min, max, atan, length, dot } from 'three/tsl';
import { getNoiseTexture } from './util';
import { sstep } from './tsl';

type Node = any;

// A touch below the art bible's #6cc24a: under the midday sun + sky fill the lit result lands on it instead of on neon.
export const GRASS = { base: 0x62b446, dark: 0x48983a, sun: 0x98cb4b, tip: 0xcde468, dry: 0xc2c262 };

/**
 * Grass ground colour at world xz. `vertex` = build for the vertex stage (explicit mip level).
 * Returns vec3 (linear).
 */
export function grassColor(wxz: Node, vertex = false): Node {
  const noise = getNoiseTexture();
  const tex = (uv: Node) => (vertex ? texture(noise, uv).level(float(0)) : texture(noise, uv));
  const a = tex(wxz.mul(0.043)).r;
  const b = tex(wxz.mul(0.19).add(vec2(0.31, 0.77))).b;
  const c = tex(wxz.mul(0.011).add(vec2(0.5, 0.13))).g;
  const g = mix(color(GRASS.dark), color(GRASS.base), smoothstep(0.22, 0.6, a));
  return mix(g, color(GRASS.sun), smoothstep(0.5, 0.85, b).mul(0.55).add(smoothstep(0.45, 0.8, c).mul(0.3)));
}

const hash21 = (p: Node): Node => fract(sin(dot(p, vec2(12.9898, 78.233))).mul(43758.5453));

/**
 * Radial cobblestones around the plaza centre. `p` = xz relative to the centre, `detail` 0..1 fades the joints
 * with distance (the pattern has no mip chain). Returns vec4(rgb, height-ish 0..1 for roughness).
 */
export const cobbleColor = Fn(([p, detail]: [Node, Node]) => {
  const r = length(p);
  const ringH = float(0.66);
  const rr = r.div(ringH);
  const ri = floor(rr), rf = fract(rr);
  const count = max(floor(ri.add(0.5).mul(ringH).mul(6.2832 / 0.95)), 5.0);
  const ang = atan(p.y, p.x).div(6.2832).add(0.5);
  const uu = ang.mul(count).add(hash21(vec2(ri, 3.7)));
  const si = floor(uu), sf = fract(uu);
  const stoneLen = r.mul(6.2832).div(count);
  const ex = min(sf, float(1).sub(sf)).mul(stoneLen);
  const ey = min(rf, float(1).sub(rf)).mul(ringH);
  const edge = min(ex, ey);
  const joint = smoothstep(0.015, 0.075, edge);
  const dome = smoothstep(0.03, 0.24, edge);
  const h = hash21(vec2(si.add(ri.mul(57.0)), ri));
  const h2 = hash21(vec2(ri.mul(13.0).add(si), 9.1));
  // three stone families: cream, warm beige, cool blue-grey (citadel colours)
  const stone = mix(mix(color(0xc9bfa8), color(0xb3a58e), smoothstep(0.2, 0.55, h)), color(0x9aa3b2), smoothstep(0.72, 0.95, h)).toVar();
  // decorative rings: a blue-slate band around the fountain and one at the edge of the plaza
  const band = sstep(0.5, 0.0, ri.sub(9.0).abs()).add(sstep(0.5, 0.0, ri.sub(19.0).abs())).add(sstep(1.2, 0.2, ri.sub(2.0).abs()).mul(0.6));
  stone.assign(mix(stone, color(0x7f93b5), band.min(1.0).mul(0.75)));
  stone.mulAssign(h2.mul(0.16).add(0.92));
  const mortar = color(0x7d7466);
  const lit = mix(mortar, stone.mul(dome.mul(0.12).add(0.9)), mix(float(1), joint, detail));
  return lit;
});

export const noiseTexture = (): THREE.Texture => getNoiseTexture();
export { vec3 };
