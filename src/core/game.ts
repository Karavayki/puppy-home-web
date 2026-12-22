/**
 * Game state machine, rules and camera (the logic half of pup/game.py; drawing is in src/render).
 *
 * Coordinates: world positions wrap on an N x N torus. Everything is drawn at its
 * periodic copy nearest to the puppy, in an unwrapped screen space that follows the
 * puppy's unwrapped position (puppy.ux/uy), so the garden feels endless.
 * Only cats near the view think; only things near the view are drawn.
 */
import { Autopilot } from "./autopilot";
import { Cat, Flock, Pig, Puppy, Sheep, type Personality } from "./actors";
import { ACTIVE_R, PHASES, type Phase, SH, SW, type RGB } from "./config";
import { MAX_QUEUED, type SoundCue, type SoundName } from "./sounds";
import { FX } from "./fx";
import { Rng } from "./rng";
import {
  type Cell,
  Level,
  N,
  TH,
  TW,
  type Pt,
  ccol,
  cellOf,
  crow,
  edgeParts,
  mod,
  toScreen,
  wd,
  wdist,
} from "./world";

export type GameState = "title" | "intro" | "play" | "paused" | "home" | "results" | "gameover";

export interface Bone {
  cell: Cell;
  x: number;
  y: number;
  ph: number;
}

export interface Results {
  home: number;
  time: number;
  nohit: number;
  allb: number;
  stars: number;
  bones: number;
  extraLife: boolean;
}

export interface Storage {
  loadBest(): number;
  saveBest(v: number): void;
}

export const memoryStorage = (): Storage => {
  let best = 0;
  return { loadBest: () => best, saveBest: (v) => (best = v) };
};

const KEY_UP = ["ArrowUp", "KeyW"];
const KEY_DOWN = ["ArrowDown", "KeyS"];
const KEY_LEFT = ["ArrowLeft", "KeyA"];
const KEY_RIGHT = ["ArrowRight", "KeyD"];
export const CONFIRM = ["Enter", "NumpadEnter", "Space"];
const JUMP = ["ShiftLeft", "ShiftRight", "KeyX", "KeyJ"];

export type LogEntry = [number, string, ...(number | string)[]];
export type StaticKind = "grass" | "pond" | "trough" | "fence" | "gate";
/** [unwrapped x, unwrapped y, screen x, screen y, item] */
export type VisItem = [number, number, number, number, number];

export const IDX_B = 8;

export class Game {
  rng: Rng;
  storage: Storage;
  t = 0;
  best: number;
  debug = false;
  autoplay = false; // bot drives during play (testing / demo)
  log: LogEntry[] = [];
  perf: [number, number, number] = [0, 0, 0];
  fx = new FX();
  flash = 0;
  flashCol: RGB = [255, 60, 60];
  state: GameState = "title";
  demoPilot = new Autopilot(1.0);
  pilot = new Autopilot(1.0);
  score = 0;
  lives = 3;
  levelNum = 1;
  /** bumped on every start_level so the renderer can rebuild level art */
  levelSerial = 0;
  moveOverride: ((keys: ReadonlySet<string>) => [number, number]) | null = null;

  // per-level
  phase!: Phase;
  level!: Level;
  puppy!: Puppy;
  cats: Cat[] = [];
  pigs: Pig[] = [];
  activePigs: Pig[] = [];
  flocks: Flock[] = [];
  sheep: Sheep[] = [];
  activeSheep: Sheep[] = [];
  bones: Bone[] = [];
  bonesTotal = 0;
  bonesGot = 0;
  hits = 0;
  levelTime = 0;
  nearT = 0;
  nearCats: Cat[] = [];
  nearPigs: Pig[] = [];
  nearBones: Bone[] = [];
  active: Cat[] = [];
  sheepCombo = 0;
  feudT = 0;
  farPigT = 0;
  deathMsg = "Caught by the cats!";
  arrowT = 0;
  cam: [number, number] = [0, 0];
  shake = 0;
  hitstop = 0;
  stateT = 0;
  iris = 0;
  bannerT = 0;
  homeT = 0;
  demo = false;
  smokeT = 0;
  ambientT = 0;
  results: Results | null = null;
  /** sound cues for the audio layer (see sounds.ts); drained by the page every frame */
  sounds: SoundCue[] = [];
  private starsSounded = 0;
  grid = new Map<string, number[]>();
  private visKey = "";
  private vis = new Map<StaticKind, VisItem[]>();

  constructor(seed?: number, storage: Storage = memoryStorage()) {
    this.rng = new Rng(seed);
    this.storage = storage;
    this.best = storage.loadBest();
    this.startLevel(1, true);
  }

