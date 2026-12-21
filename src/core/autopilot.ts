/** A bot that plays the game: used for the title-screen demo and for playtesting (from pup/autopilot.py). */
import type { Game } from "./game";
import { type Cell, N, ccol, cellOf, cid, crow, findPath, mod, wd, wdist } from "./world";

export class Autopilot {
  skill: number;
  path: Cell[] = [];
  replan = 0;
  wantJump = false;

  constructor(skill = 1.0) {
    this.skill = skill;
  }

  dangerMap(game: Game): Map<Cell, number> {
    const cost = new Map<Cell, number>();
    for (const cat of game.active) {
      if (cat.state === "stunned") continue;
      const chasing = cat.state === "chase" || cat.state === "alert";
      const reach = cat.state === "sleep" ? 2 : Math.floor(cat.view) + 1;
      const here = cellOf(cat.x, cat.y);
      const cc = ccol(here);
      const cr = crow(here);
      for (let dc = -reach; dc <= reach; dc++) {
        for (let dr = -reach; dr <= reach; dr++) {
          const c = mod(cc + dc, N);
          const r = mod(cr + dr, N);
          const dx = wd(cat.x, c + 0.5);
          const dy = wd(cat.y, r + 0.5);
          const d = Math.hypot(dx, dy);
          let w: number;
          if (cat.state === "sleep") {
            w = d < 1.3 ? 6 : 0;
          } else {
            const diff = Math.abs(mod(Math.atan2(dy, dx) - cat.facing + Math.PI, 2 * Math.PI) - Math.PI);
            const inCone = d < cat.view && diff < cat.fov * 1.2;
            w = (inCone ? 14 : 0) + (d < 1.2 ? 30 : 0) + (chasing && d < 2.5 ? 25 : 0);
          }
          if (w) {
            const k = c * N + r;
            cost.set(k, (cost.get(k) ?? 0) + w * this.skill);
          }
        }
      }
    }
    return cost;
  }

  /** Returns a world-space move vector and whether to bark. */
  control(game: Game, dt: number): [[number, number], boolean] {
    const p = game.puppy;
    const lvl = game.level;
    const here = cellOf(p.x, p.y);
    this.replan -= dt;
    const bark = game.active.some((c) => (c.state === "chase" || c.state === "alert") && c.distTo(p) < 1.6) && p.barkCd <= 0;
    if (this.replan <= 0 || !this.path.length) {
      this.replan = 0.45;
      const cost = this.dangerMap(game);
      const pathCost = (path: Cell[]) => path.length + path.reduce((s, c) => s + (cost.get(c) ?? 0), 0);
      const far = wdist(p.x, p.y, lvl.doorPos[0], lvl.doorPos[1]) > 22;
      let door = far ? null : findPath(lvl.blockedWise, here, lvl.doorCell, cost, 3000);
      if (door === null) {
        // far away: head for a waypoint along the shortest wrapped way home
        const dx = wd(p.x, lvl.doorPos[0]);
        const dy = wd(p.y, lvl.doorPos[1]);
        const d = Math.hypot(dx, dy) || 1.0;
        for (const k of [14, 11, 8, 5]) {
          const wc = cid(Math.floor(p.x + (dx / d) * k), Math.floor(p.y + (dy / d) * k));
          if (lvl.walkable.has(wc) && !lvl.blockedWise.has(wc)) {
            door = findPath(lvl.blockedWise, here, wc, cost, 900);
            if (door) break;
          }
        }
      }
      let best: [number, Cell[]] | null = null;
      const near = [...game.bones]
        .sort((a, b) => wdist(p.x, p.y, a.x, a.y) - wdist(p.x, p.y, b.x, b.y))
        .slice(0, 3);
      for (const b of near) {
        if (wdist(p.x, p.y, b.x, b.y) > 12) continue;
        const path = findPath(lvl.blockedWise, here, b.cell, cost, 1500);
        if (path === null) continue;
        const c = pathCost(path);
        if (best === null || c < best[0]) best = [c, path];
      }
      const wantBones = game.bonesGot < 5;
      if (best !== null && (best[0] < 14 || (wantBones && best[0] < 30))) this.path = best[1];
      else if (door !== null) this.path = door;
      else this.path = [];
    }
    if (this.path.length > 1 && this.path[0] === here) this.path.shift();
    let tx: number;
    let ty: number;
    if (here === lvl.doorCell || !this.path.length) {
      [tx, ty] = here === lvl.doorCell ? lvl.doorPos : [ccol(here) + 0.5, crow(here) + 0.5];
    } else {
      tx = ccol(this.path[0]) + 0.5;
      ty = crow(this.path[0]) + 0.5;
      if (wdist(p.x, p.y, tx, ty) < 0.18) {
        this.path.shift();
        if (this.path.length) {
          tx = ccol(this.path[0]) + 0.5;
          ty = crow(this.path[0]) + 0.5;
        }
      }
    }
    const dx = wd(p.x, tx);
    const dy = wd(p.y, ty);
    // jump fences that lie on the way to the next cell
    this.wantJump = false;
    const nxt = cellOf(tx, ty);
    if (nxt !== here && lvl.fenceBetween(here, nxt) !== null && Math.hypot(dx, dy) < 0.85) this.wantJump = true;
    if (Math.hypot(dx, dy) < 0.05) return [[0, 0], bark];
    return [[dx, dy], bark];
  }
}
