/**
 * The animated skeleton of the KayKit adventurers (CC0, Kay Lousberg) as prepared by tools/build-hero.mjs in
 * `public/assets/characters/hero.glb`: 21 bones and the clips idle · walk · run · jumpStart · fall · land · cheer ·
 * tpose (feed them to `ClipMachine`, build the glide clip with `buildGlideClip`).
 *
 * A hero can use it WITH the Mage's skinned mesh, or WITHOUT (`mesh: false`) to carry its own parts: parent a mesh
 * to a bone and it follows the animation ("rigid skinning", perfect for a blocky character).
 *
 *   root ─ hips ─┬─ spine ─ chest ─┬─ head
 *                │                 ├─ upperarm.l ─ lowerarm.l ─ wrist.l ─ hand.l      (.l = the character's left, +X)
 *                │                 └─ upperarm.r ─ lowerarm.r ─ wrist.r ─ hand.r
 *                ├─ upperleg.l ─ lowerleg.l ─ foot.l ─ toes.l
 *                └─ upperleg.r ─ lowerleg.r ─ foot.r ─ toes.r
 *
 * Rest pose, model units (the Mage shows the model at scale 0.78): hips 0.41 above the feet, chest 0.97, neck
 * (the `head` bone) 1.24, shoulders ±0.21 at 1.10, hip joints ±0.17 at 0.52; upper arm 0.24 long, forearm 0.26,
 * thigh 0.23, shin 0.15. Each bone's local +Y runs along the bone toward its child. Bone poses are in the clips:
 * measure where a bone really is with `bone.getWorldPosition()` after `model.updateMatrixWorld(true)`.
 */
import type * as THREE from 'three/webgpu';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import type { GameContext } from '../../../core/types';

export interface AdventurerRig {
  /** Root to add to `HeroRig.body` (scale it: 0.78 gives the Mage's size). A private copy: animate and modify freely. */
  model: THREE.Object3D;
  /** Shared clips (do not modify; `ClipMachine` only reads them). */
  clips: THREE.AnimationClip[];
  /** Bones by their name in the file (`head`, `hand.l`, `foot.r`…). Beware: `bone.name` itself has lost the dot (`handl`). */
  bones: Map<string, THREE.Bone>;
  /** The Mage's skinned mesh, or null when loaded with `mesh: false`. Its geometry and texture belong to the asset cache. */
  mesh: THREE.SkinnedMesh | null;
}

export async function loadAdventurerRig(ctx: GameContext, o: { mesh?: boolean } = {}): Promise<AdventurerRig> {
  const gltf = await ctx.assets.gltf('characters/hero.glb');
  // The cache hands out the shared original: each hero instance animates its own copy.
  const model = cloneSkinned(gltf.scene);
  const bones = new Map<string, THREE.Bone>();
  let mesh: THREE.SkinnedMesh | null = null;
  model.traverse((obj) => {
    // GLTFLoader strips the dot from node names (`hand.l` → `handl`): the map restores the names of the file.
    if ((obj as THREE.Bone).isBone) bones.set(obj.name.replace(/^(upperarm|lowerarm|wrist|hand|upperleg|lowerleg|foot|toes)([lr])$/, '$1.$2'), obj as THREE.Bone);
    else if ((obj as THREE.SkinnedMesh).isSkinnedMesh) mesh = obj as THREE.SkinnedMesh;
  });
  if (o.mesh === false && mesh) { (mesh as THREE.SkinnedMesh).removeFromParent(); mesh = null; }
  return { model, clips: gltf.animations, bones, mesh };
}
