/** Level generation fuzz: many seeds x levels must all produce playable gardens (port of tests/test_levels.py). */
import { describe, expect, it } from "vitest";
import { PHASES } from "../src/core/config";
import { Rng } from "../src/core/rng";
import { Level, N, bfsDist, edgeParts, neighbors4 } from "../src/core/world";

export function levelErrors(lv: Level): string[] {
  const errs: string[] = [];
  const d = bfsDist(lv.blocked, lv.start);
  if (d[lv.doorCell] < 0) errs.push("door unreachable");
  if (bfsDist(lv.blockedWise, lv.start)[lv.doorCell] < 0) errs.push("door unreachable without walking through a trough");
  const dd = bfsDist(lv.blocked, lv.doorCell);
  let max = 0;
  for (const v of dd) max = Math.max(max, v);
  if (dd[lv.start] !== max) errs.push("start not farthest from home");
  if (lv.bones.some((b) => lv.blocked.has(b) || d[b] < 0)) errs.push("unreachable or blocked bone");
  if (lv.troughs.some((t) => lv.blocked.has(t))) errs.push("trough on an obstacle");
  for (const t of lv.troughs) if (!neighbors4(t).some((n) => d[n] >= 0)) errs.push("trough pigs can't reach");
  if ([...lv.catSpawns, ...lv.pigSpawns].some((c) => lv.blocked.has(c))) errs.push("animal spawned in an obstacle");
  for (const [, members] of lv.flocks)
    if (members.length < 5 || members.length > 10 || members.some((m) => lv.blocked.has(m))) errs.push("bad flock");
  for (const e of lv.fences) {
    const [k, x, y] = edgeParts(e);
    if (!(x >= 0 && x < N && y >= 0 && y < N) || (k !== "v" && k !== "h")) errs.push(`bad fence edge ${e}`);
  }
  if (lv.troughSet.has(lv.start) || lv.troughSet.has(lv.doorCell)) errs.push("trough on start/door");
  // extra checks for the port: every set agrees with the others
  if (lv.walkable.has(lv.start) === false) errs.push("start not walkable");
  if (lv.bones.length < 20) errs.push("too few bones");
  if (lv.troughs.length < 2) errs.push("too few troughs");
  if (lv.catSpawns.length < 100) errs.push("too few cats");
  return errs;
}

const SEEDS = Number(process.env.LEVEL_SEEDS ?? 12);
const LEVELS = 8;

describe("level generation fuzz", () => {
  for (let seed = 0; seed < SEEDS; seed++) {
    it(`seed ${seed}: levels 1-${LEVELS} are all playable`, () => {
      for (let L = 1; L <= LEVELS; L++) {
        const lv = new Level(L, PHASES[(L - 1) % PHASES.length], new Rng(seed * 1000 + L));
        expect(levelErrors(lv), `seed ${seed} L${L}`).toEqual([]);
      }
    });
  }
});
