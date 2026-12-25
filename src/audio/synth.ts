/**
 * Sounds made with the Web Audio API, for the one cue that has no recording (the cats' hiss),
 * and the shared output chain that every sound goes through.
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

export const RECIPES: Partial<Record<SoundName, Recipe>> = {
  // no free recording of a real cat hiss could be found with clear terms, and a hiss is just
  // breathy noise, so this one is still made in the browser
  hiss(v) {
    noise(v, { dur: 0.32, peak: 0.04, attack: 0.04, filter: { type: "highpass", f: [[0, 3500]], q: 0.7 } });
    return 0.32;
  },
};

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
  soft.frequency.value = 12000;
  master.connect(comp).connect(soft).connect(ctx.destination);
  return master;
}

export function playRecipe(ctx: BaseAudioContext, master: AudioNode, name: SoundName, opts: { t: number; pan: number; step: number; rnd: () => number; pitch?: number }): number {
  const panner = ctx.createStereoPanner();
  panner.pan.value = Math.max(-1, Math.min(1, opts.pan));
  panner.connect(master);
  const recipe = RECIPES[name];
  if (!recipe) return 0;
  return recipe({ ctx, out: panner, t: opts.t, pitch: opts.pitch ?? 1, step: opts.step, rnd: opts.rnd });
}
