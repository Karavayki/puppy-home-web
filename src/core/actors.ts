/** The puppy, cats, pigs and sheep: movement, animation state and AI (from pup/actors.py). */
import { Rng } from "./rng";
import {
  type Cell,
  type Level,
  type Pt,
  N,
  ccol,
  cellOf,
  cid,
  crow,
  findPath,
  mod,
  neighbors4,
  wd,
  wdist,
} from "./world";

export const TAU = 2 * Math.PI;

export function angDiff(a: number, b: number): number {
  return mod(a - b + Math.PI, TAU) - Math.PI;
}

export function dirIndex(ang: number): number {
  return mod(Math.round(ang / (TAU / 8)), 8);
}

export type SpriteKey = [string, number, number];

export interface Positioned {
  x: number;
  y: number;
}

// ---------------------------------------------------------------------------
export class Puppy {
  static readonly RADIUS = 0.2;
  static readonly SPEED = 2.7; // tiles / s
  static readonly ACCEL = 22.0;
  static readonly FRICTION = 16.0;
  static readonly JUMP_TIME = 1.1; // plain jump: twice as long and high as it used to be
  static readonly JUMP_H = 1.0;
  static readonly BOOST_TIME = 20.0;
  readonly SPEED = Puppy.SPEED;

  x: number;
  y: number;
  ux: number; // unwrapped position (camera continuity)
  uy: number;
  vx = 0;
  vy = 0;
  facing = Math.PI / 4; // toward the viewer
  animT = 0;
  invuln = 0;
  barkCd = 0;
  barkT = 0;
  hurtT = 0;
  happy = false;
  idleT = 0;
  hidden = false;
  stepT = 0;
  visible = true;
  jumpT = 0; // >0 while in the air
  jumpCd = 0;
  zapT = 0; // >0 while knocked down by a fence
  slowT = 0; // squeezing through a gate
  events: string[] = [];
  boneN = 0; // bones in the current streak (each: +0.4 size)
  boostT = 0; // 20 s after the last bone, fading linearly
  hops: number[] = []; // remaining bounce scales after a pig/cat launch
  chain: (Sheep | Pt)[] = []; // sheep pinball: remaining targets (sheep, then an exit point)
  chainHit: Sheep | null = null; // the sheep just landed on (game reads and clears it)
  chainTarget: Sheep | null = null;
  jumpLen = 1.1;
  jumpH = 1.0;
  launch: [number, number] | null = null; // (vx, vy) while flying off a pig or cat

  constructor(x: number, y: number) {
    this.x = x;
    this.y = y;
    this.ux = x;
    this.uy = y;
  }

  get boost(): number {
    return this.boostT / Puppy.BOOST_TIME;
  }
  get size(): number {
    return 1.0 + 0.4 * this.boneN * this.boost;
  }
  get speedMult(): number {
    return 1.0 + 1.0 * this.boost; // up to twice the normal top speed
  }

  eatBone(): void {
    this.boneN = this.boostT > 0 ? Math.min(this.boneN + 1, 4) : 1;
    this.boostT = Puppy.BOOST_TIME;
  }

  loseBoost(): void {
    this.boostT = 0;
    this.boneN = 0;
  }

  get z(): number {
    if (this.jumpT <= 0) return 0;
    const k = 1 - this.jumpT / this.jumpLen;
    return Math.sin(Math.PI * k) * this.jumpH;
  }

  get falling(): boolean {
    return this.jumpT > 0 && this.jumpT < this.jumpLen * 0.5;
  }

  private startLaunch(hops: number[]): void {
    const sp = Math.hypot(this.vx, this.vy);
    const top = Puppy.SPEED * this.speedMult;
    let vx: number;
    let vy: number;
    if (sp < 0.5) {
      vx = Math.cos(this.facing) * top;
      vy = Math.sin(this.facing) * top;
    } else {
      const v = Math.max(sp, top * 0.9);
      vx = (this.vx / sp) * v;
      vy = (this.vy / sp) * v;
    }
    this.launch = [vx, vy];
    this.hops = [...hops];
    this.nextHop();
    this.events.push("boing");
  }

  private nextHop(): void {
    const k = this.hops.length ? this.hops.shift()! : 0.3;
    this.jumpLen = this.jumpT = Puppy.JUMP_TIME * 3 * k;
    this.jumpH = Puppy.JUMP_H * 2.0 * Math.min(1.0, k + 0.2);
    this.jumpCd = this.jumpLen + 0.15;
  }

  /** One ballistic hop that lands exactly on (tx, ty) after T seconds. */
  hopTo(tx: number, ty: number, T: number, h: number): void {
    const dx = wd(this.x, tx);
    const dy = wd(this.y, ty);
    this.launch = [dx / T, dy / T];
    if (Math.hypot(dx, dy) > 0.05) this.facing = Math.atan2(dy, dx);
    this.jumpLen = this.jumpT = T;
    this.jumpH = h;
    this.jumpCd = T + 0.15;
    this.invuln = Math.max(this.invuln, T + 0.3);
  }

  /** Sheep pinball: bounce sheep to sheep, then get flung out past the flock. */
  startChain(targets: (Sheep | Pt)[]): void {
    this.hops = [];
    this.chain = [...targets];
    this.chainNext();
    this.events.push("boing");
  }

  private chainNext(): void {
    const t = this.chain.shift()!;
    if (Array.isArray(t)) {
      // the exit: a big throw out of the flock
      this.hopTo(t[0], t[1], 1.0, 1.5);
      this.chainTarget = null;
    } else {
      this.hopTo(t.x, t.y, Puppy.rngHop(), 1.0 + 0.4 * (this.chain.length % 2));
      this.chainTarget = t;
    }
  }

  static rngHop(): number {
    return 0.45 + Math.random() * 0.2;
  }

  /** Pig: a launch three times a jump, then one more smaller bounce. */
  bounceOffPig(): void {
    this.startLaunch([1.0, 0.5]);
  }