  // ------------------------------------------------------------------
  // setup
  // ------------------------------------------------------------------
  startLevel(num: number, demo = false): void {
    this.levelNum = num;
    this.phase = PHASES[mod(num - 1, PHASES.length)];
    this.level = new Level(num, this.phase, this.rng);
    this.levelSerial++;
    const lv = this.level;
    this.puppy = new Puppy(ccol(lv.start) + 0.5, crow(lv.start) + 0.5);
    this.puppy.invuln = 1.2;
    this.cats = [];
    const nHunters = num < 3 ? 0 : num < 6 ? 1 : 2;
    lv.catSpawns.forEach((cell, i) => {
      let pers: Personality | null = null;
      if (i < nHunters) pers = "hunter";
      else if (cell === lv.guard) pers = "guard";
      const cat = new Cat(cell, num, this.rng.randrange(5), this.rng, pers);
      if (pers === "hunter") {
        cat.coat = 5;
        cat.name = "cat5";
      }
      this.cats.push(cat);
    });
    this.buildIndex();
    this.nearT = 0;
    this.nearCats = [];
    this.nearPigs = [];
    this.nearBones = [];
    this.pigs = lv.pigSpawns.map((c) => new Pig(c, this.rng));
    this.activePigs = [];
    this.sheepCombo = 0;
    this.feudT = 0;
    this.flocks = [];
    this.sheep = [];
    for (const [, cells] of lv.flocks) {
      const members = cells.map((c) => new Sheep(ccol(c) + this.rng.uniform(0.3, 0.7), crow(c) + this.rng.uniform(0.3, 0.7), this.rng));
      this.flocks.push(new Flock(members, this.rng));
      this.sheep.push(...members);
    }
    this.activeSheep = [];
    this.deathMsg = "Caught by the cats!";
    this.arrowT = 0;
    this.bones = lv.bones.map((c) => ({ cell: c, x: ccol(c) + 0.5, y: crow(c) + 0.5, ph: this.rng.uniform(0, 6) }));
    this.bonesTotal = this.bones.length;
    this.bonesGot = 0;
    this.hits = 0;
    this.levelTime = 0;
    this.fx.p = [];
    const [px, py] = toScreen(this.puppy.ux, this.puppy.uy);
    this.cam = [px - SW / 2, py - SH / 2];
    this.shake = 0;
    this.hitstop = 0;
    this.stateT = 0;
    this.iris = demo ? 1.0 : 0.0;
    this.bannerT = 0;
    this.homeT = 0;
    this.demo = demo;
    this.smokeT = 0;
    this.ambientT = 0;
    this.results = null;
    this.active = [];
    this.visKey = "";
    for (let i = 0; i < (this.phase.light ? 14 : 6); i++) this.spawnAmbient(true);
  }

  newGame(): void {
    this.score = 0;
    this.lives = 3;
    this.startLevel(1);
    this.state = "intro";
    this.stateT = 0;
    this.log.push([this.t, "new_game"]);
  }

  // ------------------------------------------------------------------
  // coordinate helpers
  // ------------------------------------------------------------------
  /** Unwrapped world coords of the copy of (x, y) nearest the puppy. */
  img(x: number, y: number): Pt {
    const p = this.puppy;
    return [p.ux + wd(p.x, x), p.uy + wd(p.y, y)];
  }

  /** Screen-space (unwrapped) position of world point (x, y). */
  scr(x: number, y: number, z = 0): Pt {
    const [ix, iy] = this.img(x, y);
    return toScreen(ix, iy, z);
  }

  /** Queue a sound. `sx` is the world screen x of what made it, for stereo position. */
  sound(name: SoundName, sx: number | null = null, step = 0): void {
    let pan = 0;
    if (sx !== null) pan = Math.max(-1, Math.min(1, ((sx - this.cam[0]) / SW) * 2 - 1)) * 0.6;
    if (this.sounds.length >= MAX_QUEUED) this.sounds.shift();
    this.sounds.push({ name, pan, step });
  }

  /** Sounds of the world itself: only while really playing, never in the title screen's demo. */
  worldSound(name: SoundName, sx: number | null = null, step = 0): void {
    if (this.state === "play" && !this.demo) this.sound(name, sx, step);
  }

  onScreen(sx: number, sy: number, cam: readonly [number, number], margin = 120): boolean {
    return -margin < sx - cam[0] && sx - cam[0] < SW + margin && -margin < sy - cam[1] && sy - cam[1] < SH + margin;
  }

  // ------------------------------------------------------------------
  // input
  // ------------------------------------------------------------------
  handleKey(k: string): void {
    if (k === "F3") {
      this.debug = !this.debug;
      return;
    }
    const st = this.state;
    if (st === "title" && CONFIRM.includes(k)) {
      this.newGame();
      this.sound("start");
    }
    else if (st === "play") {
      if (k === "Space" && !this.autoplay) this.doBark();
      else if (JUMP.includes(k) && !this.autoplay) this.puppy.tryJump();
      else if (k === "KeyP" || k === "Escape") {
        this.state = "paused";
        this.sound("pause");
      }
    } else if (st === "paused") {
      if (k === "KeyP" || k === "Escape" || k === "Enter") {
        this.state = "play";
        this.sound("unpause");
      }
      else if (k === "KeyQ") {
        this.state = "title";
        this.startLevel(1, true);
      }
    } else if (st === "results" && CONFIRM.includes(k) && this.stateT > 1.2) {
      this.startLevel(this.levelNum + 1);
      this.state = "intro";
      this.stateT = 0;
      this.sound("start");
    } else if (st === "gameover" && CONFIRM.includes(k) && this.stateT > 1.5) {
      this.state = "title";
      this.startLevel(1, true);
    } else if (st === "intro" && CONFIRM.includes(k) && this.stateT > 0.4) {
      this.stateT = Math.max(this.stateT, 1.6);
    }
  }

