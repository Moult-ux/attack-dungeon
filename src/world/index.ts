import type { GameModule } from '../core/types';
import { createAtmosphere, type Atmosphere } from './atmosphere';
import { createSky } from './sky';
import { createLayout, type WorldLayout } from './layout';
import { createIslands } from './islands';
import { createClouds, type Clouds } from './clouds';
import { createBridges } from './bridges';
import { createVegetation, type Vegetation } from './vegetation';
import { createWater } from './water';
import { createDistant } from './distant';
import { createLife } from './life';

let atmo: Atmosphere;
let layout: WorldLayout;
let clouds: Clouds;
let vegetation: Vegetation;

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
    vegetation = createVegetation(ctx, atmo, layout);
    createWater(ctx, atmo, layout);
    createDistant(ctx, atmo);
    createLife(ctx, atmo);
  },
  update(dt, ctx) {
    atmo.update(dt, ctx);
    clouds.update(dt, ctx);
    vegetation.update(dt, ctx);
  },
};
