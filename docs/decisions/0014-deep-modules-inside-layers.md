---
status: accepted
---

# Deep Modules Inside the Layers

## Context and problem statement

[ADR 0004](0004-pure-simulation-architecture-and-seams.md) put clean **Seams** between the layers: the pure simulation, the controllers, the two **Renderers**, the audio and the app. Those seams held. Inside the layers the code grew without any: the game host was one closure of 1,500 lines around 40 shared variables, the agent proxy one of 840 lines, and Modern imported helpers from Retro because there was no shared place for them. To change one concern, a reader had to keep all of them in mind. Only the simulation had its import direction checked by a tool.

## Considered options

- **Leave it**: the tests are good and the game works.
- **Split by size**: cut every file above a line limit into parts.
- **Deepen by concern**: give each concern that owns state or hides a protocol its own module with a small interface.

## Decision outcome

Chosen: **deepen by concern**.

- **What earns a module.** It hides something its callers no longer have to know: state with rules (`TickClock`), a race (`RendererSlot`), a protocol or a format (`ReplaySession`, the OpenRouter client). If deleting a module would only move its lines into its one caller, it stays in the caller. File size alone is not a reason to split.
- **The interface is the test surface.** A module gets tests at its own interface when it has behaviour that is hard to reach from outside, such as overlapping renderer swaps. The tests of the layer stay, and they are what proves a refactor.
- **Entry files keep their paths.** `src/app/gameHost.ts`, `src/server/agentProxy.ts` and their like stay the only way in. What is behind them lives in a folder next to them.
- **A layer names what it offers.** `src/<layer>/index.ts` lists every export by name, and only what another layer uses. ESLint forbids `export *` there. It also forbids importing another layer past its `index.js`. A test that looks at an internal name imports the file it is in, so the list shows the real interface.
- **One direction.** ESLint checks what every layer may import. Everything points towards `src/sim/`, only `src/app/` knows how the layers fit together, and Retro and Modern share code through `src/render/`, never through each other. No module may lead back to itself, not even by a type: `test/tooling/moduleGraph.test.ts` checks it.
- **Same behaviour.** A refactor under this ADR changes no rule, no **Replay** hash, no baked asset and no pixel. The golden **Replays** and the bake tests check that.

### Consequences

- Good: a concern can be read, changed and tested without the rest of its layer.
- Good: a wrong dependency fails the lint instead of a review.
- Bad: following a **Frame** through the host now crosses several files.
- Neutral: long functions that only list data or geometry, such as the cast models, stay long. They have nothing to hide.
