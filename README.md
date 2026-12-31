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

Real recordings of real animals: small-dog yips and barks, cats meowing, trilling and hissing,
a pig, sheep, plus splashes, wood, a glockenspiel and a bell tree, all under free licenses
(credits below). Sounds that repeat have several recordings (13 barks, five hisses, eight sheep,
five pig grunts, four meows of each kind, four splashes...). The game never plays the same take twice in a row and wobbles the pitch a little,
so a bark never sounds exactly like the last one. Same sounds never pile up: each is spaced out,
and only a few may start at once. The speaker button at the top, or M, turns sound off and on.
Browsers start audio only after the first key press or tap.

**Listen to every sound and every take on the [sounds page](https://karavayki.github.io/puppy-home-web/sounds.html).**

| Moment | Sound |
| --- | --- |
| Bark | one of 13 small-dog yips and barks (a Pomeranian, a Maltipoo, a terrier mix...), sometimes a quick "yip-yip" |
| A bark stuns a cat | three notes of a bell tree |
| Jump | a small whoosh |
| Bouncing off a pig, a cat or the ground | a springy boing (smaller and higher off a cat) |
| Bone | a crunch, then a glockenspiel note that climbs with every bone; a run of four notes for the fifth |
| Electric fence | an electric fizz (a smaller one when a cat or pig gets zapped) |
| Gate | two wooden knocks |
| Caught by a cat | a puppy's whine or whimper |
| Sheep pinball | a sheep's bleat, higher with every sheep in the chain |
| A cat spots you | a short meow |
| A sleepy cat woken up | a cat's trill |
| Landing on a cat | a long grumpy meow |
| Cats hissing at each other | a real cat's hiss, kept quiet |
| Pig | a pig's grunt; a squeal when a pig gets zapped |
| Trough | a splash |
| Start, pause, go on | two glockenspiel notes; wooden clicks |
| Home | a mallet victory tune, then the front door closing behind the puppy |
| Results | a glockenspiel note for each star, and a level-up tune for the extra heart |
| Game over | a gentle mallet tune |

The game logic only queues what happened (`src/core/sounds.ts`). `src/audio/samples.ts` says
which recordings play for each moment, and `tools/build_sounds.py` cuts, cleans (fades, a little
noise reduction on the cats) and compresses them into `public/sounds/` (78 MP3 clips, about
460 KB in all).

### Sound credits

Every clip's source file is listed in `src/audio/clips.json`. The clips were trimmed, faded,
normalized and converted to MP3; the cat meows were also filtered and de-noised.

| Recording | Author | License | Used for |
| --- | --- | --- | --- |
| [Oculus Audio Pack 01](https://developers.meta.com/vr/downloads/package/oculus-audio-pack-1/), from [Meta-open-sound](https://github.com/facebookincubator/Meta-open-sound) | Oculus VR, LLC | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | dog yips, pig squeal, two sheep bleats, whooshes, boings, front door, wooden clicks, mallet tunes |
| Micro Pack - Cat Meows | Ben Burnes (Abstraction) | CC0 1.0 | cat meows |
| 80 CC0 creature SFX | collected by lavender.pet | CC0 1.0 | bone crunches |
| 40 CC0 water, splash and slime SFX | collected by lavender.pet | CC0 1.0 | splashes |
| Retro Arcade Sounds Pack | The Motion Monkey | CC0 1.0 | electric fizz |
| Impact Sounds | Kenney | CC0 1.0 | gate knocks |
| [Versilian Community Sample Library](https://github.com/sgossner/VCSL) (glockenspiel, bell tree) | Versilian Studios and contributors | CC0 1.0 | glockenspiel notes, bell tree |

From [Freesound](https://freesound.org): recordings of real animals only (sounds marked as a
person imitating an animal were left out), each license read on the sound's own page. The
clips come from Freesound's public preview files.

| Recording | Author | License | Used for |
| --- | --- | --- | --- |
| [catHisses1.wav](https://freesound.org/people/Zabuhailo/sounds/146963/) | Zabuhailo | CC0 1.0 | cat hiss |
| [A pig grunting, grumbling and falling asleep (France, Limousin)](https://freesound.org/people/felix.blume/sounds/158746/) | felix.blume | CC0 1.0 | pig grunts |
| [Chihuahua Puppy Whine](https://freesound.org/people/AustinXYZ/sounds/350593/) | AustinXYZ | CC0 1.0 | whine when caught |
| [Cat_Hissing.wav](https://freesound.org/people/ken788/sounds/386738/) | ken788 | CC0 1.0 | cat hiss |
| [Sheep Baa](https://freesound.org/people/emilyws/sounds/414541/) | emilyws | CC0 1.0 | two sheep bleats |
| [bark yelp dog small int.flac](https://freesound.org/people/kyles/sounds/452180/) | kyles | CC0 1.0 | bark |
| [dog small whimper +run.flac](https://freesound.org/people/kyles/sounds/452202/) | kyles | CC0 1.0 | whimper when caught |
| [Cat Hissing](https://freesound.org/people/aunrea/sounds/485952/) | aunrea | CC0 1.0 | cat hiss |
| [Pig.ogg](https://freesound.org/people/egomassive/sounds/536746/) | egomassive | CC0 1.0 | pig grunts (from the recording above) |
| [Pomeranian Small Dog Barking.mp3](https://freesound.org/people/yunjish/sounds/608732/) | yunjish | CC0 1.0 | five barks |
| [Cat Hiss](https://freesound.org/people/cdonahueucsd/sounds/620962/) | cdonahueucsd | CC BY 4.0 | cat hiss |
| [Bark 1.wav](https://freesound.org/people/YUXUANZHAO/sounds/625274/) | YUXUANZHAO | CC0 1.0 | bark |
| [single bark - small to medium dog](https://freesound.org/people/haulaway/sounds/630648/) | haulaway | CC0 1.0 | bark |
| [Cat trill 4](https://freesound.org/people/MBPL/sounds/668825/) | MBPL | CC0 1.0 | cat trill |
| [bah bala oveja/baa bleat sheep.WAV](https://freesound.org/people/SergioJbs/sounds/669872/) | SergioJbs | CC0 1.0 | sheep bleat |
| [Ewe baa](https://freesound.org/people/satoristudios3/sounds/677221/) | satoristudios3 | CC0 1.0 | sheep bleat |
| [Ewe Shetland Sheep Baa](https://freesound.org/people/satoristudios3/sounds/692900/) | satoristudios3 | CC0 1.0 | two sheep bleats |
| [ANMLCat-Blue Snowball Microphone, CU_Hiss_Nicholas Judy_TDC](https://freesound.org/people/designerschoice/sounds/803589/) | designerschoice | CC BY 4.0 | cat hiss |
| [Chatter and Trill](https://freesound.org/people/CatPhony/sounds/850103/) | CatPhony | CC0 1.0 | cat trill |
| [Cat trills shortly (calm/quiet)](https://freesound.org/people/CatPhony/sounds/850104/) | CatPhony | CC0 1.0 | cat trill |

"Cat Hiss" by cdonahueucsd and "ANMLCat-Blue Snowball Microphone, CU_Hiss_Nicholas Judy_TDC" by
designerschoice are licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/);
in this game they were trimmed, filtered, faded, normalized and converted to MP3.

The CC0 packs except VCSL were fetched from
[free-sfx-library](https://github.com/Robj1925/free-sfx-library), which keeps each pack's
license text (see its LICENSE-NOTES.md). VCSL is the instrument library that the Strudel live
coding app uses.

Credit for the Oculus pack, as its license asks: "Oculus Audio Pack 01" by Oculus VR, LLC
(https://developers.meta.com/vr/downloads/package/oculus-audio-pack-1/), licensed under CC BY 4.0.
Files renamed to the UCS naming convention; OGG previews transcoded from the original WAVs. In this
game the clips were also trimmed, faded, normalized and converted to MP3.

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

The live site counts visits anonymously with [GoatCounter](https://www.goatcounter.com/) (`src/visits.ts`, no
cookies). Local copies and automated tests send nothing.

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
