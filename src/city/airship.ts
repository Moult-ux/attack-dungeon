/**
 * Airships circling the archipelago: striped balloon, wooden gondola with lit windows, spinning propeller,
 * streamers trailing behind. Procedural; 3 draw calls each (hull, propeller, cloth).
 */
import * as THREE from 'three/webgpu';
import { Builder, trs } from './builder';
import { ClothBuilder } from './cloth';
import { C, type Animated, type Dress } from './context';
import { createClothMaterial, createUniforms } from './materials';

/** Striped envelope: an egg-shaped body of revolution along Z whose gores alternate between two colours. */
function envelope(L: number, R: number, gores: number, rings: number, a: THREE.Color, b: THREE.Color): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], col: number[] = [], idx: number[] = [];
  const prof = (t: number) => { const s = Math.sin(Math.PI * Math.pow(t, 0.88)); return [R * Math.pow(Math.max(s, 0), 0.72), (t - 0.5) * L]; };
  for (let g = 0; g < gores; g++) {
    const c = g % 2 ? b : a;
    const base = pos.length / 3;
    for (let i = 0; i <= rings; i++) {
      const t = i / rings, [r, z] = prof(t), [r2, z2] = prof(Math.min(1, t + 0.01)), [r1, z1] = prof(Math.max(0, t - 0.01));
      // outward normal of the profile (dr, dz) → (dz, -dr)
      const dr = r2 - r1, dz = z2 - z1, nl = Math.hypot(dr, dz) || 1;
      for (const k of [0, 1]) {
        const ang = ((g + k) / gores) * Math.PI * 2;
        const cx = Math.cos(ang), cy = Math.sin(ang);
        pos.push(cx * r, cy * r, z);
        nor.push((cx * dz) / nl, (cy * dz) / nl, -dr / nl);
        // belly darker, a soft highlight on top: baked shading that survives any light
        const shade = 0.86 + 0.14 * (cy * 0.5 + 0.5);
        col.push(c.r * shade, c.g * shade, c.b * shade);
      }
    }
    for (let i = 0; i < rings; i++) { const p = base + i * 2; idx.push(p, p + 1, p + 2, p + 1, p + 3, p + 2); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  return geo;
}

interface Scheme { a: number; b: number; accent: number; cloth: number }

function buildAirship(d: Dress, scheme: Scheme, clothMat: THREE.Material): { group: THREE.Group; prop: THREE.Mesh } {
  const b = new Builder(d.kit);
  const white = 0xffffff;
  // balloon
  b.geo(envelope(13, 3.1, 16, 10, new THREE.Color(scheme.a), new THREE.Color(scheme.b)), trs(0, 4.6, 0), white);
  b.lathe(0, 4.6, 0, [[3.16, -0.16], [3.16, 0.16]], scheme.accent, { sides: 20, pitch: Math.PI / 2 });
  b.blob(0, 4.6, 6.45, 0.36, C.gold, { detail: 1 });
  // tail fins
  for (const roll of [0, 2.094, -2.094]) b.with(trs(0, 4.6, -5.0, 0, 1, 0, roll), () => { b.box(0, 2.0, -0.3, 0.14, 2.3, 2.6, scheme.accent, { pitch: -0.35, bevel: 0.05 }); });
  // gondola: chunky little boat
  b.box(0, 0.2, 0, 2.1, 1.25, 5.2, C.wood, { bevel: 0.3, shadeBottom: 0.65 });
  b.cyl(0, 0.2, 3.05, 0.62, 0.05, 1.9, C.wood, { sides: 4, pitch: Math.PI / 2, yaw: 0, shadeBottom: 0.8 });
  b.box(0, 0.86, 0, 2.3, 0.14, 5.4, C.woodDark, { bevel: 0.05 });
  b.box(0, 1.35, -1.6, 1.7, 1.0, 1.9, C.plaster, { bevel: 0.08 });
  b.box(0, 1.95, -1.6, 2.0, 0.24, 2.3, scheme.accent, { bevel: 0.08 });
  for (const s of [-1, 1]) { b.box(s * 0.86, 1.4, -1.6, 0.05, 0.5, 0.9, 0x3d4a66, { glow: 1.1, glowAt: 0.4 }); b.box(s * 1.08, 1.05, 1.1, 0.05, 0.42, 3.0, C.woodDark); }
  // lamps at bow and stern
  for (const z of [2.4, -2.75]) { b.box(0, 1.55, z, 0.06, 1.3, 0.06, C.iron); b.box(0, 2.3, z, 0.3, 0.4, 0.3, C.glass, { glow: 1.4, glowAt: 0.38 }); b.cyl(0, 2.5, z, 0.28, 0.02, 0.2, C.iron, { sides: 4, yaw: Math.PI / 4 }); }
  // rigging
  for (const [x, z] of [[-1.05, 2.2], [1.05, 2.2], [-1.05, -2.3], [1.05, -2.3], [-1.05, 0], [1.05, 0]]) {
    const top = new THREE.Vector3(x * 1.9, 3.0 + (z === 0 ? -0.5 : 0), z * 1.5), bot = new THREE.Vector3(x, 0.9, z);
    const mid = top.clone().add(bot).multiplyScalar(0.5), len = top.distanceTo(bot);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), top.clone().sub(bot).normalize());
    b.geo(new THREE.CylinderGeometry(0.035, 0.035, len, 4), new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1)), C.woodDark);
  }
  // propeller shaft
  b.drum(0, 0.3, -2.9, 0.16, 0.9, C.iron, { sides: 8 });
  const hull = new THREE.Mesh(b.build(), d.cityMat);
  hull.name = 'city-airship'; hull.castShadow = false; hull.receiveShadow = false;

  const pb = new Builder(d.kit);
  pb.drum(0, 0, 0, 0.24, 0.3, C.gold, { sides: 8 });
  for (let i = 0; i < 3; i++) pb.with(trs(0, 0, 0, 0, 1, 0, (i * Math.PI * 2) / 3), () => { pb.box(0, 0.85, 0, 0.42, 1.5, 0.06, C.woodLight, { yaw: 0.45, bevel: 0.02 }); });
  const prop = new THREE.Mesh(pb.build(), d.cityMat);
  prop.name = 'city-airship-propeller'; prop.position.set(0, 0.3, -3.45);

  const cb = new ClothBuilder();
  // streamers trail from the tail and the gondola (the cloth "wind" of an airship blows from bow to stern)
  cb.poleFlag(0, 6.9, -5.6, 5.5, 1.0, scheme.cloth, { tail: -1, nx: 9 });
  cb.poleFlag(0, 2.2, -2.75, 2.6, 0.7, scheme.cloth, { tail: 0.3, stripe: C.cream });
  for (const s of [-1, 1]) cb.banner(s * 1.17, 0.8, 0.3, Math.PI / 2, 1.5, 1.5, scheme.cloth, C.gold);
  const cloth = cb.build(clothMat)!;
  cloth.receiveShadow = false;

  const group = new THREE.Group();
  group.add(hull, prop, cloth);
  return { group, prop };
}

