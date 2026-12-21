/**
 * Streaming ground (pup/ground.py): the wrapped lawn is cut into chunks that are painted on demand.
 *
 * The world's screen-space period is SUP_W x SUP_H pixels, split into an NCX x NCY grid of
 * chunks. Each chunk paints its own patch of lawn (periodic value noise) plus every ground
 * decoration / prop whose footprint touches it. Only chunks near the view are kept (LRU),
 * and the ring around the view is painted a slice at a time within a small time budget.
 */
import { Texture } from "pixi.js";
import type { RGB } from "../core/config";
import { Rng } from "../core/rng";
import { type Level, N, SUP_H, SUP_W, TH, TW, ccol, crow, latticeImages, mod, toScreen } from "../core/world";
import type { Atlas } from "./atlas";
import { type Ctx, ellipse, line, makeCanvas, polygon, smoothscale } from "./canvas";

export const NCX = N / 6;
export const NCY = N / 6;
export const CW = SUP_W / NCX; // 576
export const CH = SUP_H / NCY; // 288

type DrawFn = (g: Ctx, ox: number, oy: number) => void;
type Op = [order: number, oy: number, ox: number, fn: DrawFn];

// ---------------------------------------------------------------------------
// Lawn brightness fields. They depend only on fixed noise seeds, so they are shared by all levels.
const R = 2;
const FW = N * R + 1;
let fields: { K: Float32Array; Wm: Float32Array } | null = null;

function noiseGrid(seed: number, cells: number): Float32Array {
  const rng = new Rng(seed);
  const g = new Float32Array(cells * cells);
  for (let i = 0; i < g.length; i++) g[i] = rng.random();
  return g;
}

function sampleNoise(g: Float32Array, cells: number, wx: number, wy: number): number {
  const u = (wx / N) * cells;
  const v = (wy / N) * cells;
  let x0 = Math.floor(u);
  let y0 = Math.floor(v);
  let fx = u - x0;
  let fy = v - y0;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  x0 = mod(x0, cells);
  y0 = mod(y0, cells);
  const x1 = (x0 + 1) % cells;
  const y1 = (y0 + 1) % cells;
  const top = g[y0 * cells + x0] * (1 - fx) + g[y0 * cells + x1] * fx;
  const bot = g[y1 * cells + x0] * (1 - fx) + g[y1 * cells + x1] * fx;
  return top * (1 - fy) + bot * fy;
}

function getFields() {
  if (fields) return fields;
  const specs: [number, number][] = [
    [11, N / 3],
    [12, N],
    [13, N * 3],
    [14, N / 6],
    [15, Math.floor(N / 7)],
  ];
  const grids = new Map(specs.map(([seed, cells]) => [seed, { g: noiseGrid(seed, cells), cells }]));
  const n = (seed: number, x: number, y: number) => {
    const { g, cells } = grids.get(seed)!;
    return sampleNoise(g, cells, x, y);
  };
  const K = new Float32Array(FW * FW);
  const Wm = new Float32Array(FW * FW);
  for (let yi = 0; yi < FW; yi++)
    for (let xi = 0; xi < FW; xi++) {
      const wx = xi / R;
      const wy = yi / R;
      const i = yi * FW + xi;
      K[i] = 0.84 + 0.18 * n(11, wx, wy) + 0.08 * n(12, wx, wy) + 0.06 * n(13, wx, wy) + 0.1 * (n(14, wx, wy) - 0.5);
      Wm[i] = Math.min(1, Math.max(0, (n(15, wx, wy) - 0.55) * 3));
    }
  fields = { K, Wm };
  return fields;
}

function sampleField(F: Float32Array, wx: number, wy: number): number {
  const u = wx * R;
  const v = wy * R;
  const x0 = Math.trunc(u);
  const y0 = Math.trunc(v);
  const fx = u - x0;
  const fy = v - y0;
  const a = F[y0 * FW + x0] * (1 - fx) + F[y0 * FW + x0 + 1] * fx;
  const b = F[(y0 + 1) * FW + x0] * (1 - fx) + F[(y0 + 1) * FW + x0 + 1] * fx;
  return a * (1 - fy) + b * fy;
}

