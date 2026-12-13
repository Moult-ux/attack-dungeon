/**
 * Soft stylised shadow filtering.
 *
 * r187 only ships one PCF filter: 5 taps on a per-pixel rotated disk. It is soft but grainy — the penumbra turns into
 * visible sand on flat plaster and grass, which fights the clean look of the game. This filter trades the noise for a
 * fixed tent-weighted grid of hardware bilinear comparisons: the penumbra is a smooth gradient, stable in motion.
 *
 *   9 taps (3x3)  medium / high tiers
 *   4 taps (2x2)  low tier (cheaper than the stock filter)
 *
 * It is installed through the official hook `light.shadow.filterNode` on every shadow-casting directional / spot
 * light that does not already have one. `light.shadow.radius` keeps its meaning (penumbra width in shadow texels);
 * it is clamped to 2.5 because wider spacing would show the individual taps — soften further with a smaller frustum
 * or a lower map size instead.
 */
import * as THREE from 'three/webgpu';
import { Fn, float, reference, renderGroup, texture, vec2 } from 'three/tsl';

type N = any;

function makeFilter(grid: 2 | 3) {
  return Fn(({ depthTexture, shadowCoord, shadow, depthLayer }: { depthTexture: THREE.DepthTexture; shadowCoord: N; shadow: THREE.LightShadow; depthLayer: N }) => {
    const compare = (uv: N): N => {
      let depth: N = texture(depthTexture, uv);
      if ((depthTexture as any).isArrayTexture) depth = depth.depth(depthLayer);
      return depth.compare(shadowCoord.z);
    };
    const mapSize: N = reference('mapSize', 'vec2', shadow).setGroup(renderGroup);
    const radius: N = reference('radius', 'float', shadow).setGroup(renderGroup);
    const spacing = vec2(1).div(mapSize).mul(radius.clamp(0.5, 2.5));

    let sum: N = float(0);
    if (grid === 3) {
      // 3x3 tent: (1 2 1) ⊗ (1 2 1) / 16 — every tap is itself a 2x2 bilinear comparison
      for (let y = -1; y <= 1; y++) {
        for (let x = -1; x <= 1; x++) {
          const w = (x === 0 ? 2 : 1) * (y === 0 ? 2 : 1) / 16;
          sum = sum.add(compare(shadowCoord.xy.add(vec2(x, y).mul(spacing))).mul(w));
        }
      }
    } else {
      for (let y = -0.5; y <= 0.5; y++) {
        for (let x = -0.5; x <= 0.5; x++) sum = sum.add(compare(shadowCoord.xy.add(vec2(x, y).mul(spacing))).mul(0.25));
      }
    }
    return sum;
  });
}

let filter9: ReturnType<typeof makeFilter> | null = null;
let filter4: ReturnType<typeof makeFilter> | null = null;

/** The smooth PCF filter for a tier (shared instances). */
export function softShadowFilter(low: boolean) {
  if (low) return (filter4 ??= makeFilter(2));
  return (filter9 ??= makeFilter(3));
}

/**
 * Install the filter on the shadow-casting lights of the scene that have no `shadow.filterNode` yet (idempotent).
 * Must run before the first frame that uses the light: the filter is compiled into the lit materials.
 */
export function installSoftShadows(scene: THREE.Scene, low: boolean): void {
  scene.traverse((o) => {
    const light = o as THREE.DirectionalLight;
    if (!(light.isDirectionalLight || (light as any).isSpotLight) || !light.castShadow || !light.shadow) return;
    const shadow = light.shadow as THREE.LightShadow & { filterNode?: unknown };
    if (!shadow.filterNode) shadow.filterNode = softShadowFilter(low);
  });
}
