/**
 * The sounds themselves, made with the Web Audio API: no sound files, so nothing to license.
 * Every sound is short (under 1.5 s) and soft; small random changes in pitch keep repeats fresh.
 */
import type { SoundName } from "../core/sounds";

export interface Voice {
  ctx: BaseAudioContext;
  /** where this sound goes (a stereo panner into the master chain) */
  out: AudioNode;
  /** start time, in the context's clock */
  t: number;
  /** pitch factor, around 1 */
  pitch: number;
  /** bone count, sheep combo or star number */
  step: number;
  rnd: () => number;
}

/** Each recipe schedules its sound at v.t and returns how long it lasts, in seconds. */
export type Recipe = (v: Voice) => number;

/** Loudest a single layer may be (the tests hold every recipe to this). */
export const MAX_LAYER_GAIN = 0.25;
/** Longest any sound may last. */
export const MAX_LENGTH = 1.5;

const T = 0.0001; // "silent" for exponential ramps

function envelope(v: Voice, start: number, peak: number, attack: number, dur: number, dest: AudioNode): GainNode {
  const g = v.ctx.createGain();
  g.gain.setValueAtTime(T, start);
  g.gain.linearRampToValueAtTime(peak, start + attack);
  g.gain.exponentialRampToValueAtTime(T, start + dur);
  g.connect(dest);
  return g;
}

interface OscOpts {
  type?: OscillatorType;
  /** pitch curve: [seconds from start, Hz], exponential between points */
  f: [number, number][];
  start?: number;
  dur: number;
  peak: number;
  attack?: number;
  vibrato?: [rate: number, depthHz: number];
  /** a filter between the oscillator and its envelope */
  filter?: { type: BiquadFilterType; f: [number, number][]; q?: number };
  dest?: AudioNode;
}

function osc(v: Voice, o: OscOpts): OscillatorNode {
  const { ctx } = v;
  const t0 = v.t + (o.start ?? 0);
  const n = ctx.createOscillator();
  n.type = o.type ?? "sine";
  n.frequency.setValueAtTime(o.f[0][1], t0);
  for (const [dt, hz] of o.f.slice(1)) n.frequency.exponentialRampToValueAtTime(hz, t0 + dt);
  const env = envelope(v, t0, o.peak, o.attack ?? 0.006, o.dur, o.dest ?? v.out);
  let into: AudioNode = env;
  if (o.filter) {
    const bq = ctx.createBiquadFilter();
    bq.type = o.filter.type;
    bq.Q.value = o.filter.q ?? 1;
    bq.frequency.setValueAtTime(o.filter.f[0][1], t0);
    for (const [dt, hz] of o.filter.f.slice(1)) bq.frequency.exponentialRampToValueAtTime(hz, t0 + dt);
    bq.connect(env);
    into = bq;
  }
  n.connect(into);
  if (o.vibrato) {
    const lfo = ctx.createOscillator();
    const depth = ctx.createGain();
    lfo.frequency.value = o.vibrato[0];
    depth.gain.value = o.vibrato[1];
    lfo.connect(depth).connect(n.frequency);
    lfo.start(t0);
    lfo.stop(t0 + o.dur + 0.02);
  }
  n.start(t0);
  n.stop(t0 + o.dur + 0.02);
  return n;
}

const noiseBuffers = new WeakMap<BaseAudioContext, AudioBuffer>();
function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  let b = noiseBuffers.get(ctx);
  if (!b) {
    b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.5), ctx.sampleRate);
    const d = b.getChannelData(0);
    let seed = 12345;
    for (let i = 0; i < d.length; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      d[i] = (seed / 0x3fffffff - 1) * 0.9;
    }
    noiseBuffers.set(ctx, b);
  }
  return b;
}

interface NoiseOpts {
  start?: number;
  dur: number;
  peak: number;
  attack?: number;
  filter: { type: BiquadFilterType; f: [number, number][]; q?: number };
}