  /** Sleeping cat: twice as many bounces as a pig. */
  bounceOffCat(): void {
    this.startLaunch([1.0, 0.7, 0.5, 0.35]);
  }

  tryJump(): boolean {
    if (this.jumpT > 0 || this.jumpCd > 0 || this.zapT > 0 || this.hurtT > 0) return false;
    this.jumpLen = this.jumpT = Puppy.JUMP_TIME;
    this.jumpH = Puppy.JUMP_H;
    this.launch = null;
    this.hops = [];
    this.jumpCd = Puppy.JUMP_TIME + 0.1;
    this.events.push("jump");
    return true;
  }

  get speed(): number {
    return Math.hypot(this.vx, this.vy);
  }

  update(dt: number, move: readonly [number, number], level: Level): void {
    let [mx, my] = move;
    let mag = Math.hypot(mx, my);
    const wasAir = this.jumpT > 0;
    this.jumpT = Math.max(0, this.jumpT - dt);
    this.boostT = Math.max(0, this.boostT - dt);
    if (this.boostT <= 0) this.boneN = 0;
    if (wasAir && this.jumpT <= 0 && this.chainTarget !== null) {
      this.chainHit = this.chainTarget; // landed on a sheep's woolly back
      this.chainTarget = null;
    }
    if (wasAir && this.jumpT <= 0 && this.chain.length) {
      this.chainNext();
      this.events.push("hop");
    } else if (wasAir && this.jumpT <= 0) {
      // touchdown: keep bouncing while there are hops left or the spot isn't landable
      const here = cellOf(this.x, this.y);
      if (this.launch && (this.hops.length || level.blocked.has(here))) {
        this.nextHop();
        this.events.push("hop");
      } else if (level.blocked.has(here)) {
        this.jumpLen = this.jumpT = Puppy.JUMP_TIME * 0.5; // plain jump onto a bush: hop off
        this.jumpH = Puppy.JUMP_H * 0.5;
        if (!this.launch) {
          const sp = Math.hypot(this.vx, this.vy) || 1.0;
          const top = Math.max(sp, Puppy.SPEED);
          this.launch =
            sp > 0.3
              ? [(this.vx / sp) * top, (this.vy / sp) * top]
              : [Math.cos(this.facing) * Puppy.SPEED, Math.sin(this.facing) * Puppy.SPEED];
        }
        this.events.push("hop");
      } else {
        this.launch = null;
      }
    }
    this.jumpCd = Math.max(0, this.jumpCd - dt);
    this.slowT = Math.max(0, this.slowT - dt);
    if (this.zapT > 0) {
      this.zapT = Math.max(0, this.zapT - dt);
      this.vx = this.vy = 0;
      this.invuln = Math.max(this.invuln, 0.3);
      this.animT += dt;
      return;
    }
    if (this.hurtT > 0) {
      mx = my = 0;
      mag = 0;
    }
    if (this.launch && this.chainTarget !== null && this.jumpT > 0.02) {
      const t = this.chainTarget;
      this.launch = [wd(this.x, t.x) / this.jumpT, wd(this.y, t.y) / this.jumpT];
    }
    if (this.launch) {
      [this.vx, this.vy] = this.launch;
      this.move(this.vx * dt, 0, level);
      this.move(0, this.vy * dt, level);
      this.animT += dt * 2;
      this.invuln = Math.max(0, this.invuln - dt);
      this.barkCd = Math.max(0, this.barkCd - dt);
      return;
    }
    if (mag > 0) {
      mx /= mag;
      my /= mag;
      const sp = Puppy.SPEED * (this.slowT > 0 ? 0.45 : 1.0) * this.speedMult;
      const k = Math.min(1, Puppy.ACCEL * dt);
      this.vx += (mx * sp - this.vx) * k;
      this.vy += (my * sp - this.vy) * k;
      const target = Math.atan2(my, mx);
      this.facing += angDiff(target, this.facing) * Math.min(1, 16 * dt);
      this.idleT = 0;
    } else {
      const k = Math.min(1, Puppy.FRICTION * dt);
      this.vx -= this.vx * k;
      this.vy -= this.vy * k;
      this.idleT += dt;
    }
    this.move(this.vx * dt, 0, level);
    this.move(0, this.vy * dt, level);
    this.animT += dt * (1.0 + this.speed * 0.9);
    this.invuln = Math.max(0, this.invuln - dt);
    this.barkCd = Math.max(0, this.barkCd - dt);
    this.barkT = Math.max(0, this.barkT - dt);
    this.hurtT = Math.max(0, this.hurtT - dt);
    this.hidden = level.tallGrass.has(cellOf(this.x, this.y));
    if (this.jumpT <= 0 && level.troughSet.has(cellOf(this.x, this.y))) this.events.push("trough");
  }

  blockedAt(x: number, y: number, level: Level): boolean {
    if (this.launch || this.z > 0.35) return false; // flying: sail over bushes, rocks and ponds
    const r = Puppy.RADIUS;
    return (
      level.isBlockedPt(x - r, y - r) ||
      level.isBlockedPt(x + r, y - r) ||
      level.isBlockedPt(x - r, y + r) ||
      level.isBlockedPt(x + r, y + r)
    );
  }

