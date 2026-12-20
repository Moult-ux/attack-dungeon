/**
 * The one texture of « Le Samouraï », painted in code on a 512² canvas:
 *
 *   ┌────────────┬────────────┐   three faces — a dark iron mask (menpo) with two glowing cyan eyes (open: slanted
 *   │ face open  │ face blink │   almonds · blink: thin slits · happy: ^ ^), mapped flat on the front of the head
 *   ├────────────┼────────────┤   (FACE_SHIFT) — the lamellar breastplate (dō: rows of red plates, dark laces, gold
 *   │ face happy │ dō / kusa. │   trim, scratches; u = 0 in front … 1 at the back, mirrored) and the hanging plates
 *   └────────────┴────────────┘   of the skirt (kusazuri: u across one panel).
 */
import * as THREE from 'three/webgpu';

export const ATLAS = 512;
export const PALETTE = {
  mask: '#24262f',
  maskEdge: '#30333e',
  maskLine: '#41444f',
  eye: '#4fe3ff',
  eyeCore: '#dcfcff',
  red: '#a3352d',
  redLight: '#c04c3c',
  redDark: '#5e1d1b',
  lace: '#28304b',
  laceLight: '#46527a',
  gold: '#c9a046',
  goldDark: '#8f6f2c',
  navy: '#2b3350',
  scratch: '#d77a66',
} as const;

/** Head front rectangle (metres) mapped on a face tile. */
export const HEAD = { hw: 0.125, y0: 1.38, y1: 1.6 } as const;
/** Breastplate: height range mapped on its tile, and its plates (bottom of each row, the last value is the top). */
export const DO = { y0: 0.84, y1: 1.36, plates: [0.935, 0.995, 1.055, 1.115, 1.175, 1.235], munaita: 1.315 } as const;
/** Skirt panels: height range (top of the panel to its bottom edge), rows of plates. */
export const KUSA = { y0: 0.59, y1: 0.91, rows: 4 } as const;

interface Tile { x: number; y: number; w: number; h: number; pad: number }
const T_FACE: Tile = { x: 0, y: 0, w: 256, h: 256, pad: 8 };
const T_DO: Tile = { x: 256, y: 256, w: 256, h: 128, pad: 3 };
const T_KUSA: Tile = { x: 256, y: 384, w: 256, h: 128, pad: 3 };

export const FACE_SHIFT = { open: [0, 0], blink: [0.5, 0], happy: [0, -0.5] } as const;
export type FaceState = keyof typeof FACE_SHIFT;

const clamp = THREE.MathUtils.clamp;
function mapUv(t: Tile, x: number, y: number, x0: number, x1: number, y0: number, y1: number, out: THREE.Vector2): THREE.Vector2 {
  const px = t.x + t.pad + ((x - x0) / (x1 - x0)) * (t.w - 2 * t.pad);
  const py = t.y + t.pad + ((y1 - y) / (y1 - y0)) * (t.h - 2 * t.pad);
  return out.set(px / ATLAS, 1 - py / ATLAS);
}
export function faceUv(x: number, y: number, out: THREE.Vector2): THREE.Vector2 {
  return mapUv(T_FACE, clamp(x, -HEAD.hw, HEAD.hw), clamp(y, HEAD.y0, HEAD.y1), -HEAD.hw, HEAD.hw, HEAD.y0, HEAD.y1, out);
}
/** `around` = 0 in front … 1 at the back; `y` in metres. */
export function doUv(around: number, y: number, out: THREE.Vector2): THREE.Vector2 {
  return mapUv(T_DO, clamp(around, 0, 1), clamp(y, DO.y0, DO.y1), 0, 1, DO.y0, DO.y1, out);
}
/** `u` = 0 … 1 across one skirt panel; `y` in metres. */
export function kusaUv(u: number, y: number, out: THREE.Vector2): THREE.Vector2 {
  return mapUv(T_KUSA, clamp(u, 0, 1), clamp(y, KUSA.y0, KUSA.y1), 0, 1, KUSA.y0, KUSA.y1, out);
}

