/**
 * Sound effects: the game queues the right cue for each event, quiet in the title demo;
 * the board mutes, spaces out repeats and caps crowds; every sound is short, soft and fades out.
 */
import { describe, expect, it } from "vitest";
import { COOLDOWN, CROWD_MAX, type MuteStore, PRIORITY, SoundBoard } from "../src/audio/board";
import * as fs from "node:fs";
import CLIPS from "../src/audio/clips.json";
import { creditFor } from "../src/audio/credits";
import { CLIP_IDS, SOUNDS, TakePicker, takeLength } from "../src/audio/samples";
import { MAX_LAYER_GAIN, MAX_LENGTH, RECIPES, playRecipe } from "../src/audio/synth";
import { Game } from "../src/core/game";
import { MAX_QUEUED, SOUND_NAMES, type SoundCue, type SoundName } from "../src/core/sounds";
import { N, cellOf, ccol, crow, edgeKey, mod } from "../src/core/world";
import { DT, fresh } from "./helpers";

/** Run the world and collect every cue it queues. */
function run(game: Game, n: number, move: [number, number] = [1, 0], jumpAt?: number): SoundCue[] {
  const out: SoundCue[] = [];
  game.moveOverride = () => move;
  for (let i = 0; i < n; i++) {
    if (jumpAt !== undefined && i === jumpAt) game.puppy.tryJump();
    game.updateWorld(DT, new Set());
    out.push(...game.sounds);
    game.sounds.length = 0;
  }
  return out;
}
const names = (cues: SoundCue[]) => cues.map((c) => c.name);

