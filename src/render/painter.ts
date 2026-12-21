/**
 * A small immediate-mode layer over PixiJS, so the draw code can mirror pygame's
 * "blit this here, now draw that" style. Every frame the root container is rebuilt
 * from pooled sprites and graphics in draw order; PixiJS then batches them on the GPU.
 */
import { type BLEND_MODES, Container, type Filter, Graphics, Sprite, type Texture } from "pixi.js";

export interface SpriteOpts {
  alpha?: number;
  blend?: BLEND_MODES;
  tint?: number;
  scale?: number;
  scaleX?: number;
  scaleY?: number;
  /** rotation in radians about the sprite centre; x, y are then the centre */
  rot?: number;
  filters?: Filter[] | null;
}

export class Painter {
  readonly root = new Container();
  private sprites: Sprite[] = [];
  private graphics: Graphics[] = [];
  private nSprites = 0;
  private nGraphics = 0;
  private group: Container | null = null;
  private groups: Container[] = [];
  private nGroups = 0;

  begin(): void {
    this.root.removeChildren();
    for (const c of this.groups) c.removeChildren();
    this.nSprites = 0;
    this.nGraphics = 0;
    this.nGroups = 0;
    this.group = null;
  }

  private target(): Container {
    return this.group ?? this.root;
  }

  /** Draw a texture with its top-left at (x, y), pygame-style. Positions are truncated to whole pixels. */
  sprite(tex: Texture, x: number, y: number, o?: SpriteOpts): Sprite {
    let s = this.sprites[this.nSprites];
    if (!s) this.sprites.push((s = new Sprite()));
    this.nSprites++;
    s.texture = tex;
    s.alpha = o?.alpha ?? 1;
    s.blendMode = o?.blend ?? "normal";
    s.tint = o?.tint ?? 0xffffff;
    const sx = o?.scaleX ?? o?.scale ?? 1;
    const sy = o?.scaleY ?? o?.scale ?? 1;
    s.scale.set(sx, sy);
    if (o?.rot !== undefined) {
      s.anchor.set(0.5, 0.5);
      s.rotation = o.rot;
      s.position.set(x, y);
    } else {
      s.anchor.set(0, 0);
      s.rotation = 0;
      s.position.set(Math.trunc(x), Math.trunc(y));
    }
    s.filters = o?.filters ?? null;
    this.target().addChild(s);
    return s;
  }

  /** A cleared Graphics placed at the current point of the draw order. */
  gfx(): Graphics {
    let g = this.graphics[this.nGraphics];
    if (!g) this.graphics.push((g = new Graphics()));
    this.nGraphics++;
    g.clear();
    g.alpha = 1;
    g.blendMode = "normal";
    g.position.set(0, 0);
    this.target().addChild(g);
    return g;
  }

  /** Start a group that is drawn with one alpha / filter as a whole (pygame surface.set_alpha). */
  beginGroup(alpha = 1, filters: Filter[] | null = null): Container {
    let c = this.groups[this.nGroups];
    if (!c) this.groups.push((c = new Container()));
    this.nGroups++;
    c.alpha = alpha;
    c.filters = filters;
    this.root.addChild(c);
    this.group = c;
    return c;
  }

  endGroup(): void {
    this.group = null;
  }

  stats(): { sprites: number; graphics: number } {
    return { sprites: this.nSprites, graphics: this.nGraphics };
  }
}
