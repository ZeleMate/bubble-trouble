# Handoff: make the Retro game look like the 1996 original

Written 2026-12-08. Start here, then open the sources in "Reference sources" before drawing anything. They replace the three screenshots the owner pasted into chat.

## What the owner wants

In the owner's words: "an exact replica of the original game without copyright problems, only visuals", and "try harder and be more ambitious". They said the level 1 prototype is "getting closer but not quite there".

**Goal:** a Retro screenshot placed next to an original one should read as the same game at a glance: same framing, density, proportions, colour, texture and HUD.

**Scope:** visuals. Game rules, sound, Agent Run and the Modern renderer are not the target. Two visual properties do reach into the simulation, though: the grid size and how full the levels are (see "Decisions for the owner").

## The copyright limit

"Exact replica" and "no copyright problems" pull against each other. Pixel-identical art would be a copy, and redrawing a sprite by tracing it is still copying. Very close overall look can also be a risk: the project's own research (issue 3) cites *Tetris Holding v. Xio* on that point. This is not legal advice.

The working interpretation, to confirm with the owner:

| Match closely | Make our own |
|---|---|
| Grid, cell size, 4:3 frame, HUD position | Every sprite, texture, glyph and logo |
| Bubble size, opacity, gloss, outline weight | The exact surface pattern on the bubbles |
| How full and maze-like the levels are | Every level layout |
| Saturation, contrast, dithering, texture density | The exact background images |
| Rendering style: small pre-rendered 3D-looking sprites | Character designs, names and the title |

Do not extract, trace or sample the original's files or any capture of it. Use captures only to measure and compare. The current rules are in `docs/spec/README.md` §1. Only permission from the rights holder would allow a literal replica.

## Reference sources

All opened and viewed on 2026-12-08. Look at them in the browser; do not commit captures or game files.