describe("the game queues a sound for each event", () => {
  it("walking into a fence: zap", () => {
    const { game, lv, p } = fresh();
    const c = cellOf(p.x, p.y);
    lv.fences.add(edgeKey("v", ccol(c) + 2, crow(c)));
    p.x = p.ux = ccol(c) + 0.5;
    p.y = p.uy = crow(c) + 0.5;
    expect(names(run(game, 90))).toContain("zap");
  });
  it("jumping: jump; a bark: bark, and stun when a cat is close", () => {
    const { game, p } = fresh();
    expect(names(run(game, 5, [1, 0], 1))).toContain("jump");
    const cat = game.cats[0];
    cat.x = mod(p.x + 1, N);
    cat.y = p.y;
    game.nearT = 0;
    run(game, 1, [0, 0]);
    game.doBark();
    const got = names(game.sounds);
    expect(got).toContain("bark");
    expect(got).toContain("stun");
  });
  it("bones: a chime each, and a bigger one for the fifth", () => {
    const { game, p } = fresh();
    const cues: SoundCue[] = [];
    for (let k = 1; k <= 5; k++) {
      // back and forth, so the puppy stays inside the cleared patch
      const dir = k % 2 ? 1 : -1;
      const bx = mod(p.x + 1.5 * dir, N);
      const b = { cell: cellOf(bx, p.y), x: Math.floor(bx) + 0.5, y: Math.floor(p.y) + 0.5, ph: 0 };
      game.bones.push(b);
      game.nearT = 0;
      cues.push(...run(game, 60, [dir, 0]));
    }
    const bones = cues.filter((c) => c.name === "bone" || c.name === "bone5");
    expect(bones.map((c) => c.name)).toEqual(["bone", "bone", "bone", "bone", "bone5"]);
    expect(bones.map((c) => c.step)).toEqual([1, 2, 3, 4, 5]);
  });
  it("running into a pig: oink and boing", () => {
    const { game, p } = fresh();
    const pig = game.pigs[0];
    pig.x = mod(p.x + 1.5, N);
    pig.y = p.y;
    pig.state = "stand";
    pig.timer = 99;
    pig.path = [];
    const got = names(run(game, 200));
    expect(got).toContain("oink");
    expect(got).toContain("boing");
  });
  it("landing on a sleeping cat: mrraow", () => {
    const { game, p } = fresh();
    const cat = game.cats[0];
    cat.size = 1.0;
    cat.x = mod(p.x + 1.5, N);
    cat.y = p.y;
    cat.sleep();
    game.nearT = 0;
    expect(names(run(game, 60))).toContain("mrraow");
  });
  it("sheep say baa, higher along the chain", () => {
    const { game } = fresh();
    for (let k = 1; k <= 3; k++) {
      game.sheepCombo = k - 1;
      game.sheepBoing(game.sheep[0]);
    }
    const baas = game.sounds.filter((c) => c.name === "baa");
    expect(baas.map((c) => c.step)).toEqual([1, 2, 3]);
  });
  it("caught: an 'aww'; the last life plays the game-over tune instead", () => {
    const { game } = fresh();
    game.lives = 2;
    game.caught(game.cats[0]);
    expect(names(game.sounds)).toEqual(["caught"]);
    game.sounds.length = 0;
    game.caught(game.cats[1]);
    expect(names(game.sounds)).toEqual(["gameover"]);
  });
  it("home: a jingle, ding-dong at the door, then one chime per star and the extra heart", () => {
    const { game } = fresh();
    game.bonesGot = 5;
    game.lives = 3;
    game.arriveHome();
    const cues: SoundCue[] = [];
    for (let i = 0; i < 60 * 6; i++) {
      game.update(DT, new Set());
      cues.push(...game.sounds);
      game.sounds.length = 0;
    }
    expect(names(cues)).toEqual(["home", "inside", "star", "star", "star", "extraLife"]);
    expect(cues.filter((c) => c.name === "star").map((c) => c.step)).toEqual([1, 2, 3]);
  });
  it("one star: one chime, no heart", () => {
    const { game } = fresh();
    game.hits = 1;
    game.arriveHome();
    game.sounds.length = 0;
    game.state = "results";
    game.stateT = 0;
    for (let i = 0; i < 60 * 3; i++) game.update(DT, new Set());
    expect(names(game.sounds)).toEqual(["star"]);
  });
  it("menus: start, pause and unpause", () => {
    const game = new Game(3);
    game.handleKey("Enter");
    expect(names(game.sounds)).toEqual(["start"]);
    game.state = "play";
    game.handleKey("KeyP");
    game.handleKey("KeyP");
    expect(names(game.sounds)).toEqual(["start", "pause", "unpause"]);
  });
  it("the title screen's demo is silent", () => {
    const game = new Game(5);
    for (let i = 0; i < 60 * 40; i++) game.update(DT, new Set());
    expect(game.sounds).toEqual([]);
  });
  it("sounds sit left or right with what made them", () => {
    const { game } = fresh();
    game.sound("oink", game.cam[0] + 10);
    game.sound("oink", game.cam[0] + 1000);
    game.sound("start");
    const [l, r, mid] = game.sounds.map((c) => c.pan);
    expect(l).toBeLessThan(-0.4);
    expect(r).toBeGreaterThan(0.4);
    expect(mid).toBe(0);
  });
  it("an undrained queue never grows past its cap", () => {
    const game = new Game(1);
    for (let i = 0; i < 100; i++) game.sound("bark");
    expect(game.sounds.length).toBe(MAX_QUEUED);
  });
});

const cue = (name: SoundName): SoundCue => ({ name, pan: 0, step: 1 });
const memStore = (v: string | null = null): MuteStore & { v: string | null } => {
  const s = {
    v,
    get: () => s.v,
    set: (x: string) => {
      s.v = x;
    },
  };
  return s;
};

describe("the sound board", () => {
  it("spaces out repeats of the same sound", () => {
    const b = new SoundBoard();
    expect(b.accept(cue("spotted"), 10)).toBe(true);
    expect(b.accept(cue("spotted"), 10 + COOLDOWN.spotted / 2)).toBe(false);
    expect(b.accept(cue("bark"), 10.01)).toBe(true); // other sounds are not held up
    expect(b.accept(cue("spotted"), 10 + COOLDOWN.spotted + 0.01)).toBe(true);
  });
  it("lets only a few sounds start at once, but big moments always get through", () => {
    const b = new SoundBoard();
    const busy = SOUND_NAMES.filter((n) => !PRIORITY.has(n));
    let ok = 0;
    for (const n of busy) if (b.accept(cue(n), 5)) ok++;
    expect(ok).toBe(CROWD_MAX);
    expect(b.accept(cue("home"), 5)).toBe(true);
    expect(b.accept(cue("bark"), 6)).toBe(true); // the crowd clears quickly
  });
  it("mute silences everything and is remembered", () => {
    const store = memStore();
    const b = new SoundBoard(store);
    expect(b.muted).toBe(false);
    b.toggle();
    expect(store.v).toBe("1");
    for (const n of SOUND_NAMES) expect(b.accept(cue(n), 100)).toBe(false);
    const again = new SoundBoard(store); // next visit
    expect(again.muted).toBe(true);
    again.toggle();
    expect(store.v).toBe("0");
    expect(new SoundBoard(store).muted).toBe(false);
    expect(again.accept(cue("bark"), 200)).toBe(true);
  });
  it("every sound has a cooldown", () => {
    for (const n of SOUND_NAMES) expect(COOLDOWN[n]).toBeGreaterThanOrEqual(0);
  });
});

