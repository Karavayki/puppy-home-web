/** Entry point: loads the art, runs the game loop, wires keyboard and touch input (puppy_home.py). */
import { Application } from "pixi.js";
import { SH, SW } from "./core/config";
import { CONFIRM, Game, type Storage } from "./core/game";
import { localMuteStore } from "./audio/board";
import { measureSound, Sfx } from "./audio/sfx";
import { Atlas } from "./render/atlas";
import { Renderer } from "./render/renderer";
import { loadFont } from "./render/text";
import { countVisit, reached, watchPlay } from "./visits";
import "./style.css";

countVisit("/puppy-home-web/", "Puppy Finds Home");

const BEST_KEY = "puppy-home-best";
const browserStorage: Storage = {
  loadBest: () => {
    try {
      return Number(localStorage.getItem(BEST_KEY) ?? 0) || 0;
    } catch {
      return 0;
    }
  },
  saveBest: (v) => {
    try {
      localStorage.setItem(BEST_KEY, String(v));
    } catch {
      /* private mode: no saved best */
    }
  },
};

const GAME_KEYS = new Set([
  "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", "ShiftLeft", "ShiftRight",
  "KeyW", "KeyA", "KeyS", "KeyD", "KeyX", "KeyJ", "KeyP", "KeyQ", "Enter", "NumpadEnter", "Escape", "F3",
]);