/** Per-tile light/dark stripes as a multiply mask; repeats every chunk (6 x 6 tiles). */
let stripes: HTMLCanvasElement | null = null;
let tgDiamond: HTMLCanvasElement | null = null;
function stripeMask(): HTMLCanvasElement {
  if (stripes) return stripes;
  const c = makeCanvas(CW, CH);
  const g = c.getContext("2d", { willReadFrequently: true })!;
  const img = g.createImageData(CW, CH);
  const d = img.data;
  const hi = 255;
  const lo = Math.trunc((0.97 / 1.035) * 255);
  for (let y = 0; y < CH; y++)
    for (let x = 0; x < CW; x++) {
      const a = (x + 0.5) / (TW / 2);
      const b = (y + 0.5) / (TH / 2);
      const v = Math.floor((a + b) / 2) % 2 === 0 ? hi : lo;
      const o = (y * CW + x) * 4;
      d[o] = d[o + 1] = d[o + 2] = v;
      d[o + 3] = 255;
    }
  g.putImageData(img, 0, 0);
  stripes = c;
  const t = makeCanvas(TW, TH);
  const tg = t.getContext("2d")!;
  tg.fillStyle = "#fff";
  tg.fillRect(0, 0, TW, TH);
  polygon(tg, [204, 224, 184], [
    [TW / 2, 0],
    [TW, TH / 2],
    [TW / 2, TH],
    [0, TH / 2],
  ]);
  tgDiamond = t;
  return c;
}

interface Chunk {
  canvas: HTMLCanvasElement;
  tex: Texture;
}

export class Ground {
  level: Level;
  grade: readonly number[];
  buckets = new Map<number, Op[]>();
  tgCells = new Map<number, [number, number][]>();
  cache = new Map<number, Chunk>(); // insertion order = LRU order
  jobs = new Map<number, Generator<HTMLCanvasElement | null>>();
  cacheSize: number;
  painted = 0;
  syncPaints = 0;
  private base: [number, number, number];
  private warmc: [number, number, number];
  private spare: HTMLCanvasElement[] = [];

  constructor(level: Level, atlas: Atlas, shadowRaw: HTMLCanvasElement, cacheSize = 48) {
    this.level = level;
    this.grade = level.phase.grade;
    this.cacheSize = cacheSize;
    const gr = this.grade;
    this.base = [116 * gr[0], 192 * gr[1], 80 * gr[2]];
    this.warmc = [196 * gr[0], 190 * gr[1], 96 * gr[2]];
    getFields();
    stripeMask();
    this.collect(atlas, shadowRaw);
    for (const c of level.tallGrass) {
      const sx = (ccol(c) - crow(c)) * (TW / 2);
      const sy = (ccol(c) + crow(c)) * (TH / 2);
      for (const [ox, oy] of latticeImages(mod(sx, SUP_W), mod(sy, SUP_H), SUP_W, SUP_H, TW)) {
        const cc = (ox / (TW / 2) + oy / (TH / 2)) / 2;
        const rr = (oy / (TH / 2) - ox / (TW / 2)) / 2;
        for (let gx = Math.max(0, Math.floor((ox - TW / 2) / CW)); gx <= Math.min(NCX - 1, Math.floor((ox + TW / 2) / CW)); gx++)
          for (let gy = Math.max(0, Math.floor(oy / CH)); gy <= Math.min(NCY - 1, Math.floor((oy + TH) / CH)); gy++) {
            const k = gx * NCY + gy;
            let a = this.tgCells.get(k);
            if (!a) this.tgCells.set(k, (a = []));
            a.push([cc, rr]);
          }
      }
    }
  }

  close(): void {
    this.jobs.clear();
    for (const ch of this.cache.values()) ch.tex.destroy(true);
    this.cache.clear();
  }

  // ---------------------------------------------------------------- ops
  private add(order: number, sx: number, sy: number, l: number, u: number, r: number, d: number, fn: DrawFn): void {
    sx = mod(sx, SUP_W);
    sy = mod(sy, SUP_H);
    for (const [ox, oy] of latticeImages(sx, sy, SUP_W, SUP_H, Math.max(l, u, r, d) + 2)) {
      const x0 = Math.floor((ox - l) / CW);
      const x1 = Math.floor((ox + r) / CW);
      const y0 = Math.floor((oy - u) / CH);
      const y1 = Math.floor((oy + d) / CH);
      for (let cx = Math.max(0, x0); cx <= Math.min(NCX - 1, x1); cx++)
        for (let cy = Math.max(0, y0); cy <= Math.min(NCY - 1, y1); cy++) {
          const k = cx * NCY + cy;
          let a = this.buckets.get(k);
          if (!a) this.buckets.set(k, (a = []));
          a.push([order, oy, ox, fn]);
        }
    }
  }

