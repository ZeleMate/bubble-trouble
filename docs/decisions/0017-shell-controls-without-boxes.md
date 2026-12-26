---
status: accepted
---

# Shell Controls Without Boxes: Two Buttons, One Menu and a Material for Each Look

## Context and problem statement

The Retro utility bar and the Modern top bar were rows of small bordered buttons on dark navy, with pills and glass cards around the numbers. They looked like any generated dashboard and had nothing to do with the game under them. Eight controls were always on screen, and only one of them, **Pause**, is needed while playing. The owner asked for controls that belong to the game, and are minimalist and of high quality.

## Considered options

- **Marker lettering and sculpted icons** in a ledge of reef, like the title menu. Built first, and turned down as too playful.
- **Plain text links** in the bar. Quiet, but still eight things to read.
- **Bare icons only.** Quietest, but most of these tools (Replays, Agent run) have no icon that people know.
- **Two buttons, Pause and Menu**, with everything else on one page. The owner chose this one out of six drafts, with the lettering of another: ivory and gold capitals as cut in stone.

## Decision outcome

Two buttons and a menu, in both shells, with no boxes.

- **Two buttons.** `P` pauses and `Esc` opens the menu. Each is an icon that people know, solid enough to read over the reef. The name and key stand beside it when a **Level** begins, while the **Run** stands still, and on hover and keyboard focus. They fade while playing.
- **One menu.** It pauses the **Run** and shows the **Level**, the high score and nine rows. On the title screen, which is a menu itself, only the sound and the look are left. Settings, Replays and Agent run open a drawer in its place.
- **The mode list is gone.** The title screen and the **Level Board** start every mode. The camera button is gone too: `V` and the Settings change the camera.
- **Lettering.** Roman capitals as cut in stone, in ivory, with gold for what is chosen. A line sets things apart where that is needed.
- **One layout, two materials.** Both looks have the same parts in `shell.css`. What they are made of follows the picture under them:
  - **Retro** (`retroLook.css`) is made of the pixels of the `640 × 480` picture. Its letters are Cinzel, cut into pixels at four sizes by `scripts/fonts/bake_pixel_fonts.py`. Gold comes in three flat bands, shade is a pattern of dots, the line is the sea-green one of the 1996 strip, and the lives show the sprite of **Pip**. Nothing glows, blurs or glides.
  - **Modern** (`modernLook.css`) is made of light. Its letters are Marcellus with a sheen of metal, the panels are frosted glass, the `P-E-A-R-L` letters lie in pearls, and the icons are fine lines. Things move softly, unless the player asked for less motion.
- **The page draws the HUD.** The Retro strip of rainbow digits on the canvas, and its hidden copy for screen readers, become one row of real text on the same darkened strip.
- **The title screen stays as it is**: its lettering and gold plaque come from the 1996 original.

This replaces the "slim external utility bar" and the in-canvas HUD lettering of [ADR 0009](0009-authentic-1996-retro-frame-and-visual-overhaul.md), and the glass HUD cards of [ADR 0005](0005-modern-webgpu-renderer-and-showcase-extensions.md).

### Consequences

- Good: both shells share one HUD, one menu and one set of controls (`shell.css`, `controlKit.ts`, `gameMenu.ts`).
- Good: nothing but the readouts and two icons competes with the **Arena** for attention.
- Good: what a player reads and what a screen reader says is the same text.
- Bad: the sound, the look and the drawers are one step further away. `M` still mutes at any time.
- Bad: a new control has to be styled twice, and a new letter in Retro needs the fonts to be baked again.
- Neutral: `Esc` used to pause without a menu.
