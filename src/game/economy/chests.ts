/**
 * The 18 chests (one instanced draw call) and the striped balloons that carry the airborne ones (one more).
 *
 * Everything moves in the vertex shader from a handful of per-instance numbers, so nothing is uploaded per frame:
 *  - `aI0` x, y, z, yaw · `aI1` tier scale, tier (0 bois, 1 doré, 2 royal), phase, airborne
 *  - `aI2` (dynamic) opening time (FAR_FUTURE = closed), « near » 0..1 (the rattle when the hero is close), spare
 * Opening, from the contact time t = 0 (docs/design/boutique.md § 2.3): squash to 0.8 with three shakes, at 0.25 s
 * the lid springs to 115° and settles at 100° while the body stretches to 1.25, the gold heap inside lights up and
 * sinks as the coins fly out, then the chest stays open, empty and a little dimmer. A balloon pops at 0.25 s and its
 * chest hangs a moment before dropping into the clouds.
 */
import * as THREE from 'three/webgpu';
import type { ChestTier, LevelData } from '../../core/level';
import { FAR_FUTURE, uDusk, uTime } from '../shared';
import { BALLOON, CHEST, HINGE, PART, SURF, buildBalloonGeometry, buildChestGeometry } from './geometry';
import {
  abs, atan, attribute, band, cameraPosition, cameraViewMatrix, exp, float, floor, fract, fwidth, hash1, hex, max, mix, normalGeometry,
  normalize, positionGeometry, positionWorld, pow, rotXAbout, rotXDir, rotY, rotZ, sin, smoothstep, step, vec2, vec3, vec4, dot, type N,
} from './nodes';

export const TIER_INDEX: Record<ChestTier, number> = { bois: 0, dore: 1, royal: 2 };
export const TIER_SCALE: Record<ChestTier, number> = { bois: 1, dore: 1.1, royal: 1.3 };
/** Seconds from contact to the pop of the lid. */
export const POP_AT = 0.25;
/** Seconds from contact until a balloon chest, its balloon gone, starts to fall. */
export const DROP_AT = 0.95;
/** Lid angle once open (rad). */
const LID_OPEN = (100 * Math.PI) / 180;

/** Pick one of three nodes by tier (0, 1, 2). */
const byTier = (tier: N, a: N, b: N, c: N): N => mix(mix(a, b, step(0.5, tier)), c, step(1.5, tier));
const isKind = (kind: N, k: number): N => step(abs(kind.sub(k)), 0.5);

/** Pendulum sway of an airborne chest under its balloon (same numbers for both meshes so they move as one). */
function sway(phase: N, air: N): { bob: N; ax: N; az: N } {
  return {
    bob: sin(uTime.mul(0.8).add(phase.mul(3))).mul(0.22).mul(air),
    ax: sin(uTime.mul(0.63).add(phase)).mul(0.06).mul(air),
    az: sin(uTime.mul(0.51).add(phase.mul(1.7))).mul(0.05).mul(air),
  };
}
/** Apply the sway (rotation about the balloon's centre, bob) to a point and to a direction. */
function applySway(p: N, n: N, s: { bob: N; ax: N; az: N }): { p: N; n: N } {
  const cy = BALLOON.cy;
  let q = rotZ(p.sub(vec3(0, cy, 0)), s.az).add(vec3(0, cy, 0));
  q = rotXAbout(q, s.ax, cy, 0).add(vec3(0, s.bob, 0));
  return { p: q, n: rotXDir(rotZ(n, s.az), s.ax) };
}

export interface ChestSlot {
  id: string;
  index: number;
  tier: ChestTier;
  airborne: boolean;
  /** Balloon instance, or -1. */
  balloon: number;
  /** World position of the chest's base and its yaw. */
  pos: THREE.Vector3;
  yaw: number;
  scale: number;
  /** ctx.elapsed at contact, or FAR_FUTURE while closed. */
  openedAt: number;
  near: number;
}

