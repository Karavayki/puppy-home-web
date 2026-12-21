/** Scripted checks of game mechanics: a port of tests/test_mechanics.py (all 40 checks) plus a few more. */
import { describe, expect, it } from "vitest";
import { Puppy, type Cat } from "../src/core/actors";
import { Game } from "../src/core/game";
import { N, bfsDist, cellOf, ccol, cid, crow, edgeKey, mod, wdist } from "../src/core/world";
import { DT, fresh, step } from "./helpers";

describe("1. plain jump", () => {
  it("lasts ~1.1 s and peaks ~1.0", () => {
    const { lv, p } = fresh();
    p.tryJump();
    const zs: number[] = [];
    let t = 0;
    while (p.jumpT > 0 || t === 0) {
      p.update(DT, [0, 0], lv);
      zs.push(p.z);
      t++;
    }
    expect(Math.abs(t * DT - 1.1)).toBeLessThan(0.05);
    expect(Math.abs(Math.max(...zs) - 1.0)).toBeLessThan(0.05);
  });
});

describe("2. fences", () => {
  it("a running jump clears the fence", () => {
    const { game, lv, p } = fresh();
    const c = cellOf(p.x, p.y);
    lv.fences.add(edgeKey("v", ccol(c) + 2, crow(c))); // wire across the x-edge two cells ahead
    p.x = ccol(c) + 0.5;
    p.y = crow(c) + 0.5;
    p.ux = p.x;
    p.uy = p.y;
    const x0 = p.ux;
    step(game, 150, [1, 0], 12);
    expect(p.ux - x0).toBeGreaterThan(2.6);
    expect(p.zapT).toBeLessThanOrEqual(0);
    expect(game.log.some((e) => e[1] === "zap")).toBe(false);
  });
  it("walking into the fence zaps", () => {
    const { game, lv, p } = fresh();
    const c = cellOf(p.x, p.y);
    lv.fences.add(edgeKey("v", ccol(c) + 2, crow(c)));
    p.x = ccol(c) + 0.5;
    p.y = crow(c) + 0.5;
    p.ux = p.x;
    p.uy = p.y;
    step(game, 90, [1, 0]);
    expect(game.log.some((e) => e[1] === "zap")).toBe(true);
  });
});

describe("3. bones", () => {
  it("+0.4 size each, x2 speed, linear decay over 20 s, a hit resets", () => {
    const { lv, p } = fresh();
    p.eatBone();
    expect(p.size).toBeCloseTo(1.4, 6);
    expect(p.speedMult).toBeCloseTo(2, 6);
    p.eatBone();
    expect(p.size).toBeCloseTo(1.8, 6);
    for (let i = 0; i < 600; i++) p.update(DT, [0, 0], lv);
    expect(Math.abs(p.size - 1.4)).toBeLessThan(0.01);
    expect(Math.abs(p.speedMult - 1.5)).toBeLessThan(0.01);
    for (let i = 0; i < 620; i++) p.update(DT, [0, 0], lv);
    expect(p.size).toBe(1.0);
    expect(p.speedMult).toBe(1.0);
    p.eatBone();
    // a clear 4 s runway (the fresh() clearing is only 14 tiles wide)
    const c0 = cellOf(p.x, p.y);
    for (let dx = 0; dx < 40; dx++) for (let dy = -1; dy <= 1; dy++) lv.blocked.delete(cid(ccol(c0) + dx, crow(c0) + dy));
    for (let i = 0; i < 240; i++) p.update(DT, [1, 0], lv);
    expect(p.speed).toBeGreaterThan(Puppy.SPEED * 1.6);
    p.loseBoost();
    expect(p.size).toBe(1.0);
    expect(p.speedMult).toBe(1.0);
  });
  it("picking up a bone scores and boosts", () => {
    const { game, p } = fresh();
    const b = { cell: cellOf(p.x + 2, p.y), x: Math.floor(p.x + 2) + 0.5, y: Math.floor(p.y) + 0.5, ph: 0 };
    game.bones.push(b);
    game.nearT = 0;
    step(game, 90, [1, 0]);
    expect(game.bonesGot).toBe(1);
    expect(game.score).toBe(100);
    expect(p.boostT).toBeGreaterThan(0);
  });
});

