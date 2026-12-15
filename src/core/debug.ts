import * as THREE from 'three/webgpu';
import type { GameContext, HeroKey, ItemId, PowerId } from './types';
import { CATALOGUE } from './catalogue';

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
        coins: ctx.economy.coins, chests: ctx.economy.opened.size, shopNear: ctx.economy.shop.near, shopOpen: ctx.economy.shop.open,
        hero: ctx.player.hero,
        player: { p: ctx.player.position.toArray().map((v) => +v.toFixed(2)), grounded: ctx.player.grounded, gliding: ctx.player.gliding, island: ctx.player.lastIsland },
      };
    },
    // ---------------------------------------------------------------- economy (coins, chests, shop) — for tests
    /** `ctx.economy` itself (coins, owned, loadout, look, shop…). */
    economy: ctx.economy,
    /** Compact, JSON-friendly picture of the economy. */
    wallet() {
      const e = ctx.economy;
      return {
        coins: e.coins, earned: e.earned, spent: e.spent, runCoins: e.runCoins, inFlight: e.inFlight,
        opened: [...e.opened], found: [...e.found], taken: e.taken.size,
        owned: [...e.owned], voile: e.loadout.voile, sillage: e.loadout.sillage, powers: [...e.loadout.powers], mods: { ...e.loadout.mods },
        look: { ...e.look }, shop: { ...e.shop }, save: { ...e.save.layers },
      };
    },
    /** Credit pièces out of thin air. */
    giveCoins(n = 100) { ctx.economy.addCoins(n, 'debug'); return ctx.economy.coins; },
    /** Open a chest by id without going there (`'*'` = every chest). */
    openChest(id: string) { return id === '*' ? ctx.level.chests.map((c) => ctx.economy.openChest(c.id)) : ctx.economy.openChest(id); },
    /** Take every loose coin. */
    takeCoins() { return ctx.level.looseCoins.filter((c) => ctx.economy.takeCoin(c.id)).length; },
    /**
     * Stand the hero 2.6 m from a chest, facing it: in front of its lock when there is ground there, else on the
     * first side that has some, else right on top of it (needles). Airborne chests: 6 m short of it, 3.2 m above (open the wing: the glide drops into it).
     * Returns 'front' | 'side' | 'top' | 'air', or false for an unknown id.
     */
    gotoChest(id: string) {
      const c = ctx.level.chests.find((k) => k.id === id);
      if (!c) return false;
      const [x, y, z] = c.position;
      const at = (a: number, d: number, dy = 0.05) => ctx.player.teleport(new THREE.Vector3(x + Math.sin(a) * d, y + dy, z + Math.cos(a) * d), a + Math.PI);
      if (c.airborne) { at(c.yaw, 6, 3.2); return 'air'; } // a little above it: open the wing and glide in
      const down = new THREE.Vector3(0, -1, 0), o = new THREE.Vector3();
      for (let i = 0; i < 8; i++) {
        const a = c.yaw + (i % 2 ? -1 : 1) * Math.ceil(i / 2) * (Math.PI / 4);
        const h = ctx.collision.raycast(o.set(x + Math.sin(a) * 2.6, y + 1.2, z + Math.cos(a) * 2.6), down, 1.6);
        if (h && Math.abs(h.point.y - y) < 0.35 && h.normal.y > 0.85) { at(a, 2.6, h.point.y - y + 0.05); return i ? 'side' : 'front'; }
      }
      at(c.yaw, 0, 0.8);
      return 'top';
    },
    /** Stand the hero on the rug of the shop. */
    gotoShop() { const r = ctx.level.shop.rug.position; ctx.player.teleport(new THREE.Vector3(r[0], r[1] + 0.05, r[2]), ctx.level.shop.fitting.yaw + Math.PI); },
    buy(id: ItemId) { return ctx.economy.buy(id); },
    equip(id: ItemId) { return ctx.economy.equip(id); },
    preview(id: ItemId | null) { ctx.economy.preview(id); },
    setPower(id: PowerId, on: boolean) { return ctx.economy.setPower(id, on); },
    /** Own everything in the catalogue (chest exclusives included) without paying. */
    unlockAll() { ctx.economy.addCoins(5000, 'debug'); for (const i of CATALOGUE) if (i.source === 'boutique' && !i.repeatable) ctx.economy.buy(i.id); for (const c of ctx.level.chests) if (c.reward) ctx.economy.openChest(c.id); },
    /** Open / close the shop screen (true = open). Returns whether it is open. */
    shop(open = true) { if (open) ctx.economy.openShop(); else ctx.economy.closeShop(); return ctx.economy.shop.open; },
    /** Camera of the shop screen (level.shop.camera): `'portrait'` for the portrait framing, nothing to release. */
    shopCam(mode?: 'landscape' | 'portrait') {
      if (!mode) { ctx.cameraOverride = null; return; }
      const c = mode === 'portrait' ? ctx.level.shop.camera.portrait : ctx.level.shop.camera;
      ctx.cameraOverride = { position: new THREE.Vector3(...c.position), target: new THREE.Vector3(...c.target) };
    },
    /** Empty purse, nothing owned, nothing found, chests closed, every storage layer cleared. */
    resetSave() { ctx.economy.reset(); },
    /** Coloured boxes at arbitrary points (placement checks in screenshots). Call with nothing to remove them. */
    mark(points?: [number, number, number][], size = 0.8, color = 0xff00ff) {
      const old = ctx.scene.getObjectByName('debug-marks');
      if (old) { old.removeFromParent(); (old as THREE.Mesh).geometry.dispose(); }
      if (!points?.length) return;
      const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(size, size, size), new THREE.MeshBasicNodeMaterial({ color }), points.length);
      const m = new THREE.Matrix4();
      points.forEach((p, i) => mesh.setMatrixAt(i, m.makeTranslation(p[0], p[1] + size / 2, p[2])));
      mesh.name = 'debug-marks'; mesh.frustumCulled = false;
      ctx.scene.add(mesh);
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
