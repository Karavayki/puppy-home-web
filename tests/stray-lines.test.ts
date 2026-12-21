/**
 * Regression: PixiJS starts the next path at a stale "last point" after fill()/stroke(),
 * so a bare arc() drew a straight line from somewhere else on screen to the arc's start
 * (An's "ugly across-screen lines"). arcStroke() moves to the arc's start first.
 */
import { Graphics } from "pixi.js";
import { describe, expect, it } from "vitest";
import { arcStroke } from "../src/render/renderer";

function strayAfter(draw: (g: Graphics) => void) {
  const g = new Graphics();
  // earlier shapes in the same Graphics, far away on screen
  g.circle(900, 600, 10).fill(0xff0000);
  g.poly([20, 20, 60, 20, 40, 50]).stroke({ width: 2, color: 0x00ff00 });
  draw(g);
  return g;
}

describe("no stray lines from arcs", () => {
  it("a bare arc() after other shapes really does draw a long stray line (the bug)", () => {
    const bare = new Graphics();
    bare.circle(900, 600, 10).fill(0xff0000);
    bare.arc(100, 100, 20, -Math.PI, -Math.PI / 2).stroke({ width: 5, color: 0xffaa00 });
    const b = bare.getLocalBounds();
    // the arc alone is ~45px wide; with the stray segment it spans the screen
    expect(b.maxX - b.minX).toBeGreaterThan(300);
  });

  it("arcStroke keeps each arc inside its own box, after any earlier shapes", () => {
    for (const [a0, a1] of [
      [-Math.PI, -Math.PI / 2],
      [-(Math.PI / 2 + 0.3), -Math.PI / 2],
      [-(Math.PI / 2 + 2 * Math.PI * 0.99), -Math.PI / 2],
    ]) {
      const g = strayAfter((g) => arcStroke(g, 300, 200, 20, a0, a1, { width: 5, color: 0xffaa00 }));
      const only = new Graphics();
      arcStroke(only, 300, 200, 20, a0, a1, { width: 5, color: 0xffaa00 });
      const ob = only.getLocalBounds();
      expect(ob.minX).toBeGreaterThan(300 - 30);
      expect(ob.maxX).toBeLessThan(300 + 30);
      expect(ob.minY).toBeGreaterThan(200 - 30);
      expect(ob.maxY).toBeLessThan(200 + 30);
      // and the combined graphics is just the union of the three shapes (no extra span)
      const base = strayAfter(() => {}).getLocalBounds();
      const b = g.getLocalBounds();
      expect(b.minX).toBeCloseTo(Math.min(base.minX, ob.minX), 3);
      expect(b.minY).toBeCloseTo(Math.min(base.minY, ob.minY), 3);
      expect(b.maxX).toBeCloseTo(Math.max(base.maxX, ob.maxX), 3);
      expect(b.maxY).toBeCloseTo(Math.max(base.maxY, ob.maxY), 3);
    }
  });

  it("no plain .arc( call is left in the renderer without a moveTo first", async () => {
    const fs = await import("node:fs");
    const src = fs.readFileSync("src/render/renderer.ts", "utf8");
    const bare: string[] = [];
    for (const m of src.matchAll(/\.arc\(/g)) {
      const before = src.slice(Math.max(0, m.index - 120), m.index);
      if (!/moveTo\([^;]*$/.test(before)) bare.push(src.slice(m.index, m.index + 40));
    }
    expect(bare).toEqual([]);
  });
});