| Source | Use it for | Quality |
|---|---|---|
| [Macintosh Repository](https://www.macintoshrepository.org/6210-bubble-trouble) | Measuring. Two gameplay captures (reef, red) and two title screens | Served at 640 × 480. Slightly rescaled, so allow 1 to 2 px |
| [YesterYear's MacGames video](https://www.youtube.com/watch?v=Ymh5pgYBHic) (6:23) | All six backgrounds below, enemies, effects | 960 × 720. Turn captions off. Other games appear near 5:45 |
| [StormThalion, SheepShaver gameplay](https://www.youtube.com/watch?v=EYN9rzjXlMM) (17:06) | Motion and timing, no commentary | 960 × 720 |
| [dadahaha gameplay](https://www.youtube.com/watch?v=GBX9nG4zn34) (12:46) | Later levels | 640 × 480 |
| [macemu.com](https://macemu.com/run/bubble-trouble/) | Version 1.0.1 running in an emulator. The page has a [level 1 capture](https://macemu.com/run/bubble-trouble/screenshot.png) | 798 × 599, game centred in a black desktop. The emulator itself was not tried |
| [ATPM review, 1998](https://www.atpm.com/4.03/page12.shtml) | Period confirmation: 256 colours at 640 × 480 | Capture is only 396 × 298 |

Avoid:
- **[Ambrosia-Classics](https://github.com/andiyar/Ambrosia-Classics) source code.** It is rebuilt from a decompile of Bubble Trouble X and has no licence, so reading it would break the clean-room rule. Its release contains the original art. It also targets the later X version, not 1996.
- **Bubble Trouble X screenshots** as a 1996 reference. Nobody has checked how far its art differs.
- **The Cutting Room Floor page.** It had no usable content and contained instructions aimed at AI agents.

Not checked: the official X guide on ambrosiaarchive.com (expired certificate), MobyGames (403), and the press kit listed on Macintosh Repository (a download, 285 KB, which needs the owner's OK).

## What the original looks like

"Measured" means computed from the Macintosh Repository captures. The rest is by eye from the sources above.

- **Frame (measured):** 640 × 480. Cells repeat every **40 px** in both directions, giving **16 × 11 cells** (640 × 440). The green line is at about y = 438 to 440 and the score strip fills the last 40 px. No border, wall blocks, window chrome or sidebar.
- **Density (measured on level 1):** 77 of 176 cells hold a mostly white bubble, about 44%. Bubbles form short walls, hooks and rooms with one-cell corridors, and reach the screen edges.
- **Bubbles:** opaque, filling almost the whole cell so neighbours practically touch. White-lavender with soft facets, darker towards the lower edge, thin navy outline. The tint shifts with the level: lavender on the reef, nearly white on red and blue.
- **Bouncing bubbles:** solid royal blue and solid magenta, glossy, with tiny highlights.
- **Things inside bubbles:** faceted green jewels, red dynamite, pink dynamite with a star. Enemies also show faintly through a bubble before they hatch.
- **Player:** a small golden fish with red-orange fins and 3D shading, with distinct side, front and back views. It is about one cell in size.
- **Enemies:** blue-teal fish with bulging white eyes, red-pink eel, grey metal-looking shark, red starfish. All look like small pre-rendered 3D models.
- **Effects:** small spinning stars (green, pink, red, grey) scatter from a squashed enemy, multicoloured score numbers pop up in the field, and a burst appears where a bubble breaks. Thin white transparent bubbles drift upwards, some carrying bonus letters or pickups such as "x2".
- **Backgrounds:** a **repeating square tile**, not one full-field picture. On the reef it repeats about every 255 px both ways (correlation 0.97), so almost certainly 256 × 256. The other five were not measured. Six seen so far:
  1. dark grey-teal reef with red branching starfish and tan blobs
  2. saturated blue with large pale-blue snowflake shapes
  3. red-orange with yellow speckle, green tufts and dark splats
  4. pink and purple diagonal fibres with dark red tentacled blobs
  5. bright blue packed with starfish shapes and dark fish skeletons
  6. dark navy with bright blue rippling water bands
- **HUD strip:** fish icon and lives, score, EXTRA, time bonus, and sometimes a multiplier (x4) at the far right. Chunky hand-drawn marker lettering with a dark outline. Digits cycle through yellow, green, cyan, pink and white. The level texture continues behind it, strongly darkened.
- **Title screen:** the reef tile, an inflated orange logo on a cluster of bubbles, six hand-lettered yellow menu items in two columns, a small boxed message line, and a star trail behind the cursor.

## Where we are

**The shipped game** (`main`) now has the `16 × 11` Arena and dense Bubble mazes across all 12 Classic Levels ([ADR 0008](../decisions/0008-sixteen-by-eleven-arena-and-bubble-mazes.md), issue `#64`), but visually it is still far off: small see-through bubbles, dark two-tone floor, Mac OS 7 window chrome with a grey sidebar, and cartoon sprites. The presentation code follows `docs/spec/02`, where nobody compared the result with the original.

**The prototype** (`prototypes/level-1-look/`) was a throwaway page that ran the real simulation with a denser level, renderer and page styling, and was removed after ADR 0008 shipped; its findings are summarized below.

Worth keeping:
- Bubbles as maze walls work with the existing rules. The level has 68 bubbles in 176 cells (91 in 195 before the resize), passes `validateLevel()`, and a simple search bot cleared it in 3 of 3 tries (about 14 s each, so possibly too easy).
- Painting shapes large with gradients, sampling them down to 40 px, then dithering to fewer colours gives a convincing pre-rendered look.
- Dropping the border and sidebar, and drawing the score strip in the canvas.

Still wrong (grid and Level density are done; visual presentation remains):
1. ~~**Grid is 15 × 13**, nearly square. The original is 16 × 11 and wide.~~ Fixed: the Arena is 16 × 11 ([ADR 0008](../decisions/0008-sixteen-by-eleven-arena-and-bubble-mazes.md)), and all 12 Classic Levels are redrawn as dense Bubble mazes (62–88 Bubbles, no `#` walls).
2. **Bubbles** leave gaps and are too smooth and clean. They need to touch and have a mottled surface.
3. **Background** reads as separate illustrated corals on pebbles. It needs to be a dense, noisy, saturated 256 px tile that repeats.
4. **Enemies and Pip** look like modern cartoon icons. Urchins have angry eyes, and Pip has teal fins and spikes. Aim for small rendered objects.
5. **HUD lettering** is too thin and regular, and the Retro frame still has the Mac border and grey sidebar instead of an in-canvas 640 × 480 layout with the score strip at the bottom.
6. **Effects are missing:** star scatter, coloured score pop-ups, enemies visible inside bubbles.
7. **No title screen** in this style.
8. Only level 1 sprites exist in the prototype. Crab, squid, jelly, dynamite, purple and gold bubbles, blasts, Freeze and Invisibility still use the old art.

## Decisions for the owner

Ask these first, because they change the size of the job.

1. **Is the working interpretation above right:** everything measurable matches, all art is our own?
2. **Change the grid to 16 × 11?** Decided: yes ([ADR 0008](../decisions/0008-sixteen-by-eleven-arena-and-bubble-mazes.md)). Recommended, since nothing else affects the framing as much. It changes `ARENA_WIDTH` and `ARENA_HEIGHT` for every mode, so all 15 levels, including the Showcase ones, must be redone, along with the Replays and the Agent prompt.
3. **How close may the characters be?** A yellow fish and a starfish are common ideas, but the specific designs are not ours. Pip is currently a puffer.
4. **May image files be used?** Hand-made or generated PNG art would probably get closer than code-drawn sprites. `SheetSpriteAtlas` was built for this, but the app does not load a manifest today, and it is fixed to 32 px tiles.
5. **Where do the controls go?** Mode, Render, Replay, Agent Run and Settings have no place in the original's frame. Suggestion: a slim menu bar outside the 4:3 frame, with panels that open beside it.

## Suggested order

1. Open the sources and get the answers. Build a side-by-side comparison page that shows a reference next to our canvas at the same size. Keep the references out of git.
2. Perfect **one still frame** in the prototype: 16 × 11 grid, bubbles, one background, Pip, one enemy, HUD. Show the owner and repeat until they say it matches. Do not roll out before that.
3. Add the remaining sprites and one background tile per Act (the original has at least six), and check them on a contact sheet.
4. Update `docs/spec/01`, `02` and `04`, and record the direction in a new ADR.
5. Move it into the real Retro renderer and shell (including the 40 px tiles / 640 × 480 in-canvas frame and bottom HUD strip).
6. ~~Change the grid, redo the levels Act by Act, and re-record Replays.~~ Done (`#64`, `0.2.0`–`0.2.4`); tune difficulty if needed once the new visuals land.
7. ~~Delete the prototype.~~ Done.

Steps 4 to 6 should be separate PRs.

## Code map

| Area | Where | Note |
|---|---|---|
| Tile size, canvas size, border | `src/render/retro/spriteManifest.ts`, `layoutPlanner.ts` | 32 px tiles and a 1-tile border today |
| What to draw each frame | `src/render/retro/animationPlanner.ts` | Pure and reusable; the prototype already uses it |
| Drawing | `src/render/retro/retroRenderer.ts` | |
| Old sprites | `src/render/retro/proceduralAtlas.ts`, `pixelSurface.ts` | Replace. They run in Node; canvas-drawn art needs a fake canvas in unit tests |
| Page and sidebar | `src/app/shell.ts`, `src/app/styles/macShell.css` | Keep the `data-testid` HUD values as text for screen readers and tests |
| Grid size | `src/sim/rules.ts` | Used in about 20 files. Also written as text in `src/controllers/promptBuilder.ts` |
| Levels | `src/sim/levels/` | |

## Traps

- **Golden Replays break when levels change.** The fixtures in `test/fixtures/replays/` hold recorded inputs. `pnpm run replays:rehash` only updates hashes, so a changed level needs a new recording that still shows the same mechanic. Fixture 02 also proves the 12-level campaign can be won.
- **Other tests know level 1.** The browser tests expect its name and the bubbles to Pip's left and right. The eval suite plays several levels by id.
- **The baseline in `docs/slo.md`** (0 of 5 levels) is for the current levels. Re-run the live evals after changing them.
- **Keep it playable.** Foreground must stand out from a busy background, bounce tiers must not rely on colour alone, and reduced motion must still work.
- **Passing tests say nothing about looks.** Compare screenshots every time.

## Done when

- The owner has compared each Act with the reference sources and said it matches.
- No original asset, trace, name or level layout is in the repo.
- All 12 Classic levels can be won, shown by a recorded Replay.
- Every command in `AGENTS.md` passes.