  doBark(): void {
    const p = this.puppy;
    if (!p.tryBark()) return;
    const [sx, sy] = toScreen(p.ux, p.uy, 0.45);
    this.fx.add("ring", sx, sy, 0, 0, { life: 0.5 });
    this.shake = Math.max(this.shake, 3);
    let stunned = 0;
    for (const cat of this.active) {
      const d = cat.distTo(p);
      if (d < 1.9 && cat.state !== "stunned") {
        cat.stun();
        stunned++;
        const [cx, cy] = this.scr(cat.x, cat.y, 0.5);
        this.fx.starsBurst(cx, cy);
      } else if (d < 4.2) cat.hearBark(p);
    }
    this.worldSound("bark", sx);
    if (stunned) this.worldSound("stun", sx, stunned);
    this.log.push([this.t, "bark", stunned]);
  }

  moveVector(keys: ReadonlySet<string>): [number, number] {
    if (this.moveOverride) return this.moveOverride(keys);
    let x = 0;
    let y = 0;
    const held = (g: string[]) => g.some((k) => keys.has(k));
    if (held(KEY_UP)) {
      x -= 1;
      y -= 1;
    }
    if (held(KEY_DOWN)) {
      x += 1;
      y += 1;
    }
    if (held(KEY_LEFT)) {
      x -= 1;
      y += 1;
    }
    if (held(KEY_RIGHT)) {
      x += 1;
      y -= 1;
    }
    return [x, y];
  }

  // ------------------------------------------------------------------
  // update
  // ------------------------------------------------------------------
  update(dt: number, keys: ReadonlySet<string>): void {
    this.t += dt;
    this.stateT += dt;
    const st = this.state;
    if (st === "paused") return;
    if (st === "title") {
      this.updateWorld(dt, null, true);
      return;
    }
    if (st === "intro") {
      this.iris = Math.min(1, this.stateT / 0.8);
      this.updateAmbient(dt);
      this.fx.update(dt);
      this.updateCamera(dt);
      if (this.stateT > 1.9) {
        this.state = "play";
        this.stateT = 0;
        this.bannerT = 1.2;
      }
      return;
    }
    if (st === "play") {
      this.iris = Math.min(1, this.iris + dt * 2);
      this.bannerT = Math.max(0, this.bannerT - dt);
      this.levelTime += dt;
      this.updateWorld(dt, keys);
      return;
    }
    if (st === "home") {
      this.homeT += dt;
      const p = this.puppy;
      if (this.homeT > 0.9) {
        const dx = wd(p.x, this.level.doorPos[0]);
        const dy = wd(p.y, this.level.doorPos[1] - 0.55);
        const k = Math.min(1, dt * 3);
        p.shift(dx * k, dy * k);
        p.facing = Math.atan2(-1, 0);
      }
      if (this.homeT > 1.8 && this.homeT < 1.9 && p.visible) {
        p.visible = false;
        const [hx, hy] = this.scr(this.level.doorPos[0], this.level.doorPos[1], 0.6);
        this.fx.hearts(hx, hy, 10);
        this.sound("inside", hx);
      }
      p.animT += dt;
      this.fx.update(dt);
      this.updateAmbient(dt);
      this.updateCamera(dt);
      if (this.homeT > 2.6) this.iris = Math.max(0.3, 1 - (this.homeT - 2.6) / 0.7);
      if (this.homeT > 3.4) {
        this.state = "results";
        this.stateT = 0;
      }
      return;
    }
    if (st === "results" && this.results) {
      // one chime per star, in time with the stars popping in on the results panel
      const R = this.results;
      while (this.starsSounded < R.stars && this.stateT > 0.3 + this.starsSounded * 0.35) {
        this.starsSounded++;
        this.sound("star", null, this.starsSounded);
        if (this.starsSounded === 3 && R.extraLife) this.sound("extraLife");
      }
    }
    if (st === "results" || st === "gameover") {
      this.fx.update(dt);
      this.updateCamera(dt);
      this.updateAmbient(dt);
      if (st === "gameover") this.updateWorld(dt * 0.25, null, false, true);
    }
  }

