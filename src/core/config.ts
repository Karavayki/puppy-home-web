/** Layout, tuning and palette constants (from pup/config.py and pup/game.py). */
export const SW = 1024;
export const SH = 640;
export const FPS = 60;

export type RGB = readonly [number, number, number];

export interface Phase {
  name: string;
  grade: readonly [number, number, number];
  light: number;
  shadow: readonly [number, number];
  icon: "sun" | "sunset" | "moon";
}

// Time of day phases, cycled per level.
export const PHASES: readonly Phase[] = [
  { name: "Morning", grade: [1.0, 1.02, 0.98], light: 0, shadow: [5, 3], icon: "sun" },
  { name: "Noon", grade: [1.05, 1.05, 1.0], light: 0, shadow: [1, 2], icon: "sun" },
  { name: "Golden Hour", grade: [1.2, 0.93, 0.68], light: 0, shadow: [-7, 3], icon: "sunset" },
  { name: "Dusk", grade: [0.7, 0.58, 0.84], light: 170, shadow: [-6, 2], icon: "moon" },
  { name: "Night", grade: [0.36, 0.44, 0.72], light: 150, shadow: [0, 2], icon: "moon" },
];

export const ACTIVE_R = 12.0; // cats farther than this (tiles, wrapped) are frozen
