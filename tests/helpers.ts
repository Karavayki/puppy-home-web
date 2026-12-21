import { Game } from "../src/core/game";
import { N, cellOf, ccol, cid, crow, mod } from "../src/core/world";

export const DT = 1 / 60;

/** A level-2 game with a big empty area around the puppy (port of fresh() in test_mechanics.py). */
export function fresh(seed = 4) {
  const game = new Game(seed);
  game.startLevel(2);
  game.state = "play";
  game.iris = 1;
  const lv = game.level;
  const p = game.puppy;
  p.invuln = 0;
  const here = cellOf(p.x, p.y);
  for (let dx = -14; dx <= 14; dx++)
    for (let dy = -14; dy <= 14; dy++) {
      const c = cid(ccol(here) + dx, crow(here) + dy);
      lv.blocked.delete(c);
      lv.blockedWise.delete(c);
      lv.obstacles.delete(c);
      lv.troughSet.delete(c);
      lv.walkable.add(c);
    }
  lv.fences.clear();
  lv.gates.clear();
  lv.troughs = lv.troughs.filter((t) => lv.troughSet.has(t));
  for (const c of game.cats) {
    c.x = mod(p.x + N / 2, N);
    c.y = mod(p.y + N / 2, N);
  }
  for (const g of game.pigs) {
    g.x = mod(p.x + N / 2, N);
    g.y = mod(p.y + N / 2 + 3, N);
  }
  for (const s of game.sheep) {
    s.x = mod(s.x + N / 2, N);
    s.y = mod(s.y + N / 2, N);
  }
  game.bones.length = 0;
  return { game, lv, p };
}

/** Run the real world update with a held direction. */
export function step(game: Game, n: number, move: [number, number] = [1, 0], jumpAt?: number) {
  const keys = new Set<string>();
  game.moveOverride = () => move;
  for (let i = 0; i < n; i++) {
    if (jumpAt !== undefined && i === jumpAt) game.puppy.tryJump();
    game.updateWorld(DT, keys);
  }
}