type Ctx = CanvasRenderingContext2D;
function beginTile(c: Ctx, t: Tile, color: string, x0: number, x1: number, y0: number, y1: number, ox = 0, oy = 0): void {
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = color;
  c.fillRect(t.x + ox, t.y + oy, t.w, t.h);
  c.beginPath(); c.rect(t.x + ox, t.y + oy, t.w, t.h); c.save(); c.clip();
  const sx = (t.w - 2 * t.pad) / (x1 - x0), sy = (t.h - 2 * t.pad) / (y1 - y0);
  c.setTransform(sx, 0, 0, -sy, t.x + ox + t.pad - x0 * sx, t.y + oy + t.pad + y1 * sy);
}
function endTile(c: Ctx): void { c.restore(); c.setTransform(1, 0, 0, 1, 0, 0); }
function poly(c: Ctx, pts: number[]): void {
  c.beginPath(); c.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
  c.closePath();
}

function drawFace(c: Ctx, state: FaceState): void {
  const shift = FACE_SHIFT[state];
  beginTile(c, T_FACE, PALETTE.mask, -HEAD.hw, HEAD.hw, HEAD.y0, HEAD.y1, shift[0] * ATLAS, -shift[1] * ATLAS);
  // the visor shades the brow; the mask is a touch lighter on the cheeks
  const g = c.createLinearGradient(0, HEAD.y1, 0, HEAD.y0);
  g.addColorStop(0, '#1b1c23'); g.addColorStop(0.35, PALETTE.mask); g.addColorStop(1, PALETTE.maskEdge);
  c.fillStyle = g; c.fillRect(-HEAD.hw, HEAD.y0, HEAD.hw * 2, HEAD.y1 - HEAD.y0);
  // the menpo: a ridge down the nose, a seam under the eyes, a pointed chin plate
  c.lineCap = 'round'; c.lineJoin = 'round';
  c.strokeStyle = PALETTE.maskLine; c.lineWidth = 0.005;
  c.beginPath(); c.moveTo(0, 1.485); c.lineTo(0, 1.43); c.lineTo(-0.022, 1.415); c.moveTo(0, 1.43); c.lineTo(0.022, 1.415); c.stroke();
  c.beginPath(); c.moveTo(-0.11, 1.47); c.quadraticCurveTo(-0.05, 1.46, -0.012, 1.478); c.moveTo(0.11, 1.47); c.quadraticCurveTo(0.05, 1.46, 0.012, 1.478); c.stroke();
  c.beginPath(); c.moveTo(-0.08, 1.4); c.lineTo(0, 1.385); c.lineTo(0.08, 1.4); c.stroke();
  for (const s of [-1, 1]) {
    const x = s * 0.05, y = 1.515;
    // halo, then the eye, then its bright core
    const halo = c.createRadialGradient(x, y, 0, x, y, 0.055);
    halo.addColorStop(0, 'rgba(79,227,255,0.42)'); halo.addColorStop(1, 'rgba(79,227,255,0)');
    c.fillStyle = halo; c.fillRect(x - 0.06, y - 0.06, 0.12, 0.12);
    if (state === 'open') {
      // slanted almond: inner corner low, outer corner high
      const eye = (k: number) => {
        c.beginPath();
        c.moveTo(s * 0.013, y - 0.006 * k);
        c.quadraticCurveTo(s * 0.04, y + 0.022 * k, s * 0.085, y + 0.016 * k);
        c.quadraticCurveTo(s * 0.06, y - 0.018 * k, s * 0.013, y - 0.006 * k);
        c.closePath();
      };
      eye(1); c.fillStyle = PALETTE.eye; c.fill();
      c.beginPath(); c.ellipse(s * 0.048, y + 0.004, 0.016, 0.0065, s * 0.2, 0, Math.PI * 2); c.fillStyle = PALETTE.eyeCore; c.fill();
    } else {
      for (const [width, color] of [[0.012, PALETTE.eye], [0.005, PALETTE.eyeCore]] as const) {
        c.strokeStyle = color; c.lineWidth = width; c.beginPath();
        if (state === 'blink') { c.moveTo(s * 0.016, y - 0.002); c.lineTo(s * 0.082, y + 0.01); }
        else { c.moveTo(s * 0.018, y - 0.006); c.quadraticCurveTo(s * 0.05, y + 0.032, s * 0.082, y - 0.006); }
        c.stroke();
      }
    }
  }
  endTile(c);
}

