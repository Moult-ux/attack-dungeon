/**
 * Material helpers shared by the heroes: the sky-coloured rim light that keeps the silhouette readable against
 * grass, stone and sky alike, and a ready-made soft-PBR hero material built on it.
 *
 * Art direction reminders: soft stylised PBR (high roughness, no metal), never pure black (lift dark colours),
 * ordinary lit surfaces stay below 1.0 — only things meant to glow go ≥ 2 (bloom threshold 1.3).
 */
import * as THREE from 'three/webgpu';
import { float, normalView, positionViewDirection, uniform, vec3 } from 'three/tsl';

type Node = any;

const C_RIM_DAY = new THREE.Color(0.62, 0.82, 1.0);
const C_RIM_DUSK = new THREE.Color(1.0, 0.62, 0.42);

export interface RimLight {
  /** Uniform colour node: cool sky blue at midday, warm peach at dusk. */
  readonly color: Node;
  /** Call every frame with `frame.timeOfDay`. */
  update(timeOfDay: number): void;
  /**
   * Emissive node for a material whose base colour node is `base`: a fresnel rim in the sky colour plus a hint of
   * self-light so the shaded side never goes muddy. Defaults are the Mage's (rim 0.3, power 2.6, self 0.07).
   */
  emissive(base: Node, strength?: number, power?: number, selfLight?: number): Node;
}

export function createRimLight(): RimLight {
  const color = uniform(new THREE.Color().copy(C_RIM_DAY));
  return {
    color,
    update(timeOfDay) {
      (color.value as THREE.Color).copy(C_RIM_DAY).lerp(C_RIM_DUSK, THREE.MathUtils.smoothstep(timeOfDay, 0.35, 0.95));
    },
    emissive(base, strength = 0.3, power = 2.6, selfLight = 0.07) {
      const fresnel = float(1).sub(normalView.dot(positionViewDirection).saturate()).pow(power);
      return color.mul(fresnel.mul(strength)).add(base.mul(selfLight));
    },
  };
}

export interface HeroMaterialOptions {
  /** Flat colour (sRGB hex or Color), ignored when `colorNode` is given. */
  color?: THREE.ColorRepresentation;
  /** Any TSL colour node (texture, vertex colour, procedural…) in linear space. */
  colorNode?: Node;
  roughness?: number;
  /** Rim strength (0 = none). */
  rim?: number;
  side?: THREE.Side;
}

/** A soft-PBR node material with the shared rim light: the quick way to shade a procedural hero part. */
export function createHeroMaterial(rim: RimLight, o: HeroMaterialOptions = {}): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: o.roughness ?? 0.82, metalness: 0, side: o.side ?? THREE.FrontSide });
  let base: Node = o.colorNode;
  if (!base) {
    const c = new THREE.Color(o.color ?? 0xffffff); // hex → linear working space
    base = vec3(c.r, c.g, c.b);
  }
  mat.colorNode = base;
  mat.emissiveNode = rim.emissive(base, o.rim ?? 0.3);
  return mat;
}
