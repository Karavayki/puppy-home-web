/**
 * Sound cues: the game logic only says *what happened*; the audio layer (src/audio) decides
 * how it sounds, whether it is muted, and drops repeats that come too fast.
 */
export const SOUND_NAMES = [
  // puppy
  "bark",
  "stun",
  "jump",
  "boing",
  "zap",
  "gate",
  "bone",
  "bone5",
  "caught",
  // other animals
  "baa",
  "spotted",
  "hiss",
  "mrrp",
  "mrraow",
  "oink",
  "zapSmall",
  "splash",
  // screens
  "start",
  "pause",
  "unpause",
  "home",
  "inside",
  "star",
  "extraLife",
  "gameover",
] as const;
export type SoundName = (typeof SOUND_NAMES)[number];

export interface SoundCue {
  name: SoundName;
  /** stereo position, -1 (left) .. 1 (right) */
  pan: number;
  /** a step that some sounds use to rise in pitch: bone count, sheep combo, star number */
  step: number;
}

/** Cues waiting for the audio layer. Capped so that nothing grows when nobody drains it. */
export const MAX_QUEUED = 24;
