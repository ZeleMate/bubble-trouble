---
status: accepted
---

# Shared Posable 3D Cast and Baked Retro Sprites

## Context and problem statement

Retro creatures were painted stills that the code warped, so they looked lifeless: one idle view, no turns and two to four frames per movement. Modern had its own, unrelated models. Epic [`#116`](https://github.com/ZeleMate/bubble-trouble/issues/116) asks for living characters in both Renderers, starting with **Pip** and the **Drift Urchin** ([`#124`](https://github.com/ZeleMate/bubble-trouble/issues/124)). The 1996 games of this style drew their sprites from 3D models, and Retro must still run without loading Three.js.

## Considered options

1. Draw more frames by hand, or generate them as images, for each direction and pose.
2. Render the 3D models live in Retro and shrink the result every frame.
3. Build each creature once as a posable 3D model, and bake its poses into `40 × 40` px sprite sheets that are committed to the repository.

## Decision outcome

Chosen option 3.

- **Shared models (`src/render/cast/`)**: one builder per creature returns a Three.js group and a `pose()` function. A pose is complete each time, so poses never build up on each other. The caller can supply the materials, so Modern can use its own shading on the same shapes.
- **Bake command (`pnpm run sprites:bake`)**: draws each pose in headless Chromium at `320` px, then reduces it to `40` px with hard edges, a thin dark rim and light ordered dithering. It writes `public/assets/sprites/cast-*.png` and updates their entries in `manifest.json`, leaving all other entries alone.
- **View**: a raised three-quarter angle. Sideways views turn slightly towards the viewer so the eyes stay visible. Only right-facing views are baked, because the Retro **Renderer** flips them.
- **Original work**: the models are written in code from scratch. No file from the original game is used.

### Consequences

- Good: both Renderers share one character design, and a new pose is a few numbers in `scripts/sprites/castFrames.ts`.
- Good: Retro only downloads two small PNG files and never loads Three.js.
- Good: the bake uses software rendering and no random values, so repeated runs on one machine give identical files.
- Bad: the PNG files must be baked again by hand after a model changes. CI does not do this, because another machine or Chromium version may differ by a few pixels.
- Neutral: the game loads the sheets at start ([`#117`](https://github.com/ZeleMate/bubble-trouble/issues/117)). Any sprite without a valid sheet entry falls back to the procedural drawing.
- Neutral: the owner approved the live `classic-01` look on 2026-12-18 ([`#117`](https://github.com/ZeleMate/bubble-trouble/issues/117)): the animated **Pip** and **Drift Urchin**, the marbled **Bubbles** and the original Act 1 seabed. A darker seabed tuned to the 1996 colour targets in [`#116`](https://github.com/ZeleMate/bubble-trouble/issues/116) was shown beside it and not chosen.