export function addAirships(d: Dress): void {
  // their own cloth uniforms: relative wind = straight astern, strong
  const u = createUniforms();
  u.wind.value.set(0, 0.85, -1);
  u.timeOfDay = d.uniforms.timeOfDay;
  const clothMat = createClothMaterial(u);
  const ships: { s: Scheme; rx: number; rz: number; y: number; period: number; phase: number; size: number }[] = [
    { s: { a: C.red, b: C.cream, accent: C.gold, cloth: C.red }, rx: 118, rz: 104, y: 86, period: 190, phase: 0.62, size: 1.7 },
    { s: { a: C.blue, b: C.cream, accent: C.yellow, cloth: C.blue }, rx: 172, rz: 150, y: 108, period: 260, phase: 0.1, size: 2.0 },
  ];
  for (const sh of ships) {
    const { group, prop } = buildAirship(d, sh.s, clothMat);
    group.scale.setScalar(sh.size);
    d.root.add(group);
    const anim: Animated = {
      update(t, dt) {
        const a = (t / sh.period + sh.phase) * Math.PI * 2;
        const x = Math.cos(a) * sh.rx, z = Math.sin(a) * sh.rz;
        // heading = direction of travel; a slow pitch and roll like a boat on a swell
        const vx = -Math.sin(a) * sh.rx, vz = Math.cos(a) * sh.rz;
        group.position.set(x, sh.y + Math.sin(t * 0.21 + sh.phase * 9) * 2.2, z);
        group.rotation.set(Math.sin(t * 0.33 + sh.phase * 5) * 0.035, Math.atan2(vx, vz), -0.06 + Math.sin(t * 0.27) * 0.03, 'YXZ');
        prop.rotation.z += dt * 9;
      },
    };
    anim.update(0, 0, d.ctx);
    d.animated.push(anim);
  }
}
