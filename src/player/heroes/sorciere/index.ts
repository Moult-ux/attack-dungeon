/**
 * La Sorcière — a faceless witch ghost from the kids' drawing (see body.ts). Everything a ghost does is the ghost
 * base's (../ghost/base.ts); here only her measurements and her atlas.
 */
import type { GameContext } from '../../../core/types';
import type { HeroModel } from '../types';
import { createGhost } from '../ghost/base';
import { JOINTS, buildBody } from './body';
import { FACE_SHIFT, createAtlas } from './face';

export async function createHero(ctx: GameContext): Promise<HeroModel> {
  return createGhost(ctx, {
    key: 'sorciere',
    joints: JOINTS,
    build: buildBody,
    atlas: createAtlas,
    faceShift: FACE_SHIFT,
    metrics: { height: 2.15, cameraHeight: 1.5, radius: 0.37 },
    faceGlow: 1,
    sheet: { idle: 3.2, run: 0.74, cheer: 1.44 },
  });
}
