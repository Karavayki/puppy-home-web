/** The baked sprite atlas (pup/gfx.py SpriteBank): raw textures plus a colour-graded copy per time of day. */
import { ColorMatrixFilter, Rectangle, RenderTexture, Sprite, Texture, type Renderer } from "pixi.js";
import type { RGB } from "../core/config";
import { type RGBA, gradePixels, makeCanvas } from "./canvas";

export interface FrameRec {
  p: number;
  x: number;
  y: number;
  w: number;
  h: number;
  ox: number;
  oy: number;
  sw: number;
  sh: number;
  ax: number;
  ay: number;
  eyes?: [number, number][];
}

interface AtlasJson {
  pages: { file: string; w: number; h: number }[];
  frames: Record<string, FrameRec>;
  coat_eyes: RGB[];
}

export interface SpriteRef {
  tex: Texture;
  ax: number;
  ay: number;
  w: number;
  h: number;
}

export function gradeParams(grade: readonly number[]) {
  const identity = grade.every((g) => Math.abs(g - 1) < 0.02);
  const mul: RGBA = [
    Math.min(255, Math.trunc(255 * grade[0])),
    Math.min(255, Math.trunc(255 * grade[1])),
    Math.min(255, Math.trunc(255 * grade[2])),
    255,
  ];
  const add: RGB = [0, 1, 2].map((i) => Math.floor(Math.max(0, Math.trunc(255 * (grade[i] - 1))) / 3)) as unknown as RGB;
  const boost = grade.some((g) => g > 1);
  return { identity, mul, add, boost };
}

export class Atlas {
  frames: Record<string, FrameRec> = {};
  coatEyes: RGB[] = [];
  private pageImages: HTMLImageElement[] = [];
  private rawPages: Texture[] = [];
  private gradedPages: Texture[] = [];
  private rawCache = new Map<string, Texture>();
  private gradedCache = new Map<string, Texture>();
  private gradeKey = "";
  private renderer!: Renderer;

  async load(base: string, renderer: Renderer): Promise<void> {
    this.renderer = renderer;
    const json: AtlasJson = await (await fetch(`${base}atlas.json`)).json();
    this.frames = json.frames;
    this.coatEyes = json.coat_eyes;
    this.pageImages = await Promise.all(
      json.pages.map(
        (pg) =>
          new Promise<HTMLImageElement>((res, rej) => {
            const im = new Image();
            im.onload = () => res(im);
            im.onerror = () => rej(new Error(`could not load ${pg.file}`));
            im.src = `${base}${pg.file}`;
          }),
      ),
    );
    this.rawPages = this.pageImages.map((im) => Texture.from(im));
    this.gradedPages = this.rawPages;
  }

  private sub(page: Texture, f: FrameRec): Texture {
    return new Texture({
      source: page.source,
      frame: new Rectangle(f.x, f.y, f.w, f.h),
      orig: new Rectangle(0, 0, f.sw, f.sh),
      trim: new Rectangle(f.ox, f.oy, f.w, f.h),
    });
  }

  rec(key: string): FrameRec {
    const f = this.frames[key];
    if (!f) throw new Error(`no sprite ${key}`);
    return f;
  }

  raw(key: string): SpriteRef {
    const f = this.rec(key);
    let t = this.rawCache.get(key);
    if (!t) this.rawCache.set(key, (t = this.sub(this.rawPages[f.p], f)));
    return { tex: t, ax: f.ax, ay: f.ay, w: f.sw, h: f.sh };
  }

  /** Colour-grade every page on the GPU for the current time of day (pygame graded each sprite lazily). */
  setGrade(grade: readonly number[]): void {
    const key = grade.map((g) => g.toFixed(3)).join(",");
    if (key === this.gradeKey) return;
    this.gradeKey = key;
    for (const t of this.gradedCache.values()) t.destroy(false);
    this.gradedCache.clear();
    if (this.gradedPages !== this.rawPages) for (const t of this.gradedPages) t.destroy(true);
    const { identity, mul, add, boost } = gradeParams(grade);
    if (identity) {
      this.gradedPages = this.rawPages;
      return;
    }
    const filter = new ColorMatrixFilter();
    const m = [
      mul[0] / 255, 0, 0, 0, boost ? add[0] / 255 : 0,
      0, mul[1] / 255, 0, 0, boost ? add[1] / 255 : 0,
      0, 0, mul[2] / 255, 0, boost ? add[2] / 255 : 0,
      0, 0, 0, 1, 0,
    ];
    filter.matrix = m as unknown as typeof filter.matrix;
    this.gradedPages = this.rawPages.map((page) => {
      const rt = RenderTexture.create({ width: page.width, height: page.height });
      const s = new Sprite(page);
      s.filters = [filter];
      this.renderer.render({ container: s, target: rt, clear: true });
      s.destroy();
      return rt;
    });
    filter.destroy();
  }

  get(name: string, pose: string, frame: number, d: number): SpriteRef {
    const key = `${name}/${pose}/${frame}/${d}`;
    const f = this.rec(key);
    let t = this.gradedCache.get(key);
    if (!t) this.gradedCache.set(key, (t = this.sub(this.gradedPages[f.p], f)));
    return { tex: t, ax: f.ax, ay: f.ay, w: f.sw, h: f.sh };
  }

  prop(name: string, variant: number): SpriteRef {
    return this.get(name, "static", variant, 0);
  }

  /** A full-size sprite on a canvas (for the ground painter), graded with pygame's exact maths. */
  canvas(key: string, grade?: readonly number[]): HTMLCanvasElement {
    const f = this.rec(key);
    const c = makeCanvas(f.sw, f.sh);
    const g = c.getContext("2d", { willReadFrequently: true })!;
    g.drawImage(this.pageImages[f.p], f.x, f.y, f.w, f.h, f.ox, f.oy, f.w, f.h);
    if (grade) {
      const { identity, mul, add, boost } = gradeParams(grade);
      if (!identity) {
        const img = g.getImageData(0, 0, c.width, c.height);
        gradePixels(img.data, mul, boost ? add : undefined);
        g.putImageData(img, 0, 0);
      }
    }
    return c;
  }
}
