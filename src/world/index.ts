// STUB — replaced by the world agent.
import * as THREE from 'three/webgpu';
import type { GameModule } from '../core/types';

export const worldModule: GameModule = {
  init(ctx) {
    ctx.scene.background = new THREE.Color(0x7ec8ff);
    ctx.scene.fog = new THREE.Fog(0xbfe6ff, 120, 600);
    ctx.scene.add(new THREE.HemisphereLight(0xcfeaff, 0x6b7a4a, 1.2));
    const sun = new THREE.DirectionalLight(0xfff1d6, 3); sun.position.copy(ctx.env.sunDirection).multiplyScalar(200).add(new THREE.Vector3(0, 60, 0));
    sun.castShadow = true; sun.shadow.mapSize.setScalar(ctx.quality.shadowMapSize);
    const sc = sun.shadow.camera; sc.left = sc.bottom = -90; sc.right = sc.top = 90; sc.near = 1; sc.far = 500;
    sun.target.position.set(0, 60, 0); ctx.scene.add(sun, sun.target);
    const rock = new THREE.MeshStandardMaterial({ color: 0x8d8478 }), grass = new THREE.MeshStandardMaterial({ color: 0x6fbf4a });
    for (const i of ctx.level.islands) {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(i.radius, i.radius * 0.45, i.topY, 24), rock);
      body.position.set(i.x, i.topY / 2 - 0.3, i.z); body.receiveShadow = true;
      const top = new THREE.Mesh(new THREE.CylinderGeometry(i.radius, i.radius, 0.6, 24), grass);
      top.position.set(i.x, i.topY - 0.3, i.z); top.receiveShadow = true;
      ctx.scene.add(body, top); ctx.collision.addStatic(top);
    }
    const wood = new THREE.MeshStandardMaterial({ color: 0x9a6a3a });
    for (const b of ctx.level.bridges) {
      const a = new THREE.Vector3(...b.from), c = new THREE.Vector3(...b.to);
      const m = new THREE.Mesh(new THREE.BoxGeometry(b.width, 0.3, a.distanceTo(c)), wood);
      m.position.copy(a).add(c).multiplyScalar(0.5); m.position.y -= 0.15; m.lookAt(c); m.castShadow = m.receiveShadow = true;
      ctx.scene.add(m); ctx.collision.addStatic(m);
    }
    const clouds = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    clouds.rotation.x = -Math.PI / 2; clouds.position.y = ctx.level.cloudY; ctx.scene.add(clouds);
  },
  update(dt, ctx) { ctx.env.timeOfDay += (ctx.env.timeOfDayTarget - ctx.env.timeOfDay) * Math.min(1, dt * 0.5); },
};
