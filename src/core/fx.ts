/** Particle simulation (from pup/fx.py). Particles live in unwrapped screen-pixel coordinates.
 * This part has no drawing: the renderer reads the particle list. */
import type { RGB } from "./config";
import { fxRandom as R } from "./rng";

export type ParticleKind =
  | "dust"
  | "spark"
  | "heart"
  | "confetti"
  | "text"
  | "star"
  | "blade"
  | "smoke"
  | "leaf"
  | "firefly"
  | "bolt"
  | "ripple"
  | "ring";

export interface TextSpec {
  s: string;
  size: number;
  color: RGB;
  outline: RGB | null;
  ow: number;
  shadow: boolean;
}

export class Particle {
  life: number;
  max: number;
  /** bolt jitter, chosen once per frame by the renderer */
  constructor(
    public kind: ParticleKind,
    public x: number,
    public y: number,
    public vx = 0,
    public vy = 0,
    life = 1.0,
    public size = 1.0,
    public color: RGB | null = null,
    public text: TextSpec | null = null,
    public rot = 0,
    public vr = 0,
  ) {
    this.life = this.max = life;
  }
}

interface AddOpts {
  life?: number;
  size?: number;
  color?: RGB;
  text?: TextSpec;
  rot?: number;
  vr?: number;
}

const CONFETTI: RGB[] = [
  [255, 90, 110],
  [255, 210, 70],
  [120, 210, 255],
  [150, 240, 130],
  [220, 150, 255],
];

export const LEAF_COLORS: RGB[] = [
  [214, 140, 50],
  [186, 96, 40],
  [150, 176, 60],
  [232, 186, 70],
];

export class FX {
  static readonly MAX = 420;
  p: Particle[] = [];

  add(kind: ParticleKind, x: number, y: number, vx = 0, vy = 0, o: AddOpts = {}): void {
    if (this.p.length < FX.MAX)
      this.p.push(new Particle(kind, x, y, vx, vy, o.life ?? 1, o.size ?? 1, o.color ?? null, o.text ?? null, o.rot ?? 0, o.vr ?? 0));
  }

  // -- emitters ------------------------------------------------------
  puff(x: number, y: number, n = 1, spread = 6): void {
    for (let i = 0; i < n; i++)
      this.add("dust", x + R.uniform(-spread, spread), y + R.uniform(-3, 3), R.uniform(-14, 14), R.uniform(-16, -4), {
        life: R.uniform(0.35, 0.6),
      });
  }

  sparkles(x: number, y: number, n = 10, speed = 80): void {
    for (let i = 0; i < n; i++) {
      const a = R.uniform(0, 2 * Math.PI);
      const s = R.uniform(0.3, 1) * speed;
      this.add("spark", x, y, Math.cos(a) * s, Math.sin(a) * s * 0.6 - 30, { life: R.uniform(0.4, 0.8) });
    }
  }

  hearts(x: number, y: number, n = 8): void {
    for (let i = 0; i < n; i++)
      this.add("heart", x + R.uniform(-20, 20), y + R.uniform(-10, 10), R.uniform(-25, 25), R.uniform(-90, -50), {
        life: R.uniform(1.0, 1.6),
      });
  }

  confetti(x: number, y: number, n = 60): void {
    for (let i = 0; i < n; i++) {
      const a = R.uniform(-Math.PI, 0);
      const s = R.uniform(120, 300);
      this.add("confetti", x, y, Math.cos(a) * s, Math.sin(a) * s, {
        life: R.uniform(1.4, 2.4),
        color: R.choice(CONFETTI),
        rot: R.uniform(0, 6),
        vr: R.uniform(-12, 12),
        size: R.uniform(3, 6),
      });
    }
  }

  textPop(x: number, y: number, s: string, color: RGB = [255, 236, 120], size = 22): void {
    this.add("text", x, y, 0, -46, { life: 1.0, text: { s, size, color, outline: [46, 30, 40], ow: 2, shadow: true } });
  }

  starsBurst(x: number, y: number, n = 6): void {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 2 * Math.PI;
      this.add("star", x, y, Math.cos(a) * 90, Math.sin(a) * 50 - 20, { life: 0.6 });
    }
  }

  zzz(x: number, y: number): void {
    this.add("text", x, y, R.uniform(8, 16), -20, {
      life: 1.6,
      text: { s: "z", size: 16, color: [230, 236, 255], outline: [40, 50, 90], ow: 1, shadow: false },
    });
  }

  rustle(x: number, y: number): void {
    for (let i = 0; i < 3; i++)
      this.add("blade", x + R.uniform(-10, 10), y + R.uniform(-6, 2), R.uniform(-30, 30), R.uniform(-60, -30), {
        life: 0.45,
        color: R.choice<RGB>([
          [90, 160, 60],
          [120, 186, 70],
        ]),
        rot: R.uniform(0, 6),
        vr: R.uniform(-10, 10),
      });
  }

  chimney(x: number, y: number): void {
    this.add("smoke", x + R.uniform(-2, 2), y, R.uniform(4, 12), R.uniform(-26, -18), { life: R.uniform(2.0, 3.0) });
  }

  leaf(x: number, y: number): void {
    const k = R.randrange(LEAF_COLORS.length);
    this.add("leaf", x, y, R.uniform(20, 50), R.uniform(8, 22), {
      life: R.uniform(6, 10),
      size: k,
      rot: R.uniform(0, 12),
      vr: R.uniform(1.5, 4),
    });
  }

  firefly(x: number, y: number): void {
    this.add("firefly", x, y, R.uniform(-10, 10), R.uniform(-8, 8), { life: R.uniform(4, 8), rot: R.uniform(0, 6) });
  }

  zap(x: number, y: number): void {
    for (let i = 0; i < 5; i++)
      this.add("bolt", x, y, 0, 0, { life: R.uniform(0.18, 0.35), rot: R.uniform(0, 6.3), size: R.uniform(14, 30) });
    for (let i = 0; i < 10; i++) {
      const a = R.uniform(0, 2 * Math.PI);
      const s = R.uniform(40, 140);
      this.add("spark", x, y, Math.cos(a) * s, Math.sin(a) * s * 0.6 - 40, { life: R.uniform(0.2, 0.5) });
    }
  }

  rippleAt(x: number, y: number): void {
    this.add("ripple", x, y, 0, 0, { life: 1.4 });
  }

  // -- update --------------------------------------------------------
  update(dt: number): void {
    const alive: Particle[] = [];
    for (const q of this.p) {
      q.life -= dt;
      if (q.life <= 0) continue;
      switch (q.kind) {
        case "confetti":
          q.vy += 340 * dt;
          q.vx *= 1 - 1.6 * dt;
          q.vy *= 1 - 1.2 * dt;
          break;
        case "spark":
        case "star":
          q.vy += 120 * dt;
          q.vx *= 1 - 2 * dt;
          break;
        case "heart":
          q.vx = Math.sin(q.life * 6) * 20;
          break;
        case "leaf":
          q.vx += Math.sin(q.life * 1.7 + q.rot) * 20 * dt;
          break;
        case "firefly":
          q.vx += Math.sin(q.life * 2 + q.rot) * 30 * dt;
          q.vy += Math.cos(q.life * 1.6 + q.rot) * 30 * dt;
          q.vx *= 0.98;
          q.vy *= 0.98;
          break;
        case "blade":
          q.vy += 200 * dt;
          break;
        default:
          break;
      }
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      q.rot += q.vr * dt;
      alive.push(q);
    }
    this.p = alive;
  }
}
