/**
 * The one texture of « La Poupée », painted in code on a 1024² canvas:
 *
 *   ┌────────────┬────────────┐   three copies of the doll's whole burlap skin, unrolled around the head and the
 *   │ doll open  │ doll blink │   body (u = the angle around the vertical axis, the front in the middle, the seam at
 *   ├────────────┼────────────┤   the back; v = the height): a fine low-contrast weave, the cross-stitched seam on
 *   │ doll happy │ wood       │   the side of the head, and the face — X eyes of thick black thread, a little « o »
 *   └────────────┴────────────┘   mouth. Only the face differs between the three (open ✕ ✕ · blink — — · happy ⌒ ⌒).
 *                                 The fourth tile is wood grain, for the mallet.
 *
 * The whole skin is the « face » (faceFlag 1): the expression shifts the UVs of the head and body together, so there
 * is no seam between a face patch and the rest of the fabric. Drawn in metres: X = angle × R0 (metres along the
 * equator of the head; X > 0 = the character's left = the viewer's right), Y = height.
 */
import * as THREE from 'three/webgpu';

export const ATLAS = 1024;
/** Radius of the head (m): the painting's horizontal unit. */
export const R0 = 0.2;
/** Height range of the doll's skin on its tiles (the tail is not textured). */
export const DOLL = { y0: 0.76, y1: 1.69 } as const;
/** Centre of the head (its upper half is a sphere of radius R0). */
export const HEAD_Y = 1.45;

export const PALETTE = {
  fabric: '#d9b98a',
  fabricDark: '#b89366',
  seam: '#a5814f',
  thread: '#2a2228',
  mouth: '#3a2328',
  mouthRed: '#8e2c34',
  wood: '#a06f40',
  woodDark: '#6e4626',
  woodLight: '#bb8a55',
} as const;

// ---------------------------------------------------------------------------------- the silhouette
/** Radius profile of the head and body below the centre of the head: [y, r], from the tail join to the head. */
const PROFILE: readonly (readonly [number, number])[] = [
  [0.74, 0.122], [0.8, 0.125], [0.9, 0.131], [1.0, 0.133], [1.08, 0.127], [1.15, 0.114], [1.21, 0.106],
  [1.27, 0.116], [1.33, 0.148], [1.39, 0.183], [HEAD_Y, R0], [1.51, 0.183],
];

/** Radius of the doll's round body at height `y` (one smooth peanut: body, neck, head). */
export function radiusAt(y: number): number {
  if (y >= HEAD_Y) return Math.sqrt(Math.max(0, R0 * R0 - (y - HEAD_Y) ** 2));
  const P = PROFILE;
  let i = 0;
  while (i < P.length - 2 && y > P[i + 1][0]) i++;
  const [y0, r0] = P[i], [y1, r1] = P[i + 1];
  const m = (k: number) => (P[Math.min(k + 1, P.length - 1)][1] - P[Math.max(k - 1, 0)][1]) / (P[Math.min(k + 1, P.length - 1)][0] - P[Math.max(k - 1, 0)][0]);
  const h = y1 - y0, t = THREE.MathUtils.clamp((y - y0) / h, 0, 1), t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * r0 + (t3 - 2 * t2 + t) * h * m(i) + (-2 * t3 + 3 * t2) * r1 + (t3 - t2) * h * m(i + 1);
}

// ---------------------------------------------------------------------------------- tiles
interface Tile { x: number; y: number; w: number; h: number; pad: number }
const S = ATLAS / 2;
const T_DOLL: Tile = { x: 0, y: 0, w: S, h: S, pad: 6 };
const T_WOOD: Tile = { x: S, y: S, w: S, h: S, pad: 6 };
const XMAX = Math.PI * R0;

export const FACE_SHIFT = { open: [0, 0], blink: [0.5, 0], happy: [0, -0.5] } as const;
export type FaceState = keyof typeof FACE_SHIFT;

const clamp = THREE.MathUtils.clamp;
function mapUv(t: Tile, x: number, y: number, x0: number, x1: number, y0: number, y1: number, out: THREE.Vector2): THREE.Vector2 {
  const px = t.x + t.pad + ((x - x0) / (x1 - x0)) * (t.w - 2 * t.pad);
  const py = t.y + t.pad + ((y1 - y) / (y1 - y0)) * (t.h - 2 * t.pad);
  return out.set(px / ATLAS, 1 - py / ATLAS);
}
/** `angle` = atan2(x, z) (0 in front, +π/2 on the character's left, ±π at the back); `y` in metres. */
export function dollUv(angle: number, y: number, out: THREE.Vector2): THREE.Vector2 {
  return mapUv(T_DOLL, clamp(angle, -Math.PI, Math.PI) * R0, clamp(y, DOLL.y0, DOLL.y1), -XMAX, XMAX, DOLL.y0, DOLL.y1, out);
}
/** Wood: `across` and `along` the grain, both 0…1. */
export function woodUv(across: number, along: number, out: THREE.Vector2): THREE.Vector2 {
  return mapUv(T_WOOD, clamp(across, 0, 1), clamp(along, 0, 1), 0, 1, 0, 1, out);
}

