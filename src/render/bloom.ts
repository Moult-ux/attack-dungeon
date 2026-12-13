/**
 * Soft, wide HDR bloom — a progressive down/up-sampling chain ("dual filter", as in most console engines).
 *
 * Why not the stock BloomNode: it runs 10 separable gaussian passes with up to 22-tap kernels at half resolution.
 * This chain reaches a much wider, smoother glow with a handful of taps per pass on quickly shrinking targets,
 * suppresses fireflies (Karis average on the first downsample, so tiny far-away lanterns do not flicker) and
 * keeps hue (threshold on the brightest channel, so a saturated cyan crystal blooms as much as a white one).
 *
 *   quality 'high' : starts at 1/2 resolution, 13-tap downsample, 9-tap tent upsample   (full postFX)
 *   quality 'low'  : starts at 1/4 resolution, 4-tap box down, 4-tap box up              (basic postFX, phones)
 */
import * as THREE from 'three/webgpu';
import { LOOK } from './look';
import { Fn, context, float, max, min, mix, passTexture, texture, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';

type N = any; // TSL nodes: the generated typings are too strict for free-form shader maths

export interface SoftBloomOptions {
  quality: 'low' | 'high';
  /** Number of pyramid levels (each one doubles the glow radius). */
  levels: number;
}

const _size = new THREE.Vector2();
const _quad = new THREE.QuadMesh(new THREE.NodeMaterial());
let _state: THREE.RendererUtils.RendererState | undefined;

const brightness = (c: N): N => max(c.r, max(c.g, c.b));

export class SoftBloomNode extends THREE.Node {
  static get type() { return 'SoftBloomNode'; }

  /** HDR level where the glow starts (brightest channel). */
  readonly threshold = uniform(LOOK.bloomThreshold);
  /** Softness of the shoulder above the threshold (HDR units). */
  readonly knee = uniform(LOOK.bloomKnee);
  /** 0..1 — how much of each wider level is kept while upsampling (higher = wider, softer). */
  readonly scatter = uniform(0.82);

  private readonly inputNode: N;
  private readonly quality: 'low' | 'high';
  private readonly levels: number;
  private readonly baseScale: number;
  private readonly down: THREE.RenderTarget[] = [];
  private readonly up: THREE.RenderTarget[] = [];
  private readonly downMaterials: THREE.NodeMaterial[] = [];
  private readonly upMaterials: THREE.NodeMaterial[] = [];
  /** Texel size of the SOURCE of each pass. */
  private readonly downTexel: N[] = [];
  private readonly upTexel: N[] = [];
  private readonly output: N;
  private built = false;
  private lastW = 0;
  private lastH = 0;

  constructor(inputNode: N, options: SoftBloomOptions) {
    super('vec4');
    this.inputNode = inputNode;
    this.quality = options.quality;
    this.levels = Math.max(2, options.levels);
    this.baseScale = options.quality === 'high' ? 0.5 : 0.25;

    const make = (name: string) => {
      const rt = new THREE.RenderTarget(1, 1, { depthBuffer: false, type: THREE.HalfFloatType });
      rt.texture.name = name;
      rt.texture.generateMipmaps = false;
      rt.texture.minFilter = rt.texture.magFilter = THREE.LinearFilter;
      return rt;
    };
    for (let i = 0; i < this.levels; i++) this.down.push(make(`SoftBloom.down${i}`));
    for (let i = 0; i < this.levels - 1; i++) this.up.push(make(`SoftBloom.up${i}`));

    this.output = passTexture(this as any, this.up[0].texture);
    this.updateBeforeType = THREE.NodeUpdateType.FRAME;
  }

  getTextureNode(): N { return this.output; }

  private setSize(width: number, height: number) {
    if (width === this.lastW && height === this.lastH) return;
    this.lastW = width; this.lastH = height;
    let w = Math.max(1, Math.round(width * this.baseScale));
    let h = Math.max(1, Math.round(height * this.baseScale));
    this.downTexel[0].value.set(1 / width, 1 / height);
    for (let i = 0; i < this.levels; i++) {
      this.down[i].setSize(w, h);
      if (i < this.levels - 1) {
        this.up[i].setSize(w, h);
        this.downTexel[i + 1].value.set(1 / w, 1 / h); // pass i+1 reads level i
      }
      if (i > 0) this.upTexel[i - 1].value.set(1 / w, 1 / h); // up pass i-1 reads level i
      w = Math.max(1, Math.round(w / 2));
      h = Math.max(1, Math.round(h / 2));
    }
  }

  updateBefore(frame: THREE.NodeFrame): undefined {
    const renderer = frame.renderer as THREE.Renderer;
    if (!this.built) return;
    _state = THREE.RendererUtils.resetRendererState(renderer, _state as THREE.RendererUtils.RendererState);

    renderer.getDrawingBufferSize(_size);
    this.setSize(_size.width, _size.height);

    for (let i = 0; i < this.levels; i++) {
      _quad.material = this.downMaterials[i];
      _quad.name = `SoftBloom [ down ${i} ]`;
      renderer.setRenderTarget(this.down[i]);
      _quad.render(renderer);
    }
    for (let i = this.levels - 2; i >= 0; i--) {
      _quad.material = this.upMaterials[i];
      _quad.name = `SoftBloom [ up ${i} ]`;
      renderer.setRenderTarget(this.up[i]);
      _quad.render(renderer);
    }

    THREE.RendererUtils.restoreRendererState(renderer, _state);
    return undefined;
  }

  setup(builder: THREE.NodeBuilder): N {
    if (!this.built) {
      const shared = context((builder as any).getSharedContext());
      const high = this.quality === 'high';
      const uvNode: N = uv();

      const material = (name: string, fragment: N) => {
        const m = new THREE.NodeMaterial();
        m.name = name;
        m.contextNode = shared;
        m.fragmentNode = fragment;
        m.depthTest = false;
        m.depthWrite = false;
        return m;
      };

      // ---- downsample (level 0 also thresholds + suppresses fireflies)
      for (let i = 0; i < this.levels; i++) {
        const texel: N = uniform(new THREE.Vector2(1, 1));
        this.downTexel.push(texel);
        const src: N = i === 0 ? this.inputNode : texture(this.down[i - 1].texture);
        const tap = (x: number, y: number): N => max(src.sample(uvNode.add(vec2(x, y).mul(texel))).rgb, vec3(0));
        const first = i === 0;
        const threshold = this.threshold, knee = this.knee;

        const fragment = Fn(() => {
          let c: N;
          if (high) {
            // 13 taps (Jimenez, "Next generation post processing in Call of Duty: Advanced Warfare")
            const a = tap(-2, 2), b = tap(0, 2), cc = tap(2, 2);
            const d = tap(-2, 0), e = tap(0, 0), f = tap(2, 0);
            const g = tap(-2, -2), h = tap(0, -2), ii = tap(2, -2);
            const j = tap(-1, 1), k = tap(1, 1), l = tap(-1, -1), m = tap(1, -1);
            if (first) {
              // five overlapping boxes, each weighted by 1 / (1 + brightness) so one hot texel cannot dominate
              const box = (p: N, q: N, r: N, s: N): N => p.add(q).add(r).add(s).mul(0.25);
              const g0 = box(j, k, l, m), g1 = box(a, b, d, e), g2 = box(b, cc, e, f), g3 = box(d, e, g, h), g4 = box(e, f, h, ii);
              const w0 = float(0.5).div(brightness(g0).add(1)), w1 = float(0.125).div(brightness(g1).add(1));
              const w2 = float(0.125).div(brightness(g2).add(1)), w3 = float(0.125).div(brightness(g3).add(1));
              const w4 = float(0.125).div(brightness(g4).add(1));
              c = g0.mul(w0).add(g1.mul(w1)).add(g2.mul(w2)).add(g3.mul(w3)).add(g4.mul(w4)).div(w0.add(w1).add(w2).add(w3).add(w4));
            } else {
              c = e.mul(0.125)
                .add(a.add(cc).add(g).add(ii).mul(0.03125))
                .add(b.add(d).add(f).add(h).mul(0.0625))
                .add(j.add(k).add(l).add(m).mul(0.125));
            }
          } else {
            // 4 bilinear taps = an exact 4x4 box of the source
            const p = tap(-1, -1), q = tap(1, -1), r = tap(-1, 1), s = tap(1, 1);
            if (first) {
              const wp = float(1).div(brightness(p).add(1)), wq = float(1).div(brightness(q).add(1));
              const wr = float(1).div(brightness(r).add(1)), ws = float(1).div(brightness(s).add(1));
              c = p.mul(wp).add(q.mul(wq)).add(r.mul(wr)).add(s.mul(ws)).div(wp.add(wq).add(wr).add(ws));
            } else {
              c = p.add(q).add(r).add(s).mul(0.25);
            }
          }
          if (first) {
            // Threshold on the brightest channel with a soft shoulder: the glow is e² / (e + knee) of the excess e, so
            // a sunlit white wall that overshoots 1 a little barely glows while real emissives (>= 2) keep most of
            // their energy. The clamp stops a broken (inf) texel from flooding the screen.
            c = min(c, vec3(48));
            const br = brightness(c);
            const excess = max(br.sub(threshold), 0);
            const contribution = excess.mul(excess).div(excess.add(knee)).div(max(br, 1e-4));
            c = c.mul(contribution);
          }
          return vec4(c, 1);
        });
        this.downMaterials.push(material(`SoftBloom.down${i}`, fragment()));
      }

      // ---- upsample: up[i] = mix( down[i], blur( up[i+1] ), scatter )
      for (let i = 0; i < this.levels - 1; i++) {
        const texel: N = uniform(new THREE.Vector2(1, 1));
        this.upTexel.push(texel);
        const wide: N = texture(i === this.levels - 2 ? this.down[i + 1].texture : this.up[i + 1].texture);
        const sharp: N = texture(this.down[i].texture);
        const scatter = this.scatter;
        const tap = (x: number, y: number): N => wide.sample(uvNode.add(vec2(x, y).mul(texel))).rgb;
        const fragment = Fn(() => {
          let blurred: N;
          if (high) {
            // 3x3 tent
            blurred = tap(0, 0).mul(4)
              .add(tap(-1, 0).add(tap(1, 0)).add(tap(0, -1)).add(tap(0, 1)).mul(2))
              .add(tap(-1, -1).add(tap(1, -1)).add(tap(-1, 1)).add(tap(1, 1)))
              .mul(1 / 16);
          } else {
            blurred = tap(-0.5, -0.5).add(tap(0.5, -0.5)).add(tap(-0.5, 0.5)).add(tap(0.5, 0.5)).mul(0.25);
          }
          return vec4(mix(sharp.sample(uvNode).rgb, blurred, scatter) as N, 1);
        });
        this.upMaterials.push(material(`SoftBloom.up${i}`, fragment()));
      }
      this.built = true;
      this.lastW = this.lastH = 0;
    }
    return this.output;
  }

  dispose(): void {
    super.dispose();
    for (const rt of this.down) rt.dispose();
    for (const rt of this.up) rt.dispose();
    for (const m of this.downMaterials) m.dispose();
    for (const m of this.upMaterials) m.dispose();
  }
}
