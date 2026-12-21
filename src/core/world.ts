/**
 * Wrapping garden: generation, isometric projection and pathfinding (from pup/world.py).
 *
 * The world is an N x N torus: walking off one side brings you back on the other.
 * Cells are stored as one integer id = c * N + r.
 */
import type { Phase } from "./config";
import { Rng } from "./rng";

export const N = 168; // world is N x N tiles (wraps around)
export const AREA = (N / 42) ** 2; // how much bigger than the original 42x42 garden
export const TW = 96;
export const TH = 48; // tile size on screen
export const ZPX = 58.8; // screen px per world unit of height
export const SUP_W = N * TW;
export const SUP_H = N * TH; // screen-space period of the wrapped world

export type Cell = number;
export type Pt = [number, number];

/** Python-style modulo (result has the sign of the divisor). */
export function mod(a: number, n: number): number {
  const r = a % n;
  if (r >= 0) return r;
  // a tiny negative value plus n can round up to exactly n: keep the result in [0, n)
  const m = r + n;
  return m < n ? m : 0;
}

export function cid(c: number, r: number): Cell {
  return mod(c, N) * N + mod(r, N);
}
export function ccol(id: Cell): number {
  return Math.floor(id / N);
}
export function crow(id: Cell): number {
  return id % N;
}

/** Unwrapped world -> unwrapped screen space (origin at world 0,0). */
export function toScreen(x: number, y: number, z = 0): Pt {
  return [(x - y) * (TW / 2), (x + y) * (TH / 2) - z * ZPX];
}

/** Shortest wrapped difference b - a on the torus, in (-N/2, N/2]. */
export function wd(a: number, b: number): number {
  const d = mod(b - a, N);
  return d > N / 2 ? d - N : d;
}

export function wdist(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(wd(ax, bx), wd(ay, by));
}

export function cellOf(x: number, y: number): Cell {
  return cid(Math.floor(x), Math.floor(y));
}

export function neighbors4(id: Cell): Cell[] {
  const c = ccol(id);
  const r = crow(id);
  return [cid(c + 1, r), cid(c - 1, r), cid(c, r + 1), cid(c, r - 1)];
}

/** A set of cells backed by a flat byte grid. */
export class CellSet {
  readonly bits = new Uint8Array(N * N);
  size = 0;

  constructor(cells?: Iterable<Cell>) {
    if (cells) for (const c of cells) this.add(c);
  }
  has(c: Cell): boolean {
    return this.bits[c] === 1;
  }
  add(c: Cell): void {
    if (!this.bits[c]) {
      this.bits[c] = 1;
      this.size++;
    }
  }
  delete(c: Cell): void {
    if (this.bits[c]) {
      this.bits[c] = 0;
      this.size--;
    }
  }
  clear(): void {
    this.bits.fill(0);
    this.size = 0;
  }
  clone(): CellSet {
    const s = new CellSet();
    s.bits.set(this.bits);
    s.size = this.size;
    return s;
  }
  union(...others: CellSet[]): CellSet {
    const s = this.clone();
    for (const o of others) for (const c of o) s.add(c);
    return s;
  }
  *[Symbol.iterator](): IterableIterator<Cell> {
    const b = this.bits;
    for (let i = 0; i < b.length; i++) if (b[i]) yield i;
  }
  toArray(): Cell[] {
    return [...this];
  }
}

export interface Blocker {
  has(c: Cell): boolean;
}

/** Breadth-first distances; -1 = unreachable. */
export function bfsDist(blocked: Blocker, start: Cell, limit?: number): Int32Array {
  const dist = new Int32Array(N * N).fill(-1);
  const q = new Int32Array(N * N);
  let head = 0;
  let tail = 0;
  dist[start] = 0;
  q[tail++] = start;
  while (head < tail) {
    const cur = q[head++];
    if (limit !== undefined && dist[cur] >= limit) continue;
    const c = ccol(cur);
    const r = crow(cur);
    const nb = [cid(c + 1, r), cid(c - 1, r), cid(c, r + 1), cid(c, r - 1)];
    for (const n of nb) {
      if (dist[n] < 0 && !blocked.has(n)) {
        dist[n] = dist[cur] + 1;
        q[tail++] = n;
      }
    }
  }
  return dist;
}

/** Cells reached by a BFS, in BFS order. */
export function reached(dist: Int32Array): Cell[] {
  const out: Cell[] = [];
  for (let i = 0; i < dist.length; i++) if (dist[i] >= 0) out.push(i);
  return out;
}

