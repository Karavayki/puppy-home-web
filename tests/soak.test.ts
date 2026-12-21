/**
 * Soak / invariant test: plays the real game loop headless on many seeds and levels (port of tests/test_soak.py).
 *
 * Per frame it checks invariants (positions wrapped into the world, nobody standing
 * inside an obstacle, sane numbers) and it walks every game state: title demo, intro,
 * play, pause, home/results, next level, game over. Drawing is checked in the browser
 * by the Playwright tests in e2e/.
 *
 *   npm test                     3 seeds x levels 1-6, 60 s each
 *   SOAK=long npm run test:soak  6 seeds x levels 1-8, 120 s each
 */
import { describe, expect, it } from "vitest";
import { Game } from "../src/core/game";
import { N, bfsDist, cellOf } from "../src/core/world";
import { DT } from "./helpers";

const LONG = process.env.SOAK === "long";
const SEEDS = LONG ? 6 : 3;
const LEVELS = LONG ? 8 : 6;
const SECONDS = LONG ? 120 : 60;

const finite = (...v: number[]) => v.every((x) => Number.isFinite(x));

function checkWorld(game: Game, where: string, fails: string[]) {
  const lv = game.level;
  const p = game.puppy;
  if (!(p.x >= 0 && p.x < N && p.y >= 0 && p.y < N && finite(p.x, p.y, p.ux, p.uy, p.vx, p.vy)))
    fails.push(`${where}: puppy position out of range ${p.x},${p.y}`);
  if (p.jumpT <= 0 && !p.launch && lv.blocked.has(cellOf(p.x, p.y)) && game.state === "play")
    fails.push(`${where}: puppy standing inside an obstacle`);
  for (const c of game.active) {
    if (!(c.x >= 0 && c.x < N && c.y >= 0 && c.y < N && finite(c.x, c.y))) fails.push(`${where}: cat out of range ${c.x},${c.y} ${c.state}`);
    if (!c.launch && c.jumpT <= 0 && lv.blocked.has(cellOf(c.x, c.y)))
      fails.push(`${where}: cat inside an obstacle (${c.state})`);
  }
  for (const g of game.activePigs) {
    if (!(g.x >= 0 && g.x < N && g.y >= 0 && g.y < N)) fails.push(`${where}: pig out of range`);
    if (lv.blocked.has(cellOf(g.x, g.y))) fails.push(`${where}: pig inside an obstacle`);
  }
  for (const s of game.activeSheep)
    if (!(s.x >= 0 && s.x < N && s.y >= 0 && s.y < N && finite(s.x, s.y))) fails.push(`${where}: sheep out of range`);
  if (game.lives < 0 || game.score < 0) fails.push(`${where}: lives/score negative`);
  if (game.fx.p.length > 420) fails.push(`${where}: particle cap broken`);
  if (!finite(game.cam[0], game.cam[1])) fails.push(`${where}: camera not finite`);
}

function checkLevel(game: Game, where: string, fails: string[]) {
  const lv = game.level;
  if (bfsDist(lv.blocked, lv.start)[lv.doorCell] < 0) fails.push(`${where}: house door unreachable from start`);
  const dd = bfsDist(lv.blocked, lv.doorCell);
  let max = 0;
  for (const v of dd) max = Math.max(max, v);
  if (dd[lv.start] !== max) fails.push(`${where}: start is not the farthest cell from home`);
  if (lv.blocked.has(lv.start) || lv.troughSet.has(lv.start)) fails.push(`${where}: start cell is blocked`);
  for (const b of game.bones) if (lv.blocked.has(b.cell)) fails.push(`${where}: bone inside an obstacle`);
}

function run(seed: number, level: number) {
  const fails: string[] = [];
  const game = new Game(seed);
  const keys = new Set<string>();
  const where = `seed ${seed} L${level}`;
  for (let i = 0; i < 120; i++) game.update(DT, keys); // title demo runs on its own
  game.startLevel(level);
  checkLevel(game, where, fails);
  game.state = "play";
  game.autoplay = true;
  game.iris = 1;
  const frames = Math.floor(SECONDS / DT);
  for (let i = 0; i < frames; i++) {
    game.update(DT, keys);
    if (game.state === "play") checkWorld(game, `${where} t=${(i * DT).toFixed(1)}`, fails);
    if ((game.state as string) === "results" || (game.state as string) === "gameover" || fails.length > 5) break;
  }
  if (game.state === "play") {
    game.handleKey("KeyP");
    expect(game.state).toBe("paused");
    game.update(DT, keys);
    game.handleKey("KeyP");
    expect(game.state).toBe("play");
  }
  return { fails, game };
}

function runStates(seed: number) {
  const fails: string[] = [];
  const game = new Game(seed);
  const keys = new Set<string>();
  const frames = (n: number) => {
    for (let i = 0; i < n; i++) game.update(DT, keys);
  };
  frames(60);
  game.handleKey("Enter");
  if (game.state !== "intro") fails.push(`Enter on title did not start the intro (${game.state})`);
  frames(150);
  if (game.state !== "play") fails.push(`intro did not lead to play (${game.state})`);
  const p = game.puppy;
  const [dx, dy] = game.level.doorPos;
  p.shift((((dx - p.x + N / 2) % N) + N) % N - N / 2, (((dy - p.y + N / 2) % N) + N) % N - N / 2);
  frames(5);
  if (game.state !== "home" && game.state !== "results") fails.push(`reaching the door did not trigger home (${game.state})`);
  frames(300);
  if (game.state !== "results") fails.push(`home did not lead to results (${game.state})`);
  game.handleKey("Enter");
  if (game.state !== "intro" || game.levelNum !== 2) fails.push(`results -> next level failed (${game.state}, ${game.levelNum})`);
  frames(150);
  game.lives = 1;
  game.puppy.invuln = 0;
  game.caught(game.cats[0]);
  if (game.state !== "gameover") fails.push(`losing the last life did not end the game (${game.state})`);
  frames(120);
  game.handleKey("Enter");
  if (game.state !== "title") fails.push(`Enter on game over did not return to the title (${game.state})`);
  frames(30);
  return fails;
}

describe("soak", () => {
  for (let s = 0; s < SEEDS; s++) {
    const seed = 100 + s;
    it(`seed ${seed}: every screen works`, () => {
      expect(runStates(seed)).toEqual([]);
    });
    for (let level = 1; level <= LEVELS; level++) {
      it(`seed ${seed} level ${level}: autopilot plays ${SECONDS}s without breaking invariants`, () => {
        const { fails } = run(seed, level);
        expect(fails).toEqual([]);
      });
    }
  }
  it("the autopilot gets home on early levels", () => {
    let wins = 0;
    for (let s = 0; s < 4; s++) {
      const g = new Game(500 + s);
      g.startLevel(1);
      g.state = "play";
      g.autoplay = true;
      g.iris = 1;
      for (let i = 0; i < 60 * 150 && g.state === "play"; i++) g.update(DT, new Set());
      if ((g.state as string) === "home" || (g.state as string) === "results") wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(1);
  });
});