  updateWorld(dt: number, keys: ReadonlySet<string> | null, demo = false, frozen = false): void {
    const p = this.puppy;
    this.fx.update(dt);
    this.updateAmbient(dt);
    this.updateCamera(dt);
    this.flash = Math.max(0, this.flash - dt * 2.5);
    this.shake = Math.max(0, this.shake - dt * 30);
    // only things near the view are simulated; the near lists are refreshed twice a second
    this.nearT -= dt;
    if (this.nearT <= 0) {
      this.nearT = 0.5;
      this.nearCats = this.cats.filter((c) => c.distTo(p) < ACTIVE_R + 8);
      this.nearPigs = this.pigs.filter((g) => g.distTo(p) < ACTIVE_R + 8);
      this.nearBones = this.bones.filter((b) => wdist(b.x, b.y, p.x, p.y) < ACTIVE_R + 8);
    }
    this.active = this.nearCats.filter((c) => !c.gone && c.distTo(p) < ACTIVE_R);
    if (this.hitstop > 0) {
      this.hitstop -= dt;
      return;
    }
    if (frozen) {
      for (const cat of this.active) cat.animT += dt;
      return;
    }
    let move: [number, number];
    if (demo || this.autoplay) {
      const pilot = demo ? this.demoPilot : this.pilot;
      const [mv, bark] = pilot.control(this, dt);
      move = mv;
      if (bark) this.doBark();
      if (pilot.wantJump) p.tryJump();
    } else {
      move = this.moveVector(keys ?? new Set());
    }
    this.arrowT = Math.max(0, this.arrowT - dt);
    if (this.arrowT <= 0 && this.rng.random() < dt / 30.0) this.arrowT = 2.0;
    p.update(dt, move, this.level);
    for (const ev of p.events) {
      if (ev === "zap") {
        const [sx, sy] = toScreen(p.ux, p.uy, 0.3);
        this.fx.zap(sx, sy);
        this.fx.textPop(sx, sy - 40, "BZZT!", [150, 220, 255], 22);
        this.shake = Math.max(this.shake, 7);
        this.flashCol = [140, 200, 255];
        this.flash = 0.6;
        this.worldSound("zap", sx);
        this.log.push([this.t, "zap"]);
      } else if (ev === "jump") {
        const [sx, sy] = toScreen(p.ux, p.uy);
        this.fx.puff(sx, sy + 2, 3, 10);
        this.worldSound("jump", sx);
      } else if (ev === "gate") {
        const [sx, sy] = toScreen(p.ux, p.uy);
        this.fx.puff(sx, sy, 1);
        this.worldSound("gate", sx);
      } else if ((ev === "boing" || ev === "hop") && !p.chain.length && p.chainTarget === null) {
        const [sx, sy] = toScreen(p.ux, p.uy, 0.3);
        this.fx.textPop(sx, sy - 30, "BOING!", [255, 190, 220], 22);
        this.fx.puff(sx, sy + 10, 6, 16);
        this.worldSound("boing", sx);
      } else if (ev === "trough" && !demo) {
        this.splash(p.x, p.y);
        this.gameOver("Splash! Into the pig trough!");
        p.events.length = 0;
        return;
      } else if (ev === "trough") {
        p.invuln = 2.0;
      }
    }
    p.events.length = 0;
    this.updatePigs(dt);
    this.updateSheep(dt);
    this.sheepContacts(p);
    this.pigContacts(p, true, demo);
    this.catLandings(p);
    this.catFeuds(dt);
    if (this.state !== "play" && !demo) return;
    if (p.speed > 1.2 && p.z === 0) {
      p.stepT -= dt;
      if (p.stepT <= 0) {
        p.stepT = 0.11;
        const [sx, sy] = toScreen(p.ux, p.uy);
        if (p.hidden) this.fx.rustle(sx, sy - 6);
        else this.fx.puff(sx - Math.cos(p.facing) * 8, sy + 2);
      }
    }
    for (const b of [...this.nearBones]) {
      if (wdist(b.x, b.y, p.x, p.y) < 0.45) {
        this.bones.splice(this.bones.indexOf(b), 1);
        this.nearBones.splice(this.nearBones.indexOf(b), 1);
        this.bonesGot++;
        const gain = 100;
        this.score += gain;
        const [sx, sy] = this.scr(b.x, b.y, 0.3);
        this.fx.sparkles(sx, sy, 14);
        this.fx.textPop(sx, sy - 20, `+${gain}`);
        this.log.push([this.t, "bone"]);
        this.arrowT = 3.0;
        p.eatBone();
        this.fx.textPop(sx, sy - 70, "zoom!", [255, 220, 120], 18);
        if (this.bonesGot === 5) this.fx.textPop(sx, sy - 46, "5 bones!", [150, 240, 255], 24);
        this.worldSound(this.bonesGot === 5 ? "bone5" : "bone", sx, this.bonesGot);
      }
    }
    // the odd glint on a bone (pygame did this while drawing)
    for (const b of this.nearBones) {
      const [sx, sy] = this.scr(b.x, b.y);
      if (this.onScreen(sx, sy, this.cam, 40) && this.rng.random() < 0.02) {
        const [sx2, sy2] = this.scr(b.x, b.y, 0.35);
        this.fx.sparkles(sx2 + this.rng.uniform(-10, 10), sy2, 1, 20);
      }
    }
    for (const cat of this.active) {
      cat.update(dt, this.level, p);
      for (const ev of cat.events) {
        if (ev === "alert") {
          this.log.push([this.t, "spotted"]);
          this.worldSound("spotted", this.scr(cat.x, cat.y)[0]);
        }
        else if (ev === "hiss") {
          const [cx, cy] = this.scr(cat.x, cat.y, 0.9 * cat.size);
          this.fx.textPop(cx, cy - 10, "HSSS!", [255, 150, 120], 16);
          this.worldSound("hiss", cx);
        } else if (ev === "groggy") {
          const [cx, cy] = this.scr(cat.x, cat.y, 1.0);
          this.fx.textPop(cx, cy - 10, "?!", [255, 240, 160], 22);
          this.worldSound("mrrp", cx);
        } else if (ev === "boing") {
          const [cx, cy] = this.scr(cat.x, cat.y, 0.3);
          this.fx.textPop(cx, cy - 30, "boing", [255, 190, 220], 18);
          this.worldSound("boing", cx, 1);
        } else if (ev === "trough") {
          this.splash(cat.x, cat.y);
          const [cx, cy] = this.scr(cat.x, cat.y, 0.3);
          this.fx.textPop(cx, cy - 40, "SPLOSH!", [210, 190, 120], 22);
          this.log.push([this.t, "cat_trough"]);
        } else if (ev === "zap") {
          const [cx, cy] = this.scr(cat.x, cat.y, 0.3);
          this.fx.zap(cx, cy);
          this.fx.textPop(cx, cy - 40, "BZZT!", [150, 220, 255], 20);
          this.worldSound("zapSmall", cx);
          this.log.push([this.t, "cat_zap"]);
        }
      }
      cat.events.length = 0;
      if (p.invuln <= 0 && cat.touches(p)) {
        if (demo) {
          p.invuln = 2.0;
          for (const c of this.active) c.startle();
        } else {
          this.caught(cat);
          break;
        }
      }
      if (!cat.gone && !cat.launch) this.pigContacts(cat, false, demo);
      if (cat.state === "sleep" && this.rng.random() < dt * 0.9) {
        const [cx, cy] = this.scr(cat.x, cat.y, 0.45);
        this.fx.zzz(cx + 10, cy);
      }
    }
    if (this.active.some((c) => c.gone)) this.cats = this.cats.filter((c) => !c.gone);
    const [dx, dy] = this.level.doorPos;
    if (wdist(p.x, p.y, dx, dy) < 0.5) {
      if (demo) {
        this.startLevel(this.rng.randint(1, 5), true);
        return;
      }
      this.arriveHome();
    }
  }

