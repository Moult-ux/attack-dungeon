import type * as THREE from 'three/webgpu';
import type { GameContext, GameModule } from '../core/types';
import { createAtmosphere, type Atmosphere } from './atmosphere';
import { createSky } from './sky';
import { createLayout, type WorldLayout } from './layout';
import { createIslands } from './islands';
import { createClouds, type Clouds } from './clouds';
import { createBridges } from './bridges';
import { createVegetation, type Vegetation } from './vegetation';
import { createWater } from './water';
import { createDistant } from './distant';
import { createMist } from './mist';
import { createLife } from './life';

let atmo: Atmosphere;
let layout: WorldLayout;
let clouds: Clouds;
let vegetation: Vegetation;

// ---- shadow casters ------------------------------------------------------------------------------------
// The shadow map only covers a 74 m box around the player, but the renderer draws into it every caster that the
// (very deep) light frustum touches: with a low sun that is most of the archipelago, tens of thousands of triangles
// for shadows nobody can see. Island-sized casters (`world:rock:<id>` and the city's `city-<id>` meshes) therefore
// only cast while the player is near their island.
interface Caster { mesh: THREE.Object3D; x: number; z: number; reach: number }
let casters: Caster[] = [];
let casterFrame = 0;
const CASTER_REACH = 40; // m beyond the island's radius (shadow box half-diagonal ≈ 52 m, minus what an island hides of itself)

function collectCasters(ctx: GameContext): Caster[] {
  const out: Caster[] = [];
  ctx.scene.traverse((o) => {
    if (!(o as THREE.Mesh).isMesh || !o.castShadow) return;
    const m = /^(?:world:rock:|city-)([a-z0-9_]+)$/.exec(o.name);
    const island = m && ctx.level.islands.find((i) => i.id === m[1]);
    if (island) out.push({ mesh: o, x: island.x, z: island.z, reach: island.radius + CASTER_REACH });
  });
  return out;
}

function updateCasters(ctx: GameContext): void {
  if (casterFrame++ % 8) return;
  const p = ctx.player.position;
  for (const c of casters) c.mesh.castShadow = Math.hypot(p.x - c.x, p.z - c.z) < c.reach;
}

/**
 * Read-only description of the generated terrain (valid after worldModule.init): island shapes with
 * `height(x, z)` / `rim(angle)`, bridge curves, pool positions and `groundAt(x, z)`.
 * Other modules can use it to place props on the ground or keep clear of pools and bridge mouths.
 */
export function getWorldLayout(): WorldLayout {
  return layout;
}

export const worldModule: GameModule = {
  init(ctx) {
    atmo = createAtmosphere(ctx);
    layout = createLayout(ctx.level);
    createSky(ctx, atmo);
    createIslands(ctx, atmo, layout);
    clouds = createClouds(ctx, atmo, layout);
    createBridges(ctx, layout);
    createWater(ctx, atmo, layout);
    createDistant(ctx, atmo);
    createLife(ctx, atmo);
    createMist(ctx, atmo);
  },
  start(ctx) {
    casters = collectCasters(ctx);
    // Planted last, once every module has registered its colliders: nothing grows under a house, a fountain or a crate.
    vegetation = createVegetation(ctx, atmo, layout);
  },
  update(dt, ctx) {
    atmo.update(dt, ctx);
    clouds.update(dt, ctx);
    vegetation.update(dt, ctx);
    updateCasters(ctx);
  },
};