describe("4. pigs", () => {
  it("running into a standing pig launches without the jump key; pig sleeps; launch travels far", () => {
    const { game, p } = fresh();
    const pig = game.pigs[0];
    pig.x = mod(p.x + 1.5, N);
    pig.y = p.y;
    pig.state = "stand";
    pig.timer = 99;
    pig.path = [];
    const x0 = p.ux;
    let boing = false;
    for (let i = 0; i < 400; i++) {
      step(game, 1, [1, 0]);
      boing = boing || p.launch !== null;
    }
    expect(boing).toBe(true);
    expect(pig.state).toBe("sleep");
    expect(p.ux - x0).toBeGreaterThan(8);
  });
  const countHops = (fn: (p: Puppy) => void) => {
    const { lv, p } = fresh();
    fn(p);
    let n = 1;
    while (p.jumpT > 0) {
      p.update(DT, [1, 0], lv);
      n += p.events.filter((e) => e === "hop").length;
      p.events.length = 0;
    }
    return n;
  };
  it("pig gives 2 bounces", () => expect(countHops((p) => p.bounceOffPig())).toBe(2));
  it("cat gives 4 bounces (twice a pig)", () => expect(countHops((p) => p.bounceOffCat())).toBe(4));
});

describe("5. bounces continue until a landable spot", () => {
  it("never lands on an obstacle", () => {
    const { lv, p } = fresh();
    p.vx = Puppy.SPEED;
    p.bounceOffPig();
    const c = cellOf(p.x, p.y);
    for (let dx = 7; dx < 13; dx++) for (let dy = -2; dy < 3; dy++) lv.blocked.add(cid(ccol(c) + dx, crow(c) + dy));
    let landed: number | null = null;
    for (let i = 0; i < 1500; i++) {
      p.update(DT, [1, 0], lv);
      if (p.jumpT <= 0) {
        landed = cellOf(p.x, p.y);
        break;
      }
    }
    expect(landed).not.toBeNull();
    expect(lv.blocked.has(landed!)).toBe(false);
  });
});

describe("6. sleeping cats", () => {
  it("running into one launches; the cat is furious, sees 3x and chases", () => {
    const { game, p } = fresh();
    const cat = game.cats[0];
    cat.size = 1.0;
    cat.x = mod(p.x + 1.5, N);
    cat.y = p.y;
    cat.sleep();
    game.nearT = 0;
    let launched = false;
    for (let i = 0; i < 60; i++) {
      step(game, 1, [1, 0]);
      launched = launched || p.launch !== null;
    }
    expect(launched).toBe(true);
    expect(cat.furyT).toBeGreaterThan(4.5);
    expect(["pounce", "chase"]).toContain(cat.state);
    expect(Math.abs(cat.view - 3 * cat.baseView!)).toBeLessThan(1e-6);
    step(game, 60, [1, 0]);
    expect(cat.state).toBe("chase");
  });
});

describe("7. pig zapped by a fence", () => {
  it("gets zapped, then sleeps 10-30 s one cell back facing away", () => {
    const { game, lv, p } = fresh();
    const pig = game.pigs[0];
    const c = cellOf(p.x, p.y);
    const pc = cid(ccol(c) + 3, crow(c));
    pig.x = ccol(pc) + 0.5;
    pig.y = crow(pc) + 0.5;
    lv.fences.add(edgeKey("v", ccol(pc) + 1, crow(pc))); // wire on the pig's +x side
    pig.state = "curious";
    pig.timer = 30;
    pig.repath = 99;
    pig.path = [cid(ccol(pc) + 1, crow(pc)), cid(ccol(pc) + 2, crow(pc))];
    let zapped = false;
    for (let i = 0; i < 200; i++) {
      pig.update(DT, lv, p, true);
      zapped = zapped || pig.zapT > 0;
      pig.events.length = 0;
    }
    expect(zapped).toBe(true);
    expect(pig.state).toBe("sleep");
    expect(cellOf(pig.x, pig.y)).toBe(cid(ccol(pc) - 1, crow(pc)));
    expect(Math.cos(pig.facing)).toBeLessThan(-0.7);
    expect(pig.timer).toBeGreaterThanOrEqual(10);
    expect(pig.timer).toBeLessThanOrEqual(30);
  });
});

describe("8. cat sizes", () => {
  it("small cats see near only, big see 2x; sleep 0.5x / 3x", () => {
    const { game } = fresh();
    const small = game.cats.filter((c) => c.size === 0.7 && c.personality !== "hunter");
    const big = game.cats.filter((c) => c.size === 2.0 && c.personality !== "hunter");
    const mid = game.cats.filter((c) => c.size === 1.0 && c.personality === "prowler");
    expect(small.length && big.length && mid.length).toBeTruthy();
    expect(small[0].view).toBeLessThan(mid[0].view * 0.5);
    expect(Math.abs(big[0].view - 2 * mid[0].view)).toBeLessThan(0.01);
    for (const c of [small[0], mid[0], big[0]]) c.sleep();
    expect(small[0].timer).toBeGreaterThanOrEqual(10);
    expect(small[0].timer).toBeLessThanOrEqual(21);
    expect(big[0].timer).toBeGreaterThanOrEqual(63);
    expect(big[0].timer).toBeLessThanOrEqual(126);
  });
});

