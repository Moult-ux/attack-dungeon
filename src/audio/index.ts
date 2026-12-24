/**
 * Audio module: owns the AudioContext life-cycle (created on the first user gesture, suspended when the page
 * is hidden, muted through the `cite:mute` window event) and maps game events to the synthesiser.
 * The game stays fully playable when audio is refused or unavailable: every entry point is guarded.
 */
import type { GameContext, GameModule } from '../core/types';
import { isZombieWorld } from '../core/worlds';
import { heroHasWings } from '../core/wings';
import { Synth } from './synth';

let synth: Synth | null = null;
let ac: AudioContext | null = null;
let muted = false;
let failed = false;
let birdTimer = 6;
let ambienceIn = 0;
// treasure cues (docs/design/boutique.md § 9)
let songIn = 0;
let rattleWas = false;
let dingStep = 0, lastDing = -1, dingBurst = 0;
let tingTrail = '', tingStep = 0, lastTing = -1;
let lastHoot = -100;
// Background music of La Cité Perchée (« Islands of the Sky », looped). Fetched once audio is unlocked, so it never
// competes with the first load, then played from a blob: URL (Safari plays media from a service worker's cached
// response badly: range requests; a blob is served whole and plays offline too).
let musicUrl: string | null = null;
let music: HTMLAudioElement | null = null;
let musicLoading = false;
/** Seconds between two coin « dings » at most (≤ 14 per second). */
const DING_GAP = 1 / 14;

// The mute preference is listened to from module load, not from init(): the interface module broadcasts the stored
// preference during ITS init, which runs before ours.
window.addEventListener('cite:mute', (e) => {
  muted = !!(e as CustomEvent).detail;
  try { synth?.setMuted(muted); } catch { /* ignore */ }
  syncMusic();
});

/** Play the music while the sound is on and the page is shown; pause it otherwise (no decoding for nothing). */
function syncMusic(): void {
  if (!music) return;
  try {
    const want = !muted && !document.hidden && ac !== null && ac.state !== 'closed';
    if (want && music.paused) void music.play().catch(() => {});
    else if (!want && !music.paused) music.pause();
  } catch { /* ignore */ }
}

function loadMusic(): void {
  if (!musicUrl || musicLoading || !ac || !synth) return;
  musicLoading = true;
  fetch(musicUrl)
    .then((r) => { if (!r.ok) throw new Error(`music ${r.status}`); return r.blob(); })
    .then((blob) => {
      if (!ac || !synth) return;
      const el = new Audio();
      el.loop = true;
      el.preload = 'auto';
      el.src = URL.createObjectURL(blob);
      synth.connectMusic(ac.createMediaElementSource(el));
      music = el;
      syncMusic();
    })
    .catch(() => { /* no music: the game plays on with its effects */ });
}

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
    loadMusic();
    syncMusic(); // iOS: play() only succeeds inside a gesture, so every gesture retries it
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

/**
 * « La Nuit des Zombies »: the sounds src/zombies triggers itself (the rest follow its events, see init()).
 * Safe to call at any time.
 */
export const zsfx = {
  /** A groan; `kind` 0 normal · 1 rapide · 2 costaud, `loud` 0..1 (distance). */
  groan(kind: number, loud: number): void { if (live()) try { synth!.groan(kind, loud); } catch { /* ignore */ } },
  /** A bolt hits (fire = false) or a fireball bursts (fire = true). */
  impact(fire: boolean): void { if (live()) try { synth!.impact(fire); } catch { /* ignore */ } },
  /** A coin of a defeated zombie reaches the hero: « ding », `step` climbs while they keep coming. */
  coin(step: number): void { if (live()) try { synth!.coinDing(step); } catch { /* ignore */ } },
  /** The arena: a barrel's fuse is lit; a crate lands. */
  fuse(): void { if (live()) try { synth!.fuse(); } catch { /* ignore */ } },
  thud(): void { if (live()) try { synth!.thud(); } catch { /* ignore */ } },
};

/**
 * « Chant du coffre » (closed chest within 14 m: a music box every 2.5 s, louder when closer — heard through walls)
 * and the rattle (within 3 m, in time with the chest's visible hops: same phase as economy/chests.ts). Polled with
 * the ambience, ten times a second; one voice.
 */
