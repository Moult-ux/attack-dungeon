import type { GameContext } from './types';

/** True while the hero on stage flies with its own wings (HeroInfo.wings): no glider in the words, icons and sounds. */
export const heroHasWings = (ctx: GameContext): boolean => ctx.player.heroes?.find((h) => h.key === ctx.player.hero)?.wings === true;