export class Chests {
  readonly mesh: THREE.Mesh;
  readonly balloons: THREE.Mesh | null = null;
  readonly slots: ChestSlot[] = [];
  private state: THREE.InstancedBufferAttribute;
  private bState: THREE.InstancedBufferAttribute | null = null;
  private place: THREE.InstancedBufferAttribute;
  private bPlace: THREE.InstancedBufferAttribute | null = null;

  constructor(level: LevelData) {
    const list = level.chests;
    const n = list.length;
    const g = buildChestGeometry();
    g.instanceCount = n;
    this.place = inst(g, 'aI0', 4, n);
    const look = inst(g, 'aI1', 4, n);
    this.state = inst(g, 'aI2', 4, n, true);
    let b = 0;
    list.forEach((c, i) => {
      const scale = TIER_SCALE[c.tier], phase = (i * 2.399) % (Math.PI * 2);
      this.place.setXYZW(i, c.position[0], c.position[1], c.position[2], c.yaw);
      look.setXYZW(i, scale, TIER_INDEX[c.tier], phase, c.airborne ? 1 : 0);
      this.state.setXYZW(i, FAR_FUTURE, 0, 0, 0);
      this.slots.push({
        id: c.id, index: i, tier: c.tier, airborne: c.airborne, balloon: c.airborne ? b++ : -1,
        pos: new THREE.Vector3(...c.position), yaw: c.yaw, scale, openedAt: FAR_FUTURE, near: 0,
      });
    });
    this.mesh = new THREE.Mesh(g, chestMaterial());
    setup(this.mesh, 'treasure-chests');

    if (b > 0) {
      const bg = buildBalloonGeometry();
      bg.instanceCount = b;
      this.bPlace = inst(bg, 'aI0', 4, b);
      const bLook = inst(bg, 'aI1', 4, b);
      this.bState = inst(bg, 'aI2', 4, b, true);
      for (const s of this.slots) {
        if (s.balloon < 0) continue;
        this.bPlace.setXYZW(s.balloon, s.pos.x, s.pos.y, s.pos.z, s.yaw);
        bLook.setXYZW(s.balloon, s.scale, TIER_INDEX[s.tier], (s.index * 2.399) % (Math.PI * 2), 1);
        this.bState.setXYZW(s.balloon, FAR_FUTURE, 0, 0, 0);
      }
      this.balloons = new THREE.Mesh(bg, balloonMaterial());
      setup(this.balloons, 'treasure-balloons');
    }
  }

  /** Re-seat a chest (after the ground under it has been measured). */
  move(i: number, y: number): void {
    const s = this.slots[i];
    s.pos.y = y;
    this.place.setY(i, y); this.place.needsUpdate = true;
    if (s.balloon >= 0 && this.bPlace) { this.bPlace.setY(s.balloon, y); this.bPlace.needsUpdate = true; }
  }

  open(i: number, now: number): void {
    const s = this.slots[i];
    s.openedAt = now; s.near = 0;
    this.state.setXY(i, now, 0); this.state.needsUpdate = true;
    if (s.balloon >= 0 && this.bState) { this.bState.setX(s.balloon, now); this.bState.needsUpdate = true; }
  }

  /** Closed and full again (save reset). */
  close(i: number): void {
    const s = this.slots[i];
    s.openedAt = FAR_FUTURE; s.near = 0;
    this.state.setXY(i, FAR_FUTURE, 0); this.state.needsUpdate = true;
    if (s.balloon >= 0 && this.bState) { this.bState.setX(s.balloon, FAR_FUTURE); this.bState.needsUpdate = true; }
  }

  /** Rattle amount 0..1 (only uploads when it really changes). */
  setNear(i: number, v: number): void {
    const s = this.slots[i];
    if (Math.abs(v - s.near) < 0.03 && !(v === 0 && s.near !== 0)) return;
    s.near = v;
    this.state.setY(i, v); this.state.needsUpdate = true;
  }

