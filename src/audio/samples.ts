/**
 * Which recordings play for each sound cue. Clips live in public/sounds/ (built by
 * tools/build_sounds.py); their sources and licenses are in the README's sound credits.
 *
 * Most sounds have several takes, and the player never plays the same take twice in a row,
 * with a little pitch wobble on top, so repeats don't sound the same.
 */
import type { SoundName } from "../core/sounds";
import CLIPS from "./clips.json";

export type ClipId = keyof typeof CLIPS;
export const CLIP_IDS = Object.keys(CLIPS) as ClipId[];
export const clipLength = (id: ClipId): number => CLIPS[id].length;

/** One recording inside a take: which clip, when it starts, its speed and its level. */
export interface Layer {
  clip: ClipId;
  at?: number;
  rate?: number;
  gain?: number;
}
export type Take = Layer[];

export interface SoundDef {
  /** overall level of this sound (clips are all normalized to the same peak) */
  gain: number;
  /** how much the pitch may wander between plays (0.05 = up to 5% up or down) */
  spread: number;
  /** the takes to choose from; some depend on a step (bone count, sheep combo, star number) */
  takes: (step: number) => Take[];
  /** made in the browser instead of from a recording (see synth.ts) */
  synth?: true;
}

const one = (...clips: ClipId[]): Take[] => clips.map((clip) => [{ clip }]);
const at = (rate: number, ...clips: ClipId[]): Take[] => clips.map((clip) => [{ clip, rate }]);
const semis = (n: number) => 2 ** (n / 12);
const GLOCK: ClipId[] = ["glockG5", "glockC6", "glockG6", "glockC7"];
const CRUNCH: ClipId[] = ["crunch1", "crunch2", "crunch3", "crunch4"];

export const SOUNDS: Record<SoundName, SoundDef> = {
  bark: {
    gain: 0.36,
    spread: 0.05,
    takes: () => [
      ...at(1.06, "yip1", "yip2", "yip3", "yip4", "yip5"),
      ...one("bark1", "bark2"),
      ...at(1.15, "bark3", "bark4"),
      [{ clip: "yip1", rate: 1.06 }, { clip: "yip3", at: 0.2, rate: 1.1 }], // yip-yip
      [{ clip: "yip2", rate: 1.06 }, { clip: "yip4", at: 0.19, rate: 1.12 }],
    ],
  },
  stun: {
    gain: 0.22,
    spread: 0.03,
    takes: () => [
      [{ clip: "belltreeE5" }, { clip: "belltreeFs5", at: 0.07 }, { clip: "belltreeGs5", at: 0.14 }],
      [{ clip: "belltreeGs5" }, { clip: "belltreeFs5", at: 0.07 }, { clip: "belltreeE5", at: 0.14 }],
      [{ clip: "belltreeFs5" }, { clip: "belltreeGs5", at: 0.08 }, { clip: "belltreeE5", at: 0.15 }],
    ],
  },
  jump: { gain: 0.24, spread: 0.06, takes: () => one("whoosh1", "whoosh2", "whoosh3") },
  boing: {
    gain: 0.26,
    spread: 0.06,
    // landing on a cat (step 1) is a smaller, higher spring
    takes: (step) => (step === 1 ? at(1.25, "boing1", "boing2", "boing4") : one("boing1", "boing2", "boing3", "boing4")),
  },
  zap: { gain: 0.24, spread: 0.06, takes: () => one("zap1", "zap2") },
  zapSmall: { gain: 0.14, spread: 0.08, takes: () => at(1.3, "zap1", "zap2") },
  gate: {
    gain: 0.3,
    spread: 0.06,
    takes: () => [
      [{ clip: "wood1" }, { clip: "wood2", at: 0.08, gain: 0.8 }],
      [{ clip: "wood2" }, { clip: "wood3", at: 0.09, gain: 0.8 }],
      [{ clip: "wood3" }, { clip: "wood1", at: 0.07, gain: 0.8 }],
    ],
  },
  bone: {
    gain: 0.3,
    spread: 0.04,
    // a crunch, then a glockenspiel note that climbs with every bone
    takes: (step) => CRUNCH.map((clip) => [{ clip }, { clip: GLOCK[(Math.max(step, 1) - 1) % 4], at: 0.05, gain: 0.6, rate: 1 }]),
  },
  bone5: {
    gain: 0.3,
    spread: 0,
    takes: () => [[{ clip: "crunch1" }, ...GLOCK.map((clip, i) => ({ clip, at: 0.05 + i * 0.08, gain: 0.6 }))]],
  },
  caught: {
    gain: 0.34,
    spread: 0.03,
    // two small falling whimpers from the puppy
    takes: () => [
      [{ clip: "yip4", rate: 0.86 }, { clip: "yip5", at: 0.2, rate: 0.75 }],
      [{ clip: "yip3", rate: 0.86 }, { clip: "yip5", at: 0.21, rate: 0.72 }],
      [{ clip: "yip2", rate: 0.84 }, { clip: "yip4", at: 0.2, rate: 0.74 }],
    ],
  },
  baa: {
    gain: 0.26,
    spread: 0.03,
    // a little higher with every sheep in the chain
    takes: (step) => at(semis(Math.min(Math.max(step, 1) - 1, 9)), "baa1", "baa2"),
  },
  spotted: { gain: 0.3, spread: 0.05, takes: () => one("mew1", "mew2", "mew3", "mew4") },
  hiss: { gain: 1, spread: 0, takes: () => [], synth: true },
  mrrp: { gain: 0.3, spread: 0.05, takes: () => [...one("mrrp1", "mrrp2"), ...at(0.86, "mew1")] },
  mrraow: { gain: 0.3, spread: 0.05, takes: () => one("mrraow1", "mrraow2", "mrraow3", "mrraow4") },
  oink: {
    gain: 0.22,
    spread: 0.06,
    // a zapped pig (step 1) gets one short squeal
    takes: (step) => (step === 1 ? at(1.1, "oink1") : one("oink1", "oink2")),
  },
  splash: { gain: 0.3, spread: 0.06, takes: () => one("splash1", "splash2", "splash3", "splash4") },
  start: { gain: 0.26, spread: 0, takes: () => [[{ clip: "glockC6" }, { clip: "glockG6", at: 0.1 }]] },
  pause: { gain: 0.3, spread: 0, takes: () => one("tick") },
  unpause: { gain: 0.3, spread: 0, takes: () => one("tock") },
  home: { gain: 0.3, spread: 0, takes: () => one("victory") },
  inside: { gain: 0.28, spread: 0.03, takes: () => one("door") },
  star: { gain: 0.26, spread: 0, takes: (step) => one((["glockC6", "glockG6", "glockC7"] as ClipId[])[Math.min(Math.max(step, 1), 3) - 1]) },
  extraLife: { gain: 0.28, spread: 0, takes: () => one("levelup") },
  gameover: { gain: 0.3, spread: 0, takes: () => one("loss") },
};

/** How long a take lasts, in seconds, at its playback speeds. */
export function takeLength(take: Take): number {
  return Math.max(0, ...take.map((l) => (l.at ?? 0) + clipLength(l.clip) / (l.rate ?? 1)));
}

/** Picks a take at random, but never the one that played last time for the same sound. */
export class TakePicker {
  private last = new Map<string, number>();
  pick(key: string, n: number, rnd: () => number): number {
    if (n <= 1) return 0;
    const prev = this.last.get(key);
    let i = Math.floor(rnd() * (prev === undefined ? n : n - 1));
    if (prev !== undefined && i >= prev) i++;
    i = Math.min(i, n - 1);
    this.last.set(key, i);
    return i;
  }
}
