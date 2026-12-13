/**
 * Adaptive resolution — pure logic, no DOM / three.js (so it can be simulated, see the notes at the bottom).
 *
 * Fed with one timestamp per rendered frame, it judges the frame rate over ~1 s windows and:
 *  - lowers the pixel ratio one step (×0.85 ≈ −28 % pixels) after 2 slow windows (< 40 fps), down to the floor;
 *  - at the floor and still slow, asks the host to drop the quality one step, then keeps going;
 *  - raises the ratio one step after 4 fast windows (≥ 55 fps), but never sooner than 20 s after a step down; a raise
 *    that has to be undone doubles that wait (40 s, 80 s … 5 min), so the image can never flip-flop;
 *  - notices when resolution is NOT the bottleneck (the frame rate does not move across the whole ladder): with a
 *    steady ~30 fps this is a capped display (iOS low-power mode…) → full resolution is restored and everything is
 *    left alone; otherwise the device is CPU-bound → full resolution is restored and only the quality is lowered.
 */

export interface AdaptiveHost {
  /** Highest pixel ratio allowed right now (device ratio, quality cap, pixel budget). */
  maxRatio(): number;
  /** Lowest pixel ratio allowed (≈ 0.7 × CSS pixels, never above maxRatio). */
  minRatio(): number;
  /** Apply a pixel ratio (resizes the drawing buffer). */
  applyRatio(ratio: number): void;
  /** Lower the quality one step (`fps` = current frame rate). Returns false when nothing was dropped. */
  dropQuality(fps: number): boolean;
}

export interface AdaptiveOptions {
  lowFps: number;
  highFps: number;
  /** Multiplier applied to the ratio at each step down. */
  step: number;
  windowMs: number;
  warmupMs: number;
}

const DEFAULTS: AdaptiveOptions = { lowFps: 40, highFps: 55, step: 0.85, windowMs: 1000, warmupMs: 3000 };

const LOW_WINDOWS = 2;
const HIGH_WINDOWS = 4;
const SETTLE_RATIO_MS = 700;
const SETTLE_QUALITY_MS = 3000;
const HITCH_MS = 400;
const RAISE_PROBATION_MS = 12000;
const BACKOFF_START_MS = 20000;
const BACKOFF_MAX_MS = 300000;
const EPS = 0.005;

export class AdaptiveResolution {
  /** Current pixel ratio. */
  ratio: number;
  /** Frame rate of the last complete window (0 until known). */
  fps = 0;
  /** 'capped' = display limited to ~30 fps, nothing to gain; 'exhausted' = slow, but nothing left to lower. */
  status: 'active' | 'capped' | 'exhausted' = 'active';

  private readonly host: AdaptiveHost;
  private readonly o: AdaptiveOptions;
  private last = -1;
  private ignoreUntil = 0;
  /** Time to wait after the next first frame before measuring. */
  private pendingSettle: number;
  private winStart = -1;
  private winFrames = 0;
  private winWorst = 0;
  private longFrames = 0;
  private lowWindows = 0;
  private highWindows = 0;
  private lastRaiseAt = -Infinity;
  private nextRaiseAt = 0;
  private backoff = BACKOFF_START_MS;
  /** Start of the current descent, to judge whether lowering the resolution helped at all. */
  private descentFps = 0;
  private descentRatio = 0;
  /** Resolution proved useless for this device: stay at max and only lower the quality. */
  private resolutionLocked = false;

  constructor(host: AdaptiveHost, options: Partial<AdaptiveOptions> = {}) {
    this.host = host;
    this.o = { ...DEFAULTS, ...options };
    this.ratio = host.maxRatio();
    this.pendingSettle = this.o.warmupMs;
  }

  /** Forget the running measurement (tab hidden, resize, quality rebuilt by someone else…). */
  pause(settleMs = SETTLE_RATIO_MS): void {
    this.last = -1;
    this.winStart = -1;
    this.lowWindows = this.highWindows = 0;
    this.pendingSettle = Math.max(this.pendingSettle, settleMs);
  }

  /** The limits changed (resize, device pixel ratio, quality tier): clamp the current ratio. Returns it. */
  clamp(): number {
    const max = this.host.maxRatio(), min = Math.min(this.host.minRatio(), max);
    this.ratio = this.resolutionLocked || this.status === 'capped' ? max : Math.min(max, Math.max(min, this.ratio));
    return this.ratio;
  }