  /**
   * World position of the chest's mouth (where the coins come out) at time `now`, following the sway of a balloon
   * chest closely enough for the coin fountain. Writes into `out`.
   */
  mouth(i: number, now: number, out: THREE.Vector3): THREE.Vector3 {
    const s = this.slots[i];
    const k = s.scale;
    out.set(0, CHEST.hb + 0.08, 0);
    if (s.airborne) {
      const phase = (i * 2.399) % (Math.PI * 2);
      out.y += Math.sin(now * 0.8 + phase * 3) * 0.22;
      const t = now - s.openedAt;
      if (t > DROP_AT) out.y -= 4.9 * (t - DROP_AT) * (t - DROP_AT);
    }
    out.multiplyScalar(k);
    return out.add(s.pos);
  }
}

function inst(g: THREE.InstancedBufferGeometry, name: string, size: number, n: number, dynamic = false): THREE.InstancedBufferAttribute {
  const a = new THREE.InstancedBufferAttribute(new Float32Array(n * size), size);
  if (dynamic) a.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute(name, a);
  return a;
}

function setup(m: THREE.Mesh, name: string): void {
  m.name = name;
  m.frustumCulled = false;
  m.matrixAutoUpdate = false;
  // Nothing new casts a shadow (the shadow pass would re-draw it); the chests still receive the world's shadows and
  // sit on a soft contact blob drawn by the treasure FX.
  m.castShadow = false;
  m.receiveShadow = true;
}