function treasureAmbience(ctx: GameContext): void {
  const s = synth!;
  const phase = ctx.game.phase;
  if ((phase !== 'playing' && phase !== 'won') || ctx.economy.shop.open) { rattleWas = false; return; }
  const p = ctx.player.position, chests = ctx.level.chests, opened = ctx.economy.opened;
  let best = -1, bestD = 14;
  for (let i = 0; i < chests.length; i++) {
    const c = chests[i];
    if (opened.has(c.id)) continue;
    const d = Math.hypot(c.position[0] - p.x, c.position[1] + 0.5 - (p.y + 0.9), c.position[2] - p.z);
    if (d < bestD) { bestD = d; best = i; }
  }
  songIn -= 0.1;
  if (best < 0) { rattleWas = false; return; }
  if (songIn <= 0) {
    songIn = 2.5;
    const k = 1 - bestD / 14;
    s.chestSong(0.25 + 0.75 * k * k);
  }
  const chestPhase = (best * 2.399) % (Math.PI * 2);
  const hop = bestD < 3 && Math.sin(ctx.elapsed * 2.7 + chestPhase * 4) > 0.7;
  if (hop && !rattleWas) s.rattle(Math.min(1, (3 - bestD) / 1.2));
  rattleWas = hop;
}

export const audioModule: GameModule = {
  init(ctx: GameContext) {
    const play = (fn: (s: Synth) => void) => { if (live()) try { fn(synth!); } catch { /* ignore */ } };
    // the music is the floating city's; the zombie night keeps its crickets and its silence
    if (ctx.world === 'cite') musicUrl = ctx.assets.url('audio/islands-of-the-sky.mp3');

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
      syncMusic();
    });

    // --- game events
    const ev = ctx.events;
    ev.on('crystal:collected', (e) => play((s) => s.chime(e.count, e.total)));
    ev.on('player:jump', (e) => play((s) => (e.air ? s.airJump() : s.jump())));
    ev.on('player:land', (e) => play((s) => s.thump(e.speed)));
    ev.on('player:glide', (e) => play((s) => (heroHasWings(ctx) ? s.wings(e.on) : s.whoosh(e.on))));
    ev.on('player:updraft', () => play((s) => s.updraft()));
    ev.on('player:fall', () => play((s) => s.fall()));
    ev.on('player:respawn', () => play((s) => s.respawn(0.15)));

    // --- treasure & shop
    const airborne = new Set(ctx.level.chests.filter((c) => c.airborne).map((c) => c.id));
    ev.on('chest:opened', (e) => play((s) => {
      s.latch();
      s.chestPop(e.tier, 0.25);
      if (airborne.has(e.id)) s.balloonPop(0.25);
    }));
    ev.on('coin:landed', (e) => play((s) => {
      const now = ctx.elapsed;
      if (now - lastDing > 0.6) { dingStep = 0; dingBurst = 0; }
      dingBurst += e.n;
      if (now - lastDing >= DING_GAP || e.left === 0) {
        s.coinDing(dingStep);
        dingStep += 1;
        lastDing = now;
      }
      if (e.left === 0 && dingBurst > 3) { s.coinChord(0.08); dingBurst = 0; }
    }));
    ev.on('coin:taken', (e) => play((s) => {
      const now = ctx.elapsed, trail = e.id.replace(/_\d+$/, '');
      if (trail !== tingTrail || now - lastTing > 2) tingStep = 0; else tingStep++;
      tingTrail = trail; lastTing = now;
      s.coinTing(tingStep);
    }));
    ev.on('shop:near', (e) => {
      if (!e.near || ctx.elapsed - lastHoot < 20) return;
      lastHoot = ctx.elapsed;
      play((s) => s.hoot(0.1));
    });
    ev.on('shop:opened', () => play((s) => s.shopBell()));
    ev.on('shop:closed', () => play((s) => s.shopClose()));
    let worn = `${ctx.economy.loadout.voile}|${ctx.economy.loadout.sillage}|${ctx.economy.loadout.powers.size}`;
    let tried = `${ctx.economy.look.voile}|${ctx.economy.look.sillage}`;
    ev.on('loadout:changed', (e) => {
      const w = `${e.loadout.voile}|${e.loadout.sillage}|${e.loadout.powers.size}`, t = `${e.look.voile}|${e.look.sillage}`;
      const changedWorn = w !== worn, changedLook = t !== tried;
      worn = w; tried = t;
      // only the shop's own gestures make a sound (a reset or a merged save stays quiet; a purchase has its ka-ching)
      if (!ctx.economy.shop.open) return;
      if (changedWorn) play((s) => s.swish());
      else if (changedLook) play((s) => s.tick());
    });
    ev.on('shop:bought', () => play((s) => s.kaching()));
    ev.on('shop:refused', () => play((s) => s.bop()));
    ev.on('save:merged', () => play((s) => s.twinkle()));

    // --- « La Nuit des Zombies » (these events are only emitted there)
    if (isZombieWorld(ctx.world)) {
      const MELEE = { poings: 0, epee: 1, hache: 2 } as const;
      ev.on('player:attack', (e) => play((s) => {
        if (e.weapon === 'arbalete') s.crossbow();
        else if (e.weapon === 'baton') s.fireball();
        else s.swing(MELEE[e.weapon]);
      }));
      ev.on('zombie:hit', (e) => play((s) => s.zombieHit(e.weapon === 'hache' || e.weapon === 'baton')));
      // the pop comes at the end of the defeated zombie's spin (src/zombies/horde.ts: 0.5 s)
      ev.on('zombie:defeated', (e) => { if (e.kind !== 'foudre') play((s) => s.zombiePop(0.5)); });
      ev.on('zombie:spawn', (e) => e.kind !== 'foudre' && play((s) => {
        const d = e.position.distanceTo(ctx.player.position);
        s.zombieSpawn(e.from === 'tombe' ? 0 : e.from === 'citrouille' ? 1 : 2, 1 - d / 40);
      }));
      ev.on('player:hurt', () => play((s) => s.hurt()));
      ev.on('player:heal', () => play((s) => s.heal()));
      ev.on('weapon:found', () => play((s) => s.weaponFound()));
      ev.on('zombies:wave', (e) => play((s) => s.horn(e.wave === e.waves)));
      ev.on('zombies:cleared', (e) => { if (e.next !== null) play((s) => s.cleared()); });
      ev.on('zombies:won', () => play((s) => s.dawn(0.2)));
      ev.on('zombies:lost', () => play((s) => s.sadTrombone(0.3)));
      // « L'Arène du Cimetière »
      ev.on('barrel:boom', () => play((s) => s.boom()));
      ev.on('zombie:slam', () => play((s) => s.slam(false)));
      ev.on('zombies:giant', () => play((s) => s.horn(true)));
      // the boss of both worlds
      ev.on('zombies:boss', () => play((s) => s.horn(true)));
      ev.on('boss:move', (e) => play((s) => {
        const near = Math.max(0.35, 1 - e.position.distanceTo(ctx.player.position) / 45);
        switch (e.move) {
          case 'arrive': case 'rage': s.bossRoar(e.move === 'arrive' ? 1.9 : 0, near); break;
          case 'windup': s.bossWindup(near); break;
          case 'claw': s.bossClaw(near); break;
          case 'charge': s.bossCharge(near); break;
          case 'bolt': case 'leap': s.thunder(near); break;
          case 'gone': s.bossGone(); break;
        }
      }));
      ev.on('zombies:crate', () => play((s) => s.whistle()));
    }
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
        if (!muted) treasureAmbience(ctx);
      }

      // A bird now and then while standing in the sun.
      birdTimer -= dt;
      if (birdTimer <= 0) {
        birdTimer = 4 + Math.random() * 9;
        if (!muted && ctx.player.grounded && ctx.env.timeOfDay < 0.8) synth.chirp();
        // the zombie night: crickets in the grass while it is dark
        else if (!muted && isZombieWorld(ctx.world) && ctx.env.timeOfDay > 0.6) { synth.cricket(); synth.cricket(0.35); }
      }
    } catch { /* never let audio break the frame */ }
  },
};
