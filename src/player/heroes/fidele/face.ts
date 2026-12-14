/**
 * The one texture of the "Fidèle" hero, painted in code on a 512² canvas (no asset file, no request):
 *
 *   ┌────────────┬────────────┐   three faces (the big anime eyes of the drawing: open · blinking · laughing), each
 *   │ face open  │ face blink │   mapped flat on the whole front of the square head — the expression changes by
 *   ├────────────┼────────────┤   shifting the UVs of the face vertices, see FACE_SHIFT —
 *   │ face happy │ shirt      │   and the cloth tile: the soft darker folds of the sky-blue shirt and the
 *   │            │ trousers   │   streaks and hem line of the lime trousers.
 *   └────────────┴────────────┘
 *
 * Everything is drawn in metres, in the hero's frame (X = the character's left = the viewer's right, Y up), so the
 * numbers here are the same as in body.ts. The tiles are opaque (their background is the cloth / skin colour):
 * no alpha, hence no fringe on any backend.
 */
import * as THREE from 'three/webgpu';

export const ATLAS = 512;
/** Colours of the drawing (sRGB). The same values feed the vertex colours in body.ts. */
export const PALETTE = {
  skin: '#f49a4c',
  skinShade: '#e2803a',
  ink: '#1d1b24',
  white: '#f7f6f2',
  irisTop: '#35343a',
  irisBottom: '#7d7c84',
  pupil: '#19181e',
  shirt: '#6cc6ec',
  shirtFold: '#42a6d8',
  shirtLight: '#8bd6f4',
  trousers: '#93e620',
  trousersDark: '#6fce12',
  trousersLight: '#b3f23c',
} as const;

/** Head front rectangle (metres) mapped on a face tile. */
export const HEAD = { hw: 0.2, y0: 1.285, y1: 1.675 } as const;
/** Torso rectangle mapped on the shirt tile, trouser-leg rectangle (x relative to the leg axis, + = outer side). */
export const SHIRT = { hw: 0.215, y0: 0.68, y1: 1.275 } as const;
export const LEG = { hw: 0.145, y0: 0.225, y1: 0.78 } as const;

interface Tile { x: number; y: number; w: number; h: number; pad: number }
const T_FACE: Tile = { x: 0, y: 0, w: 256, h: 256, pad: 8 };
const T_SHIRT: Tile = { x: 256, y: 256, w: 256, h: 160, pad: 6 };
const T_LEG: Tile = { x: 256, y: 416, w: 128, h: 96, pad: 5 };

/** UV shift that turns the open face into another expression. */
export const FACE_SHIFT = { open: [0, 0], blink: [0.5, 0], happy: [0, -0.5] } as const;
export type FaceState = keyof typeof FACE_SHIFT;

function mapUv(t: Tile, x: number, y: number, x0: number, x1: number, y0: number, y1: number, out: THREE.Vector2): THREE.Vector2 {
  const px = t.x + t.pad + ((x - x0) / (x1 - x0)) * (t.w - 2 * t.pad);
  const py = t.y + t.pad + ((y1 - y) / (y1 - y0)) * (t.h - 2 * t.pad);
  return out.set(px / ATLAS, 1 - py / ATLAS);
}
const clamp = THREE.MathUtils.clamp;
export function faceUv(x: number, y: number, out: THREE.Vector2): THREE.Vector2 {
  return mapUv(T_FACE, clamp(x, -HEAD.hw, HEAD.hw), clamp(y, HEAD.y0, HEAD.y1), -HEAD.hw, HEAD.hw, HEAD.y0, HEAD.y1, out);
}
export function shirtUv(x: number, y: number, out: THREE.Vector2): THREE.Vector2 {
  return mapUv(T_SHIRT, clamp(x, -SHIRT.hw, SHIRT.hw), clamp(y, SHIRT.y0, SHIRT.y1), -SHIRT.hw, SHIRT.hw, SHIRT.y0, SHIRT.y1, out);
}
export function legUv(x: number, y: number, out: THREE.Vector2): THREE.Vector2 {
  return mapUv(T_LEG, clamp(x, -LEG.hw, LEG.hw), clamp(y, LEG.y0, LEG.y1), -LEG.hw, LEG.hw, LEG.y0, LEG.y1, out);
}

