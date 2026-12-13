import * as THREE from 'three/webgpu';
import type { GameContext } from './types';

/**
 * window.__game — hooks for automated screenshots and tests (tools/shot.mjs). Not used by gameplay code.
 */
export function installDebug(ctx: GameContext) {
  const api = {
    ready: false,
    ctx,
    /** Skip the title screen. */
    start() { ctx.game.start(); },
    teleport(x: number, y: number, z: number, yaw?: number) { ctx.player.teleport(new THREE.Vector3(x, y, z), yaw); },
    /** Jump the sky mood instantly (0 day .. 1 dusk). */
    setTimeOfDay(t: number) { ctx.env.timeOfDayTarget = t; ctx.env.timeOfDay = t; },
    /** Fixed camera for screenshots. Call with no args to release. */
    cam(px?: number, py?: number, pz?: number, tx = 0, ty = 60, tz = 0) {
      ctx.cameraOverride = px === undefined ? null : { position: new THREE.Vector3(px, py, pz), target: new THREE.Vector3(tx, ty, tz) };
    },
    /** Renderer statistics for perf budgets. */
    info() {
      const i = ctx.render.renderer.info as any;
      return {
        backend: ctx.render.backend, tier: ctx.quality.tier, phase: ctx.game.phase,
        drawCalls: i.render?.drawCalls ?? i.render?.calls, triangles: i.render?.triangles,
        geometries: i.memory?.geometries, textures: i.memory?.textures,
        collected: ctx.game.collected.size, total: ctx.game.total,
        player: { p: ctx.player.position.toArray().map((v) => +v.toFixed(2)), grounded: ctx.player.grounded, gliding: ctx.player.gliding, island: ctx.player.lastIsland },
      };
    },
  };
  (window as any).__game = api;
  return api;
}
