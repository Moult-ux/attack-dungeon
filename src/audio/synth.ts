/**
 * Every sound effect of the game, synthesised with WebAudio (the one audio file is the music, see index.ts): wind bed, crystal chimes on a rising
 * pentatonic scale, glider whooshes, landings, updraft shimmer, finale fanfare and firework pops.
 * Works on any BaseAudioContext, so the same code can be rendered offline to check levels.
 */

/** G major pentatonic, the scale of the whole game. */
const PENTA = [0, 2, 4, 7, 9];
const ROOT = 392; // G4
const semi = (n: number) => ROOT * Math.pow(2, n / 12);
/** Degree `i` of the pentatonic scale, climbing through the octaves. */
const degree = (i: number) => semi(12 * Math.floor(i / 5) + PENTA[((i % 5) + 5) % 5]);

export class Synth {
  readonly ac: BaseAudioContext;
  private master: GainNode;
  private bus: GainNode;
  private echo: GainNode;
  private noise: AudioBuffer;
  private windGain: GainNode;
  private windFilter: BiquadFilterNode;
  private hissGain: GainNode;
  private shimmerGain: GainNode;
  private muted = false;
  private volume = 0.6;

  constructor(ac: BaseAudioContext) {
    this.ac = ac;
    const t = ac.currentTime;

    // bus -> gentle limiter -> master -> out
    this.master = ac.createGain();
    this.master.gain.value = this.volume;
    const limiter = ac.createDynamicsCompressor();
    limiter.threshold.value = -14; limiter.knee.value = 12; limiter.ratio.value = 6; limiter.attack.value = 0.004; limiter.release.value = 0.25;
    this.bus = ac.createGain();
    this.bus.connect(limiter).connect(this.master).connect(ac.destination);

    // A soft feedback echo gives the bells some air ("mountain" reverb for the price of two nodes).
    this.echo = ac.createGain();
    const delay = ac.createDelay(1);
    delay.delayTime.value = 0.27;
    const damp = ac.createBiquadFilter();
    damp.type = 'lowpass'; damp.frequency.value = 2600;
    const feedback = ac.createGain();
    feedback.gain.value = 0.36;
    this.echo.connect(delay).connect(damp).connect(feedback).connect(delay);
    damp.connect(this.bus);

    // 3 s of noise: white in channel 0, brown (integrated) in channel 1.
    const len = Math.floor(ac.sampleRate * 3);
    this.noise = ac.createBuffer(2, len, ac.sampleRate);
    const white = this.noise.getChannelData(0), brown = this.noise.getChannelData(1);
    let b = 0, seed = 22222;
    for (let i = 0; i < len; i++) {
      seed = (seed * 16807) % 2147483647;
      const w = (seed / 2147483647) * 2 - 1;
      white[i] = w;
      b = (b + 0.03 * w) / 1.03;
      brown[i] = b * 3.2;
    }
    // Short cross-fade at the loop point so the wind never clicks.
    const xf = Math.floor(ac.sampleRate * 0.05);
    for (let i = 0; i < xf; i++) { const k = i / xf; brown[len - xf + i] = brown[len - xf + i] * (1 - k) + brown[i] * k; }

    // ---- wind bed: brown noise through a wandering band-pass, plus an airy hiss while gliding
    const src = ac.createBufferSource();
    src.buffer = this.noise; src.loop = true;
    const split = ac.createChannelSplitter(2);
    src.connect(split);
    this.windFilter = ac.createBiquadFilter();
    this.windFilter.type = 'bandpass'; this.windFilter.frequency.value = 380; this.windFilter.Q.value = 0.55;
    this.windGain = ac.createGain();
    this.windGain.gain.value = 0;
    split.connect(this.windFilter, 1);
    this.windFilter.connect(this.windGain).connect(this.bus);
    const hissFilter = ac.createBiquadFilter();
    hissFilter.type = 'bandpass'; hissFilter.frequency.value = 2400; hissFilter.Q.value = 0.4;
    this.hissGain = ac.createGain();
    this.hissGain.gain.value = 0;
    split.connect(hissFilter, 0);
    hissFilter.connect(this.hissGain).connect(this.bus);
    // slow gusts
    const gust = ac.createOscillator();
    gust.frequency.value = 0.11;
    const gustDepth = ac.createGain();
    gustDepth.gain.value = 90;
    gust.connect(gustDepth).connect(this.windFilter.frequency);
    src.start(t); gust.start(t);

    // ---- updraft shimmer: three high partials, each with its own slow tremolo
    this.shimmerGain = ac.createGain();
    this.shimmerGain.gain.value = 0;
    this.shimmerGain.connect(this.bus);
    this.shimmerGain.connect(this.echo);
    [degree(10), degree(12), degree(14)].forEach((f, i) => {
      const o = ac.createOscillator();
      o.type = 'sine'; o.frequency.value = f; o.detune.value = i * 4 - 4;
      const g = ac.createGain();
      g.gain.value = 0.5;
      const lfo = ac.createOscillator();
      lfo.frequency.value = 2.3 + i * 1.37;
      const depth = ac.createGain();
      depth.gain.value = 0.5;
      lfo.connect(depth).connect(g.gain);
      o.connect(g).connect(this.shimmerGain);
      o.start(t); lfo.start(t);
    });
  }

