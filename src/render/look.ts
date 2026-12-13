/**
 * The "look" of the final image: tone mapping, exposure and colour grading, in one place.
 *
 * Everything here runs in the single full-screen composite of the post pipeline (see pipeline.ts):
 *   HDR scene (+ bloom) → exposure → tone mapping → [display space] grade → vignette → sRGB → dither.
 */
import * as THREE from 'three/webgpu';
import {
  Fn, acesFilmicToneMapping, agxToneMapping, dot, float, interleavedGradientNoise, max, min, mix, neutralToneMapping,
  sRGBTransferOETF, screenCoordinate, screenUV, smoothstep, uniform, vec3,
} from 'three/tsl';

type N = any;

export type ToneMapName = 'cite' | 'neutral' | 'aces' | 'agx';

/**
 * The tone curve of the game. Compared on real screenshots against the stock curves:
 *  - ACES crushes and hue-shifts the saturated palette of the art bible (red roofs go orange, the sky grey-teal);
 *  - AgX is very flat;
 *  - Khronos Neutral keeps the colours but subtracts a fixed offset that buries the blue-violet shadows in black.
 * So: Neutral's idea without its toe. Colours are untouched (hue AND saturation) up to 0.72, then the brightest
 * channel follows a smooth hyperbolic shoulder that only reaches white at infinity, while the colour drifts toward
 * white as it compresses — a lantern at 5.0 gets a hot core instead of a flat clipped disc.
 * `?tm=cite|neutral|aces|agx` and `?exposure=` are kept as debug switches.
 */
export const citeToneMapping = Fn(([color, exposure]: [N, N]) => {
  const start = 0.72, d = 1 - start, desaturation = 0.15;
  const c: N = color.mul(exposure).max(0);
  const peak: N = max(c.r, max(c.g, c.b));
  const over: N = peak.sub(start).max(0);
  const newPeak: N = min(peak, start).add(over.mul(d).div(over.add(d)));
  const scaled: N = c.mul(newPeak.div(max(peak, 1e-5)));
  const g: N = float(1).sub(float(1).div(peak.sub(newPeak).mul(desaturation).add(1)));
  return mix(scaled, vec3(newPeak), g);
}, { color: 'vec3', exposure: 'float', return: 'vec3' } as any) as unknown as (color: N, exposure: N) => N;

export const DEFAULT_TONE_MAP: ToneMapName = 'cite';
/**
 * The other modules were authored through the stub renderer (ACES, which lifts the mid-tones by ~15–20 %); 1.1 kept
 * their mid-tones where they were seen. Calibrated down to 1.05 on the assembled game: with the real sky, sun and
 * cloud sea the picture was a little hot (grass and plaster near clipping at midday).
 */
export const DEFAULT_EXPOSURE = 1.05;

export const TONE_MAP_CONSTANT: Record<ToneMapName, THREE.ToneMapping> = {
  cite: THREE.CustomToneMapping, // registered on the renderer by index.ts
  neutral: THREE.NeutralToneMapping,
  aces: THREE.ACESFilmicToneMapping,
  agx: THREE.AgXToneMapping,
};

/** Debug overrides: ?tm=cite|neutral|aces|agx  ?exposure=1.2 */
export function readLookParams(): { toneMap: ToneMapName; exposure: number } {
  let toneMap = DEFAULT_TONE_MAP, exposure = DEFAULT_EXPOSURE;
  try {
    const p = new URLSearchParams(location.search);
    const tm = p.get('tm');
    if (tm === 'cite' || tm === 'neutral' || tm === 'aces' || tm === 'agx') toneMap = tm;
    const e = parseFloat(p.get('exposure') ?? '');
    if (Number.isFinite(e) && e > 0) exposure = e;
  } catch { /* ignore */ }
  return { toneMap, exposure };
}

export function toneMap(name: ToneMapName, hdr: N, exposure: N): N {
  if (name === 'aces') return acesFilmicToneMapping(hdr, exposure);
  if (name === 'agx') return agxToneMapping(hdr, exposure);
  if (name === 'neutral') return neutralToneMapping(hdr, exposure);
  return citeToneMapping(hdr, exposure);
}

/**
 * The numbers of the look, calibrated on the assembled game (all modules together, both backends, timeOfDay 0 / 0.7 / 1).
 * Debug override: `?look=vibrance:0.1,bloomThreshold:1.2,…` (any key of this object).
 */