type Ctx = CanvasRenderingContext2D;

/** Fills the tile with `color` and switches the context to metres (Y up) inside it. */
function beginTile(c: Ctx, t: Tile, color: string, x0: number, x1: number, y0: number, y1: number, ox = 0, oy = 0): void {
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = color;
  c.fillRect(t.x + ox, t.y + oy, t.w, t.h);
  c.beginPath(); c.rect(t.x + ox, t.y + oy, t.w, t.h); c.save(); c.clip();
  const sx = (t.w - 2 * t.pad) / (x1 - x0), sy = (t.h - 2 * t.pad) / (y1 - y0);
  c.setTransform(sx, 0, 0, -sy, t.x + ox + t.pad - x0 * sx, t.y + oy + t.pad + y1 * sy);
}
function endTile(c: Ctx): void { c.restore(); c.setTransform(1, 0, 0, 1, 0, 0); }

function roundRect(c: Ctx, x0: number, y0: number, x1: number, y1: number, rTop: number, rBottom: number): void {
  // y1 is the top (Y up)
  c.beginPath();
  c.moveTo(x0 + rBottom, y0);
  c.lineTo(x1 - rBottom, y0); c.quadraticCurveTo(x1, y0, x1, y0 + rBottom);
  c.lineTo(x1, y1 - rTop); c.quadraticCurveTo(x1, y1, x1 - rTop, y1);
  c.lineTo(x0 + rTop, y1); c.quadraticCurveTo(x0, y1, x0, y1 - rTop);
  c.lineTo(x0, y0 + rBottom); c.quadraticCurveTo(x0, y0, x0 + rBottom, y0);
  c.closePath();
}
function ellipse(c: Ctx, x: number, y: number, rx: number, ry: number): void {
  c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); c.closePath();
}

/** Eye geometry shared with nothing else: centre, size (metres). */
const EYE = { x: 0.105, y: 1.535, w: 0.138, h: 0.132 };
const BROW_Y = 1.621;