  caught(cat: Cat): void {
    const p = this.puppy;
    this.lives--;
    this.hits++;
    p.hurtT = 0.7;
    p.invuln = 2.6;
    p.loseBoost();
    const dx = wd(cat.x, p.x);
    const dy = wd(cat.y, p.y);
    const d = Math.hypot(dx, dy) || 1;
    p.vx = (dx / d) * 4.5;
    p.vy = (dy / d) * 4.5;
    this.hitstop = 0.16;
    this.shake = 12;
    this.flash = 1.0;
    this.flashCol = [255, 60, 60];
    const [sx, sy] = toScreen(p.ux, p.uy, 0.5);
    this.fx.starsBurst(sx, sy, 8);
    if (this.lives > 0) this.worldSound("caught", sx);
    for (const c of this.active) if (c.state === "chase" || c.state === "alert" || c === cat) c.startle();
    cat.ignore = 3.5;
    this.log.push([this.t, "caught", this.lives]);
    if (this.lives <= 0) this.gameOver("Caught by the cats!");
  }

  gameOver(msg: string): void {
    this.deathMsg = msg;
    this.state = "gameover";
    this.stateT = 0;
    this.puppy.hurtT = 99;
    this.log.push([this.t, "gameover", msg]);
    if (!this.demo) this.sound("gameover");
    if (this.score > this.best) {
      this.best = this.score;
      this.storage.saveBest(this.best);
    }
  }

  splash(x: number, y: number): void {
    const [sx, sy] = this.scr(x, y, 0.2);
    for (let i = 0; i < 16; i++) {
      const a = this.rng.uniform(0, 2 * Math.PI);
      const sp = this.rng.uniform(30, 120);
      this.fx.add("spark", sx, sy, Math.cos(a) * sp, Math.sin(a) * sp * 0.5 - 90, { life: this.rng.uniform(0.3, 0.7) });
    }
    this.fx.rippleAt(sx, sy);
    this.shake = Math.max(this.shake, 6);
    this.worldSound("splash", sx);
  }

  /** Coming down on a cat's back: boing-boing-boing, and now that cat is furious. */
  catLandings(p: Puppy): void {
    if (p.launch) return;
    const jumping = p.jumpT > 0 && p.z >= 0.05;
    for (const cat of this.active) {
      if (cat.gone || cat.launch || cat.zapT > 0) continue;
      const d = wdist(cat.x, cat.y, p.x, p.y);
      const reach = 0.5 * Math.sqrt(cat.size);
      // land on any cat, or simply run into a sleeping one: up you go
      if (d < reach && (jumping || (cat.state === "sleep" && p.speed > 0.6))) {
        p.bounceOffCat();
        cat.trampled();
        const [sx, sy] = this.scr(cat.x, cat.y, 0.6);
        this.fx.textPop(sx, sy - 20, "MRRAOW!", [255, 120, 100], 20);
        this.worldSound("mrraow", sx);
        this.fx.starsBurst(sx, sy, 5);
        this.log.push([this.t, "trampled_cat"]);
        return;
      }
    }
  }

  updatePigs(dt: number): void {
    const p = this.puppy;
    this.activePigs = [];
    this.farPigT += dt;
    if (this.farPigT >= 1.0) {
      // far-away pigs only need their clocks run (sleep -> eat -> curious ...): once a second
      const near = new Set(this.nearPigs);
      for (const pig of this.pigs) if (!near.has(pig)) pig.update(this.farPigT, this.level, p, false);
      this.farPigT = 0;
    }
    for (const pig of this.nearPigs) {
      const act = pig.distTo(p) < ACTIVE_R;
      pig.update(dt, this.level, p, act);
      if (act) this.activePigs.push(pig);
      for (const ev of pig.events) {
        if (ev === "zap" && act) {
          const [sx, sy] = this.scr(pig.x, pig.y, 0.3);
          this.fx.zap(sx, sy);
          this.fx.textPop(sx, sy - 40, "BZZT! oink!", [150, 220, 255], 18);
          this.worldSound("zapSmall", sx);
          this.worldSound("oink", sx, 1);
        }
      }
      pig.events.length = 0;
    }
  }

