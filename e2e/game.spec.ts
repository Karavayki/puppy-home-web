/**
 * Browser checks: the real build in Chromium (WebGL), driven like tools/drive.py.
 * Screenshots of every screen and time of day go to e2e-shots/ (uploaded by CI).
 */
import { expect, type Page, test } from "@playwright/test";
import * as fs from "node:fs";

const OUT = "e2e-shots";
const CLIPS = JSON.parse(fs.readFileSync("src/audio/clips.json", "utf8")) as Record<string, unknown>;
fs.mkdirSync(OUT, { recursive: true });

interface Hooks {
  game: {
    state: string;
    levelNum: number;
    lives: number;
    score: number;
    autoplay: boolean;
    iris: number;
    stateT: number;
    phase: { name: string };
    puppy: { ux: number; uy: number; invuln: number };
    cats: unknown[];
    fx: { p: unknown[] };
    startLevel(n: number, demo?: boolean): void;
    arriveHome(): void;
    caught(c: unknown): void;
  };
  paused: boolean;
  auditing: boolean;
  auditLog: string[];
  sfx: { played: string[]; takes: string[]; muted: boolean; loaded: number; loadError: string | null; ctx: { state: string } | null };
  measureSound(name: string, step?: number, take?: number): Promise<{ peak: number; rms: number; audible: number; length: number }>;
  advance(n: number, every?: number): void;
  key(code: string): void;
  hold(code: string, on: boolean): void;
}

const errors: string[] = [];
let current: Page | null = null;

async function boot(page: Page, query = "seed=1&manual=1") {
  current = page;
  query += "&audit=1"; // every drawn frame checks that no shape strays outside its area
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.goto(`./?${query}`);
  await page.waitForFunction(() => document.body.classList.contains("ready"), null, { timeout: 120_000 });
}

const run = <T>(page: Page, fn: (h: Hooks, arg: T) => unknown, arg?: T) =>
  page.evaluate(([src, a]) => new Function("h", "a", `return (${src})(h, a)`)((window as unknown as { __puppy: Hooks }).__puppy, a), [fn.toString(), arg] as const);

async function shot(page: Page, name: string) {
  await page.waitForTimeout(50);
  const buf = await page.locator("#game canvas").screenshot({ path: `${OUT}/${name}.png` });
  return buf;
}

/** The picture is real: many distinct colours, not a blank or one-colour screen.
 * Counts colours in the PNG screenshot (WebGL canvases can't be read back after they are shown). */
