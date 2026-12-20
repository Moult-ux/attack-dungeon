/**
 * La Poupée — a stitched burlap voodoo-doll ghost from the kids' drawing (see body.ts). Everything a ghost does is
 * the ghost base's (../ghost/base.ts); here only her measurements, her atlas, and one touch of her own: she keeps her
 * pickaxe brandished up and forward (relative to her chest) whatever her right arm does, as in the drawing — so it
 * never hangs across her body when she runs or cheers (under the glider she holds it out to the side).
 */
import * as THREE from 'three/webgpu';
import type { GameContext } from '../../../core/types';
import type { HeroModel } from '../types';
import { BONE, PROP_R, createGhost } from '../ghost/base';
import { JOINTS, PICK_DIR, buildBody } from './body';
import { FACE_SHIFT, createAtlas } from './face';

const _chest = new THREE.Quaternion(), _hand = new THREE.Quaternion(), _fix = new THREE.Quaternion(), _inv = new THREE.Quaternion();
const _d1 = new THREE.Vector3(), _d2 = new THREE.Vector3(), _d3 = new THREE.Vector3();
/** While she hangs from the glider, the pickaxe is held out to the side instead (chest frame). */
const GLIDE_DIR = new THREE.Vector3(-0.85, -0.3, 0.42).normalize();

export async function createHero(ctx: GameContext): Promise<HeroModel> {
  let glideW = 0;
  return createGhost(ctx, {
    key: 'poupee',
    joints: JOINTS,
    build: buildBody,
    atlas: createAtlas,
    faceShift: FACE_SHIFT,
    metrics: { height: 2.0, cameraHeight: 1.5, radius: 0.32 },
    // the face is light fabric: it never glows
    faceGlow: 0,
    weaponScale: 0.5,
    sheet: { idle: 3.2, run: 0.74, cheer: 1.44 },
    update(b, f) {
      glideW = f.warped ? (f.gliding ? 1 : 0) : glideW + ((f.gliding ? 1 : 0) - glideW) * (1 - Math.exp(-f.dt / 0.12));
      // rotation of the right fist and of the chest (the bind pose has no rotations: products of the local ones)
      _chest.copy(b[BONE.hips].quaternion).multiply(b[BONE.spine].quaternion);
      _hand.copy(_chest).multiply(b[BONE.armR].quaternion).multiply(b[BONE.foreR].quaternion).multiply(b[BONE.handR].quaternion);
      _d1.copy(PICK_DIR).applyQuaternion(_hand);
      _d2.copy(PICK_DIR).lerp(_d3.copy(GLIDE_DIR), glideW).normalize().applyQuaternion(_chest);
      // the prop's local rotation R such that hand · R turns the handle from d1 back to d2: R = hand⁻¹ · fix · hand
      _fix.setFromUnitVectors(_d1, _d2);
      _inv.copy(_hand).invert();
      b[PROP_R].quaternion.copy(_inv).multiply(_fix).multiply(_hand);
    },
  });
}
