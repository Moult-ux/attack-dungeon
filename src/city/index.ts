// STUB — replaced by the city agent.
import * as THREE from 'three/webgpu';
import type { GameModule } from '../core/types';

export const cityModule: GameModule = {
  init(ctx) {
    const t = ctx.level.tower;
    const stone = new THREE.MeshStandardMaterial({ color: 0xd9cdb8 });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(t.radius, t.radius * 1.1, t.height, 20), stone);
    shaft.position.set(t.base[0], t.base[1] + t.height / 2, t.base[2]); shaft.castShadow = true;
    const top = new THREE.Mesh(new THREE.CylinderGeometry(t.platformRadius, t.platformRadius, 0.6, 20), stone);
    top.position.set(t.base[0], t.base[1] + t.height - 0.3, t.base[2]); top.castShadow = true;
    ctx.scene.add(shaft, top); ctx.collision.addStatic(shaft); ctx.collision.addStatic(top);
  },
};