export function wman(a: Cell, b: Cell): number {
  const dx = Math.abs(ccol(a) - ccol(b));
  const dy = Math.abs(crow(a) - crow(b));
  return Math.min(dx, N - dx) + Math.min(dy, N - dy);
}

class MinHeap {
  private f: number[] = [];
  private g: number[] = [];
  private v: number[] = [];
  get length() {
    return this.v.length;
  }
  push(f: number, g: number, v: number) {
    this.f.push(f);
    this.g.push(g);
    this.v.push(v);
    let i = this.v.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.less(i, p)) break;
      this.swap(i, p);
      i = p;
    }
  }
  pop(): [number, number] {
    const g = this.g[0];
    const v = this.v[0];
    const last = this.v.length - 1;
    this.swap(0, last);
    this.f.pop();
    this.g.pop();
    this.v.pop();
    let i = 0;
    const n = this.v.length;
    for (;;) {
      const l = 2 * i + 1;
      const r = l + 1;
      let m = i;
      if (l < n && this.less(l, m)) m = l;
      if (r < n && this.less(r, m)) m = r;
      if (m === i) break;
      this.swap(i, m);
      i = m;
    }
    return [g, v];
  }
  private less(a: number, b: number) {
    if (this.f[a] !== this.f[b]) return this.f[a] < this.f[b];
    if (this.g[a] !== this.g[b]) return this.g[a] < this.g[b];
    return this.v[a] < this.v[b];
  }
  private swap(a: number, b: number) {
    [this.f[a], this.f[b]] = [this.f[b], this.f[a]];
    [this.g[a], this.g[b]] = [this.g[b], this.g[a]];
    [this.v[a], this.v[b]] = [this.v[b], this.v[a]];
  }
}

/** A* on the wrapped grid. cost: optional cell -> extra cost. Returns the path without start, or null. */
export function findPath(
  blocked: Blocker,
  start: Cell,
  goal: Cell,
  cost?: Map<Cell, number> | null,
  maxNodes = 4000,
): Cell[] | null {
  if (start === goal) return [];
  if (blocked.has(goal)) return null;
  const open = new MinHeap();
  open.push(0, 0, start);
  const came = new Map<Cell, Cell>();
  const g = new Map<Cell, number>([[start, 0]]);
  let expanded = 0;
  while (open.length) {
    const [gc, cur] = open.pop();
    if (cur === goal) {
      const path: Cell[] = [];
      let k = cur;
      while (k !== start) {
        path.push(k);
        k = came.get(k)!;
      }
      return path.reverse();
    }
    if (gc > (g.get(cur) ?? 1e9)) continue;
    expanded++;
    if (expanded > maxNodes) return null;
    for (const nxt of neighbors4(cur)) {
      if (blocked.has(nxt)) continue;
      const ng = gc + 1 + (cost ? cost.get(nxt) ?? 0 : 0);
      if (ng < (g.get(nxt) ?? 1e9)) {
        g.set(nxt, ng);
        came.set(nxt, cur);
        open.push(ng + wman(nxt, goal), ng, nxt);
      }
    }
  }
  return null;
}

/** Positions of every periodic copy of screen point (sx, sy) whose margin box touches [0,w) x [0,h). */
export function latticeImages(sx: number, sy: number, w: number, h: number, margin = 0): Pt[] {
  const hx = SUP_W / 2;
  const hy = SUP_H / 2;
  const out: Pt[] = [];
  for (let a = -3; a < 4; a++) {
    for (let b = -3; b < 4; b++) {
      if (mod(a + b, 2)) continue;
      const x = sx + a * hx;
      const y = sy + b * hy;
      if (-margin <= x && x < w + margin && -margin <= y && y < h + margin) out.push([x, y]);
    }
  }
  return out;
}

// Edges: ('v', x, y) = line x, y..y+1 ; ('h', x, y) = line y, x..x+1
export type EdgeKind = "v" | "h";
export function edgeKey(kind: EdgeKind, x: number, y: number): number {
  return (kind === "v" ? 0 : N * N) + mod(x, N) * N + mod(y, N);
}
export function edgeParts(k: number): [EdgeKind, number, number] {
  const kind: EdgeKind = k >= N * N ? "h" : "v";
  const rest = k % (N * N);
  return [kind, Math.floor(rest / N), rest % N];
}
export const ptKey = (x: number, y: number) => mod(x, N) * N + mod(y, N);

export type ObstacleKind = "bush" | "rock" | "tree";
export type Flock = [Cell, Cell[]];