// ================================================================ chest material
function chestMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.8, metalness: 0 });
  m.name = 'treasure-chest';

  const i0: N = attribute('aI0', 'vec4'), i1: N = attribute('aI1', 'vec4'), i2: N = attribute('aI2', 'vec4');
  const surf: N = attribute('aSurf', 'vec4');
  const pL: N = positionGeometry, nL: N = normalGeometry;
  const kind: N = surf.x, part: N = surf.y;
  const scale: N = i1.x, tier: N = i1.y, phase: N = i1.z, air: N = i1.w;

  // ------------------------------------------------------------ timeline
  const t: N = uTime.sub(i2.x); // < 0 while closed
  const opened: N = step(0, t);
  const popped: N = step(POP_AT, t);
  const u: N = max(t.sub(POP_AT), 0);
  const near: N = i2.y.mul(float(1).sub(opened));
  // rattle in bursts when the hero is close
  const burst: N = smoothstep(0.55, 1, sin(uTime.mul(2.7).add(phase.mul(4)))).mul(near);
  const hop: N = abs(sin(uTime.mul(17))).mul(0.03).mul(burst);
  const rattleRoll: N = sin(uTime.mul(37)).mul(0.045).mul(burst);
  const chatter: N = near.mul(0.035).add(burst.mul(sin(uTime.mul(41)).mul(0.04).add(0.07)));
  // squash (0 → 0.25 s) then elastic stretch
  const kq: N = t.div(POP_AT).clamp(0, 1);
  const squash: N = float(1).sub(smoothstep(0, 0.4, kq).mul(0.2));
  const stretch: N = exp(u.mul(-7)).mul(sin(u.mul(20).add(1.5708))).mul(0.25).add(1);
  const sy: N = mix(float(1), mix(squash, stretch, popped), opened);
  const sxz: N = float(1).div(sy.sqrt());
  const shake: N = sin(t.mul(Math.PI * 2 * 12)).mul(0.075).mul(float(1).sub(kq)).mul(opened).mul(float(1).sub(popped));
  const roll: N = rattleRoll.add(shake);
  // lid: chatter while closed, spring once popped (first peak ≈ 115°, settles at 100°)
  const spring: N = float(1).sub(exp(u.mul(-8.5)).mul(sin(u.mul(14).add(1.5708)))).mul(LID_OPEN);
  const lid: N = mix(chatter, spring, popped);
  // the heap of gold sinks while the coins fly out
  const sink: N = smoothstep(POP_AT + 0.1, POP_AT + 1.4, t).mul(CHEST.hb - CHEST.floor + 0.08);

  const isLid: N = isKind(part, PART.lid), isHeap: N = isKind(part, PART.heap);
  let p: N = mix(pL, rotXAbout(pL, lid, HINGE.y, HINGE.z), isLid);
  let n: N = mix(nL, rotXDir(nL, lid), isLid);
  p = p.sub(vec3(0, sink.mul(isHeap), 0));
  p = vec3(p.x.mul(sxz), p.y.mul(sy), p.z.mul(sxz));
  p = rotZ(p, roll).add(vec3(0, hop, 0));
  n = rotZ(n, roll);
  const sw = applySway(p, n, sway(phase, air));
  p = sw.p; n = sw.n;
  // a balloon chest falls once its balloon has popped, tumbling, and is gone after a few seconds
  const fall: N = max(t.sub(DROP_AT), 0).mul(air);
  p = rotZ(p.sub(vec3(0, 0.3, 0)), fall.mul(1.3)).add(vec3(0, 0.3, 0)).sub(vec3(0, fall.mul(fall).mul(4.9).div(scale), 0));
  n = rotZ(n, fall.mul(1.3));
  const gone: N = float(1).sub(step(4.5, fall));
  const world: N = rotY(p.mul(scale.mul(gone)), i0.w).add(i0.xyz);
  const nWorld: N = rotY(n, i0.w);
  m.positionNode = world;
  const nW: N = normalize(nWorld.toVarying('vChestNormal'));
  m.normalNode = normalize(cameraViewMatrix.mul(vec4(nW, 0)).xyz);

  // ------------------------------------------------------------ surfaces
  const ax: N = abs(pL.x), ay: N = pL.y, az: N = abs(pL.z);
  const shell: N = isKind(kind, SURF.shell), gold: N = isKind(kind, SURF.gold), gem: N = isKind(kind, SURF.gem);
  const inside: N = isKind(kind, SURF.inside), heap: N = isKind(kind, SURF.heap), iron: N = isKind(kind, SURF.iron);
  const { hw, hd, hb, foot, lip, over } = CHEST;
  // planks: horizontal on the body, along the barrel on the lid (by angle around the lid's axis)
  const vBody: N = ay.div(0.094);
  const vLid: N = atan(ay.sub(hb + 0.01), pL.z).div(Math.PI / 5);
  const v: N = mix(vBody, vLid, isLid);
  const dv: N = abs(fract(v.add(0.5)).sub(0.5));
  const groove: N = float(1).sub(smoothstep(0.035, max(fwidth(v), 1e-4).add(0.06), dv));
  const plank: N = floor(v);
  const tint: N = hash1(plank.add(isLid.mul(13)).add(tier.mul(5.3)).add(phase)).mul(0.18).add(0.88);
  const grain: N = sin(pL.x.mul(47).add(sin(pL.x.mul(8.3).add(plank.mul(2.1))).mul(2.6)).add(plank.mul(1.7))).mul(0.05).add(0.95);
  // metal bands (iron on wood, gold on lacquer): two wrapping straps, the corners, the rims and the lid's lips and ends
  const bandX = 0.27, bandW = 0.044;
  const strap: N = band(ax.sub(bandX), bandW);
  const front: N = step(0.6, abs(nL.z)), side: N = step(0.6, abs(nL.x));
  const corner: N = max(smoothstep(hw - 0.055, hw - 0.05, ax).mul(front), smoothstep(hd - 0.055, hd - 0.05, az).mul(side)).mul(float(1).sub(isLid));
  const rims: N = max(step(hb - 0.05, ay), step(ay, foot + 0.045)).mul(float(1).sub(isLid));
  const lidRim: N = max(step(ay, hb + lip - 0.012), step(hw + over - 0.035, ax)).mul(isLid);
  const metal: N = max(max(strap, corner), max(rims, lidRim)).clamp(0, 1);
  // a raised strap: darker edges, a light ridge in the middle
  const ridge: N = float(1).sub(abs(ax.sub(bandX)).div(bandW)).clamp(0, 1);
  const strapShade: N = mix(float(1), ridge.mul(0.45).add(0.72), strap);
  // studs along the straps, in the middle of every plank
  const studD: N = vec2(ax.sub(bandX), fract(v).sub(0.5).mul(0.094)).length();
  const studC: N = vec2(ax.sub(hw - 0.026), fract(v).sub(0.5).mul(0.094)).length();
  const studs: N = max(band(studD, 0.0135), band(studC, 0.012).mul(front).mul(float(1).sub(isLid))).mul(shell).mul(step(foot + 0.05, ay)).mul(step(ay, hb - 0.055).add(isLid).clamp(0, 1));

  // ------------------------------------------------------------ colours (linear)
  const GOLD = hex(0xf6c445);
  const wood: N = byTier(tier, hex(0xc7894b), hex(0xc8312c), hex(0x2c3d93));
  const metalCol: N = byTier(tier, hex(0x646b80), GOLD, GOLD);
  const gemCol: N = byTier(tier, hex(0x343849), hex(0xe0173f), hex(0x22e3cf));
  const woodLit: N = wood.mul(tint).mul(mix(float(1), grain, step(tier, 0.5).mul(0.8).add(0.2))).mul(mix(float(1), float(0.5), groove));
  let albedo: N = mix(woodLit, metalCol.mul(strapShade), metal);
  albedo = mix(albedo, GOLD.mul(0.95), studs);
  albedo = albedo.mul(shell)
    .add(GOLD.mul(gold))
    .add(gemCol.mul(gem))
    .add(hex(0xb07440).mul(tint).mul(grain).mul(mix(float(1), float(0.45), groove)).mul(0.42).mul(inside))
    .add(GOLD.mul(heap))
    .add(metalCol.mul(iron));
  const ao: N = surf.z;
  const dimmed: N = smoothstep(2.4, 3.4, t);
  albedo = albedo.mul(mix(float(0.5), float(1), ao)).mul(mix(float(1), float(0.8), dimmed));
  m.colorNode = albedo;

  const goldish: N = max(max(gold, heap), max(studs, metal.mul(shell).mul(step(0.5, tier)))).add(iron.mul(step(0.5, tier))).clamp(0, 1);
  const lacquer: N = byTier(tier, float(0.84), float(0.42), float(0.5));
  m.roughnessNode = mix(lacquer, float(0.36), goldish).mul(shell.add(gold).add(iron)).add(gem.mul(0.18)).add(inside.mul(0.95)).add(heap.mul(0.3)).clamp(0.12, 1);

  // ------------------------------------------------------------ light
  const view: N = normalize(cameraPosition.sub(positionWorld));
  const fres: N = pow(float(1).sub(dot(nW, view).clamp(0, 1)), 3);
  // a glint sweeps diagonally over the gold every few seconds (closed chests only): the eye catches it
  const cycle: N = fract(uTime.mul(0.21).add(phase.mul(0.37)));
  const sweepPos: N = cycle.mul(3.4).sub(1.1);
  const w: N = pL.x.mul(0.7).add(ay).sub(sweepPos);
  const sweep: N = exp(w.mul(w).mul(-110)).mul(step(cycle, 0.5)).mul(float(1).sub(opened));
  const dusk: N = uDusk;
  const goldGlow: N = GOLD.mul(fres.mul(mix(0.28, 0.85, dusk)).add(sweep.mul(mix(1.1, 2.4, dusk)))).mul(goldish);
  // the gem: a turquoise light in the royal lock, a ruby glow in the golden one
  const gemPulse: N = sin(uTime.mul(2.6).add(phase)).mul(0.15).add(0.85);
  const gemGlow: N = gemCol.mul(byTier(tier, float(0), mix(0.12, 0.8, dusk), mix(0.9, 2.6, dusk))).mul(gemPulse).mul(gem).mul(mix(float(1), float(0.35), dimmed));
  // gold light from inside: a slit while it rattles, a burst at the pop, a warm glow that dies as the heap empties
  const glowIn: N = near.mul(1.4).add(opened.mul(mix(t.div(POP_AT).clamp(0, 1).mul(1.6), exp(u.mul(-1.7)).mul(3.2), popped)));
  const warm: N = vec3(1.0, 0.56, 0.14);
  const innerGlow: N = warm.mul(glowIn).mul(inside.mul(mix(0.6, 1, ao)).add(heap.mul(1.4)));
  // a cool sky rim keeps the chunky silhouette readable on grass and stone (as on the heroes)
  const rim: N = mix(vec3(0.55, 0.75, 1.0), vec3(1.0, 0.6, 0.4), dusk).mul(fres.mul(0.12)).mul(shell);
  m.emissiveNode = goldGlow.add(gemGlow).add(innerGlow).add(rim);
  return m;
}

