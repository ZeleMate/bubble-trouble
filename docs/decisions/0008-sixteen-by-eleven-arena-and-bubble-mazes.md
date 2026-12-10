---
status: accepted
---

# 16 × 11 Arena and Bubble mazes for Classic Levels

## Context and problem statement

The Arena was 15 × 13 cells, nearly square. The 1996 original is 16 × 11 and wide, and nothing else affects how the game is framed as much. The owner chose the wider grid in the original-look handoff ([#64](https://github.com/ZeleMate/bubble-trouble/issues/64)). The Classic Levels are also open floors with a few `#` walls, where the original builds its rooms and corridors from Bubbles.

The size can't vary per Level: the Retro canvas, the Modern camera, the Agent prompt, the snapshot schema and the evals all assume one size.

## Considered options

1. Keep 15 × 13 and only restyle.
2. Make the size per Level.
3. Switch every mode to 16 × 11, trim the current Levels to fit first, then redraw the Classic Levels as Bubble mazes one Act at a time.

## Decision outcome

Chosen option 3.

- The Arena is 16 × 11 in every mode. `ARENA_WIDTH` and `ARENA_HEIGHT` in `src/sim/rules.ts` are the one source. The Python evals can't import them, so `evals/suite_runtime.py` repeats them once, and an offline test checks both against the eval bridge.
- The Retro tile stays 32 px with a one-tile border, so the logical canvas is 576 × 416.
- The rules version becomes `0.2.0`. Every later change to a shipped Level raises the last number (`0.2.1`, `0.2.2`, …), so a Replay exported before the change gives "Rules mismatch" and not a hash failure.
- Resize step: the 14 Levels without a boss drop their empty top and bottom rows and gain a column right of x = 7. Enemies that were on the old top row move to the nearest free cell that passes `validateLevel()`. In `classic-09` the right small Dynamite moves from (9, 1) to (7, 1), next to the other one. The added column put them three cells apart, and with the top row gone no Bubble could be slid in to set up the old chain, so the Level's chained fuse was no longer possible. In the Kraken Arena, the wall rows directly above and below the Kraken go, and a column is added right of x = 12. The Kraken stays 3 × 3 at `anchorX: 6, anchorY: 4`, half a cell left of centre. Pip starts at (7, 10). The Showcase Levels keep these layouts.
- Maze step (one Act per change): Classic Levels use Bubbles of any kind for 35–50% of the 176 cells (62–88), and no `#` walls; Bounce Bubbles serve as the lasting walls, since a blocked push can't pop them. Open floor connects Pip to every Enemy spawn at the start. Names, themes, music, par times, Enemy types and counts, reinforcement timing and Jewel counts stay as in spec chapter 04. Every layout is our own.
- Golden Replays are re-recorded with `pnpm run replays:record` after each step.

### Consequences

- Good: the game has the original's wide frame, and later Level work has one fixed size.
- Good: an old exported Replay fails clearly ("Rules mismatch").
- Bad: every Level, Replay, eval scenario and the Agent prompt changed at once, and the Agent benchmark baseline in `docs/slo.md` was measured on the old Levels.
- Neutral: ADRs 0005 and 0006 and the milestone history still describe 15 × 13 as it was at the time.