  private collect(atlas: Atlas, shadowRaw: HTMLCanvasElement): void {
    const lv = this.level;
    const ph = lv.phase;
    const gcol = (c: RGB): RGB => [0, 1, 2].map((i) => Math.trunc(Math.min(255, c[i] * ph.grade[i]))) as unknown as RGB;
    const prng = new Rng(lv.number * 31 + 7);
    const water = gcol([70, 140, 190]);
    const light = gcol([140, 200, 230]);
    for (const cell of lv.pond) {
      const [sx, sy] = toScreen(ccol(cell) + 0.5, crow(cell) + 0.5);
      this.add(0, sx, sy, 50, 26, 50, 26, (s, ox, oy) =>
        polygon(s, water, [
          [ox, oy - TH / 2 - 1],
          [ox + TW / 2 + 1, oy],
          [ox, oy + TH / 2 + 1],
          [ox - TW / 2 - 1, oy],
        ]),
      );
    }
    const sides: [[number, number], [[number, number], [number, number]]][] = [
      [[-1, 0], [[0, 0], [0, 1]]],
      [[1, 0], [[1, 0], [1, 1]]],
      [[0, -1], [[0, 0], [1, 0]]],
      [[0, 1], [[0, 1], [1, 1]]],
    ];
    for (const cell of lv.pond) {
      const c = ccol(cell);
      const r = crow(cell);
      for (const [[dc, dr], [p0, p1]] of sides) {
        if (lv.pond.has(mod(c + dc, N) * N + mod(r + dr, N))) continue;
        for (let k = 0; k < 7; k++) {
          const t = (k + 0.5) / 7;
          const px = c + p0[0] + (p1[0] - p0[0]) * t;
          const py = r + p0[1] + (p1[1] - p0[1]) * t;
          const g = prng.randint(150, 196);
          const c1 = gcol([g - 40, g - 44, g - 50]);
          const c2 = gcol([g, g - 4, g - 12]);
          const [sx, sy] = toScreen(px, py);
          this.add(1, sx, sy, 7, 5, 7, 6, (s, ox, oy) => {
            ellipse(s, c1, ox - 6, oy - 2, 12, 7);
            ellipse(s, c2, ox - 5, oy - 4, 10, 6);
          });
        }
      }
      for (let i = 0; i < 2; i++) {
        const fx = c + prng.uniform(0.25, 0.75);
        const fy = r + prng.uniform(0.25, 0.75);
        const lily = prng.random() < 0.5;
        const leaf = gcol([70, 150, 70]);
        const pink = gcol([255, 170, 200]);
        const [sx, sy] = toScreen(fx, fy);
        this.add(1, sx, sy, 10, 5, 10, 5, (s, ox, oy) => {
          if (lily) {
            ellipse(s, leaf, ox - 8, oy - 4, 16, 8);
            polygon(s, water, [
              [ox, oy],
              [ox + 8, oy - 3],
              [ox + 8, oy + 2],
            ]);
            s.beginPath();
            s.arc(Math.trunc(ox - 2), Math.trunc(oy - 2), 3, 0, Math.PI * 2);
            s.fillStyle = `rgb(${pink.join(",")})`;
            s.fill();
          } else ellipse(s, light, ox - 9, oy - 2, 18, 4, 1);
        });
      }
    }
    for (const cell of lv.stones) {
      const c = ccol(cell);
      const r = crow(cell);
      for (let k = 0; k < 2; k++) {
        const fx = c + 0.3 + 0.4 * k + prng.uniform(-0.08, 0.08);
        const fy = r + 0.5 + prng.uniform(-0.15, 0.15);
        const g = prng.randint(176, 206);
        const c1 = gcol([g - 60, g - 64, g - 70]);
        const c2 = gcol([g, g - 6, g - 16]);
        const [sx, sy] = toScreen(fx, fy);
        this.add(1, sx, sy, 14, 8, 14, 8, (s, ox, oy) => {
          ellipse(s, c1, ox - 13, oy - 5, 26, 12);
          ellipse(s, c2, ox - 12, oy - 7, 24, 11);
        });
      }
    }
    const free: number[] = [];
    for (let i = 0; i < N * N; i++) if (!lv.blocked.has(i)) free.push(i);
    const petals = ([
      [255, 255, 255],
      [255, 200, 220],
      [255, 236, 110],
      [200, 170, 255],
      [255, 160, 120],
    ] as RGB[]).map(gcol);
    const yellow = gcol([255, 200, 60]);
    const clover = gcol([70, 130, 50]);
    const circ = (s: Ctx, col: RGB, x: number, y: number, rad: number) => {
      s.beginPath();
      s.arc(x, y, rad, 0, Math.PI * 2);
      s.fillStyle = `rgb(${col.join(",")})`;
      s.fill();
    };
    for (let i = 0; i < Math.floor((N * N) / 3); i++) {
      const cell = prng.choice(free);
      const fx = ccol(cell) + prng.random();
      const fy = crow(cell) + prng.random();
      const kind = prng.random();
      const [sx, sy] = toScreen(fx, fy);
      if (kind < 0.42) {
        const petal = prng.choice(petals);
        const n = prng.random() < 0.7 ? 1 : prng.randint(3, 6);
        const spots: [number, number][] = n > 1 ? Array.from({ length: n }, () => [prng.uniform(-10, 10), prng.uniform(-5, 5)]) : [[0, 0]];
        this.add(1, sx, sy, 14, 9, 14, 9, (s, ox, oy) => {
          for (const [jx, jy] of spots) {
            const x = Math.trunc(ox + jx);
            const y = Math.trunc(oy + jy);
            for (const [dx, dy] of [
              [-2, 0],
              [2, 0],
              [0, -2],
              [0, 2],
            ])
              circ(s, petal, x + dx, y + dy, 2);
            circ(s, yellow, x, y, 1);
          }
        });
      } else if (kind < 0.82) {
        this.add(1, sx, sy, 5, 9, 6, 2, (s, ox, oy) => {
          line(s, clover, [ox, oy], [ox - 3, oy - 7], 2);
          line(s, clover, [ox, oy], [ox + 1, oy - 8], 2);
          line(s, clover, [ox, oy], [ox + 4, oy - 6], 2);
        });
      } else {
        const g = prng.randint(140, 190);
        const col = gcol([g, g - 6, g - 14]);
        this.add(1, sx, sy, 4, 3, 4, 3, (s, ox, oy) => ellipse(s, col, ox - 3, oy - 2, 6, 4));
      }
    }
    // props: shadow (order 2), then the sprite (order 3, sorted by screen y)
    const [sdx, sdy] = ph.shadow;
    const shadows: Record<string, HTMLCanvasElement> = {
      bush: smoothscale(shadowRaw, 96, 48),
      tree: smoothscale(shadowRaw, 104, 52),
      rock: smoothscale(shadowRaw, 80, 40),
      house: smoothscale(shadowRaw, 230, 100),
    };
    const propCanvas = new Map<string, HTMLCanvasElement>();
    const props: [[number, number], [string, number]][] = [...lv.obstacles].map(([cell, kv]) => [[ccol(cell) + 0.5, crow(cell) + 0.5], kv]);
    props.push([lv.housePos, ["house", 0]]);
    for (const [[x, y], [kind, variant]] of props) {
      const key = `${kind}/static/${variant}/0`;
      let spr = propCanvas.get(key);
      if (!spr) propCanvas.set(key, (spr = atlas.canvas(key, ph.grade)));
      const f = atlas.rec(key);
      const ax = f.ax;
      const ay = f.ay;
      const k = kind === "tree" ? 2.4 : kind === "house" ? 3.0 : 1.0;
      const sh = shadows[kind];
      const shx = sdx * k;
      const shy = 4 + sdy * k;
      const hw = sh.width / 2;
      const hh = sh.height / 2;
      const [sx, sy] = toScreen(x, y);
      this.add(2, sx, sy, hw - Math.min(shx, 0), hh - Math.min(shy, 0), hw + Math.max(shx, 0), hh + Math.max(shy, 0), (s, ox, oy) =>
        s.drawImage(sh, Math.trunc(ox + shx - hw), Math.trunc(oy + shy - hh)),
      );
      const sprite = spr;
      this.add(3, sx, sy, ax, ay, sprite.width - ax, sprite.height - ay, (s, ox, oy) =>
        s.drawImage(sprite, Math.trunc(ox - ax), Math.trunc(oy - ay)),
      );
    }
    for (const ops of this.buckets.values()) ops.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  }

