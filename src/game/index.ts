// STUB — replaced by the game agent.
import * as THREE from 'three/webgpu';
import type { GameModule } from '../core/types';

const items: { id: string; mesh: THREE.Mesh }[] = [];
export const gameModule: GameModule = {
  init(ctx) {
    ctx.game.start = () => { if (ctx.game.phase !== 'playing') { ctx.game.phase = 'playing'; ctx.player.controllable = true; ctx.events.emit('game:start', {}); } };
    const geo = new THREE.OctahedronGeometry(0.6);
    const mat = new THREE.MeshStandardMaterial({ color: 0x66e0ff, emissive: 0x2299ff, emissiveIntensity: 2 });
    for (const c of ctx.level.crystals) {
      const mesh = new THREE.Mesh(geo, mat); mesh.position.set(...c.position); ctx.scene.add(mesh); items.push({ id: c.id, mesh });
    }
  },
  update(dt, ctx) {
    if (ctx.game.phase === 'playing') ctx.game.runTime += dt;
    for (const it of items) {
      it.mesh.rotation.y += dt;
      if (it.mesh.visible && it.mesh.position.distanceTo(ctx.player.position) < 2) {
        it.mesh.visible = false; ctx.game.collected.add(it.id);
        ctx.events.emit('crystal:collected', { id: it.id, count: ctx.game.collected.size, total: ctx.game.total, position: it.mesh.position.clone() });
        ctx.env.timeOfDayTarget = ctx.game.collected.size / ctx.game.total;
      }
    }
  },
};
