/**
 * Audio module: owns the AudioContext life-cycle (created on the first user gesture, suspended when the page
 * is hidden, muted through the `cite:mute` window event) and maps game events to the synthesiser.
 * The game stays fully playable when audio is refused or unavailable: every entry point is guarded.
 */
import type { GameContext, GameModule } from '../core/types';
import { Synth } from './synth';

let synth: Synth | null = null;
let ac: AudioContext | null = null;
let muted = false;
let failed = false;
let birdTimer = 6;
let ambienceIn = 0;

// The mute preference is listened to from module load, not from init(): the interface module broadcasts the stored
// preference during ITS init, which runs before ours.
window.addEventListener('cite:mute', (e) => {
  muted = !!(e as CustomEvent).detail;
  try { synth?.setMuted(muted); } catch { /* ignore */ }
});

/** True when a sound can be scheduled right now. */
const live = () => synth !== null && ac !== null && ac.state === 'running' && !muted;

function unlock(): void {
  if (failed) return;
  try {
    if (!ac) {
      const Ctor: typeof AudioContext | undefined = (window as any).AudioContext ?? (window as any).webkitAudioContext;
      if (!Ctor) { failed = true; return; }
      ac = new Ctor({ latencyHint: 'interactive' });
      synth = new Synth(ac);
      synth.setMuted(muted);
    }
    if (ac.state !== 'running' && !document.hidden) void ac.resume().catch(() => {});
  } catch {
    failed = true;
    synth = null;
    ac = null;
  }
}

/** Only touch the AudioContext while the browser considers the page user-activated (no autoplay warnings). */
function gestureActive(): boolean {
  const ua = (navigator as any).userActivation;
  return ua ? !!ua.isActive : true;
}

/**
 * Sound effects that other gameplay code triggers directly (the finale schedules its own pops).
 * Safe to call at any time: silently ignored until audio is unlocked.
 */
export const sfx = {
  firework(delay: number, loud: number): void { if (live()) try { synth!.firework(delay, loud); } catch { /* ignore */ } },
  launch(delay: number, loud: number): void { if (live()) try { synth!.launch(delay, loud); } catch { /* ignore */ } },
  fanfare(delay: number): void { if (live()) try { synth!.fanfare(delay); } catch { /* ignore */ } },
};

export const audioModule: GameModule = {
  init(ctx: GameContext) {
    const play = (fn: (s: Synth) => void) => { if (live()) try { fn(synth!); } catch { /* ignore */ } };

    // --- unlock on the first real gesture (and keep trying: iOS can re-suspend the context)
    const onGesture = () => unlock();
    for (const type of ['pointerdown', 'pointerup', 'touchend', 'keydown', 'click'] as const) {
      window.addEventListener(type, onGesture, { capture: true, passive: true });
    }
    ctx.events.on('game:start', () => { if (gestureActive()) unlock(); });

    // --- page visibility
    document.addEventListener('visibilitychange', () => {
      if (!ac) return;
      try {
        if (document.hidden) void ac.suspend().catch(() => {});
        else if (gestureActive() || ac.state === 'suspended') void ac.resume().catch(() => {});
      } catch { /* ignore */ }
    });

    // --- game events
    const ev = ctx.events;
    ev.on('crystal:collected', (e) => play((s) => s.chime(e.count, e.total)));
    ev.on('player:jump', () => play((s) => s.jump()));
    ev.on('player:land', (e) => play((s) => s.thump(e.speed)));
    ev.on('player:glide', (e) => play((s) => s.whoosh(e.on)));
    ev.on('player:updraft', () => play((s) => s.updraft()));
    ev.on('player:fall', () => play((s) => s.fall()));
    ev.on('player:respawn', () => play((s) => s.respawn(0.15)));
  },

  update(dt: number, ctx: GameContext) {
    if (!synth || !ac || ac.state !== 'running') return;
    try {
      // Ten times a second is plenty for the ambience (and keeps the AudioParam timelines short).
      ambienceIn -= dt;
      if (ambienceIn <= 0) {
        ambienceIn = 0.1;
        const p = ctx.player, lvl = ctx.level;
        const playing = ctx.game.phase === 'playing' || ctx.game.phase === 'won';
        const speed = p.velocity.length();
        // Wind: a calm bed on the title screen, stronger with altitude, speed and above all when gliding.
        const altitude = Math.min(1, Math.max(0, (p.position.y - lvl.cloudY - 30) / 70));
        let wind = 0.22 + 0.22 * altitude;
        let glide = 0;
        if (playing) {
          if (p.gliding) { glide = Math.min(1, 0.55 + speed / 30); wind += 0.4 * glide; }
          else if (!p.grounded) wind += Math.min(0.45, speed / 45);
        }
        synth.setAmbience(Math.min(1, wind), glide, playing && p.inUpdraft);
      }

      // A bird now and then while standing in the sun.
      birdTimer -= dt;
      if (birdTimer <= 0) {
        birdTimer = 4 + Math.random() * 9;
        if (!muted && ctx.player.grounded && ctx.env.timeOfDay < 0.8) synth.chirp();
      }
    } catch { /* never let audio break the frame */ }
  },
};