function noise(v: Voice, o: NoiseOpts): void {
  const { ctx } = v;
  const t0 = v.t + (o.start ?? 0);
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx);
  src.loop = true;
  const bq = ctx.createBiquadFilter();
  bq.type = o.filter.type;
  bq.Q.value = o.filter.q ?? 1;
  bq.frequency.setValueAtTime(o.filter.f[0][1], t0);
  for (const [dt, hz] of o.filter.f.slice(1)) bq.frequency.exponentialRampToValueAtTime(hz, t0 + dt);
  src.connect(bq).connect(envelope(v, t0, o.peak, o.attack ?? 0.004, o.dur, v.out));
  src.start(t0, v.rnd() * 0.3);
  src.stop(t0 + o.dur + 0.02);
}

/** A soft bell: a sine with two quieter overtones that fade faster. */
function bell(v: Voice, hz: number, start: number, dur: number, peak: number): void {
  osc(v, { f: [[0, hz]], start, dur, peak, attack: 0.004 });
  // overtones only while they stay mellow (nothing shrill up top)
  if (hz * 2.76 < 5000) osc(v, { f: [[0, hz * 2.76]], start, dur: dur * 0.5, peak: peak * 0.22, attack: 0.003 });
  if (hz * 5.4 < 5000) osc(v, { f: [[0, hz * 5.4]], start, dur: dur * 0.25, peak: peak * 0.07, attack: 0.002 });
}

/** a major pentatonic ladder, in semitones */
const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
const semis = (hz: number, s: number) => hz * 2 ** (s / 12);

/** A little puppy "yip": a quick rise and fall through a mouth-like filter. */
function yip(v: Voice, start: number, k: number): number {
  const p = v.pitch * k;
  const f: [number, number][] = [
    [0, 640 * p],
    [0.035, 1060 * p],
    [0.1, 720 * p],
  ];
  osc(v, { type: "triangle", f, start, dur: 0.11, peak: 0.25, attack: 0.008, filter: { type: "bandpass", f: [[0, 1400 * p]], q: 0.8 } });
  osc(v, { f, start, dur: 0.1, peak: 0.12, attack: 0.008 });
  return start + 0.11;
}