describe("9. cats that see each other", () => {
  it("hiss, then walk apart", () => {
    const { game, lv, p } = fresh();
    const [a, b] = game.cats;
    const c = cellOf(p.x, p.y);
    for (const [cat, dx, f] of [
      [a, 6, 0.0],
      [b, 9, Math.PI],
    ] as [Cat, number, number][]) {
      cat.x = mod(ccol(c) + dx + 0.5, N);
      cat.y = mod(crow(c) + 5.5, N);
      cat.state = "patrol";
      cat.timer = 5;
      cat.path = [];
      cat.facing = f;
      cat.hissCd = 0;
      cat.size = 1.0;
      cat.view = cat.baseView = 5.0;
    }
    game.active = [a, b];
    game.feudT = 0;
    game.catFeuds(DT);
    expect(a.state).toBe("hiss");
    expect(b.state).toBe("hiss");
    const d0 = wdist(a.x, a.y, b.x, b.y);
    for (let i = 0; i < 60 * 5; i++) {
      a.update(DT, lv, p);
      b.update(DT, lv, p);
    }
    expect(wdist(a.x, a.y, b.x, b.y)).toBeGreaterThan(d0 + 2);
  });
});

describe("10. eating pigs and troughs", () => {
  it("running into an eating pig is solid; jumping onto it ends in the trough", () => {
    const { game, lv, p } = fresh();
    const pig = game.pigs[0];
    const c = cellOf(p.x, p.y);
    const tr = cid(ccol(c) + 3, crow(c));
    lv.troughs.push(tr);
    lv.troughSet.add(tr);
    pig.x = ccol(c) + 2.5;
    pig.y = crow(c) + 0.5;
    pig.state = "eat";
    pig.trough = tr;
    pig.timer = 99;
    game.nearT = 0;
    step(game, 60, [1, 0]);
    expect(p.launch).toBeNull();
    expect(game.state).toBe("play");
    p.jumpCd = 0;
    step(game, 80, [1, 0], 0);
    expect(game.state).toBe("gameover");
    expect(game.deathMsg).toContain("trough");
  });
});

describe("11. start position", () => {
  it("the puppy starts at the farthest cell from home", () => {
    const game = new Game(7);
    game.startLevel(3);
    const d = bfsDist(game.level.blocked, game.level.doorCell);
    let best = 0;
    for (const v of d) best = Math.max(best, v);
    expect(d[game.level.start]).toBe(best);
  });
});

describe("12. sheep pinball", () => {
  it("bumping a sheep pinballs through the flock and throws you out past the edge", () => {
    const { game, lv, p } = fresh();
    const f = game.flocks[0];
    const c = cellOf(p.x, p.y);
    f.members.forEach((sh, i) => {
      sh.x = mod(ccol(c) + 3.5 + (i % 3) * 1.4, N);
      sh.y = mod(crow(c) + 0.5 + Math.floor(i / 3) * 1.3 - 1.3, N);
      sh.grazeT = 99;
    });
    f.members[0].x = mod(ccol(c) + 2.5, N);
    f.members[0].y = crow(c) + 0.5;
    p.x = ccol(c) + 0.5;
    p.y = crow(c) + 0.5;
    p.ux = p.x;
    p.uy = p.y;
    const boings = new Set<object>();
    for (let i = 0; i < 600; i++) {
      step(game, 1, [1, 0]);
      for (const sh of f.members) if (sh.boingT > 0) boings.add(sh);
      if (i > 150 && !p.launch && p.jumpT <= 0) break;
    }
    const [cx, cy] = f.centroid();
    const far = Math.max(...f.members.map((sh) => wdist(sh.x, sh.y, cx, cy)));
    const land = wdist(p.x, p.y, cx, cy);
    expect(boings.size).toBeGreaterThanOrEqual(3);
    expect(land).toBeGreaterThan(far - 0.5);
    expect(lv.blocked.has(cellOf(p.x, p.y))).toBe(false);
    expect(game.score).toBeGreaterThan(0);
    expect(game.log.some((e) => e[1] === "sheep_chain")).toBe(true);
  });
});

describe("13. flocks", () => {
  it("keep together but not too close; 5-10 per flock, as many sheep as pigs", () => {
    const { game, p } = fresh();
    const f = game.flocks[0];
    for (const sh of f.members) {
      sh.x = mod(sh.x + N / 2, N);
      sh.y = mod(sh.y + N / 2, N);
    }
    p.x = f.members[0].x;
    p.y = mod(f.members[0].y + 8, N);
    for (let i = 0; i < 60 * 60; i++) game.updateSheep(DT);
    const [cx, cy] = f.centroid();
    const spread = Math.max(...f.members.map((sh) => wdist(sh.x, sh.y, cx, cy)));
    const gaps = f.members.map((a) => Math.min(...f.members.filter((b) => b !== a).map((b) => wdist(a.x, a.y, b.x, b.y))));
    expect(spread).toBeLessThan(5.5);
    expect(Math.min(...gaps)).toBeGreaterThan(0.45);
    const sizes = game.flocks.map((fl) => fl.members.length);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(5);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(10);
    expect(Math.abs(game.sheep.length - game.pigs.length)).toBeLessThanOrEqual(6);
  });
});

