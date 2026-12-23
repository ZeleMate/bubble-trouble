---
status: accepted
---

# Bank Shots Score: One New Rule on Top of 1996

## Context and problem statement

[ADR 0012](0012-living-reef-and-playful-reactions.md) kept all fun out of the rules. The trick that the game is best at, a hit after a rebound, was therefore worth no more than a straight push, although it is harder, riskier for **Pip** and what the **Bounce Tiers** are for. The owner approved a rule that rewards it.

## Considered options

- **Leave the rules alone** and only cheer.
- **Multiply** the points of a hit by its rebounds.
- **Add** the base points of the **Enemy** once more for every rebound.

## Decision outcome

Chosen: **add**. `points = base × (pair × multiplier + bounces)`, where `pair` is `2` for the second kill of a slide and `1` for every other. An **Urchin** is worth `100` straight and `200`, `300` or `400` after one, two or three rebounds.

- **It adds, so it can't run away.** Multiplied with the **Bonus Multiplier**, one **Volt Jelly** could have been worth a whole extra life. Added, it is at most `1,500` points more.
- **Only rebounds count.** A **Current** turns a **Bubble** without any skill of the player, so it adds nothing, although it does count as a ricochet against the **Abyssal Kraken**.
- **Whoever pushed.** The rule doesn't ask who launched the **Bubble**, like combos don't.
- **Both looks react.** `enemyCrushed` has a new field `bounces`. Modern names the shot over the hit, Retro shows a bigger starburst, **Pip** spins and the hit sounds higher.

This is an exception to "fun is a reaction, never a rule" in ADR 0012. Everything else there still holds, and another rule needs its own decision.

### Consequences

- Good: players have a reason to use the walls, and a safer straight push is now a choice.
- Good: extra lives hardly change. The recorded **Run** through the whole campaign scores `52,540` instead of `50,440`, `4%` more, with `7` Bank Shots in `53` hits.
- Neutral: `SIM_RULES_VERSION` is `0.3.0`. Movement is the same, so the golden **Replays** kept their inputs and only got new scores and hashes. Best times and **Ghosts** from `0.2.4` still count.
- Bad: a **Replay** that a player exported before fails with "Rules mismatch".
- Bad: high scores from before and after are not quite comparable.
