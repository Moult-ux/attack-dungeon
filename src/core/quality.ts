import type { Quality, QualityTier } from './types';

const PRESETS: Record<QualityTier, Omit<Quality, 'tier' | 'isTouch'>> = {
  low: { maxPixelRatio: 1.25, shadows: true, shadowMapSize: 1024, postFX: 'basic', density: 0.35 },
  medium: { maxPixelRatio: 1.5, shadows: true, shadowMapSize: 2048, postFX: 'full', density: 0.6 },
  high: { maxPixelRatio: 2, shadows: true, shadowMapSize: 4096, postFX: 'full', density: 1 },
};

/** URL params: ?q=low|medium|high forces a tier, ?touch=1 forces the touch UI. */
export function detectQuality(): Quality {
  const params = new URLSearchParams(location.search);
  const isTouch = params.get('touch') === '1'
    || matchMedia('(pointer: coarse)').matches
    || (navigator.maxTouchPoints > 0 && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent));
  const forced = params.get('q') as QualityTier | null;
  let tier: QualityTier;
  if (forced && forced in PRESETS) tier = forced;
  else if (isTouch) tier = (navigator.hardwareConcurrency ?? 4) >= 8 ? 'medium' : 'low';
  else tier = (navigator.hardwareConcurrency ?? 4) >= 8 ? 'high' : 'medium';
  return { tier, isTouch, ...PRESETS[tier] };
}

export function applyTier(q: Quality, tier: QualityTier): void {
  Object.assign(q, PRESETS[tier], { tier });
}
