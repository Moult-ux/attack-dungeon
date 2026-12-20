import * as THREE from 'three/webgpu';
import type { GameContext, GameModule } from './core/types';
import { LEVEL } from './core/level';
import { ZOMBIE_LEVEL } from './core/level-zombies';
import { ARENE_LEVEL } from './core/level-arene';
import { chooseWorld, isZombieWorld } from './core/worlds';
import { createEventBus } from './core/events';
import { detectQuality } from './core/quality';
import { createAssets } from './core/assets';
import { installDebug } from './core/debug';
import { createHostSaveAdapter } from './core/host-save';
import { setupPwa } from './core/pwa';
import { createEconomy } from './game/economy/state';
import { createSaveStore } from './game/economy/save';
import { createRender } from './render';
import { createCollisionWorld } from './physics';
import { inputModule } from './input';
import { gameModule } from './game';
import { playerModule } from './player';
import { worldModule } from './world';
import { cityModule } from './city';
import { uiModule, isGamePaused } from './ui';
import { audioModule } from './audio';
import { zombiesModule } from './zombies';

async function boot() {
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const uiRoot = document.getElementById('ui') as HTMLElement;
  const bootEl = document.getElementById('boot')!;
  const quality = detectQuality();
  // One world per page (switching reloads): its level data, and the gameplay module that runs it.
  const world = chooseWorld();
  const LEVEL_DATA = world === 'zombies' ? ZOMBIE_LEVEL : world === 'arene' ? ARENE_LEVEL : LEVEL;
  document.documentElement.dataset.monde = world;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.3, 1200);
  camera.position.set(20, 70, 40);

  // The economy exists before any module: everyone may read `ctx.economy` and subscribe to its events in init().
  // Saving is best-effort (memory → window.name → localStorage → optional host store) and never awaited.
  const events = createEventBus();
  const game: GameContext['game'] = { phase: 'loading', collected: new Set(), total: LEVEL_DATA.crystals.length, runTime: 0, freeRoam: false, start() {} };
  const save = createSaveStore();
  const economy = createEconomy({ events, level: LEVEL_DATA, save, game });
  const hostSave = createHostSaveAdapter();
  if (hostSave) save.attach(hostSave);

  const ctx: GameContext = {
    canvas, uiRoot, scene, camera, quality,
    render: null as any,
    assets: createAssets(),
    level: LEVEL_DATA,
    world,
    zombies: null,
    events,
    input: { move: { x: 0, y: 0 }, look: { x: 0, y: 0 }, jumpHeld: false, jumpPressed: false, attackHeld: false, attackPressed: false, weaponCycle: 0, weaponSlot: -1, lastDevice: quality.isTouch ? 'touch' : 'keyboard' },
    collision: createCollisionWorld(),
    player: {
      position: new THREE.Vector3(...LEVEL_DATA.spawn.position), velocity: new THREE.Vector3(), yaw: LEVEL_DATA.spawn.yaw,
      grounded: false, gliding: false, inUpdraft: false, lastIsland: LEVEL_DATA.islands[0].id, object: null, controllable: false,
      teleport() {}, respawn() {},
      hero: 'fidele', heroes: [], setHero: async () => {}, showcase: false, spinFitting() {},
    },
    env: { timeOfDay: 0, timeOfDayTarget: 0, sunDirection: new THREE.Vector3(0.5, 0.8, 0.3).normalize(), wind: { x: 1, z: 0, strength: 0.5 } },
    game,
    economy,
    elapsed: 0,
    cameraOverride: null,
  };

  ctx.render = await createRender(ctx);

  // Fixed init + update order. Do not reorder without checking ARCHITECTURE.md.
  // The Cité runs `game/` (crystals, chests, shop rules); the zombie world runs `zombies/` (waves, weapons, hearts) in
  // the same slot. Everyone else is shared and branches on `ctx.world` where the worlds differ.
  const rules = isZombieWorld(world) ? zombiesModule : gameModule;
  const modules: GameModule[] = [inputModule, rules, playerModule, worldModule, cityModule, uiModule, audioModule];
  // The simulation: frozen while the pause menu is open (input, UI and audio keep running, the frame is still drawn).
  const simulated = new Set<GameModule>([rules, playerModule, worldModule, cityModule]);
  for (const m of modules) await m.init(ctx);
  ctx.collision.build();
  for (const m of modules) m.start?.(ctx);

  const onResize = () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    ctx.render.resize();
  };
  addEventListener('resize', onResize);
  addEventListener('orientationchange', onResize);
  onResize();

  const debug = installDebug(ctx);
  if (ctx.game.phase === 'loading') ctx.game.phase = 'title';

  let last = performance.now();
  let frames = 0;
  // Test tool only (`?sync=1`): never submit a frame before the GPU has finished the previous one. A software GPU is
  // far slower than the page, and without this the browser queues tens of seconds of frames (screenshots lag behind).
  let gpuBusy = false;
  const waitForGpu = () => {
    const backend = ctx.render.renderer.backend as any;
    const queue = backend.device?.queue;
    if (queue?.onSubmittedWorkDone) { gpuBusy = true; const done = () => { gpuBusy = false; }; queue.onSubmittedWorkDone().then(done, done); }
    else if (backend.gl) backend.gl.readPixels(0, 0, 1, 1, backend.gl.RGBA, backend.gl.UNSIGNED_BYTE, syncPixel); // finish() does not wait in Chromium
  };
  const syncPixel = new Uint8Array(4);
  ctx.render.renderer.setAnimationLoop(() => {
    // Screenshot tool: hold the last frame (nothing updates, nothing is drawn) while the page is captured.
    if (debug.frozen) { last = performance.now(); return; }
    if (gpuBusy) return;
    const now = performance.now();
    const dt = Math.min((now - last) / 1000, 1 / 20);
    last = now;
    const paused = isGamePaused();
    if (!paused) ctx.elapsed += dt;
    for (const m of modules) if (!paused || !simulated.has(m)) m.update?.(dt, ctx);
    // End of frame: one-shot input values are consumed.
    ctx.input.jumpPressed = false;
    ctx.input.attackPressed = false; ctx.input.weaponCycle = 0; ctx.input.weaponSlot = -1;
    ctx.input.look.x = 0; ctx.input.look.y = 0;
    if (ctx.cameraOverride) {
      camera.position.copy(ctx.cameraOverride.position);
      camera.lookAt(ctx.cameraOverride.target);
    }
    ctx.render.render();
    debug.sample();
    if (debug.sync) waitForGpu();
    if (++frames === 3) { bootEl.classList.add('hidden'); debug.ready = true; }
  });
}

setupPwa();
boot().catch((err) => {
  console.error(err);
  const t = document.getElementById('boot-text');
  if (t) t.textContent = 'Oups, le jeu n\'a pas pu démarrer : ' + (err?.message ?? err);
});