  // ---------------------------------------------------------------- global
  setMuted(muted: boolean): void {
    this.muted = muted;
    this.master.gain.setTargetAtTime(muted ? 0 : this.volume, this.ac.currentTime, 0.05);
  }
  get isMuted(): boolean { return this.muted; }

  /**
   * The background music (an <audio> element routed through the context): straight into the master, after the
   * limiter (it is mastered already, and must not make the effects pump), fading in over a few seconds.
   */
  connectMusic(node: AudioNode, level = 0.42): void {
    const g = this.ac.createGain();
    g.gain.value = 0;
    node.connect(g).connect(this.master);
    g.gain.setTargetAtTime(level, this.ac.currentTime, 1.5);
  }

  /** Continuous layers. `wind` 0..1 overall strength, `glide` 0..1 airy hiss, `updraft` true inside a column. */
  setAmbience(wind: number, glide: number, updraft: boolean): void {
    const t = this.ac.currentTime;
    this.windGain.gain.setTargetAtTime(0.05 + 0.3 * wind, t, 0.5);
    this.windFilter.frequency.setTargetAtTime(300 + 520 * wind, t, 0.6);
    this.hissGain.gain.setTargetAtTime(0.045 * glide, t, 0.3);
    this.shimmerGain.gain.setTargetAtTime(updraft ? 0.022 : 0, t, updraft ? 0.25 : 0.5);
  }