describe("14. puppy size vs cat size", () => {
  it("small cats flee a big puppy and can't catch; big cats look farther", () => {
    const { game, lv, p } = fresh();
    const small = game.cats.find((c) => c.size === 0.7)!;
    const big = game.cats.find((c) => c.size === 2.0)!;
    const cc = cellOf(p.x, p.y);
    small.x = ccol(cc) + 3.5;
    small.y = crow(cc) + 0.5;
    small.state = "patrol";
    small.timer = 5;
    small.path = [];
    p.eatBone();
    p.eatBone(); // size 1.8 > 2 x 0.7
    const d0 = small.distTo(p);
    for (let i = 0; i < 120; i++) small.update(DT, lv, p);
    expect(small.state).toBe("flee");
    expect(small.distTo(p)).toBeGreaterThan(d0 + 1.5);
    expect(small.touches(p)).toBe(false);
    big.update(DT, lv, p);
    const vBig = big.view;
    p.loseBoost();
    big.update(DT, lv, p);
    expect(vBig).toBeGreaterThan(big.view * 1.4);
  });
});

describe("15. extra checks for the port", () => {
  it("keyboard maps to the isometric screen directions", () => {
    const game = new Game(1);
    expect(game.moveVector(new Set(["ArrowRight"]))).toEqual([1, -1]);
    expect(game.moveVector(new Set(["ArrowDown"]))).toEqual([1, 1]);
    expect(game.moveVector(new Set(["KeyA"]))).toEqual([-1, 1]);
    expect(game.moveVector(new Set(["KeyW"]))).toEqual([-1, -1]);
  });
  it("barking stuns close cats and alerts cats further out", () => {
    const { game, p } = fresh();
    const [a, b] = game.cats;
    a.x = mod(p.x + 1, N);
    a.y = p.y;
    a.state = "patrol";
    b.x = mod(p.x + 3, N);
    b.y = p.y;
    b.state = "patrol";
    game.active = [a, b];
    game.doBark();
    expect(a.state).toBe("stunned");
    expect(b.awareness).toBeGreaterThanOrEqual(0.65);
    expect(p.barkCd).toBe(5);
  });
  it("getting caught costs a life and the last one ends the game", () => {
    const { game } = fresh();
    game.lives = 2;
    game.caught(game.cats[0]);
    expect(game.lives).toBe(1);
    expect(game.state).toBe("play");
    game.caught(game.cats[1]);
    expect(game.state).toBe("gameover");
  });
  it("arriving home scores and three stars give a heart", () => {
    const { game } = fresh();
    game.bonesGot = 5;
    game.levelTime = 50;
    game.lives = 3;
    game.arriveHome();
    expect(game.results!.stars).toBe(3);
    expect(game.lives).toBe(4);
    expect(game.score).toBe(500 + 200 + 70 * 5 + 300 + 250);
  });
  it("wrapping: walking off one side comes back on the other", () => {
    const { p } = fresh();
    const x0 = p.x;
    p.shift(N - x0 + 0.25, 0);
    expect(p.x).toBeCloseTo(0.25, 9);
    expect(p.ux).toBeCloseTo(N + 0.25, 9);
  });
});

describe("16. wrapping maths", () => {
  it("mod keeps tiny negatives inside [0, N)", async () => {
    const { mod: m } = await import("../src/core/world");
    expect(m(-1e-17, N)).toBeLessThan(N);
    expect(m(-1e-17, N)).toBeGreaterThanOrEqual(0);
    expect(m(-1, N)).toBe(N - 1);
    expect(m(N + 2, N)).toBe(2);
  });
});

describe("17. sprite keys", () => {
  it("frame and direction indexes are never negative", () => {
    const { lv, p } = fresh();
    for (const f of [-Math.PI * 3, -1, 0, 2.5, 9]) {
      p.facing = f;
      for (let i = 0; i < 200; i++) {
        p.update(DT, [Math.cos(i), Math.sin(i)], lv);
        const [, frame, d] = p.spriteKey();
        expect(frame).toBeGreaterThanOrEqual(0);
        expect(d).toBeGreaterThanOrEqual(0);
        expect(d).toBeLessThan(8);
      }
    }
  });
});
