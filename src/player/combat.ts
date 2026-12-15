/**
 * « La Nuit des Zombies » — what the rules (src/zombies/) may do to the hero's body, besides `ctx.player`:
 * turn it toward a zombie when striking, knock it back when a zombie touches it, make it blink while invincible,
 * and ask where its weapon hand is. The player module (index.ts) fills these in during its init(); before that,
 * and in the Cité, every call is a harmless no-op.
 *
 * The attack POSE itself needs no call: the player module turns the `player:attack` event into `HeroFrame.attack`
 * and reads `ctx.zombies.weapon` into `HeroFrame.weapon` (the hero plays the strike, the weapon is drawn in hand).
 */
import type * as THREE from 'three/webgpu';

export const combat = {
  /** Face `yaw` right now (an auto-aimed strike or shot). Ignored while gliding. */
  face(_yaw: number): void {},
  /**
   * Knock the hero back along (dx, dz) (any length) at `speed` m/s with a small hop of `hop` m/s: the body leaves
   * the ground for a moment, air drag brings it to rest a couple of metres further.
   */
  knock(_dx: number, _dz: number, _speed: number, _hop: number): void {},
  /** World position of the weapon hand (right palm), where bolts and fireballs leave. Fills and returns `out`. */
  hand(out: THREE.Vector3): THREE.Vector3 { return out; },
  /** While true the hero is drawn every other few frames (invincibility after a hit). */
  blink: false,
};