async function colourful(page: Page, png: Buffer) {
  return page.evaluate(async (b64) => {
    const im = new Image();
    im.src = `data:image/png;base64,${b64}`;
    await im.decode();
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 160;
    const g = c.getContext("2d")!;
    g.drawImage(im, 0, 0, 256, 160);
    const d = g.getImageData(0, 0, 256, 160).data;
    const seen = new Set<number>();
    for (let i = 0; i < d.length; i += 4) seen.add(((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3));
    return seen.size;
  }, png.toString("base64"));
}

test.beforeEach(() => {
  errors.length = 0;
  current = null;
});
test.afterEach(async () => {
  expect(errors, "no errors in the page").toEqual([]);
  if (current) expect(await run(current, (h) => h.auditLog), "no stray lines or shapes").toEqual([]);
});

test("title screen draws the demo garden", async ({ page }) => {
  await boot(page);
  await run(page, (h) => h.advance(90));
  expect(await run(page, (h) => h.game.state)).toBe("title");
  expect(await colourful(page, await shot(page, "00_title"))).toBeGreaterThan(200);
});

test("Enter starts the intro, then play", async ({ page }) => {
  await boot(page);
  await run(page, (h) => h.advance(60));
  await page.keyboard.press("Enter");
  await run(page, (h) => h.advance(30));
  expect(await run(page, (h) => h.game.state)).toBe("intro");
  await shot(page, "01_intro");
  await run(page, (h) => h.advance(120, 4));
  expect(await run(page, (h) => h.game.state)).toBe("play");
});

test("every time of day plays and draws (autopilot, 6 s per level)", async ({ page }) => {
  await boot(page);
  for (let lvl = 1; lvl <= 5; lvl++) {
    await run(
      page,
      (h, l: number) => {
        h.game.startLevel(l);
        h.game.state = "play";
        h.game.stateT = 0;
        h.game.iris = 1;
        h.game.autoplay = true;
      },
      lvl,
    );
    await run(page, (h) => h.advance(360, 3));
    const name = await run(page, (h) => h.game.phase.name.replace(" ", ""));
    expect(await colourful(page, await shot(page, `1${lvl}_level${lvl}_${name}`))).toBeGreaterThan(lvl >= 4 ? 60 : 200);
  }
});

test("results and game over screens", async ({ page }) => {
  await boot(page);
  await run(page, (h) => {
    h.game.startLevel(1);
    h.game.state = "play";
    h.game.iris = 1;
  });
  await run(page, (h) => h.advance(30));
  await run(page, (h) => h.game.arriveHome());
  await run(page, (h) => h.advance(60 * 4, 4));
  expect(await run(page, (h) => h.game.state)).toBe("results");
  await shot(page, "20_results");
  await run(page, (h) => h.advance(60, 4)); // Enter works once the results have shown for 1.2 s
  await page.keyboard.press("Enter");
  expect(await run(page, (h) => [h.game.state, h.game.levelNum])).toEqual(["intro", 2]);
  await run(page, (h) => h.advance(150, 5));
  await run(page, (h) => {
    h.game.lives = 1;
    h.game.puppy.invuln = 0;
    h.game.caught(h.game.cats[0]);
  });
  await run(page, (h) => h.advance(120, 4));
  expect(await run(page, (h) => h.game.state)).toBe("gameover");
  await shot(page, "21_gameover");
  await page.keyboard.press("Enter");
  expect(await run(page, (h) => h.game.state)).toBe("title");
});

test("keyboard moves the puppy the right way on screen; P pauses", async ({ page }) => {
  await boot(page);
  await run(page, (h) => {
    h.game.startLevel(1);
    h.game.state = "play";
    h.game.iris = 1;
  });
  const screenPos = () => run(page, (h) => [(h.game.puppy.ux - h.game.puppy.uy) * 48, (h.game.puppy.ux + h.game.puppy.uy) * 24]) as Promise<number[]>;
  const moved = async (key: string) => {
    const a = await screenPos();
    await run(page, (h, k: string) => h.hold(k, true), key);
    await run(page, (h) => h.advance(20, 5));
    await run(page, (h, k: string) => h.hold(k, false), key);
    await run(page, (h) => h.advance(20, 5));
    const b = await screenPos();
    return [b[0] - a[0], b[1] - a[1]];
  };
  const right = await moved("ArrowRight");
  const down = await moved("ArrowDown");
  const left = await moved("KeyA");
  const up = await moved("KeyW");
  // obstacles can stop a step, so only check the main direction of whichever moves happened
  if (Math.hypot(...right) > 5) expect(right[0]).toBeGreaterThan(Math.abs(right[1]));
  if (Math.hypot(...down) > 5) expect(down[1]).toBeGreaterThan(Math.abs(down[0]) / 2);
  if (Math.hypot(...left) > 5) expect(-left[0]).toBeGreaterThan(Math.abs(left[1]));
  if (Math.hypot(...up) > 5) expect(-up[1]).toBeGreaterThan(Math.abs(up[0]) / 2);
  expect([right, down, left, up].filter((v) => Math.hypot(...v) > 5).length).toBeGreaterThanOrEqual(2);
  await page.keyboard.press("KeyP");
  expect(await run(page, (h) => h.game.state)).toBe("paused");
  await run(page, (h) => h.advance(2));
  await shot(page, "22_paused");
  await page.keyboard.press("KeyP");
  expect(await run(page, (h) => h.game.state)).toBe("play");
});

test("the real-time loop runs and stays smooth enough", async ({ page }) => {
  await boot(page, "seed=3&level=4&state=play&autoplay=1");
  const t0 = await run(page, (h) => (h.game as unknown as { t: number }).t);
  await page.waitForTimeout(3000);
  const t1 = await run(page, (h) => (h.game as unknown as { t: number }).t);
  expect(t1 - t0).toBeGreaterThan(0.5); // software WebGL in CI is slow; this only proves the loop runs
  await shot(page, "30_realtime_dusk");
});

test("touch controls show on touch screens and drive the game", async ({ page }) => {
  await boot(page, "seed=2&manual=1&touch=1");
  await expect(page.locator("#touch")).toBeVisible();
  await run(page, (h) => h.advance(30));
  await shot(page, "40_touch_title");
  await page.locator("#game").dispatchEvent("pointerdown");
  expect(await run(page, (h) => h.game.state)).toBe("intro");
  await run(page, (h) => h.advance(130, 5));
  expect(await run(page, (h) => h.game.state)).toBe("play");
  const bark = page.locator("#touch .bark");
  await bark.dispatchEvent("pointerdown");
  await bark.dispatchEvent("pointerup");
  expect(await run(page, (h) => (h.game.puppy as unknown as { barkCd: number }).barkCd)).toBeGreaterThan(4);
  await page.screenshot({ path: `${OUT}/41_touch_play_page.png` });
});

test("a long autopilot run stays error-free (1 minute of game time, level 6)", async ({ page }) => {
  await boot(page, "seed=9&manual=1");
  await run(page, (h) => {
    h.game.startLevel(6);
    h.game.state = "play";
    h.game.iris = 1;
    h.game.autoplay = true;
  });
  for (let i = 0; i < 6; i++) await run(page, (h) => h.advance(600, 6));
  expect(["play", "home", "results", "gameover"]).toContain(await run(page, (h) => h.game.state));
  await shot(page, "50_soak_level6");
});

test("no stray lines: awareness rings, bark cooldown, cones, rings and the iris, every time of day", async ({ page }) => {
  await boot(page, "seed=5&manual=1");
  for (let lvl = 1; lvl <= 5; lvl++) {
    await run(
      page,
      (h, l: number) => {
        const g = h.game as unknown as {
          startLevel(n: number): void;
          state: string;
          iris: number;
          autoplay: boolean;
          puppy: { x: number; y: number; barkCd: number };
          cats: { x: number; y: number; state: string; awareness: number; path: unknown[]; timer: number }[];
          nearT: number;
        };
        g.startLevel(l);
        g.state = "play";
        g.iris = 1;
        g.autoplay = false;
        g.puppy.barkCd = 2.5; // the HUD's cooldown arc
        // a ring of suspicious cats around the puppy: each draws an awareness arc and a cone
        g.cats.slice(0, 8).forEach((c, i) => {
          const a = (i / 8) * Math.PI * 2;
          c.x = (g.puppy.x + Math.cos(a) * 3 + 168) % 168;
          c.y = (g.puppy.y + Math.sin(a) * 3 + 168) % 168;
          c.state = "patrol";
          c.awareness = 0.2 + 0.1 * i;
          c.path = [];
          c.timer = 99;
        });
        g.nearT = 0;
      },
      lvl,
    );
    for (let k = 0; k < 4; k++) {
      await run(page, (h) => {
        for (const c of (h.game as unknown as { cats: { awareness: number; state: string }[] }).cats.slice(0, 8)) {
          c.awareness = Math.min(0.9, Math.max(0.1, c.awareness));
          if (c.state !== "sleep") c.state = "patrol";
        }
        h.advance(15);
      });
    }
    await shot(page, `60_rings_level${lvl}`);
    // home and the iris closing around the cottage, where the stray line was seen
    await run(page, (h) => h.game.arriveHome());
    await run(page, (h) => h.advance(60 * 4, 2));
    await shot(page, `61_iris_level${lvl}`);
  }
});

const ALL_SOUNDS = [
  "bark", "stun", "jump", "boing", "zap", "gate", "bone", "bone5", "caught", "baa", "spotted", "hiss", "mrrp",
  "mrraow", "oink", "zapSmall", "splash", "start", "pause", "unpause", "home", "inside", "star", "extraLife", "gameover",
];

const TUNES = ["home", "gameover", "extraLife"];

test("every sound renders in the browser: audible, soft and short", async ({ page }) => {
  await boot(page, "seed=1&manual=1");
  const res = (await page.evaluate(async (names) => {
    const h = (window as unknown as { __puppy: Hooks }).__puppy;
    const out: Record<string, { peak: number; rms: number; audible: number; length: number }> = {};
    for (const n of names) out[n] = await h.measureSound(n, 2);
    // every take of the sounds heard most, so a broken clip can't hide behind take 1
    for (let t = 0; t < 11; t++) out[`bark.${t}`] = await h.measureSound("bark", 1, t);
    for (let t = 0; t < 4; t++) out[`spotted.${t}`] = await h.measureSound("spotted", 1, t);
    for (let t = 0; t < 4; t++) out[`mrraow.${t}`] = await h.measureSound("mrraow", 1, t);
    return out;
  }, ALL_SOUNDS)) as Record<string, { peak: number; rms: number; audible: number; length: number }>;
  fs.writeFileSync(`${OUT}/sounds.json`, JSON.stringify(res, null, 1));
  for (const [n, m] of Object.entries(res)) {
    expect(m.peak, `${n} is audible`).toBeGreaterThan(0.01);
    expect(m.peak, `${n} is soft`).toBeLessThan(0.6);
    expect(m.audible, `${n} is short`).toBeLessThan(TUNES.includes(n) ? 3.3 : 1.7);
  }
  // a balanced mix: no sound drowns out the others or gets lost under them
  const peaks = ALL_SOUNDS.map((n) => res[n].peak);
  expect(Math.max(...peaks) / Math.min(...peaks), "loudest vs quietest").toBeLessThan(8);
});

test("sounds play on real key presses, and M mutes them (remembered after a reload)", async ({ page }) => {
  await boot(page, "seed=2&manual=1&level=2&state=play");
  const mute = page.locator("#mute");
  await expect(mute).toBeVisible();
  await expect(mute).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("Space"); // bark: also the gesture that lets audio start
  await run(page, (h) => h.advance(2));
  expect(await run(page, (h) => h.sfx.played)).toContain("bark");
  await expect.poll(() => run(page, (h) => h.sfx.ctx?.state ?? "none"), { timeout: 5000 }).toBe("running");
  // all recordings downloaded and decoded
  await expect.poll(() => run(page, (h) => h.sfx.loaded), { timeout: 20000 }).toBe(Object.keys(CLIPS).length);
  expect(await run(page, (h) => h.sfx.loadError)).toBeNull();
  // a second bark uses another recording than the first
  await run(page, (h) => h.advance(330));
  await page.keyboard.press("Space");
  await run(page, (h) => h.advance(2));
  const barks = ((await run(page, (h) => h.sfx.takes)) as string[]).filter((t) => t.startsWith("bark:"));
  expect(barks.length).toBeGreaterThanOrEqual(2);
  expect(barks[barks.length - 1]).not.toBe(barks[barks.length - 2]);
  await page.keyboard.press("ShiftLeft");
  await run(page, (h) => h.advance(3));
  expect(await run(page, (h) => h.sfx.played)).toContain("jump");

  await page.keyboard.press("KeyM");
  await expect(mute).toHaveAttribute("aria-pressed", "true");
  const before = (await run(page, (h) => h.sfx.played.length)) as number;
  await run(page, (h) => h.advance(400)); // bark cooldown passes
  await page.keyboard.press("Space");
  await run(page, (h) => h.advance(3));
  expect(await run(page, (h) => h.sfx.played.length)).toBe(before);
  expect(await page.evaluate(() => localStorage.getItem("puppy-home-muted"))).toBe("1");

  await page.reload();
  await page.waitForFunction(() => document.body.classList.contains("ready"), null, { timeout: 120_000 });
  await expect(mute).toHaveAttribute("aria-pressed", "true");
  await mute.click();
  await expect(mute).toHaveAttribute("aria-pressed", "false");
  expect(await page.evaluate(() => localStorage.getItem("puppy-home-muted"))).toBe("0");
  await page.screenshot({ path: `${OUT}/70_mute_button.png` });
});

test("the sounds page lists every take and plays them", async ({ page }) => {
  const errs: string[] = [];
  page.on("pageerror", (e) => errs.push(String(e)));
  page.on("console", (m) => {
    if (m.type() === "error") errs.push(m.text());
  });
  await page.goto("./sounds.html");
  const buttons = page.locator("#sounds button");
  await expect.poll(() => buttons.count()).toBeGreaterThan(60);
  await expect.poll(() => page.locator("#credits tbody tr").count()).toBeGreaterThan(20);
  await buttons.first().click();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/71_sounds_page.png`, fullPage: true });
  expect(errs).toEqual([]);
});