  private move(dx: number, dy: number, level: Level): void {
    if (dx === 0 && dy === 0) return;
    const nx = this.x + dx;
    const ny = this.y + dy;
    if (!this.blockedAt(nx, ny, level)) {
      const a = cellOf(this.x, this.y);
      const b = cellOf(nx, ny);
      if (a !== b) {
        const kind = level.edgeBetween(a, b);
        if (kind === "fence" && this.z < 0.18) {
          this.zapT = 1.1;
          this.vx = -this.vx * 0.2;
          this.vy = -this.vy * 0.2;
          this.events.push("zap");
          return;
        }
        if (kind === "gate") {
          this.slowT = 0.4;
          this.events.push("gate");
        }
      }
      this.shift(dx, dy);
      return;
    }
    // corner assist: slide sideways around a corner we only clip a little
    for (const nudge of [0.06, -0.06, 0.12, -0.12]) {
      if (dx !== 0) {
        if (!this.blockedAt(nx, this.y + nudge, level) && !this.blockedAt(this.x, this.y + nudge, level)) {
          this.shift(0, Math.sign(nudge) * Math.min(Math.abs(nudge), Math.abs(dx) + 0.02));
          return;
        }
      } else if (!this.blockedAt(this.x + nudge, ny, level) && !this.blockedAt(this.x + nudge, this.y, level)) {
        this.shift(Math.sign(nudge) * Math.min(Math.abs(nudge), Math.abs(dy) + 0.02), 0);
        return;
      }
    }
    // bonk: rebound back a little; the puppy keeps facing the same way
    const back = -Math.sign(dx ? dx : dy) * 0.05;
    if (dx) {
      if (!this.blockedAt(this.x + back, this.y, level)) this.shift(back, 0);
      this.vx *= -0.35;
    } else {
      if (!this.blockedAt(this.x, this.y + back, level)) this.shift(0, back);
      this.vy *= -0.35;
    }
    if (this.launch) this.launch = dx === 0 ? [this.vx, this.vy] : [this.vx, this.launch[1]];
  }

  shift(dx: number, dy: number): void {
    this.x = mod(this.x + dx, N);
    this.y = mod(this.y + dy, N);
    this.ux += dx;
    this.uy += dy;
  }

  tryBark(): boolean {
    if (this.barkCd > 0 || this.hurtT > 0) return false;
    this.barkCd = 5.0;
    this.barkT = 0.35;
    return true;
  }

  spriteKey(): SpriteKey {
    const d = dirIndex(this.facing);
    const a = this.animT;
    if (this.happy) return ["happy", Math.floor(a * 7) % 6, d];
    if (this.zapT > 0) return ["hurt", 0, d];
    if (this.launch) return ["happy", Math.floor(a * 7) % 6, d];
    if (this.jumpT > 0) return ["run", 2, d];
    if (this.hurtT > 0) return ["hurt", 0, d];
    if (this.barkT > 0) return ["bark", 0, d];
    if (this.speed > 0.35) return ["run", Math.floor(a * 4.2) % 8, d];
    if (this.idleT > 3.0) return ["sit", Math.floor(this.idleT * 1.6) % 4, d];
    return ["idle", Math.floor(a * 3) % 8, d];
  }
}

// ---------------------------------------------------------------------------
export type CatState =
  | "patrol"
  | "sit"
  | "sleep"
  | "stunned"
  | "alert"
  | "chase"
  | "search"
  | "hiss"
  | "groggy"
  | "pounce"
  | "flee";
export type Personality = "lazy" | "prowler" | "hunter" | "guard";

const SIZE_TABLE: Record<number, [number, number]> = { 0.7: [0.45, 0.5], 1.0: [1.0, 1.0], 1.4: [1.5, 2.0], 2.0: [2.0, 3.0] };

export class Cat {
  x: number;
  y: number;
  rng: Rng;
  coat: number;
  name: string;
  personality: Personality;
  walkSpeed: number;
  runSpeed: number;
  view: number;
  fov: number;
  size: number;
  sleepMult: number;
  hissCd: number;
  facing: number;
  state: CatState = "patrol";
  timer: number;
  path: Cell[] = [];
  repath = 0;
  awareness = 0;
  lostT = 0;
  lastSeen: Pt | null = null;
  ignore = 0;
  animT: number;
  lookBase: number;
  moving = false;
  coneCache: Pt[] | null = null;
  coneT = 0;
  coneVersion = 0;
  events: string[] = [];
  jumpT = 0;
  jumpLen = 0.5;
  launch: [number, number] | null = null;
  zapT = 0;
  slowT = 0;
  gone = false;
  furyT = 0; // after a puppy lands on it: furious, sees 3x farther
  baseView: number | null = null;
  home: Cell;
  hissFrom: Pt = [0, 0];
  levelRef!: Level;

  constructor(cell: Cell, levelNum: number, coatIdx: number, rng: Rng, personality?: Personality | null) {
    this.x = ccol(cell) + 0.5;
    this.y = crow(cell) + 0.5;
    this.rng = rng;
    this.coat = coatIdx;
    this.name = `cat${coatIdx}`;
    const lazyChance = levelNum < 4 ? 0.35 : 0.2;
    this.personality = personality ?? (rng.random() < lazyChance ? "lazy" : "prowler");
    const hunter = this.personality === "hunter";
    this.walkSpeed = 0.85 + 0.05 * levelNum;
    this.runSpeed = Math.min(2.45 + 0.1 * levelNum + (hunter ? 0.25 : 0), 3.15);
    this.view = Math.min(3.5 + 0.15 * levelNum + (hunter ? 0.4 : 0), 5.0);
    this.fov = ((hunter ? 52 : 46) * Math.PI) / 180;
    // body size: kittens see only close by but nap briefly; big toms see twice as far, sleep long
    this.size = this.personality === "guard" ? 1.0 : rng.choice([0.7, 0.7, 1.0, 1.0, 1.0, 1.4, 1.4, 2.0]);
    const [vm, sm] = SIZE_TABLE[this.size];
    this.sleepMult = sm;
    this.view *= vm;
    if (this.size >= 1.4) this.runSpeed = Math.min(this.runSpeed * 1.05, 3.2);
    this.hissCd = rng.uniform(0, 3);
    this.facing = rng.uniform(0, TAU);
    this.timer = rng.uniform(0.5, 2.0);
    this.animT = rng.uniform(0, 5);
    this.lookBase = this.facing;
    this.home = cell;
    if (this.personality === "lazy" && rng.random() < 0.7) this.sleep();
    if (this.personality === "guard") {
      this.state = "sit";
      this.timer = rng.uniform(2, 4);
      this.lookBase = this.facing;
    }
  }