// ---------------------------------------------------------------------------
export class Level {
  number: number;
  phase: Phase;
  rng: Rng;
  houseCell!: Cell;
  houseCells!: CellSet;
  housePos!: Pt;
  doorCell!: Cell;
  doorPos!: Pt;
  start!: Cell;
  obstacles!: Map<Cell, [ObstacleKind, number]>;
  pond!: CellSet;
  blocked!: CellSet;
  blockedWise!: CellSet;
  walkable!: CellSet;
  catSpawns!: Cell[];
  guard!: Cell | null;
  bones!: Cell[];
  tallGrass!: CellSet;
  troughs!: Cell[];
  troughSet!: CellSet;
  pigSpawns!: Cell[];
  flocks!: Flock[];
  stones!: Cell[];
  fences!: Set<number>;
  gatePosts!: Set<number>;
  gates!: Set<number>;

  constructor(number: number, phase: Phase, rng?: Rng) {
    this.number = number;
    this.phase = phase;
    this.rng = rng ?? new Rng();
    for (let i = 0; i < 200; i++) if (this.generate()) break;
  }

  private generate(): boolean {
    const rng = this.rng;
    const hc = rng.randrange(N);
    const hr = rng.randrange(N);
    this.houseCell = cid(hc, hr);
    this.houseCells = new CellSet([cid(hc, hr), cid(hc + 1, hr), cid(hc, hr + 1), cid(hc + 1, hr + 1)]);
    this.housePos = [hc + 1.0, hr + 1.0];
    this.doorCell = cid(hc, hr + 2);
    this.doorPos = [hc + 1.0, hr + 2.15];
    // the puppy starts on the far side of the torus
    let start = cid(hc + N / 2 + rng.randint(-3, 3), hr + N / 2 + rng.randint(-3, 3));
    const near = (cell: Cell, center: Cell, rad: number) => wman(cell, center) <= rad;

    const density = Math.min(0.11 + 0.008 * this.number, 0.17);
    this.obstacles = new Map();
    const pond = new CellSet();
    const shape: Pt[] = [[0, 0], [1, 0], [0, 1], [1, 1], [2, 0], [2, 1], [1, 2], [0, -1]];
    for (let i = 0; i < Math.floor(5 * AREA); i++) {
      const pc = rng.randrange(N);
      const pr = rng.randrange(N);
      const k = rng.randint(2, 6);
      for (const [dx, dy] of shape.slice(0, k)) pond.add(cid(pc + dx, pr + dy));
    }
    this.pond = new CellSet([...pond].filter((c) => !near(c, start, 3) && !near(c, cid(hc, hr), 4)));
    for (let c = 0; c < N; c++) {
      for (let r = 0; r < N; r++) {
        const cell = cid(c, r);
        if (this.pond.has(cell) || near(cell, start, 2)) continue;
        const dc = wd(hc, c);
        const dr = wd(hr, r);
        if (dc >= -1 && dc <= 2 && dr >= -1 && dr <= 3) continue;
        const grove =
          0.55 + 0.9 * (0.5 + 0.5 * Math.sin(c * 0.61 + this.number) * Math.cos(r * 0.47 - this.number * 0.7));
        if (rng.random() < density * grove) {
          const roll = rng.random();
          if (roll < 0.58) this.obstacles.set(cell, ["bush", rng.randrange(4)]);
          else if (roll < 0.78) this.obstacles.set(cell, ["rock", rng.randrange(3)]);
          else this.obstacles.set(cell, ["tree", rng.randrange(3)]);
        }
      }
    }
    this.blocked = new CellSet(this.obstacles.keys()).union(this.pond, this.houseCells);
    // the puppy starts at the spot that is the longest walk from home
    const fromDoor = bfsDist(this.blocked, this.doorCell);
    const reach = reached(fromDoor);
    if (reach.length < N * N * 0.5) return false;
    let best = reach[0];
    for (const c of reach) if (fromDoor[c] > fromDoor[best]) best = c;
    start = best;
    this.start = start;
    const dist = bfsDist(this.blocked, start);
    if (dist[this.doorCell] < 0 || dist[this.doorCell] < N * 0.7) return false;
    const order = reached(dist);
    this.walkable = new CellSet(order);
    const far = order.filter((c) => dist[c] >= 8 && c !== this.doorCell);
    const nCats = Math.floor(((Math.min(28 + 6 * this.number, 68) * AREA) / 4) * 1.5);
    if (far.length < nCats + 30) return false;
    rng.shuffle(far);
    this.catSpawns = far.slice(0, nCats);
    const spawnSet = new Set(this.catSpawns);
    this.guard = null;
    if (this.number >= 2) {
      const cand = order.filter((c) => wman(c, this.doorCell) >= 2 && wman(c, this.doorCell) <= 4 && !spawnSet.has(c));
      if (cand.length) {
        this.guard = rng.choice(cand);
        spawnSet.delete(this.catSpawns[this.catSpawns.length - 1]);
        this.catSpawns[this.catSpawns.length - 1] = this.guard;
        spawnSet.add(this.guard);
      }
    }
    const cand = order.filter((c) => dist[c] >= 3 && !spawnSet.has(c) && c !== this.doorCell);
    rng.shuffle(cand);
    this.bones = [];
    const nBones = Math.floor(12 * AREA * 0.6);
    for (const c of cand) {
      if (this.bones.every((b) => wman(c, b) >= 6)) this.bones.push(c);
      if (this.bones.length === nBones) break;
    }
    const boneSet = new Set(this.bones);
    this.tallGrass = new CellSet();
    const free = order.filter(
      (c) => !boneSet.has(c) && !near(c, start, 2) && c !== this.doorCell && !spawnSet.has(c),
    );
    rng.shuffle(free);
    for (const seed of free.slice(0, Math.floor(34 * AREA))) {
      const patch = [seed];
      const k = rng.randint(1, 4);
      for (let i = 0; i < k; i++) {
        const nb = neighbors4(patch[patch.length - 1]).filter((n) => this.walkable.has(n) && !boneSet.has(n));
        if (nb.length) patch.push(rng.choice(nb));
      }
      for (const c of patch) this.tallGrass.add(c);
    }
    this.tallGrass.delete(this.doorCell);
    this.placePigs(rng, nCats);
    const p = findPath(this.blockedWise, this.doorCell, start, null, 40000) ?? [];
    this.stones = [this.doorCell, ...p.slice(0, 9)];
    this.makeFences(rng);
    return true;
  }

