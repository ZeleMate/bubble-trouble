---
status: accepted
---

# Shot of the Level: Show the Best Hit Again by Simulating It Again

## Context and problem statement

Modern should be as impressive as a browser allows, and the game has to be fun. The best moments are bank shots, chains and blasts, and they are over in a second, seen from a raised camera that has to show the whole **Arena**. The close camera angles, the lens blur and the slow motion that would show them off are wrong while somebody is playing: they hide threats and cost frame time.

## Considered options

- **Slow the live hit down**: a special camera and slow motion when the last **Enemy** is hit.
- **Record the picture or the states**: keep the last seconds of every **Level** and play them back.
- **Simulate the moment again**: keep one state and the **Intents** after it, and step the simulation again.

## Decision outcome

Chosen: **simulate the moment again**, once a **Level** is cleared.

- **What is kept.** `LevelShotRecorder` (`src/app/levelShot.ts`) scores every hit with the bounces, chains and blasts around it and keeps the best one: a keyframe of the state and the **Intents** that follow. The simulation is pure ([ADR 0004](0004-pure-simulation-architecture-and-seams.md)), so stepping it again gives the same moment, and recording costs under a microsecond per **Tick**.
- **When it plays.** The last **Tick** of the `level_clear` phase waits while `LevelShotPlayer` shows the shot for about three seconds. `Space`, `Enter`, `Escape` or a button skips it.
- **The Run does not notice.** The player steps its own copy of the state. **Replays** and **Agent Runs** have the same **Ticks**, **Intents** and hashes with or without the shot, in line with "fun is a reaction, never a rule" in [ADR 0012](0012-living-reef-and-playful-reactions.md).
- **How it looks.** `RenderFrame.actionShot` asks the Modern camera to come close and follow the **Bubble**. On `high` the shot has depth of field. Normal play still has none, because blur hides threats, and nobody has to dodge anything in a shot.
- **Where it plays.** Modern at `1×` speed only. Retro keeps the pace of the 1996 game. Reduced motion and fast **Replays** skip it.

Slowing the live hit down was rejected because it changes how the game plays at its tensest moment, and because the best hit of a **Level** is often not its last one. Recorded states or pictures need far more memory for the same result.

### Consequences

- Good: a shot can spend GPU time that normal play cannot, because nobody is steering.
- Good: new camera angles and lens effects can be tried in the shot without any risk to readability.
- Bad: three seconds pass between two **Levels** unless the player skips them.
- Bad: the cut to the shot takes one long frame of about `67 ms` on an Apple M5, because new shader variants are built then. A white flash covers it.
- Neutral: the second render pipeline is built and drawn once at start-up, so the blur itself is ready before the first shot.