  // -- helpers -------------------------------------------------------
  sleep(): void {
    this.state = "sleep";
    this.timer = this.rng.uniform(21, 42) * this.sleepMult;
    this.path = [];
  }

  cell(): Cell {
    return cellOf(this.x, this.y);
  }
  distTo(p: Positioned): number {
    return wdist(this.x, this.y, p.x, p.y);
  }
  angleTo(p: Positioned): number {
    return Math.atan2(wd(this.y, p.y), wd(this.x, p.x));
  }

  canSee(p: Puppy, level: Level): boolean {
    if (this.state === "sleep" || this.state === "stunned" || this.zapT > 0) return false;
    const d = this.distTo(p);
    if (d < 0.75) return true; // smells / hears you up close
    if (d > this.view) return false;
    if (p.hidden && d > 1.0) return false;
    if (Math.abs(angDiff(this.angleTo(p), this.facing)) > this.fov) return false;
    return level.lineOfSight(this.x, this.y, p.x, p.y);
  }

  private walk(dt: number, speed: number): boolean {
    if (!this.path.length) {
      this.moving = false;
      return true;
    }
    const tx = ccol(this.path[0]) + 0.5;
    const ty = crow(this.path[0]) + 0.5;
    const dx = wd(this.x, tx);
    const dy = wd(this.y, ty);
    const d = Math.hypot(dx, dy);
    if (this.slowT > 0) speed *= 0.5;
    const step = speed * dt;
    // crossing into the next cell: fences are jumped (usually) or zap; gates slow
    const here = this.cell();
    const nxt = this.path[0];
    if (nxt !== here && d - step < 0.5 && 0.5 <= d) {
      const kind = this.levelRef.edgeBetween(here, nxt);
      if (kind === "gate") this.slowT = 0.5;
      else if (kind === "fence" && this.jumpT <= 0) {
        const skill = this.state === "chase" ? 0.93 : 0.8;
        if (this.rng.random() < skill) {
          this.jumpT = 0.5;
          this.events.push("jump");
        } else {
          this.zapT = 1.3;
          this.path = [];
          this.events.push("zap");
          return true;
        }
      }
    }
    if (d > 1e-6) this.facing += angDiff(Math.atan2(dy, dx), this.facing) * Math.min(1, 10 * dt);
    if (d <= step) {
      this.x = mod(tx, N);
      this.y = mod(ty, N);
      this.path.shift();
    } else {
      this.x = mod(this.x + (dx / d) * step, N);
      this.y = mod(this.y + (dy / d) * step, N);
    }
    this.moving = true;
    if (this.levelRef.troughSet.has(this.cell()) && this.jumpT <= 0) {
      this.gone = true;
      this.events.push("trough");
    }
    return !this.path.length;
  }

  private pickPatrol(level: Level): void {
    const here = this.cell();
    const guard = this.personality === "guard";
    const center = guard ? this.home : here;
    const rad = guard ? 2 : 5;
    for (let i = 0; i < 12; i++) {
      const dx = this.rng.randint(-rad, rad);
      const dy = this.rng.randint(-rad, rad);
      if (Math.abs(dx) + Math.abs(dy) > rad || (dx === 0 && dy === 0 && center === here)) continue;
      const c = cid(ccol(center) + dx, crow(center) + dy);
      if (level.walkable.has(c) && c !== here) {
        this.path = findPath(this.blk(level), here, c, null, 300) ?? [];
        return;
      }
    }
  }

  /** Puppy just got caught: everybody backs off for a moment. */
  startle(): void {
    this.state = "patrol";
    this.awareness = 0;
    this.ignore = 2.6;
    this.path = [];
  }

  stun(): void {
    this.state = "stunned";
    this.timer = 2.2;
    this.awareness = 0;
    this.path = [];
  }

  hearBark(p: Puppy): void {
    if (this.state === "stunned") return;
    if (this.state === "sleep") {
      this.state = "patrol";
      this.timer = 0;
    }
    this.facing = this.angleTo(p);
    this.awareness = Math.max(this.awareness, 0.65);
    this.events.push("hear");
  }

  // -- main update ---------------------------------------------------
  get z(): number {
    if (this.jumpT <= 0) return 0;
    return Math.sin(Math.PI * (1 - this.jumpT / this.jumpLen)) * (this.launch ? 1.0 : 0.45);
  }

  /** Cats can't stand each other: arch, puff the tail, hiss, then stalk off. */
  hissAt(other: Positioned): void {
    this.state = "hiss";
    this.timer = 1.6;
    this.path = [];
    this.hissFrom = [other.x, other.y];
    this.facing = Math.atan2(wd(this.y, other.y), wd(this.x, other.x));
    this.hissCd = 8.0;
    this.events.push("hiss");
  }

  private walkAway(level: Level): void {
    const [ox, oy] = this.hissFrom;
    const dx = wd(ox, this.x);
    const dy = wd(oy, this.y);
    const d = Math.hypot(dx, dy) || 1.0;
    const here = this.cell();
    for (const dist of [5, 4, 3, 2]) {
      const c = cellOf(this.x + (dx / d) * dist, this.y + (dy / d) * dist);
      if (level.walkable.has(c) && !level.troughSet.has(c)) {
        this.path = findPath(this.blk(level), here, c, null, 300) ?? [];
        if (this.path.length) return;
      }
    }
  }

  /** Bumped awake: sleepy head-shake for a second, then the chase is on. */
  wakeGroggy(p: Puppy): void {
    this.state = "groggy";
    this.timer = 1.0;
    this.path = [];
    this.facing = this.angleTo(p);
    this.events.push("groggy");
  }

