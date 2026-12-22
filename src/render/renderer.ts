/** Drawing: the presentation half of pup/game.py, on PixiJS. It only reads the game state. */
import { AlphaFilter, ColorMatrixFilter, type Graphics, Rectangle, type Renderer as PixiRenderer, type StrokeStyle, Texture } from "pixi.js";
import { Cat, Pig, Puppy, Sheep } from "../core/actors";
import { type RGB, SH, SW } from "../core/config";
import { LEAF_COLORS, type Particle } from "../core/fx";
import type { Game } from "../core/game";
import { N, ccol, crow, edgeParts, toScreen, wd, wdist, ZPX } from "../core/world";
import { type Atlas, type SpriteRef } from "./atlas";
import {
  ctx2d,
  gradeSurface,
  heart,
  leaf,
  lightMask,
  line as cLine,
  lines as cLines,
  makeCanvas,
  moonIcon,
  opaqueForAdd,
  pawIcon,
  polygon as cPolygon,
  radial,
  rgbHex,
  rotate,
  roundRect as cRoundRect,
  smoothscale,
  softEllipse,
  sparkle,
  star,
  sunIcon,
  circle as cCircle,
} from "./canvas";
import { Ground } from "./ground";
import { Painter } from "./painter";
import { type Anchor, TextRenderer, type TextOpts } from "./text";

// cells whose props can overlap a sprite standing at (0, 0) and be in front of it
const FRONT_CELLS: [number, number][] = [];
for (let dc = -1; dc < 4; dc++) for (let dr = -1; dr < 4; dr++) if (dc + dr >= 0 && Math.abs(dc - dr) <= 3) FRONT_CELLS.push([dc, dr]);

const tex = (c: HTMLCanvasElement) => Texture.from(c, true);

interface Img {
  tex: Texture;
  w: number;
  h: number;
  canvas: HTMLCanvasElement;
}
const img = (c: HTMLCanvasElement): Img => ({ tex: tex(c), w: c.width, h: c.height, canvas: c });

type IRect = [number, number, number, number]; // x, y, w, h (integers)
const irect = (x: number, y: number, w: number, h: number): IRect => [Math.trunc(x), Math.trunc(y), Math.trunc(w), Math.trunc(h)];
function collide(a: IRect, b: IRect) {
  return a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
}
function clip(a: IRect, b: IRect): IRect {
  const x0 = Math.max(a[0], b[0]);
  const y0 = Math.max(a[1], b[1]);
  const x1 = Math.min(a[0] + a[2], b[0] + b[2]);
  const y1 = Math.min(a[1] + a[3], b[1] + b[3]);
  return [x0, y0, Math.max(0, x1 - x0), Math.max(0, y1 - y0)];
}
function union(a: IRect, b: IRect): IRect {
  const x0 = Math.min(a[0], b[0]);
  const y0 = Math.min(a[1], b[1]);
  return [x0, y0, Math.max(a[0] + a[2], b[0] + b[2]) - x0, Math.max(a[1] + a[3], b[1] + b[3]) - y0];
}

interface Item {
  d: number;
  l: number;
  draw: () => void;
}

/**
 * Stroke an arc as its own sub-path. PixiJS joins arc() to the path's current point, and
 * after a fill() or stroke() that point comes from Point.shared (a global scratch point, so any
 * stale value) or, after an arc, from the wrong fields. Without this moveTo, an arc drawn after
 * a filled circle grew a straight line from wherever that stale point was, often across the screen.
 */
export function arcStroke(g: Graphics, cx: number, cy: number, r: number, a0: number, a1: number, style: StrokeStyle): void {
  g.moveTo(cx + Math.cos(a0) * r, cy + Math.sin(a0) * r)
    .arc(cx, cy, r, a0, a1)
    .stroke(style);
}

/** Inner stroke of `w` pixels, like pygame's width argument. */
const IN = 1;

export class Renderer {
  p = new Painter();
  text = new TextRenderer();
  atlas: Atlas;
  pixi: PixiRenderer;
  game!: Game;
  ground: Ground | null = null;
  private levelSerial = -1;
  private cam: [number, number] = [0, 0];

  // fixed art
  private shadowRaw = softEllipse(64, 32, 120);
  private shadow = img(this.shadowRaw);
  private shadowSmall = img(softEllipse(40, 20, 110));
  private shadowSmallBone = new Texture({ source: this.shadowSmall.tex.source, frame: new Rectangle(4, 2, 32, 16) });
  private heartFull = img(heart(26));
  private heartEmpty = img(heart(26, [70, 60, 80], false));
  private starBig = img(star(54));
  private starDim = img(star(54, [80, 74, 96]));
  private paw = img(pawIcon(22));
  private bubbleAlert!: Img;
  private bubbleQ!: Img;
  private icons!: Record<string, Img>;
  private bigShadow = img(softEllipse(120, 44, 130));
  private grassRaw: HTMLCanvasElement[] = [];
  private eyeGlow = new Map<string, Texture>();
  private fxDust: Img[] = [];
  private fxSmoke: Img[] = [];
  private fxGlowSmall!: Texture;
  private fxSpark!: Texture;
  private fxHeart = img(heart(18));
  private fxStar = img(star(14));
  private leafRot: Img[][] = [];
  private lightMasks = new Map<string, Img>();
  private zapFilter = new ColorMatrixFilter();
  private bannerFilter = new AlphaFilter({ alpha: 1 });
  private clipTex = new Map<string, Texture>();

  // per level
  private grass: Texture[] = [];
  private fence = new Map<string, [Texture, number, number]>();
  private minimap!: Img;
  private mmOrigin: (x: number, y: number) => [number, number] = () => [0, 0];

  constructor(atlas: Atlas, pixi: PixiRenderer) {
    this.atlas = atlas;
    this.pixi = pixi;
    this.bubbleAlert = img(this.bubble("!", 22, [226, 50, 60]));
    this.bubbleQ = img(this.bubble("?", 20, [80, 110, 200]));
    this.icons = { sun: img(sunIcon(30)), sunset: img(sunIcon(30, true)), moon: img(moonIcon(30)) };
    this.grassRaw = this.makeGrassFrames();
    for (let r = 3; r < 15; r++) this.fxDust.push(img(radial(r, [236, 222, 190, 170], [236, 222, 190, 0], 24, 1.2)));
    for (let r = 4; r < 22; r += 2) this.fxSmoke.push(img(radial(r, [210, 210, 214, 120], [210, 210, 214, 0], 24, 1.1)));
    this.fxGlowSmall = tex(opaqueForAdd(radial(7, [220, 255, 140, 255], [180, 255, 90, 0], 24, 1.2)));
    this.fxSpark = tex(opaqueForAdd(sparkle(9)));
    for (const col of LEAF_COLORS) {
      const l = leaf(14, col);
      const frames: Img[] = [];
      for (let a = 0; a < 360; a += 30) frames.push(img(rotate(l, a)));
      this.leafRot.push(frames);
    }
    this.zapFilter.matrix = [1, 0, 0, 0, 90 / 255, 0, 1, 0, 0, 140 / 255, 0, 0, 1, 0, 200 / 255, 0, 0, 0, 1, 0] as unknown as typeof this.zapFilter.matrix;
  }