  // ---------------------------------------------------------------- building blocks
  private tone(type: OscillatorType, f0: number, f1: number, when: number, dur: number, peak: number, attack = 0.005, echo = 0, dest?: AudioNode): void {
    const ac = this.ac, t = ac.currentTime + when;
    // Partials above ~16 kHz are inaudible to most and outside the oscillator's range near Nyquist: skip them.
    const top = Math.min(16000, ac.sampleRate * 0.45);
    if (f0 > top) return;
    f1 = Math.min(f1, top);
    const o = ac.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest ?? this.bus);
    if (echo > 0) { const s = ac.createGain(); s.gain.value = echo; g.connect(s).connect(this.echo); }
    o.start(t); o.stop(t + dur + 0.05);
  }

  /** Filtered noise burst with a frequency sweep. */
  private puff(filter: BiquadFilterType, f0: number, f1: number, q: number, when: number, dur: number, peak: number, attack: number, channel = 0): void {
    const ac = this.ac, t = ac.currentTime + when;
    const src = ac.createBufferSource();
    src.buffer = this.noise; src.loop = true;
    const split = ac.createChannelSplitter(2);
    const f = ac.createBiquadFilter();
    f.type = filter; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(split);
    split.connect(f, channel);
    f.connect(g).connect(this.bus);
    src.start(t, Math.random() * 2); src.stop(t + dur + 0.05);
  }

  /** Small bell: a fundamental and two quickly dying upper partials. */
  private bell(f: number, when: number, peak: number, dur = 1.2, echo = 0.35): void {
    this.tone('sine', f, f, when, dur, peak, 0.004, echo);
    this.tone('sine', f * 2, f * 2, when, dur * 0.5, peak * 0.32, 0.004, echo);
    this.tone('sine', f * 3.01, f * 3.01, when, dur * 0.28, peak * 0.12, 0.003);
    this.tone('triangle', f * 0.5, f * 0.5, when, dur * 0.6, peak * 0.2, 0.01);
  }

  // ---------------------------------------------------------------- events
  /** Crystal picked up: the n-th of `total` (1-based). Each one is a step higher on the scale. */
  chime(n: number, total: number, when = 0): void {
    const i = Math.max(0, n - 1);
    this.bell(degree(i), when, 0.2);
    this.bell(degree(i + 2), when + 0.085, 0.13, 1);
    this.bell(degree(i + 4), when + 0.17, 0.1, 1.3);
    this.puff('highpass', 5000, 9000, 0.5, when, 0.28, 0.035, 0.01);
    if (n >= total) {
      // last crystal: the whole chord rings
      [0, 2, 4, 5, 7, 9].forEach((d, j) => this.bell(degree(d + 2), when + 0.3 + j * 0.07, 0.085, 2.4, 0.5));
    }
  }

  /** Glider opens / closes. */
  whoosh(open: boolean, when = 0): void {
    if (open) {
      this.puff('bandpass', 320, 1900, 1.1, when, 0.42, 0.2, 0.12);
      this.tone('sine', 190, 420, when, 0.22, 0.05, 0.03);
    } else {
      this.puff('bandpass', 1500, 280, 1.1, when, 0.3, 0.12, 0.04);
    }
  }

  /** A hero's own wings: three beats of leather to take off, a soft fold to land. */
  wings(open: boolean, when = 0): void {
    if (open) {
      [0, 0.42, 0.88].forEach((d, i) => {
        this.puff('lowpass', 260, 1050, 0.7, when + d, 0.2, 0.26 - 0.06 * i, 0.06);
        this.tone('sine', 120, 58, when + d + 0.05, 0.16, 0.12 - 0.03 * i, 0.02);
      });
    } else this.puff('lowpass', 900, 220, 0.7, when, 0.22, 0.12, 0.03);
  }

  jump(when = 0): void {
    this.tone('sine', 250, 470, when, 0.11, 0.06, 0.01);
    this.puff('bandpass', 700, 1500, 0.8, when, 0.12, 0.035, 0.02);
  }

  /** Landing; `speed` is the vertical impact speed in m/s. */
  thump(speed: number, when = 0): void {
    const k = Math.min(1, Math.max(0.2, speed / 16));
    this.tone('sine', 150, 46, when, 0.17, 0.42 * k, 0.004);
    this.puff('lowpass', 900, 200, 0.6, when, 0.09, 0.16 * k, 0.004, 1);
  }

  /** Entering a column of rising air. */
  updraft(when = 0): void {
    for (let i = 0; i < 6; i++) this.tone('sine', degree(5 + i), degree(5 + i), when + i * 0.06, 0.5, 0.045, 0.01, 0.5);
    this.puff('bandpass', 500, 2600, 0.9, when, 0.7, 0.1, 0.3);
  }

  fall(when = 0): void {
    this.tone('sine', 660, 110, when, 0.75, 0.1, 0.03, 0.3);
    this.puff('bandpass', 1800, 250, 0.8, when, 0.8, 0.12, 0.2);
  }

  respawn(when = 0): void {
    this.bell(degree(2), when, 0.07, 0.7);
    this.bell(degree(4), when + 0.1, 0.07, 0.9);
  }

  /** Soft bird call (daytime, standing on an island). */
  chirp(when = 0): void {
    const ac = this.ac;
    let dest: AudioNode = this.bus;
    if (typeof (ac as any).createStereoPanner === 'function') {
      const pan = ac.createStereoPanner();
      pan.pan.value = Math.random() * 1.6 - 0.8;
      pan.connect(this.bus);
      dest = pan;
    }
    const base = 2300 + Math.random() * 1400, notes = 2 + Math.floor(Math.random() * 4);
    for (let i = 0; i < notes; i++) {
      const f = base * (1 + (Math.random() - 0.5) * 0.25);
      this.tone('sine', f, f * (Math.random() < 0.5 ? 1.35 : 0.78), when + i * (0.09 + Math.random() * 0.05), 0.07, 0.022, 0.012, 0.25, dest);
    }
  }

  /** Brass-like note for the fanfare: two detuned saws through a low-pass that opens with the attack. */
  private brass(f: number, when: number, dur: number, peak: number): void {
    const ac = this.ac, t = ac.currentTime + when;
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass'; lp.Q.value = 1.2;
    lp.frequency.setValueAtTime(500, t);
    lp.frequency.exponentialRampToValueAtTime(2600, t + 0.07);
    lp.frequency.exponentialRampToValueAtTime(1100, t + dur);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.035);
    g.gain.setValueAtTime(peak, t + Math.max(0.04, dur - 0.12));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.25);
    lp.connect(g).connect(this.bus);
    const send = ac.createGain();
    send.gain.value = 0.3;
    g.connect(send).connect(this.echo);
    for (const d of [-7, 7]) {
      const o = ac.createOscillator();
      o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = d;
      o.connect(lp);
      o.start(t); o.stop(t + dur + 0.3);
    }
  }

  /** Finale: ta-da-da-DAAA on the G major triad, crowned with bells. */
  fanfare(when = 0): void {
    const step = 0.17;
    this.brass(semi(0), when, step * 0.9, 0.085);
    this.brass(semi(4), when + step, step * 0.9, 0.085);
    this.brass(semi(7), when + step * 2, step * 0.9, 0.085);
    for (const [n, p] of [[12, 0.085], [7, 0.055], [4, 0.05], [-12, 0.06]] as const) this.brass(semi(n), when + step * 3, 1.7, p);
    [5, 7, 9, 10, 12, 14].forEach((d, j) => this.bell(degree(d), when + step * 3 + 0.12 + j * 0.09, 0.07, 2.2, 0.5));
  }

  /** Firework: a soft boom then a crackle. `loud` 0..1 (distance). */
  firework(when = 0, loud = 1): void {
    this.tone('sine', 95, 38, when, 0.32, 0.3 * loud, 0.006);
    this.puff('lowpass', 1400, 120, 0.5, when, 0.55, 0.3 * loud, 0.008, 1);
    const crackles = 10;
    for (let i = 0; i < crackles; i++) {
      this.puff('highpass', 3500 + Math.random() * 3000, 6000, 0.7, when + 0.18 + Math.random() * 0.75, 0.035, 0.05 * loud * (0.4 + Math.random() * 0.6), 0.003);
    }
  }

  // ---------------------------------------------------------------- treasure & shop (docs/design/boutique.md § 9)
  /** « Chant du coffre »: a soft two-note music box; `loud` 0..1 (distance). One call = one phrase. */
  chestSong(loud: number, when = 0): void {
    const k = Math.max(0, Math.min(1, loud));
    if (k < 0.02) return;
    const box = (f: number, w: number, p: number) => {
      this.tone('sine', f, f, when + w, 0.9, p, 0.003, 0.25);
      this.tone('sine', f * 4.01, f * 4.01, when + w, 0.12, p * 0.18, 0.002);
      this.tone('triangle', f * 2, f * 2, when + w, 0.35, p * 0.12, 0.003);
    };
    box(degree(12), 0, 0.05 * k);
    box(degree(14), 0.22, 0.042 * k);
  }

  /** The wooden chatter of a chest that wants to be opened; `loud` 0..1. */
  rattle(loud: number, when = 0): void {
    const k = Math.max(0, Math.min(1, loud));
    for (let i = 0; i < 5; i++) {
      const w = when + i * 0.055 + Math.random() * 0.015;
      this.puff('bandpass', 1100 + Math.random() * 500, 700, 4, w, 0.045, 0.07 * k, 0.002, 1);
      this.tone('triangle', 240 + Math.random() * 60, 180, w, 0.05, 0.03 * k, 0.002);
    }
  }

  /** Touch: the latch gives (« clac ») and a rising whine announces the pop. */
  latch(when = 0): void {
    this.puff('bandpass', 2600, 1400, 3, when, 0.05, 0.16, 0.001);
    this.tone('square', 190, 120, when, 0.06, 0.035, 0.002);
    this.tone('sine', 330, 990, when + 0.03, 0.24, 0.035, 0.18);
  }

  /** The lid pops, then « ta-da »: 3 / 5 / 8 notes by tier; the royal chest adds a short fanfare. */
  chestPop(tier: 'bois' | 'dore' | 'royal', when = 0): void {
    this.tone('sine', 520, 140, when, 0.12, 0.22, 0.002);
    this.puff('lowpass', 2400, 300, 0.7, when, 0.16, 0.2, 0.002, 1);
    this.puff('highpass', 6000, 9000, 0.6, when + 0.02, 0.4, 0.045, 0.01);
    const notes = tier === 'royal' ? [0, 2, 4, 5, 7, 9, 10, 12] : tier === 'dore' ? [0, 2, 4, 5, 7] : [2, 4, 7];
    const base = tier === 'bois' ? 5 : 3;
    notes.forEach((d, i) => this.bell(degree(base + d), when + 0.06 + i * 0.065, i === notes.length - 1 ? 0.12 : 0.08, i === notes.length - 1 ? 1.6 : 0.7, 0.35));
    if (tier === 'royal') {
      const t0 = when + 0.08 + notes.length * 0.065;
      this.brass(semi(7), t0, 0.12, 0.05);
      this.brass(semi(12), t0 + 0.13, 0.7, 0.06);
      this.brass(semi(16), t0 + 0.13, 0.7, 0.04);
    }
  }

  /** One coin reaches the hero: a bright « ding », `step` climbs the pentatonic. */
  coinDing(step: number, when = 0): void {
    const f = degree(6 + Math.min(step, 10));
    this.tone('sine', f, f, when, 0.32, 0.07, 0.002, 0.2);
    this.tone('sine', f * 2.76, f * 2.76, when, 0.12, 0.025, 0.001);
    this.tone('sine', f * 5.4, f * 5.4, when, 0.05, 0.012, 0.001);
  }

  /** The last coin of a fountain: a small chord. */
  coinChord(when = 0): void {
    [0, 4, 7, 12].forEach((d, i) => this.bell(degree(12 + [0, 2, 4, 5][i]), when + i * 0.03, 0.06, 1.3, 0.4));
  }

  /** A loose coin: « ting », one step higher for each coin of the same trail. */
  coinTing(step: number, when = 0): void {
    const f = degree(8 + Math.min(step, 9));
    this.tone('sine', f, f, when, 0.4, 0.08, 0.002, 0.3);
    this.tone('sine', f * 3.0, f * 3.0, when, 0.1, 0.02, 0.001);
  }

  /** A balloon pops and its confetti rustle down. */
  balloonPop(when = 0): void {
    this.puff('lowpass', 3000, 200, 0.8, when, 0.12, 0.3, 0.001, 0);
    this.tone('sine', 300, 70, when, 0.12, 0.18, 0.002);
    this.puff('highpass', 4000, 3000, 0.4, when + 0.08, 1.2, 0.025, 0.2);
  }

  /** Madame Chouette: « hou-hou ». */
  hoot(when = 0): void {
    const ac = this.ac;
    for (const [w, f0, f1, dur] of [[0, 430, 405, 0.26], [0.36, 455, 380, 0.42]] as const) {
      const t = ac.currentTime + when + w;
      const o = ac.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(f0 * 0.9, t);
      o.frequency.exponentialRampToValueAtTime(f0, t + 0.05);
      o.frequency.exponentialRampToValueAtTime(f1, t + dur);
      const vib = ac.createOscillator(); vib.frequency.value = 6;
      const depth = ac.createGain(); depth.gain.value = 6;
      vib.connect(depth).connect(o.frequency);
      const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.12, t + 0.06);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(lp).connect(g).connect(this.bus);
      const send = ac.createGain(); send.gain.value = 0.25; g.connect(send).connect(this.echo);
      o.start(t); vib.start(t); o.stop(t + dur + 0.05); vib.stop(t + dur + 0.05);
    }
  }

  /** The shop door bell (shop screen opens). */
  shopBell(when = 0): void {
    for (let i = 0; i < 3; i++) {
      this.bell(degree(15), when + i * 0.09, 0.06 - i * 0.012, 0.9, 0.3);
      this.bell(degree(17), when + 0.045 + i * 0.09, 0.045 - i * 0.01, 0.9, 0.3);
    }
  }

  /** Closing chime (shop screen closes). */
  shopClose(when = 0): void {
    this.bell(degree(14), when, 0.06, 0.8);
    this.bell(degree(11), when + 0.12, 0.06, 1.1);
  }

  /** Trying something on: a soft tick. */
  tick(when = 0): void {
    this.tone('sine', 1900, 1500, when, 0.05, 0.04, 0.002);
    this.puff('highpass', 5000, 7000, 1, when, 0.03, 0.03, 0.001);
  }

  /** Wearing it: a cloth swish. */
  swish(when = 0): void {
    this.puff('bandpass', 700, 2600, 1.4, when, 0.22, 0.12, 0.07);
    this.puff('bandpass', 2400, 900, 1.4, when + 0.12, 0.16, 0.06, 0.03);
  }

  /** Bought! Ka-ching and a rising sparkle. */
  kaching(when = 0): void {
    this.puff('bandpass', 3800, 2600, 2, when, 0.06, 0.12, 0.001);
    this.tone('square', 1320, 1320, when + 0.05, 0.08, 0.02, 0.002);
    this.bell(degree(17), when + 0.07, 0.09, 1.2, 0.35);
    this.bell(degree(19), when + 0.12, 0.08, 1.4, 0.35);
    for (let i = 0; i < 6; i++) this.tone('sine', degree(12 + i * 2), degree(12 + i * 2), when + 0.2 + i * 0.045, 0.25, 0.03, 0.002, 0.4);
  }

  /** Not enough coins: a soft low « bop », never a buzzer. */
  bop(when = 0): void {
    this.tone('sine', 240, 170, when, 0.16, 0.12, 0.01);
    this.tone('triangle', 120, 95, when, 0.14, 0.04, 0.01);
  }

  /** « Double saut »: the jump, a fourth higher, with a little puff of cloud. */
  airJump(when = 0): void {
    this.tone('sine', 333, 627, when, 0.12, 0.06, 0.01);
    this.puff('bandpass', 900, 2200, 0.8, when, 0.18, 0.05, 0.03);
  }

  /** A saved game was found (host store): two-note twinkle. */
  twinkle(when = 0): void {
    this.bell(degree(14), when, 0.06, 0.9, 0.4);
    this.bell(degree(17), when + 0.11, 0.06, 1.2, 0.4);
  }

  /** Rocket leaving the ground. */
  launch(when = 0, loud = 1): void {
    this.puff('bandpass', 700, 2400, 2.5, when, 0.6, 0.05 * loud, 0.25);
  }

  // ---------------------------------------------------------------- « La Nuit des Zombies » (docs/design/zombies.md)
  /**
   * A comic zombie groan, « euuuh… »: a buzzy voice through two vowel formants, sliding down with a wobble.
   * `kind`: 0 normal, 1 rapide (higher, shorter), 2 costaud (deep, long). `loud` 0..1 (distance).
   */
  groan(kind: number, loud: number, when = 0): void {
    const k = Math.max(0, Math.min(1, loud));
    if (k < 0.03) return;
    const ac = this.ac, t = ac.currentTime + when;
    const f0 = [118, 185, 78][kind] * (0.9 + Math.random() * 0.2), dur = [0.95, 0.55, 1.25][kind];
    const o = ac.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(f0 * 1.08, t);
    o.frequency.exponentialRampToValueAtTime(f0 * 1.15, t + dur * 0.25);
    o.frequency.exponentialRampToValueAtTime(f0 * 0.78, t + dur);
    const vib = ac.createOscillator(); vib.frequency.value = 5.5 + Math.random() * 2;
    const depth = ac.createGain(); depth.gain.value = f0 * 0.04;
    vib.connect(depth).connect(o.frequency);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.09 * k, t + 0.08);
    g.gain.setValueAtTime(0.09 * k, t + dur * 0.6);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400;
    o.connect(lp);
    // « eu » → « uh »: the first formant closes as the groan dies
    for (const [f, q, gain] of [[520, 5, 1], [1100, 7, 0.45]] as const) {
      const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = q;
      bp.frequency.setValueAtTime(f * 1.1, t); bp.frequency.exponentialRampToValueAtTime(f * 0.75, t + dur);
      const fg = ac.createGain(); fg.gain.value = gain;
      lp.connect(bp).connect(fg).connect(g);
    }
    g.connect(this.bus);
    o.start(t); vib.start(t); o.stop(t + dur + 0.05); vib.stop(t + dur + 0.05);
  }

  /** A blow lands on a zombie: a cartoon « tchac », bigger for the axe and the fireball. */
  zombieHit(big: boolean, when = 0): void {
    const k = big ? 1 : 0.7;
    this.puff('lowpass', 2600, 300, 0.8, when, 0.1, 0.28 * k, 0.002, 0);
    this.tone('sine', 210, 70, when, 0.13, 0.3 * k, 0.003);
    this.tone('square', 900, 500, when, 0.04, 0.03 * k, 0.001);
  }

  /** Defeat: « plop ! » and a little sparkle. */
  zombiePop(when = 0): void {
    this.tone('sine', 360, 1250, when, 0.09, 0.2, 0.002);
    this.tone('sine', 700, 180, when + 0.06, 0.14, 0.08, 0.002);
    this.puff('bandpass', 900, 3200, 1.2, when, 0.18, 0.12, 0.004);
    this.bell(degree(12 + Math.floor(Math.random() * 3)), when + 0.08, 0.05, 0.6, 0.3);
  }

  /** The swish of a weapon (0 fists, 1 sword, 2 axe). */
  swing(kind: number, when = 0): void {
    if (kind === 0) { this.puff('bandpass', 900, 1700, 1.4, when, 0.09, 0.09, 0.01); return; }
    if (kind === 1) { this.puff('bandpass', 1400, 4200, 2.2, when, 0.16, 0.14, 0.02); this.tone('sine', 1800, 2600, when, 0.06, 0.012, 0.005); return; }
    this.puff('bandpass', 500, 2200, 1.6, when, 0.36, 0.2, 0.08);
    this.puff('bandpass', 2000, 700, 1.6, when + 0.2, 0.22, 0.1, 0.03);
  }

  /** The crossbow: « tchouc » — a string twang and a click. */
  crossbow(when = 0): void {
    this.tone('triangle', 680, 240, when, 0.12, 0.12, 0.002);
    this.puff('highpass', 3000, 5000, 1, when, 0.04, 0.08, 0.001);
    this.puff('bandpass', 1800, 900, 2, when + 0.02, 0.12, 0.05, 0.01);
  }

  /** The magic staff: a fireball « fwouuh » with a sparkle. */
  fireball(when = 0): void {
    this.puff('lowpass', 300, 2400, 0.9, when, 0.35, 0.22, 0.04, 1);
    this.tone('sine', 220, 520, when, 0.25, 0.06, 0.02);
    this.bell(degree(14), when + 0.03, 0.035, 0.5, 0.3);
  }

  /** A bolt hits something (« toc »), a fireball bursts (« pouf »). */
  impact(fire: boolean, when = 0): void {
    if (!fire) { this.tone('triangle', 520, 300, when, 0.05, 0.06, 0.001); this.puff('bandpass', 1500, 900, 3, when, 0.04, 0.06, 0.001); return; }
    this.tone('sine', 130, 45, when, 0.3, 0.3, 0.004);
    this.puff('lowpass', 1800, 160, 0.6, when, 0.45, 0.28, 0.006, 1);
    for (let i = 0; i < 6; i++) this.puff('highpass', 4000 + Math.random() * 2500, 6000, 0.7, when + 0.05 + Math.random() * 0.3, 0.03, 0.04, 0.003);
  }

  /** A zombie comes out: 0 a grave (earth rumbling), 1 a pumpkin (« splotch »), 2 an edge (a scrape). */
  zombieSpawn(kind: number, loud: number, when = 0): void {
    const k = Math.max(0, Math.min(1, loud));
    if (k < 0.03) return;
    if (kind === 0) { this.puff('lowpass', 260, 90, 0.7, when, 0.9, 0.25 * k, 0.15, 1); this.tone('sine', 60, 42, when, 0.8, 0.12 * k, 0.1); }
    else if (kind === 1) { this.tone('sine', 300, 80, when, 0.16, 0.25 * k, 0.002); this.puff('lowpass', 2200, 260, 0.8, when, 0.25, 0.25 * k, 0.003, 0); }
    else { this.puff('bandpass', 700, 1300, 3, when, 0.35, 0.1 * k, 0.05); this.puff('bandpass', 1300, 600, 3, when + 0.45, 0.25, 0.08 * k, 0.03); }
  }

  /** The hero is touched: « bonk ! » and a little falling « oh ». */
  hurt(when = 0): void {
    this.tone('sine', 420, 160, when, 0.14, 0.3, 0.002);
    this.puff('bandpass', 1200, 500, 2, when, 0.06, 0.15, 0.001);
    this.tone('triangle', 520, 300, when + 0.08, 0.3, 0.07, 0.03);
  }

  /** A heart potion: three bright rising bells. */
  heal(when = 0): void {
    [0, 2, 4].forEach((d, i) => this.bell(degree(9 + d), when + i * 0.07, 0.07, 0.9, 0.35));
    this.puff('highpass', 5000, 8000, 0.6, when, 0.3, 0.03, 0.02);
  }

  /** A weapon found: the latch, a royal ta-da and a fanfare. */
  weaponFound(when = 0): void {
    this.chestPop('royal', when);
    this.fanfare(when + 0.45);
  }

  /** A wave begins: a low horn, twice (three times for the last wave). */
  horn(last: boolean, when = 0): void {
    const n = last ? 3 : 2;
    for (let i = 0; i < n; i++) {
      this.brass(semi(-12), when + i * 0.55, 0.42, 0.11);
      this.brass(semi(-5), when + i * 0.55, 0.42, 0.07);
    }
    this.tone('sine', 98, 98, when, 0.4 + 0.55 * (n - 1), 0.08, 0.05);
  }

  /** A wave cleared: a bright little jingle. */
  /** « L'Arène du Cimetière »: a barrel blows up — a deep « BOUM » and crackling debris. */
  boom(when = 0): void {
    this.tone('sine', 110, 32, when, 0.7, 0.5, 0.003);
    this.tone('triangle', 70, 30, when, 0.5, 0.25, 0.003);
    this.puff('lowpass', 2600, 120, 0.5, when, 0.9, 0.45, 0.004, 1);
    for (let i = 0; i < 9; i++) this.puff('highpass', 3000 + Math.random() * 3000, 6000, 0.7, when + 0.08 + Math.random() * 0.5, 0.03, 0.05, 0.002);
  }

  /** A barrel's fuse is lit: a fizzling « pschhh ». */
  fuse(when = 0): void { this.puff('highpass', 3500, 6500, 0.8, when, 0.6, 0.08, 0.02); }

  /** A crate lands: a wooden « tonk ». */
  thud(when = 0): void {
    this.tone('triangle', 180, 90, when, 0.18, 0.25, 0.002);
    this.puff('lowpass', 900, 200, 0.8, when, 0.25, 0.18, 0.003);
  }

  /** A giant slams the ground (or lands from the sky): a heavy rumble. `big` for the landing. */
  slam(big: boolean, when = 0): void {
    this.tone('sine', big ? 70 : 85, 28, when, big ? 1.1 : 0.8, big ? 0.55 : 0.45, 0.004);
    this.puff('lowpass', 700, 60, 0.6, when, big ? 1.2 : 0.8, 0.4, 0.01, 1);
  }

  // ---- the boss (Cornéclair): `k` 0…1 = loudness (nearness)
  /** A deep growling roar, more grumpy than frightening. */
  bossRoar(when = 0, k = 1): void {
    this.tone('sawtooth', 130, 58, when, 1.1, 0.13 * k, 0.12);
    this.tone('square', 97, 46, when + 0.05, 1.0, 0.07 * k, 0.15);
    this.puff('bandpass', 700, 240, 1.6, when, 1.1, 0.28 * k, 0.12, 1);
  }
  /** The arm is drawn back: a rising creak and a short grunt. */
  bossWindup(k = 1, when = 0): void {
    this.tone('sawtooth', 70, 150, when, 0.8, 0.07 * k, 0.2);
    this.puff('bandpass', 300, 1100, 4, when + 0.1, 0.8, 0.14 * k, 0.5);
  }
  /** The claws rake the air and the ground. */
  bossClaw(k = 1, when = 0): void {
    this.puff('bandpass', 2400, 400, 1.2, when, 0.32, 0.4 * k, 0.03);
    this.tone('sine', 120, 45, when + 0.05, 0.4, 0.3 * k, 0.005);
    for (let i = 0; i < 4; i++) this.puff('highpass', 3200, 5200, 1, when + 0.05 + i * 0.03, 0.08, 0.05 * k, 0.004);
  }
  /** The horns gather lightning: a rising hum with little ticks, faster and faster. */
  bossCharge(k = 1, when = 0): void {
    this.tone('triangle', 180, 720, when, 1.5, 0.08 * k, 0.3);
    this.tone('sine', 90, 360, when, 1.5, 0.1 * k, 0.3);
    for (let i = 0, t = 0; i < 12; i++) { this.puff('highpass', 4200, 6800, 1.5, when + t, 0.03, 0.06 * k, 0.002); t += 0.21 * 0.92 ** i; }
  }
  /** A bolt falls close by: a crack, then the thunder rolls away. */
  thunder(k = 1, when = 0): void {
    this.puff('highpass', 5200, 1400, 0.6, when, 0.12, 0.3 * k, 0.001);
    this.tone('triangle', 420, 60, when, 0.18, 0.2 * k, 0.001);
    this.puff('lowpass', 1400, 70, 0.5, when + 0.02, 1.1, 0.4 * k, 0.005, 1);
    this.tone('sine', 82, 34, when, 0.7, 0.3 * k, 0.004);
  }
  /** He is beaten: his spin has run down, he bursts into sparkles. */
  bossGone(when = 0): void {
    this.tone('sine', 700, 60, when, 0.35, 0.3, 0.004);
    this.puff('lowpass', 2400, 160, 0.6, when, 0.7, 0.35, 0.004, 1);
    [0, 2, 4, 7, 9].forEach((d, i) => this.bell(degree(8 + d), when + 0.12 + i * 0.08, 0.07, 1.1, 0.4));
  }

  /** A crate starts falling: a descending whistle. */
  whistle(when = 0): void { this.tone('sine', 1600, 500, when, 1.3, 0.05, 0.05); }

  cleared(when = 0): void {
    [0, 2, 4, 7].forEach((d, i) => this.bell(degree(10 + d), when + i * 0.09, 0.07, i === 3 ? 1.4 : 0.6, 0.35));
  }

  /** Dawn: a cheerful rooster « co-co-ri-co ! », then the big chord. */
  dawn(when = 0): void {
    const ac = this.ac;
    const notes: readonly (readonly [number, number, number, number])[] = [[0, 620, 700, 0.13], [0.17, 640, 720, 0.13], [0.34, 820, 900, 0.16], [0.56, 900, 620, 0.55]];
    for (const [w, f0, f1, dur] of notes) {
      const t = ac.currentTime + when + w;
      const o = ac.createOscillator(); o.type = 'square';
      o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
      const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1500; bp.Q.value = 1.5;
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.06, t + 0.02);
      g.gain.setValueAtTime(0.06, t + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(bp).connect(g).connect(this.bus);
      const send = ac.createGain(); send.gain.value = 0.3; g.connect(send).connect(this.echo);
      o.start(t); o.stop(t + dur + 0.05);
    }
    this.fanfare(when + 1.3);
  }

  /** Caught: a comic sad trombone, « wah wah wah waaah ». */
  sadTrombone(when = 0): void {
    [[-2, 0.32], [-3, 0.32], [-4, 0.32], [-5, 1.1]].forEach(([n, d], i) => this.brass(semi(n - 12), when + i * 0.36, d, 0.09));
  }

  /** A cricket in the night grass. */
  cricket(when = 0): void {
    const f = 4200 + Math.random() * 600;
    for (let i = 0; i < 3; i++) this.tone('sine', f, f, when + i * 0.045, 0.03, 0.012, 0.004);
  }
}