  /** The puppy bounced off this cat's back: it leaps up furious. */
  trampled(): void {
    this.state = "pounce";
    this.timer = 0.3;
    this.path = [];
    this.furyT = 6.3;
    this.awareness = 1.0;
    this.events.push("trampled");
  }

  /** Cats notice the pig-trough danger only about 60% of the time. */
  wary(): boolean {
    return this.rng.random() < 0.6;
  }

  blk(level: Level) {
    return this.rng.random() < 0.6 ? level.blockedWise : level.blocked;
  }

  bounceOffPig(): void {
    this.jumpLen = this.jumpT = 1.5;
    const sp = this.runSpeed;
    this.launch = [Math.cos(this.facing) * sp, Math.sin(this.facing) * sp];
    this.path = [];
    this.events.push("boing");
  }

  get speed(): number {
    return 0;
  }

  update(dt: number, level: Level, p: Puppy): void {
    this.animT += dt;
    this.levelRef = level;
    if (this.gone) return;
    if (this.launch) {
      this.jumpT -= dt;
      const [vx, vy] = this.launch;
      this.x = mod(this.x + vx * dt, N); // sails over obstacles
      this.y = mod(this.y + vy * dt, N);
      this.animT += dt;
      if (this.jumpT <= 0 && level.blocked.has(this.cell())) {
        this.jumpLen = this.jumpT = 0.6; // can't land here: bounce on
        return;
      }
      if (this.jumpT <= 0) {
        this.launch = null;
        this.jumpT = 0;
        this.jumpLen = 0.5;
        if (level.troughSet.has(this.cell())) {
          this.gone = true;
          this.events.push("trough");
        }
      }
      return;
    }
    this.jumpT = Math.max(0, this.jumpT - dt);
    this.slowT = Math.max(0, this.slowT - dt);
    if (this.zapT > 0) {
      this.zapT -= dt;
      this.moving = false;
      if (this.zapT <= 0) {
        this.state = "patrol";
        this.awareness = 0;
      }
      return;
    }
    if (this.baseView === null) this.baseView = this.view;
    this.furyT = Math.max(0, this.furyT - dt);
    // big cats grow more interested the bigger the puppy gets: they look farther
    const bigFocus = this.size >= 1.4 ? 1.0 + 0.6 * (p.size - 1.0) : 1.0;
    this.view = this.baseView * (this.furyT > 0 ? 3.0 : 1.0) * bigFocus;
    // small cats are scared of a puppy more than twice their size: they bolt
    if (
      p.size > 2.0 * this.size &&
      !["sleep", "stunned", "flee", "hiss"].includes(this.state) &&
      this.zapT <= 0 &&
      !this.launch &&
      this.distTo(p) < 6.0
    ) {
      this.state = "flee";
      this.timer = 2.5;
      this.awareness = 0;
      this.hissFrom = [p.x, p.y];
      this.walkAway(level);
      this.events.push("flee");
    }
    if (this.state === "flee") {
      this.timer -= dt;
      this.repath -= dt;
      if (this.repath <= 0 || !this.path.length) {
        this.repath = 0.6;
        this.hissFrom = [p.x, p.y];
        this.walkAway(level);
      }
      this.walk(dt, this.runSpeed * 1.15);
      if (this.timer <= 0 && (this.distTo(p) > 6.0 || p.size <= 2.0 * this.size)) {
        this.state = "patrol";
        this.timer = 1.0;
      }
      return;
    }
    this.ignore = Math.max(0, this.ignore - dt);
    this.hissCd = Math.max(0, this.hissCd - dt);
    if (this.state === "hiss") {
      this.moving = false;
      this.timer -= dt;
      if (this.timer <= 0) {
        this.state = "patrol";
        this.timer = 2.0;
        this.walkAway(level);
      }
      return;
    }
    if (this.state === "groggy" || this.state === "pounce") {
      this.moving = false;
      this.timer -= dt;
      if (this.state === "groggy") this.facing += Math.sin(this.animT * 25) * 0.15; // shaking its head
      if (this.timer <= 0) {
        this.state = "chase";
        this.ignore = 0;
        this.lastSeen = [p.x, p.y];
        this.lostT = 0;
        this.facing = this.angleTo(p);
        this.events.push("alert");
      }
      return;
    }
    const sees = p.invuln <= 0 && this.ignore <= 0 && this.canSee(p, level);
    const st = this.state;

    if (st === "sleep") {
      this.moving = false;
      this.timer -= dt;
      const d = this.distTo(p);
      if ((d < 1.1 && p.speed > 1.0) || d < 0.6) this.awareness += dt * 1.2;
      if (d < 0.5 && p.z < 0.15) this.wakeGroggy(p);
      else if (this.awareness >= 0.5) this.wakeGroggy(p);
      else if (this.timer <= 0) {
        this.state = "patrol";
        this.timer = 0;
      }
      return;
    }

    if (st === "stunned") {
      this.moving = false;
      this.timer -= dt;
      if (this.timer <= 0) {
        this.state = "patrol";
        this.ignore = 0.8;
      }
      return;
    }

    if (st === "patrol" || st === "sit" || st === "search") {
      if (sees) {
        const d = this.distTo(p);
        let rate = d < 1.6 ? 4.0 : 2.2 + (this.view - d) * 0.45;
        if (this.size >= 1.4) rate *= 1.0 + (p.size - 1.0) * this.size; // a big puppy is a big deal to a big cat
        if (p.hidden) rate *= 0.5;
        this.awareness = Math.min(1.0, this.awareness + rate * dt);
        // turn toward the suspicious puppy
        this.facing += angDiff(this.angleTo(p), this.facing) * Math.min(1, 3 * dt);
        if (this.awareness > 0.35) this.path = [];
        if (this.awareness >= 1.0) {
          this.state = "alert";
          this.timer = 0.45;
          this.path = [];
          this.events.push("alert");
          return;
        }
      } else {
        this.awareness = Math.max(0, this.awareness - dt * 0.35);
      }
    }

    if (st === "patrol") {
      if (this.awareness > 0.35) {
        this.moving = false;
        return;
      }
      if (!this.path.length) {
        this.timer -= dt;
        this.moving = false;
        if (this.timer <= 0) {
          const r = this.rng.random();
          const sitP = this.personality === "guard" ? 0.75 : 0.45;
          if (this.personality === "lazy" && r < 0.3) this.sleep();
          else if (r < sitP) {
            this.state = "sit";
            this.timer = this.rng.uniform(1.5, 3.5) * (this.personality === "guard" ? 1.6 : 1);
            this.lookBase = this.facing;
          } else {
            this.pickPatrol(level);
            this.timer = this.rng.uniform(0.3, 1.2);
          }
        }
      } else {
        this.walk(dt, this.walkSpeed);
      }
    } else if (st === "sit") {
      this.moving = false;
      this.timer -= dt;
      this.facing = this.lookBase + Math.sin(this.animT * 1.3) * 0.9;
      if (this.timer <= 0) {
        this.state = "patrol";
        this.timer = 0;
      }
    } else if (st === "alert") {
      this.moving = false;
      this.timer -= dt;
      this.facing += angDiff(this.angleTo(p), this.facing) * Math.min(1, 8 * dt);
      if (this.timer <= 0) {
        this.state = "chase";
        this.repath = 0;
        this.lostT = 0;
        this.lastSeen = [p.x, p.y];
      }
    } else if (st === "chase") {
      if (p.invuln > 0) {
        this.startle();
        return;
      }
      if (sees) {
        this.lostT = 0;
        this.lastSeen = [p.x, p.y];
      } else {
        this.lostT += dt;
        if (this.lostT > 3.2) {
          this.state = "search";
          this.awareness = 0.6;
          const ls = this.lastSeen ?? [p.x, p.y];
          this.path = findPath(this.blk(level), this.cell(), cellOf(ls[0], ls[1]), null, 600) ?? [];
          this.timer = 2.6;
          this.events.push("lost");
          return;
        }
      }
      this.repath -= dt;
      if (this.repath <= 0) {
        this.repath = 0.28;
        const ls = this.lastSeen ?? [p.x, p.y];
        this.path = findPath(this.blk(level), this.cell(), cellOf(ls[0], ls[1]), null, 600) ?? [];
      }
      if (this.path.length) {
        this.walk(dt, this.runSpeed);
      } else {
        // same cell: pounce straight at the puppy
        const dx = wd(this.x, p.x);
        const dy = wd(this.y, p.y);
        const d = Math.hypot(dx, dy);
        if (d > 1e-3) {
          const step = Math.min(d, this.runSpeed * dt);
          const nx = this.x + (dx / d) * step;
          const ny = this.y + (dy / d) * step;
          if (!level.isBlockedPt(nx, ny)) {
            this.x = mod(nx, N);
            this.y = mod(ny, N);
          }
          this.facing = Math.atan2(dy, dx);
        }
        this.moving = true;
      }
    } else if (st === "search") {
      if (this.path.length) {
        this.walk(dt, this.walkSpeed * 1.4);
      } else {
        this.moving = false;
        this.timer -= dt;
        this.facing += dt * 2.2;
        if (this.timer <= 0) {
          this.state = "patrol";
          this.awareness = 0;
        }
      }
    }
  }

