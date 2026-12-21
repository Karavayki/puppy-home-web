/** pygame.draw-style helpers on a 2D canvas, and the procedural icons from pup/gfx.py. */
import type { RGB } from "../core/config";

export type RGBA = readonly [number, number, number, number];
export type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type Canvas = HTMLCanvasElement | OffscreenCanvas;

export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

export function ctx2d(c: HTMLCanvasElement): CanvasRenderingContext2D {
  return c.getContext("2d", { willReadFrequently: false })!;
}

export function css(c: RGB | RGBA): string {
  const a = c.length === 4 ? c[3] / 255 : 1;
  return `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
}

export function rgbHex(c: RGB): number {
  return ((c[0] & 255) << 16) | ((c[1] & 255) << 8) | (c[2] & 255);
}

// --- pygame.draw ----------------------------------------------------------
export function ellipse(g: Ctx, col: RGB | RGBA, x: number, y: number, w: number, h: number, width = 0): void {
  x = Math.trunc(x);
  y = Math.trunc(y);
  w = Math.trunc(w);
  h = Math.trunc(h);
  if (w <= 0 || h <= 0) return;
  g.beginPath();
  if (width > 0) {
    g.ellipse(x + w / 2, y + h / 2, Math.max(0.5, w / 2 - width / 2), Math.max(0.5, h / 2 - width / 2), 0, 0, Math.PI * 2);
    g.strokeStyle = css(col);
    g.lineWidth = width;
    g.stroke();
  } else {
    g.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    g.fillStyle = css(col);
    g.fill();
  }
}

export function polygon(g: Ctx, col: RGB | RGBA, pts: readonly (readonly [number, number])[], width = 0): void {
  if (pts.length < 2) return;
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
  g.closePath();
  if (width > 0) {
    g.strokeStyle = css(col);
    g.lineWidth = width;
    g.lineJoin = "miter";
    g.stroke();
  } else {
    g.fillStyle = css(col);
    g.fill();
  }
}

export function circle(g: Ctx, col: RGB | RGBA, cx: number, cy: number, r: number, width = 0): void {
  if (r <= 0) return;
  g.beginPath();
  if (width > 0) {
    g.arc(cx, cy, Math.max(0.5, r - width / 2), 0, Math.PI * 2);
    g.strokeStyle = css(col);
    g.lineWidth = width;
    g.stroke();
  } else {
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.fillStyle = css(col);
    g.fill();
  }
}

export function line(g: Ctx, col: RGB | RGBA, a: readonly [number, number], b: readonly [number, number], width = 1): void {
  g.beginPath();
  g.moveTo(a[0], a[1]);
  g.lineTo(b[0], b[1]);
  g.strokeStyle = css(col);
  g.lineWidth = width;
  g.lineCap = "butt";
  g.stroke();
}

export function lines(g: Ctx, col: RGB | RGBA, pts: readonly (readonly [number, number])[], width = 1): void {
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
  g.strokeStyle = css(col);
  g.lineWidth = width;
  g.lineJoin = "round";
  g.stroke();
}

export function roundRect(g: Ctx, col: RGB | RGBA, x: number, y: number, w: number, h: number, r: number, width = 0): void {
  g.beginPath();
  if (width > 0) {
    const i = width / 2;
    g.roundRect(x + i, y + i, w - width, h - width, Math.max(0, r - i));
    g.strokeStyle = css(col);
    g.lineWidth = width;
    g.stroke();
  } else {
    g.roundRect(x, y, w, h, r);
    g.fillStyle = css(col);
    g.fill();
  }
}

/** pygame.transform.smoothscale. */
export function smoothscale(src: Canvas, w: number, h: number): HTMLCanvasElement {
  const c = makeCanvas(w, h);
  const g = ctx2d(c);
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = "high";
  g.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

/** pygame.transform.rotate (counterclockwise degrees; the bounding box grows). */
export function rotate(src: Canvas, deg: number): HTMLCanvasElement {
  const a = (deg * Math.PI) / 180;
  const w = src.width;
  const h = src.height;
  const W = Math.ceil(Math.abs(w * Math.cos(a)) + Math.abs(h * Math.sin(a)) - 1e-6);
  const H = Math.ceil(Math.abs(w * Math.sin(a)) + Math.abs(h * Math.cos(a)) - 1e-6);
  const c = makeCanvas(W, H);
  const g = ctx2d(c);
  g.imageSmoothingEnabled = false;
  g.translate(W / 2, H / 2);
  g.rotate(-a);
  g.drawImage(src, -w / 2, -h / 2);
  return c;
}

// --- colour operations (exact pygame blend maths) -----------------------
/** surface.fill(rgba, BLEND_RGBA_MULT) with an optional BLEND_RGB_ADD first, in place. */
export function gradePixels(data: Uint8ClampedArray, mul: RGBA, add?: RGB): void {
  for (let i = 0; i < data.length; i += 4) {
    let r = data[i];
    let g = data[i + 1];
    let b = data[i + 2];
    if (add) {
      r = Math.min(255, r + add[0]);
      g = Math.min(255, g + add[1]);
      b = Math.min(255, b + add[2]);
    }
    data[i] = (r * mul[0] + 255) >> 8;
    data[i + 1] = (g * mul[1] + 255) >> 8;
    data[i + 2] = (b * mul[2] + 255) >> 8;
    data[i + 3] = (data[i + 3] * mul[3] + 255) >> 8;
  }
}

export function gradeCanvas(src: Canvas, mul: RGBA, add?: RGB): HTMLCanvasElement {
  const c = makeCanvas(src.width, src.height);
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(src, 0, 0);
  const img = g.getImageData(0, 0, c.width, c.height);
  gradePixels(img.data, mul, add);
  g.putImageData(img, 0, 0);
  return c;
}

/** game._grade_surface: multiply by the phase grade (unless it is ~identity). */
export function gradeSurface(src: Canvas, grade: readonly number[]): HTMLCanvasElement | Canvas {
  if (grade.every((v) => Math.abs(v - 1) < 0.02)) return src;
  const mul: RGBA = [Math.min(255, Math.trunc(255 * grade[0])), Math.min(255, Math.trunc(255 * grade[1])), Math.min(255, Math.trunc(255 * grade[2])), 255];
  return gradeCanvas(src, mul);
}

/** An opaque copy whose RGB equals the source's straight (unpremultiplied) colour.
 * pygame's BLEND_ADD adds RGB and ignores alpha; drawn with additive blending this
 * reproduces that exactly. Pixels the source never touched stay black (adds nothing). */
export function opaqueForAdd(src: Canvas): HTMLCanvasElement {
  const c = makeCanvas(src.width, src.height);
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(src, 0, 0);
  const img = g.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) d[i + 3] = 255;
  g.putImageData(img, 0, 0);
  return c;
}

// --- pup/gfx.py procedural sprites ---------------------------------------
/** Blurred ellipse (shadow) using a downscale/upscale blur. */
export function softEllipse(w: number, h: number, alpha = 110, color: RGB = [20, 24, 30]): HTMLCanvasElement {
  const small = makeCanvas(32, 32);
  ellipse(ctx2d(small), [color[0], color[1], color[2], alpha], 6, 8, 20, 16);
  const tiny = smoothscale(small, 10, 10);
  return smoothscale(tiny, w, h);
}

/** Concentric stepped radial gradient. Pixels outside the outer circle stay (0,0,0,0);
 * the rim keeps the outer colour's RGB at zero alpha, as pygame does. */
export function radial(radius: number, inner: RGBA = [255, 255, 255, 255], outer: RGBA = [255, 255, 255, 0], steps = 24, power = 1.6): HTMLCanvasElement {
  const c = makeCanvas(radius * 2, radius * 2);
  const g = c.getContext("2d", { willReadFrequently: true })!;
  // draw each ring as exact pixels (circles overwrite, no blending), like pygame on SRCALPHA
  const img = g.createImageData(c.width, c.height);
  const d = img.data;
  for (let i = steps; i > 0; i--) {
    const t = i / steps;
    const k = t ** power;
    const col = [0, 1, 2, 3].map((j) => Math.trunc(inner[j] * (1 - k) + outer[j] * k));
    const r = Math.max(1, Math.trunc(radius * t));
    fillCirclePixels(d, c.width, c.height, radius, radius, r, col);
  }
  g.putImageData(img, 0, 0);
  return c;
}

/** pygame-like filled circle written straight into pixel data (overwrite, no blending). */
export function fillCirclePixels(d: Uint8ClampedArray, w: number, h: number, cx: number, cy: number, r: number, col: number[]): void {
  const r2 = r * r;
  for (let y = Math.max(0, cy - r); y < Math.min(h, cy + r); y++) {
    const dy = y - cy + 0.5;
    for (let x = Math.max(0, cx - r); x < Math.min(w, cx + r); x++) {
      const dx = x - cx + 0.5;
      if (dx * dx + dy * dy <= r2) {
        const o = (y * w + x) * 4;
        d[o] = col[0];
        d[o + 1] = col[1];
        d[o + 2] = col[2];
        d[o + 3] = col[3];
      }
    }
  }
}

export function heart(size: number, color: RGB = [240, 70, 90], shine = true): HTMLCanvasElement {
  const S = size * 4;
  const s = makeCanvas(S, S);
  const g = ctx2d(s);
  const r = S * 0.27;
  circle(g, color, Math.trunc(S * 0.3), Math.trunc(S * 0.36), Math.trunc(r));
  circle(g, color, Math.trunc(S * 0.7), Math.trunc(S * 0.36), Math.trunc(r));
  polygon(g, color, [
    [S * 0.05, S * 0.45],
    [S * 0.95, S * 0.45],
    [S * 0.5, S * 0.92],
  ]);
  if (shine) {
    // pygame draws this onto the surface's own pixels (replace, not blend)
    circleReplace(g, [255, 255, 255, 170], Math.trunc(S * 0.3), Math.trunc(S * 0.3), Math.trunc(r * 0.35));
  }
  return smoothscale(s, size, size);
}

/** Draw a filled circle that replaces the pixels under it (pygame semantics on SRCALPHA). */
export function circleReplace(g: Ctx, col: RGBA, cx: number, cy: number, r: number): void {
  g.save();
  g.beginPath();
  g.arc(cx, cy, r, 0, Math.PI * 2);
  g.clip();
  g.clearRect(cx - r - 1, cy - r - 1, 2 * r + 2, 2 * r + 2);
  g.fillStyle = css(col);
  g.fillRect(cx - r - 1, cy - r - 1, 2 * r + 2, 2 * r + 2);
  g.restore();
}

export function star(size: number, color: RGB = [255, 226, 90]): HTMLCanvasElement {
  const S = size * 4;
  const s = makeCanvas(S, S);
  const c = S / 2;
  const pts: [number, number][] = [];
  for (let i = 0; i < 10; i++) {
    const r = c * (i % 2 === 0 ? 0.95 : 0.42);
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    pts.push([c + Math.cos(a) * r, c + Math.sin(a) * r]);
  }
  polygon(ctx2d(s), color, pts);
  return smoothscale(s, size, size);
}

export function sparkle(size: number): HTMLCanvasElement {
  const s = radial(size, [255, 250, 220, 255], [255, 220, 120, 0], 24, 1.0);
  const g = ctx2d(s);
  const c = size;
  lineReplace(g, [255, 255, 240, 230], [c, 2], [c, 2 * size - 2], 2);
  lineReplace(g, [255, 255, 240, 230], [2, c], [2 * size - 2, c], 2);
  return s;
}

function lineReplace(g: Ctx, col: RGBA, a: [number, number], b: [number, number], width: number): void {
  const x0 = Math.min(a[0], b[0]) - (a[0] === b[0] ? width / 2 : 0);
  const y0 = Math.min(a[1], b[1]) - (a[1] === b[1] ? width / 2 : 0);
  const w = Math.max(width, Math.abs(b[0] - a[0]));
  const h = Math.max(width, Math.abs(b[1] - a[1]));
  g.clearRect(x0, y0, w, h);
  g.fillStyle = css(col);
  g.fillRect(x0, y0, w, h);
}

export function leaf(size: number, color: RGB): HTMLCanvasElement {
  const S = size * 4;
  const s = makeCanvas(S, S / 2);
  const g = ctx2d(s);
  ellipse(g, color, 0, 0, S, S / 2);
  line(g, color.map((v) => Math.max(0, v - 50)) as unknown as RGB, [2, S / 4], [S - 2, S / 4], 4);
  return smoothscale(s, size, Math.trunc(size / 2));
}

export function pawIcon(size: number, color: RGB = [255, 255, 255]): HTMLCanvasElement {
  const S = size * 4;
  const s = makeCanvas(S, S);
  const g = ctx2d(s);
  ellipse(g, color, S * 0.25, S * 0.45, S * 0.5, S * 0.42);
  for (const [x, y] of [
    [0.18, 0.3],
    [0.38, 0.15],
    [0.62, 0.15],
    [0.82, 0.3],
  ])
    ellipse(g, color, S * (x - 0.1), S * (y - 0.1), S * 0.2, S * 0.24);
  return smoothscale(s, size, size);
}

export function sunIcon(size: number, sunset = false): HTMLCanvasElement {
  const s = makeCanvas(size, size);
  const g = ctx2d(s);
  const c = Math.trunc(size / 2);
  const col: RGB = sunset ? [255, 170, 70] : [255, 214, 80];
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    line(g, col, [c + Math.cos(a) * size * 0.3, c + Math.sin(a) * size * 0.3], [c + Math.cos(a) * size * 0.47, c + Math.sin(a) * size * 0.47], 3);
  }
  circle(g, col, c, c, Math.trunc(size * 0.24));
  circle(g, [255, 245, 200], c - 2, c - 2, Math.trunc(size * 0.1));
  return s;
}

export function moonIcon(size: number): HTMLCanvasElement {
  const s = makeCanvas(size, size);
  const g = ctx2d(s);
  const c = Math.trunc(size / 2);
  circle(g, [240, 236, 200], c, c, Math.trunc(size * 0.38));
  g.save();
  g.globalCompositeOperation = "destination-out";
  circle(g, [0, 0, 0], c + Math.trunc(size * 0.18), c - Math.trunc(size * 0.12), Math.trunc(size * 0.34));
  g.restore();
  circle(g, [255, 255, 255], Math.trunc(size * 0.8), Math.trunc(size * 0.2), 2);
  return s;
}

/** Light pool for night lighting: concentric circles, opaque (BLEND_RGB_ADD source). */
export function lightMask(r: number, color: RGB): HTMLCanvasElement {
  const rr = Math.trunc(r);
  const c = makeCanvas(rr * 2, rr * 2);
  const g = c.getContext("2d", { willReadFrequently: true })!;
  const img = g.createImageData(c.width, c.height);
  const d = img.data;
  for (let i = 3; i < d.length; i += 4) d[i] = 255;
  const steps = 28;
  for (let i = steps; i > 0; i--) {
    const t = i / steps;
    const k = (1 - t) ** 1.7;
    fillCirclePixels(d, c.width, c.height, rr, rr, Math.max(1, Math.trunc(rr * t)), [
      Math.trunc(color[0] * k),
      Math.trunc(color[1] * k),
      Math.trunc(color[2] * k),
      255,
    ]);
  }
  g.putImageData(img, 0, 0);
  return c;
}