  updateSheep(dt: number): void {
    const p = this.puppy;
    this.activeSheep = [];
    for (const f of this.flocks) {
      const m = f.members[0];
      if (wdist(m.x, m.y, p.x, p.y) < ACTIVE_R + 6) {
        f.update(dt, this.level);
        this.activeSheep.push(...f.members);
      }
    }
    const hit = p.chainHit;
    if (hit !== null) {
      p.chainHit = null;
      this.sheepBoing(hit);
    }
  }

  sheepBoing(sh: Sheep): void {
    const p = this.puppy;
    sh.boing();
    this.sheepCombo++;
    const gain = 25 * this.sheepCombo;
    this.score += gain;
    const [sx, sy] = this.scr(sh.x, sh.y, 0.8);
    const word = this.rng.choice(["BAA!", "baa!", "BAAA!", "meh!", "boing!"]);
    this.fx.textPop(sx, sy - 10, word, [255, 255, 255], 18 + Math.min(10, this.sheepCombo * 2));
    this.fx.textPop(sx + 24, sy - 34, `+${gain}`, [255, 230, 130], 16);
    this.fx.puff(sx, sy + 20, 5, 14);
    this.worldSound("baa", sx, this.sheepCombo);
    this.shake = Math.max(this.shake, 2 + this.sheepCombo);
    if (!p.chain.length) this.fx.textPop(sx, sy - 60, `SHEEP x${this.sheepCombo}!`, [255, 200, 120], 26);
  }

  /** Bump into or land on a sheep: pinball through the flock, flung out past the last one. */
  sheepContacts(p: Puppy): void {
    if (p.chain.length || p.launch || p.zapT > 0) return;
    for (const sh of this.activeSheep) {
      if (wdist(sh.x, sh.y, p.x, p.y) > 0.5) continue;
      if (p.jumpT <= 0 && p.speed < 0.3) continue;
      const f = sh.flock!;
      this.sheepCombo = 0;
      this.sheepBoing(sh);
      // a random tour of flock-mates, each within 5 tiles of the previous
      const order: Sheep[] = [];
      let cur = sh;
      const pool = f.members.filter((m) => m !== sh);
      this.rng.shuffle(pool);
      const want = this.rng.randint(Math.max(2, Math.floor(f.members.length / 2)), f.members.length - 1 + 2);
      while (pool.length && order.length < want) {
        const nxt = pool.find((m) => wdist(m.x, m.y, cur.x, cur.y) <= 5);
        if (!nxt) break;
        pool.splice(pool.indexOf(nxt), 1);
        order.push(nxt);
        cur = nxt;
        if (this.rng.random() < 0.25 && order.length && order.length < want) {
          order.push(order.length > 1 ? order[order.length - 2] : sh); // ping-pong back sometimes
          cur = order[order.length - 1];
        }
      }
      // exit: past the edge sheep, away from the flock centre
      const [cx, cy] = f.centroid();
      const dx = wd(cx, cur.x);
      const dy = wd(cy, cur.y);
      const d = Math.hypot(dx, dy);
      let ang = d > 0.3 ? Math.atan2(dy, dx) : this.rng.uniform(0, 2 * Math.PI);
      ang += this.rng.uniform(-0.5, 0.5);
      const dist = this.rng.uniform(2.5, 4.0);
      const exit: Pt = [mod(cur.x + Math.cos(ang) * dist, N), mod(cur.y + Math.sin(ang) * dist, N)];
      p.startChain([...order, exit]);
      f.panicT = 3.0;
      f.heading = ang + Math.PI; // the flock scatters the other way, then settles
      this.log.push([this.t, "sheep_chain", order.length + 1]);
      return;
    }
  }

  /** Cats that casually spot each other arch up, hiss, and stalk off apart. */
  catFeuds(dt: number): void {
    this.feudT -= dt;
    if (this.feudT > 0) return;
    this.feudT = 0.25;
    const calm = this.active.filter(
      (c) => (c.state === "patrol" || c.state === "sit") && c.hissCd <= 0 && !c.launch && c.zapT <= 0,
    );
    for (let i = 0; i < calm.length; i++) {
      const a = calm[i];
      for (const b of calm.slice(i + 1)) {
        if (b.state === "hiss" || a.state === "hiss") continue;
        const dx = wd(a.x, b.x);
        const dy = wd(a.y, b.y);
        const d = Math.hypot(dx, dy);
        if (d > Math.max(a.view, b.view) || d < 0.05) continue;
        let seen = false;
        for (const [me, ang] of [
          [a, Math.atan2(dy, dx)],
          [b, Math.atan2(-dy, -dx)],
        ] as [Cat, number][]) {
          if (d <= me.view && Math.abs(mod(ang - me.facing + Math.PI, 2 * Math.PI) - Math.PI) < me.fov) seen = true;
        }
        if (seen && this.level.lineOfSight(a.x, a.y, b.x, b.y)) {
          a.hissAt(b);
          b.hissAt(a);
        }
      }
    }
  }