// --- a stand-in for the Web Audio API that records what each sound schedules -------------
class FakeParam {
  value = 0;
  targets: number[] = [];
  last = 0;
  setValueAtTime(v: number, _t: number) {
    this.value = v;
    this.targets.push(v);
    return this;
  }
  linearRampToValueAtTime(v: number, _t: number) {
    this.targets.push(v);
    this.last = v;
    return this;
  }
  exponentialRampToValueAtTime(v: number, _t: number) {
    expect(v).toBeGreaterThan(0); // exponential ramps can't reach 0
    this.targets.push(v);
    this.last = v;
    return this;
  }
}
class FakeNode {
  connect<T>(n: T): T {
    return n;
  }
}
class FakeCtx {
  sampleRate = 8000;
  currentTime = 0;
  gains: FakeParam[] = [];
  freqs: number[] = [];
  stops: number[] = [];
  sources = 0;
  private src() {
    this.sources++;
    const ctx = this;
    return Object.assign(new FakeNode(), {
      start() {},
      stop(t: number) {
        ctx.stops.push(t);
      },
    });
  }
  createGain() {
    const g = Object.assign(new FakeNode(), { gain: new FakeParam() });
    this.gains.push(g.gain);
    return g;
  }
  createOscillator() {
    const f = new FakeParam();
    const orig = f.setValueAtTime.bind(f);
    f.setValueAtTime = (v: number, t: number) => {
      this.freqs.push(v);
      return orig(v, t);
    };
    return Object.assign(this.src(), { type: "sine", frequency: f });
  }
  createBufferSource() {
    return Object.assign(this.src(), { buffer: null, loop: false });
  }
  createBuffer(_c: number, n: number) {
    const d = new Float32Array(n);
    return { getChannelData: () => d };
  }
  createBiquadFilter() {
    return Object.assign(new FakeNode(), { type: "lowpass", Q: new FakeParam(), frequency: new FakeParam() });
  }
  createStereoPanner() {
    return Object.assign(new FakeNode(), { pan: new FakeParam() });
  }
}

function render(name: SoundName, step = 1, rnd = () => 0.5) {
  const ctx = new FakeCtx();
  const master = new FakeNode();
  const length = playRecipe(ctx as unknown as BaseAudioContext, master as unknown as AudioNode, name, { t: 1, pan: 0, step, rnd });
  return { ctx, length };
}

const MUSIC: SoundName[] = ["home", "gameover", "extraLife"];