  touches(p: Puppy): boolean {
    return (
      !this.gone &&
      !this.launch &&
      !["stunned", "sleep", "groggy", "pounce", "hiss", "flee"].includes(this.state) &&
      this.zapT <= 0 &&
      p.z < 0.25 &&
      this.distTo(p) < 0.42 * Math.sqrt(this.size)
    );
  }

  // -- presentation --------------------------------------------------
  spriteKey(): SpriteKey {
    const d = dirIndex(this.facing);
    const st = this.state;
    const a = this.animT;
    if (this.zapT > 0) return ["stunned", 0, d];
    if (this.launch) return ["run", Math.floor(a * 10) % 6, d];
    if (this.jumpT > 0) return ["run", 1, d];
    if (st === "sleep") return ["sleep", Math.floor(a * 0.8) % 2, d];
    if (st === "groggy") return ["sit", [1, 3][Math.floor(a * 6) % 2], d];
    if (st === "hiss") return ["alert", Math.floor(a * 9) % 2, d]; // arched, tail lashing
    if (st === "pounce") return ["alert", Math.floor(a * 8) % 2, d];
    if (st === "stunned") return ["stunned", Math.floor(a * 3) % 2, d];
    if (st === "alert") return ["alert", Math.floor(a * 8) % 2, d];
    if ((st === "chase" || st === "flee") && this.moving) return ["run", Math.floor(a * 11) % 6, d];
    if (this.moving) return ["walk", Math.floor(a * 7 * this.walkSpeed) % 8, d];
    return ["sit", Math.floor(a * 1.2) % 4, d];
  }

  /** Vision cone polygon in world offsets (recast every 6th frame). */
  cone(level: Level, rays = 13): Pt[] | null {
    if (["sleep", "stunned", "groggy", "pounce", "hiss", "flee"].includes(this.state) || this.zapT > 0) return null;
    this.coneT -= 1;
    if (this.coneCache !== null && this.coneT > 0) return this.coneCache;
    this.coneT = 6;
    const pts: Pt[] = [[0, 0]];
    for (let i = 0; i < rays; i++) {
      const a = this.facing - this.fov + (2 * this.fov * i) / (rays - 1);
      const L = level.rayLen(this.x, this.y, a, this.view);
      pts.push([Math.cos(a) * L, Math.sin(a) * L]);
    }
    this.coneCache = pts;
    this.coneVersion++;
    return pts;
  }
}

// ---------------------------------------------------------------------------
export type PigState = "sleep" | "to_trough" | "eat" | "curious";