  /** Pigs are solid on the ground; landing on one launches you, with consequences. */
  pigContacts(who: Puppy | Cat, isPuppy: boolean, demo: boolean): void {
    for (const pig of this.activePigs) {
      const dx = wd(pig.x, who.x);
      const dy = wd(pig.y, who.y);
      if (Math.abs(dx) > 0.7 || Math.abs(dy) > 0.7 || pig.zapT > 0) continue;
      const d = Math.hypot(dx, dy) || 0.01;
      if (d > 0.52 || who.launch) continue;
      let airborne = who.jumpT > 0 && who.z > 0.12;
      if (isPuppy && !airborne && pig.state !== "eat" && (who as Puppy).speed > 0.6) airborne = true; // run into a pig that isn't eating
      if (!isPuppy && !airborne) {
        const cat = who as Cat;
        // a hurrying cat hops onto the pig unless it notices the trough danger
        if ((cat.state === "chase" || cat.state === "search" || cat.state === "alert") && !(pig.state === "eat" && cat.wary()))
          airborne = true;
      }
      if (airborne) {
        const [sx, sy] = this.scr(pig.x, pig.y, 0.5);
        if (pig.state === "eat" && pig.trough !== null) {
          const tx = ccol(pig.trough) + 0.5;
          const ty = crow(pig.trough) + 0.5;
          if (isPuppy) {
            const pup = who as Puppy;
            if (demo) {
              pup.invuln = 2.0;
              continue;
            }
            pup.shift(wd(pup.x, tx), wd(pup.y, ty));
            this.splash(tx, ty);
            this.gameOver("Splash! Into the pig trough!");
          } else {
            const cat = who as Cat;
            cat.x = mod(tx, N);
            cat.y = mod(ty, N);
            cat.gone = true;
            cat.events.push("trough");
          }
          return;
        }
        this.fx.textPop(sx, sy - 18, "oink!", [255, 170, 190], 16);
        this.worldSound("oink", sx);
        if (pig.state === "sleep") pig.wake();
        else pig.sleep();
        who.bounceOffPig();
        return;
      }
      if (who.z < 0.12) {
        const push = 0.52 - d + 0.06;
        if (isPuppy) {
          const pup = who as Puppy;
          const nx = mod(pup.x + (dx / d) * push, N);
          const ny = mod(pup.y + (dy / d) * push, N);
          if (!pup.blockedAt(nx, ny, this.level)) pup.shift((dx / d) * push, (dy / d) * push);
        } else {
          // pygame pushed cats anywhere, so a pig could shove a cat into the next cell and its
          // walk to the next path cell then cut a corner through a bush: keep the cat in its cell
          const nx = mod(who.x + (dx / d) * push, N);
          const ny = mod(who.y + (dy / d) * push, N);
          if (cellOf(nx, ny) === cellOf(who.x, who.y)) {
            who.x = nx;
            who.y = ny;
          }
        }
      }
    }
  }

  arriveHome(): void {
    this.state = "home";
    this.homeT = 0;
    const p = this.puppy;
    p.happy = true;
    p.vx = p.vy = 0;
    const [hx, hy] = this.scr(this.level.doorPos[0], this.level.doorPos[1], 0.8);
    this.fx.confetti(hx, hy - 30, 90);
    this.fx.hearts(hx, hy, 8);
    this.sound("home", hx);
    this.starsSounded = 0;
    const homeBonus = 500 + 100 * this.levelNum;
    const timeBonus = Math.max(0, Math.trunc(120 - this.levelTime)) * 5;
    const nohit = this.hits === 0 ? 300 : 0;
    const allb = this.bonesGot >= 5 ? 250 : 0;
    const stars = 1 + (this.bonesGot >= 5 ? 1 : 0) + (this.hits === 0 ? 1 : 0);
    this.score += homeBonus + timeBonus + nohit + allb;
    if (stars === 3 && this.lives < 5) this.lives++;
    this.results = { home: homeBonus, time: timeBonus, nohit, allb, stars, bones: this.bonesGot, extraLife: stars === 3 };
    if (this.score > this.best) {
      this.best = this.score;
      this.storage.saveBest(this.best);
    }
    this.log.push([this.t, "home", this.levelNum, Math.round(this.levelTime * 10) / 10, stars]);
  }

  /** Soft camera: the view only glides once the puppy leaves a central box. */
  updateCamera(dt: number): void {
    const p = this.puppy;
    const [sx, sy] = toScreen(p.ux, p.uy, 0.3);
    let cx = this.cam[0] + SW / 2;
    const cy = this.cam[1] + SH / 2 + 10;
    if (this.state === "results" || (this.state === "home" && this.homeT > 2.0)) cx -= SW * 0.22;
    const bx = SW * 0.16;
    const by = SH * 0.13;
    let tx = 0;
    let ty = 0;
    if (sx - cx > bx) tx = sx - cx - bx;
    else if (cx - sx > bx) tx = sx - cx + bx;
    if (sy - cy > by) ty = sy - cy - by;
    else if (cy - sy > by) ty = sy - cy + by;
    if (this.state === "home" || this.state === "results" || this.state === "intro") {
      tx = sx - cx;
      ty = sy - cy;
    }
    const k = Math.min(1, dt * 3.2);
    this.cam[0] += tx * k;
    this.cam[1] += ty * k;
  }

  spawnAmbient(initial = false): void {
    const [cx, cy] = this.cam;
    if (this.phase.light) this.fx.firefly(cx + this.rng.uniform(0, SW), cy + this.rng.uniform(0, SH));
    else {
      const x = cx + (initial ? this.rng.uniform(0, SW) : -20);
      this.fx.leaf(x, cy + this.rng.uniform(0, SH));
    }
  }