function drawEye(c: Ctx, side: number, state: FaceState): void {
  const ex = EYE.x * side, ey = EYE.y, hw = EYE.w / 2, hh = EYE.h / 2;
  c.lineCap = 'round'; c.lineJoin = 'round';
  if (state === 'open') {
    // thick ink contour (heavier on top: the lash line), white of the eye
    roundRect(c, ex - hw, ey - hh, ex + hw, ey + hh + 0.004, 0.05, 0.046);
    c.fillStyle = PALETTE.ink; c.fill();
    // small lash flick on the outer top corner
    c.beginPath();
    c.moveTo(ex + side * (hw - 0.02), ey + hh - 0.002);
    c.lineTo(ex + side * (hw + 0.012), ey + hh + 0.006);
    c.lineTo(ex + side * (hw - 0.002), ey + hh - 0.024);
    c.closePath(); c.fill();
    c.save();
    roundRect(c, ex - hw + 0.009, ey - hh + 0.008, ex + hw - 0.009, ey + hh - 0.01, 0.042, 0.04);
    c.fillStyle = PALETTE.white; c.fill();
    c.clip();
    // soft shadow of the upper lid on the white
    const lid = c.createLinearGradient(0, ey + hh - 0.009, 0, ey + hh - 0.04);
    lid.addColorStop(0, 'rgba(140,140,155,0.5)'); lid.addColorStop(1, 'rgba(140,140,155,0)');
    c.fillStyle = lid; c.fillRect(ex - hw, ey, EYE.w, hh);
    // iris: tall oval, ink ring, grey gradient lighter at the bottom
    const ix = ex - side * 0.003, iy = ey - 0.001;
    ellipse(c, ix, iy, 0.041, 0.058); c.fillStyle = PALETTE.ink; c.fill();
    const g = c.createLinearGradient(0, iy + 0.05, 0, iy - 0.05);
    g.addColorStop(0, PALETTE.irisTop); g.addColorStop(0.45, '#56565d'); g.addColorStop(1, PALETTE.irisBottom);
    ellipse(c, ix, iy, 0.035, 0.052); c.fillStyle = g; c.fill();
    // lower crescent of light in the iris
    c.save(); ellipse(c, ix, iy, 0.035, 0.052); c.clip();
    ellipse(c, ix, iy - 0.055, 0.032, 0.026); c.fillStyle = 'rgba(176,176,184,0.5)'; c.fill();
    c.restore();
    // pupil and highlights
    ellipse(c, ix, iy + 0.001, 0.018, 0.033); c.fillStyle = PALETTE.pupil; c.fill();
    ellipse(c, ix + 0.002, iy + 0.029, 0.0155, 0.0155); c.fillStyle = '#ffffff'; c.fill();
    ellipse(c, ix + 0.015, iy - 0.024, 0.0055, 0.0055); c.fillStyle = 'rgba(255,255,255,0.9)'; c.fill();
    c.restore();
  } else {
    // closed lid: one thick ink arc — hanging (blink) or arched (laughing eyes)
    const happy = state === 'happy';
    c.beginPath();
    if (happy) { c.moveTo(ex - hw + 0.012, ey - 0.02); c.quadraticCurveTo(ex, ey + 0.062, ex + hw - 0.012, ey - 0.02); }
    else { c.moveTo(ex - hw + 0.01, ey - 0.002); c.quadraticCurveTo(ex, ey - 0.05, ex + hw - 0.01, ey - 0.002); }
    c.strokeStyle = PALETTE.ink; c.lineWidth = happy ? 0.0155 : 0.013; c.stroke();
    if (!happy) {
      // two little lashes
      c.lineWidth = 0.008;
      c.beginPath(); c.moveTo(ex + side * (hw - 0.016), ey - 0.008); c.lineTo(ex + side * (hw + 0.004), ey - 0.022); c.stroke();
    }
  }
  // eyebrow: short, thick, slightly arched, the inner end a touch lower (confident)
  const lift = state === 'happy' ? 0.006 : state === 'blink' ? -0.003 : 0;
  c.beginPath();
  c.moveTo(ex - side * 0.052, BROW_Y - 0.004 + lift);
  c.quadraticCurveTo(ex + side * 0.004, BROW_Y + 0.011 + lift, ex + side * 0.058, BROW_Y + 0.001 + lift);
  c.strokeStyle = PALETTE.ink; c.lineWidth = 0.0145; c.stroke();
}

function drawFace(c: Ctx, state: FaceState): void {
  const shift = FACE_SHIFT[state];
  beginTile(c, T_FACE, PALETTE.skin, -HEAD.hw, HEAD.hw, HEAD.y0, HEAD.y1, shift[0] * ATLAS, -shift[1] * ATLAS);
  // a breath of warmth on the cheeks, under the outer corner of the eyes (mostly hidden by the bandana)
  for (const s of [-1, 1]) {
    const g = c.createRadialGradient(s * 0.115, 1.455, 0, s * 0.115, 1.455, 0.05);
    g.addColorStop(0, 'rgba(236,104,52,0.42)'); g.addColorStop(1, 'rgba(236,104,52,0)');
    c.fillStyle = g; c.fillRect(s * 0.115 - 0.06, 1.39, 0.12, 0.13);
  }
  drawEye(c, -1, state);
  drawEye(c, 1, state);
  endTile(c);
}

