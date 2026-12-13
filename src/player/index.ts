// STUB — replaced by the player agent.
import * as THREE from 'three/webgpu';
import type { GameModule } from '../core/types';

let camYaw = 0, camPitch = 0.35;
const down = new THREE.Vector3(0, -1, 0), tmp = new THREE.Vector3();
export const playerModule: GameModule = {
  init(ctx) {
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.4, 1, 4, 12), new THREE.MeshStandardMaterial({ color: 0xff7a3d }));
    body.position.y = 0.9; body.castShadow = true;
    const root = new THREE.Group(); root.add(body); ctx.scene.add(root);
    const p = ctx.player; p.object = root;
    p.teleport = (pos, yaw) => { p.position.copy(pos); p.velocity.set(0, 0, 0); if (yaw !== undefined) p.yaw = yaw; };
    p.respawn = () => { const i = ctx.level.islands.find((i) => i.id === p.lastIsland) ?? ctx.level.islands[0]; p.teleport(new THREE.Vector3(...i.respawn)); ctx.events.emit('player:respawn', { island: i.id }); };
    camYaw = p.yaw + Math.PI;
  },
  update(dt, ctx) {
    const p = ctx.player, inp = ctx.input;
    camYaw -= inp.look.x; camPitch = THREE.MathUtils.clamp(camPitch - inp.look.y, -0.3, 1.2);
    if (p.controllable) {
      const s = Math.sin(camYaw), c = Math.cos(camYaw);
      // camera looks along (-s, -c); right = (c, -s)
      const fx = -s * inp.move.y + c * inp.move.x, fz = -c * inp.move.y - s * inp.move.x;
      p.velocity.x = fx * 7; p.velocity.z = fz * 7;
      if (Math.hypot(fx, fz) > 0.1) p.yaw = Math.atan2(fx, fz);
      if (inp.jumpPressed && p.grounded) p.velocity.y = 9;
    }
    p.gliding = !p.grounded && inp.jumpHeld && p.velocity.y < 0;
    p.velocity.y = Math.max(p.velocity.y - 25 * dt, p.gliding ? -2.4 : -40);
    p.position.addScaledVector(p.velocity, dt);
    const hit = ctx.collision.raycast(tmp.copy(p.position).setY(p.position.y + 1.2), down, 1.25);
    p.grounded = !!hit && p.velocity.y <= 0;
    if (hit && p.grounded) { p.position.y = hit.point.y; p.velocity.y = 0; }
    if (p.position.y < ctx.level.killY) p.respawn();
    p.object!.position.copy(p.position); p.object!.rotation.y = p.yaw;
    const d = 7;
    ctx.camera.position.set(p.position.x + Math.sin(camYaw) * Math.cos(camPitch) * d, p.position.y + 1.6 + Math.sin(camPitch) * d, p.position.z + Math.cos(camYaw) * Math.cos(camPitch) * d);
    ctx.camera.lookAt(p.position.x, p.position.y + 1.4, p.position.z);
  },
};
