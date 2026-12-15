/**
 * Le Mage — the original hero: a KayKit adventurer (CC0, Kay Lousberg) prepared by tools/build-hero.mjs into
 * `public/assets/characters/hero.glb` (one skinned mesh, 8 clips), shaded with the palette texture plus the shared
 * rim light. Everything procedural (lean, bank, squash & stretch, glider) is the shared HeroRig; the clips are
 * driven by the shared ClipMachine. This file is also the reference implementation of a glTF hero.
 */
import * as THREE from 'three/webgpu';
import { float, saturation, texture } from 'three/tsl';
import type { GameContext } from '../../../core/types';
import type { HeroAnchor, HeroFrame, HeroMetrics, HeroModel } from '../types';
import { loadAdventurerRig, type AdventurerRig } from '../shared/adventurer-rig';
import { ClipMachine, buildGlideClip } from '../shared/clips';
import { disposeObject } from '../shared/dispose';
import { createRimLight } from '../shared/materials';
import { HeroRig } from '../shared/rig';
import { MageCombat } from './combat';

/** Body scale: the mage is ≈ 1.75 m to the hat brim, ≈ 2.1 m to the tip of the hat. */
const MODEL_SCALE = 0.78;

class Mage implements HeroModel {
  readonly root: THREE.Object3D;
  readonly metrics: HeroMetrics = { height: 2.1, cameraHeight: 1.55, radius: 0.55 };
  /** Widest stride of the run cycle (0.8 s clip played at × 1.3). */
  readonly sheet = { run: 0.7 };
  private readonly rig = new HeroRig({ tiltPivot: 1.05, leanPivot: 1.2, headHeight: 1.45 });
  private readonly rim = createRimLight();
  private readonly clips: ClipMachine;

  private readonly model: THREE.Object3D;
  /** « La Nuit des Zombies »: weapon in the right hand (KayKit handslot frame) and the strike poses. */
  readonly weaponMount = new THREE.Object3D();
  private readonly combat: MageCombat;

  constructor({ model, clips, bones }: AdventurerRig) {
    this.model = model;
    this.root = this.rig.root;
    model.scale.setScalar(MODEL_SCALE);

    // ---- material: the palette texture, a touch more saturated, with a soft sky-coloured rim so the
    //      silhouette reads against grass, stone and sky alike.
    model.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if (!mesh.isMesh) return;
      const old = mesh.material as THREE.MeshStandardMaterial;
      const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.82, metalness: 0 });
      if (old.map) {
        // Lift the darkest palette entries (navy robe, hat) so nothing ever reads as black, then saturate a little.
        const base = saturation(texture(old.map).rgb.pow(0.8), float(1.15)).mul(1.05);
        mat.colorNode = base;
        mat.emissiveNode = this.rim.emissive(base);
      } else mat.color.copy(old.color);
      mesh.material = mat;
      mesh.name = 'hero';
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
    });

    // ---- animation: the glide clip is built from `fall` + `tpose`; it tells where the hands hold the grips
    const grips = { left: new THREE.Vector3(0.5, 1.15, 0.05), right: new THREE.Vector3(-0.5, 1.15, 0.05) };
    const fall = clips.find((c) => c.name === 'fall'), tpose = clips.find((c) => c.name === 'tpose');
    const all = fall ? [...clips, buildGlideClip(model, fall, tpose, grips)] : clips;
    this.clips = new ClipMachine(model, all);

    this.rig.body.add(model);
    this.rig.setGrips(grips.left, grips.right);
    this.rig.setAnchor('head', bones.get('head'));
    this.rig.setAnchor('handL', bones.get('hand.l'));
    this.rig.setAnchor('handR', bones.get('hand.r'));
    this.rig.setAnchor('footL', bones.get('foot.l'));
    this.rig.setAnchor('footR', bones.get('foot.r'));

    // The weapon slot of the original KayKit rig (`handslot.r`, dropped by tools/build-hero.mjs): same offset and
    // turn from `hand.r` as in the source file, the weapons a little smaller than KayKit's.
    this.weaponMount.name = 'hero-weapon-mount';
    this.weaponMount.position.set(0, 0.096, -0.0575);
    this.weaponMount.quaternion.set(0, 0, Math.SQRT1_2, Math.SQRT1_2);
    this.weaponMount.scale.setScalar(0.82);
    bones.get('hand.r')?.add(this.weaponMount);
    this.combat = new MageCombat(this.rig.root, bones.get('chest'), bones.get('upperarm.r'), bones.get('lowerarm.r'), bones.get('upperarm.l'), bones.get('lowerarm.l'));
  }

  get gliderAmount(): number { return this.rig.gliderAmount; }
  get prewarm(): boolean { return this.rig.prewarm; }
  set prewarm(v: boolean) { this.rig.prewarm = v; }

  update(f: HeroFrame): void {
    this.clips.update(f);
    this.rig.update(f);
    this.combat.update(f);
    // Rim light follows the sky: cool at midday, warm at dusk.
    this.rim.update(f.timeOfDay);
  }

  getAnchor(anchor: HeroAnchor, out: THREE.Vector3): THREE.Vector3 {
    return this.rig.getAnchor(anchor, out);
  }

  dispose(): void {
    this.clips.dispose();
    this.rig.dispose();
    // Geometry and palette texture belong to the asset cache (shared with the next instance): materials only.
    disposeObject(this.model);
  }
}

export async function createHero(ctx: GameContext): Promise<HeroModel> {
  return new Mage(await loadAdventurerRig(ctx));
}