  // ---------------------------------------------------------------- lawn
  private smoothLayer(X0: number, Y0: number): HTMLCanvasElement {
    const { K, Wm } = getFields();
    const qw = CW / 8;
    const eh = CH / 8;
    const c = makeCanvas(qw, eh);
    const g = c.getContext("2d", { willReadFrequently: true })!;
    const img = g.createImageData(qw, eh);
    const d = img.data;
    for (let ys = 0; ys < eh; ys++)
      for (let xs = 0; xs < qw; xs++) {
        const sx = X0 + xs * 8 + 4;
        const sy = Y0 + ys * 8 + 4;
        const a = sx / (TW / 2);
        const b = sy / (TH / 2);
        const wx = mod((a + b) / 2, N);
        const wy = mod((b - a) / 2, N);
        const k = sampleField(K, wx, wy);
        const warm = sampleField(Wm, wx, wy);
        const o = (ys * qw + xs) * 4;
        for (let ch = 0; ch < 3; ch++) {
          const grass = k * (this.base[ch] * (1 - warm * 0.25) + this.warmc[ch] * warm * 0.25);
          const v = Math.min(255, Math.max(0, Math.trunc(grass))); // uint8
          d[o + ch] = Math.min(255, Math.trunc(v * 1.035)); // the stripes darken by up to 1/1.035
        }
        d[o + 3] = 255;
      }
    g.putImageData(img, 0, 0);
    return smoothscale(smoothscale(c, CW / 4, CH / 4), CW, CH);
  }