export const LOOK = {
  /**
   * HDR level (brightest channel) where bloom starts. The sunlit cloud sea and the sky near the horizon sit between
   * 1.0 and 1.3: with a threshold of 1.0 they threw a milky veil over every wide view. Real emissives are >= 2.
   */
  bloomThreshold: 1.3,
  bloomKnee: 0.5,
  bloomStrength: 1.7,
  /** Extra bloom strength at dusk. */
  bloomDusk: 0.35,
  contrast: 0.15,
  contrastDusk: 0.05,
  vibrance: 0.16,
  vibranceDusk: 0.06,
  vignette: 0.17,
  vignetteDusk: 0.09,
};
try {
  for (const part of (new URLSearchParams(location.search).get('look') ?? '').split(',')) {
    const [k, v] = part.split(':');
    if (k in LOOK && Number.isFinite(parseFloat(v))) (LOOK as Record<string, number>)[k] = parseFloat(v);
  }
} catch { /* ignore */ }

/** Uniforms of the grade. Values are eased with the time of day in `applyTimeOfDay`. */
export function createLookUniforms(exposure: number) {
  return {
    exposure: uniform(exposure),
    bloomStrength: uniform(LOOK.bloomStrength),
    /** 0..1 blend toward a smoothstep S-curve (display space). */
    contrast: uniform(LOOK.contrast),
    /** Vibrance-style boost: weakly saturated colours gain the most, pure colours almost nothing. */
    vibrance: uniform(LOOK.vibrance),
    /** Split toning, signed display-space offsets. */
    shadowTint: uniform(new THREE.Vector3(-0.01, -0.003, 0.016)),
    highlightTint: uniform(new THREE.Vector3(0.022, 0.008, -0.02)),
    /** Black floor (art bible: "no pure black anywhere", shadows blue-violet). */
    lift: uniform(new THREE.Vector3(0.014, 0.013, 0.026)),
    vignette: uniform(LOOK.vignette),
    vignetteTint: uniform(new THREE.Vector3(0.12, 0.1, 0.3)),
  };
}
export type LookUniforms = ReturnType<typeof createLookUniforms>;

const smooth = (t: number) => t * t * (3 - 2 * t);

/** Eases the grade from a crisp midday to a warmer, glowier dusk (subtle: the sky and lights do the real work). */
export function applyTimeOfDay(u: LookUniforms, timeOfDay: number): void {
  const t = smooth(Math.min(1, Math.max(0, timeOfDay)));
  u.bloomStrength.value = LOOK.bloomStrength + LOOK.bloomDusk * t;
  u.contrast.value = LOOK.contrast + LOOK.contrastDusk * t;
  u.vibrance.value = LOOK.vibrance + LOOK.vibranceDusk * t;
  u.vignette.value = LOOK.vignette + LOOK.vignetteDusk * t;
  u.highlightTint.value.set(0.022 + 0.012 * t, 0.008, -0.02 - 0.008 * t);
  u.shadowTint.value.set(-0.01, -0.003 - 0.004 * t, 0.016 + 0.012 * t);
}

const LUMA = vec3(0.2126, 0.7152, 0.0722);

/**
 * Colour grade + vignette. Input: tone-mapped linear colour (0..1). Output: sRGB-encoded colour.
 * Works in sRGB-encoded space so the curve and the tints behave perceptually.
 */
export function grade(ldr: N, u: LookUniforms): N {
  let c: N = sRGBTransferOETF(ldr.clamp(0, 1));

  // gentle S-curve around mid grey
  const s = c.mul(c).mul(c.mul(-2).add(3));
  c = mix(c, s, u.contrast);

  // split toning: cool blue-violet shadows, warm highlights
  const l = dot(c, LUMA);
  const shadowW = l.oneMinus().mul(l.oneMinus());
  const highW = l.mul(l);
  c = c.add(u.shadowTint.mul(shadowW)).add(u.highlightTint.mul(highW));

  // vibrance
  const hi = max(c.r, max(c.g, c.b)), lo = min(c.r, min(c.g, c.b));
  const sat = hi.sub(lo);
  c = mix(vec3(dot(c, LUMA)), c, float(1).add(u.vibrance.mul(sat.oneMinus())));

  // tinted black floor
  c = max(c, vec3(0)).mul(u.lift.oneMinus()).add(u.lift);

  // vignette: elliptical, tinted toward night blue instead of black
  const d = screenUV.sub(0.5).mul(2);
  const v = smoothstep(0.5, 1.0, d.length().mul(0.7071)).mul(u.vignette);
  return c.mul(mix(vec3(1), u.vignetteTint, v)).clamp(0, 1);
}

/** 1 LSB of dither: removes the banding of smooth sky gradients on 8-bit displays. Last step, after any filtering. */
export function dither(srgb: N): N {
  const noise = interleavedGradientNoise(screenCoordinate.xy).sub(0.5).div(255);
  return srgb.add(noise).clamp(0, 1);
}