type Ctx = CanvasRenderingContext2D;
function beginTile(c: Ctx, t: Tile, x0: number, x1: number, y0: number, y1: number, ox = 0, oy = 0): void {
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.beginPath(); c.rect(t.x + ox, t.y + oy, t.w, t.h); c.save(); c.clip();
  const sx = (t.w - 2 * t.pad) / (x1 - x0), sy = (t.h - 2 * t.pad) / (y1 - y0);
  c.setTransform(sx, 0, 0, -sy, t.x + ox + t.pad - x0 * sx, t.y + oy + t.pad + y1 * sy);
}
function endTile(c: Ctx): void { c.restore(); c.setTransform(1, 0, 0, 1, 0, 0); }

/** Deterministic hash noise 0…1. */
function hash(x: number, y: number): number {
  const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return h - Math.floor(h);
}

/**
 * Runs `draw` with the origin at the point of the surface seen at (`xf`, `y`) from the front, and the horizontal
 * scale corrected for the radius there: shapes drawn around (0, 0) in metres look right from the front.
 */
function onFront(c: Ctx, xf: number, y: number, draw: () => void): void {
  const r = radiusAt(y);
  const angle = Math.asin(clamp(xf / r, -1, 1));
  c.save();
  c.translate(angle * R0, y);
  c.scale(R0 / r, 1);
  draw();
  c.restore();
}

// ---------------------------------------------------------------------------------- the burlap skin (shared)
function paintSkin(): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const c = cv.getContext('2d')!;
  c.fillStyle = PALETTE.fabric; c.fillRect(0, 0, S, S);
  // soft mottling: the fabric is hand-dyed, a little uneven
  for (let i = 0; i < 140; i++) {
    const x = hash(i, 1) * S, y = hash(i, 2) * S, r = 14 + 40 * hash(i, 3), dark = hash(i, 4) < 0.55;
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, dark ? 'rgba(120,85,45,0.07)' : 'rgba(255,240,210,0.06)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g; c.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  // the weave: a basket of 4-px threads, over / under, and a grain of noise (±4 %)
  const img = c.getImageData(0, 0, S, S), d = img.data;
  for (let py = 0; py < S; py++) {
    for (let px = 0; px < S; px++) {
      const cx = px >> 2, cy = py >> 2, lx = (px & 3) + 0.5, ly = (py & 3) + 0.5;
      const across = (cx + cy) & 1 ? lx : ly;
      const bump = Math.sin((Math.PI * across) / 4);
      const k = 1 + 0.075 * (bump - 0.7) + 0.035 * (hash(px, py) - 0.5) + 0.02 * (hash(cx, cy * 7) - 0.5);
      const i = (py * S + px) * 4;
      d[i] = Math.min(255, d[i] * k); d[i + 1] = Math.min(255, d[i + 1] * k); d[i + 2] = Math.min(255, d[i + 2] * k);
    }
  }
  c.putImageData(img, 0, 0);

  // metre space from here on
  const t: Tile = { x: 0, y: 0, w: S, h: S, pad: T_DOLL.pad };
  beginTile(c, t, -XMAX, XMAX, DOLL.y0, DOLL.y1);
  // a soft shadow under the head, around the neck
  const g = c.createLinearGradient(0, 1.1, 0, 1.32);
  g.addColorStop(0, 'rgba(110,70,35,0)'); g.addColorStop(0.5, 'rgba(110,70,35,0.16)'); g.addColorStop(1, 'rgba(110,70,35,0)');
  c.fillStyle = g; c.fillRect(-XMAX, 1.1, 2 * XMAX, 0.22);
  // the seam down the side of the head (character's left), cross-stitched
  c.lineCap = 'round'; c.lineJoin = 'round';
  const seam = (y: number) => (0.98 - 0.12 * Math.sin((y - 1.28) * 9)) * R0;
  c.strokeStyle = PALETTE.seam; c.lineWidth = 0.006;
  c.beginPath();
  for (let y = 1.56; y >= 1.27; y -= 0.01) { if (y === 1.56) c.moveTo(seam(y), y); else c.lineTo(seam(y), y); }
  c.stroke();
  c.strokeStyle = PALETTE.thread; c.lineWidth = 0.0055;
  for (let y = 1.545; y > 1.28; y -= 0.032) {
    const x = seam(y);
    c.beginPath(); c.moveTo(x - 0.017, y + 0.006); c.lineTo(x + 0.017, y - 0.006); c.stroke();
  }
  endTile(c);
  return cv;
}

// ---------------------------------------------------------------------------------- the face
const EYE = { x: 0.085, y: 1.49, r: 0.037 };
const MOUTH = { x: 0.012, y: 1.318 };