  private bubble(symbol: string, size: number, fg: RGB): HTMLCanvasElement {
    const txt = this.text.renderCanvas(symbol, size, { color: fg, outline: null });
    const w = txt.width + 16;
    const h = txt.height + 8;
    const ss = 3;
    const s = makeCanvas(w * ss, (h + 8) * ss);
    const g = ctx2d(s);
    cRoundRect(g, [50, 34, 40], 0, 0, w * ss, h * ss, 10 * ss);
    cRoundRect(g, [255, 255, 255], 2 * ss, 2 * ss, (w - 4) * ss, (h - 4) * ss, 8 * ss);
    const cx = Math.trunc((w * ss) / 2);
    cPolygon(g, [50, 34, 40], [
      [cx - 7 * ss, h * ss - 2],
      [cx + 7 * ss, h * ss - 2],
      [cx, (h + 8) * ss],
    ]);
    cPolygon(g, [255, 255, 255], [
      [cx - 4 * ss, h * ss - 3 * ss],
      [cx + 4 * ss, h * ss - 3 * ss],
      [cx, (h + 4) * ss],
    ]);
    const out = smoothscale(s, w, h + 8);
    ctx2d(out).drawImage(txt, Math.trunc(w / 2) - Math.trunc(txt.width / 2), Math.trunc(h / 2) - Math.trunc(txt.height / 2));
    return out;
  }

  private makeGrassFrames(): HTMLCanvasElement[] {
    // seeded like random.Random(5) in the original: any fixed seed gives the same kind of tuft
    let s = 5;
    const rnd = () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
    const uni = (a: number, b: number) => a + (b - a) * rnd();
    const cols: RGB[] = [
      [74, 140, 52],
      [96, 164, 62],
      [120, 182, 70],
      [64, 124, 50],
    ];
    let blades: [number, number, number, number, RGB][] = [];
    for (let i = 0; i < 46; i++) blades.push([uni(-38, 38), uni(-14, 14), uni(18, 30), uni(-0.3, 0.3), cols[Math.floor(rnd() * 4)]]);
    blades = blades.filter((b) => Math.abs(b[0]) / 40 + Math.abs(b[1]) / 17 < 1.0).sort((a, b) => a[1] - b[1]);
    const frames: HTMLCanvasElement[] = [];
    for (let f = 0; f < 4; f++) {
      const sway = Math.sin((f / 4) * 2 * Math.PI) * 0.22;
      const c = makeCanvas(100, 70);
      const g = ctx2d(c);
      for (const [bx, by, h, lean, col] of blades) {
        const x0 = 50 + bx;
        const y0 = 56 + by;
        const a = lean + sway;
        const tip: [number, number] = [x0 + Math.sin(a) * h, y0 - Math.cos(a) * h];
        const mid: [number, number] = [x0 + Math.sin(a) * h * 0.5 + 1.5, y0 - Math.cos(a) * h * 0.5];
        cPolygon(g, col.map((v) => Math.max(0, v - 30)) as unknown as RGB, [[x0 - 2.5, y0], [x0 + 2.5, y0], mid]);
        cPolygon(g, col, [[x0 - 2, y0], [x0 + 2, y0], tip]);
      }
      frames.push(c);
    }
    return frames;
  }

  // ------------------------------------------------------------------
  private onLevel(game: Game): void {
    this.levelSerial = game.levelSerial;
    const ph = game.phase;
    this.atlas.setGrade(ph.grade);
    for (const t of this.grass) t.destroy(true);
    this.grass = this.grassRaw.map((c) => tex(gradeSurface(c, ph.grade) as HTMLCanvasElement));
    for (const [t] of this.fence.values()) t.destroy(true);
    this.fence = this.makeFenceSprites(ph.grade);
    this.ground?.close();
    this.ground = new Ground(game.level, this.atlas, this.shadowRaw);
    if (this.minimap) this.minimap.tex.destroy(true);
    this.minimap = img(this.bakeMinimap(game));
    for (const t of this.clipTex.values()) t.destroy(false);
    this.clipTex.clear();
  }

  private makeFenceSprites(grade: readonly number[]): Map<string, [Texture, number, number]> {
    const out = new Map<string, [Texture, number, number]>();
    for (const kind of ["v", "h"] as const) {
      const [dx, dy] = kind === "v" ? [0, 1] : [1, 0];
      const pts = [toScreen(0, 0), toScreen(dx, dy), toScreen(0, 0, 0.5), toScreen(dx, dy, 0.5)];
      const minx = Math.min(...pts.map((q) => q[0])) - 6;
      const miny = Math.min(...pts.map((q) => q[1])) - 6;
      const w = Math.trunc(Math.max(...pts.map((q) => q[0])) - minx + 12);
      const h = Math.trunc(Math.max(...pts.map((q) => q[1])) - miny + 12);
      for (let lvl = 0; lvl < 4; lvl++) {
        const live = lvl / 3;
        const surf = makeCanvas(w, h);
        const g = ctx2d(surf);
        for (const [px, py] of [
          [0, 0],
          [dx, dy],
        ]) {
          const g0 = toScreen(px, py);
          const g1 = toScreen(px, py, 0.42);
          cLine(g, [70, 46, 30], [g0[0] - minx + 1, g0[1] - miny], [g1[0] - minx + 1, g1[1] - miny], 5);
          cLine(g, [140, 96, 60], [g0[0] - minx, g0[1] - miny], [g1[0] - minx, g1[1] - miny], 3);
          for (const z of [0.2, 0.34]) {
            const q = toScreen(px, py, z);
            cCircle(g, [245, 245, 235], Math.trunc(q[0] - minx), Math.trunc(q[1] - miny), 2);
          }
        }
        const wire: RGB = [Math.trunc(150 + 80 * live), Math.trunc(190 + 50 * live), 255];
        for (const z of [0.2, 0.34]) {
          const a0 = toScreen(0, 0, z);
          const b0 = toScreen(dx, dy, z);
          cLine(g, wire, [a0[0] - minx, a0[1] - miny], [b0[0] - minx, b0[1] - miny], 1);
        }
        out.set(`${kind}${lvl}`, [tex(gradeSurface(surf, grade) as HTMLCanvasElement), minx, miny]);
      }
    }
    const gc = makeCanvas(24, 52);
    const g = ctx2d(gc);
    const gx = 12;
    const gy0 = 50;
    const gy1 = 50 - (toScreen(0, 0)[1] - toScreen(0, 0, 0.55)[1]);
    cLine(g, [60, 40, 26], [gx + 1, gy0], [gx + 1, gy1], 7);
    cLine(g, [176, 124, 76], [gx, gy0], [gx, gy1], 5);
    const cx = gx;
    const cy = gy1 + 8;
    cPolygon(g, [40, 30, 20], [[cx, cy - 9], [cx + 8, cy + 5], [cx - 8, cy + 5]]);
    cPolygon(g, [255, 214, 50], [[cx, cy - 7], [cx + 6, cy + 4], [cx - 6, cy + 4]]);
    cLines(g, [30, 20, 10], [[cx + 1, cy - 4], [cx - 1, cy], [cx + 1, cy], [cx - 1, cy + 3]], 1);
    out.set("gate", [tex(gradeSurface(gc, grade) as HTMLCanvasElement), -gx, -gy0]);
    return out;
  }