  updateAmbient(dt: number): void {
    this.ambientT -= dt;
    if (this.ambientT <= 0) {
      this.ambientT = this.phase.light ? this.rng.uniform(0.3, 0.8) : this.rng.uniform(0.7, 1.6);
      this.spawnAmbient();
    }
    // cull particles that drifted far from the view
    const [cx, cy] = this.cam;
    if (this.fx.p.length > 60)
      this.fx.p = this.fx.p.filter((q) => -400 < q.x - cx && q.x - cx < SW + 400 && -400 < q.y - cy && q.y - cy < SH + 400);
    const [hx, hy] = this.level.housePos;
    const [sx, sy] = this.scr(hx - 0.35, hy - 0.35, 1.58);
    if (this.onScreen(sx, sy, this.cam, 200)) {
      this.smokeT -= dt;
      if (this.smokeT <= 0) {
        this.smokeT = 0.35;
        this.fx.chimney(sx, sy);
      }
    }
    const ponds = this.rng.random() < dt * 2.0 ? this.near("pond", 2) : null;
    if (ponds && ponds.length) {
      const c = this.rng.choice(ponds);
      const [px, py] = this.scr(ccol(c) + this.rng.uniform(0.2, 0.8), crow(c) + this.rng.uniform(0.2, 0.8));
      if (this.onScreen(px, py, this.cam, 0)) this.fx.rippleAt(px, py);
    }
  }

  doorOpen(): boolean {
    return (this.state === "home" || this.state === "results") && (this.state === "results" || this.homeT > 1.2);
  }

  // ------------------------------------------------------------------
  // static scenery index (used by drawing and ambient effects)
  // ------------------------------------------------------------------
  /** Bucket static scenery by 8x8-tile blocks so drawing only looks near the camera. */
  buildIndex(): void {
    const B = IDX_B;
    const M = N / B;
    this.grid = new Map();
    const lv = this.level;
    const add = (kind: StaticKind, item: number, x: number, y: number) => {
      const key = `${kind}:${mod(Math.floor(x / B), M)}:${mod(Math.floor(y / B), M)}`;
      let a = this.grid.get(key);
      if (!a) this.grid.set(key, (a = []));
      a.push(item);
    };
    for (const c of lv.tallGrass) add("grass", c, ccol(c), crow(c));
    for (const c of lv.pond) add("pond", c, ccol(c), crow(c));
    for (const c of lv.troughs) add("trough", c, ccol(c), crow(c));
    for (const e of lv.fences) {
      const [, x, y] = edgeParts(e);
      add("fence", e, x, y);
    }
    for (const g of lv.gatePosts) add("gate", g, Math.floor(g / N), g % N);
  }

  /** Scenery of one kind in the blocks around the camera centre. */
  near(kind: StaticKind, r = 3): number[] {
    const B = IDX_B;
    const M = N / B;
    const cx = this.cam[0] + SW / 2;
    const cy = this.cam[1] + SH / 2;
    const a = cx / (TW / 2);
    const b = cy / (TH / 2);
    const wx = mod((a + b) / 2, N);
    const wy = mod((b - a) / 2, N);
    const bx = Math.floor(Math.floor(wx) / B);
    const by = Math.floor(Math.floor(wy) / B);
    const out: number[] = [];
    for (let i = -r; i <= r; i++)
      for (let j = -r; j <= r; j++) {
        const items = this.grid.get(`${kind}:${mod(bx + i, M)}:${mod(by + j, M)}`);
        if (items) out.push(...items);
      }
    return out;
  }

  /** Static scenery near the camera with unwrapped world + screen positions.
   * Recomputed only when the camera enters another 8x8 block (or a new level). */
  staticVis(kind: StaticKind): VisItem[] {
    const B = IDX_B;
    const cx = this.cam[0] + SW / 2;
    const cy = this.cam[1] + SH / 2;
    const a = cx / (TW / 2);
    const b = cy / (TH / 2);
    const key = `${Math.floor(Math.trunc((a + b) / 2) / B)}:${Math.floor(Math.trunc((b - a) / 2) / B)}:${this.levelSerial}`;
    if (this.visKey !== key) {
      this.visKey = key;
      this.vis = new Map();
    }
    let v = this.vis.get(kind);
    if (!v) {
      v = [];
      if (kind === "grass" || kind === "trough" || kind === "pond") {
        for (const c of this.near(kind)) {
          const [ix, iy] = this.img(ccol(c) + 0.5, crow(c) + 0.5);
          const [sx, sy] = toScreen(ix, iy);
          v.push([ix, iy, sx, sy, c]);
        }
      } else if (kind === "fence") {
        for (const e of this.near("fence")) {
          const [k, x, y] = edgeParts(e);
          const [x1, y1] = k === "v" ? [x, y + 1] : [x + 1, y];
          const [ix, iy] = this.img(x, y);
          const jx = ix + (x1 - x);
          const jy = iy + (y1 - y);
          const [sx, sy] = toScreen(ix, iy);
          v.push([(ix + jx) / 2, (iy + jy) / 2, sx, sy, e]);
        }
      } else {
        for (const g of this.near("gate")) {
          const [ix, iy] = this.img(Math.floor(g / N), g % N);
          const [sx, sy] = toScreen(ix, iy);
          v.push([ix, iy, sx, sy, g]);
        }
      }
      this.vis.set(kind, v);
    }
    return v;
  }
}