/** One red plate with its lit top, shaded bottom and lace marks (in tile units). */
function plate(c: Ctx, x0: number, x1: number, yb: number, yt: number, laceStep: number, laceH: number): void {
  const h = yt - yb;
  c.fillStyle = PALETTE.red; c.fillRect(x0, yb, x1 - x0, h);
  c.fillStyle = PALETTE.redLight; c.fillRect(x0, yt - h * 0.16, x1 - x0, h * 0.16);
  c.fillStyle = PALETTE.redDark; c.fillRect(x0, yb, x1 - x0, h * 0.11);
  for (let x = x0 + laceStep / 2; x < x1; x += laceStep) {
    for (const dx of [-0.17, 0.17]) {
      const lx = x + dx * laceStep, w = laceStep * 0.1;
      c.fillStyle = PALETTE.lace; c.fillRect(lx - w / 2, yb + h * 0.3, w, laceH);
      c.fillStyle = PALETTE.laceLight; c.fillRect(lx - w / 2, yb + h * 0.3 + laceH * 0.55, w * 0.35, laceH * 0.35);
    }
  }
}

function scratch(c: Ctx, pts: number[], w: number): void {
  c.strokeStyle = PALETTE.scratch; c.lineWidth = w; c.lineCap = 'round';
  c.beginPath(); c.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
  c.stroke();
}

function drawDo(c: Ctx): void {
  beginTile(c, T_DO, PALETTE.navy, 0, 1, DO.y0, DO.y1);
  const p = DO.plates;
  for (let i = 0; i < p.length - 1; i++) plate(c, 0, 1, p[i], p[i + 1], 0.16, 0.022);
  c.fillStyle = PALETTE.redDark; c.fillRect(0, DO.y0, 1, p[0] - DO.y0);
  // the chest plate (munaita) with its gold trims, then the dark under-cloth up to the neck
  c.fillStyle = PALETTE.red; c.fillRect(0, p[p.length - 1], 1, DO.munaita - p[p.length - 1]);
  c.fillStyle = PALETTE.redLight; c.fillRect(0, DO.munaita - 0.03, 1, 0.012);
  c.fillStyle = PALETTE.gold; c.fillRect(0, p[p.length - 1] - 0.004, 1, 0.009);
  c.fillStyle = PALETTE.gold; c.fillRect(0, DO.munaita - 0.006, 1, 0.012);
  c.fillStyle = PALETTE.goldDark; c.fillRect(0, DO.munaita - 0.008, 1, 0.003);
  // battle scratches
  scratch(c, [0.1, 1.15, 0.14, 1.12, 0.16, 1.105], 0.004);
  scratch(c, [0.05, 1.07, 0.09, 1.05], 0.003);
  scratch(c, [0.34, 1.2, 0.37, 1.16], 0.0035);
  scratch(c, [0.22, 0.99, 0.26, 0.96, 0.27, 0.95], 0.003);
  scratch(c, [0.62, 1.12, 0.66, 1.09], 0.003);
  endTile(c);
}

function drawKusa(c: Ctx): void {
  beginTile(c, T_KUSA, PALETTE.red, 0, 1, KUSA.y0, KUSA.y1);
  const n = KUSA.rows, h = (KUSA.y1 - KUSA.y0) / n;
  for (let i = 0; i < n; i++) plate(c, 0, 1, KUSA.y0 + i * h, KUSA.y0 + (i + 1) * h, 0.34, 0.03);
  // gold edge at the bottom and on the sides, a dark binding at the top
  c.fillStyle = PALETTE.gold; c.fillRect(0, KUSA.y0, 1, 0.016);
  c.fillStyle = PALETTE.goldDark; c.fillRect(0, KUSA.y0 + 0.016, 1, 0.004);
  c.fillStyle = PALETTE.gold; c.fillRect(0, KUSA.y0, 0.035, KUSA.y1 - KUSA.y0); c.fillRect(0.965, KUSA.y0, 0.035, KUSA.y1 - KUSA.y0);
  c.fillStyle = PALETTE.lace; c.fillRect(0, KUSA.y1 - 0.025, 1, 0.025);
  scratch(c, [0.3, 0.8, 0.4, 0.77], 0.004);
  scratch(c, [0.62, 0.7, 0.7, 0.665], 0.004);
  endTile(c);
}

export function createAtlas(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = ATLAS;
  const c = canvas.getContext('2d')!;
  c.fillStyle = PALETTE.mask; c.fillRect(0, 0, ATLAS, ATLAS);
  drawFace(c, 'open'); drawFace(c, 'blink'); drawFace(c, 'happy');
  drawDo(c); drawKusa(c);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.name = 'hero-samourai-atlas';
  return tex;
}