/** A true NPC: sleeps, eats at a trough, then waddles over to see what the fuss is about. */
export class Pig {
  static readonly RADIUS = 0.34;
  x: number;
  y: number;
  rng: Rng;
  facing: number;
  animT: number;
  path: Cell[] = [];
  repath = 0;
  moving = false;
  events: string[] = [];
  trough: Cell | null = null;
  goal: Cell | null = null;
  state: PigState | "stand" = "sleep";
  timer: number;
  zapT = 0;
  zapBack: [Cell, number] | null = null;

  constructor(cell: Cell, rng: Rng) {
    this.x = ccol(cell) + 0.5;
    this.y = crow(cell) + 0.5;
    this.rng = rng;
    this.facing = rng.uniform(0, TAU);
    this.animT = rng.uniform(0, 5);
    this.timer = rng.uniform(2, 30); // staggered: some wake soon, some later
  }

  cell(): Cell {
    return cellOf(this.x, this.y);
  }
  distTo(o: Positioned): number {
    return wdist(this.x, this.y, o.x, o.y);
  }

  sleep(): void {
    this.state = "sleep";
    this.timer = this.rng.uniform(10, 30);
    this.path = [];
  }

  wake(): void {
    this.state = "to_trough";
    this.trough = null;
    this.path = [];
  }

  update(dt: number, level: Level, puppy: Puppy, active: boolean): void {
    this.animT += dt;
    if (this.zapT > 0) {
      this.zapT -= dt;
      this.moving = false;
      if (this.zapT <= 0 && this.zapBack) {
        // back off one cell from the fence, facing away, and sleep it off
        const [cell, ang] = this.zapBack;
        if (!level.blocked.has(cell)) {
          this.x = ccol(cell) + 0.5;
          this.y = crow(cell) + 0.5;
        }
        this.facing = ang;
        this.sleep();
      }
      return;
    }
    this.timer -= dt;
    const st = this.state;
    if (st === "sleep") {
      this.moving = false;
      if (this.timer <= 0) this.wake();
      return;
    }
    if (!active) {
      // off-screen: just let the clock run
      if (st === "eat" && this.timer <= 0) {
        this.state = "curious";
        this.timer = this.rng.uniform(10, 30);
      } else if (st === "curious" && this.timer <= 0) this.sleep();
      return;
    }
    if (st === "to_trough") {
      if (this.trough === null) {
        const here = this.cell();
        if (!level.troughs.length) {
          this.sleep();
          return;
        }
        let tr = level.troughs[0];
        let best = Infinity;
        for (const t of level.troughs) {
          const d = wdist(ccol(here), crow(here), ccol(t), crow(t));
          if (d < best) {
            best = d;
            tr = t;
          }
        }
        const spots = neighbors4(tr).filter((c) => !level.blockedWise.has(c));
        if (!spots.length) {
          this.sleep();
          return;
        }
        const goal = this.rng.choice(spots);
        this.trough = tr;
        this.goal = goal;
        this.path = findPath(level.blockedWise, here, goal, null, 2500) ?? [];
        if (!this.path.length && here !== goal) {
          this.sleep();
          return;
        }
      }
      if (this.walk(dt, 1.1, level) && this.zapT <= 0) {
        this.state = "eat";
        this.timer = this.rng.uniform(6, 12);
        const t = this.trough!;
        this.facing = Math.atan2(wd(this.y, crow(t) + 0.5), wd(this.x, ccol(t) + 0.5));
      }
    } else if (st === "eat") {
      this.moving = false;
      if (this.timer <= 0) {
        this.state = "curious";
        this.timer = this.rng.uniform(10, 30);
      }
    } else if (st === "curious") {
      this.repath -= dt;
      if (this.repath <= 0 || !this.path.length) {
        this.repath = 1.2;
        const tgt = cellOf(puppy.x, puppy.y);
        this.path = findPath(level.blockedWise, this.cell(), tgt, null, 800) ?? [];
        this.path = this.path.length > 2 ? this.path.slice(0, -2) : []; // stop just short of the action
      }
      this.walk(dt, 2.0, level);
      if (this.timer <= 0) this.sleep(); // flops down right where it is
    }
  }

  private walk(dt: number, speed: number, level: Level): boolean {
    if (this.path.length && this.path[0] === this.cell()) this.path.shift();
    if (!this.path.length) {
      this.moving = false;
      return true;
    }
    const tx = ccol(this.path[0]) + 0.5;
    const ty = crow(this.path[0]) + 0.5;
    const dx = wd(this.x, tx);
    const dy = wd(this.y, ty);
    const d = Math.hypot(dx, dy);
    const step = speed * dt;
    const here = this.cell();
    const nxt = this.path[0];
    if (nxt !== here && d - step < 0.5 && 0.5 <= d && level.edgeBetween(here, nxt) === "fence") {
      // pigs don't jump: walking into the wire zaps them
      const back = cid(2 * ccol(here) - ccol(nxt), 2 * crow(here) - crow(nxt));
      this.zapBack = [back, Math.atan2(-dy, -dx)];
      this.zapT = 1.3;
      this.path = [];
      this.events.push("zap");
      return true;
    }
    if (d > 1e-6) this.facing += angDiff(Math.atan2(dy, dx), this.facing) * Math.min(1, 6 * dt);
    if (d <= step) {
      this.x = mod(tx, N);
      this.y = mod(ty, N);
      this.path.shift();
    } else {
      this.x = mod(this.x + (dx / d) * step, N);
      this.y = mod(this.y + (dy / d) * step, N);
    }
    this.moving = true;
    return !this.path.length;
  }

