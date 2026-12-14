import * as THREE from 'three/webgpu';
import type { GameContext, HeroKey } from './types';

/**
 * window.__game — hooks for automated screenshots and tests (tools/shot.mjs). Not used by gameplay code.
 */
export function installDebug(ctx: GameContext) {
  const drawn = { drawCalls: 0, triangles: 0 };
  const api = {
    ready: false,
    /** While true the main loop neither updates nor draws: the canvas keeps its last frame (fast, exact screenshots). */
    frozen: false,
    /** Number of frames drawn so far (tests wait in frames, not in milliseconds: the software GPU is slow). */
    frame: 0,
    /** `?sync=1`: the loop waits for the GPU after every frame (see main.ts). Set by tools/shot.mjs. */
    sync: new URLSearchParams(location.search).get('sync') === '1',
    ctx,
    /** Skip the title screen. */
    start() { ctx.game.start(); },
    teleport(x: number, y: number, z: number, yaw?: number) { ctx.player.teleport(new THREE.Vector3(x, y, z), yaw); },
    /** Key of the hero model on screen ('mage' | 'fidele' | 'aventurier' | 'mini'). */
    hero() { return ctx.player.hero; },
    /** Catalogue: `[{ key, name, description }]`. */
    heroes() { return ctx.player.heroes; },
    /** Swap the hero model at runtime; resolves once the new one is drawn-ready (see PlayerState.setHero). */
    setHero(key: HeroKey) { return ctx.player.setHero(key); },
    /** Jump the sky mood instantly (0 day .. 1 dusk). */
    setTimeOfDay(t: number) { ctx.env.timeOfDayTarget = t; ctx.env.timeOfDay = t; },
    /** Fixed camera for screenshots. Call with no args to release. */
    cam(px?: number, py?: number, pz?: number, tx = 0, ty = 60, tz = 0) {
      ctx.cameraOverride = px === undefined ? null : { position: new THREE.Vector3(px, py, pz), target: new THREE.Vector3(tx, ty, tz) };
    },
    /** Called by the loop after each drawn frame: keeps that frame's counters (the renderer resets them every tick). */
    sample() {
      const i = ctx.render.renderer.info as any;
      drawn.drawCalls = i.render?.drawCalls ?? i.render?.calls ?? 0; drawn.triangles = i.render?.triangles ?? 0;
      api.frame++;
    },
    /** Renderer statistics for perf budgets. */
    info() {
      const i = ctx.render.renderer.info as any;
      return {
        backend: ctx.render.backend, tier: ctx.quality.tier, phase: ctx.game.phase,
        pixelRatio: ctx.render.debug?.pixelRatio(), postFX: ctx.render.debug?.postFX(), timeOfDay: +ctx.env.timeOfDay.toFixed(2),
        drawCalls: drawn.drawCalls, triangles: drawn.triangles,
        geometries: i.memory?.geometries, textures: i.memory?.textures,
        collected: ctx.game.collected.size, total: ctx.game.total,
        hero: ctx.player.hero,
        player: { p: ctx.player.position.toArray().map((v) => +v.toFixed(2)), grounded: ctx.player.grounded, gliding: ctx.player.gliding, island: ctx.player.lastIsland },
      };
    },
    /**
     * Triangles of the visible meshes in the scene graph, grouped by the first part of their name
     * (`world:tops` → world, `city-market` → city). A static estimate (no culling, no shadow pass) to see
     * which module owns the budget.
     */
    breakdown() {
      const out: Record<string, { meshes: number; triangles: number }> = {};
      ctx.scene.traverseVisible((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || !m.geometry) return;
        const g = m.geometry as THREE.BufferGeometry & { instanceCount?: number };
        const per = (g.index ? g.index.count : g.attributes.position?.count ?? 0) / 3;
        const inst = (m as unknown as THREE.InstancedMesh).isInstancedMesh ? (m as unknown as THREE.InstancedMesh).count : Number.isFinite(g.instanceCount) ? g.instanceCount! : 1;
        const key = (m.name || '(unnamed)').split(/[:\-_ ]/)[0] || '(unnamed)';
        const e = (out[key] ??= { meshes: 0, triangles: 0 });
        e.meshes++; e.triangles += Math.round(per * inst);
      });
      return out;
    },
  };
  (window as any).__game = api;
  return api;
}
