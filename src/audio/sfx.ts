/** Glue between the game's sound cues and the speakers: loads the recordings and plays them. */
import { SOUND_NAMES, type SoundCue, type SoundName } from "../core/sounds";
import { type MuteStore, SoundBoard } from "./board";
import { CLIP_IDS, type ClipId, SOUNDS, type Take, TakePicker, takeLength } from "./samples";
import { masterChain, playRecipe } from "./synth";

export const VOLUME = 1.0;

/** The folder the clips are served from (next to index.html in the build). */
export const soundsBase = (): string => `${import.meta.env.BASE_URL}sounds/`;

/** Download every clip as bytes; decoding waits for an audio context. */
export function fetchClips(base = soundsBase()): Promise<Map<ClipId, ArrayBuffer>> {
  return Promise.all(
    CLIP_IDS.map(async (id) => {
      const r = await fetch(`${base}${id}.mp3`);
      if (!r.ok) throw new Error(`sound ${id}: HTTP ${r.status}`);
      return [id, await r.arrayBuffer()] as const;
    }),
  ).then((pairs) => new Map(pairs));
}

export async function decodeClips(ctx: BaseAudioContext, bytes: Map<ClipId, ArrayBuffer>, only?: Set<ClipId>): Promise<Map<ClipId, AudioBuffer>> {
  const out = new Map<ClipId, AudioBuffer>();
  await Promise.all(
    [...bytes].map(async ([id, b]) => {
      if (only && !only.has(id)) return;
      out.set(id, await ctx.decodeAudioData(b.slice(0)));
    }),
  );
  return out;
}

/** Schedule one take; returns how long it lasts. */
export function playTake(
  ctx: BaseAudioContext,
  master: AudioNode,
  buffers: Map<ClipId, AudioBuffer>,
  take: Take,
  opts: { t: number; pan: number; gain: number; pitch: number },
): number {
  const panner = ctx.createStereoPanner();
  panner.pan.value = Math.max(-1, Math.min(1, opts.pan));
  panner.connect(master);
  let end = 0;
  for (const layer of take) {
    const buf = buffers.get(layer.clip);
    if (!buf) continue;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const rate = (layer.rate ?? 1) * opts.pitch;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = opts.gain * (layer.gain ?? 1);
    src.connect(g).connect(panner);
    const t0 = opts.t + (layer.at ?? 0);
    src.start(t0);
    end = Math.max(end, (layer.at ?? 0) + buf.duration / rate);
  }
  return end;
}

export class Sfx {
  board: SoundBoard;
  ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private bytes: Promise<Map<ClipId, ArrayBuffer>> | null = null;
  private buffers = new Map<ClipId, AudioBuffer>();
  private picker = new TakePicker();
  /** names of the sounds that were let through, newest last (for tests and the curious) */
  played: string[] = [];
  /** which take each let-through sound used, as "name:index" (for tests) */
  takes: string[] = [];
  loaded = 0;
  loadError: string | null = null;

  constructor(store: MuteStore | null) {
    this.board = new SoundBoard(store);
  }

  /** Start downloading the recordings (small: about a third of a megabyte). */
  preload(): void {
    if (this.bytes) return;
    this.bytes = fetchClips();
    this.bytes.catch((e) => {
      this.loadError = String(e);
    });
  }

  /** Browsers only allow sound after the player has pressed or tapped something. */
  unlock(): void {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this.master = masterChain(this.ctx, VOLUME);
        this.preload();
        const ctx = this.ctx;
        void this.bytes!.then(async (bytes) => {
          this.buffers = await decodeClips(ctx, bytes);
          this.loaded = this.buffers.size;
        }).catch((e) => {
          this.loadError = String(e);
        });
      }
      if (this.ctx.state === "suspended") void this.ctx.resume();
    } catch {
      this.ctx = null; // no audio on this device: play on in silence
    }
  }

  get muted(): boolean {
    return this.board.muted;
  }

  toggleMute(): boolean {
    return this.board.toggle();
  }

  /** Play (or drop) the cues the game queued this frame, and empty the queue. */
  drain(cues: SoundCue[]): void {
    const now = performance.now() / 1000;
    for (const cue of cues) {
      if (!this.board.accept(cue, now)) continue;
      this.played.push(cue.name);
      if (this.played.length > 300) this.played.splice(0, 100);
      this.play(cue);
    }
    cues.length = 0;
  }

  private play(cue: SoundCue): void {
    const def = SOUNDS[cue.name];
    const running = this.ctx && this.master && this.ctx.state === "running";
    if (def.synth) {
      if (running) playRecipe(this.ctx!, this.master!, cue.name, { t: this.ctx!.currentTime + 0.005, pan: cue.pan, step: cue.step, rnd: Math.random });
      return;
    }
    const takes = def.takes(cue.step);
    const i = this.picker.pick(`${cue.name}/${cue.step}`, takes.length, Math.random);
    this.takes.push(`${cue.name}:${i}`);
    if (this.takes.length > 300) this.takes.splice(0, 100);
    if (!running) return;
    const pitch = 1 + (Math.random() * 2 - 1) * def.spread;
    playTake(this.ctx!, this.master!, this.buffers, takes[i], { t: this.ctx!.currentTime + 0.005, pan: cue.pan, gain: def.gain, pitch });
  }
}

/** Render one sound offline (its first take, or `take`) and measure it (used by the browser tests). */
export async function measureSound(name: SoundName, step = 1, take = 0): Promise<{ peak: number; rms: number; audible: number; length: number }> {
  const rate = 44100;
  const ctx = new OfflineAudioContext(2, rate * 4, rate);
  const master = masterChain(ctx, VOLUME);
  const def = SOUNDS[name];
  let length: number;
  if (def.synth) length = playRecipe(ctx, master, name, { t: 0.01, pan: 0, step, rnd: () => 0.5, pitch: 1 });
  else {
    const t = def.takes(step)[take];
    const need = new Set(t.map((l) => l.clip));
    const bytes = await fetchClips();
    const buffers = await decodeClips(ctx, bytes, need);
    length = playTake(ctx, master, buffers, t, { t: 0.01, pan: 0, gain: def.gain, pitch: 1 });
    length = Math.max(length, takeLength(t));
  }
  const buf = await ctx.startRendering();
  const d = buf.getChannelData(0);
  let peak = 0;
  let sum = 0;
  let lastLoud = 0;
  for (let i = 0; i < d.length; i++) {
    const a = Math.abs(d[i]);
    if (a > peak) peak = a;
    sum += a * a;
    if (a > 0.003) lastLoud = i;
  }
  return { peak, rms: Math.sqrt(sum / d.length), audible: lastLoud / rate, length };
}

export { SOUND_NAMES };
