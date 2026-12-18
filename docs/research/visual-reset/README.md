# Visual reset: findings and revised plan for epic #116

Date: 2026-12-18. Status: accepted by the owner, and the issues were updated the same day. No game code has changed.

## Summary

- **Retro:** change how the art is made. Build each creature once as a posable 3D model, then bake its poses to 40 px sprites. Warping one painted still per direction cannot produce a living character.
- **Modern:** fix light and colour first, then replace costly screen effects with lighting baked ahead of time. The black void is mostly nine colour values.
- **Shared:** the same models feed both renderers, so each character is designed once.

![Retro prototype in motion](living-pip.gif)

This is a prototype scene in the `classic-01` layout, not the game. All of its art is original.

## What the 1996 game actually looks like

Studied from [four screenshots](https://www.macintoshrepository.org/6210-bubble-trouble) and [gameplay footage](https://www.youtube.com/watch?v=Ymh5pgYBHic). Only statistics and descriptions were kept. No original image is stored in this repository.

| Trait | Original | Consequence for us |
|---|---|---|
| Creatures | Soft-shaded 3D look with cartoon personality; big eyes and heavy eyelids | The face carries the character. Eyes need lids, gaze and blinking |
| Turning | The hero passes through in-between angles | Needs diagonal turn frames, which we do not have |
| Enemies | The eel changes its whole body shape every few frames | Needs real poses, not shifted or stretched copies |
| Floors | One dominant, very saturated hue per level set, slightly soft | Keep the floor softer than the sprites |
| Bubbles | The brightest thing on screen, lavender-white, thin dark rim | The maze reads instantly |
| Hits | Orange starburst, then chunky single-colour stars | Short, loud and simple |
| Air bubbles | Outlines wobble as they rise | Cheap ambient life |
| Level change | The old level slides out sideways as the new one slides in, about half a second | We should add this |

The game ran at [640 × 480 in 256 colours](https://atpm.com/4.03/page12.shtml). Ambrosia called it ["cartoon-style animated creatures"](https://www.macworld.com/article/154153/bubble.html). The issues' "zero cartoon" wording is right about outlines but wrong about personality.

### Measured floor targets

Values are luminance percentiles (0 to 1) of everything that is not a white bubble, so they include sprites. Video compression makes them approximate.

| Scene | Dark (10%) | Middle (50%) | Bright (90%) | Saturation | Hue |
|---|---|---|---|---|---|
| Original, dark reef | 0.03 | 0.12 | 0.39 | 0.66 | 187° |
| Original, scarlet | 0.15 | 0.21 | 0.48 | 0.99 | 5° |
| Original, magenta | 0.13 | 0.34 | 0.58 | 0.70 | 335° |
| Original, cobalt | 0.08 | 0.25 | 0.47 | 0.98 | 227° |
| Ours, shipped `classic-01` | 0.18 | 0.23 | 0.62 | 0.81 | 194° |
| New prototype scene | 0.03 | 0.12 | 0.29 | 0.67 | 187° |

The shipped floor has no real darks, so it looks flat.

## Why Pip had "zero life"

1. **The art method.** The uncommitted prototype has three painted stills of Pip (side, front, back). Its frames are rotations and stretches of those.
2. **The frame rules.** `spriteManifest.ts` rejects any sheet whose frame count differs from a fixed number, and idle is fixed at 2.
3. **Missing states.** There is one `pip_idle` for all directions, and no turn, blink or glance.

Better paintings would not fix points 2 and 3.

![Baked poses](pip-urchin-poses.png)

The test baked 192 frames of two characters in about 3 seconds, using only Three.js and the Playwright browser already installed.

## Modern: what is wrong

| Before | Same build, nine colour values changed |
|---|---|
| ![Before](modern-before.jpg) | ![After](modern-palette-test.jpg) |

1. **Water is near-black.** Background and fog are `#05131E` and `#071B2A`, so distance fades to black.
2. **The frame budget goes to the wrong things.** On an Apple M5 at 2560 × 1600, High had a median frame of 14.7 ms. Balanced, at 1920 wide with fewer effects, sat at the display's 8.3 ms limit. High adds ambient occlusion (which draws the scene twice), depth of field and more pixels. The split between them is not yet measured.
3. **The maze is hard to read.** Bubbles are the walls, yet they are clear glass. [From above](modern-palette-test-diorama.jpg) they nearly vanish.
4. **Fog depends on camera distance,** so the raised camera washes out the board.
5. **Pip looks like a metal bowl from behind.** The model needs replacing, not polishing.

## Modern: recommended approach

Target: the *look* of an expensive game, from art direction and baked light.

| Now | Replace with |
|---|---|
| Flat dark background | Gradient water dome, bright overhead and deep blue below |
| Camera-distance fog | Fog that starts outside the arena and thickens with depth |
| Live ambient occlusion | Lighting and occlusion baked into the static scenery |
| Depth of field | Removed. It blurs threats the player needs to see |
| Clear glass bubbles | Pearl bubbles: solid milky core, coloured rim, bright highlight |
| Full double-resolution rendering | Lower internal resolution with upscaling, if it survives the ghosting test |
| 2,500-triangle hero | About 15,000 for Pip and 40,000 for the Kraken, one of each on screen |

Three.js 0.187 already includes what this needs: `LightMapper`, `LightProbeGrid`, `GodraysNode`, `TAAUNode` and `FSR1Node`. No new dependency is required.

Proposed budget: **8 ms or less per frame on an M5 at High**, leaving headroom for older integrated GPUs. This needs checking on a weaker machine before release.

## Revised issues

Guardrails from #116 stay: no changes to `src/sim/` or golden Replays, and the same CI and owner sign-offs.

| Order | Issue | Change |
|---|---|---|
| 1 | #124 Shared cast (new) | Posable Pip and Urchin, plus a bake script. Shared by both renderers |
| 2 | #117 Retro 1/4 | Drop the painted stills. Allow variable frame counts. Add per-direction idle, turns, blinks and glances. Keep the manifest, scaling and loader work already in the main checkout |
| 3 | #125 Modern frame budget (new) | Measure each effect's cost. Remove depth of field. Decide on upscaling |
| 4 | #118 Modern 1/2 | Start with palette, dome and fog, then bake the light. Add pearl bubbles |
| 5 | #119 Retro 2/4 | Model and bake Crab, Squid, Jelly and Kraken through the same pipeline |
| 6 | #120 Retro 3/4 | Follow the measured targets. Act 2 scarlet, Act 3 magenta and Act 4 cobalt should be vivid, not "tuned darker" |
| 7 | #121 Modern 2/2 | Use the shared models at high detail, with raised triangle limits |
| 8 | #122 Retro 4/4 | Add the sideways level slide and wobbling air bubbles |
| 9 | #123 Release gate | Unchanged |

Orders 1 and 3 can start in parallel.

### New acceptance checks

- **Life:** every looping animation has at least 6 distinct poses. Pip blinks and glances within 3 seconds of standing still.
- **Turning:** no 90° turn happens without an in-between frame.
- **Floor:** each theme lands within 0.05 of its luminance targets and 10° of its hue.
- **Readability:** in every Modern camera, bubbles stand out from the floor by a contrast ratio of at least 3:1.
- **Speed:** median and 95th-percentile frame times are recorded in every Modern PR.

## Owner decisions

1. **How close to the original?** Match its technique, energy and colour, but keep our own characters, names and drawings. Copying Blinky or its enemies would undercut the clean-room rule just before the repository goes public. The prototype's red starfish on teal plants is already close to the original's first floor, so one motif should change.
2. **Modern's default camera.** A raised view of about 40°, with third person as an option. The low view hides most of the maze. This reverses a choice made in #86.

## Not verified

- Frame times come from one machine, in the app's browser pane.
- Baked lighting and upscaling have not been tried in this project.
- Only Pip and the Urchin were prototyped. The Kraken is the hardest model and remains a risk.
- The first Ambrosia preview articles could not be opened, so nothing here says which tools the original artists used.

## Re-running the prototype

The driver is a `.txt` file so the TypeScript lint rules skip this throwaway code. From the repository root:

```bash
node --input-type=module - "$PWD" /tmp/pip/raw docs/research/visual-reset/prototype < docs/research/visual-reset/prototype/bake-driver.txt
uv run --with pillow --with numpy python docs/research/visual-reset/prototype/sheet.py /tmp/pip/raw /tmp/pip/s40
uv run --with pillow --with numpy python docs/research/visual-reset/prototype/scene.py /tmp/pip docs/screenshots/retro-classic.jpg
```