/** A stroke of thick black thread from (x0, y0) to (x1, y1): the dark yarn and a faint twist highlight. */
function thread(c: Ctx, x0: number, y0: number, x1: number, y1: number, w: number): void {
  c.lineCap = 'round';
  c.strokeStyle = PALETTE.thread; c.lineWidth = w;
  c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
  c.strokeStyle = 'rgba(150,140,150,0.28)'; c.lineWidth = w * 0.22;
  const n = 4;
  for (let k = 0; k < n; k++) {
    const a = (k + 0.2) / n, b = (k + 0.7) / n, o = w * 0.18;
    c.beginPath();
    c.moveTo(x0 + (x1 - x0) * a + o, y0 + (y1 - y0) * a + o);
    c.lineTo(x0 + (x1 - x0) * b - o, y0 + (y1 - y0) * b - o);
    c.stroke();
  }
}

function drawFace(c: Ctx, state: FaceState): void {
  const shift = FACE_SHIFT[state];
  beginTile(c, T_DOLL, -XMAX, XMAX, DOLL.y0, DOLL.y1, shift[0] * ATLAS, -shift[1] * ATLAS);
  c.lineJoin = 'round';
  for (const s of [-1, 1]) {
    onFront(c, s * EYE.x, EYE.y, () => {
      const r = EYE.r, w = 0.0175;
      if (state === 'open') {
        thread(c, -r, r, r, -r, w);
        thread(c, -r, -r, r, r, w);
      } else if (state === 'blink') {
        // the X squeezed shut: two short, almost flat stitches
        thread(c, -r * 1.05, r * 0.2, r * 1.05, -r * 0.2, w * 0.85);
        thread(c, -r * 1.05, -r * 0.2, r * 1.05, r * 0.2, w * 0.85);
      } else {
        // happy: an arc of thread
        c.strokeStyle = PALETTE.thread; c.lineWidth = w; c.lineCap = 'round';
        c.beginPath(); c.moveTo(-r, -r * 0.45); c.quadraticCurveTo(0, r * 1.15, r, -r * 0.45); c.stroke();
      }
    });
  }
  // the little « o » mouth (a bigger, rounder « oh ! » when happy)
  onFront(c, MOUTH.x, MOUTH.y, () => {
    const rx = state === 'happy' ? 0.03 : 0.024, ry = state === 'happy' ? 0.034 : 0.03;
    c.beginPath(); c.ellipse(0, 0, rx, ry, 0.12, 0, Math.PI * 2);
    c.fillStyle = PALETTE.mouth; c.fill();
    c.save(); c.clip();
    c.beginPath(); c.ellipse(0.002, -ry * 0.75, rx * 0.8, ry * 0.55, 0, 0, Math.PI * 2);
    c.fillStyle = PALETTE.mouthRed; c.fill();
    c.restore();
    c.beginPath(); c.ellipse(0, 0, rx, ry, 0.12, 0, Math.PI * 2);
    c.strokeStyle = PALETTE.thread; c.lineWidth = 0.005; c.stroke();
  });
  endTile(c);
}

// ---------------------------------------------------------------------------------- wood
function drawWood(c: Ctx): void {
  beginTile(c, T_WOOD, 0, 1, 0, 1);
  c.fillStyle = PALETTE.wood; c.fillRect(-0.1, -0.1, 1.2, 1.2);
  // grain: wavy lines along the length, swerving around a knot
  const knot = { x: 0.34, y: 0.42 };
  for (let i = 0; i < 26; i++) {
    const x0 = (i + 0.3 * hash(i, 9)) / 26;
    const light = i % 3 === 1;
    c.strokeStyle = light ? 'rgba(200,150,95,0.45)' : 'rgba(95,58,30,0.6)';
    c.lineWidth = light ? 0.006 : 0.004 + 0.006 * hash(i, 5);
    c.beginPath();
    for (let y = -0.02; y <= 1.02; y += 0.02) {
      const dk = Math.hypot((x0 - knot.x) * 1.6, y - knot.y);
      const push = 0.07 * Math.exp(-dk * dk * 40) * Math.sign(x0 - knot.x || 1);
      const x = x0 + 0.008 * Math.sin(y * 13 + i) + push;
      if (y === -0.02) c.moveTo(x, y); else c.lineTo(x, y);
    }
    c.stroke();
  }
  // the knot
  for (let k = 3; k >= 0; k--) {
    c.beginPath(); c.ellipse(knot.x, knot.y, 0.012 + k * 0.012, 0.03 + k * 0.022, 0, 0, Math.PI * 2);
    c.strokeStyle = 'rgba(90,55,28,0.65)'; c.lineWidth = 0.005; c.stroke();
  }
  c.beginPath(); c.ellipse(knot.x, knot.y, 0.01, 0.022, 0, 0, Math.PI * 2); c.fillStyle = PALETTE.woodDark; c.fill();
  endTile(c);
}

/** Paints the atlas. The caller owns (and disposes) the returned texture. */
export function createAtlas(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = ATLAS;
  const c = canvas.getContext('2d')!;
  const skin = paintSkin();
  c.drawImage(skin, 0, 0); c.drawImage(skin, S, 0); c.drawImage(skin, 0, S);
  drawFace(c, 'open'); drawFace(c, 'blink'); drawFace(c, 'happy');
  drawWood(c);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.name = 'hero-poupee-atlas';
  return tex;
}
