# Puppy Finds Home (browser edition)

**Play it at https://karavayki.github.io/puppy-home-web/**: guide a little puppy across an
endless-feeling, wrapping garden to its cottage while dodging cats (keyboard is best; phones and
tablets get on-screen controls).

This is a browser port of [Puppy Finds Home](https://github.com/Karavayki/puppy-home), the
isometric pygame game. Written in TypeScript with [PixiJS](https://pixijs.com/) (WebGL) and
[Vite](https://vite.dev/). The build is plain static files, so it can be hosted anywhere,
for example GitHub Pages.

The goal is the same game, 1:1 in look and behaviour. The sprites are the very same pixels:
they are baked by the original numpy ray-caster (copied unchanged into `art/pup/`) into one
PNG atlas, and the game rules are a line-by-line port of the Python code.

## Play

    npm ci
    npm run dev          # http://localhost:5173
    npm run build        # static site in dist/
    npm run preview      # serve dist/ at http://localhost:4173

Controls: arrows/WASD move · Space bark (stuns nearby cats) · Shift/X jump · P pause · M sound on/off · F3 debug ·
F11 or double-click for full screen. On phones and tablets an on-screen pad appears (hold the
arrows to walk, Bark, Jump, II to pause; tap the game to start or go on).

The best score and the sound on/off choice are kept in the browser's local storage.

### Sound

Small, soft sound effects, made in the browser with the Web Audio API (no sound files, so
nothing to license). Each one is short, its pitch wanders a little so repeats don't grate,
repeats of the same sound are spaced out, and only a few may start at once. The speaker button
at the top, or M, turns sound off and on. Browsers start audio only after the first key press
or tap. The game logic only queues what happened (`src/core/sounds.ts`); `src/audio/` decides
how it sounds.

| Moment | Sound |
| --- | --- |
| Bark | a little "yip" (sometimes "yip-yip"); twinkling stars if it stuns a cat |
| Jump | a soft rising "hup" |
| Bouncing off a pig, a cat or the ground | a springy boing |
| Bone | three rising chimes, a step higher with each bone; a longer run for the fifth |
| Electric fence | a soft fizz (a smaller one when a cat or pig gets zapped) |
| Gate | a wooden click-clack |
| Caught by a cat | a small sad "aw-aww" |
| Sheep pinball | "meh!", a little higher with every sheep in the chain |
| A cat spots you | "mew?" |
| Cats hissing at each other | a quiet hiss |
| A sleepy cat woken up | "mrrp?" |
| Landing on a cat | a grumpy "mrraow!" |
| Pig | two snorts |
| Trough | a splash and a bloop |
| Start, pause, go on | a two-note chime, soft blips |
| Home | a happy arpeggio, then "ding-dong" at the door |
| Results | a chime for each star, a sparkle for the extra heart |
| Game over | a gentle three-note "oh well" |

## How it is built

| Original (Python) | Port (TypeScript) | Notes |
|---|---|---|
| `pup/world.py` | `src/core/world.ts` | Torus maths, level generation, A*, line of sight. Cells are integer ids on flat byte grids. |
| `pup/actors.py` | `src/core/actors.ts` | Puppy, cats, pigs, sheep, flocks. |
| `pup/autopilot.py` | `src/core/autopilot.ts` | Title-screen demo and test driver. |
| `pup/game.py` (rules) | `src/core/game.ts` | State machine, contacts, scoring, camera. No drawing code. |
| `pup/fx.py` (particles) | `src/core/fx.ts` | Particle simulation only. |
| `pup/ground.py` | `src/render/ground.ts` | Lawn chunks painted on a 2D canvas, a slice per frame, then uploaded as textures. |
| `pup/game.py` (drawing), `pup/gfx.py` | `src/render/renderer.ts`, `canvas.ts`, `text.ts` | Depth-sorted sprites, cones, lights, HUD, screens. |
| `pup/bake.py`, `models.py`, `render3d.py` | `art/` | Unchanged; `art/export_atlas.py` packs the output into `public/sprites/`. |
| `puppy_home.py` | `src/main.ts` | Loading, the frame loop, keyboard and touch input. |

Everything in `src/core` is plain TypeScript with no browser or PixiJS code, so the tests run
headless in Node. `src/render` reads the game state and draws it; it never changes the rules.

Drawing follows pygame closely: colour grading per time of day is done on the GPU for the
sprite atlas and with pygame's exact blend maths on the CPU for the lawn props; additive effects
(sparks, eye glow, night lights, fireflies) use opaque textures so they add the same colour that
pygame's `BLEND_ADD` did; text uses DejaVu Sans Bold with the same outline and shadow.

To rebuild the sprites after changing the models (needs numpy and Pillow, not pygame):

    npm run atlas

## Tests

    npm test             # mechanics, level fuzz and soak (about 10 s)
    npm run test:soak    # long soak: 6 seeds x 8 levels x 120 s of autopilot play
    npm run e2e          # browser checks in Chromium with Playwright (builds first: npm run build)

- `tests/mechanics.test.ts`: all 40 checks of the original `tests/test_mechanics.py`, plus checks
  for bones, bark, catching, scoring, keyboard mapping and wrapping.
- `tests/levels.test.ts`: the level fuzz of `tests/test_levels.py` (12 seeds x 8 levels), with a
  few extra checks on bone, trough and cat counts.
- `tests/soak.test.ts`: the soak of `tests/test_soak.py`: the autopilot plays many seeds and levels
  while every frame is checked (positions inside the world, nobody inside an obstacle, sane numbers),
  and every screen is walked through (title, intro, play, pause, home, results, next level, game over).
- `e2e/game.spec.ts`: the real build in Chromium: every screen and time of day is drawn and saved
  as a screenshot, keyboard and touch input, pause, the real-time loop, and a one-minute autopilot
  run with no page errors.

CI (`.github/workflows/ci.yml`) runs all of these on every push and keeps the screenshots as a
build artifact. `tools/side_by_side.py` puts them next to the original game's screenshots
(`python3 tools/drive.py shots DIR` in the original repo).

## Differences from the original

- Random numbers come from a different generator, so a given seed makes a different garden.
- Two bugs that the long soak found are fixed (both are in the original too):
  - a wrapped position could round to exactly 168, one past the edge of the world;
  - a pig could push a cat into the next cell, and the cat's walk could then cut a corner
    through a bush. Pushed cats now stay in their cell.
- The odd glint on a bone is decided in the update step, not while drawing.
- Esc on the title screen does nothing (a web page can't quit). F11 or double-click toggles full screen.
- Touch controls are new.
- Sound effects are new (the original is silent).

## Hosting on GitHub Pages

Play it at **https://karavayki.github.io/puppy-home-web/**.

`.github/workflows/pages.yml` builds the site and deploys `dist/` to GitHub Pages on every push
to `main`. The build uses relative paths, so `dist/` also works from any other static host or folder.

## License and credit

MIT, see `LICENSE`. Game design, art code and the original implementation are from
[puppy-home](https://github.com/Karavayki/puppy-home) (Andrei Kuznetsov). The font
is DejaVu Sans Bold (Bitstream Vera license, free to redistribute).