export const RECIPES: Record<SoundName, Recipe> = {
  bark(v) {
    // one yip, or now and then a double "yip-yip"
    if (v.rnd() < 0.3) return yip(v, yip(v, 0, 1) + 0.03, 1.08);
    return yip(v, 0, 1);
  },
  stun(v) {
    // dizzy little stars
    [1047, 1319, 1568].forEach((hz, i) => bell(v, hz * v.pitch, i * 0.06, 0.35, 0.06));
    return 0.12 + 0.35;
  },
  jump(v) {
    const p = v.pitch;
    osc(v, { f: [[0, 330 * p], [0.11, 760 * p]], dur: 0.13, peak: 0.12, attack: 0.01 });
    osc(v, { type: "triangle", f: [[0, 660 * p], [0.11, 1520 * p]], dur: 0.1, peak: 0.025 });
    return 0.13;
  },
  boing(v) {
    // a spring; landing on a cat (step 1) is a smaller, higher one
    const p = v.pitch * (v.step === 1 ? 1.3 : 1);
    const dur = v.step === 1 ? 0.26 : 0.38;
    osc(v, { f: [[0, 170 * p], [0.05, 430 * p], [dur, 290 * p]], dur, peak: 0.15, attack: 0.008, vibrato: [15, 38 * p] });
    return dur;
  },
  zap(v) {
    // a fuzzy fizz, kept soft: filtered, short, no harsh top
    osc(v, { type: "square", f: [[0, 110 * v.pitch], [0.22, 80 * v.pitch]], dur: 0.22, peak: 0.12, vibrato: [37, 60], filter: { type: "bandpass", f: [[0, 1700]], q: 1.2 } });
    noise(v, { dur: 0.16, peak: 0.055, filter: { type: "bandpass", f: [[0, 3200], [0.16, 1800]], q: 1.5 } });
    return 0.22;
  },
  zapSmall(v) {
    osc(v, { type: "square", f: [[0, 140 * v.pitch], [0.14, 100 * v.pitch]], dur: 0.14, peak: 0.08, vibrato: [41, 60], filter: { type: "bandpass", f: [[0, 1900]], q: 1.2 } });
    noise(v, { dur: 0.1, peak: 0.04, filter: { type: "bandpass", f: [[0, 3200]], q: 1.5 } });
    return 0.14;
  },
  gate(v) {
    // a wooden click-clack
    noise(v, { dur: 0.03, peak: 0.12, filter: { type: "bandpass", f: [[0, 2300 * v.pitch]], q: 5 } });
    noise(v, { start: 0.08, dur: 0.03, peak: 0.09, filter: { type: "bandpass", f: [[0, 1900 * v.pitch]], q: 5 } });
    osc(v, { f: [[0, 520 * v.pitch], [0.08, 360 * v.pitch]], dur: 0.08, peak: 0.07 });
    return 0.12;
  },
  bone(v) {
    // three rising chimes, starting a little higher with every bone
    const root = 784 * v.pitch;
    const i0 = (Math.max(1, v.step) - 1) % 4;
    for (let k = 0; k < 3; k++) bell(v, semis(root, PENTA[i0 + k * 2]), k * 0.055, 0.3, 0.07);
    return 0.11 + 0.3;
  },
  bone5(v) {
    const root = 784 * v.pitch;
    for (let k = 0; k < 6; k++) bell(v, semis(root, PENTA[k * 2]), k * 0.06, k === 5 ? 0.6 : 0.3, 0.08);
    return 0.3 + 0.6;
  },
  caught(v) {
    // a small sad "aw-aww"
    const lp = { type: "lowpass" as BiquadFilterType, f: [[0, 2000]] as [number, number][] };
    osc(v, { type: "triangle", f: [[0, 620], [0.12, 560]], dur: 0.14, peak: 0.13, attack: 0.015, filter: lp });
    osc(v, { type: "triangle", f: [[0, 520], [0.32, 370]], start: 0.17, dur: 0.34, peak: 0.13, attack: 0.02, vibrato: [6, 9], filter: lp });
    return 0.17 + 0.34;
  },
  baa(v) {
    // "meh!": higher with every sheep in the chain
    const f = 290 * v.pitch * 2 ** (Math.min(Math.max(v.step, 1) - 1, 9) / 12);
    osc(v, {
      type: "sawtooth",
      f: [[0, f], [0.05, f * 1.08], [0.28, f * 0.93]],
      dur: 0.3,
      peak: 0.08,
      attack: 0.02,
      vibrato: [7.5, f * 0.04],
      filter: { type: "lowpass", f: [[0, 1300]], q: 3 },
    });
    return 0.3;
  },
  spotted(v) {
    // "mew?"
    const p = v.pitch;
    osc(v, { type: "triangle", f: [[0, 520 * p], [0.06, 640 * p], [0.2, 880 * p]], dur: 0.22, peak: 0.2, attack: 0.02, filter: { type: "bandpass", f: [[0, 1300 * p]], q: 0.7 } });
    return 0.22;
  },
  hiss(v) {
    noise(v, { dur: 0.32, peak: 0.04, attack: 0.04, filter: { type: "highpass", f: [[0, 3500]], q: 0.7 } });
    return 0.32;
  },
  mrrp(v) {
    // a sleepy rolled "mrrp?"
    const p = v.pitch;
    const n = osc(v, { type: "triangle", f: [[0, 330 * p], [0.1, 450 * p], [0.22, 390 * p]], dur: 0.22, peak: 0.1, attack: 0.02, filter: { type: "lowpass", f: [[0, 1800]] } });
    // roll the "r": wobble the pitch fast
    const lfo = v.ctx.createOscillator();
    const d = v.ctx.createGain();
    lfo.frequency.value = 26;
    d.gain.value = 30 * p;
    lfo.connect(d).connect(n.frequency);
    lfo.start(v.t);
    lfo.stop(v.t + 0.24);
    return 0.22;
  },
  mrraow(v) {
    // a grumpy but cute "mrraow!"
    const p = v.pitch;
    osc(v, {
      type: "sawtooth",
      f: [[0, 380 * p], [0.12, 560 * p], [0.36, 320 * p]],
      dur: 0.38,
      peak: 0.07,
      attack: 0.02,
      vibrato: [8, 10],
      filter: { type: "lowpass", f: [[0, 900], [0.12, 1800], [0.36, 800]], q: 4 },
    });
    return 0.38;
  },
  oink(v) {
    // two snorts; a zapped pig (step 1) gets one
    const snort = (start: number, k: number) => {
      osc(v, { type: "square", f: [[0, 150 * v.pitch * k], [0.07, 112 * v.pitch * k]], start, dur: 0.08, peak: 0.05, attack: 0.008, filter: { type: "lowpass", f: [[0, 700]], q: 6 } });
      noise(v, { start, dur: 0.07, peak: 0.025, filter: { type: "lowpass", f: [[0, 600]] } });
    };
    snort(0, 1);
    if (v.step === 1) return 0.08;
    snort(0.11, 0.95);
    return 0.19;
  },
  splash(v) {
    noise(v, { dur: 0.42, peak: 0.09, attack: 0.01, filter: { type: "lowpass", f: [[0, 2600], [0.42, 300]], q: 0.8 } });
    osc(v, { f: [[0, 700 * v.pitch], [0.13, 210 * v.pitch]], start: 0.02, dur: 0.14, peak: 0.09 });
    return 0.42;
  },
  start(v) {
    bell(v, 1047, 0, 0.3, 0.08);
    bell(v, 1568, 0.09, 0.4, 0.08);
    return 0.49;
  },
  pause(v) {
    osc(v, { f: [[0, 660], [0.08, 440]], dur: 0.1, peak: 0.07 });
    return 0.1;
  },
  unpause(v) {
    osc(v, { f: [[0, 440], [0.08, 660]], dur: 0.1, peak: 0.07 });
    return 0.1;
  },
  home(v) {
    // a happy little arpeggio
    const notes = [523, 659, 784, 1047, 1319];
    notes.forEach((hz, i) => bell(v, hz, i * 0.1, i === notes.length - 1 ? 0.8 : 0.4, 0.075));
    return 0.4 + 0.8;
  },
  inside(v) {
    // ding-dong
    bell(v, 784, 0, 0.55, 0.07);
    bell(v, 659, 0.22, 0.7, 0.07);
    return 0.92;
  },
  star(v) {
    const hz = [1319, 1568, 2093][Math.min(Math.max(v.step, 1), 3) - 1];
    bell(v, hz, 0, 0.45, 0.08);
    bell(v, hz * 2, 0.05, 0.25, 0.025);
    return 0.45;
  },
  extraLife(v) {
    for (let k = 0; k < 6; k++) bell(v, semis(784, PENTA[k + 2]), k * 0.045, 0.28, 0.06);
    return 0.225 + 0.28;
  },
  gameover(v) {
    // a gentle "oh well", not a fail buzzer
    const lp = { type: "lowpass" as BiquadFilterType, f: [[0, 1800]] as [number, number][] };
    [392, 330, 262].forEach((hz, i) =>
      osc(v, { type: "triangle", f: [[0, hz]], start: i * 0.22, dur: i === 2 ? 0.6 : 0.3, peak: 0.1, attack: 0.02, vibrato: i === 2 ? [5, 4] : undefined, filter: lp }),
    );
    return 0.44 + 0.6;
  },
};

