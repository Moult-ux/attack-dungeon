/**
 * « La Nuit des Zombies » — the weapon models and the weapon in the hero's hand. Nothing here runs in the Cité.
 *
 * `loadWeaponModels(ctx)` (memoised) loads public/assets/zombies.glb (built by tools/build-zombies.mjs: the four KayKit
 * weapons + the crossbow bolt, one shared 1024² atlas) and makes ONE material for all of them: soft PBR on the atlas
 * plus the heroes' sky rim, with an optional golden glint the weapon racks of src/zombies/ switch on.
 *
 * `WeaponInHand` hangs the weapon in hand (`ctx.zombies.weapon`, drawn for everything but `poings`) on the current
 * hero's `weaponMount` (see heroes/types.ts), follows hero swaps, and folds it away while the glider is open.
 */
import * as THREE from 'three/webgpu';
import { float, normalView, positionViewDirection, sin, texture, time, uniform, vec3 } from 'three/tsl';
import type { GameContext, WeaponKey } from '../core/types';
import { isZombieWorld } from '../core/worlds';
import type { HeroModel } from './heroes/types';

export type WeaponModelKey = Exclude<WeaponKey, 'poings'> | 'carreau';

export interface WeaponModels {
  geometry: Record<WeaponModelKey, THREE.BufferGeometry>;
  /** The weapon in hand and the crossbow bolts. */
  material: THREE.MeshStandardNodeMaterial;
  /** Same, plus a golden rim and a slow shine running over the metal: the racks still waiting to be found. */
  glintMaterial: THREE.MeshStandardNodeMaterial;
  /** Sky rim colour (cool at night, warm at dawn). Written by whoever owns the clock (src/zombies). */
  rim: { value: THREE.Color };
}

let models: Promise<WeaponModels> | null = null;

export function loadWeaponModels(ctx: GameContext): Promise<WeaponModels> {
  models ??= ctx.assets.gltf('zombies.glb').then((gltf) => {
    const geometry = {} as Record<WeaponModelKey, THREE.BufferGeometry>;
    let map: THREE.Texture | null = null;
    gltf.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      geometry[mesh.name as WeaponModelKey] = mesh.geometry;
      map ??= (mesh.material as THREE.MeshStandardMaterial).map;
    });
    for (const k of ['epee', 'hache', 'arbalete', 'baton', 'carreau'] as const) if (!geometry[k]) throw new Error(`zombies.glb: « ${k} » manquant`);
    const rim = uniform(new THREE.Color(0.55, 0.7, 1.0));
    const make = (glint: boolean) => {
      const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.55, metalness: 0.1 });
      const base = map ? texture(map).rgb.mul(1.15) : vec3(0.7, 0.7, 0.7);
      material.colorNode = base;
      const fresnel = float(1).sub(normalView.dot(positionViewDirection).saturate()).pow(2.2);
      let emissive = rim.mul(fresnel.mul(0.6)).add(base.mul(0.22));
      if (glint) {
        const shine = sin(time.mul(2.2)).mul(0.5).add(0.5).pow(6);
        emissive = emissive.add(vec3(2.2, 1.5, 0.45).mul(fresnel.mul(0.9).add(shine.mul(0.3)))).add(base.mul(0.25));
      }
      material.emissiveNode = emissive;
      return material;
    };
    return { geometry, material: make(false), glintMaterial: make(true), rim } as WeaponModels;
  });
  return models;
}

/** Per weapon: [lean about the mount's X, turn about its Y, forward lean about its Z] (each hero's mount already holds blades clear of its face). */
const HELD: Record<'epee' | 'hache' | 'arbalete' | 'baton', [number, number, number]> = {
  epee: [0, 0, -0.35], hache: [0, 0, -0.25], arbalete: [0, Math.PI / 2, 0], baton: [0, 0, -0.1],
};

export class WeaponInHand {
  private readonly meshes = new Map<WeaponKey, THREE.Mesh>();
  private mount: THREE.Object3D | null = null;
  private shown: WeaponKey | null = null;
  private ready = false;
  private shadows = false;

  constructor(private readonly ctx: GameContext) {
    if (!isZombieWorld(ctx.world)) return;
    loadWeaponModels(ctx).then((m) => {
      for (const k of ['epee', 'hache', 'arbalete', 'baton'] as const) {
        const mesh = new THREE.Mesh(m.geometry[k], m.material);
        mesh.name = `hero-weapon-${k}`;
        mesh.visible = false;
        mesh.frustumCulled = false;
        // In the mount frame +Y = up the blade, +X = forward: blades lean forward a little, the crossbow
        // (its front is +Z in the model) is turned to point ahead.
        const [out, turn, tilt] = HELD[k];
        mesh.rotation.set(out, turn, tilt, 'ZYX');
        this.meshes.set(k, mesh);
      }
      this.ready = true;
      this.setShadows();
      ctx.events.on('quality:changed', () => this.setShadows());
    }).catch((err) => console.error('[player] armes introuvables', err));
  }

  private setShadows(): void {
    // Tiny caster: only above the low tier (the low tier keeps its shadow pass for the world).
    this.shadows = this.ctx.quality.tier !== 'low';
    for (const m of this.meshes.values()) { m.castShadow = this.shadows; m.receiveShadow = false; }
  }

  /** Take the weapon off the hero before that hero is disposed (its dispose frees what hangs under it). */
  detach(): void {
    for (const m of this.meshes.values()) m.removeFromParent();
    this.mount = null; this.shown = null;
  }

  /** Every frame, after `hero.update()`. */
  update(hero: HeroModel, weapon: WeaponKey | null): void {
    if (!this.ready) return;
    const mount = hero.weaponMount ?? null;
    if (mount !== this.mount) {
      this.detach();
      this.mount = mount;
      if (mount) for (const m of this.meshes.values()) mount.add(m);
    }
    // Folded away while the wing is open: the hands hold its grips.
    const want = weapon && weapon !== 'poings' && (hero.handsFree || hero.gliderAmount < 0.25) ? weapon : null;
    if (want === this.shown) return;
    if (this.shown) this.meshes.get(this.shown)!.visible = false;
    if (want) this.meshes.get(want)!.visible = true;
    this.shown = want;
  }
}