  /** Feeding troughs (deadly to fall into) and the pigs that wander between them. */
  private placePigs(rng: Rng, nCats: number): void {
    const nPigs = Math.round(nCats / 1.5);
    const want = Math.max(2, Math.floor(nPigs / 3));
    this.troughs = [];
    const boneSet = new Set(this.bones);
    const open8 = (c: Cell) => {
      const x = ccol(c);
      const y = crow(c);
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++) if ((dx || dy) && !this.walkable.has(cid(x + dx, y + dy))) return false;
      return true;
    };
    // a trough whose 8 neighbours are all open can never cut a path: no search needed
    const cand = [...this.walkable].filter(
      (c) => wman(c, this.start) >= 5 && wman(c, this.doorCell) >= 5 && !boneSet.has(c) && open8(c),
    );
    rng.shuffle(cand);
    for (const c of cand) {
      if (this.troughs.length >= want) break;
      if (this.troughs.some((t) => wman(c, t) < 8)) continue;
      this.troughs.push(c);
    }
    this.troughSet = new CellSet(this.troughs);
    for (const t of this.troughs) this.tallGrass.delete(t);
    this.blockedWise = this.blocked.union(this.troughSet); // what a careful animal avoids
    let spots = [...this.walkable].filter((c) => !this.troughSet.has(c) && wman(c, this.start) >= 4);
    rng.shuffle(spots);
    this.pigSpawns = spots.slice(0, nPigs);
    // sheep: as many as pigs, but in flocks of 5-10
    this.flocks = [];
    let left = nPigs;
    const cands = [...this.walkable].filter(
      (c) => !this.troughSet.has(c) && wman(c, this.start) >= 7 && wman(c, this.doorCell) >= 5,
    );
    rng.shuffle(cands);
    for (const c of cands) {
      if (left <= 0) break;
      if (this.flocks.some((f) => wman(c, f[0]) < 12)) continue;
      const k = Math.min(left, rng.randint(5, 10));
      spots = [];
      for (let dx = -3; dx < 4; dx++)
        for (let dy = -3; dy < 4; dy++) {
          const q = cid(ccol(c) + dx, crow(c) + dy);
          if (this.walkable.has(q) && !this.troughSet.has(q)) spots.push(q);
        }
      if (spots.length < k * 2) continue;
      rng.shuffle(spots);
      const members: Cell[] = [];
      for (const q of spots) {
        if (members.every((m) => wman(q, m) >= 2)) members.push(q);
        if (members.length === k) break;
      }
      if (members.length >= 5) {
        this.flocks.push([c, members]);
        left -= members.length;
      }
    }
  }

  /** Sparse straight electric fence runs along tile edges, with frequent gates. */
  private makeFences(rng: Rng): void {
    this.fences = new Set();
    this.gatePosts = new Set();
    this.gates = new Set();
    const runs = Math.floor((3 + Math.floor(this.number / 2)) * AREA);
    for (let i = 0; i < runs; i++) {
      const vert = rng.random() < 0.5;
      const x0 = rng.randrange(N);
      const y0 = rng.randrange(N);
      const length = rng.randint(5, 10);
      if (wman(cid(x0, y0), this.start) < 5 || wman(cid(x0, y0), this.doorCell) < 6) continue;
      let sinceGate = 0;
      for (let k = 0; k < length; k++) {
        const x = vert ? x0 : mod(x0 + k, N);
        const y = vert ? mod(y0 + k, N) : y0;
        const edge = edgeKey(vert ? "v" : "h", x, y);
        if (sinceGate >= rng.randint(2, 4)) {
          sinceGate = 0;
          this.gatePosts.add(ptKey(x, y));
          this.gatePosts.add(vert ? ptKey(x, y + 1) : ptKey(x + 1, y));
          this.gates.add(edge);
          continue;
        }
        // never put wire right next to a blocked cell pair or through the door/start
        const ca = vert ? cid(x - 1, y) : cid(x, y - 1);
        const cb = cid(x, y);
        if (this.blocked.has(ca) && this.blocked.has(cb)) continue;
        if (ca === this.doorCell || cb === this.doorCell || ca === this.start || cb === this.start) continue;
        this.fences.add(edge);
        sinceGate++;
      }
    }
  }

  /** 'fence' | 'gate' | null for a step from cell a to neighbour cell b. */
  edgeBetween(a: Cell, b: Cell): "fence" | "gate" | null {
    const e = edgeOf(a, b);
    if (e === null) return null;
    if (this.fences.has(e)) return "fence";
    if (this.gates.has(e)) return "gate";
    return null;
  }

  fenceBetween(a: Cell, b: Cell): number | null {
    const e = edgeOf(a, b);
    return e !== null && this.fences.has(e) ? e : null;
  }

  isBlockedPt(x: number, y: number): boolean {
    return this.blocked.has(cellOf(x, y));
  }

  sightBlocked(c: Cell): boolean {
    return this.obstacles.has(c) || this.houseCells.has(c);
  }

  lineOfSight(x0: number, y0: number, x1: number, y1: number): boolean {
    const dx = wd(x0, x1);
    const dy = wd(y0, y1);
    const d = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.floor(d / 0.2));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (this.sightBlocked(cellOf(x0 + dx * t, y0 + dy * t))) return false;
    }
    return true;
  }

  /** Distance along a ray to the first sight-blocking cell (grid DDA: one step per cell). */
  rayLen(x: number, y: number, ang: number, maxLen: number): number {
    const dx = Math.cos(ang);
    const dy = Math.sin(ang);
    let cx = Math.floor(x);
    let cy = Math.floor(y);
    const sx = dx > 0 ? 1 : -1;
    const sy = dy > 0 ? 1 : -1;
    const tdx = dx ? Math.abs(1 / dx) : 1e9;
    const tdy = dy ? Math.abs(1 / dy) : 1e9;
    let tx = (dx > 0 ? cx + 1 - x : x - cx) * tdx;
    let ty = (dy > 0 ? cy + 1 - y : y - cy) * tdy;
    for (;;) {
      let t: number;
      if (tx < ty) {
        t = tx;
        tx += tdx;
        cx += sx;
      } else {
        t = ty;
        ty += tdy;
        cy += sy;
      }
      if (t >= maxLen) return maxLen;
      if (this.sightBlocked(cid(cx, cy))) return Math.max(0, t - 0.05);
    }
  }
}

export function edgeOf(a: Cell, b: Cell): number | null {
  const ac = ccol(a);
  const ar = crow(a);
  const bc = ccol(b);
  const br = crow(b);
  if (ar === br) {
    if (mod(ac + 1, N) === bc) return edgeKey("v", bc, ar);
    if (mod(ac - 1, N) === bc) return edgeKey("v", ac, ar);
    return null;
  }
  if (ac === bc) {
    if (mod(ar + 1, N) === br) return edgeKey("h", ac, br);
    if (mod(ar - 1, N) === br) return edgeKey("h", ac, ar);
    return null;
  }
  return null;
}