  spriteKey(): SpriteKey {
    const d = dirIndex(this.facing);
    const a = this.animT;
    if (this.state === "sleep") return ["sleep", Math.floor(a * 1.2) % 2, d];
    if (this.state === "eat") return ["eat", Math.floor(a * 6) % 4, d];
    if (this.moving) return ["walk", Math.floor(a * (this.state === "curious" ? 8 : 6)) % 6, d];
    return ["stand", Math.floor(a * 1.5) % 2, d];
  }
}

// ---------------------------------------------------------------------------
/** A loose band of sheep sharing a slowly wandering heading. */
export class Flock {
  members: Sheep[];
  rng: Rng;
  heading: number;
  turn = 0;
  panicT = 0;
  cx: number;
  cy: number;

  constructor(members: Sheep[], rng: Rng) {
    this.members = members;
    this.rng = rng;
    this.heading = rng.uniform(0, TAU);
    for (const s of members) s.flock = this;
    [this.cx, this.cy] = this.centroid();
  }

  centroid(): Pt {
    const ax = this.members[0].x;
    const ay = this.members[0].y;
    let sx = 0;
    let sy = 0;
    for (const s of this.members) {
      sx += wd(ax, s.x);
      sy += wd(ay, s.y);
    }
    const n = this.members.length;
    return [mod(ax + sx / n, N), mod(ay + sy / n, N)];
  }

  update(dt: number, level: Level): void {
    // heading drifts slowly (a smoothed random walk)
    this.turn += this.rng.uniform(-1, 1) * dt * 0.6;
    this.turn *= 0.98;
    this.heading += this.turn * dt;
    this.panicT = Math.max(0, this.panicT - dt);
    [this.cx, this.cy] = this.centroid();
    for (const s of this.members) s.update(dt, level, this, this.cx, this.cy);
  }
}

/** Never sleeps; ambles with its flock, keeping a little personal space. */
export class Sheep {
  static readonly RADIUS = 0.36;
  x: number;
  y: number;
  rng: Rng;
  flock: Flock | null = null;
  facing: number;
  animT: number;
  vx = 0;
  vy = 0;
  grazeT: number;
  nextGraze: number;
  boingT = 0;
  moving = false;

  constructor(x: number, y: number, rng: Rng) {
    this.x = x;
    this.y = y;
    this.rng = rng;
    this.facing = rng.uniform(0, TAU);
    this.animT = rng.uniform(0, 5);
    this.grazeT = rng.uniform(0, 4);
    this.nextGraze = rng.uniform(3, 12);
  }

  distTo(o: Positioned): number {
    return wdist(this.x, this.y, o.x, o.y);
  }

  get z(): number {
    if (this.boingT <= 0) return 0;
    return Math.sin((Math.PI * this.boingT) / 0.6) * 0.35;
  }

  boing(): void {
    this.boingT = 0.6;
  }

  update(dt: number, level: Level, flock: Flock, cx: number, cy: number): void {
    this.animT += dt;
    this.boingT = Math.max(0, this.boingT - dt);
    const panic = flock.panicT > 0;
    if (this.grazeT > 0 && !panic) {
      this.grazeT -= dt;
      this.moving = false;
      this.vx *= 0.9;
      this.vy *= 0.9;
      return;
    }
    this.nextGraze -= dt;
    if (this.nextGraze <= 0) {
      this.nextGraze = this.rng.uniform(4, 14);
      this.grazeT = this.rng.uniform(1.5, 5);
    }
    const speed = panic ? 2.2 : 0.35;
    const h = flock.heading + (panic ? this.rng.uniform(-1.2, 1.2) : 0);
    let tx = Math.cos(h) * speed;
    let ty = Math.sin(h) * speed;
    // cohesion: drift back toward the flock when straying
    const dx = wd(this.x, cx);
    const dy = wd(this.y, cy);
    const d = Math.hypot(dx, dy);
    if (d > 2.0 && !panic) {
      tx += (dx / d) * 0.35 * Math.min(1, d - 2.0);
      ty += (dy / d) * 0.35 * Math.min(1, d - 2.0);
    }
    // separation: not too close to the others
    for (const o of flock.members) {
      if (o === this) continue;
      const ox = wd(o.x, this.x);
      const oy = wd(o.y, this.y);
      const od = Math.hypot(ox, oy);
      if (od > 0 && od < 1.1) {
        tx += (ox / od) * (1.1 - od) * 0.9;
        ty += (oy / od) * (1.1 - od) * 0.9;
      }
    }
    const k = Math.min(1, dt * 2.0);
    this.vx += (tx - this.vx) * k;
    this.vy += (ty - this.vy) * k;
    const nx = this.x + this.vx * dt;
    const ny = this.y + this.vy * dt;
    const here = cellOf(this.x, this.y);
    const nxt = cellOf(nx, ny);
    if (nxt !== here && (level.blockedWise.has(nxt) || level.edgeBetween(here, nxt) === "fence")) {
      // bumped into something: the whole flock wanders off another way
      flock.heading += this.rng.choice([-1, 1]) * this.rng.uniform(0.8, 1.6);
      this.vx = this.vy = 0;
      this.moving = false;
      return;
    }
    this.x = mod(nx, N);
    this.y = mod(ny, N);
    const sp = Math.hypot(this.vx, this.vy);
    this.moving = sp > 0.08;
    if (this.moving) this.facing += angDiff(Math.atan2(this.vy, this.vx), this.facing) * Math.min(1, dt * 3);
  }

  spriteKey(): SpriteKey {
    const d = dirIndex(this.facing);
    const a = this.animT;
    if (this.boingT > 0) return ["boing", Math.floor(((0.6 - this.boingT) / 0.6) * 4) % 4, d];
    if (this.grazeT > 0 && !(this.flock && this.flock.panicT > 0)) return ["graze", Math.floor(a * 4) % 4, d];
    if (this.moving) {
      const sp = Math.hypot(this.vx, this.vy);
      return ["walk", Math.floor(a * (5 + sp * 6)) % 6, d];
    }
    return ["stand", Math.floor(a * 1.5) % 2, d];
  }
}