  /** Call once per rendered frame with a millisecond timestamp. */
  frame(now: number): void {
    if (this.last < 0) {
      // first frame after start / pause
      this.last = now;
      this.ignoreUntil = now + this.pendingSettle;
      this.pendingSettle = 0;
      return;
    }
    const dt = now - this.last;
    this.last = now;
    if (dt > HITCH_MS) {
      // an isolated long frame is a hitch (shader compilation, GC, tab switch), not a frame-rate sample;
      // several in a row are simply a very slow device and must be measured
      if (++this.longFrames < 3) {
        this.winStart = -1;
        this.ignoreUntil = Math.max(this.ignoreUntil, now + 300);
        return;
      }
    } else {
      this.longFrames = 0;
    }
    if (now < this.ignoreUntil) { this.winStart = -1; return; }
    if (this.winStart < 0) { this.winStart = now; this.winFrames = 0; this.winWorst = 0; return; }
    this.winFrames++;
    if (dt > this.winWorst) this.winWorst = dt;
    const span = now - this.winStart;
    if (span < this.o.windowMs || this.winFrames < 3) return;

    // one window done; the single worst frame is forgiven
    this.fps = (1000 * (this.winFrames - 1)) / Math.max(1, span - this.winWorst);
    this.winStart = now; this.winFrames = 0; this.winWorst = 0;
    this.judge(now);
  }

  private settle(now: number, ms: number) {
    this.ignoreUntil = now + ms;
    this.winStart = -1;
    this.lowWindows = this.highWindows = 0;
  }

  private setRatio(now: number, ratio: number) {
    this.ratio = ratio;
    this.host.applyRatio(ratio);
    this.settle(now, SETTLE_RATIO_MS);
  }

  private judge(now: number) {
    const { lowFps, highFps, step } = this.o;
    const fps = this.fps;
    const max = this.host.maxRatio(), min = Math.min(this.host.minRatio(), max);

    if (this.status === 'capped') {
      // the cap was lifted (low-power mode turned off…): resume
      if (fps >= highFps) { this.status = 'active'; this.resolutionLocked = false; }
      return;
    }

    if (fps < lowFps) {
      this.highWindows = 0;
      if (++this.lowWindows < LOW_WINDOWS) return;
      this.lowWindows = 0;

      if (!this.resolutionLocked && this.ratio > min + EPS) {
        if (this.descentRatio === 0) { this.descentRatio = this.ratio; this.descentFps = fps; }
        // the level we are leaving was too heavy: do not come back to it right away, and wait longer and longer
        // when it is a raise that failed
        if (now - this.lastRaiseAt < RAISE_PROBATION_MS) this.backoff = Math.min(BACKOFF_MAX_MS, this.backoff * 2);
        this.lastRaiseAt = -Infinity;
        this.nextRaiseAt = now + this.backoff;
        let next = this.ratio * step;
        if (next < min * 1.06) next = min;
        this.setRatio(now, next);
        return;
      }

      // at the floor and still slow
      if (!this.resolutionLocked && this.descentRatio > 0 && this.descentRatio / this.ratio > 1.3 && fps < this.descentFps * 1.12) {
        // ≥ 40 % fewer pixels changed nothing: fill rate is not the problem. Give the pixels back.
        this.resolutionLocked = true;
        this.descentRatio = 0;
        if (fps > 27 && fps < 33) this.status = 'capped';
        this.setRatio(now, max);
        return;
      }
      if (this.host.dropQuality(fps)) {
        this.status = 'active';
        this.descentRatio = 0;
        this.clamp();
        this.settle(now, SETTLE_QUALITY_MS);
      } else {
        this.status = 'exhausted';
      }
      return;
    }

    this.lowWindows = 0;
    this.descentRatio = 0; // lowering the resolution worked (or was not needed)
    if (fps < highFps) { this.highWindows = 0; return; }

    // headroom
    if (this.lastRaiseAt > -Infinity && now - this.lastRaiseAt >= RAISE_PROBATION_MS) {
      this.backoff = BACKOFF_START_MS; // the last raise held
      this.lastRaiseAt = -Infinity;
    }
    if (++this.highWindows < HIGH_WINDOWS) return;
    this.highWindows = 0;
    if (this.resolutionLocked || this.ratio >= max - EPS || now < this.nextRaiseAt) return;
    let next = this.ratio / step;
    if (next > max / 1.06) next = max;
    this.lastRaiseAt = now;
    this.setRatio(now, next);
  }
}

/*
 * Checked against a device model (frame time = vsync-quantised max(cpu, gpu·ratio²·quality) with jitter and hitches):
 * a fast device never moves; a slow GPU steps down to the first ratio that holds 60 fps and re-tries rarely; a very
 * slow one reaches the floor, then sheds quality step by step; a 30 fps cap costs one trip down the ladder and ends
 * at full resolution; a CPU-bound device keeps full resolution and sheds quality.
 */