  /** Paints chunk `key` in small slices; the last yield is the canvas. */
  private *painter(key: number): Generator<HTMLCanvasElement | null> {
    const cx = Math.floor(key / NCY);
    const cy = key % NCY;
    const X0 = cx * CW;
    const Y0 = cy * CH;
    const surf = this.spare.pop() ?? makeCanvas(CW, CH);
    const g = surf.getContext("2d")!;
    g.globalCompositeOperation = "source-over";
    g.drawImage(this.smoothLayer(X0, Y0), 0, 0);
    yield null;
    g.globalCompositeOperation = "multiply";
    g.drawImage(stripeMask(), 0, 0);
    // tall grass: darker, yellower ground under the tufts
    for (const [c, r] of this.tgCells.get(key) ?? []) {
      const sx = (c - r) * (TW / 2) - X0;
      const sy = (c + r) * (TH / 2) - Y0;
      g.drawImage(tgDiamond!, Math.trunc(sx - TW / 2), Math.trunc(sy));
    }
    g.globalCompositeOperation = "source-over";
    yield null;
    const ops = this.buckets.get(key) ?? [];
    for (let i = 0; i < ops.length; i++) {
      const [, oy, ox, fn] = ops[i];
      fn(g, ox - X0, oy - Y0);
      if (i % 60 === 59) yield null;
    }
    this.painted++;
    yield surf;
  }

  private store(key: number, canvas: HTMLCanvasElement): Chunk {
    const ch = { canvas, tex: Texture.from(canvas, true) };
    this.cache.set(key, ch);
    while (this.cache.size > this.cacheSize) {
      const [k, old] = this.cache.entries().next().value!;
      this.cache.delete(k);
      old.tex.destroy(true);
      this.spare.push(old.canvas);
    }
    return ch;
  }

  chunk(key: number): Chunk {
    const ch = this.cache.get(key);
    if (ch) {
      this.cache.delete(key);
      this.cache.set(key, ch);
      return ch;
    }
    const job = this.jobs.get(key) ?? this.painter(key);
    this.jobs.delete(key);
    let s: HTMLCanvasElement | null = null;
    for (const r of job) if (r) s = r;
    this.syncPaints++;
    return this.store(key, s!);
  }

  /** Chunks under the view (painted now if needed), plus a time-budgeted prefetch of the ring around it. */
  visible(cam: readonly [number, number], W: number, H: number, budgetMs = 3): [Texture, number, number][] {
    const gx0 = Math.floor(cam[0] / CW);
    const gy0 = Math.floor(cam[1] / CH);
    const gx1 = Math.floor((cam[0] + W - 1) / CW);
    const gy1 = Math.floor((cam[1] + H - 1) / CH);
    const out: [Texture, number, number][] = [];
    for (let gy = gy0; gy <= gy1; gy++)
      for (let gx = gx0; gx <= gx1; gx++) {
        const ch = this.chunk(mod(gx, NCX) * NCY + mod(gy, NCY));
        out.push([ch.tex, gx * CW - cam[0], gy * CH - cam[1]]);
      }
    for (let gy = gy0 - 1; gy <= gy1 + 1; gy++)
      for (let gx = gx0 - 1; gx <= gx1 + 1; gx++) {
        const key = mod(gx, NCX) * NCY + mod(gy, NCY);
        if (!this.cache.has(key) && !this.jobs.has(key)) this.jobs.set(key, this.painter(key));
      }
    const t0 = performance.now();
    while (this.jobs.size && performance.now() - t0 < budgetMs) {
      const [key, job] = this.jobs.entries().next().value!;
      const r = job.next();
      if (r.value) {
        this.jobs.delete(key);
        this.store(key, r.value);
      } else if (r.done) this.jobs.delete(key);
    }
    if (this.jobs.size > 24) {
      // view jumped far away: forget stale work
      const keys = [...this.jobs.keys()];
      for (const k of keys.slice(0, keys.length - 24)) this.jobs.delete(k);
    }
    return out;
  }
}
