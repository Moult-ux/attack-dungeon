/**
 * Every sound of the game, synthesised with WebAudio (no audio files): wind bed, crystal chimes on a rising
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

  /** Rocket leaving the ground. */
  launch(when = 0, loud = 1): void {
    this.puff('bandpass', 700, 2400, 2.5, when, 0.6, 0.05 * loud, 0.25);
  }
}