function drawShirt(c: Ctx): void {
  beginTile(c, T_SHIRT, PALETTE.shirt, -SHIRT.hw, SHIRT.hw, SHIRT.y0, SHIRT.y1);
  const fold = (pts: number[], color: string) => {
    c.beginPath(); c.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 4) c.quadraticCurveTo(pts[i], pts[i + 1], pts[i + 2], pts[i + 3]);
    c.closePath(); c.fillStyle = color; c.fill();
  };
  // the two long crescents across the belly, as in the drawing
  fold([0.075, 1.075, 0.035, 0.9, -0.135, 0.822, -0.005, 0.862, 0.075, 1.075], PALETTE.shirtFold);
  fold([0.112, 0.835, 0.045, 0.752, -0.09, 0.748, 0.035, 0.772, 0.112, 0.835], PALETTE.shirtFold);
  // pulls from the armpits
  fold([-0.2, 1.19, -0.165, 1.05, -0.15, 0.93, -0.182, 1.04, -0.2, 1.19], PALETTE.shirtFold);
  fold([-0.185, 1.0, -0.17, 0.92, -0.168, 0.86, -0.186, 0.92, -0.185, 1.0], PALETTE.shirtFold);
  fold([0.2, 1.17, 0.16, 1.14, 0.115, 1.08, 0.165, 1.105, 0.2, 1.17], PALETTE.shirtFold);
  fold([0.2, 1.1, 0.175, 1.0, 0.17, 0.93, 0.19, 1.0, 0.2, 1.1], PALETTE.shirtFold);
  // a lighter sweep on the chest, where the light catches
  fold([-0.11, 1.19, -0.02, 1.16, 0.06, 1.17, -0.02, 1.13, -0.11, 1.19], PALETTE.shirtLight);
  fold([-0.15, 0.8, -0.1, 0.74, -0.02, 0.715, -0.1, 0.725, -0.15, 0.8], PALETTE.shirtLight);
  // hem seam
  c.fillStyle = PALETTE.shirtFold; c.fillRect(-SHIRT.hw, 0.704, SHIRT.hw * 2, 0.0065);
  endTile(c);
}

function drawLeg(c: Ctx): void {
  beginTile(c, T_LEG, PALETTE.trousers, -LEG.hw, LEG.hw, LEG.y0, LEG.y1);
  // darker edges, lighter streak down the front (x > 0 = outer side)
  let g = c.createLinearGradient(-LEG.hw, 0, LEG.hw, 0);
  g.addColorStop(0, PALETTE.trousersDark); g.addColorStop(0.2, PALETTE.trousers); g.addColorStop(0.8, PALETTE.trousers); g.addColorStop(1, PALETTE.trousersDark);
  c.fillStyle = g; c.fillRect(-LEG.hw, LEG.y0, LEG.hw * 2, LEG.y1 - LEG.y0);
  g = c.createLinearGradient(-0.02, 0, 0.09, 0);
  g.addColorStop(0, 'rgba(179,242,60,0)'); g.addColorStop(0.5, 'rgba(190,246,70,0.85)'); g.addColorStop(1, 'rgba(179,242,60,0)');
  c.fillStyle = g; c.fillRect(-0.02, 0.27, 0.11, 0.42);
  // two crisp fold wedges
  c.fillStyle = PALETTE.trousersDark;
  c.beginPath(); c.moveTo(-0.045, 0.7); c.lineTo(-0.02, 0.44); c.lineTo(-0.005, 0.62); c.closePath(); c.fill();
  c.beginPath(); c.moveTo(0.04, 0.27); c.lineTo(0.065, 0.45); c.lineTo(0.075, 0.27); c.closePath(); c.fill();
  // hem: seam line and a paler turn-up
  c.fillStyle = 'rgba(190,246,70,0.6)'; c.fillRect(-LEG.hw, LEG.y0, LEG.hw * 2, 0.262 - LEG.y0);
  c.fillStyle = PALETTE.trousersDark; c.fillRect(-LEG.hw, 0.262, LEG.hw * 2, 0.008);
  endTile(c);
}

/** Paints the atlas. The caller owns (and disposes) the returned texture. */
export function createAtlas(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = ATLAS;
  const c = canvas.getContext('2d')!;
  c.fillStyle = PALETTE.skin; c.fillRect(0, 0, ATLAS, ATLAS);
  drawFace(c, 'open'); drawFace(c, 'blink'); drawFace(c, 'happy');
  // the cloth quarter: shirt colour behind everything so the mip-maps never bleed skin into the shirt
  c.fillStyle = PALETTE.shirt; c.fillRect(256, 256, 256, 256);
  c.fillStyle = PALETTE.trousers; c.fillRect(256, 416, 256, 96);
  drawShirt(c); drawLeg(c);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.name = 'hero-fidele-atlas';
  return tex;
}