describe("recorded sounds", () => {
  it("every cue has a sound: recorded takes, or the one made in the browser", () => {
    for (const n of SOUND_NAMES) {
      const def = SOUNDS[n];
      if (def.synth) expect(typeof RECIPES[n]).toBe("function");
      else for (const step of [0, 1, 2, 5, 9, 30]) expect(def.takes(step).length).toBeGreaterThan(0);
    }
  });
  it("sounds that repeat a lot have several different recordings", () => {
    const want: Partial<Record<SoundName, number>> = { bark: 8, spotted: 4, mrraow: 4, mrrp: 3, caught: 3, splash: 4, jump: 3, boing: 4, gate: 3, bone: 4, stun: 3, oink: 2, baa: 2, zap: 2 };
    for (const [n, k] of Object.entries(want)) {
      const takes = SOUNDS[n as SoundName].takes(2);
      expect(takes.length, n).toBeGreaterThanOrEqual(k!);
      const firstClips = new Set(takes.map((t) => t.map((l) => l.clip).join("+")));
      expect(firstClips.size, `${n} takes differ`).toBe(takes.length);
    }
  });
  it("every clip a take names exists, and every clip file is used", () => {
    const used = new Set<string>();
    for (const n of SOUND_NAMES)
      for (const step of [1, 2, 3, 4, 5]) for (const take of SOUNDS[n].takes(step)) for (const l of take) used.add(l.clip);
    for (const id of used) {
      expect(CLIP_IDS, id).toContain(id);
      expect(fs.existsSync(`public/sounds/${id}.mp3`), id).toBe(true);
    }
    expect([...used].sort()).toEqual([...CLIP_IDS].sort());
    expect(fs.readdirSync("public/sounds").sort()).toEqual(CLIP_IDS.map((i) => `${i}.mp3`).sort());
  });
  it("every clip has a known source with a free license, credited", () => {
    for (const [id, m] of Object.entries(CLIPS)) {
      const c = creditFor(m.source);
      expect(c, id).toBeDefined();
      expect(["CC0 1.0", "CC BY 4.0"]).toContain(c!.license);
    }
    const readme = fs.readFileSync("README.md", "utf8");
    for (const id of CLIP_IDS) {
      const c = creditFor(CLIPS[id].source)!;
      expect(readme, `README credits ${c.work}`).toContain(c.work);
    }
  });
  it("the clips are small enough for the web", () => {
    let total = 0;
    for (const id of CLIP_IDS) {
      const b = fs.statSync(`public/sounds/${id}.mp3`).size;
      expect(b, id).toBeLessThan(40_000);
      total += b;
    }
    expect(total).toBeLessThan(500_000);
  });
  it("sounds are short: effects under 1.5 s, the three tunes under 3.1 s", () => {
    for (const n of SOUND_NAMES)
      for (const step of [1, 3, 9])
        for (const take of SOUNDS[n].takes(step)) {
          const len = takeLength(take);
          expect(len, n).toBeLessThanOrEqual(MUSIC.includes(n) ? 3.1 : MAX_LENGTH);
        }
  });
  it("levels stay soft", () => {
    for (const n of SOUND_NAMES)
      for (const take of SOUNDS[n].takes(1)) for (const l of take) expect(SOUNDS[n].gain * (l.gain ?? 1), n).toBeLessThanOrEqual(0.4);
  });
  it("the bone note climbs with each bone, and sheep climb along the chain", () => {
    const note = (step: number) => SOUNDS.bone.takes(step)[0][1].clip;
    expect([1, 2, 3, 4].map(note)).toEqual(["glockG5", "glockC6", "glockG6", "glockC7"]);
    const rate = (step: number) => SOUNDS.baa.takes(step)[0][0].rate!;
    expect(rate(2)).toBeGreaterThan(rate(1));
    expect(rate(5)).toBeGreaterThan(rate(2));
  });
  it("a take is never played twice in a row, and every take gets played", () => {
    const p = new TakePicker();
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (const n of [2, 3, 11]) {
      const seen = new Set<number>();
      let prev = -1;
      for (let i = 0; i < 400; i++) {
        const k = p.pick(`s${n}`, n, rnd);
        expect(k).not.toBe(prev);
        expect(k).toBeGreaterThanOrEqual(0);
        expect(k).toBeLessThan(n);
        seen.add(k);
        prev = k;
      }
      expect(seen.size).toBe(n);
    }
    expect(p.pick("one", 1, rnd)).toBe(0);
  });
});

describe("the hiss, made in the browser, is short, soft and fades out", () => {
  it("hiss", () => {
    const { ctx, length } = render("hiss");
    expect(ctx.sources).toBeGreaterThan(0);
    expect(length).toBeLessThanOrEqual(MAX_LENGTH);
    for (const t of ctx.stops) expect(t - 1).toBeLessThanOrEqual(MAX_LENGTH + 0.05);
    const envs = ctx.gains.filter((g) => g.targets.length >= 3);
    expect(envs.length).toBeGreaterThan(0);
    for (const g of envs) {
      expect(Math.max(...g.targets)).toBeLessThanOrEqual(MAX_LAYER_GAIN);
      expect(g.last).toBeLessThanOrEqual(0.001);
    }
  });
});