  private bakeMinimap(game: Game): HTMLCanvasElement {
    const s = (1.7 * 42) / N;
    const w = Math.trunc(N * s * 2 + 10);
    const h = Math.trunc(N * s + 10);
    const c = makeCanvas(w, h);
    const g = c.getContext("2d", { willReadFrequently: true })!;
    const im = g.createImageData(w, h);
    const d = im.data;
    const mp = (x: number, y: number): [number, number] => [w / 2 + (x - y) * s, 5 + ((x + y) * s) / 2];
    const put = (x: number, y: number, col: number[]) => {
      x = Math.trunc(x);
      y = Math.trunc(y);
      if (x < 0 || y < 0 || x >= w || y >= h) return;
      const o = (y * w + x) * 4;
      d[o] = col[0];
      d[o + 1] = col[1];
      d[o + 2] = col[2];
      d[o + 3] = col[3];
    };
    // non-antialiased diamond fill that replaces pixels, like pygame.draw.polygon on SRCALPHA
    const diamond = (x0: number, y0: number, x1: number, y1: number, col: number[]) => {
      const p = [mp(x0, y0), mp(x1, y0), mp(x1, y1), mp(x0, y1)];
      const minx = Math.floor(Math.min(...p.map((q) => q[0])));
      const maxx = Math.ceil(Math.max(...p.map((q) => q[0])));
      const miny = Math.floor(Math.min(...p.map((q) => q[1])));
      const maxy = Math.ceil(Math.max(...p.map((q) => q[1])));
      const cx = (p[0][0] + p[2][0]) / 2;
      const cy = (p[0][1] + p[2][1]) / 2;
      const hw = Math.max(0.5, (p[1][0] - p[3][0]) / 2);
      const hh = Math.max(0.5, (p[2][1] - p[0][1]) / 2);
      for (let y = miny; y <= maxy; y++)
        for (let x = minx; x <= maxx; x++) if (Math.abs(x + 0.5 - cx) / hw + Math.abs(y + 0.5 - cy) / hh <= 1.0001) put(x, y, col);
      for (const q of p) put(q[0], q[1], col);
    };
    diamond(-1.5, -1.5, N + 1.5, N + 1.5, [24, 20, 36, 190]);
    diamond(0, 0, N, N, [88, 140, 80, 150]);
    const lv = game.level;
    for (const cell of lv.blocked) {
      if (lv.houseCells.has(cell)) continue;
      const col = lv.pond.has(cell) ? [80, 140, 210, 200] : [40, 80, 46, 150];
      diamond(ccol(cell), crow(cell), ccol(cell) + 1, crow(cell) + 1, col);
    }
    for (const e of lv.fences) {
      const [k, x, y] = edgeParts(e);
      const [x1, y1] = k === "v" ? [x, y + 1] : [x + 1, y];
      const a = mp(x, y);
      const b = mp(x1, y1);
      const n = Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]))) + 1;
      for (let i = 0; i <= n; i++) put(a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n, [150, 210, 255, 220]);
    }
    g.putImageData(im, 0, 0);
    for (const t of lv.troughs) {
      const [tx, ty] = mp(ccol(t) + 0.5, crow(t) + 0.5);
      cCircle(g, [190, 130, 70], Math.trunc(tx), Math.trunc(ty), 3);
    }
    const [hx, hy] = mp(lv.housePos[0], lv.housePos[1]);
    cCircle(g, [255, 255, 255], Math.trunc(hx), Math.trunc(hy), 5);
    cCircle(g, [235, 80, 70], Math.trunc(hx), Math.trunc(hy), 4);
    this.mmOrigin = mp;
    return c;
  }

  // ------------------------------------------------------------------
  // helpers
  // ------------------------------------------------------------------
  private blitText(s: string, size: number, pos: readonly [number, number], anchor: Anchor = "center", o: TextOpts = {}, alpha = 1): [number, number, number, number] {
    const t = this.text.render(s, size, o);
    const [x, y] = TextRenderer.place(t.w, t.h, pos, anchor);
    this.p.sprite(t.tex, x, y, alpha < 1 ? { alpha } : undefined);
    return [x, y, t.w, t.h];
  }

  private eyeTex(col: RGB): Texture {
    const k = col.join(",");
    let t = this.eyeGlow.get(k);
    if (!t) this.eyeGlow.set(k, (t = tex(opaqueForAdd(radial(4, [...col, 255] as unknown as [number, number, number, number], [...col, 0] as unknown as [number, number, number, number], 24, 0.7)))));
    return t;
  }

  private lightTex(r: number, col: RGB): Img {
    const k = `${Math.trunc(r)}:${col.join(",")}`;
    let t = this.lightMasks.get(k);
    if (!t) this.lightMasks.set(k, (t = img(lightMask(r, col))));
    return t;
  }

  /** A sub-rectangle (in full-sprite pixels) of an atlas sprite, as its own texture. */
  private subTexture(ref: SpriteRef, key: string, area: IRect): [Texture, number, number] | null {
    const t = ref.tex;
    const trim = t.trim ?? new Rectangle(0, 0, ref.w, ref.h);
    const x0 = Math.max(area[0], trim.x);
    const y0 = Math.max(area[1], trim.y);
    const x1 = Math.min(area[0] + area[2], trim.x + trim.width);
    const y1 = Math.min(area[1] + area[3], trim.y + trim.height);
    if (x1 <= x0 || y1 <= y0) return null;
    const ck = `${key}:${x0},${y0},${x1},${y1}`;
    let s = this.clipTex.get(ck);
    if (!s) {
      if (this.clipTex.size > 2000) {
        for (const v of this.clipTex.values()) v.destroy(false);
        this.clipTex.clear();
      }
      s = new Texture({ source: t.source, frame: new Rectangle(t.frame.x + x0 - trim.x, t.frame.y + y0 - trim.y, x1 - x0, y1 - y0) });
      this.clipTex.set(ck, s);
    }
    return [s, x0 - area[0], y0 - area[1]];
  }

  // ------------------------------------------------------------------
  // frame
  // ------------------------------------------------------------------
  draw(game: Game): void {
    this.game = game;
    this.text.collect();
    if (game.levelSerial !== this.levelSerial) this.onLevel(game);
    this.p.begin();
    const sh = game.shake;
    const ox = Math.floor(game.cam[0] + (sh ? (Math.random() * 2 - 1) * sh : 0));
    const oy = Math.floor(game.cam[1] + (sh ? (Math.random() * 2 - 1) * sh : 0));
    const cam: [number, number] = [ox, oy];
    this.cam = cam;
    for (const [t, x, y] of this.ground!.visible(cam, SW, SH)) this.p.sprite(t, x, y);
    this.drawPond(cam);
    this.drawFx(cam, true);
    const night = game.phase.light > 0;
    this.drawCones(cam, night);
    this.drawScene(cam);
    this.drawFx(cam, false);
    this.drawRings(cam);
    if (night) {
      const pup = game.puppy;
      const [px, py] = toScreen(pup.ux, pup.uy, 0.25);
      const dusk = game.phase.name === "Dusk";
      const lights: [number, number, number, RGB][] = [[px - ox, py - oy, game.phase.light, dusk ? [60, 52, 44] : [78, 70, 52]]];
      const [hx, hy] = game.scr(game.level.housePos[0] + 0.3, game.level.housePos[1] + 1.0, 0.3);
      lights.push([hx - ox, hy - oy, 150, [110, 76, 30]]);
      for (const b of game.nearBones) {
        const [bx, by] = game.scr(b.x, b.y, 0.2);
        lights.push([bx - ox, by - oy, 34, [60, 60, 46]]);
      }
      for (const [x, y, r, col] of lights) {
        if (x + r < 0 || y + r < 0 || x - r > SW || y - r > SH) continue;
        this.p.sprite(this.lightTex(r, col).tex, x - Math.trunc(r), y - Math.trunc(r), { blend: "add" });
      }
      for (const q of game.fx.p)
        if (q.kind === "firefly") {
          const pulse = 0.5 + 0.5 * Math.sin(q.life * 5 + q.rot);
          if (pulse > 0.25) this.p.sprite(this.fxGlowSmall, q.x - ox - 7, q.y - oy - 7, { blend: "add" });
        }
      this.drawEyes(cam);
    }
    this.drawCatUi(cam);
    if (game.flash > 0) {
      const g = this.p.gfx();
      g.rect(0, 0, SW, SH).fill({ color: rgbHex(game.flashCol), alpha: Math.trunc(110 * game.flash) / 255 });
    }
    const st = game.state;
    if (st === "title") this.drawTitle();
    else this.drawHud(cam);
    if (st === "intro" || (st === "play" && game.bannerT > 0)) this.drawBanner();
    if (game.iris < 1) this.drawIris(cam);
    if (st === "paused") this.panel("Paused", ["P / Enter: keep playing", "Q: quit to title"]);
    else if (st === "results") this.drawResults();
    else if (st === "gameover") this.drawGameover();
    if (game.debug) {
      const ps = this.p.stats();
      this.blitText(
        `fps ${game.perf[2].toFixed(0)}  upd ${game.perf[0].toFixed(1)}ms  draw ${game.perf[1].toFixed(1)}ms  fx ${game.fx.p.length}  active cats ${game.active.length}/${game.cats.length}  sprites ${ps.sprites}`,
        14,
        [SW / 2, SH - 14],
        "center",
        { outline: [0, 0, 0], ow: 1 },
      );
    }
    this.p.endGroup();
  }

  private drawPond(cam: [number, number]): void {
    const game = this.game;
    const [ox, oy] = cam;
    const t = game.t;
    const x0 = ox - 60;
    const x1 = ox + SW + 60;
    const y0 = oy - 40;
    const y1 = oy + SH + 40;
    let g: Graphics | null = null;
    for (const [, , cx, cy, cell] of game.staticVis("pond")) {
      if (!(x0 < cx && cx < x1 && y0 < cy && cy < y1)) continue;
      const c = ccol(cell);
      const r = crow(cell);
      for (let k = 0; k < 3; k++) {
        const a = 0.5 + 0.5 * Math.sin(t * 2 + k * 2 + c);
        if (a <= 0.4) continue;
        const u = (((k * 0.31 + t * 0.07 + c * 0.13) % 1) + 1) % 1;
        const dx = -0.3 + 0.6 * u;
        const dy = -0.25 + 0.5 * ((k * 0.57 + r * 0.3) % 1);
        const sx = Math.trunc(cx + (dx - dy) * 48 - ox);
        const sy = Math.trunc(cy + (dx + dy) * 24 - oy);
        const w = 3 + 3 * a;
        g ??= this.p.gfx();
        g.rect(Math.trunc(sx - w), sy, Math.trunc(sx + w) - Math.trunc(sx - w) + 1, 1);
      }
    }
    g?.fill({ color: 0xd2f0ff });
  }

  private drawFx(cam: [number, number], below: boolean): void {
    const [cx, cy] = cam;
    let g: Graphics | null = null;
    const gfx = () => (g ??= this.p.gfx());
    for (const q of this.game.fx.p) {
      const k = q.kind;
      if (below !== (k === "dust" || k === "ripple" || k === "blade")) continue;
      const x = q.x - cx;
      const y = q.y - cy;
      const t = q.life / q.max;
      if (k === "dust" || k === "smoke") {
        if (g) g = null; // keep draw order: start a new graphics after this sprite
        const set = k === "dust" ? this.fxDust : this.fxSmoke;
        const im = set[Math.min(set.length - 1, Math.trunc((1 - t) * set.length))];
        const a = k === "dust" ? Math.trunc(255 * t) : Math.trunc(200 * Math.min(1, t * 1.5));
        this.p.sprite(im.tex, x - im.w / 2, y - im.h / 2, { alpha: a / 255 });
      } else if (k === "spark") {
        g = null;
        this.p.sprite(this.fxSpark, x - 9, y - 9, { blend: "add" });
      } else if (k === "heart") {
        g = null;
        this.p.sprite(this.fxHeart.tex, x - 9, y - 9, { alpha: Math.trunc(255 * Math.min(1, t * 2)) / 255 });
      } else if (k === "star") {
        g = null;
        this.p.sprite(this.fxStar.tex, x - 7, y - 7);
      } else if (k === "confetti") {
        const s = q.size;
        const c = Math.cos(q.rot) * s;
        const sn = Math.abs(Math.sin(q.rot * 1.3)) * s * 0.6 + 1;
        gfx()
          .poly([x - c, y - sn, x + c, y - sn, x + c, y + sn, x - c, y + sn])
          .fill({ color: rgbHex(q.color!) });
      } else if (k === "text") {
        g = null;
        this.textParticle(q, x, y, t);
      } else if (k === "leaf") {
        g = null;
        const frames = this.leafRot[q.size];
        const im = frames[(((Math.trunc(q.rot) % frames.length) + frames.length) % frames.length)];
        this.p.sprite(im.tex, x - 7, y - 7);
      } else if (k === "blade") {
        gfx()
          .moveTo(x, y)
          .lineTo(x + Math.cos(q.rot) * 4, y + Math.sin(q.rot) * 4)
          .stroke({ width: 2, color: rgbHex(q.color!) });
      } else if (k === "bolt") {
        const pts: number[] = [x, y];
        const a = q.rot;
        const L = q.size;
        for (let i = 1; i < 5; i++) {
          const r = (L * i) / 4;
          pts.push(x + Math.cos(a) * r + (Math.random() * 10 - 5), y + Math.sin(a) * r * 0.7 + (Math.random() * 10 - 5));
        }
        const gg = gfx();
        for (const [w, col] of [
          [3, 0x78c8ff],
          [1, 0xf0faff],
        ]) {
          gg.moveTo(pts[0], pts[1]);
          for (let i = 2; i < pts.length; i += 2) gg.lineTo(pts[i], pts[i + 1]);
          gg.stroke({ width: w, color: col, join: "round" });
        }
      } else if (k === "ripple") {
        const r = (1 - t) * 18 + 3;
        gfx()
          .ellipse(Math.trunc(x - r) + r, Math.trunc(y - r / 2.2) + r / 2.2, r, r / 2.2)
          .stroke({ width: 1, color: 0xc8ecff, alignment: IN });
      }
    }
  }

  private textParticle(q: Particle, x: number, y: number, t: number): void {
    const s = q.text!;
    const im = this.text.render(s.s, s.size, { color: s.color, outline: s.outline, ow: s.ow, shadow: s.shadow });
    this.p.sprite(im.tex, x - im.w / 2, y - im.h / 2, { alpha: Math.trunc(255 * Math.min(1, t * 2.5)) / 255 });
  }

  /** Visible dynamic things plus the clipped parts of props that stand in front. */
  private drawables(cam: [number, number]): Item[] {
    const game = this.game;
    const [ox, oy] = cam;
    const items: Item[] = [];
    const rects: [number, IRect, [number, number]][] = [];
    const p = game.puppy;
    const P = this.p;
    const blit = (ref: SpriteRef | null, x: number, y: number, scale = 1) => {
      if (ref) P.sprite(ref.tex, x - ox, y - oy, scale !== 1 ? { scale } : undefined);
    };
    if (p.visible) {
      const [pose, f, d] = p.spriteKey();
      const ref = this.atlas.get("puppy", pose, f, d);
      const [sx, sy] = toScreen(p.ux, p.uy, p.z);
      let k = 1;
      if (p.size > 1.01) k = Math.round(p.size * 20) / 20;
      const dest: [number, number] = [sx - ref.ax * k, sy - ref.ay * k];
      const depth = p.ux + p.uy;
      if (p.zapT > 0) items.push({ d: depth, l: 0, draw: () => this.fallen(ref, k, sx, sy, p.zapT, p.facing) });
      else if (!(p.invuln > 0 && game.state === "play" && Math.trunc(game.t * 14) % 2 === 0 && p.hurtT <= 0 && !p.launch))
        items.push({ d: depth, l: 0, draw: () => blit(ref, dest[0], dest[1], k) });
      rects.push([depth, irect(dest[0] + 20, dest[1] + 16, 44, 54), [p.ux, p.uy]]);
    }
    for (const cat of game.nearCats) {
      const [ix, iy] = game.img(cat.x, cat.y);
      const [sx, sy] = toScreen(ix, iy);
      if (!game.onScreen(sx, sy, cam, 100)) continue;
      const [pose, f, d] = cat.spriteKey();
      const ref = this.atlas.get(cat.name, pose, f, d);
      const k = cat.size;
      const dest: [number, number] = [sx - ref.ax * k, sy - ref.ay * k - cat.z * ZPX];
      if (cat.zapT > 0) {
        const zt = cat.zapT;
        const fc = cat.facing;
        items.push({ d: ix + iy, l: 0, draw: () => this.fallen(ref, k, sx, sy, zt, fc) });
      } else items.push({ d: ix + iy, l: 0, draw: () => blit(ref, dest[0], dest[1], k) });
      rects.push([ix + iy, irect(dest[0] + 18, dest[1] + 14, 64, 60), [ix, iy]]);
    }
    for (const pig of game.nearPigs) {
      const [ix, iy] = game.img(pig.x, pig.y);
      const [sx, sy] = toScreen(ix, iy);
      if (!game.onScreen(sx, sy, cam, 100)) continue;
      const [pose, f, d] = pig.spriteKey();
      const ref = this.atlas.get("pig", pose, f, d);
      if (pig.zapT > 0) {
        const zt = pig.zapT;
        const fc = pig.facing;
        items.push({ d: ix + iy, l: 0, draw: () => this.fallen(ref, 1, sx, sy, zt, fc) });
      } else items.push({ d: ix + iy, l: 0, draw: () => blit(ref, sx - ref.ax, sy - ref.ay) });
      rects.push([ix + iy, irect(sx - 40, sy - 50, 80, 60), [ix, iy]]);
    }
    for (const s of game.activeSheep) {
      const [ix, iy] = game.img(s.x, s.y);
      const [sx, sy] = toScreen(ix, iy);
      if (!game.onScreen(sx, sy, cam, 100)) continue;
      const [pose, f, d] = s.spriteKey();
      const ref = this.atlas.get("sheep", pose, f, d);
      const z = s.z;
      items.push({ d: ix + iy, l: 0, draw: () => blit(ref, sx - ref.ax, sy - ref.ay - z * ZPX) });
      rects.push([ix + iy, irect(sx - 40, sy - 56, 80, 64), [ix, iy]]);
    }
    const trough = this.atlas.prop("trough", 0);
    let [x0, x1, y0, y1] = [ox - 80, ox + SW + 80, oy - 80, oy + SH + 80];
    for (const [ix, iy, sx, sy] of game.staticVis("trough"))
      if (x0 < sx && sx < x1 && y0 < sy && sy < y1) items.push({ d: ix + iy - 0.3, l: 0, draw: () => blit(trough, sx - trough.ax, sy - trough.ay) });
    for (const b of game.nearBones) {
      const [ix, iy] = game.img(b.x, b.y);
      const [sx, sy] = toScreen(ix, iy);
      if (!game.onScreen(sx, sy, cam, 60)) continue;
      const k = Math.trunc((game.t * 1.6 + b.ph) * 8) % 8;
      const ref = this.atlas.get("bone", "spin", 0, k);
      const bob = Math.sin(game.t * 3 + b.ph) * 4 - 8;
      items.push({ d: ix + iy, l: 0, draw: () => blit(ref, sx - ref.ax, sy - ref.ay + bob) });
      rects.push([ix + iy, irect(sx - 20, sy - 30, 40, 36), [ix, iy]]);
    }
    const t3 = game.t * 3;
    [x0, x1, y0, y1] = [ox - 60, ox + SW + 60, oy - 20, oy + SH + 60];
    for (const [ix, iy, sx, sy, cell] of game.staticVis("grass"))
      if (x0 < sx && sx < x1 && y0 < sy && sy < y1) {
        const tx = this.grass[Math.trunc(t3 + ccol(cell) * 0.7 + crow(cell)) % 4];
        items.push({ d: ix + iy + 0.65, l: 1, draw: () => P.sprite(tx, sx - 50 - ox, sy - 52 - oy) });
      }
    this.fenceItems(items, cam);
    // props standing in front of a dynamic thing: re-blit only the overlap
    const lv = game.level;
    const screen: IRect = [ox, oy, SW, SH];
    const clips = new Map<string, [IRect, SpriteRef, string, IRect, number]>();
    const doorOpen = game.doorOpen();
    for (const [depth, rect, [ex, ey]] of rects) {
      if (!collide(rect, screen)) continue;
      const bc = Math.floor(ex);
      const br = Math.floor(ey);
      for (const [dc, dr] of FRONT_CELLS) {
        const c = bc + dc;
        const r = br + dr;
        const cell = (((c % N) + N) % N) * N + (((r % N) + N) % N);
        const kv = lv.obstacles.get(cell);
        let key: string;
        let kv2: [string, number];
        let cx: number;
        let cy: number;
        if (kv !== undefined) {
          key = `${c},${r}`;
          kv2 = kv;
          cx = c + 0.5;
          cy = r + 0.5;
        } else if (lv.houseCells.has(cell)) {
          const [hx, hy] = lv.housePos;
          cx = ex + wd(ex, hx);
          cy = ey + wd(ey, hy);
          key = `house,${Math.round(cx)},${Math.round(cy)}`;
          kv2 = ["house", doorOpen ? 1 : 0];
        } else continue;
        if (cx + cy <= depth) continue;
        const ref = this.atlas.prop(kv2[0], kv2[1]);
        const [sx, sy] = toScreen(cx, cy);
        const prect = irect(sx - ref.ax, sy - ref.ay, ref.w, ref.h);
        if (!collide(prect, rect)) continue;
        const cl = clip(prect, rect);
        const old = clips.get(key);
        clips.set(key, [old ? union(old[0], cl) : cl, ref, `${kv2[0]}/${kv2[1]}`, prect, cx + cy]);
      }
    }
    for (const [cl, ref, rkey, prect, depth] of clips.values()) {
      items.push({
        d: depth,
        l: 2,
        draw: () => {
          const st = this.subTexture(ref, rkey, [cl[0] - prect[0], cl[1] - prect[1], cl[2], cl[3]]);
          if (st) P.sprite(st[0], cl[0] + st[1] - ox, cl[1] + st[2] - oy);
        },
      });
    }
    if (doorOpen) {
      const [hx, hy] = game.img(lv.housePos[0], lv.housePos[1]);
      const ref = this.atlas.prop("house", 1);
      const [sx, sy] = toScreen(hx, hy);
      items.push({ d: hx + hy + 0.01, l: 2, draw: () => blit(ref, sx - ref.ax, sy - ref.ay) });
    }
    items.sort((a, b) => a.d - b.d || a.l - b.l);
    return items;
  }

  /** Knocked flat by a fence: sprite tipped over, jittering while the current runs. */
  private fallen(ref: SpriteRef, k: number, sx: number, sy: number, t: number, facing: number): void {
    const [ox, oy] = this.cam;
    const ang = Math.cos(facing - Math.PI / 4) >= 0 ? 80 : -80;
    const a = (ang * Math.PI) / 180;
    const w = ref.w * k;
    const h = ref.h * k;
    const rh = Math.abs(w * Math.sin(a)) + Math.abs(h * Math.cos(a));
    const flash = t > 0.8 && Math.trunc(this.game.t * 30) % 2 === 0;
    const jx = t > 0.7 ? Math.random() * 4 - 2 : 0;
    // rotate about the sprite's centre; the rotated box's bottom sits 22 px under the feet
    const cxs = sx + jx;
    const cys = sy - rh + 22 + rh / 2;
    const s = this.p.sprite(ref.tex, cxs - ox, cys - oy, { rot: -a, scale: k, filters: flash ? [this.zapFilter] : null });
    s.anchor.set(0.5, 0.5);
  }

  private fenceItems(items: Item[], cam: [number, number]): void {
    const game = this.game;
    const [ox, oy] = cam;
    const t = game.t;
    const [x0, x1, y0, y1] = [ox - 100, ox + SW + 100, oy - 60, oy + SH + 100];
    for (const [mx, my, sx, sy, e] of game.staticVis("fence")) {
      if (!(x0 < sx && sx < x1 && y0 < sy && sy < y1)) continue;
      const [kind, x, y] = edgeParts(e);
      const live = 0.5 + 0.5 * Math.sin(t * 9 + x * 3 + y * 5);
      const [tx, minx, miny] = this.fence.get(`${kind}${Math.min(3, Math.trunc(live * 4))}`)!;
      items.push({ d: mx + my, l: 0.5, draw: () => this.p.sprite(tx, sx + minx - ox, sy + miny - oy) });
      if (Math.trunc(t * 7 + x * 13 + y * 7) % 9 === 0) items.push({ d: mx + my + 0.01, l: 0.6, draw: () => this.crackle(mx, my, kind) });
    }
    const [gt, gax, gay] = this.fence.get("gate")!;
    for (const [ix, iy, sx, sy] of game.staticVis("gate"))
      if (x0 < sx && sx < x1 && y0 < sy && sy < y1) items.push({ d: ix + iy, l: 0.5, draw: () => this.p.sprite(gt, sx + gax - ox, sy + gay - oy) });
  }

  private crackle(mx: number, my: number, kind: "v" | "h"): void {
    const [ox, oy] = this.cam;
    const [dx, dy] = kind === "v" ? [0, 0.5] : [0.5, 0];
    const [ax, ay, bx, by] = [mx - dx, my - dy, mx + dx, my + dy];
    const z = Math.trunc(this.game.t * 20) % 2 ? 0.2 : 0.34;
    const [e0x, e0y] = toScreen(ax, ay, z);
    const [e1x, e1y] = toScreen(bx, by, z);
    const g = this.p.gfx([Math.min(e0x, e1x) - ox - 6, Math.min(e0y, e1y) - oy - 6, Math.abs(e1x - e0x) + 12, Math.abs(e1y - e0y) + 12]);
    for (let i = 0; i < 6; i++) {
      const k = i / 5;
      const q = toScreen(ax + (bx - ax) * k, ay + (by - ay) * k, z);
      const px = q[0] - ox + (Math.random() * 4 - 2);
      const py = q[1] - oy + (Math.random() * 6 - 3);
      if (i === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    }
    g.stroke({ width: 2, color: 0xc8ebff, join: "round" });
  }

  private drawScene(cam: [number, number]): void {
    const game = this.game;
    const [ox, oy] = cam;
    const [sdx, sdy] = game.phase.shadow;
    const p = game.puppy;
    if (p.visible) {
      const [sx, sy] = toScreen(p.ux, p.uy);
      if (p.z > 0.02) {
        const k = Math.max(0.5, 1 - p.z);
        const w = Math.trunc(40 * k);
        const h = Math.trunc(20 * k);
        this.p.sprite(this.shadowSmall.tex, sx - ox - 20 * k + sdx, sy - oy - 9 * k + sdy, { scaleX: w / 40, scaleY: h / 20 });
      } else this.p.sprite(this.shadowSmall.tex, sx - ox - 20 + sdx, sy - oy - 9 + sdy);
    }
    const animals: (Cat | Pig | Sheep)[] = [...game.nearCats, ...game.nearPigs, ...game.activeSheep];
    for (const a of animals) {
      const [sx, sy] = game.scr(a.x, a.y);
      if (game.onScreen(sx, sy, cam, 60)) this.p.sprite(this.shadow.tex, sx - ox - 32 + sdx, sy - oy - 15 + sdy);
    }
    for (const b of game.nearBones) {
      const [sx, sy] = game.scr(b.x, b.y);
      if (game.onScreen(sx, sy, cam, 40)) this.p.sprite(this.shadowSmallBone, sx - ox - 16, sy - oy - 8);
    }
    for (const it of this.drawables(cam)) it.draw();
  }

  private drawCones(cam: [number, number], night: boolean): void {
    const game = this.game;
    const [ox, oy] = cam;
    for (const cat of game.active) {
      const pts = cat.cone(game.level);
      if (!pts) continue;
      const [ix, iy] = game.img(cat.x, cat.y);
      const [cx, cy] = toScreen(ix, iy);
      let col: RGB;
      let a: number;
      if (cat.state === "chase" || cat.state === "alert") {
        col = [255, 70, 60];
        a = night ? 52 : 64;
      } else if (cat.awareness > 0.05) {
        const aw = Math.round(cat.awareness * 8) / 8;
        col = [255, Math.trunc(220 - 140 * aw), 60];
        a = Math.trunc(52 + 36 * aw);
      } else [col, a] = night ? [[170, 200, 255], 38] : [[255, 238, 170], 44];
      const bx = cx - ox;
      const by = cy - oy;
      const loc = pts.map(([dx, dy]) => toScreen(dx, dy)).map(([x, y]) => [x + bx, y + by] as [number, number]);
      const xs = loc.map((q) => q[0]);
      const ys = loc.map((q) => q[1]);
      if (Math.min(...xs) > SW || Math.min(...ys) > SH || Math.max(...xs) < 0 || Math.max(...ys) < 0) continue;
      const [x0, y0] = loc[0];
      const near = [loc[0], ...loc.slice(1).map(([x, y]) => [x0 + (x - x0) * 0.5, y0 + (y - y0) * 0.5] as [number, number])];
      const a1 = (a * 0.55) / 255;
      const a2 = (a * 0.5) / 255;
      const both = 1 - (1 - a1) * (1 - a2);
      const c = rgbHex(col);
      const g = this.p.gfx([Math.min(...xs) - 2, Math.min(...ys) - 2, Math.max(...xs) - Math.min(...xs) + 4, Math.max(...ys) - Math.min(...ys) + 4]);
      // the outer band, then the inner fan (pygame overwrote pixels, so the two never blend)
      const band = [...loc.slice(1), ...near.slice(1).reverse()].flat();
      g.poly(band).fill({ color: c, alpha: Math.trunc(a1 * 255) / 255 });
      g.poly(near.flat()).fill({ color: c, alpha: Math.trunc(both * 255) / 255 });
      const edge = rgbHex(col.map((v) => Math.min(255, Math.trunc(v * 0.9 + 25))) as unknown as RGB);
      g.moveTo(loc[1][0], loc[1][1]);
      for (const q of loc.slice(2)) g.lineTo(q[0], q[1]);
      g.stroke({ width: 1, color: edge, alpha: 200 / 255 });
    }
  }

  private drawRings(cam: [number, number]): void {
    const [ox, oy] = cam;
    for (const q of this.game.fx.p) {
      if (q.kind !== "ring") continue;
      const t = 1 - q.life / q.max;
      const r = 20 + t * 150;
      const a = Math.trunc(255 * (1 - t));
      const cx = q.x - ox;
      const cy = q.y - oy + 16;
      const g = this.p.gfx([cx - r - 4, cy - r / 2 - 4, 2 * r + 8, r + 8]);
      g.ellipse(cx, cy, r, r / 2).stroke({ width: Math.max(1, Math.trunc(5 * (1 - t))), color: 0xffffff, alignment: IN });
      if (a > 60) g.ellipse(cx, cy, r * 0.8, (r / 2) * 0.8).stroke({ width: 2, color: 0xfff0b4, alignment: IN });
    }
  }

  private drawEyes(cam: [number, number]): void {
    const game = this.game;
    const [ox, oy] = cam;
    for (const cat of game.active) {
      const [pose, f, d] = cat.spriteKey();
      if (pose === "sleep" || pose === "stunned") continue;
      const [sx, sy] = game.scr(cat.x, cat.y);
      if (!game.onScreen(sx, sy, cam, 40)) continue;
      const rec = this.atlas.frames[`${cat.name}/${pose}/${f}/${d}`];
      const t = this.eyeTex(this.atlas.coatEyes[cat.coat]);
      for (const [ex, ey] of rec?.eyes ?? []) this.p.sprite(t, sx + ex - ox - 4, sy + ey - oy - 4, { blend: "add" });
    }
  }

  private drawCatUi(cam: [number, number]): void {
    const game = this.game;
    const [ox, oy] = cam;
    for (const cat of game.active) {
      const [sx, sy] = game.scr(cat.x, cat.y, 1.0);
      const x = sx - ox;
      const y = sy - oy - 6;
      if (!(-40 < x && x < SW + 40 && -40 < y && y < SH + 40)) continue;
      if (cat.state === "alert") {
        const pop = cat.timer < 0.45 ? Math.min(1, (0.45 - cat.timer) * 8 + 0.4) : 1;
        const b = this.bubbleAlert;
        this.p.sprite(b.tex, x - b.w / 2, y - b.h - 4 * pop);
      } else if (cat.state === "search") {
        const b = this.bubbleQ;
        this.p.sprite(b.tex, x - b.w / 2, y - b.h);
      } else if (cat.state === "stunned") {
        for (let i = 0; i < 3; i++) {
          const a = game.t * 5 + (i * 2 * Math.PI) / 3;
          this.p.sprite(this.fxStar.tex, x + Math.cos(a) * 16 - 7, y + 14 + Math.sin(a) * 6 - 7);
        }
      } else if (cat.awareness > 0.05 && (cat.state === "patrol" || cat.state === "sit" || cat.state === "sleep")) {
        const g = this.p.gfx([x - 16, y - 10, 32, 32]);
        g.circle(x, y + 6, 13).fill(0x281e28);
        g.circle(x, y + 6, 11).fill(0xffffff);
        const col = rgbHex([255, Math.trunc(210 - 150 * cat.awareness), 60]);
        arcStroke(g, x, y + 6, 11 - 2.5, -(Math.PI / 2 + 2 * Math.PI * cat.awareness), -Math.PI / 2, { width: 5, color: col });
        this.blitText("?", 14, [x, y + 6], "center", { color: [90, 70, 90], outline: null });
      }
    }
  }

  // -- HUD --------------------------------------------------------------
  private panelRect(g: Graphics, x: number, y: number, w: number, h: number, r: number, fill: number, fillA: number, border: number, borderA: number, bw: number): void {
    // pygame overwrote the fill with the border pixels; keep the fill inside the border so they don't blend
    g.roundRect(x + bw, y + bw, w - 2 * bw, h - 2 * bw, Math.max(0, r - bw)).fill({ color: fill, alpha: fillA });
    g.roundRect(x, y, w, h, r).stroke({ width: bw, color: border, alpha: borderA, alignment: IN });
  }

  private drawHud(cam: [number, number]): void {
    const game = this.game;
    const P = this.p;
    let g = P.gfx();
    this.panelRect(g, 12, 10, 270, 76, 16, 0x1e182c, 165 / 255, 0xffffff, 40 / 255, 2);
    for (let i = 0; i < Math.max(3, game.lives); i++) {
      const im = i < game.lives ? this.heartFull : this.heartEmpty;
      const k4 = game.lives <= 1 ? Math.trunc(game.t * 8) % 4 : 0;
      const bounce = i === game.lives - 1 && game.lives <= 1 ? 2 * k4 : 0;
      P.sprite(im.tex, 12 + 12 + i * 30, 10 + 8 - bounce);
    }
    const bone = this.atlas.raw("bone/spin/0/1");
    P.sprite(bone.tex, 12 + 10, 10 + 36, { scaleX: 34 / bone.w, scaleY: 28 / bone.h });
    this.blitText(`${game.bonesGot}/${game.bonesTotal}`, 18, [12 + 48, 10 + 50], "midleft");
    this.blitText(String(game.score).padStart(6, "0"), 22, [12 + 256, 10 + 50], "midright", { color: [255, 230, 130] });
    g = P.gfx();
    this.panelRect(g, SW - 248, 10, 236, 76, 16, 0x1e182c, 165 / 255, 0xffffff, 40 / 255, 2);
    P.sprite(this.icons[game.phase.icon].tex, SW - 248 + 10, 10 + 6);
    this.blitText(`Level ${game.levelNum}`, 20, [SW - 248 + 48, 10 + 20], "midleft");
    this.blitText(game.phase.name, 14, [SW - 248 + 48, 10 + 44], "midleft", { color: [220, 210, 240] });
    const p = game.puppy;
    const ready = 1 - p.barkCd / 5.0;
    const cx = SW - 50;
    const cy = 46;
    g = P.gfx([cx - 30, cy - 30, 60, 60]);
    g.circle(cx, cy, 26).fill(0x14101e);
    const col = ready >= 1 ? 0xffd650 : 0x968c78;
    if (ready < 1) arcStroke(g, cx, cy, 24 - 2.5, -(Math.PI / 2 + 2 * Math.PI * ready), -Math.PI / 2, { width: 5, color: col });
    else {
      const pulse = 1 + 0.08 * Math.sin(game.t * 6);
      g.circle(cx, cy, Math.trunc(24 * pulse)).stroke({ width: 4, color: col, alignment: IN });
    }
    P.sprite(this.paw.tex, cx - 11, cy - 13);
    this.blitText("SPACE", 10, [cx, cy + 15], "center", { outline: [0, 0, 0], ow: 1, shadow: false });
    // minimap of the whole (wrapping) garden
    const mm = this.minimap;
    const mx = SW - mm.w - 12;
    const my = SH - mm.h - 12;
    P.sprite(mm.tex, mx, my);
    const mp = this.mmOrigin;
    g = P.gfx();
    const dot = (x: number, y: number, r: number, c: number) => g.circle(Math.trunc(mx + x), Math.trunc(my + y), r).fill(c);
    for (const b of game.nearBones) dot(...mp(b.x, b.y), 2, 0xfffadc);
    for (const pig of game.activePigs) dot(...mp(pig.x, pig.y), 2, 0xffaabe);
    for (const f of game.flocks) dot(...mp(f.cx, f.cy), 3, 0xf5f5f5);
    for (const cat of game.active) dot(...mp(cat.x, cat.y), 2, cat.state === "chase" || cat.state === "alert" ? 0xff3c3c : 0x3c2832);
    const [px, py] = mp(p.x, p.y);
    dot(px, py, 4, 0xffffff);
    dot(px, py, 3, 0xffbe3c);
    // arrow toward home (shortest way round the wrapped garden)
    let [hx, hy] = game.scr(game.level.doorPos[0], game.level.doorPos[1], 0.8);
    hx -= cam[0];
    hy -= cam[1];
    if (!(40 < hx && hx < SW - 40 && 90 < hy && hy < SH - 40) && game.state === "play" && game.arrowT > 0) {
      const cx2 = SW / 2;
      const cy2 = SH / 2;
      const ang = Math.atan2(hy - cy2, hx - cx2);
      const ex = Math.max(60, Math.min(SW - 60, cx2 + Math.cos(ang) * (SW / 2 - 60)));
      const ey = Math.max(110, Math.min(SH - 60, cy2 + Math.sin(ang) * (SH / 2 - 60)));
      const pulse = (1 + 0.12 * Math.sin(game.t * 5)) * Math.min(1, game.arrowT * 4);
      const pts = (
        [
          [0, 22],
          [2.5, 14],
          [Math.PI, 6],
          [-2.5, 14],
        ] as [number, number][]
      ).flatMap(([a, r]) => [ex + Math.cos(ang + a) * r * pulse, ey + Math.sin(ang + a) * r * pulse]);
      const ga = P.gfx([ex - 30, ey - 30, 60, 60]);
      ga.poly(pts).fill(0xffe678);
      ga.poly(pts).stroke({ width: 2, color: 0x462828 });
      const dist = Math.trunc(wdist(p.x, p.y, game.level.doorPos[0], game.level.doorPos[1]));
      this.blitText(`home ${dist}m`, 12, [ex - Math.cos(ang) * 30, ey - Math.sin(ang) * 30]);
    }
  }

  private drawBanner(): void {
    const game = this.game;
    let t: number;
    let a: number;
    if (game.state === "intro") {
      t = Math.min(1, game.stateT / 0.5);
      a = 1;
    } else {
      t = 1;
      a = Math.min(1, game.bannerT / 0.6);
    }
    const ease = 1 - (1 - t) ** 3;
    const y = Math.trunc(SH + 10 - ease * (SH * 0.36 + 10));
    const x = SW / 2 - 220;
    this.bannerFilter.alpha = Math.trunc(255 * a) / 255;
    this.p.beginGroup(1, a < 1 ? [this.bannerFilter] : null);
    const g = this.p.gfx();
    this.panelRect(g, x, y, 440, 104, 22, 0x281c36, 210 / 255, 0xffdc78, 200 / 255, 3);
    this.blitText(`Level ${game.levelNum}`, 38, [x + 220, y + 38], "center", { color: [255, 226, 120] });
    this.blitText(`${game.phase.name}  ·  find your way home!`, 16, [x + 220, y + 80], "center", { color: [235, 228, 255] });
    this.p.endGroup();
  }

  private drawIris(cam: [number, number]): void {
    const p = this.game.puppy;
    const [px, py] = toScreen(p.ux, p.uy, 0.3);
    const r = Math.trunc(this.game.iris ** 1.5 * 1250);
    const g = this.p.gfx();
    if (r <= 0) {
      g.rect(0, 0, SW, SH).fill(0x0e0a16);
      return;
    }
    // everything outside the circle: one thick ring (a hole that pokes out of the screen rect
    // can't be cut from it, so draw the dark part as a ring wide enough to reach every corner)
    const W = 2 * Math.hypot(SW, SH) + 4;
    g.circle(Math.trunc(px - cam[0]), Math.trunc(py - cam[1]), r + W / 2).stroke({ width: W, color: 0x0e0a16 });
  }

  private panel(title: string, lines: string[], h?: number, cx?: number, w = 520, dim = true): IRect {
    h = h ?? 150 + 34 * lines.length;
    cx = cx ?? SW / 2;
    const g = this.p.gfx();
    if (dim) g.rect(0, 0, SW, SH).fill({ color: 0x0a0614, alpha: 120 / 255 });
    const r = irect(cx - Math.trunc(w / 2), SH / 2 - Math.trunc(h / 2), w, h);
    this.panelRect(g, r[0], r[1], w, h, 26, 0x2c203e, 235 / 255, 0xffd678, 1, 3);
    this.blitText(title, w >= 500 ? 44 : 36, [cx, r[1] + 52], "center", { color: [255, 226, 120] });
    lines.forEach((ln, i) => this.blitText(ln, 20, [cx!, r[1] + 112 + i * 34]));
    return r;
  }

  private drawResults(): void {
    const game = this.game;
    const R = game.results!;
    const lines = [`Bones  ${R.bones}`, `Home bonus  +${R.home}`, `Speed bonus  +${R.time}`];
    if (R.nohit) lines.push(`Not caught  +${R.nohit}`);
    if (R.allb) lines.push(`5+ bones  +${R.allb}`);
    const cx = Math.trunc(SW * 0.7);
    const r = this.panel("Home sweet home!", [], 430, cx, 440, false);
    const top = r[1];
    const bottom = r[1] + r[3];
    for (let i = 0; i < 3; i++) {
      const t = game.stateT - 0.3 - i * 0.35;
      const sx = cx + (i - 1) * 84;
      const sy = top + 124 - (i === 1 ? 12 : 0);
      this.p.sprite(this.starDim.tex, sx - 27, sy - 27);
      if (i < R.stars && t > 0) {
        const k = Math.min(1, t * 5);
        const sz = Math.trunc(54 * (1 + 0.5 * Math.sin(k * Math.PI)) * k) || 1;
        this.p.sprite(this.starBig.tex, sx - Math.trunc(sz / 2), sy - Math.trunc(sz / 2), { scale: sz / 54 });
      }
    }
    lines.forEach((ln, i) => {
      if (game.stateT > 0.9 + i * 0.15) this.blitText(ln, 19, [cx, top + 186 + i * 30]);
    });
    this.blitText(`Score  ${game.score}`, 26, [cx, bottom - 74], "center", { color: [255, 230, 130] });
    if (R.extraLife) this.blitText("3 stars: +1 heart!", 16, [cx, bottom - 46], "center", { color: [255, 150, 170] });
    if (game.stateT > 1.2 && Math.trunc(game.t * 2) % 2 === 0)
      this.blitText(this.touch ? "Tap or press Enter for the next garden" : "Press Enter for the next garden", 16, [cx, bottom - 20], "center", { color: [210, 200, 240] });
  }

  private drawGameover(): void {
    const game = this.game;
    const r = this.panel(game.deathMsg, [`You reached level ${game.levelNum}`, `Score  ${game.score}`, `Best  ${game.best}`, ""]);
    if (game.stateT > 1.5 && Math.trunc(game.t * 2) % 2 === 0)
      this.blitText(this.touch ? "Tap or press Enter" : "Press Enter", 18, [SW / 2, r[1] + r[3] - 34], "center", { color: [210, 200, 240] });
  }

  /** set by main.ts when the device has a touch screen */
  touch = false;

  private drawTitle(): void {
    const game = this.game;
    const P = this.p;
    const g = P.gfx();
    g.rect(0, 0, SW, SH).fill({ color: 0x140c28, alpha: 70 / 255 });
    const title = "Puppy Finds Home";
    const cols: RGB[] = [
      [255, 214, 90],
      [255, 170, 120],
      [255, 140, 160],
      [180, 200, 255],
    ];
    const widths = [...title].map((ch) => this.text.render(ch, 64, { color: cols[0], ow: 4 }).w - 8);
    let x = SW / 2 - Math.floor(widths.reduce((a, b) => a + b, 0) / 2);
    [...title].forEach((ch, i) => {
      const y = 120 + Math.sin(game.t * 3 + i * 0.45) * 8;
      const im = this.text.render(ch, 64, { color: cols[i % 4], ow: 4 });
      P.sprite(im.tex, x - 4, y - im.h / 2);
      x += widths[i];
    });
    this.blitText("a little puppy, a big garden, and far too many cats", 18, [SW / 2, 178], "center", { color: [240, 236, 255] });
    const ref = this.atlas.raw(`puppy/idle/${Math.trunc(game.t * 3) % 8}/1`);
    const px = 150;
    P.sprite(this.bigShadow.tex, px - 60, SH - 176);
    P.sprite(ref.tex, px - ref.w, SH - 312, { scale: 2 });
    if (Math.trunc(game.t * 1.6) % 2 === 0)
      this.blitText(this.touch ? "Tap or press Enter to play" : "Press Enter to play", 26, [SW / 2, SH - 104], "center", { color: [255, 240, 160] });
    this.blitText(
      this.touch
        ? "Pad moves · Bark stuns cats · Jump (bounce off pigs!) · never land in a trough · II pauses"
        : "Arrows/WASD move · Space bark · Shift jump (bounce off pigs!) · never land in a trough · P pause · M sound",
      15,
      [SW / 2, SH - 62],
      "center",
      { color: [230, 224, 250] },
    );
    if (game.best) this.blitText(`Best ${game.best}`, 16, [SW - 80, 24], "center", { color: [255, 230, 140] });
  }
}

// keep these types referenced for readers of the drawing code
export type { Puppy, Pig, Sheep, Cat };
