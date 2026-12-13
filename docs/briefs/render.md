# Brief — render (`src/render/`)
Goal: the image must look like a polished stylised console game on desktop and stay smooth on a phone.

Deliver `createRender(ctx): Promise<RenderBundle>` (same signature as the stub):
- `WebGPURenderer` with WebGL2 fallback (`?webgl=1` forces it), correct `backend` field, sRGB output, tone mapping chosen for
  saturated-but-not-burnt colours (compare ACES / AgX / Neutral on real screenshots and pick; tune exposure).
- Post-processing with the TSL pipeline of r187 (`RenderPipeline`/`PostProcessing` + `pass()`), by `ctx.quality.postFX`:
  - `full`: bloom (HDR threshold ≈ 1, soft, wide), gentle colour grading (slight contrast S-curve, warm highlights / cool
    shadows, a little saturation boost), subtle vignette, anti-aliasing (MSAA on the pass or FXAA/SMAA — whichever is clean on
    both backends). On tier `high` only, evaluate ambient occlusion (GTAO) and keep it only if it clearly improves the image
    without artefacts on both backends.
  - `basic`: single cheap pass — grading + vignette, and a cheap low-resolution bloom if affordable. `none`: direct render.
- Adaptive resolution: measure frame time; if the game stays under ~40 fps for a couple of seconds lower the pixel ratio in
  steps (floor ≈ 0.7 × CSS pixels), raise it again when there is headroom; never above `quality.maxPixelRatio`. If still slow at the
  floor, drop the tier one step (`applyTier` from core/quality) and emit `quality:changed`; react to `quality:changed` yourself
  (rebuild the pipeline when `postFX` changes). Must not oscillate. Disable the adaptation when `?fixedres=1` (screenshots).
- `resize()` handles rotation / resize, pixel ratio and pass sizes.
- Shadow map type/filtering configured for soft stylised shadows (the light itself belongs to `world/`).

Verify with screenshots on **both backends**, desktop and mobile, at timeOfDay 0 and 1 (the stub scene is ugly — add temporary
emissive test objects through `--eval` if you need to judge bloom; do not commit test objects). No console errors or warnings
from your code. Report the measured draw-call overhead of the pipeline.
