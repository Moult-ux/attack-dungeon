/**
 * Camera-facing quads batched into one geometry: lantern halos + light pools (additive), chimney smoke.
 * The quad is expanded in the vertex shader (materials.ts), so there is nothing to update per frame.
 */
import * as THREE from 'three/webgpu';

export class SpriteBatch {
  private pos: number[] = [];
  private corner: number[] = [];
  private sprite: number[] = [];
  private idx: number[] = [];
  private n = 0;

  get count() { return this.n; }

  add(x: number, y: number, z: number, a: number, b: number, c: number, d: number): this {
    const base = this.n * 4;
    for (const [cx, cy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { this.pos.push(x, y, z); this.corner.push(cx, cy); this.sprite.push(a, b, c, d); }
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    this.n++;
    return this;
  }

  build(material: THREE.Material, name: string): THREE.Mesh | null {
    if (!this.n) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('corner', new THREE.Float32BufferAttribute(this.corner, 2));
    g.setAttribute('sprite', new THREE.Float32BufferAttribute(this.sprite, 4));
    g.setIndex(this.idx);
    const mesh = new THREE.Mesh(g, material);
    mesh.name = name;
    mesh.frustumCulled = false; // quads live in the shader; the batch spans the whole archipelago anyway
    mesh.castShadow = mesh.receiveShadow = false;
    mesh.renderOrder = 5;
    return mesh;
  }
}

/** Lantern halos and ground pools. */
export class Glows extends SpriteBatch {
  private seed = 0;
  /** A light source at (x, y, z): halo of `size` metres; `pool` > 0 also paints a warm disc on the ground at `groundY`. */
  light(x: number, y: number, z: number, size: number, onAt: number, pool = 0, groundY = 0): this {
    const s = (this.seed = (this.seed + 0.6180339) % 1);
    this.add(x, y, z, size, s, 0, onAt);
    if (pool > 0) this.add(x, groundY + 0.06, z, pool, s, 1, onAt);
    return this;
  }
}

export class Smoke extends SpriteBatch {
  /** A chimney at (x, y, z): `puffs` looping puffs rising `rise` metres. */
  chimney(x: number, y: number, z: number, puffs = 5, size = 1.1, rise = 7): this {
    for (let i = 0; i < puffs; i++) this.add(x, y, z, size * (0.85 + 0.3 * ((i * 0.37) % 1)), (i + ((x * 0.13 + z * 0.29) % 1 + 1) % 1) / puffs, rise, 0);
    return this;
  }
}
