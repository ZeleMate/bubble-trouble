---
status: accepted
---

# Authentic 1996 640 × 480 Borderless Retro Frame and Visual Overhaul Foundation

## Context and problem statement

Following [ADR 0008](0008-sixteen-by-eleven-arena-and-bubble-mazes.md), the **Arena** grid is `16 × 11` cells in every mode, but the Retro **Renderer** still used `32 × 32` px tiles inside a `1`-tile outer reef wall (`576 × 416` px) wrapped in a grey Classic Mac OS 7 window frame with a `156` px right-hand HUD sidebar. In contrast, the 1996 Macintosh arcade aesthetic that inspired *Tide Poppers* fills a borderless `4:3` (`640 × 480`) frame with `40 × 40` px tiles (`640 × 440` playfield where edge **Bubbles** sit flush against the perimeter) and a `40` px bottom HUD strip inside the canvas.

We need a clean, non-breaking Retro frame and shell foundation ([Track A, `#86` / `#87`](https://github.com/ZeleMate/bubble-trouble/issues/87)) before building the pre-rendered 3D `40` px sprite pipeline (`#88`), 6 seamless `256 × 256` seabed backgrounds (`#89`), stylized multi-color canvas HUD (`#90`), arcade VFX (`#91`), and Title Screen (`#92`), while keeping `src/sim/` untouched and Track B's Modern AAA overhaul (`#93`–`#97`) completely independent.

## Considered options

1. Keep the `576 × 416` walled canvas and Classic Mac OS 7 window + right-hand sidebar, and only restyle sprites.
2. Adopt a borderless `640 × 480` Retro canvas (`16 × 11` cells × `40` px + `40` px bottom HUD slot below a `y = 440` glowing rule), replace the grey Mac OS 7 window/sidebar with a slim external utility bar and visually hidden screen-reader-synced `data-testid` HUD readouts, and keep `src/sim/` and Modern unchanged.

## Decision outcome

Chosen option 2.

- **Canvas geometry (`src/render/retro/`)**: `RETRO_TILE_SIZE = 40`, `KRAKEN_SPRITE_SIZE = 120`, and `OUTER_WALL_THICKNESS_TILES = 0`, producing a `640 × 440` (`16 × 11`) borderless playfield plus a `40` px bottom HUD slot (`HUD_DIVIDER_Y = 440`, `LOGICAL_CANVAS_WIDTH = 640`, `LOGICAL_CANVAS_HEIGHT = 480`).
- **Sprite manifest compatibility**: Canonical `SPRITE_IDS` (including `tile_wall_outer_*`) remain intact while `SpriteManifestHeaderSchema` validates `tileSize: 40`, preserving the `SpriteAtlas` seam for `#88`'s pre-rendered 3D pipeline.
- **Borderless Retro shell (`src/app/`)**: Remove the grey Classic Mac OS 7 window border, title bar widgets, and `156` px sidebar. Place the borderless `4:3` canvas inside a slim external utility bar (**Mode**, **Render**, **Pause**, **Mute**, **New Run**, **Replay**, **Agent Run**, **Settings**) with external collapsible drawers and visually hidden (`clip-path: inset(50%)`) screen-reader/E2E-synced `data-testid` HUD elements.
- **Isolation**: Zero changes to `src/sim/`, golden **Replays**, or `src/render/modern/`.

### Consequences

- Good: Edge **Bubbles** sit flush against the `640 × 440` playfield perimeter with zero wasted outer wall border, matching authentic `640 × 480` `4:3` framing.
- Good: Controls and drawers stay cleanly outside the arcade frame, and all existing `data-testid` HUD contracts and `test/e2e/smoke.spec.ts` assertions remain intact.
- Good: Track A (`#88`–`#92`) and Track B (`#93`–`#97`) can proceed without further layout churn.
- Neutral: [ADR 0008](0008-sixteen-by-eleven-arena-and-bubble-mazes.md) describes `32` px / `576 × 416` as it stood when the `16 × 11` grid was introduced; this ADR supersedes that Retro canvas dimension detail.