/** How much each sound's pitch may wander between plays. */
export function pitchSpread(name: SoundName): number {
  switch (name) {
    case "start":
    case "pause":
    case "unpause":
    case "home":
    case "inside":
    case "star":
    case "extraLife":
    case "gameover":
    case "bone5":
      return 0; // tunes stay in tune
    case "bone":
      return 0.02;
    default:
      return 0.07;
  }
}

/** The shared output: master volume, a gentle compressor and a soft top end. */
export function masterChain(ctx: BaseAudioContext, volume: number): GainNode {
  const master = ctx.createGain();
  master.gain.value = volume;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -18;
  comp.knee.value = 12;
  comp.ratio.value = 4;
  comp.attack.value = 0.003;
  comp.release.value = 0.15;
  const soft = ctx.createBiquadFilter();
  soft.type = "lowpass";
  soft.frequency.value = 7000;
  master.connect(comp).connect(soft).connect(ctx.destination);
  return master;
}

export function playRecipe(ctx: BaseAudioContext, master: AudioNode, name: SoundName, opts: { t: number; pan: number; step: number; rnd: () => number; pitch?: number }): number {
  const panner = ctx.createStereoPanner();
  panner.pan.value = Math.max(-1, Math.min(1, opts.pan));
  panner.connect(master);
  const spread = pitchSpread(name);
  const pitch = opts.pitch ?? 1 + (opts.rnd() * 2 - 1) * spread;
  return RECIPES[name]({ ctx, out: panner, t: opts.t, pitch, step: opts.step, rnd: opts.rnd });
}