// ================================================================ balloon material
function balloonMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
  m.name = 'treasure-balloon';
  const i0: N = attribute('aI0', 'vec4'), i1: N = attribute('aI1', 'vec4'), i2: N = attribute('aI2', 'vec4');
  const surf: N = attribute('aSurf', 'vec4');
  const pL: N = positionGeometry, nL: N = normalGeometry;
  const scale: N = i1.x, phase: N = i1.z;
  const t: N = uTime.sub(i2.x);
  // pop: swells a little, then gone (the confetti are the treasure FX)
  const pop: N = float(1).add(smoothstep(POP_AT - 0.08, POP_AT, t).mul(0.14)).mul(float(1).sub(step(POP_AT + 0.02, t)));
  const isEnvelope: N = step(surf.x, 1.5);
  // the envelope breathes a little in the wind; ropes and hoop stay put
  const breathe: N = sin(uTime.mul(1.3).add(phase).add(pL.y.mul(1.7))).mul(0.025).mul(isEnvelope).add(1);
  const local: N = vec3(pL.x.mul(breathe), pL.y, pL.z.mul(breathe));
  // ropes stay with the chest; the envelope swells around its centre
  const centre: N = vec3(0, BALLOON.cy, 0);
  const swollen: N = mix(local, local.sub(centre).mul(pop).add(centre), isEnvelope);
  const shown: N = mix(swollen, swollen.mul(pop.min(1)), float(1).sub(isEnvelope));
  const sw = applySway(shown, nL, sway(phase, float(1)));
  m.positionNode = rotY(sw.p.mul(scale), i0.w).add(i0.xyz);
  const nW: N = normalize(rotY(sw.n, i0.w).toVarying('vBalloonNormal'));
  m.normalNode = normalize(cameraViewMatrix.mul(vec4(nW, 0)).xyz);

  const red = hex(0xd9363e), cream = hex(0xf5e7cc), rope = hex(0x8a5a32);
  const k: N = surf.x;
  const col: N = mix(mix(red, cream, step(0.5, k)), rope, step(1.5, k));
  // a darker band around the equator and the top cap: reads as a sewn balloon
  const capBand: N = smoothstep(BALLOON.cy + BALLOON.r * 0.86, BALLOON.cy + BALLOON.r * 0.9, pL.y).mul(isEnvelope);
  m.colorNode = mix(col, hex(0xf2b632), capBand).mul(mix(float(0.55), float(1), surf.z));
  // at dusk the envelope glows softly from inside, like a paper lantern
  const lantern: N = smoothstep(BALLOON.cy + BALLOON.r, BALLOON.cy - BALLOON.r, pL.y).mul(isEnvelope).mul(smoothstep(0.45, 1, uDusk));
  m.emissiveNode = vec3(1.0, 0.5, 0.18).mul(lantern.mul(0.5));
  return m;
}