async function main() {
  const params = new URLSearchParams(location.search);
  const status = document.getElementById("status")!;
  const bar = document.getElementById("bar") as HTMLDivElement;
  const setProgress = (k: number, msg: string) => {
    bar.style.width = `${Math.round(k * 100)}%`;
    status.textContent = msg;
  };
  const base = import.meta.env.BASE_URL;
  setProgress(0.1, "Loading the font...");
  await loadFont(`${base}fonts/DejaVuSans-Bold.ttf`);

  const app = new Application();
  await app.init({
    width: SW,
    height: SH,
    background: 0x221c32,
    preference: "webgl",
    antialias: true,
    resolution: 1,
    autoDensity: false,
    powerPreference: "high-performance",
  });
  app.ticker.stop(); // we drive frames ourselves, like the pygame loop
  const holder = document.getElementById("game")!;
  holder.appendChild(app.canvas);

  setProgress(0.4, "Loading the puppy, the cats and the garden...");
  const atlas = new Atlas();
  await atlas.load(`${base}sprites/`, app.renderer);
  setProgress(0.9, "Planting the garden...");

  const seed = params.has("seed") ? Number(params.get("seed")) : undefined;
  const game = new Game(seed, browserStorage);
  const renderer = new Renderer(atlas, app.renderer);
  const touch = matchMedia("(pointer: coarse)").matches || params.has("touch");
  renderer.touch = touch;
  app.stage.addChild(renderer.p.root);

  // optional start-up for tests and demos: ?level=3&state=play&autoplay=1
  if (params.has("level")) game.startLevel(Number(params.get("level")));
  if (params.get("state") === "play") {
    game.state = "play";
    game.iris = 1;
  }
  if (params.has("autoplay")) game.autoplay = true;

  // --- sound ---------------------------------------------------------
  const sfx = new Sfx(localMuteStore());
  sfx.preload();
  const muteBtn = document.getElementById("mute") as HTMLButtonElement;
  const showMute = () => {
    // a little speaker: sound waves when on, a cross when off
    muteBtn.innerHTML =
      '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/>' +
      (sfx.muted
        ? '<path d="M16 9l6 6M22 9l-6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'
        : '<path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/>') +
      "</svg>";
    muteBtn.setAttribute("aria-pressed", String(sfx.muted));
    muteBtn.setAttribute("aria-label", sfx.muted ? "Sound off (M)" : "Sound on (M)");
    muteBtn.title = muteBtn.getAttribute("aria-label")!;
  };
  const toggleMute = () => {
    sfx.unlock();
    sfx.toggleMute();
    showMute();
  };
  muteBtn.hidden = false;
  showMute();
  muteBtn.addEventListener("pointerdown", (e) => e.stopPropagation());
  muteBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleMute();
    muteBtn.blur();
  });
  // browsers start audio only after a key press or a tap
  for (const ev of ["keydown", "pointerdown"]) window.addEventListener(ev, () => sfx.unlock(), { capture: true });

  // --- input ---------------------------------------------------------
  const held = new Set<string>();
  window.addEventListener("keydown", (e) => {
    if (e.code === "KeyM") {
      if (!e.repeat) toggleMute();
      return;
    }
    if (GAME_KEYS.has(e.code)) e.preventDefault();
    if (e.code === "F11") {
      e.preventDefault();
      toggleFullscreen();
      return;
    }
    held.add(e.code);
    if (!e.repeat) game.handleKey(e.code);
  });
  window.addEventListener("keyup", (e) => held.delete(e.code));
  window.addEventListener("blur", () => held.clear());
  setupTouch(game, held, touch);

  function toggleFullscreen() {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.();
  }
  app.canvas.addEventListener("dblclick", toggleFullscreen);

  // --- loop ----------------------------------------------------------
  let updMs = 0;
  let drawMs = 0;
  let fps = 60;
  const frame = (dt: number) => {
    const t0 = performance.now();
    game.update(dt, held);
    sfx.drain(game.sounds);
    const t1 = performance.now();
    renderer.draw(game);
    if (hooks.auditing) for (const v of renderer.p.audit()) if (hooks.auditLog.length < 50) hooks.auditLog.push(`t=${game.t.toFixed(2)} ${game.state}: ${v}`);
    app.renderer.render(app.stage);
    const t2 = performance.now();
    updMs += (t1 - t0 - updMs) * 0.05;
    drawMs += (t2 - t1 - drawMs) * 0.05;
    fps += (1 / Math.max(dt, 1e-3) - fps) * 0.05;
    game.perf = [updMs, drawMs, fps];
  };

  // test hooks (used by the Playwright checks; harmless otherwise)
  const hooks = {
    game,
    renderer,
    paused: params.has("manual"),
    /** when true, every drawn frame checks that each Graphics stays inside its declared area */
    auditing: params.has("audit"),
    auditLog: [] as string[],
    sfx,
    measureSound,
    /** run n frames at exactly 1/60 s each; draw every `every`-th frame and always the last */
    advance(n: number, every = 1) {
      for (let i = 0; i < n; i++) {
        if (every > 1 && i % every !== 0 && i !== n - 1) {
          game.update(1 / 60, held);
          sfx.drain(game.sounds);
        }
        else frame(1 / 60);
      }
    },
    key(code: string) {
      game.handleKey(code);
    },
    hold(code: string, on: boolean) {
      if (on) held.add(code);
      else held.delete(code);
    },
  };
  (window as unknown as { __puppy: typeof hooks }).__puppy = hooks;

  watchPlay("puppy-home-web", "Puppy Finds Home", () => {
    if (game.demo || game.state === "title") return { playing: false }; // the title screen plays by itself
    const marks = reached("level", game.levelNum, [2, 3, 5, 8, 12, 20]);
    if (game.state === "gameover") marks.push(["game-over", "game over"]);
    return { playing: game.state === "play", marks };
  });

  let last = performance.now();
  const tick = (now: number) => {
    requestAnimationFrame(tick); // schedule first, so one bad frame can't stop the loop
    // rAF time stamps can be a little older than performance.now(): never step backwards
    const dt = Math.min(Math.max((now - last) / 1000, 0), 1 / 20);
    last = Math.max(last, now);
    if (!hooks.paused && dt > 0) frame(dt);
  };
  frame(1 / 60);
  document.body.classList.add("ready");
  requestAnimationFrame(tick);
}

/** On-screen pad for phones and tablets: hold the arrows to walk, tap Bark / Jump, tap the game to confirm. */
function setupTouch(game: Game, held: Set<string>, show: boolean) {
  const pad = document.getElementById("touch")!;
  if (!show) {
    pad.remove();
    return;
  }
  pad.hidden = false;
  const bind = (el: Element, code: string, hold: boolean) => {
    const down = (e: Event) => {
      e.preventDefault();
      if (hold) held.add(code);
      game.handleKey(code);
      el.classList.add("on");
    };
    const up = (e: Event) => {
      e.preventDefault();
      held.delete(code);
      el.classList.remove("on");
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("pointerleave", up);
  };
  for (const el of pad.querySelectorAll<HTMLElement>("[data-key]")) bind(el, el.dataset.key!, el.dataset.hold === "1");
  document.getElementById("game")!.addEventListener("pointerdown", () => {
    if (game.state !== "play") game.handleKey(game.state === "paused" ? "Enter" : CONFIRM[0]);
  });
}

main().catch((err) => {
  const s = document.getElementById("status");
  if (s) s.textContent = `Sorry, the game could not start: ${err instanceof Error ? err.message : String(err)}`;
  console.error(err);
});
